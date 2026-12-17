// The AI at the Market (docs/TECH.md section 32): every difficulty can fund its first age-up.
// Normal also sells a big surplus when wealth is short. Easy stops when it can pay for the age.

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
import { AGE_RESEARCH, researchOffer } from '../../src/sim/economy/research';
import { econOf } from '../../src/sim/economy/state';
import { generateMap } from '../../src/sim/map/generate';
import type { SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';

function play(difficulty: Difficulty, seconds: number, wealth = 0): { world: World; eco: AiEconomy; log: SimEvent[] } {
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
  // Plenty of spare food to sell.
  ps.resources.food = 3000;
  ps.resources.wealth = wealth;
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

  it('Easy skips trading if it already has the wealth for its first age-up', () => {
    const { eco, log } = play('easy', 90, 150);
    expect(log.some((e) => e.kind === 'marketTraded')).toBe(false);
    expect(eco.trading.lots).toBe(0);
  });

  it.each(['easy', 'normal', 'hard', 'expert'] as const)('%s funds the Classical age from zero wealth without rare sites or gold mines', (difficulty) => {
    const seed = 7;
    const players: PlayerInfo[] = [
      { id: 0, name: 'AI', nation: 'england', color: 0x2f6fdb, isHuman: false, difficulty },
      { id: 1, name: 'Rival', nation: 'japan', color: 0xd63a2f, isHuman: true },
    ];
    const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'goldenBasin', players: 2 });
    map.rares.length = 0;
    map.deposits = map.deposits.filter((d) => d.kind !== 'gold').map((d, id) => ({ ...d, id }));
    const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, map: 'goldenBasin', size: 'small' } });
    setupSkirmish(world);
    const ps = world.player(0);
    expect(ps.resources.wealth).toBe(0);
    const needed = researchOffer(world, 0, AGE_RESEARCH)!.cost.wealth!;
    let earned = 0;
    let seq = world.events.lastSeq;
    for (let i = 0; i < 480 / SIM_DT && ps.age === 1; i++) {
      world.step();
      seq = world.events.forEachSince(seq, (e) => {
        if (e.kind === 'marketTraded' && e.owner === 0 && e.sell) earned += e.wealth;
      });
    }
    expect(world.buildings.some((b) => b.owner === 0 && b.type === 'market' && b.state === 'done')).toBe(true);
    expect(earned).toBeGreaterThanOrEqual(needed);
    expect(ps.age).toBe(2);
  });
});
