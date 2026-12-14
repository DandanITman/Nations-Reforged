// Victory and defeat (docs/TECH.md section 23.2, GDD 13): what the overlay says when the match is decided
// or the human player is out. Plain functions, no DOM.

import { RESOURCES } from '../data/resources';
import { allied } from '../sim/cities/sides';
import type { PlayerState } from '../sim/types';
import type { World } from '../sim/World';
import { formatAmount } from './econText';
import { formatClock } from './TopBar';

/** How a match was won (the victory/<kind>.png icons): capitals taken, relics held or a Great Wonder kept. */
export type VictoryKind = 'conquest' | 'relic' | 'wonder';

/**
 * How the decided match in `world` was won, or null while it goes on. A relic or wonder countdown that ran
 * out stays in World.countdowns once the outcome is set (TECH 26.4), so one of the winning side's that ended
 * by the outcome time names it; otherwise the last enemy capital fell.
 */
export function victoryKind(world: World): VictoryKind | null {
  const out = world.outcome;
  if (out === null) return null;
  for (const c of world.countdowns) if (c.endsAt <= out.time + 1e-6 && allied(world, c.player, out.winner)) return c.kind;
  return 'conquest';
}

export interface OutcomeView {
  kind: 'victory' | 'defeat';
  /** How the match was won (or, for a player whose capital fell, lost): the overlay's icon. */
  how: VictoryKind;
  title: string;
  /** One line under the title. */
  sub: string;
  /** "Match time 23:41". */
  time: string;
  /** A short stats line from PlayerState.stats. */
  stats: string;
}

/** "340 kills, 210 lost, 28 squads trained, 45 buildings, 18.2k gathered". */
export function statsLine(stats: PlayerState['stats']): string {
  let gathered = 0;
  for (const r of RESOURCES) gathered += stats.gathered[r] ?? 0;
  return [
    `${stats.kills} kills`,
    `${stats.lost} lost`,
    `${stats.trained} ${stats.trained === 1 ? 'squad' : 'squads'} trained`,
    `${stats.buildings} ${stats.buildings === 1 ? 'building' : 'buildings'}`,
    `${formatAmount(gathered)} gathered`,
  ].join(', ');
}

/** The line under "Victory" for each way to win. */
const VICTORY_SUB: Record<VictoryKind, string> = {
  conquest: 'Every enemy capital has fallen.',
  relic: 'Your side held every relic to the end of the countdown.',
  wonder: 'Your Great Wonder stood to the end of the countdown.',
};

/**
 * The overlay for `player`, or null while the match goes on for them. `defeatedAt` is the sim time the
 * player was first seen defeated (used as the match time until the match is decided).
 */
export function outcomeOf(world: World, player: number, defeatedAt: number): OutcomeView | null {
  const ps = world.playerStates[player];
  if (!ps) return null;
  const out = world.outcome;
  let kind: OutcomeView['kind'];
  let sub: string;
  let time: number;
  let how: VictoryKind = 'conquest';
  if (out !== null) {
    kind = out.winner === player ? 'victory' : 'defeat';
    time = out.time;
    // A player whose own capital fell lost by conquest, whatever won the match in the end.
    how = ps.defeated && kind === 'defeat' ? 'conquest' : (victoryKind(world) ?? 'conquest');
    if (kind === 'victory') sub = VICTORY_SUB[how];
    else {
      const winner = world.players.find((p) => p.id === out.winner);
      sub = ps.defeated ? 'Your capital has fallen.' : `${winner ? winner.name : 'Another player'} has won the match.`;
    }
  } else if (ps.defeated) {
    kind = 'defeat';
    sub = 'Your capital has fallen.';
    time = defeatedAt;
  } else {
    return null;
  }
  return {
    kind,
    how,
    title: kind === 'victory' ? 'Victory' : 'Defeat',
    sub,
    time: `Match time ${formatClock(time)}`,
    stats: statsLine(ps.stats),
  };
}
