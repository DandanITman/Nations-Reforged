// Fog of war for effects and sounds (docs/TECH.md sections 24.5 and 24.7): what the viewer (the human
// player) is shown and hears. Effects of enemy squads the viewer cannot see, and projectiles whose
// shooter and impact are both hidden, are neither drawn nor heard. Everything the viewer's own side
// (and allies) does always is. Plain TypeScript, no three.js: Effects and GameAudio each keep one.
// Asks world.vision (which sees everything until the vision module lands). No allocations per frame.

import { RANGED } from '../../data/weapons';
import { allied } from '../../sim/cities/sides';
import type { Building, Projectile, SimEvent, Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { SoldierFinder } from './soldiers';

/** Projectiles remembered by id (ids are handed out in order, so slots never collide in flight). */
const MEMO = 4096;
const MEMO_MASK = MEMO - 1;
/** Squads whose visibility is remembered for the current frame. */
const SQUAD_MEMO = 1024;
/** Where seen projectiles ended, for the structure hits they caused (a splash reports its burst point). */
const STRIKES = 32;
const STRIKE_NEAR = 8;

export class FogFilter {
  readonly viewer: number;
  /** Per index of the projectile list given to `update`: 1 when it is drawn and heard. */
  mask = new Uint8Array(1024);

  private readonly world: World;
  private readonly friends: Uint8Array;
  private readonly finder: SoldierFinder;
  private readonly pIds = new Int32Array(MEMO).fill(-1);
  /** 1 when the projectile's shooter was seen (or is friendly). */
  private readonly pSeen = new Uint8Array(MEMO);
  private readonly sqIds = new Int32Array(SQUAD_MEMO).fill(-1);
  private readonly sqFrame = new Int32Array(SQUAD_MEMO).fill(-1);
  private readonly sqShown = new Uint8Array(SQUAD_MEMO);
  private readonly sTick = new Int32Array(STRIKES).fill(-1 << 30);
  private readonly sX = new Float32Array(STRIKES);
  private readonly sZ = new Float32Array(STRIKES);
  private sNext = 0;
  private frame = 0;

  constructor(world: World, viewer: number) {
    this.world = world;
    this.viewer = viewer;
    this.finder = new SoldierFinder(world);
    const n = Math.max(1, world.players.length);
    this.friends = new Uint8Array(n);
    for (let p = 0; p < n; p++) this.friends[p] = viewer >= 0 && allied(world, viewer, p) ? 1 : 0;
  }

  /** The viewer or an ally (never the neutral side). */
  friendly(owner: number): boolean {
    return owner >= 0 && owner < this.friends.length && this.friends[owner] === 1;
  }

  /** The viewer sees (x, z) now. */
  at(x: number, z: number): boolean {
    return this.viewer < 0 || this.world.vision.visible(this.viewer, x, z);
  }

  /** Effects of squad `sq` are shown: a friendly squad, or one with a soldier the viewer sees (once per frame per squad). */
  squad(sq: Squad): boolean {
    if ((sq.guest !== true && this.friendly(sq.owner)) || this.viewer < 0) return true;
    const k = sq.id & (SQUAD_MEMO - 1);
    if (this.sqIds[k] === sq.id && this.sqFrame[k] === this.frame) return this.sqShown[k] === 1;
    const shown = this.world.vision.squadVisible(this.viewer, sq);
    this.sqIds[k] = sq.id;
    this.sqFrame[k] = this.frame;
    this.sqShown[k] = shown ? 1 : 0;
    return shown;
  }

  /** Squad `id`'s effects are shown (false when it is gone). */
  squadId(id: number): boolean {
    const sq = this.world.getSquad(id);
    return sq !== undefined && this.squad(sq);
  }

  /** Effects at building `b` (smoke, work, fire) are shown: a friendly one, or its centre is seen now. */
  building(b: Building): boolean {
    return this.friendly(b.owner) || this.at(b.x, b.z);
  }

  /**
   * Start a frame: remember new projectiles (whether their shooter was seen as they left) and fill
   * `mask` for `list`: shown when friendly, its shooter was seen, or where it is now is seen.
   */
  update(list: readonly Projectile[]): void {
    this.frame++;
    if (this.mask.length < list.length) {
      let n = this.mask.length;
      while (n < list.length) n *= 2;
      this.mask = new Uint8Array(n);
    }
    const mask = this.mask;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      const k = p.id & MEMO_MASK;
      if (this.pIds[k] !== p.id) {
        this.pIds[k] = p.id;
        this.pSeen[k] = this.friendly(p.owner) || this.at(p.px, p.pz) ? 1 : 0;
      }
      mask[i] = this.pSeen[k] === 1 || this.at(p.x, p.z) ? 1 : 0;
    }
  }

  /**
   * Whether event `e` is shown and heard. Notices and map-wide events (announcements, the dam, wonders,
   * countdowns) always are; their cues pick who hears them.
   */
  seen(e: SimEvent): boolean {
    const world = this.world;
    switch (e.kind) {
      case 'shot': {
        const sq = world.getSquad(e.squad);
        const ok = (sq !== undefined && this.friendly(sq.owner)) || this.at(e.x, e.z);
        this.remember(e.projectile, ok);
        return ok;
      }
      case 'structureShot': {
        const b = world.getBuilding(e.building);
        const ok = (b !== undefined && this.friendly(b.owner)) || this.at(e.x, e.z);
        this.remember(e.projectile, ok);
        return ok;
      }
      case 'canister': {
        const sq = world.getSquad(e.squad);
        if ((sq !== undefined && this.friendly(sq.owner)) || this.at(e.x, e.z)) return true;
        // The cone ends among the men it strikes.
        const d = RANGED.cannon.canisterRange * 0.5;
        return this.at(e.x + Math.sin(e.dir) * d, e.z + Math.cos(e.dir) * d);
      }
      case 'impact': {
        const k = e.projectile & MEMO_MASK;
        if ((this.pIds[k] === e.projectile && this.pSeen[k] === 1) || (e.target >= 0 && this.soldierFriendly(e.target))) {
          this.strike(e.tick, e.x, e.z);
          return true;
        }
        return this.at(e.x, e.z);
      }
      case 'bounce': {
        const k = e.projectile & MEMO_MASK;
        return (this.pIds[k] === e.projectile && this.pSeen[k] === 1) || this.at(e.x, e.z);
      }
      case 'swing':
        return this.soldier(e.target) || this.soldier(e.attacker);
      case 'wound':
      case 'healed':
      case 'death':
      case 'knockdown':
        return this.soldier(e.soldier);
      case 'reinforced':
        return this.friendly(e.owner) || this.at(e.x, e.z);
      case 'retreatCaught':
        return this.friendly(e.owner) || this.at(e.x, e.z);
      case 'chargeImpact':
        return this.squadFriendly(e.squad) || this.squadFriendly(e.target) || this.at(e.x, e.z);
      case 'rankUp':
        return this.squadId(e.squad);
      case 'squadDestroyed':
        return this.friendly(e.owner) || this.at(e.x, e.z);
      case 'buildingPlaced':
      case 'buildingDone':
      case 'unitTrained': {
        if (this.friendly(e.owner)) return true;
        const b = world.getBuilding(e.building);
        return b !== undefined && this.at(b.x, b.z);
      }
      case 'tradeArrived':
      case 'delivered':
      case 'buildingRazed':
      case 'buildingDeleted':
      case 'trapFired':
      case 'thievesFound':
      case 'thievesBeaten':
      case 'thievesPrize':
      case 'thievesLeft':
      case 'ruinExplored':
      case 'relicDropped':
      case 'goldRush':
      case 'fieldworkRazed':
        return this.friendly(e.owner) || this.at(e.x, e.z);
      case 'structureHit': {
        const b = world.getBuilding(e.building);
        return (b !== undefined && this.friendly(b.owner)) || this.at(e.x, e.z) || this.struckNear(e.tick, e.x, e.z);
      }
      case 'fieldworkHit':
        return this.friendly(e.owner) || this.at(e.x, e.z) || this.struckNear(e.tick, e.x, e.z);
      case 'torchThrown':
        // Like a shot: a friendly thrower, or the throw or its landing seen.
        return this.squadFriendly(e.squad) || this.at(e.x, e.z) || this.at(e.tx, e.tz);
      case 'cityCaptured':
        return this.friendly(e.from) || this.friendly(e.to) || this.at(e.x, e.z);
      case 'cityDestroyed':
        return this.friendly(e.owner) || this.friendly(e.by) || this.at(e.x, e.z);
      case 'signal':
        return this.friendly(e.owner) || this.at(e.x, e.z);
      case 'castleRevealed': {
        if (this.friendly(e.owner)) return true;
        const city = world.getCity(e.city);
        if (city !== undefined && this.friendly(city.owner)) return true;
        const b = world.getBuilding(e.building);
        return b !== undefined && this.at(b.x, b.z);
      }
      case 'lastBell':
        return this.friendly(e.owner) || this.friendly(e.by) || this.at(e.x, e.z);
      case 'generalDied':
      case 'skillUsed':
      case 'heroAbility':
      case 'cryPaid':
      case 'warMove':
      case 'abilityUsed':
      case 'heroFell':
        return this.friendly(e.owner) || this.at(e.x, e.z);
      case 'fieldworkDone': {
        if (this.friendly(e.owner)) return true;
        const f = world.getFieldwork(e.fieldwork);
        return f !== undefined && this.at(f.x, f.z);
      }
      case 'bell': {
        if (this.friendly(e.owner)) return true;
        const city = world.getCity(e.city);
        return city !== undefined && this.at(city.x, city.z);
      }
      case 'trapDisarmed':
        return this.friendly(e.owner) || this.friendly(e.by) || this.at(e.x, e.z);
      case 'objectiveCaptured':
        return this.friendly(e.owner) || this.friendly(e.from) || this.at(e.x, e.z);
      case 'objectiveLost':
        return this.friendly(e.owner) || this.friendly(e.by) || this.at(e.x, e.z);
      case 'bribed':
      case 'mercenariesHired': {
        if (this.friendly(e.owner)) return true;
        const o = world.getObjective(e.objective);
        return o !== undefined && this.at(o.x, o.z);
      }
      case 'relicTaken':
        return this.friendly(e.owner) || this.friendly(e.from) || this.at(e.x, e.z);
      case 'relicHoused': {
        if (this.friendly(e.owner)) return true;
        const b = world.getBuilding(e.building);
        return b !== undefined && this.at(b.x, b.z);
      }
      case 'eventStarted':
        // Raiders arriving at, or a gold rush paying, someone else: only where the viewer sees it.
        return this.friendly(e.target) || this.at(e.x, e.z);
      default:
        return true;
    }
  }

  // ---- Helpers ----

  private remember(projectile: number, seen: boolean): void {
    if (projectile < 0) return;
    const k = projectile & MEMO_MASK;
    this.pIds[k] = projectile;
    this.pSeen[k] = seen ? 1 : 0;
  }

  /** A projectile the viewer saw ended at (x, z) in tick `tick`. */
  private strike(tick: number, x: number, z: number): void {
    const i = this.sNext;
    this.sNext = (i + 1) % STRIKES;
    this.sTick[i] = tick;
    this.sX[i] = x;
    this.sZ[i] = z;
  }

  /** A seen projectile ended near (x, z) in tick `tick` (a structure hit right after its impact). */
  private struckNear(tick: number, x: number, z: number): boolean {
    const r2 = STRIKE_NEAR * STRIKE_NEAR;
    for (let i = 0; i < STRIKES; i++) {
      if (this.sTick[i] !== tick) continue;
      const dx = this.sX[i]! - x;
      const dz = this.sZ[i]! - z;
      if (dx * dx + dz * dz <= r2) return true;
    }
    return false;
  }

  /** Soldier `id` belongs to a friendly squad. */
  private soldierFriendly(id: number): boolean {
    return this.finder.find(id) && this.friendly(this.finder.squad!.owner);
  }

  /** Soldier `id` is friendly or stands where the viewer sees. False when he is not found. */
  private soldier(id: number): boolean {
    const f = this.finder;
    if (!f.place(id, 1)) return false;
    return this.friendly(f.squad!.owner) || this.at(f.x, f.z);
  }

  private squadFriendly(id: number): boolean {
    const sq = this.world.getSquad(id);
    return sq !== undefined && this.friendly(sq.owner);
  }
}
