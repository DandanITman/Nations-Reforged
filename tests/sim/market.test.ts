// Market trading (docs/TECH.md section 32): prices with spread, steps and limits, drift back to base,
// lot by lot fills that stop with a refusal, refused and ignored orders, no caps and no gathered stats,
// the event, and a deterministic world hash.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import { MARKET } from '../../src/data/market';
import { marketPrice, setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { worldHash } from '../../src/save/hash';
import type { Building, Command, SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function marketWorld(seed = 1): { world: World; market: Building; site: Building; foreign: Building } {
  const world = new World(flatMap(480), { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  const hall = (p: number): Building => world.getBuilding(world.getCity(world.player(p).capital)!.townHall)!;
  const at = (p: number, lz: number): { x: number; z: number } => localToWorld(hall(p), hall(p).rot, 0, lz);
  const city = (p: number): number => world.player(p).capital;
  const market = placeBuilding(world, 0, 'market', at(0, 24).x, at(0, 24).z, 0, city(0), false);
  finishBuilding(world, econOf(world), market);
  const site = placeBuilding(world, 0, 'market', at(0, -24).x, at(0, -24).z, 0, city(0), false);
  const foreign = placeBuilding(world, 1, 'market', at(1, 24).x, at(1, 24).z, 0, city(1), false);
  finishBuilding(world, econOf(world), foreign);
  return { world, market, site, foreign };
}

function run(world: World, seconds: number): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = world.events.lastSeq;
  for (let t = 0; t < Math.round(seconds * 20); t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push(e));
  }
  return log;
}

const trade = (building: number, resource: string, sell: boolean, lots: number, player = 0): Command =>
  ({ kind: 'marketTrade', player, building, resource, sell, lots }) as Command;

describe('market prices', () => {
  it('buys above and sells below the base price, steps per lot and stays inside the limits', () => {
    const { world } = marketWorld();
    const ps = world.player(0);
    expect(marketPrice(ps, 'food', false)).toBe(100);
    expect(marketPrice(ps, 'food', true)).toBe(60);
    expect(marketPrice(ps, 'stone', false)).toBe(125);
    expect(marketPrice(ps, 'metal', true)).toBe(75);
    ps.market.food = 1.5;
    expect(marketPrice(ps, 'food', false)).toBe(150);
    ps.market.food = MARKET.min;
    expect(marketPrice(ps, 'food', true)).toBe(18);
  });

  it('drifts back toward base and never past it', () => {
    const { world } = marketWorld();
    const ps = world.player(0);
    ps.market.food = 1.1;
    ps.market.timber = 0.98;
    run(world, 10);
    expect(ps.market.food).toBeCloseTo(1.1 - MARKET.drift * 10, 3);
    expect(ps.market.timber).toBe(1);
    run(world, 60);
    expect(ps.market.food).toBe(1);
  });
});

describe('market trades', () => {
  it('buys lot by lot at a steady price, skipping caps and gathered stats', () => {
    const { world, market } = marketWorld();
    const ps = world.player(0);
    ps.resources.wealth = 1000;
    const food = ps.resources.food;
    world.issue(trade(market.id, 'food', false, 3));
    const log = run(world, 0.05);
    // 100 wealth a lot: buying does not raise the price (play-test round 10).
    expect(ps.resources.wealth).toBe(1000 - 300);
    expect(ps.resources.food).toBe(food + 300);
    expect(ps.market.food).toBeCloseTo(1, 2);
    expect(ps.stats.gathered.food).toBe(0);
    expect(log.filter((e) => e.kind === 'marketTraded')).toEqual([
      expect.objectContaining({ owner: 0, building: market.id, resource: 'food', sell: false, lots: 3, wealth: 300 }),
    ]);
    expect(log.some((e) => e.kind === 'refused')).toBe(false);
  });

  it('sells until the stock runs out, then refuses the rest', () => {
    const { world, market } = marketWorld();
    const ps = world.player(0);
    ps.resources.timber = 250;
    const wealth = ps.resources.wealth;
    world.issue(trade(market.id, 'timber', true, 5));
    const log = run(world, 0.05);
    // 60 then 57 wealth: two full lots, the third is short.
    expect(ps.resources.timber).toBe(50);
    expect(ps.resources.wealth).toBe(wealth + 60 + 57);
    expect(ps.market.timber).toBeCloseTo(0.9, 2);
    const traded = log.filter((e) => e.kind === 'marketTraded');
    expect(traded).toEqual([expect.objectContaining({ lots: 2, wealth: 117, sell: true })]);
    expect(log.filter((e) => e.kind === 'refused').map((e) => (e as { reason: string }).reason)).toEqual(['Not enough Timber']);
  });

  it('refuses an unfinished Market and ignores bad orders', () => {
    const { world, market, site, foreign } = marketWorld();
    const ps = world.player(0);
    ps.resources.wealth = 5000;
    const before = { ...ps.resources };
    world.issue(trade(site.id, 'food', false, 1));
    world.issue(trade(foreign.id, 'food', false, 1));
    world.issue(trade(market.id, 'wealth', true, 1));
    world.issue(trade(market.id, 'knowledge', false, 1));
    world.issue({ kind: 'marketTrade', player: 0, building: market.id, resource: 'food', sell: 'yes', lots: 1 } as unknown as Command);
    const hall = world.getCity(ps.capital)!.townHall;
    world.issue(trade(hall, 'food', false, 1));
    const log = run(world, 0.05);
    expect(ps.resources).toEqual(before);
    expect(log.filter((e) => e.kind === 'refused').map((e) => (e as { reason: string }).reason)).toEqual(['The Market is not finished']);
    expect(log.some((e) => e.kind === 'marketTraded')).toBe(false);
  });

  it('clamps lots to 1 .. maxLots', () => {
    const { world, market } = marketWorld();
    const ps = world.player(0);
    ps.resources.wealth = 100000;
    world.issue(trade(market.id, 'stone', false, 99));
    world.issue(trade(market.id, 'metal', false, 0));
    const log = run(world, 0.05);
    const lots = log.filter((e) => e.kind === 'marketTraded').map((e) => (e as { lots: number }).lots);
    expect(lots).toEqual([MARKET.maxLots, 1]);
  });

  it('gives the same world hash for the same trades, and a different one without them', () => {
    const play = (trades: boolean): string => {
      const { world, market } = marketWorld(7);
      world.player(0).resources.wealth = 600;
      if (trades) {
        world.issue(trade(market.id, 'food', false, 2));
        world.issue(trade(market.id, 'timber', true, 1));
      }
      run(world, 5);
      return worldHash(world).resources;
    };
    expect(play(true)).toBe(play(true));
    expect(play(true)).not.toBe(play(false));
  });
});
