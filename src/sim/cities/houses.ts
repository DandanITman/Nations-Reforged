// Houses (play-test round 6): small cheap buildings that raise the population cap. Each finished House
// adds HOUSE_POP; a city takes up to HOUSES_PER_LEVEL by its level (sites count toward the limit), and
// only that many finished ones add to the cap, so a city that drops a level keeps no extra houses' worth.
// The bonus belongs to the city's owner: a captured city's houses move with it, razed ones give nothing.

import { houseCapacity, HOUSES_PER_LEVEL } from '../../data/buildings';
import type { City } from '../types';
import type { World } from '../World';

/** Most houses a city takes at its level. */
export const houseLimit = (city: City): number => HOUSES_PER_LEVEL[Math.max(1, Math.min(5, city.level))] ?? 0;

/** Houses of a city: `placed` counts sites and finished ones (not razed), `done` finished ones. */
export function housesIn(world: World, city: number): { placed: number; done: number } {
  let placed = 0;
  let done = 0;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type !== 'house' || b.city !== city || b.state === 'razed') continue;
    placed++;
    if (b.state === 'done') done++;
  }
  return { placed, done };
}

/** Population cap the finished houses of a city add (up to its limit). */
export function housePop(world: World, city: City): number {
  return Math.min(housesIn(world, city.id).done, houseLimit(city)) * houseCapacity(world.players[city.owner]?.nation);
}

/** Why a city cannot take another House ('' when it can). */
export function houseProblem(world: World, city: City): string {
  const limit = houseLimit(city);
  if (housesIn(world, city.id).placed < limit) return '';
  return city.level >= 5 ? `Only ${limit} houses per city` : `Only ${limit} houses at this city level`;
}
