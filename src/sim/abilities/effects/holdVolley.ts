// Hold Volley (gunpowder line, toggle; data/abilities.ts HOLD_VOLLEY). While on, the squad holds its
// fire until the enemy is close, then gives one volley with every man at once (combat/ranged.ts calls
// hooks.ts heldVolley, and fire() adds volleyAim). The hold is spent for the rest of the fight; it is
// armed again after HOLD_VOLLEY.rearm seconds without a target.
// Auto-cast (the AI; play-test round 16b, guns): on, except while the squad's target is foot. A held
// volley pays against horse, which is on the gunners before a second rank can fire (0 of 24 fights won
// without it, 12 of 24 with it against light horse of the same price). Against foot the rolling fire and
// the closing volley at 15 m (combat/ranged.ts) do better: holding lost 8 of 21 won fights against Sohei.
// Free fields: `n` is 1 while the hold is armed; `x` is the sim time the squad last had a target;
// `until` is the end of the held volley's accuracy bonus.

import { HOLD_VOLLEY } from '../../../data/abilities';
import { mounted } from '../../combat/tables';
import type { AbilityEffect } from '../effect';

export const holdVolley: AbilityEffect = {
  start(world, sq, slot) {
    void sq;
    slot.live = true;
    slot.n = 1;
    slot.x = world.time;
    slot.until = -Infinity;
  },
  step(world, sq, slot) {
    if (sq.target !== -1) slot.x = world.time;
    else if (slot.n === 0 && world.time - slot.x >= HOLD_VOLLEY.rearm) slot.n = 1;
  },
  auto(world, sq) {
    const t = sq.target !== -1 ? world.getSquad(sq.target) : undefined;
    return t === undefined || t.type.ranged !== null || mounted(t.type);
  },
};
