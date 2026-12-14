// The AI at the Market (docs/TECH.md section 32): Normal sells a big surplus when wealth is short and is
// never refused; Easy never trades. The economy is driven on its own, as in aiEconomy.test.ts.

import { describe, expect, it } from 'vitest';
import { hash32, Rng } from '../../src/core/rng';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { DEFAULT_RULES, MAP_SIDE } from '../../src/data/maps';
import { localToWorld } from '../../src/core/math';
import type { Difficulty, PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { generateMap } from '../../src/sim/map/generate';
import type { SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';

function play(difficulty: Difficulty, seconds: number): { world: World; eco: AiEconomy; log: SimEvent[] } {
  const seed = 7;
  const players: PlayerInfo[] = [
    { id: 0, name: 'AI', nation: 'england', color: 0x2f6fdb, isHuman: true, difficulty },
    { id: 1, name: 'Rival', nation: 'japan', color: 0xd63a2f, isHuman: true },
  ];
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'goldenBasin', players: 2 });
  const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, map: 'goldenBasin', size: 'small' } });
  setupSkirmish(world);
  const ps = world.player(0);
  const city = world.getCity(ps.capital)!;
  const hall = world.getBuilding(city.townHall)!;
  const at = localToWorld(hall, hall.rot, 0, 26);
  const market = placeBuilding(world, 0, 'market', at.x, at.z, hall.rot, city.id, false);
  finishBuilding(world, econOf(world), market);
  // Plenty of food and no wealth: the next age waits on wealth.
  ps.resources.food = 3000;
  ps.resources.wealth = 0;
  const def = DIFFICULTY[difficulty];
  const eco = new AiEconomy(world, 0, PERSONALITY.england, def, new Rng(hash32(seed ^ 0x9e3779b1)), newBlackboard());
  const log: SimEvent[] = [];
  let seq = world.events.lastSeq;
  let timer = 0;
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push(e));
    timer -= SIM_DT;
    if (timer <= 0) {
      timer += def.think;
      eco.think(def.think);
    }
  }
  return { world, eco, log };
}

describe('AI market trading', () => {
  it('Normal sells surplus food for wealth and is never refused at the Market', () => {
    const { eco, log } = play('normal', 90);
    const sold = log.filter((e) => e.kind === 'marketTraded' && e.owner === 0 && e.sell);
    expect(sold.length).toBeGreaterThan(0);
    expect(eco.trading.lots).toBe(log.filter((e) => e.kind === 'marketTraded' && e.owner === 0).length);
    const market = log.filter((e) => e.kind === 'refused' && e.owner === 0 && /Market|Not enough (Food|Timber|Stone|Metal)/.test(e.reason));
    expect(market).toEqual([]);
  });

  it('Easy never trades', () => {
    const { eco, log } = play('easy', 90);
    expect(log.some((e) => e.kind === 'marketTraded')).toBe(false);
    expect(eco.trading.lots).toBe(0);
  });
});
