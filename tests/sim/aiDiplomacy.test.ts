// The AI economy's errands for two nations (docs/TECH.md section 25.4): Persian treaties with the Free
// Cities its caravans go to, and Mongol camps that move; and the English opening behind its palisade.

import { describe, expect, it } from 'vitest';
import { World } from '../../src/sim/World';
import { Rng } from '../../src/core/rng';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { MAP_SIDE, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { setupSkirmish } from '../../src/game/skirmish';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { Camps } from '../../src/sim/ai/economy/camps';
import { EconCtx } from '../../src/sim/ai/economy/ctx';
import { Errands } from '../../src/sim/ai/economy/errands';
import { Builder } from '../../src/sim/ai/economy/spots';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { econOf } from '../../src/sim/economy/state';
import { assignRoute, rebuildRoutes } from '../../src/sim/economy/trade';
import { assignJob } from '../../src/sim/economy/work';
import { generateMap } from '../../src/sim/map/generate';
import { graze } from '../../src/sim/nations/pasture';
import { setupObjectives } from '../../src/sim/objectives';
import type { City } from '../../src/sim/types';
import { addBuilding, flat, FORT_PLAYERS } from './fortsHelpers';
import { withNeutral } from '../../src/game/match';

/** The first two test players, the first one of `nation`, both without an AI of their own. */
const pair = (nation: NationId) => [{ ...FORT_PLAYERS[0]!, nation, isHuman: true }, { ...FORT_PLAYERS[1]!, isHuman: true }];
const ctxOf = (w: World, nation: NationId) =>
  new EconCtx(w, 0, PERSONALITY[nation], { ...DIFFICULTY.hard, slip: 0 }, new Rng(5), newBlackboard());

describe('AI treaties with Free Cities', () => {
  function persia() {
    const w = new World(flat(640), { players: withNeutral(pair('persians')), seed: 31 });
    setupSkirmish(w);
    setupObjectives(w);
    const home = w.getCity(w.player(0).capital)!;
    addBuilding(w, 'market', 0, home.id, home.x + 18, home.z);
    rebuildRoutes(w, econOf(w));
    const route = w.routes.find((r) => r.owner === 0 && w.getCity(r.to)?.freeCity)!;
    const league = w.getCity(route.to)!.freeCity!;
    for (const c of w.cities) if (c.freeCity) c.freeCity.embassies = [];
    const ps = w.player(0);
    ps.resources.wealth = 1000;
    ps.resources.timber = 1000;
    const ctx = ctxOf(w, 'persians');
    const errands = new Errands();
    const look = (hold = 0): void => {
      w.time += 5;
      ctx.begin(5);
      if (hold > 0) ctx.bank.hold({ wealth: hold });
      errands.run(ctx);
      w.step();
    };
    const squads = (n: number): void => { for (let i = 0; i < n; i++) w.spawnSquad(0, 'en_fyrd_spear', { x: home.x + 30 + i * 8, z: home.z + 30 }, 0); };
    const caravan = (): void => {
      const sq = w.spawnSquad(0, civilTypeId('persians', 'caravan'), econOf(w).routes.get(route.id)!.path[0]!, 0);
      assignRoute(w, econOf(w), sq, route);
    };
    return { w, league, look, squads, caravan };
  }

  it('signs the embassy, the guarantee, then develops the city its caravan walks to', () => {
    const { league, look, squads, caravan } = persia();
    squads(2);
    look();
    expect(league.embassies, 'no caravan yet').toEqual([]);
    caravan();
    look();
    expect(league).toMatchObject({ embassies: [0], protector: -1, level: 1 });
    look();
    expect(league).toMatchObject({ protector: 0, level: 1 });
    look();
    expect(league.level).toBe(2);
  });

  it('waits for two squads and leaves savings alone', () => {
    const { league, look, squads, caravan } = persia();
    caravan();
    squads(1);
    look();
    expect(league.embassies).toEqual([]);
    squads(1);
    look(900);
    expect(league.embassies).toEqual([]);
    look();
    expect(league.embassies).toEqual([0]);
  });
});

describe('AI Mongol camps', () => {
  function horde() {
    const w = new World(flat(520), { seed: 7, players: pair('mongols') });
    setupSkirmish(w);
    w.player(0).governor = 'off';
    const city: City = w.getCity(w.player(0).capital)!;
    const hall = w.getBuilding(city.townHall)!;
    const herders = w.squads.filter((q) => q.owner === 0 && q.type.role === 'citizen');
    const farms = city.farmSlots.slice(0, 3).map((s, i) => {
      const f = addBuilding(w, 'farm', 0, city.id, s.x, s.z, s.rot);
      s.building = f.id;
      assignJob(w, econOf(w), herders[i]!, f, 'gather');
      return f;
    });
    const ctx = ctxOf(w, 'mongols');
    const camps = new Camps();
    const builder = new Builder();
    /** Thinks until the camp packs, at most `n` times. */
    const look = (n = 30): boolean => {
      for (let i = 0; i < n && !city.migration; i++) {
        ctx.begin(1);
        camps.run(ctx, builder);
        w.step();
      }
      return city.migration !== undefined;
    };
    return { w, city, hall, farms, ctx, look, eat: () => { for (const f of farms) graze(w, f, 500); } };
  }

  it('moves off worn pasture to near ground, once in five minutes, and never as a seasonal camp', () => {
    const { w, city, hall, look, eat } = horde();
    expect(look(), 'fresh grass').toBe(false);
    const from = { x: hall.x, z: hall.z };
    eat();
    expect(look()).toBe(true);
    expect(city.seasonalCamp).toBeUndefined();
    for (let i = 0; i < 4000 && city.migration; i++) w.step();
    expect(city.migration).toBeUndefined();
    const far = Math.hypot(city.x - from.x, city.z - from.z);
    expect(far).toBeGreaterThan(30);
    expect(far).toBeLessThan(110);
    eat();
    expect(look(), 'too soon').toBe(false);
  });

  it('stays while its own attack is out or being trained', () => {
    const { ctx, look, eat } = horde();
    eat();
    ctx.board.phase = 'attack';
    expect(look()).toBe(false);
    ctx.board.phase = 'build';
    expect(look()).toBe(true);
  });

  it('flees a much stronger army in time, away from it', () => {
    const { w, city, hall, look } = horde();
    for (let i = 0; i < 4; i++) w.spawnSquad(1, 'en_fyrd_spear', { x: hall.x + 60, z: hall.z + i * 8 }, 0);
    expect(look(), 'too near to pack').toBe(false);
    for (const s of w.squads) if (s.owner === 1 && s.type.role === 'military') {
      s.anchor.x += 90;
      for (const so of s.soldiers) so.pos.x += 90;
    }
    w.spawnSquad(0, civilTypeId('mongols', 'scout'), { x: hall.x + 140, z: hall.z + 40 }, 0);
    expect(look(200)).toBe(true);
    expect(city.migration!.arrival.x).toBeLessThan(hall.x);
  });
});

describe('AI England behind its palisade', () => {
  it('raises a woodcutter camp before anything else takes the last timber', () => {
    for (const [seed, kind] of [[109, 'goldenBasin'], [44, 'twinRivers'], [12, 'rollingHills']] as [number, MapKind][]) {
      const players = withNeutral([{ ...FORT_PLAYERS[0]!, nation: 'england', isHuman: false, difficulty: 'normal' }, { ...FORT_PLAYERS[1]!, isHuman: true }]);
      const w = new World(generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: 2 }), { players, seed });
      setupSkirmish(w);
      setupObjectives(w);
      for (let i = 0; i < 180 * 20; i++) w.step();
      expect(w.buildings.some((b) => b.owner === 0 && b.type === 'woodcutter' && b.state === 'done'), `${kind} ${seed}`).toBe(true);
    }
  }, 120_000);
});
