// Small helpers shared by Dig In, disarming and the town bell: costs and refusals.

import { RESOURCE_NAMES, RESOURCES, type Cost, type Resource } from '../../data/resources';
import type { PlayerState, Squad, Soldier } from '../types';
import type { World } from '../World';

/** The first resource the player lacks for `cost`, or null when it is affordable. */
export function lacking(ps: PlayerState, cost: Cost): Resource | null {
  for (let i = 0; i < RESOURCES.length; i++) {
    const r = RESOURCES[i]!;
    const c = cost[r];
    if (c !== undefined && c > 0 && ps.resources[r] + 1e-9 < c) return r;
  }
  return null;
}

export const notEnough = (r: Resource): string => `Not enough ${RESOURCE_NAMES[r]}`;

export function pay(ps: PlayerState, cost: Cost): void {
  for (let i = 0; i < RESOURCES.length; i++) {
    const r = RESOURCES[i]!;
    const c = cost[r];
    if (c !== undefined) ps.resources[r] = Math.max(0, ps.resources[r] - c);
  }
}

/** A short refusal for the UI. */
export function refuse(world: World, owner: number, reason: string): void {
  world.events.push({ kind: 'refused', owner, reason }, world.tick);
}

/** First living soldier of a squad, or undefined. */
export function leadOf(sq: Squad): Soldier | undefined {
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (s[i]!.alive) return s[i];
  return undefined;
}

/** Distance from (x, z) to the nearest living soldier of `sq` (Infinity when none). */
export function nearestMan(sq: Squad, x: number, z: number): number {
  let best = Infinity;
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) {
    const so = s[i]!;
    if (!so.alive) continue;
    const dx = so.pos.x - x;
    const dz = so.pos.z - z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
