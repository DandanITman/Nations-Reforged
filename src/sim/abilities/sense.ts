// What the ability auto-cast rules look at (play-test round 10b): enemy squads near a squad, in front of
// it, and of a kind. Simple scans over world.squads by anchor, run at most twice a second per squad.

import { hostile } from '../cities/sides';
import type { Squad } from '../types';
import type { World } from '../World';

/** Enemy horse: riders and chariots of a military squad (not a general or hero). */
export const isEnemyHorse = (e: Squad): boolean =>
  e.type.role === 'military' && e.type.special === null && (e.type.mount === 'horse' || e.type.mount === 'chariot');

/** Any enemy military squad. */
export const isEnemySoldiers = (e: Squad): boolean => e.type.role === 'military';

/**
 * Distance (m) from `sq`'s anchor to the nearest living, not retreating hostile squad within `range` that
 * `kind` accepts, inside `arc` radians each side of its facing (Math.PI: all round). Infinity when none.
 */
export function nearestEnemy(world: World, sq: Squad, range: number, arc: number, kind: (e: Squad) => boolean): number {
  const squads = world.squads;
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  const fx = Math.sin(sq.facing);
  const fz = Math.cos(sq.facing);
  const cosArc = Math.cos(arc);
  let best = Infinity;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    if (e.destroyed || e.retreating || e.garrison >= 0 || !kind(e) || !hostile(world, sq.owner, e.owner)) continue;
    const dx = e.anchor.x - ax;
    const dz = e.anchor.z - az;
    const d2 = dx * dx + dz * dz;
    if (d2 > range * range || d2 >= best * best) continue;
    const d = Math.sqrt(d2);
    if (arc < Math.PI && d > 1e-6 && (dx * fx + dz * fz) / d < cosArc) continue;
    best = d;
  }
  return best;
}

/**
 * The nearest living, not retreating hostile squad within `range` (anchor to anchor) that `kind`
 * accepts, all round, or null. As nearestEnemy, but the squad itself.
 */
export function nearestEnemySquad(world: World, sq: Squad, range: number, kind: (e: Squad) => boolean): Squad | null {
  const squads = world.squads;
  let best: Squad | null = null;
  let bd = range * range;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    if (e.destroyed || e.retreating || e.garrison >= 0 || !kind(e) || !hostile(world, sq.owner, e.owner)) continue;
    const dx = e.anchor.x - sq.anchor.x;
    const dz = e.anchor.z - sq.anchor.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > bd) continue;
    bd = d2;
    best = e;
  }
  return best;
}

/** Distance (m) between two squads' anchors. */
export function anchorGap(a: Squad, b: Squad): number {
  return Math.hypot(b.anchor.x - a.anchor.x, b.anchor.z - a.anchor.z);
}
