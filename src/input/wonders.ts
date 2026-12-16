// Wonders for the build menu and placement (docs/TECH.md sections 26.1, 26.4 and 26.6): which wonders a
// player's citizens are offered, and why one is greyed (built already, the age, the Wonder victory being
// off for the Great Wonder, the price). Plain functions over sim data, no DOM.

import { LAST_AGE } from '../data/ages';
import { WONDERS, wondersFor, type WonderDef } from '../data/wonders';
import { wonderProblem } from '../sim/cities';
import { greatWallProblem } from '../sim/forts/greatWall';
import type { World } from '../sim/World';
import { shortfallText } from '../ui/econText';

/** Every wonder of the player's nation the match can reach (eras 1 to 3 and the Great Wonder), era order. */
export function wonderOffer(world: World, player: number): WonderDef[] {
  const nation = world.players.find((p) => p.id === player)?.nation;
  if (nation === undefined) return [];
  const last = Math.min(LAST_AGE, world.rules.lastAge);
  const list = wondersFor(nation, last);
  // Era wonders first (1, 2, 3), then the Great Wonder (era 0).
  return list.slice().sort((a, b) => (a.era === 0 ? 9 : a.era) - (b.era === 0 ? 9 : b.era) || WONDERS.indexOf(a) - WONDERS.indexOf(b));
}

/** The player's wonder building of WonderDef `id` (any state), or null. */
export function ownWonder(world: World, player: number, id: string): { state: string } | null {
  for (const b of world.buildings) if (b.type === 'wonder' && b.owner === player && b.variant === id) return b;
  return null;
}

/**
 * Why the player cannot start wonder `w` now ('' when they can): built (or rising) already, the age, the
 * Great Wonder when Wonder victory is off (it gives nothing else), then the price.
 */
export function wonderBlockReason(world: World, player: number, w: WonderDef, resources = world.player(player).resources): string {
  const own = ownWonder(world, player, w.id);
  if (own) return own.state === 'site' ? 'Being built already' : own.state === 'razed' ? 'Razed: rebuild it from its city' : 'Built already';
  const why = w.bonus === 'greatWall' ? greatWallProblem(world, player) : wonderProblem(world, player, w.id);
  if (why !== '') return why;
  if (w.bonus === 'great' && !world.rules.wonderVictory) return 'Wonder victory is off in this match';
  return shortfallText(w.cost, resources);
}
