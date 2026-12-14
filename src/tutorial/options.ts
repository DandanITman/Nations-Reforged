// The GameOptions a tutorial starts with (docs/TECH.md section 29): its small map and seed, start age and
// resources, the human (Japan) alone in the lobby (the neutral side, added by the game, brings the
// scripted enemies: tutorials have no AI player), and the tutorial id.

import { LAST_AGE } from '../data/ages';
import { DEFAULT_RULES } from '../data/maps';
import { PLAYER_COLORS } from '../data/players';
import type { GameOptions } from '../game/Game';
import { tutorialSpec } from './defs';

/** Match options for tutorial `id`. Throws on an unknown id. */
export function tutorialOptions(id: string, debug = false): GameOptions {
  const spec = tutorialSpec(id);
  if (spec === undefined) throw new Error(`Unknown tutorial: ${id}`);
  const m = spec.match;
  return {
    seed: m.seed,
    debug,
    mode: 'skirmish',
    rules: {
      ...DEFAULT_RULES,
      map: m.map,
      size: 'small',
      startAge: m.startAge,
      lastAge: LAST_AGE,
      resources: m.resources,
      relicVictory: false,
      wonderVictory: false,
      events: false,
    },
    players: [{ id: 0, name: 'Player', nation: 'japan', color: PLAYER_COLORS[0]!, isHuman: true }],
    tutorial: spec.id,
  };
}
