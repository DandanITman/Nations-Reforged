// Structures shared by milestone 4 (docs/TECH.md section 23): default fields of new buildings and
// cities, which buildings can be attacked, damage and razing, and gates on the nav grid.
// Every module that creates a Building or City spreads these defaults in, so new fields stay set.

import { BUILDINGS, type BuildingTypeId } from '../data/buildings';
import { holdHall } from './capture/hall';
import { setFootprint } from './cities/footprint';
import { footMask } from './cities/geometry';
import { REPAIR_AFTER_HIT, REPAIR_AFTER_TORCH } from './economy/tuning';
import type { Building, City, StructureHitCause } from './types';
import type { World } from './World';
import { atPeace } from './peace';

/** Milestone 4 fields of a new Building of `type` (its type's footprint size, no fort info). */
export function structureDefaults(type: BuildingTypeId): Pick<Building, 'w' | 'd' | 'fort' | 'concealed' | 'hitAt' | 'variant' | 'researchQueue'> {
  const def = BUILDINGS[type];
  return { w: def.w, d: def.d, fort: null, concealed: false, hitAt: -Infinity, variant: null, researchQueue: [] };
}

/** Milestone 4 fields of a new City (no walls, not contested, no water point yet). */
export function cityDefaults(): Pick<
  City,
  'capture' | 'capturer' | 'unrestUntil' | 'shieldUntil' | 'patriotAge' | 'fortLayout' | 'fortEra' | 'fortStep' | 'water' | 'waterCut' | 'ruined' | 'bell'
> {
  return {
    capture: 0,
    capturer: -1,
    unrestUntil: -Infinity,
    shieldUntil: -Infinity,
    patriotAge: 0,
    fortLayout: null,
    fortEra: 0,
    fortStep: 0,
    water: null,
    waterCut: false,
    ruined: false,
    bell: false,
  };
}

/** A wall segment, gate or tower of a city ring. */
export const isPiece = (b: Building): boolean => BUILDINGS[b.type].kind === 'piece';

/**
 * Buildings an attack order may target and siege fire may damage (GDD 7.2: a city is one target):
 * wall pieces, standalone forts and Town Halls. Other city buildings change hands with the city. A
 * castle ditch piece is not one (play-test round 3): shots fly over it and only foot soldiers fill it.
 */
export const isStructure = (b: Building): boolean => {
  const kind = BUILDINGS[b.type].kind;
  // Shooting signatures can be targeted by siege engines, including the Grand Council.
  return (kind !== 'normal' && kind !== 'earthwork') || b.type === 'town_hall' || b.type === 'royal_keep' || !!b.council;
};

/**
 * Buildings an attack order may target (play-test round 2: armies burn any enemy building with
 * torches): every player building, sites too, but not map sites (signal towers, landmarks, dams).
 * Engines still pick only isStructure buildings by themselves.
 */
export const isTarget = (b: Building): boolean => BUILDINGS[b.type].kind !== 'site';

/**
 * Take `amount` integrity off a standing structure (site or done) and report it. At 0 it is razed.
 * Returns true when this hit razed it. `by` is the owner of the hit (-1 when unknown): a city's Town
 * Hall never goes below CAPTURE.hallBreakShare of its integrity, and the hit that takes it there breaks
 * it for `by` (sim/capture/hall.ts, play-test round 2).
 */
export function damageBuilding(
  world: World,
  b: Building,
  amount: number,
  cause: StructureHitCause,
  x: number,
  y: number,
  z: number,
  by = -1,
): boolean {
  if (atPeace(world) || b.state === 'razed' || !(amount > 0)) return false;
  const before = b.integrity;
  b.integrity = Math.max(0, b.integrity - amount);
  b.hitAt = world.time;
  holdRepair(world, b, cause);
  world.events.push({ kind: 'structureHit', building: b.id, owner: b.owner, cause, damage: amount, x, y, z }, world.tick);
  if (b.type === 'town_hall') holdHall(world, b, before, by);
  if (b.integrity > 0) return false;
  razeBuilding(world, b, false, cause);
  return true;
}

