// Sides (GDD 13.1): who fights whom. Players with the same lobby team are allies; without teams every
// other player is an enemy. Shared by placement (siege forts), capture and victory.

import type { PlayerInfo } from '../../data/players';
import type { World } from '../World';

/** Player info by id (players are indexed by id; falls back to a search). */
function infoOf(world: World, player: number): PlayerInfo | undefined {
  const p = world.players[player];
  return p !== undefined && p.id === player ? p : world.players.find((q) => q.id === player);
}

/**
 * Team of a player: `team` on its PlayerInfo when the lobby set one, else a team of its own
 * (-1 - id, so it never matches a lobby team number).
 */
export function teamOf(world: World, player: number): number {
  const t = (infoOf(world, player) as { team?: unknown } | undefined)?.team;
  return typeof t === 'number' && Number.isFinite(t) ? t : -1 - player;
}

/** True when `a` and `b` are the same player or on the same team. */
export function allied(world: World, a: number, b: number): boolean {
  return a === b || teamOf(world, a) === teamOf(world, b);
}

/** True when both are players and not allied. */
export function hostile(world: World, a: number, b: number): boolean {
  return a >= 0 && b >= 0 && !allied(world, a, b);
}
