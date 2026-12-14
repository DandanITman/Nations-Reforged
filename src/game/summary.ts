// What the post-match screen shows (docs/TECH.md section 28.4): the lobby players, the history samples
// up to the end, each player's totals and how the match ended. Plain data copied out of the World, so
// the game can be disposed while the screen is open.

import { MAPS } from '../data/maps';
import type { PlayerInfo } from '../data/players';
import { allied } from '../sim/cities/sides';
import { sampleHistory, type HistorySample } from '../sim/history';
import type { PlayerState } from '../sim/types';
import type { World } from '../sim/World';
import { victoryKind, type VictoryKind } from '../ui/outcomeText';
import type { GameOptions } from './Game';

export interface PlayerSummary {
  info: PlayerInfo;
  stats: PlayerState['stats'];
  age: number;
  defeated: boolean;
  /** On the winning side. */
  won: boolean;
}

export interface MatchSummary {
  /** The options the match started with (Rematch starts them again). */
  options: GameOptions;
  humanPlayer: number;
  /** Lobby players (the neutral side left out), by id. */
  players: PlayerSummary[];
  history: HistorySample[];
  /** Winner id, or -1 when the match was not decided. */
  winner: number;
  /** 'victory' / 'defeat' for the human, 'left' when they quit before the end. */
  result: 'victory' | 'defeat' | 'left';
  /** Match time in seconds (when it was decided, else when the human left). */
  time: number;
  mapName: string;
  /** Territory cells on the map (the territory chart shows a share of it). */
  mapCells: number;
  /** The match's last age (the age chart's top). */
  lastAge: number;
  /** How the match was won (the post-match result icon), or null when it was not decided. */
  how: VictoryKind | null;
}

const copyStats = (s: PlayerState['stats']): PlayerState['stats'] => ({ ...s, gathered: { ...s.gathered } });

/** Copy the match out of `world` for the post-match screen. */
export function summarize(world: World, options: GameOptions, humanPlayer: number): MatchSummary {
  const out = world.outcome;
  const end = out !== null ? out.time : world.time;
  const history = world.history.filter((h) => h.time <= end + 1e-6);
  const last = history[history.length - 1];
  // The graphs run to the end: add a sample of now when the last one is older.
  if (last === undefined || last.time < end - 1e-6) {
    const now = sampleHistory(world);
    now.time = end;
    history.push(now);
  }
  const players: PlayerSummary[] = [];
  for (const info of world.players) {
    if (info.neutral === true) continue;
    const ps = world.playerStates[info.id];
    if (ps === undefined) continue;
    players.push({
      info: { ...info },
      stats: copyStats(ps.stats),
      age: ps.age,
      defeated: ps.defeated,
      won: out !== null && allied(world, info.id, out.winner),
    });
  }
  const human = world.playerStates[humanPlayer];
  let result: MatchSummary['result'];
  if (out !== null) result = allied(world, humanPlayer, out.winner) ? 'victory' : 'defeat';
  else result = human?.defeated === true ? 'defeat' : 'left';
  return {
    options,
    humanPlayer,
    players,
    history,
    winner: out !== null ? out.winner : -1,
    result,
    time: end,
    mapName: MAPS[world.rules.map]?.name ?? 'Skirmish',
    mapCells: world.territory.cols * world.territory.rows,
    lastAge: world.rules.lastAge,
    how: victoryKind(world),
  };
}
