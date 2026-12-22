// Objective effects (docs/TECH.md section 26.6): beacon fires burning on held signal towers, ruins
// explored, relics glowing as they are taken up, housed or dropped, coins over bribes, hires and the
// gold rush (for as long as it runs), the dam bursting with spray and foam running along the flood's
// edge, and a finished wonder. Effects passes it the objective events the viewer can see. Its own
// pools; fixed sizes, no allocations per frame (the flood's edge is found once, at construction).

import type { Rng } from '../../core/rng';
import { DAM } from '../../data/objectives';
import type { Objective, SimEvent } from '../../sim/types';
import type { World } from '../../sim/World';
import { SIGNAL_FIRE_Y } from '../buildings/kit/sites';
import { standLevel } from '../buildings/placement';
import type { BillboardLayer } from './BillboardLayer';
import type { Debris } from './Debris';
import { BEACON_FLARE, BEACON_SMOKE } from './Fires';
import type { FogFilter } from './fog';
import { structureTop } from './materials';
import { ObjectiveRecipes } from './objectiveRecipes';
import { Puffs } from './Puffs';

/** Pool sizes. The layers that draw these pools must have room for them on top of the others. */
export const OBJECTIVE_SMOKE_CAP = 1400;
export const OBJECTIVE_GLOW_CAP = 720;

/** At and above this strategic zoom small effects are hidden; held beacons still show their faint flare. */
const SMALL_HIDE = 0.5;
/** Lasting sources (beacons, the gold rush, the flood) emit within this distance of the view's ground focus (m). */
const EMIT_RANGE = 320;
/** Beacon emission per second: flames, cores, smoke, embers, and the flare (kept in strategic zoom). */
const BEACON_RATE = [11, 6, 2.6, 1.6, 8];
/** Beacon fire spread over the tower top (m), and its height when the tower has no building. */
const BEACON_SPREAD = 1;
const BEACON_BARE_TOP = 10;
/** Beacons and gold rushes tracked (by objective or event id). */
const SOURCE_TABLE = 64;
/** Gold rush: coin bursts per second over the mine while it runs. */
const RUSH_RATE = 2.2;
/** Payout events closer together than this (s) share one burst. */
const RUSH_EVENT_GAP = 0.6;
/** The dam: seconds of spray out of the breach, spray and mist rates per second. */
const BREACH_TIME = 16;
const BREACH_SPRAY = 45;
const BREACH_MIST = 3;
/** The flood edge foams from a little before the valley floods to this long after (s), this many puffs per second. */
const FOAM_LEAD = 1.5;
const FOAM_TIME = 18;
const FOAM_RATE = 90;

export class ObjectiveEffects {
  readonly smoke: Puffs;
  readonly glow: Puffs;
  readonly recipes: ObjectiveRecipes;

  private readonly world: World;
  private readonly rng: Rng;
  private readonly fog: FogFilter | null;
  // Beacons (by objective id) and gold rushes (by event id): emission accumulators.
  private readonly srcId = new Int32Array(SOURCE_TABLE).fill(-1);
  private readonly srcAcc = new Float32Array(SOURCE_TABLE * 5);
  private readonly rushId = new Int32Array(SOURCE_TABLE).fill(-1);
  private readonly rushAcc = new Float32Array(SOURCE_TABLE);
  private rushEventAt = -1e9;
  private time = 0;
  /** The beacon top found by beaconTop. */
  private bx = 0;
  private by = 0;
  private bz = 0;
  // The dam and its flood edge (height-grid vertex indices of flooded vertices next to dry ones).
  private readonly edges: Int32Array;
  private readonly damX: number;
  private readonly damZ: number;
  /** Downstream: from the dam toward the middle of the flood zone. */
  private readonly flowX: number;
  private readonly flowZ: number;
  /** Sim time the dam broke, or -1. */
  private brokeAt = -1;
  private breachAcc = 0;
  private mistAcc = 0;
  private foamAcc = 0;

