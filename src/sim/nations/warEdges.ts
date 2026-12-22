// What the war moves and passives of the expansion nations (data/horizonWar.ts) change in a blow or a shot:
// shaken men fight worse, an ambush opens hard, the Inca are better from above, horse archers pick off men
// out of order. Read by combat/melee.ts and combat/ranged.ts per blow and per shot: allocation free, and a
// nation compare first, so other nations pay next to nothing.

import { AMBUSH, FEINT, HIGHLAND, WHISTLE } from '../../data/horizonWar';
import { pushWarMove } from '../abilities/warMove';
import { squadCombatOf } from '../combat/state';
import { heroBuffOf, standsHigh } from '../heroes/buffs';
import type { Squad } from '../types';
import type { World } from '../World';
import { lured, peekMarks, shaken } from './warState';

/** Melee skill a shaken squad (Death Whistle) has less, as a number to add. */
export const warSkill = (sq: Squad, time: number): number => (shaken(sq, time) ? -WHISTLE.skill : 0);

/**
 * True while an ambush from the trees is at its hardest. The first blow or shot of a squad that lay hidden
 * within the last AMBUSH.fresh s springs it: from then on the squad is seen, and AMBUSH.window s run.
 */
function springs(world: World, sq: Squad): boolean {
  if (sq.type.nation !== 'haudenosaunee') return false;
  const m = peekMarks(sq);
  if (m === undefined) return false;
  const time = world.time;
  if (time < m.strike) return true;
  if (time - m.hiddenAt > AMBUSH.fresh) return false;
  m.hiddenAt = -Infinity;
  m.strike = time + AMBUSH.window;
  heroBuffOf(sq).foughtAt = time;
  pushWarMove(world, sq);
  return true;
}

/** Height (m) of squad `a` over squad `b` where they stand. */
function over(world: World, a: Squad, b: Squad): number {
  const ac = squadCombatOf(a);
  const bc = squadCombatOf(b);
  return world.groundY(ac.cx, ac.cz) - world.groundY(bc.cx, bc.cz);
}

/** Do the Inca foot of `a` fight `b` from above? Near Pachacuti's cry (heroes/cries.ts) level ground is enough. */
function fromAbove(world: World, a: Squad, b: Squad): boolean {
  if (a.type.nation !== 'inca' || a.type.mount !== 'none') return false;
  return over(world, a, b) >= (standsHigh(a, world.time) ? -HIGHLAND.above : HIGHLAND.above);
}

/** Damage multiplier of a blow by a man of `a` on a man of `b`. */
export function warBlow(world: World, a: Squad, b: Squad): number {
  let m = springs(world, a) ? AMBUSH.blow : 1;
  if (fromAbove(world, a, b)) m *= HIGHLAND.edge;
  if (fromAbove(world, b, a)) m *= HIGHLAND.guard;
  return m;
}

/** Aim multiplier of a shot by `sq` at `t`. */
export function warAim(world: World, sq: Squad, t: Squad): number {
  if (springs(world, sq)) return AMBUSH.aim;
  return sq.type.nation === 'mongols' && lured(t, world.time) ? FEINT.aimLured : 1;
}

/** Terrain speed `t` for `sq`: Inca foot are at home on slopes that slow others (nav speed 0.9). */
export const hillPace = (sq: Squad, t: number): number =>
  t < 1 && t > 0.85 && sq.type.nation === 'inca' && sq.type.mount === 'none' ? HIGHLAND.slope : t;
