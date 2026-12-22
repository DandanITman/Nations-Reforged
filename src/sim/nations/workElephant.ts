// The Khmer start's old work elephant (data/starts.ts): the first woodcutters at the own lodge it
// stands by bring in WORK_ELEPHANT.haul times the timber. Left alone it walks to the nearest lodge with people at
// work; its owner may lead it to another. It wears the lodge's clock in Building.legacy, like the guilds.

import { countJobs, doorOf, walkTo } from '../economy/work';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { amount, stock } from './easternRules';

export const WORK_ELEPHANT = {
  haul: 2,
  /** Citizen squads it hauls for: the lodge's first ones. Four would be worth twice the other starts. */
  crew: 2,
  /** It helps the nearest lodge within this distance (m), and walks to one this far off by itself. */
  reach: 22,
  seek: 110,
  /** Seconds it leaves an order of its owner alone. */
  patience: 30,
};

/** Timber multiplier of woodcutters `sq` at `b`. Allocation free. */
export function haulMul(world: World, b: Building, sq: Squad): number {
  if (amount(b, 'khHaul') <= world.time) return 1;
  const i = b.workers.indexOf(sq.id);
  return i >= 0 && i < WORK_ELEPHANT.crew ? WORK_ELEPHANT.haul : 1;
}

function lodgeNear(world: World, sq: Squad, reach: number, manned: boolean): Building | undefined {
  let best: Building | undefined;
  let bestD = reach;
  for (const b of world.buildings) {
    if (b.owner !== sq.owner || b.type !== 'woodcutter' || b.state !== 'done') continue;
    const d = Math.hypot(b.x - sq.anchor.x, b.z - sq.anchor.z);
    if (d < bestD && (!manned || countJobs(world, b, 'gather') > 0)) {
      best = b;
      bestD = d;
    }
  }
  return best;
}

/** Once a second. */
export function stepWorkElephants(world: World, dt: number): void {
  if (Math.floor(world.time) === Math.floor(world.time - dt)) return;
  for (const sq of world.squads) {
    if (sq.hauls !== true || sq.destroyed) continue;
    const here = lodgeNear(world, sq, WORK_ELEPHANT.reach, false);
    if (here !== undefined) stock(here).khHaul = world.time + 1.1;
    if (sq.moving || sq.engaged || world.time - sq.manualAt < WORK_ELEPHANT.patience) continue;
    if (here !== undefined && countJobs(world, here, 'gather') > 0) continue;
    const to = lodgeNear(world, sq, WORK_ELEPHANT.seek, true);
    if (to === undefined) continue;
    doorOf(world, to, 4, spot);
    walkTo(world, sq, spot.x, spot.z, to.rot);
  }
}

const spot = { x: 0, z: 0 };
