// Stampede (Khmer elephants, chariots and lancers, active; data/horizonWar.ts STAMPEDE). It opens as a
// charge, so all the rules of a charge hold (combat/charge.ts): set spears and stakes stop it dead. When
// it hits home it does not stop to fight: the beasts run straight on through the line to STAMPEDE.beyond m
// past it, and every man they tread on goes down. Enemy horse near them shies (hooks.ts). Then every rider
// is tired. Free fields: `n` 0 charging, 1 running through; `target` the squad; `x`, `z` the way they run
// (unit); `order` the run.

import { STAMPEDE } from '../../../data/horizonWar';
import { hostile } from '../../cities/sides';
import { orderAttack } from '../../combat';
import { FORCE_CHARGE } from '../../combat/constants';
import { hitShare, knockDown, markAttacked } from '../../combat/damage';
import { canBrace } from '../../combat/gear';
import { combatStateOf, squadCombatOf } from '../../combat/state';
import { warMarks } from '../../nations/warState';
import type { Squad } from '../../types';
import type { World } from '../../World';
import type { AbilityEffect } from '../effect';
import { rideOut } from '../rideOut';
import { anchorGap, enemyMen, isEnemyHorse, isEnemySoldiers, meanFatigue, nearestEnemySquad, tire } from '../sense';
import { pushWarMove } from '../warMove';

function targetOf(world: World, sq: Squad): Squad | null {
  const t = sq.order.kind === 'attack' ? world.getSquad(sq.order.target) : undefined;
  if (t !== undefined && !t.destroyed && isEnemySoldiers(t) && anchorGap(sq, t) <= STAMPEDE.reach) return t;
  return nearestEnemySquad(world, sq, STAMPEDE.reach, isEnemySoldiers);
}

/** Enemy horse near the beasts shies. */
function scare(world: World, sq: Squad): void {
  for (const e of world.squads) {
    if (!e.destroyed && isEnemyHorse(e) && hostile(world, sq.owner, e.owner) && anchorGap(sq, e) <= STAMPEDE.scare) warMarks(e).shy = world.time + STAMPEDE.shy;
  }
}

/** The men under the feet of the beasts this tick. */
function trample(world: World, sq: Squad): void {
  const cs = combatStateOf(world);
  const time = world.time;
  const share = (STAMPEDE.harm * sq.type.mass) / 1000;
  for (const c of sq.soldiers) {
    if (!c.alive) continue;
    enemyMen(world, sq.owner, c.pos.x, c.pos.z, STAMPEDE.tread + sq.type.radius, (e, esq) => {
      // A beast of the same size is not trodden down.
      if (esq.type.mass >= sq.type.mass || time - cs.impactAt[e.id]! < STAMPEDE.again) return;
      cs.impactAt[e.id] = time;
      markAttacked(world, esq, sq);
      hitShare(world, cs, e, esq, sq, share, 'charge', c.pos.x, c.pos.z, FORCE_CHARGE);
      if (e.alive) knockDown(world, cs, e, esq, c.pos.x, c.pos.z, 1);
    });
  }
}

export const stampede: AbilityEffect = {
  problem(world, sq) {
    return targetOf(world, sq) === null ? 'No enemy near to run at' : '';
  },
  start(world, sq, slot) {
    const t = targetOf(world, sq);
    slot.n = 0;
    slot.live = true;
    if (t === null) return;
    slot.target = t.id;
    const d = Math.max(1e-3, anchorGap(sq, t));
    slot.x = (t.anchor.x - sq.anchor.x) / d;
    slot.z = (t.anchor.z - sq.anchor.z) / d;
    // In a melee already: straight on through it.
    if (sq.engaged) {
      slot.n = 1;
      slot.order = rideOut(world, sq, slot.x, slot.z, d + STAMPEDE.beyond, 0, Math.atan2(slot.x, slot.z));
    } else if (!sq.charging) orderAttack(world, [sq], t.id, undefined, true);
    scare(world, sq);
    pushWarMove(world, sq);
  },
  stop(_world, sq) {
    tire(sq, STAMPEDE.fatigue);
  },
  step(world, sq, slot) {
    const time = world.time;
    if ((world.tick + sq.id) % 10 === 0) scare(world, sq);
    const sc = squadCombatOf(sq);
    if (slot.n === 0) {
      if (!(sc.impactAt > slot.since)) {
        if (sq.retreating || sq.order.kind !== 'attack' || time > slot.since + STAMPEDE.giveUp) slot.until = time;
        return;
      }
      // Stopped on spears or stakes (the charge ended with the impact).
      if (!sq.charging) {
        slot.until = time;
        return;
      }
      slot.n = 1;
      slot.order = rideOut(world, sq, slot.x, slot.z, STAMPEDE.beyond, 0, Math.atan2(slot.x, slot.z));
      slot.since = time;
    }
    trample(world, sq);
    if (sq.order === slot.order && time < slot.since + STAMPEDE.giveUp) return;
    slot.until = time;
    const t = world.getSquad(slot.target);
    if (sq.order.kind === 'hold' && sq.manualAt <= slot.since && t !== undefined && !t.destroyed) orderAttack(world, [sq], t.id, undefined, true);
  },
  auto(world, sq) {
    if (sq.engaged || sq.order.kind !== 'attack' || meanFatigue(sq) > STAMPEDE.autoFatigue) return false;
    const t = world.getSquad(sq.order.target);
    if (t === undefined || t.destroyed || !isEnemySoldiers(t) || anchorGap(sq, t) > STAMPEDE.autoRange) return false;
    // Not onto a spear block that is free to set its spears.
    return !canBrace(t) || t.engaged;
  },
};
