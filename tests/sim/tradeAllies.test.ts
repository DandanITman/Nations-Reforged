// Allied trade (play-test round 12, builder caravan): with Commerce 1 (Trade Routes) each Market also gets
// routes to the nearest allied cities (never enemy ones), idle and new caravans take them first and spread
// over the allied cities, allied routes raise no `routeMissing`, a manual order holds the caravan off, and
// a caravan whose allied route breaks takes another route or walks home.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { PlayerInfo } from '../../src/data/players';
import { checkPlacement } from '../../src/sim/cities';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { isAllyRoute, tradesWithAllies } from '../../src/sim/economy/trade';
import { ALLY_TRADE_TECH, MANUAL_HOLD } from '../../src/sim/economy/tuning';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { jobLabel } from '../../src/ui/squadStatus';
import { flatMap } from './helpers';

/** 0 and 1 are allies (team 1); 2 is their enemy. */
const TEAMS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true, team: 1 },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false, team: 1 },
  { id: 2, name: 'C', nation: 'egypt', color: 0xe0b81f, isHuman: false, team: 2 },
];

function teamWorld(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions.push({ id: 0, name: 'Westmarch', x: size * 0.25, z: size * 0.75 }, { id: 1, name: 'Eastreach', x: size * 0.75, z: size * 0.25 });
  // Player 2 starts in the south-east corner: as near to player 0 as the ally is.
  map.starts.push({ x: size * 0.75, z: size * 0.75, radius: 20 });
  const world = new World(map, { players: TEAMS, seed });
  for (let p = 0; p < 3; p++) setupSkirmishPlayer(world, p);
  return world;
}

function run(world: World, seconds: number, log: SimEvent[] = [], until?: (e: SimEvent) => boolean): SimEvent[] {
  let seq = world.events.lastSeq;
  let done = false;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks && !done; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
      if (until?.(e)) done = true;
    });
  }
  return log;
}

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;
const townHall = (world: World, p: number): Building => world.getBuilding(capitalOf(world, p).townHall)!;

function findSpot(world: World, p: number, type: BuildingTypeId, x: number, z: number, rot: number, maxR = 40): { x: number; z: number } {
  for (let r = 0; r <= maxR; r += 1.5) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 1.5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (checkPlacement(world, p, type, px, pz, rot).ok) return { x: px, z: pz };
    }
  }
  throw new Error(`no spot for ${type} near ${x}, ${z}`);
}

function built(world: World, p: number, type: BuildingTypeId, x: number, z: number, rot: number, city: number): Building {
  const b = placeBuilding(world, p, type, x, z, rot, city, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

/** A finished Market in player 0's capital. */
function market(world: World): Building {
  const th = townHall(world, 0);
  const p = localToWorld(th, th.rot, 0, 32);
  return built(world, 0, 'market', p.x, p.z, th.rot, capitalOf(world, 0).id);
}

/** A second city for player `p`, `dx`, `dz` from its capital. */
function secondCity(world: World, p: number, dx: number, dz: number): City {
  const capital = capitalOf(world, p);
  const spot = findSpot(world, p, 'town_hall', capital.x + dx, capital.z + dz, 0, 30);
  const th = built(world, p, 'town_hall', spot.x, spot.z, 0, -1);
  return world.cities.find((c) => c.townHall === th.id)!;
}

const research = (world: World, p: number): void => {
  world.player(p).techs.push(ALLY_TRADE_TECH);
};

const caravanAt = (world: World, b: Building): Squad => world.spawnSquad(0, 'jp_caravan', localToWorld(b, b.rot, 0, 10), 0);

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e): e is Extract<SimEvent, { kind: K }> => e.kind === kind);

