// Sight radii (docs/TECH.md section 24.5): by a unit's role or line, by a building's type, and the
// height bonus above the map's mean ground.

import { BUILDINGS } from '../../data/buildings';
import { SIEGE_CAMP } from '../../data/camps';
import type { UnitTypeDef } from '../../data/units';
import { BUILDING_SIGHT, HEIGHT_SIGHT_MAX, HEIGHT_SIGHT_PER_M, UNIT_SIGHT } from '../../data/vision';
import type { Building } from '../types';

/** Base sight (m) of a squad of this type: scouts far, generals and cavalry well, siege crews little. */
export function unitSight(t: UnitTypeDef): number {
  if (t.special === 'general') return UNIT_SIGHT.general;
  switch (t.role) {
    case 'military':
      break;
    case 'scout':
      return UNIT_SIGHT.scout;
    case 'priest':
      return UNIT_SIGHT.priest;
    default:
      return UNIT_SIGHT.citizen;
  }
  if (t.gun !== null || t.line === 'siege' || t.line === 'artillery') return UNIT_SIGHT.siege;
  if (t.mount === 'horse' || t.mount === 'chariot' || t.line === 'lightCav' || t.line === 'heavyCav') return UNIT_SIGHT.cavalry;
  return UNIT_SIGHT.infantry;
}

/** Base sight (m) of a finished building: Town Halls and towers far, forts further, watch forts furthest. */
export function buildingSight(b: Building): number {
  switch (b.type) {
    case 'town_hall':
      return BUILDING_SIGHT.town_hall;
    case 'tower':
      return BUILDING_SIGHT.tower;
    case 'watch_fort':
      return BUILDING_SIGHT.watch_fort;
    case 'siege_camp':
      return SIEGE_CAMP.sight;
  }
  return BUILDINGS[b.type].kind === 'fort' ? BUILDING_SIGHT.fort : BUILDING_SIGHT.normal;
}

/** Extra sight (m) for standing `y` m high on a map whose mean ground height is `mean` (capped, never negative). */
export function heightBonus(y: number, mean: number): number {
  const b = (y - mean) * HEIGHT_SIGHT_PER_M;
  return b <= 0 ? 0 : b >= HEIGHT_SIGHT_MAX ? HEIGHT_SIGHT_MAX : b;
}
