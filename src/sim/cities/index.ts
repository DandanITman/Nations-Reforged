// Cities, territory, placement, farm slots, regions and deposits (docs/TECH.md section 22); rare
// resource sites keep buildings off them (section 31).
// The functions below are the contract; the work lives in the files next to this one.

import type { Vec2 } from '../../core/math';
import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import type { MapData, Deposit } from '../map/types';
import type { Building, City } from '../types';
import type { World } from '../World';
import { footX, footZ, pointInRect } from './geometry';

export { Territory, cityRadiusOf, pushesTerritory } from './territory';
export { borderSignature, borderSources, cityBorderRadius, techBorderBonus, type BorderSource } from './borders';
export { checkPlacement, checkPlacementOffFields, foundingInReach, mineDepositAt, nationBuildingProblem, wonderProblem, WOOD_RADIUS, WOOD_TREES, type PlaceCheck } from './placement';
export { fortProblem, fordNear, nearestEnemyHall, SIEGE_FORT_MIN } from './forts';
export { allied, hostile, teamOf } from './sides';
export { setFootprint, footprintCells, heldCells, repathAround, blockBatch, deferBlock } from './footprint';
export {
  planFarmSlots,
  farmSlotNear,
  unlockedFarmSlots,
  fieldProblem,
  refitFarmSlots,
  clearFieldsUnder,
  farmSiteAt,
  claimFarmSlot,
  FARM_SNAP,
  type FarmSlotRef,
  type FarmSite,
} from './farms';
export { nextCityName, CITY_NAMES } from './names';
export { cutTreesUnder, rareProblem, treesToCut } from './site';
export { snapPlacement, SNAP_REACH } from './snap';
export { houseLimit, housePop, houseProblem, housesIn } from './houses';
export { buildingSeenBy, depositIndexAt, depositShown, fillSeenMineOwners, mineDepositIndex, mineOn, OIL_FIRST_AGE, seenMineOwner } from './deposits';

/** Finished buildings a city needs for levels 2 to 5 (GDD 7, TECH 22.2). The Town Hall counts. */
export const CITY_LEVEL_BUILDINGS: readonly number[] = [5, 9, 14, 20];

/**
 * The 4 footprint corners of a building of `type` at (x, z) facing `rot`, for render and UI.
 * In local order (-x, -z), (+x, -z), (+x, +z), (-x, +z); local +z is the door side, forward(rot).
 * `w` and `d` override the type's size (pass a placed building's own Building.w and Building.d).
 */
export function footprintCorners(type: BuildingTypeId, x: number, z: number, rot: number, w?: number, d?: number): Vec2[] {
  const def = BUILDINGS[type];
  const hw = (w ?? def.w) * 0.5;
  const hd = (d ?? def.d) * 0.5;
  return [
    { x: footX(x, rot, -hw, -hd), z: footZ(z, rot, -hw, -hd) },
    { x: footX(x, rot, hw, -hd), z: footZ(z, rot, hw, -hd) },
    { x: footX(x, rot, hw, hd), z: footZ(z, rot, hw, hd) },
    { x: footX(x, rot, -hw, hd), z: footZ(z, rot, -hw, hd) },
  ];
}

/**
 * The building whose footprint contains (x, z), grown by `pad` meters, for picking (TECH 22.5).
 * The nearest centre wins where padded footprints overlap. Null when none.
 */
export function buildingAt(world: World, x: number, z: number, pad = 0): Building | null {
  let best: Building | null = null;
  let bestD = Infinity;
  const list = world.buildings;
  for (let k = 0; k < list.length; k++) {
    const b = list[k]!;
    if (!pointInRect(x, z, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, pad)) continue;
    const d = (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/**
 * City level 1 to 5 from the finished buildings it has (GDD 7): 5, 9, 14 and 20 for levels 2 to 5.
 * Only normal buildings count: wall pieces and standalone forts do not (TECH 23.1), and houses do not
 * either (play-test round 6: they are cheap and only raise the population cap).
 */
export function cityLevelFor(world: World, city: City): number {
  let n = 0;
  const list = world.buildings;
  for (let k = 0; k < list.length; k++) {
    const b = list[k]!;
    if (b.city === city.id && b.state === 'done' && BUILDINGS[b.type].kind === 'normal' && b.type !== 'house') n++;
  }
  let level = 1;
  for (const need of CITY_LEVEL_BUILDINGS) if (n >= need) level++;
  return level;
}

/** Region id at (x, z): the nearest region centre. -1 when the map has no regions. */
export function regionAt(map: MapData, x: number, z: number): number {
  const regions = map.regions;
  let best = -1;
  let bestD = Infinity;
  for (let k = 0; k < regions.length; k++) {
    const r = regions[k]!;
    const dx = r.x - x;
    const dz = r.z - z;
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = r.id;
    }
  }
  return best;
}

/** The deposit of `kind` (any kind when omitted) whose outcrop contains (x, z), or null. The nearest centre wins. */
export function depositAt(map: MapData, x: number, z: number, kind?: Deposit['kind']): Deposit | null {
  let best: Deposit | null = null;
  let bestD = Infinity;
  const list = map.deposits;
  for (let k = 0; k < list.length; k++) {
    const d = list[k]!;
    if (kind !== undefined && d.kind !== kind) continue;
    const dx = d.x - x;
    const dz = d.z - z;
    const dist2 = dx * dx + dz * dz;
    if (dist2 <= d.radius * d.radius && dist2 < bestD) {
      best = d;
      bestD = dist2;
    }
  }
  return best;
}
