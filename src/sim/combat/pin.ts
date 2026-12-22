// Retreat pin (play-test round 10, GDD 10.3): pursuers that reach a retreating squad can catch it for a
// moment. A melee squad that pursues a retreating enemy (its target or attack order) and comes within
// PIN_CONTACT of it, edge to edge, rolls once per PIN_RETRY seconds: PIN_MOUNTED for horse and chariots,
// PIN_FOOT for men on foot. A caught squad stands and fights back for PIN_HOLD seconds (melee.ts
// answers its attackers, movement.ts holds its anchor), then runs on; it cannot be caught again for
// PIN_COOLDOWN seconds. A 'retreatCaught' event marks the catch. Rolls draw on the world rng only
// when a pursuer reaches a retreating squad, so other fights replay the same.

import type { Squad } from '../types';
import type { World } from '../World';
import { truced } from '../heroes/buffs';
import { PIN_CONTACT, PIN_COOLDOWN, PIN_FOOT, PIN_HOLD, PIN_MOUNTED, PIN_RETRY } from './constants';
import { len } from './scan';
import { foe } from './sides';
import type { CombatState } from './state';
import { mounted } from './tables';

/** Chance a pursuer of this squad's type catches a retreating squad it reached. */
export const pinChance = (sq: Squad): number => (mounted(sq.type) ? PIN_MOUNTED : PIN_FOOT);

/** True when `p` chases `r`: a military melee squad with `r` as its target or attack order. */
function pursues(p: Squad, r: Squad): boolean {
  if (p.destroyed || p.retreating || p.garrison >= 0 || p.type.role !== 'military') return false;
  if (p.type.ranged !== null || p.type.weapon === 'crew') return false;
  if (p.type.special === 'general') return false;
  return p.target === r.id || (p.order.kind === 'attack' && p.order.target === r.id);
}

/** Roll catches for every retreating squad a pursuer reached this tick. */
export function stepPins(world: World, cs: CombatState): void {
  const squads = world.squads;
  const time = world.time;
  for (let a = 0; a < squads.length; a++) {
    const r = squads[a]!;
    if (!r.retreating || r.destroyed) continue;
    const rc = cs.scs[a]!;
    if (rc.alive === 0 || time < rc.pinFree) continue;
    for (let b = 0; b < squads.length; b++) {
      const p = squads[b]!;
      if (!pursues(p, r) || !foe(cs, p.owner, r.owner) || truced(p, time)) continue;
      const pc = cs.scs[b]!;
      if (pc.alive === 0) continue;
      if (len(pc.cx - rc.cx, pc.cz - rc.cz) - pc.radius - rc.radius > PIN_CONTACT) continue;
      if (pc.pinTried === r.id && time - pc.pinTriedAt < PIN_RETRY) continue;
      pc.pinTried = r.id;
      pc.pinTriedAt = time;
      if (!world.rng.chance(pinChance(p))) continue;
      rc.caughtUntil = time + PIN_HOLD;
      rc.pinFree = time + PIN_COOLDOWN;
      world.events.push({ kind: 'retreatCaught', squad: r.id, by: p.id, owner: r.owner, x: rc.cx, z: rc.cz }, world.tick);
      break;
    }
  }
}