  constructor(world: World, rng: Rng, bits: Debris, fog: FogFilter | null = null) {
    this.world = world;
    this.rng = rng;
    this.fog = fog;
    this.smoke = new Puffs(OBJECTIVE_SMOKE_CAP, rng);
    this.glow = new Puffs(OBJECTIVE_GLOW_CAP, rng);
    this.recipes = new ObjectiveRecipes(world, this.smoke, this.glow, bits, rng);
    const map = world.map;
    const flood = map.flood ?? null;
    this.edges = flood !== null ? floodEdges(map.hw, map.hd, flood.vertices, map.heights, map.waterLevel) : new Int32Array(0);
    this.damX = flood?.damX ?? 0;
    this.damZ = flood?.damZ ?? 0;
    let fx = 0;
    let fz = 1;
    if (flood !== null && flood.vertices.length > 0) {
      const res = world.map.heightRes;
      const hw = world.map.hw;
      let sx = 0;
      let sz = 0;
      for (const v of flood.vertices) {
        sx += (v % hw) * res;
        sz += Math.floor(v / hw) * res;
      }
      const dx = sx / flood.vertices.length - flood.damX;
      const dz = sz / flood.vertices.length - flood.damZ;
      const l = Math.sqrt(dx * dx + dz * dz);
      if (l > 1e-3) {
        fx = dx / l;
        fz = dz / l;
      }
    } else if (flood !== null) {
      fx = Math.sin(flood.damRot);
      fz = Math.cos(flood.damRot);
    }
    this.flowX = fx;
    this.flowZ = fz;
  }

  /** Flood edge points (for tests and debug). */
  get edgeCount(): number {
    return this.edges.length;
  }

  /** True while the flood spray or foam is running. */
  get flooding(): boolean {
    return this.brokeAt >= 0 && this.world.time - this.brokeAt < DAM.floodDelay + FOAM_TIME;
  }

  /** An objective event the viewer can see (Effects filters by fog first). */
  handle(e: SimEvent): void {
    const world = this.world;
    switch (e.kind) {
      case 'thievesPrize':
        if (e.prize === 'cart') this.recipes.coins(e.x, e.z, 6, 2);
        break;
      case 'ruinExplored':
        this.recipes.ruins(e.x, e.z);
        break;
      case 'relicTaken':
        this.recipes.relic(e.x, world.surfaceY(e.x, e.z), e.z, false);
        break;
      case 'relicHoused': {
        const b = world.getBuilding(e.building);
        if (b !== undefined) this.recipes.relic(b.x, world.surfaceY(b.x, b.z) + structureTop(b) * 0.4, b.z, true);
        break;
      }
      case 'relicDropped':
        this.recipes.relicDrop(e.x, e.z);
        break;
      case 'bribed':
      case 'mercenariesHired': {
        const o = world.getObjective(e.objective);
        if (o !== undefined) this.recipes.coins(o.x, o.z, e.kind === 'bribed' ? 10 : 6, 2);
        break;
      }
      case 'goldRush':
        // Payouts may come often: one burst per moment.
        if (this.time - this.rushEventAt >= RUSH_EVENT_GAP) {
          this.rushEventAt = this.time;
          this.recipes.coins(e.x, e.z, 6, 2);
        }
        break;
      case 'eventStarted':
        if (e.eventKind === 'goldRush' && this.shownAt(e.target, e.x, e.z)) this.recipes.goldShower(e.x, e.z);
        break;
      case 'damBroken':
        this.brokeAt = world.time;
        this.breachAcc = 0;
        this.mistAcc = 0;
        this.foamAcc = 0;
        if (this.fog === null || this.fog.at(e.x, e.z)) this.recipes.damBurst(e.x, e.z, this.flowX, this.flowZ, world.map.waterLevel);
        break;
      case 'wonderDone': {
        const b = world.getBuilding(e.building);
        if (b !== undefined && (this.fog === null || this.fog.building(b))) {
          this.recipes.wonder(b.x, b.z, Math.max(b.w, b.d), structureTop(b));
        }
        break;
      }
      case 'objectiveCaptured': {
        const o = world.getObjective(e.objective);
        if (o !== undefined && o.kind === 'signalTower' && this.holds(o)) {
          this.beaconTop(o);
          this.recipes.ignite(this.bx, this.by, this.bz);
        }
        break;
      }
      default:
        break;
    }
  }

  /** Age the pools, then burn held beacons, run the gold rush and the flood around the view focus (focusX, focusZ). */
  update(dt: number, focusX: number, focusZ: number, strategicT: number): void {
    this.time += dt;
    this.smoke.update(dt);
    this.glow.update(dt);
    const emit = strategicT < SMALL_HIDE;
    this.beacons(dt, focusX, focusZ, emit);
    if (!emit) return;
    this.goldRush(dt, focusX, focusZ);
    if (this.brokeAt >= 0) this.flood(dt, focusX, focusZ);
  }

  /** Smoke, spray, foam and dust into the normal-blend layer (between its begin and end). */
  writeSmoke(layer: BillboardLayer, strategicT: number): void {
    this.smoke.write(layer, strategicT);
  }

