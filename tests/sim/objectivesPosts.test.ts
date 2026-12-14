// City-state garrison posts (docs/TECH.md sections 26.2 and 30): a walled square counts only soldiers
// inside the walls, so every post of a walled city-state stands inside its wall ring.

import { describe, expect, it } from 'vitest';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { cityInside, insideAt } from '../../src/sim/forts';
import { generateMap } from '../../src/sim/map/generate';
import { setupObjectives } from '../../src/sim/objectives';
import { objOf } from '../../src/sim/objectives/state';
import { World } from '../../src/sim/World';
import { PLAYERS } from './helpers';

const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];

describe('city-state garrison posts', () => {
  it('stand inside the walls of a walled city-state', () => {
    let posts = 0;
    for (const seed of [42, 99]) {
      const map = generateMap(seed, { width: 640, depth: 640, kind: 'twinRivers', players: 2 });
      const world = new World(map, { players: WITH_NEUTRAL, seed });
      for (const p of world.players) setupSkirmishPlayer(world, p.id);
      setupObjectives(world);
      world.step();
      const st = objOf(world);
      for (const o of world.objectives) {
        if (o.kind !== 'cityState') continue;
        const region = cityInside(world, world.getCity(o.city)!);
        if (region === null) continue;
        for (const g of st.recs.get(o.id)!.guards) {
          expect(insideAt(region, g.x, g.z), `seed ${seed} city-state ${o.id} squad ${g.squad}`).toBe(true);
          posts++;
        }
      }
    }
    expect(posts).toBeGreaterThan(8);
  }, 60_000);
});
