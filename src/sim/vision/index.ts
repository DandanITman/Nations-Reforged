// Vision and fog of war (docs/TECH.md section 24.5): per player a visible-count grid and an explored
// grid of VISION_CELL cells, rebuilt every VISION_PERIOD seconds (players staggered) from the squads,
// finished buildings and held objectives of the player and its allies (teams share vision). Visible
// cells become explored. The neutral side has no fog: queries for it (and for unknown players) answer
// "visible", and its grids are null. Grids exist from the start and stay dark until the first tick.

import { VISION_CELL, VISION_PERIOD } from '../../data/vision';
import { getWonder } from '../../data/wonders';
import { allied } from '../cities/sides';
import { heightAt } from '../map/heightfield';
import type { MapData } from '../map/types';
import type { Building, SimEvent, Squad } from '../types';
import type { World } from '../World';
import { buildingSight, heightBonus, unitSight } from './sight';
import { hiddenFrom } from '../heroes/buffs';
import { stampDisc } from './stencil';
import { MAX_VISION_PLAYERS, SIGNAL_REVEAL } from './tuning';

/** A temporary sight source: a signal chain alarm, or a reveal another module asked for. */
interface Reveal {
  player: number;
  x: number;
  z: number;
  radius: number;
  until: number;
  /** Stamped at least once into its player's grid (so a short reveal is never lost between rebuilds). */
  shown: boolean;
}

const EPS = 1e-6;

export class Vision {
  readonly cell = VISION_CELL;
  readonly cols: number;
  readonly rows: number;

  private readonly map: MapData;
  /** Players with grids (ids 0 to n - 1). */
  private readonly n: number;
  private readonly vis: Uint16Array[] = [];
  private readonly exp: Uint8Array[] = [];
  private readonly ver: number[] = [];
  /** Bumped for everyone when reveal-all is switched. */
  private epoch = 0;
  /** Sim time of each player's next rebuild. */
  private readonly nextAt: Float64Array;
  /** 1 for players under fog (everyone but the neutral side, once the world is known). */
  private readonly fogged: Uint8Array;
  /** Bit b set when player b shares vision with the player (itself included). */
  private readonly allyMask: Uint32Array;
  /** Sight multiplier per owner for the rebuild in progress (vision wonders). */
  private readonly mult = new Float64Array(MAX_VISION_PLAYERS);
  /** Grid the rebuild stamps into before it is compared and copied. */
  private readonly scratch: Uint16Array;
  private readonly meanHeight: number;
  /** Per building id: bit p set once player p has seen it. */
  private seen = new Uint32Array(256);
  private readonly reveals: Reveal[] = [];
  private started = false;
  private seq = 0;
  private time = 0;
  private all = false;
  private readonly onEvent = (e: SimEvent): void => {
    if (e.kind === 'signal') this.reveal(e.owner, e.x, e.z, SIGNAL_REVEAL.radius, SIGNAL_REVEAL.hold);
  };

  constructor(map: MapData, players: number) {
    this.map = map;
    this.cols = Math.ceil(map.width / VISION_CELL);
    this.rows = Math.ceil(map.depth / VISION_CELL);
    const n = Math.max(0, Math.min(players | 0, MAX_VISION_PLAYERS));
    this.n = n;
    const cells = this.cols * this.rows;
    for (let p = 0; p < n; p++) {
      this.vis.push(new Uint16Array(cells));
      this.exp.push(new Uint8Array(cells));
      this.ver.push(0);
    }
    this.scratch = new Uint16Array(cells);
    this.nextAt = new Float64Array(n);
    this.fogged = new Uint8Array(n).fill(1);
    this.allyMask = new Uint32Array(n);
    for (let p = 0; p < n; p++) this.allyMask[p] = 1 << p;
    const h = map.heights;
    let sum = 0;
    for (let i = 0; i < h.length; i++) sum += h[i]!;
    this.meanHeight = h.length > 0 ? sum / h.length : 0;
  }

