// Death Whistle (Mexica shock foot, active; data/horizonWar.ts WHISTLE). A shriek: every enemy squad with a
// man within WHISTLE.radius is shaken for WHISTLE.shaken s: its shots go wide (suppression) and its blows
// and guard are worse (nations/warPassives.ts warSkill, combat/melee.ts). For the same time the squad's
// own charge runs WHISTLE.speed faster (hooks.ts chargeBoost). A squad that was shaken is deaf to the next
// whistle for WHISTLE.hardened s, so a row of squads gains nothing by blowing one after the other.

import { WHISTLE } from '../../../data/horizonWar';
import { hostile } from '../../cities/sides';
import { squadCombatOf } from '../../combat/state';
import { inspired } from '../../generals/buffs';
import { peekMarks, warMarks } from '../../nations/warState';
import type { Squad } from '../../types';
import type { World } from '../../World';
import type { AbilityEffect } from '../effect';
import { anchorGap, isEnemySoldiers } from '../sense';
import { pushWarMove } from '../warMove';

/** Enemy squads in earshot that the whistle would shake now. */
function hearers(world: World, sq: Squad): Squad[] {
  return world.squads.filter((e) => !e.destroyed && e.garrison < 0 && isEnemySoldiers(e) && hostile(world, sq.owner, e.owner) &&
    anchorGap(sq, e) - squadCombatOf(e).radius <= WHISTLE.radius && !(world.time < (peekMarks(e)?.hardened ?? -Infinity)) && !inspired(e, world.time));
}

export const deathWhistle: AbilityEffect = {
  problem(world, sq) {
    return hearers(world, sq).length === 0 ? 'No enemy near who would be shaken' : '';
  },
  start(world, sq, slot) {
    slot.live = true;
    for (const e of hearers(world, sq)) {
      const m = warMarks(e);
      m.shaken = world.time + WHISTLE.shaken;
      m.hardened = world.time + WHISTLE.hardened;
      e.suppression = Math.min(1, e.suppression + WHISTLE.suppress);
    }
    pushWarMove(world, sq);
  },
  auto(world, sq) {
    // Going at an enemy who is close, or already at his throat.
    const id = sq.order.kind === 'attack' ? sq.order.target : sq.engaged ? sq.target : -1;
    const t = id >= 0 ? world.getSquad(id) : undefined;
    return t !== undefined && !t.destroyed && t.type.role === 'military' && anchorGap(sq, t) <= WHISTLE.autoRange;
  },
};
