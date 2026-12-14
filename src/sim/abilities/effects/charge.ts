// Charge! (shock line, active; data/abilities.ts CHARGE_BOOST). Cast, it is live until the squad's next
// charge has hit home (or the ability's 20 s run out): movement.ts adds CHARGE_BOOST.speed to the charge
// burst, and combat/charge.ts knocks the men it meets flat as cavalry do (hooks.ts chargeKnocks). Free
// fields: `n` is 1 once the squad is charging.

import { CHARGE_BOOST } from '../../../data/abilities';
import type { AbilityEffect } from '../effect';
import { anchorGap } from '../sense';

export const charge: AbilityEffect = {
  start(world, sq, slot) {
    void world;
    void sq;
    slot.live = true;
    slot.n = 0;
  },
  step(world, sq, slot) {
    void world;
    if (sq.charging) slot.n = 1;
    else if (slot.n === 1) {
      // The charge is over (it hit home, was braced or ran out): Charge! is spent.
      slot.on = false;
      slot.live = false;
    }
  },
  auto(world, sq) {
    // When the squad closes with the target of its attack order (only those charge) and is about to charge.
    if (sq.engaged || sq.charging || sq.retreating || sq.order.kind !== 'attack') return false;
    const t = world.getSquad(sq.order.target);
    return t !== undefined && !t.destroyed && anchorGap(sq, t) <= CHARGE_BOOST.autoRange;
  },
};
