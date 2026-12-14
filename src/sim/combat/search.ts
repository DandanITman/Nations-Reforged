// Path searches for combat (docs/TECH.md sections 15.2 and 23.2): planned as the squad's owner, so
// enemy gates stay shut (TECH 23.1), and paid from a per-tick node budget. A goal behind enemy walls
// cannot be reached, and its search expands every cell the squad can reach; the budget spreads a
// burst of those (an army ordered at a walled Town Hall) over several ticks.

import type { Vec2 } from '../../core/math';
import { isHeavy } from '../nav/heavy';
import type { Squad } from '../types';
import type { World } from '../World';
import type { CombatState } from './state';

/** True while combat may start another path search this tick (SEARCH_BUDGET). */
export const canSearch = (cs: CombatState): boolean => cs.searchLeft > 0;

/**
 * Path for `sq` from `from` to `to`, planned as its owner (nav.mover is put back after). Charges the
 * nodes the search expanded to this tick's budget. Callers check canSearch first.
 */
export function searchPath(world: World, cs: CombatState, sq: Squad, from: Vec2, to: Vec2): Vec2[] | null {
  const nav = world.map.nav;
  const prev = nav.mover;
  const prevHeavy = nav.heavy;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const path = nav.findPath(from, to);
  nav.mover = prev;
  nav.heavy = prevHeavy;
  cs.searchLeft -= 1 + nav.lastExpanded;
  return path;
}
