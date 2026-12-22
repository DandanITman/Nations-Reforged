// Wheel Away (heavy cavalry, active; data/abilities.ts WHEEL_AWAY). After a charge's impact or in a
// melee the riders break off: they leave their duels, wheel round through a side waypoint (an arc, not an
// about-face) and ride WHEEL_AWAY.distance meters back, facing the enemy at the end. For the ability's
// duration no blow lands on them (hooks.ts wheeling, read by melee.ts). Once there they charge their
// target again (an attack order from 30 m is a charge), unless the player gave them another order on the
// way. Free fields: `target` is the squad they broke off from, `order` the move order they ride out on.

import { WHEEL_AWAY } from '../../../data/abilities';
import { hostile } from '../../cities/sides';
import { orderAttack } from '../../combat';
import { squadCombatOf } from '../../combat/state';
import type { AbilityEffect } from '../effect';
import { awayFrom, rideOut } from '../rideOut';

const away = { x: 0, z: 0 };

export const wheelAway: AbilityEffect = {
  problem(world, sq) {
    if (sq.engaged) return '';
    return world.time - squadCombatOf(sq).impactAt <= WHEEL_AWAY.afterImpact ? '' : 'Only after a charge or in a melee';
  },
  start(world, sq, slot) {
    const id = sq.order.kind === 'attack' ? sq.order.target : sq.target;
    const t = id >= 0 ? world.getSquad(id) : undefined;
    awayFrom(sq, t, away);
    slot.target = t !== undefined ? t.id : -1;
    slot.live = true;
    slot.until = world.time + WHEEL_AWAY.giveUp;
    slot.order = rideOut(world, sq, away.x, away.z, WHEEL_AWAY.distance, WHEEL_AWAY.side, Math.atan2(-away.x, -away.z));
  },
  stop(world, sq, slot) {
    void world;
    void sq;
    slot.order = null;
  },
  step(world, sq, slot) {
    slot.live = world.time < slot.since + slot.def.duration;
    if (slot.order !== null && sq.order !== slot.order) {
      // The ride out ended: arrived (the move became a hold), or another order took over.
      const arrived = sq.order.kind === 'hold' && sq.manualAt <= slot.since && !sq.retreating;
      slot.order = null;
      const t = slot.target >= 0 ? world.getSquad(slot.target) : undefined;
      if (arrived && t !== undefined && !t.destroyed && t.garrison < 0 && hostile(world, sq.owner, t.owner)) orderAttack(world, [sq], t.id);
    }
    // Over once the guard has run out and the riders are no longer riding out.
    if (slot.order === null && !slot.live) slot.on = false;
  },
  auto(world, sq) {
    // Stuck in the melee a moment after a charge's impact: pull out and charge again.
    const since = world.time - squadCombatOf(sq).impactAt;
    return sq.engaged && since >= WHEEL_AWAY.autoMin && since <= WHEEL_AWAY.autoMax;
  },
};
