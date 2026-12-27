// Skirmish start (docs/TECH.md section 22.3): a finished capital Town Hall at the player's start
// area facing the map centre, its city with farm slots planned and territory, 6 citizens and a
// scout of the player's nation, START_RESOURCES and the Ancient age.

import { localToWorld } from '../../core/math';
import { LAST_AGE } from '../../data/ages';
import { START_RESOURCE_SCALE } from '../../data/maps';
import { RESOURCES } from '../../data/resources';
import type { NationId } from '../../data/nations';
import { UNIT_TYPES, type UnitRole } from '../../data/units';
import type { Building } from '../types';
import type { World } from '../World';
import { placeBuilding } from './construction';
import { foundCity } from './growth';
import { advanceAgeLines } from './lines';
import { nationOf, refreshPlayer, spawnFor } from './players';
import { econOf } from './state';
import { doorOf, nearestFor } from './work';

/** Citizens each player starts with (GDD 13.3: a faster start). */
export const START_CITIZENS = 6;

/** Type id of a nation's civil unit of `role`. */
export function civilTypeId(nation: NationId, role: Exclude<UnitRole, 'military'>): string {
  const t = UNIT_TYPES.find((u) => u.nation === nation && u.role === role);
  if (t === undefined) throw new Error(`No ${role} for ${nation}`);
  return t.id;
}

/**
 * Where the first people stand, from a point 3 m before the hall's door: to its left, ahead, and which way they
 * look (degrees from the hall's facing). Three talk on one side of the door, two on the other and one stands by
 * himself, all inside a palisade round the hall and clear of its gatehouse roof (England, Kievan Rus). The last three are
 * the Chinese start's extra hands (sim/starts.ts).
 */
export const START_SPOTS: readonly (readonly [number, number, number])[] = [
  [-5.2, -0.9, 60], [-3.5, -1.5, -50], [-3.9, 0.3, 190],
  [5.4, -1.6, 40], [6.9, -0.7, 240],
  [7.7, -4.4, 30],
  [-1.2, 2.6, 80], [0.5, 3.1, 260], [-0.5, 4.4, 175],
];

const spot = { x: 0, z: 0 };

/** Put start citizen `i` on his spot (START_SPOTS) before the door of `hall`. */
export function placeCitizen(world: World, hall: Building, i: number): void {
  const [side, ahead, look] = START_SPOTS[i % START_SPOTS.length]!;
  doorOf(world, hall, 3, spot);
  const p = localToWorld({ x: spot.x, z: spot.z }, hall.rot, side, ahead);
  if (!nearestFor(world, hall.owner, p.x, p.z, 20, spot)) return;
  spawnFor(world, hall.owner, civilTypeId(nationOf(world, hall.owner), 'citizen'), spot.x, spot.z, hall.rot + (look * Math.PI) / 180);
}

/** Give a player their skirmish start: capital Town Hall at their start area, citizens and a scout. */
export function setupSkirmishPlayer(world: World, player: number): void {
  const map = world.map;
  if (map.starts.length === 0 || world.playerStates[player] === undefined) return;
  // The neutral side (city-states, raiders) gets no start (sim/objectives places its cities).
  if (world.players[player]?.neutral === true) return;
  // Lobby rules (GDD 15): starting age and resources.
  const ps0 = world.player(player);
  const scale = START_RESOURCE_SCALE[world.rules.resources];
  for (const r of RESOURCES) ps0.resources[r] = Math.round(ps0.resources[r] * scale);
  const startAge = Math.max(1, Math.min(world.rules.startAge, world.rules.lastAge, LAST_AGE));
  if (startAge > ps0.age) {
    ps0.age = startAge;
    advanceAgeLines(world, player, true);
  }
  const start = map.starts[player] ?? map.starts[player % map.starts.length]!;
  const cx = map.width / 2 - start.x;
  const cz = map.depth / 2 - start.z;
  const rot = cx * cx + cz * cz > 1e-6 ? Math.atan2(cx, cz) : 0;
  const st = econOf(world);

  const th = placeBuilding(world, player, 'town_hall', start.x, start.z, rot, -1, true);
  foundCity(world, st, th, true);
  refreshPlayer(world, player);

  // The people stand about before the door, the scout a little ahead.
  const nation = nationOf(world, player);
  for (let i = 0; i < START_CITIZENS; i++) placeCitizen(world, th, i);
  doorOf(world, th, 3, spot);
  const p = localToWorld({ x: spot.x, z: spot.z }, rot, 0, 9);
  if (nearestFor(world, player, p.x, p.z, 20, spot)) spawnFor(world, player, civilTypeId(nation, 'scout'), spot.x, spot.z, rot);
  let pop = 0;
  for (const sq of world.squads) if (sq.owner === player && !sq.destroyed) pop += sq.levyPop ?? sq.type.pop;
  world.player(player).pop = pop;
}