/**
 * Repair holds (play-test round 15): the time each hit building may be repaired again, by building.
 * Kept apart from `hitAt` (render and alerts read that for every hit). Not saved: replays rebuild it.
 */
const repairHolds = new WeakMap<World, WeakMap<Building, number>>();

/**
 * A hit of `cause` holds off repairs on `b` (TECH 23.2: a siege must be able to bring it down): a
 * siege or soldier hit for REPAIR_AFTER_HIT, a torch for REPAIR_AFTER_TORCH. The fire's own burn ticks
 * hold nothing, so builders can save a building once the torches stop (play-test round 15).
 */
function holdRepair(world: World, b: Building, cause: StructureHitCause): void {
  if (cause === 'fire') return;
  let holds = repairHolds.get(world);
  if (holds === undefined) {
    holds = new WeakMap();
    repairHolds.set(world, holds);
  }
  const until = world.time + (cause === 'torch' ? REPAIR_AFTER_TORCH : REPAIR_AFTER_HIT);
  if (!((holds.get(b) ?? -Infinity) >= until)) holds.set(b, until);
}

/** Seconds before `b` may be repaired after its last hit (0 when it may be now). Pure read. */
export function repairHoldLeft(world: World, b: Building): number {
  const until = repairHolds.get(world)?.get(b);
  return until === undefined ? 0 : Math.max(0, until - world.time);
}

/** When each building was last repaired (play-test round 15), for the fire look. Not saved: replays rebuild it. */
const repairs = new WeakMap<World, WeakMap<Building, number>>();

/** Builders repaired `b` this tick (economy/work.ts doWork). */
export function noteRepair(world: World, b: Building): void {
  let m = repairs.get(world);
  if (m === undefined) {
    m = new WeakMap();
    repairs.set(world, m);
  }
  m.set(b, world.time);
}

/**
 * True when builders have repaired `b` since its last hit (play-test round 15): repair puts out the
 * flames a battered timber building shows (render/effects/burning.ts burnLevel). Pure read.
 */
export function repairedSinceHit(world: World, b: Building): boolean {
  const t = repairs.get(world)?.get(b);
  return t !== undefined && t >= b.hitAt;
}

/**
 * Raze a building to its foundation (GDD 7.2): it stops working, opens its nav cells (a razed gate
 * opens to everyone) and stays as a foundation the owner can rebuild. The economy sends its workers
 * home and drops its routes; sim/forts drops traps hosted on it. `quiet` (play-test round 11, sim/demolish):
 * no `buildingRazed` event, for a building its owner deletes.
 */
export function razeBuilding(world: World, b: Building, quiet = false, cause?: StructureHitCause): void {
  if (b.state === 'razed') return;
  b.state = 'razed';
  b.integrity = 0;
  b.queue.length = 0;
  b.repeat = null;
  b.research = null;
  b.researchQueue.length = 0;
  delete b.floorProgress;
  delete b.project;
  if (b.council) delete b.council.due;
  b.concealed = false;
  setFootprint(world, b, false);
  setGate(world, b, false);
  if (quiet) return;
  world.events.push({ kind: 'buildingRazed', building: b.id, owner: b.owner, x: b.x, z: b.z, ...(cause ? { cause } : {}) }, world.tick);
}

/** Gate cells each world holds, by gate building id. */
const gates = new WeakMap<World, Map<number, Int32Array>>();

/**
 * Close (on) or open (off) a gate building's cells on the nav grid: closed to every player but the
 * gate's owner (TECH 23.3). Idempotent. sim/forts closes a gate when it is finished; razing opens it.
 */
export function setGate(world: World, b: Building, on: boolean): void {
  if (b.type !== 'gate') return;
  let byId = gates.get(world);
  if (byId === undefined) {
    byId = new Map();
    gates.set(world, byId);
  }
  const nav = world.map.nav;
  const cur = byId.get(b.id);
  if (!on) {
    if (cur !== undefined) {
      nav.setGate(cur, -1);
      byId.delete(b.id);
    }
    return;
  }
  if (cur !== undefined) return;
  const m = footMask(nav, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot);
  const cells = m.foot.slice(0, m.footCount);
  nav.setGate(cells, b.owner);
  byId.set(b.id, cells);
}
