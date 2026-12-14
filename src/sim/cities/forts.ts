// Standalone fort placement (docs/TECH.md section 23.2, GDD 8.7). Watch, border, supply and river forts
// go anywhere that is not enemy territory (own, allied or open ground); a river fort also needs a ford
// (Shallow water) close by; a siege fort goes on any ground near an enemy Town Hall but not on top of it.

import type { BuildingTypeId } from '../../data/buildings';
import { STANDALONE } from '../../data/forts';
import { TerrainKind, type MapData } from '../map/types';
import type { World } from '../World';
import { hostile } from './sides';

/** A siege fort keeps at least this far from every enemy Town Hall (m). */
export const SIEGE_FORT_MIN = STANDALONE.siegeMin;

/** True when a Shallow terrain vertex (a ford) lies within `r` meters of (x, z). */
export function fordNear(map: MapData, x: number, z: number, r: number): boolean {
  const res = map.heightRes;
  const hw = map.hw;
  const ix0 = Math.max(0, Math.floor((x - r) / res));
  const ix1 = Math.min(hw - 1, Math.ceil((x + r) / res));
  const iz0 = Math.max(0, Math.floor((z - r) / res));
  const iz1 = Math.min(map.hd - 1, Math.ceil((z + r) / res));
  const r2 = r * r;
  const kinds = map.kinds;
  for (let iz = iz0; iz <= iz1; iz++) {
    const dz = iz * res - z;
    for (let ix = ix0; ix <= ix1; ix++) {
      if (kinds[iz * hw + ix] !== TerrainKind.Shallow) continue;
      const dx = ix * res - x;
      if (dx * dx + dz * dz <= r2) return true;
    }
  }
  return false;
}

/**
 * Distance from (x, z) to the nearest standing Town Hall (site or done) of a city hostile to
 * `owner` (ruined cities left out), or Infinity when there is none.
 */
export function nearestEnemyHall(world: World, owner: number, x: number, z: number): number {
  let best = Infinity;
  const cities = world.cities;
  for (let k = 0; k < cities.length; k++) {
    const c = cities[k]!;
    if (c.ruined || !hostile(world, owner, c.owner)) continue;
    const th = world.getBuilding(c.townHall);
    const hx = th !== undefined ? th.x : c.x;
    const hz = th !== undefined ? th.z : c.z;
    const d = Math.hypot(hx - x, hz - z);
    if (d < best) best = d;
  }
  return best;
}

/**
 * The standalone fort rules beyond territory (checkPlacement keeps forts off enemy ground):
 * a river fort needs a ford within STANDALONE.riverFordDistance; a siege fort must stand within
 * STANDALONE.siegeReach of an enemy Town Hall and at least SIEGE_FORT_MIN from every one. '' when
 * fine, else short UI text. Other types always pass.
 */
export function fortProblem(world: World, owner: number, type: BuildingTypeId, x: number, z: number): string {
  if (type === 'river_fort') {
    return fordNear(world.map, x, z, STANDALONE.riverFordDistance) ? '' : 'Must be near a river ford';
  }
  if (type === 'siege_fort') {
    const d = nearestEnemyHall(world, owner, x, z);
    if (d < SIEGE_FORT_MIN) return 'Too close to the enemy Town Hall';
    if (!(d <= STANDALONE.siegeReach)) return 'Must be near an enemy Town Hall';
  }
  return '';
}
