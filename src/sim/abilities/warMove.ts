// The `warMove` event of an expansion nation's signature move (data/horizonWar.ts WAR_MOVES): render draws it,
// audio plays it, and the first one a player sees brings a card with what it does and what stops it.

import { isExpansion } from '../../data/nations';
import type { Squad } from '../types';
import type { World } from '../World';

/** `dir`: the way it goes (facing angle); the squad's own facing when left out. */
export function pushWarMove(world: World, sq: Squad, dir = sq.facing): void {
  const nation = sq.type.nation;
  if (isExpansion(nation)) world.events.push({ kind: 'warMove', nation, squad: sq.id, owner: sq.owner, x: sq.anchor.x, z: sq.anchor.z, dir }, world.tick);
}
