// Warwolf Siege Train (England, Siege Works, age 4; data/nationTechs.ts WARWOLF_TRAIN): Stirling, 1304. The
// one-off giant engine becomes usable in a campaign: it runs at WARWOLF_TRAIN.run (economy/players.ts
// effectiveType reads warwolfRun) and sets up in WARWOLF_TRAIN.setup seconds (stepWarwolf caps the set-up
// clock that units/movement.ts runs, after movement in the tick, so a stopped Warwolf counts down from it).

import { WARWOLF_TRAIN } from '../../data/nationTechs';
import type { UnitTypeDef } from '../../data/units';
import type { World } from '../World';
import { nationFx } from './common';

/** True for the Warwolf engine type. */
const isWarwolf = (t: UnitTypeDef): boolean => t.gun === 'warwolf';

/** Run and charge speed multiplier of `owner`'s type `t` (1 without the tech). */
export function warwolfRun(world: World, owner: number, t: UnitTypeDef): number {
  return isWarwolf(t) && nationFx(world, owner).warwolf ? WARWOLF_TRAIN.run / t.runSpeed : 1;
}

/** Cap the set-up clock of every Warwolf whose owner has the tech. */
export function stepWarwolf(world: World): void {
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const gun = sq.gun;
    if (gun === null || gun.deployed || gun.setupLeft <= WARWOLF_TRAIN.setup || !isWarwolf(sq.type)) continue;
    if (nationFx(world, sq.owner).warwolf) gun.setupLeft = WARWOLF_TRAIN.setup;
  }
}