describe('allied trade (Trade Routes)', () => {
  it('needs Commerce 1: then the Market gets a route to the ally, never the enemy, and a caravan runs it for pay', () => {
    const world = teamWorld();
    const m = market(world);
    const caravan = caravanAt(world, m);
    run(world, 2.1);
    // No own second city and no Trade Routes: nothing to trade on, the caravan stays idle as before.
    expect(tradesWithAllies(world, 0)).toBe(false);
    expect(world.routes).toHaveLength(0);
    expect(caravan.job).toBeNull();

    research(world, 0);
    expect(tradesWithAllies(world, 0)).toBe(true);
    const log = run(world, 2.1);
    expect(world.routes).toHaveLength(1);
    const route = world.routes[0]!;
    expect(route).toMatchObject({ owner: 0, from: capitalOf(world, 0).id, to: capitalOf(world, 1).id });
    expect(isAllyRoute(world, route)).toBe(true);
    expect(world.routes.some((r) => world.getCity(r.to)!.owner === 2)).toBe(false);
    // The idle caravan takes it on its own and keeps running it; its card says so.
    expect(caravan.job).toEqual({ kind: 'trade', route: route.id });
    expect(route.caravan).toBe(caravan.id);
    expect(jobLabel(world, caravan)).toBe('Trading with ally');

    const wealth = world.player(0).resources.wealth;
    run(world, 400, log, (e) => e.kind === 'tradeArrived');
    const arrived = ofKind(log, 'tradeArrived');
    expect(arrived).toHaveLength(1);
    expect(arrived[0]!.amount).toBeGreaterThan(0);
    expect(world.player(0).resources.wealth).toBeGreaterThan(wealth);
    // Back home on the same route.
    run(world, 5, log);
    expect(caravan.job).toEqual({ kind: 'trade', route: route.id });
    expect(caravan.path.length).toBeGreaterThan(0);
  });

  it('allied routes without a caravan raise no routeMissing alert', () => {
    const world = teamWorld(2);
    market(world);
    research(world, 0);
    const log = run(world, 45);
    expect(world.routes.filter((r) => isAllyRoute(world, r))).toHaveLength(1);
    expect(ofKind(log, 'routeMissing')).toHaveLength(0);
  });

  it('caravans spread over the allied cities, longest route first, and take allied routes before own ones', () => {
    const world = teamWorld(3, 640);
    const m = market(world);
    // An own second city (an own route) and a second ally city (round 13: within founding reach).
    secondCity(world, 0, 0, -150);
    const ally2 = secondCity(world, 1, -150, 0);
    research(world, 0);
    run(world, 1.1);
    const allyRoutes = world.routes.filter((r) => isAllyRoute(world, r));
    const own = world.routes.filter((r) => !isAllyRoute(world, r));
    expect(allyRoutes.map((r) => r.to).sort((a, b) => a - b)).toEqual([capitalOf(world, 1).id, ally2.id].sort((a, b) => a - b));
    expect(own).toHaveLength(1);

    const longest = allyRoutes.reduce((p, q) => (q.length > p.length ? q : p));
    const first = caravanAt(world, m);
    run(world, 2.1);
    expect(first.job).toEqual({ kind: 'trade', route: longest.id });
    const second = caravanAt(world, m);
    run(world, 2.1);
    const other = allyRoutes.find((r) => r !== longest)!;
    expect(second.job).toEqual({ kind: 'trade', route: other.id });
    // Both allied cities have a caravan: the third takes the own route.
    const third = caravanAt(world, m);
    run(world, 2.1);
    expect(third.job).toEqual({ kind: 'trade', route: own[0]!.id });
    expect(jobLabel(world, third)).toBe('Trading');
  });

  it('a newly trained caravan goes straight onto an allied route', () => {
    const world = teamWorld(4);
    const m = market(world);
    research(world, 0);
    world.player(0).resources.wealth += 500;
    world.player(0).resources.food += 500;
    world.player(0).resources.timber += 500;
    const log = run(world, 1.1);
    world.issue({ kind: 'train', player: 0, building: m.id, typeId: 'jp_caravan', count: 1 });
    run(world, 60, log, (e) => e.kind === 'unitTrained');
    const trained = ofKind(log, 'unitTrained');
    expect(trained).toHaveLength(1);
    const caravan = world.getSquad(trained[0]!.squad)!;
    expect(caravan.job?.kind).toBe('trade');
    expect(isAllyRoute(world, world.routes.find((r) => r.caravan === caravan.id)!)).toBe(true);
  });

  // Round 18: the hold counts from the end of the walk, not from the order (one sent far was called back half way).
  it('a manual order holds the caravan off its allied route until it has arrived and the manual hold runs out', () => {
    const world = teamWorld(5);
    const m = market(world);
    research(world, 0);
    const caravan = caravanAt(world, m);
    run(world, 2.1);
    expect(caravan.job?.kind).toBe('trade');
    world.issue({ kind: 'move', squadIds: [caravan.id], target: { x: m.x - 30, z: m.z }, facing: null, frontage: null });
    let walk = 0;
    for (; caravan.order.kind === 'move' && walk < 60; walk++) run(world, 1);
    expect(walk).toBeLessThan(60);
    run(world, MANUAL_HOLD - 3);
    expect(caravan.job).toBeNull();
    expect(world.routes[0]!.caravan).toBe(-1);
    run(world, 6);
    expect(caravan.job?.kind).toBe('trade');
  });

  it('when the ally is out, the route goes and its caravan takes an own route or walks home', () => {
    const world = teamWorld(6);
    const m = market(world);
    research(world, 0);
    const caravan = caravanAt(world, m);
    run(world, 40);
    expect(caravan.job?.kind).toBe('trade');
    const home = townHall(world, 0);
    const d0 = Math.hypot(caravan.anchor.x - home.x, caravan.anchor.z - home.z);
    expect(d0).toBeGreaterThan(40);

    // No own route: it walks home.
    world.player(1).defeated = true;
    run(world, 1.1);
    expect(world.routes).toHaveLength(0);
    expect(caravan.job).toBeNull();
    expect(caravan.moving).toBe(true);
    run(world, 10);
    expect(Math.hypot(caravan.anchor.x - home.x, caravan.anchor.z - home.z)).toBeLessThan(d0);
  });

  it('a caravan of a broken allied route takes an own route when there is one', () => {
    const world = teamWorld(7);
    const m = market(world);
    research(world, 0);
    const caravan = caravanAt(world, m);
    run(world, 2.1);
    expect(isAllyRoute(world, world.routes.find((r) => r.caravan === caravan.id)!)).toBe(true);
    secondCity(world, 0, 0, -160);
    run(world, 1.1);
    const own = world.routes.find((r) => !isAllyRoute(world, r))!;
    expect(own.caravan).toBe(-1);
    world.player(1).defeated = true;
    run(world, 1.1);
    expect(world.routes).toEqual([own]);
    expect(caravan.job).toEqual({ kind: 'trade', route: own.id });
  });

  it('is deterministic: two worlds from the same setup match', () => {
    const play = (): string => {
      const world = teamWorld(8);
      const m = market(world);
      secondCity(world, 1, -110, 0);
      research(world, 0);
      caravanAt(world, m);
      caravanAt(world, m);
      run(world, 60);
      const routes = world.routes.map((r) => `${r.id}:${r.from}>${r.to}:${r.caravan}:${r.length.toFixed(3)}`);
      const caravans = world.squads.filter((s) => s.type.role === 'caravan').map((s) => `${s.id}:${s.anchor.x.toFixed(3)},${s.anchor.z.toFixed(3)}`);
      return [...routes, ...caravans, world.player(0).resources.wealth.toFixed(4)].join('|');
    };
    expect(play()).toBe(play());
  });
});
