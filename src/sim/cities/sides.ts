// Sides (GDD 13.1): who fights whom. Players with the same lobby team are allies; without teams every
// other player is an enemy. Shared by placement (siege forts), capture and victory.

import type { PlayerInfo } from '../../data/players';
import { segDist2 } from '../combat/scan';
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

/** Civilians keep this far from an enemy army they can see (m). */
const DANGER_R = 40;

/**
 * True when a hostile army `player` sees stands within `r` of (x, z), or of the way from there to (bx, bz). Neutral
 * troops count only while they fight: garrisons and camps keep to their own ground.
 */
export function inDanger(world: World, player: number, x: number, z: number, bx = x, bz = z, r = DANGER_R): boolean {
  for (const sq of world.squads) {
    if (sq.owner === player || sq.type.role !== 'military' || sq.destroyed || sq.garrison >= 0) continue;
    if (segDist2(sq.anchor.x, sq.anchor.z, x, z, bx, bz) > r * r || (!sq.engaged && world.players[sq.owner]?.neutral)) continue;
    if (hostile(world, player, sq.owner) && world.vision.squadVisible(player, sq)) return true;
  }
  return false;
}
