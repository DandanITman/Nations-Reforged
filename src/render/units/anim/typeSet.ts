// The clip set of a unit type (play-test round 10, perf): shared by the renderer and the clip worker
// (clipWorker.ts), so both bake the same set for a type.

import type { UnitTypeDef } from '../../../data/units';
import type { BuiltVisual } from '../build';
import { packOf } from '../cart/cartRig';
import { VISUALS } from '../visuals';
import { combatSetFor, type CombatSet } from './combatSet';

/** The clip set of a unit type on its built visual (riders and cart drivers sit). */
export function typeSet(type: UnitTypeDef, built: BuiltVisual): CombatSet {
  const def = VISUALS[type.visual];
  const seated = type.mount === 'horse' || (type.mount === 'cart' && packOf(type) === undefined);
  return combatSetFor(def.weapon, def.shield, seated, built, { melee: type.melee, gun: type.gun, horizontalBow: type.ranged === 'repeater' });
}
