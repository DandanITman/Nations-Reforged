// Scatter (light cavalry, active; data/abilities.ts SCATTER): the riders open to loose order for the
// ability's duration and ranged hits on them drop (hooks.ts scatterHit, read where shots at men are
// rolled). When it ends a squad that was in tight order closes up again, unless the player changed the
// formation meanwhile. Free fields: `n` is 1 when the squad was in tight order.

import { SCATTER } from '../../../data/abilities';
import { squadCombatOf } from '../../combat/state';
import { orderFormation } from '../../units/orders';
import type { AbilityEffect } from '../effect';

export const scatter: AbilityEffect = {
  start(world, sq, slot) {
    void world;
    slot.n = sq.formation === 'tight' ? 1 : 0;
    orderFormation(sq, 'loose');
    slot.live = true;
  },
  stop(world, sq, slot) {
    void world;
    if (slot.n === 1 && sq.formation === 'loose') orderFormation(sq, 'tight');
    slot.n = 0;
  },
  auto(world, sq) {
    // Under missile fire: a shot was launched at the riders just now.
    return !sq.engaged && world.time - squadCombatOf(sq).missileAt <= SCATTER.autoShotAt;
  },
};
