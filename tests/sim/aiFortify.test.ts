// The AI's Fortify decisions (docs/TECH.md section 31): price and size come from the sim's cheap
// fortifyEstimate; the AI never makes a plan itself (no planFortify, planFortifyStep or readyFortify),
// asks for at most one estimate and orders at most one ring per think, and waits for its next city
// level when the estimate says the ring passes the wall limit. The forts module is wrapped to count
// the AI's calls; the economy runs on its own (its player marked human, the test plays the military).

import { describe, expect, it, vi } from 'vitest';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { hash32, Rng } from '../../src/core/rng';
import { DEFAULT_RULES, MAP_SIDE, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { generateMap } from '../../src/sim/map/generate';
import type { SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';

const calls = vi.hoisted(() => ({ estimate: 0, plan: 0, limit: false }));

vi.mock('../../src/sim/forts', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../src/sim/forts')>();
  return {
    ...mod,
    fortifyEstimate: (...a: Parameters<typeof mod.fortifyEstimate>): ReturnType<typeof mod.fortifyEstimate> => {
      calls.estimate++;
      const e = mod.fortifyEstimate(...a);
      // The wall limit test: every estimate says the ring is over the limit.
      return e !== null && calls.limit ? { ...e, problem: 'Wall limit reached' } : e;
    },
    planFortify: (...a: Parameters<typeof mod.planFortify>): ReturnType<typeof mod.planFortify> => {
      calls.plan++;
      return mod.planFortify(...a);
    },
    planFortifyStep: (...a: Parameters<typeof mod.planFortifyStep>): ReturnType<typeof mod.planFortifyStep> => {
      calls.plan++;
      return mod.planFortifyStep(...a);
    },
    readyFortify: (...a: Parameters<typeof mod.readyFortify>): ReturnType<typeof mod.readyFortify> => {
      calls.plan++;
      return mod.readyFortify(...a);
    },
  };
});

interface Thinks {
  world: World;
  log: SimEvent[];
  /** Per think: estimates asked, plans asked, fortify orders. */
  estimates: number[];
  plans: number[];
  orders: number[];
}

/** Player 0's AI economy on a small generated map, rich, with the military naming its capital for walls. */
function run(nation: NationId, seed: number, kind: MapKind, seconds: number, until: (w: World, log: SimEvent[]) => boolean): Thinks {
  const players: PlayerInfo[] = [
    { id: 0, name: 'AI', nation, color: 0x2f6fdb, isHuman: true, difficulty: 'normal' },
    { id: 1, name: 'Rival', nation: nation === 'japan' ? 'england' : 'japan', color: 0xd63a2f, isHuman: true },
    { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
  ];
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: 2 });
  const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, map: kind, size: 'small' } });
  world.recorder = [];
  setupSkirmish(world);
  const ps = world.player(0);
  ps.resources.timber = 4000;
  ps.resources.stone = 2000;
  const board = newBlackboard();
  board.fortify = [ps.capital];
  const def = DIFFICULTY.normal;
  const eco = new AiEconomy(world, 0, PERSONALITY[nation], def, new Rng(hash32(seed ^ 0x9e3779b1)), board);
  const out: Thinks = { world, log: [], estimates: [], plans: [], orders: [] };
  // Fortify orders as the AI issues them (the record shows them when they apply, a tick later).
  let issued = 0;
  const issue = world.issue.bind(world);
  world.issue = (cmd): void => {
    if (cmd.kind === 'fortify') issued++;
    issue(cmd);
  };
  let seq = world.events.lastSeq;
  let timer = 0;
  for (let i = 0; i < seconds / SIM_DT; i++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => out.log.push(e));
    timer -= SIM_DT;
    if (timer > 0) continue;
    timer += def.think;
    const e0 = calls.estimate;
    const p0 = calls.plan;
    const o0 = issued;
    eco.think(def.think);
    out.estimates.push(calls.estimate - e0);
    out.plans.push(calls.plan - p0);
    out.orders.push(issued - o0);
    if (until(world, out.log)) break;
  }
  return out;
}

const placed = (log: SimEvent[]): number => log.filter((e) => e.kind === 'fortifyPlaced' && e.owner === 0).length;

describe('AI Fortify on estimates', () => {
  for (const [nation, seed, kind] of [
    ['england', 7, 'goldenBasin'],
    ['japan', 3, 'mountainPasses'],
  ] as const) {
    it(`a ${nation} AI rings the city the military names: estimates only, one per think, one order`, () => {
      calls.limit = false;
      const r = run(nation, seed, kind, 90, (_w, log) => placed(log) > 0);
      expect(placed(r.log)).toBe(1);
      // It asked the sim for estimates, never for a plan.
      expect(r.estimates.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
      expect(Math.max(...r.estimates)).toBeLessThanOrEqual(1);
      expect(r.plans.every((n) => n === 0)).toBe(true);
      expect(Math.max(...r.orders)).toBe(1);
      expect(r.orders.reduce((a, b) => a + b, 0)).toBe(1);
      // The estimate's price was right: the sim took the order.
      expect(r.log.filter((e) => e.kind === 'refused' && e.owner === 0).map((e) => (e as { reason: string }).reason)).toEqual([]);
    });
  }

  it('waits for the next city level when the estimate says the wall limit is reached', () => {
    calls.limit = true;
    const r = run('england', 7, 'goldenBasin', 60, () => false);
    calls.limit = false;
    expect(placed(r.log)).toBe(0);
    expect(r.orders.every((n) => n === 0)).toBe(true);
    // One estimate per layout and level, not one every think.
    expect(r.estimates.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(6);
    expect(r.plans.every((n) => n === 0)).toBe(true);
  });
});
