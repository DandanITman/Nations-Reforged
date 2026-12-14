// Kirikomi (Japan, the sword line, active; data/japan.ts KIRIKOMI, play-test round 16): "swordsmen charge
// in and fight because they're not shielded, like a samurai battle". Cast with an enemy squad within
// KIRIKOMI.reach, the squad breaks ranks to loose order (about 2 m between men) and attacks it: its charge
// runs KIRIKOMI.speed faster (hooks.ts chargeBoost, read by movement.ts). While it lasts each man takes a
// free foe before one his friends already fight (hooks.ts duelPull, melee.ts), the men fight with
// KIRIKOMI.skill more skill and each man's two opening cuts hit harder (kirikomiSkill, kirikomiBlow). The cost
// (no shields, no ranks): shields count as none (shieldOf), spears and pikes hit them harder, men who run
// onto braced spears die or fall (charge.ts), and cavalry charges kill more of them (chargeTaken). When it
// ends every man takes KIRIKOMI.fatigue and a squad that was in tight order closes up again. A retreat
// ends it at once. Free fields: `n` is 1 when the squad was in tight order; `target` is the squad cut into.

import { KIRIKOMI } from '../../../data/japan';
import { MELEE } from '../../../data/weapons';
import { orderAttack } from '../../combat';
import { BRACE_MIN } from '../../combat/constants';
import { squadCombatOf } from '../../combat/state';
import { hostile } from '../../cities/sides';
import type { Squad } from '../../types';
import { orderFormation } from '../../units/orders';
import type { World } from '../../World';
import type { AbilityEffect } from '../effect';
import { armCuts } from '../hooks';
import { anchorGap, isEnemySoldiers, nearestEnemySquad } from '../sense';

/** The squad its attack order is on, when that one is a living enemy in reach; else the nearest enemy squad in reach, or null. */
function foeOf(world: World, sq: Squad): Squad | null {
  if (sq.order.kind === 'attack') {
    const t = world.getSquad(sq.order.target);
    if (t !== undefined && !t.destroyed && t.garrison < 0 && hostile(world, sq.owner, t.owner) && anchorGap(sq, t) <= KIRIKOMI.reach) return t;
  }
  return nearestEnemySquad(world, sq, KIRIKOMI.reach, isEnemySoldiers);
}

/** Foot without braced spears: a squad worth cutting into (auto-cast). */
const duelFoe = (t: Squad): boolean => t.type.role === 'military' && t.type.mount === 'none' && MELEE[t.type.melee].brace <= BRACE_MIN;

export const kirikomi: AbilityEffect = {
  problem(world, sq) {
    return foeOf(world, sq) === null ? 'No enemy in reach' : '';
  },
  start(world, sq, slot) {
    slot.n = sq.formation === 'tight' ? 1 : 0;
    orderFormation(sq, 'loose');
    armCuts(sq);
    slot.live = true;
    const t = foeOf(world, sq);
    slot.target = t === null ? -1 : t.id;
    if (t === null) return;
    // At it: a new attack order arms the charge; one already on it is armed again when not yet in contact.
    if (sq.order.kind !== 'attack' || sq.order.target !== t.id) orderAttack(world, [sq], t.id, undefined, true);
    else if (!sq.engaged && !sq.charging) squadCombatOf(sq).chargeArmed = true;
  },
  stop(world, sq, slot) {
    void world;
    if (slot.n === 1 && sq.formation === 'loose') orderFormation(sq, 'tight');
    slot.n = 0;
    const men = sq.soldiers;
    for (let i = 0; i < men.length; i++) {
      const so = men[i]!;
      if (so.alive) so.fatigue = Math.min(1, so.fatigue + KIRIKOMI.fatigue);
    }
  },
  step(world, sq, slot) {
    // A retreat ends it at once (the framework stops it this tick).
    if (sq.retreating) slot.until = world.time;
  },
  auto(world, sq) {
    // Closing on the target of an attack order: foot without braced spears, in reach, not yet in contact.
    if (sq.engaged || sq.charging || sq.order.kind !== 'attack') return false;
    const t = world.getSquad(sq.order.target);
    return t !== undefined && !t.destroyed && duelFoe(t) && anchorGap(sq, t) <= KIRIKOMI.autoRange;
  },
};
