// Set Spears (spear line, toggle; data/abilities.ts SET_SPEARS). Switching it on halts the squad; after
// SET_SPEARS.setTime the spears are set (slot.live): combat/charge.ts holds the brace of the first two
// ranks with no charger near (hooks.ts holdSpears), the set ranks brace +0.1 against charges from the
// whole front half (setBrace), and melee.ts takes SET_SPEARS.skillCut off the squad's skill against foot.
// Any order that is not a hold (a move, an attack, a retreat) lifts the spears. Free fields: `x` is the
// sim time the auto rule last saw enemy horse near.

import { SET_SPEARS } from '../../../data/abilities';
import { releaseCombat } from '../../combat';
import { squadCombatOf } from '../../combat/state';
import type { Squad } from '../../types';
import { orderStop } from '../../units/orders';
import type { World } from '../../World';
import type { AbilityEffect } from '../effect';
import { isEnemyHorse, nearestEnemy } from '../sense';
import type { AbilitySlot } from '../state';

/** The brace clips of the set ranks end (the men stand up). */
function standUp(sq: Squad): void {
  const n = Math.max(1, sq.files) * SET_SPEARS.ranks;
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (so.alive && so.slot < n && so.action === 'brace') {
      so.action = 'none';
      so.actionDur = 0;
    }
  }
}

function lift(sq: Squad, slot: AbilitySlot): void {
  if (slot.live) standUp(sq);
  slot.on = false;
  slot.live = false;
}

export const setSpears: AbilityEffect = {
  problem(world, sq) {
    void world;
    return sq.engaged ? 'Cannot set spears in a melee' : '';
  },
  start(world, sq, slot) {
    // The squad halts where it stands to set its spears.
    if (sq.order.kind !== 'hold' || sq.path.length > 0) {
      releaseCombat(world, [sq]);
      orderStop(sq);
    }
    slot.live = false;
    slot.x = world.time;
  },
  stop(world, sq, slot) {
    void world;
    if (slot.live) standUp(sq);
  },
  step(world, sq, slot) {
    // A new order (march, attack, retreat) lifts the spears: set spears cannot move.
    if (sq.retreating || sq.garrison >= 0 || sq.order.kind !== 'hold') {
      lift(sq, slot);
      return;
    }
    slot.live = world.time - slot.since >= SET_SPEARS.setTime;
  },
  auto(world, sq, slot) {
    // Only a standing squad sets its spears on its own (one closing on a foe on its own counts: it halts);
    // a marching one keeps marching.
    const marching = sq.path.length > 0 && !squadCombatOf(sq).combatPath;
    if (sq.order.kind !== 'hold' || marching || (sq.engaged && !slot.on)) return slot.on && sq.order.kind === 'hold';
    const range = slot.on ? SET_SPEARS.autoClear : SET_SPEARS.autoNear;
    const arc = slot.on ? Math.PI : SET_SPEARS.arc;
    if (nearestEnemy(world, sq, range, arc, isEnemyHorse) < Infinity) {
      slot.x = world.time;
      return true;
    }
    return slot.on && world.time - slot.x < SET_SPEARS.clearTime;
  },
};
