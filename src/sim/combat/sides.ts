// Who fights whom in combat (docs/TECH.md section 24.4, GDD 13.1): a per-tick table of hostile(world,
// a, b) from sim/cities/sides.ts, so the hot loops (pairing, impacts, splash, suppression) test teams
// with one array read. Allies never fight; the neutral side is hostile to everyone.

import { hostile } from '../cities/sides';
import type { World } from '../World';
import type { CombatState } from './state';

/** Rebuild the hostility table for this tick (players are few: a plain pair loop). */
export function refreshSides(world: World, cs: CombatState): void {
  const n = world.players.length;
  if (cs.foes.length < n * n) cs.foes = new Uint8Array(n * n);
  cs.np = n;
  const foes = cs.foes;
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) foes[a * n + b] = a !== b && hostile(world, a, b) ? 1 : 0;
  }
}

/**
 * True when owners `a` and `b` are enemies this tick. Owners outside the table (no PlayerInfo) are
 * enemies of everyone else, as before teams; negative owners fight nobody.
 */
export function foe(cs: CombatState, a: number, b: number): boolean {
  if (a === b || a < 0 || b < 0) return false;
  const n = cs.np;
  if (a >= n || b >= n) return true;
  return cs.foes[a * n + b] === 1;
}