  /** One sim tick (players are rebuilt on their own staggered schedule). */
  update(world: World, dt: number): void {
    void dt;
    const t = world.time;
    this.time = t;
    if (!this.started) this.start(world);
    this.seq = world.events.forEachSince(this.seq, this.onEvent);
    this.expireReveals(t);
    for (let p = 0; p < this.n; p++) {
      if (this.fogged[p] === 0 || t + EPS < this.nextAt[p]!) continue;
      this.rebuild(world, p);
      let next = this.nextAt[p]! + VISION_PERIOD;
      if (next <= t + EPS) next = t + VISION_PERIOD;
      this.nextAt[p] = next;
    }
  }

  /** Something of `player` sees (x, z) now. */
  visible(player: number, x: number, z: number): boolean {
    if (this.free(player)) return true;
    return this.cellOn(this.vis[player]!, x, z);
  }

  /** `player` has seen (x, z) at some time. */
  explored(player: number, x: number, z: number): boolean {
    if (this.free(player)) return true;
    const i = this.cellIndex(x, z);
    return i >= 0 && this.exp[player]![i] !== 0;
  }

  /** Any living soldier of the squad stands in a cell `player` sees (own and allied squads always, but not visiting merchants). */
  squadVisible(player: number, squad: Squad): boolean {
    if (this.free(player) || (squad.guest !== true && this.alliedTo(player, squad.owner))) return true;
    // Hidden squads (Iga Shinobi, sim/heroes) show only up close or once they fight.
    if (hiddenFrom(squad, player)) return false;
    // Citizens sheltering in a Town Hall are hidden inside it.
    if (squad.garrison >= 0) return false;
    const g = this.vis[player]!;
    const soldiers = squad.soldiers;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      if (so.alive && this.cellOn(g, so.pos.x, so.pos.z)) return true;
    }
    return false;
  }

  /**
   * The building is visible now, or was seen before (buildings stay drawn as last seen). An enemy's
   * concealed siege fort (GDD 8.9) is never seen while it stays hidden.
   */
  buildingSeen(player: number, b: Building): boolean {
    if (this.free(player) || this.alliedTo(player, b.owner)) return true;
    if (b.concealed) return false;
    const id = b.id;
    if (id >= 0 && id < this.seen.length && (this.seen[id]! & (1 << player)) !== 0) return true;
    return this.footprintIn(this.vis[player]!, b);
  }

  /** The building is visible now: its centre or a footprint corner is in a cell `player` sees. */
  buildingInSight(player: number, b: Building): boolean {
    if (this.free(player) || this.alliedTo(player, b.owner)) return true;
    return !b.concealed && this.footprintIn(this.vis[player]!, b);
  }

  /** Per cell: visible count (0 = not seen now). Row-major, `cols` by `rows`. Null when the player has no fog. */
  visibleGrid(player: number): Uint16Array | null {
    return this.free(player) ? null : this.vis[player]!;
  }

  /** Per cell: 1 when explored. Null when the player has no fog. */
  exploredGrid(player: number): Uint8Array | null {
    return this.free(player) ? null : this.exp[player]!;
  }

  /** Bumped whenever what the player sees or has explored changes (render re-uploads its fog texture on change). */
  version(player: number): number {
    return (this.ver[player] ?? 0) + this.epoch;
  }

  /** Install the host's fog for this seat. The replica contains only known buildings. */
  setReplica(world: World, player: number, cells: Uint8Array): void {
    if (!this.started) this.start(world);
    this.revealAll = cells.length === 0;
    if (this.all) return;
    const vis = this.vis[player]!, exp = this.exp[player]!;
    for (let i = 0; i < cells.length; i++) {
      vis[i] = cells[i] === 2 ? 1 : 0;
      exp[i] = cells[i] ? 1 : 0;
    }
    this.markSeen(world, player, true);
    this.ver[player]!++;
  }

  /**
   * Let `player` (and its allies) see `radius` m around (x, z) for `seconds` (ruin rewards, alarms).
   * It shows from the player's next rebuild and marks the ground explored.
   */
  reveal(player: number, x: number, z: number, radius: number, seconds: number): void {
    if (!(player >= 0 && player < this.n) || !(radius > 0) || !(seconds > 0)) return;
    // The neutral side has no fog: its grid is never rebuilt, so the reveal would never be shown or dropped.
    if (this.started && this.fogged[player] === 0) return;
    this.reveals.push({ player, x, z, radius, until: this.time + seconds, shown: false });
  }

  /** Lift the fog for everyone (debug, a finished match). Queries then answer "visible" and grids are null. */
  get revealAll(): boolean {
    return this.all;
  }

  set revealAll(on: boolean) {
    if (this.all === on) return;
    this.all = on;
    this.epoch++;
  }

  // ---- Internals ----

  /** First tick: learn the neutral side and the teams, and rebuild everyone now, then staggered. */
  private start(world: World): void {
    this.started = true;
    const n = this.n;
    let fogged = 0;
    for (let p = 0; p < n; p++) {
      const neutral = world.players[p]?.neutral === true;
      this.fogged[p] = neutral ? 0 : 1;
      if (!neutral) fogged++;
      let mask = 0;
      for (let q = 0; q < n; q++) if (allied(world, p, q)) mask |= 1 << q;
      this.allyMask[p] = mask;
    }
    // Everyone is due now; after that the rebuilds spread over the period.
    let k = 0;
    for (let p = 0; p < n; p++) {
      if (this.fogged[p] === 0) continue;
      this.nextAt[p] = world.time - (k / fogged) * VISION_PERIOD;
      k++;
    }
  }

  /** No fog for this player: reveal-all, an unknown player, or the neutral side. */
  private free(player: number): boolean {
    return this.all || !(player >= 0 && player < this.n) || this.fogged[player] === 0;
  }

  private alliedTo(player: number, owner: number): boolean {
    return owner >= 0 && owner < MAX_VISION_PLAYERS && (this.allyMask[player]! & (1 << owner)) !== 0;
  }

  private cellIndex(x: number, z: number): number {
    const i = Math.floor(x / VISION_CELL);
    const j = Math.floor(z / VISION_CELL);
    if (!(i >= 0 && i < this.cols && j >= 0 && j < this.rows)) return -1;
    return j * this.cols + i;
  }

  private cellOn(grid: Uint16Array, x: number, z: number): boolean {
    const i = this.cellIndex(x, z);
    return i >= 0 && grid[i] !== 0;
  }

  /** The building's centre or any footprint corner is in a visible cell of `grid`. */
  private footprintIn(grid: Uint16Array, b: Building): boolean {
    const x = b.x;
    const z = b.z;
    if (this.cellOn(grid, x, z)) return true;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const hw = b.w * 0.5;
    const hd = b.d * 0.5;
    // Local (lx, lz) to world: (x + lx c + lz s, z - lx s + lz c).
    const ax = hw * c;
    const az = -hw * s;
    const bx = hd * s;
    const bz = hd * c;
    return (
      this.cellOn(grid, x + ax + bx, z + az + bz) ||
      this.cellOn(grid, x - ax + bx, z - az + bz) ||
      this.cellOn(grid, x + ax - bx, z + az - bz) ||
      this.cellOn(grid, x - ax - bx, z - az - bz)
    );
  }

  private expireReveals(t: number): void {
    const list = this.reveals;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i]!;
      // A reveal of a player without fog (asked before the first tick) is never shown: drop it on time too.
      if ((r.shown || this.fogged[r.player] === 0) && t >= r.until - EPS) list.splice(i, 1);
    }
  }

  /** Sight multipliers of the owners in `mask`: 1, or more with a finished vision wonder. */
  private sightMults(world: World, mask: number): void {
    const mult = this.mult;
    mult.fill(1);
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'wonder' || b.state !== 'done' || b.variant === null) continue;
      const o = b.owner;
      if (o < 0 || o >= MAX_VISION_PLAYERS || (mask & (1 << o)) === 0) continue;
      const def = getWonder(b.variant);
      if (def !== undefined && def.bonus === 'vision' && 1 + def.value > mult[o]!) mult[o] = 1 + def.value;
    }
  }

  /** Stamp every sight source `player` shares into the scratch grid, then commit it. */
  private rebuild(world: World, player: number): void {
    const g = this.scratch;
    g.fill(0);
    const mask = this.allyMask[player]!;
    this.sightMults(world, mask);
    const mult = this.mult;
    const map = this.map;
    const mean = this.meanHeight;
    const cols = this.cols;
    const rows = this.rows;
    const cell = VISION_CELL;

    // Squads: one disc per squad around its living soldiers' spread.
    const squads = world.squads;
    for (let q = 0; q < squads.length; q++) {
      const sq = squads[q]!;
      const o = sq.owner;
      // Visiting merchants do not scout for the player.
      if (sq.destroyed || sq.guest === true || sq.garrison >= 0 || o < 0 || o >= MAX_VISION_PLAYERS || (mask & (1 << o)) === 0) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      const soldiers = sq.soldiers;
      for (let i = 0; i < soldiers.length; i++) {
        const so = soldiers[i]!;
        if (!so.alive) continue;
        const x = so.pos.x;
        const z = so.pos.z;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      if (minX > maxX) continue;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const ex = maxX - minX;
      const ez = maxZ - minZ;
      const spread = 0.5 * Math.sqrt(ex * ex + ez * ez);
      const r = (unitSight(sq.type) + heightBonus(heightAt(map, cx, cz), mean)) * mult[o]! + spread;
      stampDisc(g, cols, rows, cell, cx, cz, r);
    }

    // Finished buildings, seeing from their walls out.
    const buildings = world.buildings;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]!;
      const o = b.owner;
      if (b.state !== 'done' || o < 0 || o >= MAX_VISION_PLAYERS || (mask & (1 << o)) === 0) continue;
      const r = (buildingSight(b) + heightBonus(heightAt(map, b.x, b.z), mean)) * mult[o]! + Math.max(b.w, b.d) * 0.5;
      stampDisc(g, cols, rows, cell, b.x, b.z, r);
    }

    // Held objectives (signal towers, the landmark's vision age).
    const objectives = world.objectives;
    for (let i = 0; i < objectives.length; i++) {
      const ob = objectives[i]!;
      const o = ob.owner;
      if (!(ob.sight > 0) || o < 0 || o >= MAX_VISION_PLAYERS || (mask & (1 << o)) === 0) continue;
      stampDisc(g, cols, rows, cell, ob.x, ob.z, ob.sight);
    }

    // Alarms and reveals.
    const reveals = this.reveals;
    for (let i = 0; i < reveals.length; i++) {
      const rv = reveals[i]!;
      if ((mask & (1 << rv.player)) === 0) continue;
      stampDisc(g, cols, rows, cell, rv.x, rv.z, rv.radius);
      if (rv.player === player) rv.shown = true;
    }

    this.commit(player);
    this.markSeen(world, player);
  }

  /** Copy the scratch grid in, explore what is visible, and bump the version when anything shows or hides. */
  private commit(player: number): void {
    const g = this.scratch;
    const cur = this.vis[player]!;
    const ex = this.exp[player]!;
    let changed = false;
    for (let i = 0, len = g.length; i < len; i++) {
      const now = g[i]!;
      const old = cur[i]!;
      if (now === old) continue;
      cur[i] = now;
      if (now !== 0 && old !== 0) continue;
      ex[i] = 1;
      changed = true;
    }
    if (changed) this.ver[player]!++;
  }

  /** Remember every building `player` sees now (and every allied one): they stay drawn as last seen. */
  private markSeen(world: World, player: number, known = false): void {
    const bit = 1 << player;
    const grid = this.vis[player]!;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      const id = b.id;
      if (id < 0) continue;
      if (id >= this.seen.length) {
        let size = this.seen.length * 2;
        while (size <= id) size *= 2;
        const grown = new Uint32Array(size);
        grown.set(this.seen);
        this.seen = grown;
      }
      if ((this.seen[id]! & bit) !== 0) continue;
      if (known || this.alliedTo(player, b.owner) || (!b.concealed && this.footprintIn(grid, b))) this.seen[id]! |= bit;
    }
  }
}