  /** Flames, glows and sparkles into the additive layer (between its begin and end). */
  writeGlow(layer: BillboardLayer, strategicT: number): void {
    this.glow.write(layer, strategicT);
  }

  // ---- Lasting sources ----

  /** A player (not the neutral side) holds objective `o`. */
  private holds(o: Objective): boolean {
    return o.owner >= 0 && this.world.players[o.owner]?.neutral !== true;
  }

  /** Effects at (x, z) of `owner` are shown. */
  private shownAt(owner: number, x: number, z: number): boolean {
    return this.fog === null || this.fog.friendly(owner) || this.fog.at(x, z);
  }

  /** Where objective `o`'s beacon burns: on its tower's brazier, into bx, by and bz. */
  private beaconTop(o: Objective): void {
    const b = o.building >= 0 ? this.world.getBuilding(o.building) : undefined;
    if (b !== undefined) {
      this.bx = b.x;
      this.bz = b.z;
      // The tower model stands at the building renderer's ground level, its coals SIGNAL_FIRE_Y above it.
      this.by =
        b.type === 'signal_tower'
          ? standLevel(this.world.map, b) + SIGNAL_FIRE_Y
          : this.world.surfaceY(b.x, b.z) + structureTop(b) + 0.4;
    } else {
      this.bx = o.x;
      this.bz = o.z;
      this.by = this.world.surfaceY(o.x, o.z) + BEACON_BARE_TOP;
    }
  }

  /** Beacon fires on held signal towers: flames, smoke and embers near the focus; a faint flare anywhere in strategic zoom. */
  private beacons(dt: number, focusX: number, focusZ: number, emit: boolean): void {
    const list = this.world.objectives;
    const r2 = EMIT_RANGE * EMIT_RANGE;
    for (let i = 0; i < list.length; i++) {
      const o = list[i]!;
      if (o.kind !== 'signalTower' || !this.holds(o)) continue;
      const b = o.building >= 0 ? this.world.getBuilding(o.building) : undefined;
      if (b !== undefined && b.state === 'razed') continue;
      if (!this.shownAt(o.owner, o.x, o.z)) continue;
      const ox = o.x - focusX;
      const oz = o.z - focusZ;
      const near = ox * ox + oz * oz <= r2;
      if (emit && !near) continue;
      const k = this.slot(this.srcId, o.id, this.srcAcc, 5);
      this.beaconTop(o);
      const rng = this.rng;
      const a = k * 5;
      const acc = this.srcAcc;
      if (emit) {
        let n = acc[a]! + dt * BEACON_RATE[0]!;
        for (; n >= 1; n -= 1) this.recipes.flame(this.bx, this.by, this.bz, BEACON_SPREAD);
        acc[a] = n;
        n = acc[a + 1]! + dt * BEACON_RATE[1]!;
        for (; n >= 1; n -= 1) this.recipes.core(this.bx, this.by, this.bz);
        acc[a + 1] = n;
        n = acc[a + 2]! + dt * BEACON_RATE[2]!;
        for (; n >= 1; n -= 1) {
          this.smoke.emit(BEACON_SMOKE, this.bx + (rng.next() - 0.5), this.by + 1.4, this.bz + (rng.next() - 0.5), 0, 0.8 + rng.next() * 0.8, 0, this.by - 1, 0.7);
        }
        acc[a + 2] = n;
        n = acc[a + 3]! + dt * BEACON_RATE[3]!;
        for (; n >= 1; n -= 1) this.recipes.ember(this.bx, this.by, this.bz);
        acc[a + 3] = n;
      }
      let n = acc[a + 4]! + dt * BEACON_RATE[4]!;
      for (; n >= 1; n -= 1) this.glow.emit(BEACON_FLARE, this.bx, this.by + 1.2, this.bz, 0, 0, 0, -1e9, 0.7 + 0.3 * rng.next());
      acc[a + 4] = n;
    }
  }

