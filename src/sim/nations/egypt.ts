// Egypt's uniques (play-test round 10b, data/egypt.ts; builder japan-egypt): plenty and chariots.
//   Nile Granaries: farms by the water make more food (economy/work.ts), cities with their water heal
//     faster (economy/cityHeal.ts).
//   Chariot Runners: chariot charges kill more of the men they knock flat (combat/charge.ts).
//   Ta-Seti Bowmen: the Arrow Storm button (ability effects/arrowStorm.ts; combat/ranged.ts reads stormRate).
//   Furusiyya: shooting on the move (./onTheMove.ts).
//   Naft Fire: longer pot range (combat/gear.ts potRange) and burning men (combat/projectiles.ts burst).
//   Desert Heat: enemies out of supply in Egyptian land tire faster (combat/condition.ts).
// Reads are allocation free: they run per blow, per shot and per squad each tick.

import { ARROW_STORM, CHARIOT_RUNNERS, DESERT_HEAT, NAFT, NILE } from '../../data/egypt';
import { live } from '../abilities/state';
import { hostile } from '../cities/sides';
import { farmNearWater } from '../signature/state';
import type { Building, City, Squad } from '../types';
import type { World } from '../World';
import { nationFx } from './common';

/** Nile Granaries: food multiplier of farm `b` of `owner` (1 away from water or without it). */
export function nileFood(world: World, owner: number, b: Building): number {
  if (b.type !== 'farm' || !nationFx(world, owner).nileGranaries) return 1;
  return farmNearWater(world, b) ? NILE.food : 1;
}

/** Nile Granaries: rest healing multiplier of `owner`'s squad resting in `city` (it has its water). */
export function nileHeal(world: World, owner: number, city: City | null): number {
  return city !== null && city.water !== null && !city.waterCut && nationFx(world, owner).nileGranaries ? NILE.heal : 1;
}

/** Chariot Runners: the kill chance of a knockdown by squad `sq`'s chariot charge, or -1 when the rule does not apply. */
export function runnersKill(world: World, sq: Squad): number {
  return sq.type.mount === 'chariot' && nationFx(world, sq.owner).chariotRunners ? CHARIOT_RUNNERS.kill : -1;
}

/** Arrow Storm: reload time multiplier of the squad's shots (1 / ARROW_STORM.rate while it lasts). */
export const stormRate = (sq: Squad): number => (live(sq, 'arrowStorm') ? 1 / ARROW_STORM.rate : 1);

/** Naft Fire: true when `owner`'s fire pots set men alight. */
export const naftFire = (world: World, owner: number): boolean => nationFx(world, owner).naftFire;

/** Naft Fire: chance a living enemy at share `u` (1 at the burst, 0 at its edge) of the splash catches fire. */
export const naftIgnite = (u: number): number => NAFT.ignite * u;

/**
 * Desert Heat: fatigue gain multiplier of squad `sq`. An enemy squad out of supply (Squad.supplyCut above
 * 0) standing in the land of an Egyptian player with Desert Heat tires DESERT_HEAT.tire times as fast.
 */
export function desertHeat(world: World, sq: Squad): number {
  if (sq.supplyCut <= 0) return 1;
  const o = world.territory.ownerAt(sq.anchor.x, sq.anchor.z);
  if (o < 0 || o === sq.owner || !nationFx(world, o).desertHeat || !hostile(world, o, sq.owner)) return 1;
  return DESERT_HEAT.tire;
}
