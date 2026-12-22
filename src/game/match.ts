// Building a match's World from its GameOptions (docs/TECH.md sections 17 and 28.1): the map, the players
// with the neutral side, the command recorder and the start (skirmish, objectives, tutorial extras, or the
// battle sandbox). Game, save loading and the replay check all build matches here, so the same options
// always give the same world.

import { DEFAULT_RULES, MAP_SIDE } from '../data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../data/players';
import { CommandRecorder } from '../save/recorder';
import { countIssued } from '../save/tap';
import { generateMap } from '../sim/map/generate';
import { setupObjectives } from '../sim/objectives';
import { setupStarts } from '../sim/starts';
import { World } from '../sim/World';
import { setupTutorial } from '../tutorial';
import type { GameOptions } from './Game';
import { SANDBOX_PLAYERS, setupSandbox } from './sandbox';
import { setupSkirmish } from './skirmish';

export interface Match {
  world: World;
  /** Commands the setup issued (they apply at the first tick; a replay must not issue them again). */
  setupQueued: number;
}

/** The neutral side (city-states, neutral forts, raiders) always takes the slot after the players. */
export function withNeutral(players: PlayerInfo[]): PlayerInfo[] {
  return [...players, { id: players.length, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];
}

/** A new match at tick 0, recording every applied command from the first tick (TECH 17). */
export function createMatch(options: GameOptions): Match {
  const rules = { ...DEFAULT_RULES, ...options.rules };
  const lobby = options.players ?? SANDBOX_PLAYERS;
  const side = MAP_SIDE[rules.size];
  // The battle sandbox keeps the milestone 2 scene on the classic 600 m river map (sim/map/generate).
  const map =
    options.mode === 'battle'
      ? generateMap(options.seed)
      : generateMap(options.seed, { width: side, depth: side, kind: rules.map, players: lobby.length, generation: options.mapGeneration });
  const players = options.mode === 'battle' ? lobby : withNeutral(lobby);
  const world = new World(map, { players, seed: options.seed, rules });
  world.recorder = new CommandRecorder();
  const setupQueued = countIssued(world, () => {
    if (options.mode === 'battle') setupSandbox(world);
    else {
      if (options.openingWealth === 100) {
        for (const p of lobby) if (!p.neutral) world.player(p.id).resources.wealth = 100;
      }
      setupSkirmish(world);
      setupObjectives(world);
      // Each nation's own start (data/starts.ts); a lesson keeps the plain one.
      if (options.tutorial === undefined) setupStarts(world);
      else setupTutorial(world, options.tutorial);
    }
  });
  return { world, setupQueued };
}
