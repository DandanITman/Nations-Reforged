// Placement rules for the build cursor (docs/TECH.md section 22.5): default facing toward the nearest own
// Town Hall, 15 degree rotation steps, and farms snapping to free farm slots. Plain functions, no DOM.

import { wrapAngle } from '../core/math';
import { BUILDINGS, CITY_MIN_SPACING, FARMS_PER_LEVEL, type BuildingTypeId } from '../data/buildings';
import type { Cost } from '../data/resources';
import { hallCost } from '../sim/economy';
import type { Building, City, FarmSlot } from '../sim/types';
import type { World } from '../sim/World';

/** Q and E turn the ghost by this much (15 degrees). */
export const ROT_STEP = Math.PI / 12;
/**
 * A farm snaps to a free open slot of the nearest own city when the cursor is within this of the slot's
 * centre (m: half a field plus 1, so over the field). Elsewhere it goes where the cursor is (play-test round 10).
 */
export const FARM_SNAP_REACH = BUILDINGS.farm.w * 0.5 + 1;
/** Ghost positions snap to this grid (m), so a still hand gives a still ghost. */
export const PLACE_GRID = 0.5;

/** What `type` costs `player` now: the first new Town Hall skips its wealth (sim hallCost). */
export function buildCost(world: World, player: number, type: BuildingTypeId): Cost {
  return type === 'town_hall' ? hallCost(world, player) : BUILDINGS[type].cost;
}

/** Facing (radians) at (x, z) that looks toward (tx, tz). forward(f) = (sin f, cos f). */
export function faceToward(x: number, z: number, tx: number, tz: number): number {
  const dx = tx - x;
  const dz = tz - z;
  if (dx * dx + dz * dz < 1e-9) return 0;
  return Math.atan2(dx, dz);
}

/** `rot` turned by `steps` rotation steps (positive turns counter-clockwise seen from above, north up). */
export function rotateSteps(rot: number, steps: number): number {
  return wrapAngle(rot + steps * ROT_STEP);
}

/** Round to the placement grid. */
export function snapToGrid(v: number, step = PLACE_GRID): number {
  return Math.round(v / step) * step;
}

/** `player`'s finished or rising Town Hall nearest (x, z), excluding `skip`, or null. */
export function nearestOwnTownHall(world: World, player: number, x: number, z: number): Building | null {
  let best: Building | null = null;
  let bestD2 = Infinity;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.owner !== player || b.type !== 'town_hall' || b.state === 'razed') continue;
    const dx = b.x - x;
    const dz = b.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = b;
    }
  }
  return best;
}

/** `player`'s city nearest (x, z), or null. */
export function nearestOwnCity(world: World, player: number, x: number, z: number): City | null {
  let best: City | null = null;
  let bestD2 = Infinity;
  const list = world.cities;
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    if (c.owner !== player) continue;
    const dx = c.x - x;
    const dz = c.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = c;
    }
  }
  return best;
}

/** True when no farm stands on a slot (a razed ruin still holds it until it is rebuilt or cleared). */
export function slotFree(world: World, slot: FarmSlot): boolean {
  return slot.building < 0 || world.getBuilding(slot.building) === undefined;
}

/** How many of a city's farm slots (the first ones, nearest the Town Hall) its level opens. */
export function unlockedSlots(city: City): number {
  const i = Math.max(0, Math.min(FARMS_PER_LEVEL.length - 1, city.level));
  return Math.min(city.farmSlots.length, FARMS_PER_LEVEL[i] ?? 0);
}

/** The free open farm slot of `city` nearest (x, z), or null when every one is taken. `skip` drops more. */
export function nearestFreeSlot(
  world: World,
  city: City,
  x: number,
  z: number,
  skip?: (s: FarmSlot) => boolean,
): FarmSlot | null {
  let best: FarmSlot | null = null;
  let bestD2 = Infinity;
  const open = unlockedSlots(city);
  for (let i = 0; i < open; i++) {
    const s = city.farmSlots[i]!;
    if (!slotFree(world, s) || (skip && skip(s))) continue;
    const dx = s.x - x;
    const dz = s.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = s;
    }
  }
  return best;
}

/** Number of free open farm slots in a city. */
export function freeSlotCount(world: World, city: City): number {
  let n = 0;
  const open = unlockedSlots(city);
  for (let i = 0; i < open; i++) if (slotFree(world, city.farmSlots[i]!)) n++;
  return n;
}

/** Cities `player` has, plus Town Hall sites still rising (both count toward the city limit). */
export function cityCount(world: World, player: number): number {
  let n = 0;
  for (const c of world.cities) if (c.owner === player) n++;
  for (const b of world.buildings) if (b.owner === player && b.type === 'town_hall' && b.state === 'site') n++;
  return n;
}

/**
 * True when a Town Hall site of any player stands within CITY_MIN_SPACING of (x, z). checkPlacement only
 * spaces new halls from founded cities; the build order also refuses a spot this close to a rising hall.
 */
export function nearHallSite(world: World, x: number, z: number): boolean {
  const r2 = CITY_MIN_SPACING * CITY_MIN_SPACING;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type !== 'town_hall' || b.state !== 'site') continue;
    const dx = b.x - x;
    const dz = b.z - z;
    if (dx * dx + dz * dz < r2) return true;
  }
  return false;
}

/** True when every own city already has its quota of a per-city building (sites count). */
export function everyCityHas(world: World, player: number, type: BuildingTypeId): boolean {
  const per = BUILDINGS[type].perCity;
  if (per <= 0 || type === 'town_hall') return false;
  let cities = 0;
  for (const c of world.cities) {
    if (c.owner !== player) continue;
    cities++;
    let n = 0;
    for (const b of world.buildings) if (b.city === c.id && b.type === type && b.state !== 'razed') n++;
    if (n < per) return false;
  }
  return cities > 0;
}

/**
 * Where a farm placed near the cursor (x, z) goes: the nearest free open slot of the nearest own city,
 * when the cursor is within FARM_SNAP_REACH of it. Null when there is no such slot (the farm then goes
 * where the cursor is, placed by hand).
 */
export function snapFarm(
  world: World,
  player: number,
  x: number,
  z: number,
  skip?: (s: FarmSlot) => boolean,
): FarmSlot | null {
  const city = nearestOwnCity(world, player, x, z);
  if (!city) return null;
  const slot = nearestFreeSlot(world, city, x, z, skip);
  if (!slot) return null;
  const dx = slot.x - x;
  const dz = slot.z - z;
  return dx * dx + dz * dz <= FARM_SNAP_REACH * FARM_SNAP_REACH ? slot : null;
}

/** Default facing of a farm placed by hand at (x, z): the nearest own Town Hall's, like its fields, else `fallback`. */
export function farmFacing(world: World, player: number, x: number, z: number, fallback: number): number {
  const th = nearestOwnTownHall(world, player, x, z);
  return th ? th.rot : fallback;
}

/**
 * Default facing for a new building at (x, z): toward the nearest own Town Hall, else `fallback`
 * (the caller passes a facing toward the camera).
 */
export function defaultFacing(world: World, player: number, x: number, z: number, fallback: number): number {
  const th = nearestOwnTownHall(world, player, x, z);
  if (!th) return fallback;
  const dx = th.x - x;
  const dz = th.z - z;
  // On top of the hall (placing a hall, or right next to it): keep the fallback.
  if (dx * dx + dz * dz < 4) return fallback;
  return faceToward(x, z, th.x, th.z);
}
