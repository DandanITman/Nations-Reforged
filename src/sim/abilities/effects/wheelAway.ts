// Wheel Away (heavy cavalry, active; data/abilities.ts WHEEL_AWAY). After a charge's impact or in a
// melee the riders break off: they leave their duels, wheel round through a side waypoint (an arc, not an
// about-face) and ride WHEEL_AWAY.distance meters back, facing the enemy at the end. For the ability's
// duration no blow lands on them (hooks.ts wheeling, read by melee.ts). Once there they charge their
// target again (an attack order from 30 m is a charge), unless the player gave them another order on the
// way. Free fields: `target` is the squad they broke off from, `order` the move order they ride out on.

import { WHEEL_AWAY } from '../../../data/abilities';
import { hostile } from '../../cities/sides';
import { orderAttack, releaseCombat } from '../../combat';
import { squadCombatOf } from '../../combat/state';
import { moveSquadTo } from '../../units/orders';
import type { AbilityEffect } from '../effect';

const tmp = { x: 0, z: 0 };

export const wheelAway: AbilityEffect = {
  problem(world, sq) {
    if (sq.engaged) return '';
    return world.time - squadCombatOf(sq).impactAt <= WHEEL_AWAY.afterImpact ? '' : 'Only after a charge or in a melee';
  },
  start(world, sq, slot) {
    const id = sq.order.kind === 'attack' ? sq.order.target : sq.target;
    const t = id >= 0 ? world.getSquad(id) : undefined;
    let ax = -Math.sin(sq.facing);
    let az = -Math.cos(sq.facing);
    if (t !== undefined && !t.destroyed) {
      const dx = sq.anchor.x - t.anchor.x;
      const dz = sq.anchor.z - t.anchor.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-3) {
        ax = dx / d;
        az = dz / d;
      }
    }
    slot.target = t !== undefined ? t.id : -1;
    slot.live = true;
    slot.order = null;
    slot.until = world.time + WHEEL_AWAY.giveUp;
    releaseCombat(world, [sq]);
    const nav = world.map.nav;
    nav.mover = sq.owner;
    const found = nav.nearestWalkableInto(sq.anchor.x + ax * WHEEL_AWAY.distance, sq.anchor.z + az * WHEEL_AWAY.distance, 20, tmp);
    nav.mover = -1;
    if (!found || !moveSquadTo(nav, sq, tmp, Math.atan2(-ax, -az), sq.files, null)) return;
    slot.order = sq.order;
    // The arc: first a side step to the riders' right (or left when that is blocked), so the block wheels
    // round instead of turning about on the spot.
    const a = sq.anchor;
    const first = sq.path[0];
    if (first === undefined) return;
    nav.mover = sq.owner;
    for (let side = 1; side >= -1; side -= 2) {
      const sx = a.x + az * side * WHEEL_AWAY.side + ax * WHEEL_AWAY.side * 0.6;
      const sz = a.z - ax * side * WHEEL_AWAY.side + az * WHEEL_AWAY.side * 0.6;
      if (nav.lineWalkableXZ(a.x, a.z, sx, sz) && nav.lineWalkableXZ(sx, sz, first.x, first.z)) {
        sq.path.unshift({ x: sx, z: sz });
        break;
      }
    }
    nav.mover = -1;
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