  /** Coins and sparkle over the mine of each gold rush that runs now. */
  private goldRush(dt: number, focusX: number, focusZ: number): void {
    const list = this.world.mapEvents;
    const r2 = EMIT_RANGE * EMIT_RANGE;
    for (let i = 0; i < list.length; i++) {
      const ev = list[i]!;
      if (ev.kind !== 'goldRush' || ev.state !== 'active') continue;
      const ox = ev.x - focusX;
      const oz = ev.z - focusZ;
      if (ox * ox + oz * oz > r2 || !this.shownAt(ev.target, ev.x, ev.z)) continue;
      const k = this.slot(this.rushId, ev.id, this.rushAcc, 1);
      let n = this.rushAcc[k]! + dt * RUSH_RATE;
      for (; n >= 1; n -= 1) this.recipes.coins(ev.x + (this.rng.next() - 0.5) * 4, ev.z + (this.rng.next() - 0.5) * 4, 3, 1.6 + this.rng.next());
      this.rushAcc[k] = n;
    }
  }

  /** The dam's breach sprays, then foam runs along the flood's edge where the viewer sees it. */
  private flood(dt: number, focusX: number, focusZ: number): void {
    const t = this.world.time - this.brokeAt;
    const waterY = this.world.map.waterLevel;
    const r2 = EMIT_RANGE * EMIT_RANGE;
    const dx = this.damX - focusX;
    const dz = this.damZ - focusZ;
    if (t < BREACH_TIME && dx * dx + dz * dz <= r2 && (this.fog === null || this.fog.at(this.damX, this.damZ))) {
      const env = 1 - t / BREACH_TIME;
      this.breachAcc += dt * BREACH_SPRAY * env;
      for (; this.breachAcc >= 1; this.breachAcc -= 1) this.recipes.breachSpray(this.damX, this.damZ, this.flowX, this.flowZ, waterY, 0.6 + env);
      this.mistAcc += dt * BREACH_MIST * env;
      for (; this.mistAcc >= 1; this.mistAcc -= 1) this.recipes.breachMist(this.damX, this.damZ, this.flowX, this.flowZ, waterY);
    }
    const ft = t - (DAM.floodDelay - FOAM_LEAD);
    const edges = this.edges;
    if (ft < 0 || ft > FOAM_TIME + FOAM_LEAD || edges.length === 0) return;
    // Strongest as the valley floods, then calming.
    const env = Math.min(1, ft / FOAM_LEAD) * Math.min(1, (FOAM_TIME + FOAM_LEAD - ft) / 6);
    this.foamAcc += dt * FOAM_RATE * env;
    const map = this.world.map;
    const hw = map.hw;
    const res = map.heightRes;
    for (; this.foamAcc >= 1; this.foamAcc -= 1) {
      const v = edges[Math.floor(this.rng.next() * edges.length)]!;
      const x = (v % hw) * res + (this.rng.next() - 0.5) * res;
      const z = Math.floor(v / hw) * res + (this.rng.next() - 0.5) * res;
      const ox = x - focusX;
      const oz = z - focusZ;
      if (ox * ox + oz * oz > r2 || (this.fog !== null && !this.fog.at(x, z))) continue;
      this.recipes.floodEdge(x, z, waterY);
    }
  }

  /** Slot of source `id` in `ids` (accumulators of `width` floats each, reset when it changes hands). */
  private slot(ids: Int32Array, id: number, acc: Float32Array, width: number): number {
    const k = id & (SOURCE_TABLE - 1);
    if (ids[k] !== id) {
      ids[k] = id;
      for (let j = 0; j < width; j++) acc[k * width + j] = this.rng.next();
    }
    return k;
  }
}

/**
 * Flooded height-grid vertices (of `vertices`, on an `hw` by `hd` grid) with a 4-neighbour that stays
 * dry: where the flood meets the land. With `heights` and `waterLevel`, a neighbour already under the
 * water (the river the flood joins) is not dry land, so no foam runs along open water.
 */
export function floodEdges(hw: number, hd: number, vertices: readonly number[], heights: ArrayLike<number> | null = null, waterLevel = -Infinity): Int32Array {
  const n = hw * hd;
  const inside = new Uint8Array(n);
  for (const v of vertices) if (v >= 0 && v < n) inside[v] = 1;
  if (heights !== null) {
    // Wet vertices count as flooded already.
    for (let i = 0; i < n && i < heights.length; i++) if (heights[i]! < waterLevel) inside[i] = 1;
  }
  const out: number[] = [];
  for (const v of vertices) {
    if (v < 0 || v >= n) continue;
    const ix = v % hw;
    const iz = (v - ix) / hw;
    const dry =
      (ix > 0 && inside[v - 1] === 0) ||
      (ix < hw - 1 && inside[v + 1] === 0) ||
      (iz > 0 && inside[v - hw] === 0) ||
      (iz < hd - 1 && inside[v + hw] === 0);
    if (dry) out.push(v);
  }
  return Int32Array.from(out);
}
