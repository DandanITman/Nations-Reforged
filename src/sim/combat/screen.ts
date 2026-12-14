// Guarded generals (play-test round 10b): a general (special 'general'; heroes are not covered) cannot
// be picked as a target by any enemy while one of his owner's military squads (not a general) has a
// living man within GENERAL_SCREEN_RADIUS of him. Worked out once per combat tick after prepare() and
// kept in SquadCombat.screened, which every target choice reads: stance targets (scan.ts nearestFoe),
// soldier foes and gang-up seeks (melee.ts), ranged and gun targets (ranged.ts, artillery.ts), the
// hollow square (squareFire.ts), structures that shoot (structureFire.ts), charges (charge.ts) and the
// army brain (armies/engage.ts). An attack order on a screened general turns onto his nearest guard.
// A screened general does not start or keep duels himself. Stray shots and splash still reach him;
// his toughness (damage.ts, GENERAL_TOUGHNESS) covers those. No allocation.

import { GENERAL_SCREEN_RADIUS } from '../../data/armies';
import type { Squad } from '../types';
import type { World } from '../World';
import { squadCombatOf, type CombatState, type SquadCombat } from './state';

/** Length of (x, z) (as scan.ts len; not imported, scan.ts imports this file). */
const len = (x: number, z: number): number => Math.sqrt(x * x + z * z);

/** True while `sq` is a general his own troops screen (as of the last combat tick). */
export const screened = (sq: Squad): boolean => sq.type.special === 'general' && squadCombatOf(sq).screened;

/** Refresh SquadCombat.screened of every general. Called right after prepare() (cs.scs is this tick's). */
export function prepareScreens(world: World, cs: CombatState): void {
  const squads = world.squads;
  const scs = cs.scs;
  for (let q = 0; q < squads.length; q++) {
    const g = squads[q]!;
    if (g.type.special !== 'general') continue;
    const gc = scs[q]!;
    gc.screened = !g.destroyed && gc.alive > 0 && nearestGuard(world, g, gc, true) !== null;
  }
}

/**
 * The guard squad nearest general `g` (by its nearest living man), or null when none stands within
 * GENERAL_SCREEN_RADIUS. `first`: stop at the first one found (squad list order).
 */
function nearestGuard(world: World, g: Squad, gc: SquadCombat, first: boolean): Squad | null {
  const squads = world.squads;
  const r = GENERAL_SCREEN_RADIUS;
  const x = gc.cx;
  const z = gc.cz;
  let best: Squad | null = null;
  let bestD = r;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    if (e === g || e.owner !== g.owner || e.destroyed || e.garrison >= 0) continue;
    const t = e.type;
    if (t.role !== 'military' || t.special === 'general') continue;
    const ec = squadCombatOf(e);
    if (ec.alive === 0 || len(ec.cx - x, ec.cz - z) - ec.radius > bestD) continue;
    const men = e.soldiers;
    for (let i = 0; i < men.length; i++) {
      const m = men[i]!;
      if (!m.alive) continue;
      const d = len(m.pos.x - x, m.pos.z - z);
      if (d <= bestD) {
        bestD = d;
        best = e;
        if (first) return best;
      }
    }
  }
  return best;
}

/** The guard squad nearest a screened general, or null when `g` is not screened now. */
export function guardOf(world: World, g: Squad): Squad | null {
  if (!screened(g)) return null;
  return nearestGuard(world, g, squadCombatOf(g), false);
}

/**
 * An attack order's target, with a screened general swapped for his nearest guard (the order follows
 * that squad). Returns the squad the order should go at.
 */
export function unscreened(world: World, t: Squad): Squad {
  const guard = guardOf(world, t);
  return guard ?? t;
}

/** The note a player gets when he orders an attack on a screened general (World, 'attack' command). */
export const GUARD_NOTE = 'Kill his guard first';

/**
 * A player's attack command at a screened general: tell him (a `refused` note, shown as a toast) that
 * his squads go at the guard instead (orderAttack turns the order). Only the command path calls it, so
 * the AI's own orders add no refusals.
 */
export function guardNote(world: World, squads: readonly Squad[], target: number): void {
  const t = world.getSquad(target);
  if (t === undefined || squads.length === 0 || !screened(t)) return;
  world.events.push({ kind: 'refused', owner: squads[0]!.owner, reason: GUARD_NOTE }, world.tick);
}
