// Marian Reforms (Rome, Barracks, age 3; data/nationTechs.ts MARIAN): the legion of the professional
// soldier. Roman foot squads of the spear, shock and archer lines have MARIAN.men more men
// (economy/players.ts effectiveType raises the type's squadSize: new squads are trained full, and squads
// standing when it finishes refill the new places by the city or camp refill, paid as usual), and they
// carry their own rations: half the out of supply penalty (economy/attrition.ts reads marianSupply).

import { MARIAN } from '../../data/nationTechs';
import type { UnitTypeDef } from '../../data/units';
import type { Squad } from '../types';
import type { World } from '../World';
import { nationFx } from './common';

/** Roman foot of the spear, shock and archer lines (not generals, heroes or crews). */
const legionFoot = (t: UnitTypeDef): boolean =>
  t.nation === 'rome' &&
  t.role === 'military' &&
  t.special === null &&
  t.mount === 'none' &&
  t.gun === null &&
  (t.line === 'spear' || t.line === 'shock' || t.line === 'archers');

/** Men Marian Reforms adds to `owner`'s squads of type `t` (0 without the tech). */
export function marianMen(world: World, owner: number, t: UnitTypeDef): number {
  return legionFoot(t) && nationFx(world, owner).marian ? MARIAN.men : 0;
}

/** Out of supply penalty multiplier of the squad (1 without the tech). */
export function marianSupply(world: World, sq: Squad): number {
  return legionFoot(sq.type) && nationFx(world, sq.owner).marian ? MARIAN.noSupply : 1;
}
