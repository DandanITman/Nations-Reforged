// Play-test round 16 (battleline: "npcs kind of crowd together instead of making it look like a
// battlefield fight"): melee squads spread over the enemy's front instead of all closing on the nearest
// enemy squad. This keeps, per owner, how many of its melee squads go for each enemy squad this tick, so a
// squad picking a target (scan.ts nearestFoe: attack moves, stance picks) pays for one its friends already
// hold. Counts are rebuilt at the start of updateTargets and kept up to date as squads pick (targeting.ts),
// so squads that pick in the same tick see each other. Runtime only: it follows from the squads' orders.

import type { Squad } from '../types';
import type { World } from '../World';

/** A melee squad pays SHARE_STEP (m) for each friendly melee squad already on a target... */
export const SHARE_STEP = 10;
/** ...and SHARE_FULL (m) more for each past the first two: a third joins only when nothing else is near. */
export const SHARE_FULL = 30;

/** Key of (owner, target squad id). Owners are small (players, the neutral side). */
const key = (owner: number, target: number): number => target * 64 + (owner & 63);

const counts = new Map<number, number>();
/** The world the counts were built for: another world (tests run several) reads no cost. */
let current: World | null = null;

/** True for a squad that closes to fight hand to hand (a military squad with no ranged weapon, not a general). */
export const meleeSquad = (sq: Squad): boolean => sq.type.role === 'military' && sq.type.ranged === null && sq.type.special !== 'general' && sq.type.gun === null;

/** The enemy squad id `sq` goes for: its attack order's target, else its auto target (-1 for none). */
export const aimOf = (sq: Squad): number => (sq.destroyed ? -1 : sq.order.kind === 'attack' ? sq.order.target : sq.target);

/** Rebuild the counts from every melee squad's aim. */
export function countShares(world: World): void {
  counts.clear();
  current = world;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (!meleeSquad(sq)) continue;
    const t = aimOf(sq);
    if (t !== -1) add(sq.owner, t, 1);
  }
}

function add(owner: number, target: number, d: number): void {
  const k = key(owner, target);
  const n = (counts.get(k) ?? 0) + d;
  if (n <= 0) counts.delete(k);
  else counts.set(k, n);
}

/** A melee squad's aim changed from `before` to `after` this tick: keep the counts right. */
export function moveShare(world: World, sq: Squad, before: number, after: number): void {
  if (before === after || world !== current || !meleeSquad(sq)) return;
  if (before !== -1) add(sq.owner, before, -1);
  if (after !== -1) add(sq.owner, after, 1);
}

/** Cost (m) for melee squad `sq` of going for enemy squad `e`: by the friends already on it (0 for others). */
export function shareCost(world: World, sq: Squad, e: Squad): number {
  if (world !== current || !meleeSquad(sq)) return 0;
  let n = counts.get(key(sq.owner, e.id)) ?? 0;
  if (aimOf(sq) === e.id) n--;
  if (n <= 0) return 0;
  return n * SHARE_STEP + (n > 1 ? (n - 1) * SHARE_FULL : 0);
}
