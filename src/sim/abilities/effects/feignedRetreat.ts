// Feigned Retreat (Mongol riders, active; data/horizonWar.ts FEINT). The riders turn and run FEINT.distance m
// (rideOut.ts). Horse archers shoot backwards on the way (nations/onTheMove.ts moveShot). When they turn,
// every enemy squad that came after them is out of order for FEINT.lured s: its spears do not brace and a
// charge kills more of its men (combat/charge.ts through hooks.ts). Then the riders charge the nearest of
// those, or else the squad they ran from. Nobody chased: a plain, slightly harder charge. Free fields: `n`
// 0 riding out, 1 charging; `target` the squad they ran from; `order` the ride; `x` the time they turned.

import { FEINT } from '../../../data/horizonWar';
import { hostile } from '../../cities/sides';
import { orderAttack } from '../../combat';
import { squadCombatOf } from '../../combat/state';
import { warMarks } from '../../nations/warState';
import type { Squad } from '../../types';
import type { World } from '../../World';
import type { AbilityEffect } from '../effect';
import { awayFrom, rideOut } from '../rideOut';
import { anchorGap, isEnemySoldiers, isHandToHand, nearestEnemy, nearestEnemySquad } from '../sense';
import { pushWarMove } from '../warMove';

const away = { x: 0, z: 0 };

/** Did squad `e` come after the riders (or walk up to them) while they ran? */
const chased = (e: Squad, sq: Squad): boolean => {
  if (e.engaged || e.stance === 'standGround') return false;
  const after = e.target === sq.id || (e.order.kind === 'attack' && e.order.target === sq.id);
  return after && (e.path.length > 0 || e.charging || squadCombatOf(e).creep);
};

/** Mark the squads that chased, and pick the one to charge. */
function turnOn(world: World, sq: Squad, from: number): number {
  let best = from;
  let bestD: number = FEINT.chase;
  for (const e of world.squads) {
    if (e.destroyed || e.garrison >= 0 || !isEnemySoldiers(e) || !hostile(world, sq.owner, e.owner)) continue;
    const d = anchorGap(sq, e);
    if (d > FEINT.chase || !chased(e, sq)) continue;
    warMarks(e).lured = world.time + FEINT.lured;
    if (d < bestD) {
      bestD = d;
      best = e.id;
    }
  }
  return best;
}

export const feignedRetreat: AbilityEffect = {
  problem(world, sq) {
    return nearestEnemySquad(world, sq, FEINT.reach, isEnemySoldiers) === null ? 'No enemy near to fool' : '';
  },
  start(world, sq, slot) {
    const id = sq.order.kind === 'attack' ? sq.order.target : sq.target;
    const t = (id >= 0 ? world.getSquad(id) : undefined) ?? nearestEnemySquad(world, sq, FEINT.reach, isEnemySoldiers) ?? undefined;
    awayFrom(sq, t, away);
    slot.target = t?.id ?? -1;
    slot.n = 0;
    slot.live = true;
    slot.until = Infinity;
    slot.order = rideOut(world, sq, away.x, away.z, FEINT.distance, FEINT.side, Math.atan2(-away.x, -away.z));
    pushWarMove(world, sq);
  },
  step(world, sq, slot) {
    const time = world.time;
    slot.live = slot.n === 0 && time < slot.since + FEINT.guard;
    if (sq.retreating) {
      slot.until = time;
      return;
    }
    if (slot.n === 0) {
      const riding = slot.order !== null && sq.order === slot.order;
      if (riding && time < slot.since + FEINT.giveUp) return;
      // A new order by hand takes them away: no turn.
      if (slot.order === null || (!riding && (sq.order.kind !== 'hold' || sq.manualAt > slot.since))) {
        slot.until = time;
        return;
      }
      slot.n = 1;
      slot.x = time;
      const t = world.getSquad(turnOn(world, sq, slot.target));
      if (t !== undefined && !t.destroyed && t.garrison < 0) orderAttack(world, [sq], t.id, undefined, true);
      return;
    }
    // The charge has hit home, or its time is up.
    const sc = squadCombatOf(sq);
    if (time - slot.x > FEINT.charge || (!sq.charging && sc.impactAt > slot.x)) slot.until = time;
  },
  auto(world, sq) {
    if (sq.charging) return false;
    // Only when someone is after them: he will chase, and the friends beside them are not left alone with him.
    const after = (e: Squad): boolean => isHandToHand(e) && e.target === sq.id;
    if (nearestEnemy(world, sq, FEINT.autoNear, Math.PI, after) === Infinity) return false;
    // Horse archers: before men with hand weapons reach them. Lancers and light riders: stuck in a melee.
    if (sq.type.ranged !== null) return !sq.engaged;
    const since = world.time - squadCombatOf(sq).impactAt;
    return sq.engaged && since >= FEINT.autoMelee && since <= FEINT.autoMelee * 4;
  },
};
