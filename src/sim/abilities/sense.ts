// What the ability auto-cast rules look at (play-test round 10b): enemy squads near a squad, in front of
// it, and of a kind. Simple scans over world.squads by anchor, run at most twice a second per squad.

import { hostile } from '../cities/sides';
import { combatStateOf } from '../combat/state';
import type { Soldier, Squad } from '../types';
import type { World } from '../World';

/** Enemy horse: riders and chariots of a military squad (not a general or hero). */
export const isEnemyHorse = (e: Squad): boolean =>
  e.type.role === 'military' && e.type.special === null && (e.type.mount === 'horse' || e.type.mount === 'chariot');

/** Any enemy military squad. */
export const isEnemySoldiers = (e: Squad): boolean => e.type.role === 'military';

/** Enemy soldiers who fight hand to hand. */
export const isHandToHand = (e: Squad): boolean => e.type.role === 'military' && e.type.ranged === null && e.type.weapon !== 'crew';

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

/**
 * Every living enemy man of `owner` in the open within `r` of (x, z), with his squad and distance. Reads the
 * combat hash of the last tick, which is when the men last moved.
 */
export function enemyMen(world: World, owner: number, x: number, z: number, r: number, each: (so: Soldier, sq: Squad, d: number) => void): void {
  const cs = combatStateOf(world);
  const n = cs.hash.query(x, z, r, cs.nbuf);
  // A copy: what `each` does may use the same buffer.
  for (const j of cs.nbuf.slice(0, n)) {
    const so = cs.items[j]!;
    const sq = cs.itemSquad[j]!;
    if (!so.alive || sq.destroyed || sq.garrison >= 0 || !hostile(world, owner, sq.owner)) continue;
    const d = Math.hypot(so.pos.x - x, so.pos.z - z);
    if (d <= r) each(so, sq, d);
  }
}

/** Mean fatigue of the living men (1 when there are none). */
export function meanFatigue(sq: Squad): number {
  let sum = 0;
  let n = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    sum += so.fatigue;
    n++;
  }
  return n > 0 ? sum / n : 1;
}

/** Tire every man by `amount`. */
export function tire(sq: Squad, amount: number): void {
  for (const so of sq.soldiers) if (so.alive) so.fatigue = Math.min(1, so.fatigue + amount);
}

/** Distance (m) between two squads' anchors. */
export function anchorGap(a: Squad, b: Squad): number {
  return Math.hypot(b.anchor.x - a.anchor.x, b.anchor.z - a.anchor.z);
}
