// Bill Hooks (England, Forge, age 3; data/nationTechs.ts BILL_HOOKS): the bill was a hook made to drag
// men from their horses. A blow of a bill (Billmen, Yeomen of the Guard) that reaches a rider (his shield,
// his armour or his flesh) may pull him down: a BILL_HOOKS.pull roll, then the fall takes BILL_HOOKS.fall
// of a man's HP off the rider's squad pool (play-test round 13, damage.ts hitShare) and, if he lives, knocks
// him flat (the usual knockdown clips play: saddle rock, fall back). Called from combat/melee.ts land after
// a blow is rolled. The roll is drawn only when the hook applies, so a world without the tech draws the
// same numbers as before. Allocation free (a melee blow).

import { BILL_HOOKS } from '../../data/nationTechs';
import { hitShare, knockDown } from '../combat/damage';
import { FORCE_MELEE } from '../combat/constants';
import type { CombatState } from '../combat/state';
import type { Soldier, Squad } from '../types';
import type { World } from '../World';
import { nationFx } from './common';

/** True when blows of `asq` can pull riders of `bsq` down (England's Bill Hooks). */
export function hooksRiders(world: World, asq: Squad, bsq: Squad): boolean {
  return asq.type.melee === 'bill' && bsq.type.mount === 'horse' && nationFx(world, asq.owner).billHooks;
}

/**
 * A's bill blow reached rider B (`result` 'shield', 'armor' or 'wound'): roll the pull. Returns true when B
 * was pulled down (killed or knocked flat), so the caller skips its own wound.
 */
export function billHook(world: World, cs: CombatState, asq: Squad, a: Soldier, b: Soldier, bsq: Squad): boolean {
  const rng = world.rng;
  if (!rng.chance(BILL_HOOKS.pull)) return false;
  hitShare(world, cs, b, bsq, asq, BILL_HOOKS.fall, 'melee', a.pos.x, a.pos.z, FORCE_MELEE);
  if (b.alive) knockDown(world, cs, b, bsq, a.pos.x, a.pos.z, 0.6);
  return true;
}
