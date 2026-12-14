// Hollow Square (England's gunners, toggle; data/abilities.ts HOLLOW_SQUARE, tech hollow_square). Switching
// it on halts the squad; its men walk into a hollow square (units/square.ts, laid out by units/motion.ts
// while hooks.ts squareOn): four faces round an empty middle, each man looking out from his face, the
// outer row kneeling. After HOLLOW_SQUARE.formTime the square is formed (slot.live): combat/charge.ts
// meets a charge at any face braced (hooks.ts squareBrace) and combat/ranged.ts lets every face shoot at
// the foes on its own side (combat/squareFire.ts). The square cannot move: any order that is not a hold
// (a move, an attack, a retreat) breaks it, and the squad takes its usual block again. A skirmish
// back-off is cancelled instead. Free fields: `x` is the sim time the auto rule last saw enemy horse near.

import { HOLLOW_SQUARE } from '../../../data/abilities';
import { releaseCombat } from '../../combat';
import { squadCombatOf } from '../../combat/state';
import { orderStop } from '../../units/orders';
import type { AbilityEffect } from '../effect';
import { isEnemyHorse, nearestEnemy } from '../sense';

export const hollowSquare: AbilityEffect = {
  problem(world, sq) {
    void world;
    return sq.engaged ? 'Cannot form a square in a melee' : '';
  },
  start(world, sq, slot) {
    // The squad halts and forms round where its men stand (orderStop centres the anchor on them, with
    // the square's slots: slot.on is already set, so the layout is the square).
    if (sq.order.kind !== 'hold') releaseCombat(world, [sq]);
    orderStop(sq);
    slot.live = false;
    slot.x = world.time;
  },
  step(world, sq, slot) {
    // A new order (march, attack, retreat) breaks the square: it cannot move.
    // The men go back to the squad's block (units/motion.ts sees squareOn false).
    if (sq.retreating || sq.garrison >= 0 || sq.order.kind !== 'hold') {
      slot.on = false;
      slot.live = false;
      return;
    }
    // A skirmish back-off (a combat path under a hold) would walk the square away: it stands instead.
    const sc = squadCombatOf(sq);
    if (sc.combatPath && sq.path.length > 0) {
      sq.path = [];
      sc.combatPath = false;
      sc.fleeRun = false;
    }
    slot.live = world.time - slot.since >= HOLLOW_SQUARE.formTime;
  },
  auto(world, sq, slot) {
    // Only a standing squad forms on its own (a marching one keeps marching); a squad already in a
    // melee does not start forming.
    const marching = sq.path.length > 0 && !squadCombatOf(sq).combatPath;
    if (sq.order.kind !== 'hold' || marching || (sq.engaged && !slot.on)) return slot.on && sq.order.kind === 'hold';
    const range = slot.on ? HOLLOW_SQUARE.autoClear : HOLLOW_SQUARE.autoNear;
    if (nearestEnemy(world, sq, range, Math.PI, isEnemyHorse) < Infinity) {
      slot.x = world.time;
      return true;
    }
    return slot.on && world.time - slot.x < HOLLOW_SQUARE.clearTime;
  },
};
