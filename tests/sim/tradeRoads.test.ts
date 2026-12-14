// Trade roads (TECH 33, trade roads): a route's road shows when its first caravan sets off, wears in one
// step per completed trip (full after ROAD.fullTrips), stays on the line the caravan last walked in full
// (the cached path is reused both ways), keeps its wear when the caravan is lost and fades out over
// ROAD.fadeS once the route is removed.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import { ROAD } from '../../src/data/roads';
import type { BuildingTypeId } from '../../src/data/buildings';
import { checkPlacement } from '../../src/sim/cities';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { newRoad, retireRoad, roadLaid, roadLay, roadLength, roadSetOff, roadShown, roadTrip, roadWear, routeRoad, stepRoads, tradeRoads } from '../../src/sim/economy/roads';
import { econOf } from '../../src/sim/economy/state';
import type { Building, City, SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function econWorld(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions.push({ id: 0, name: 'Westmarch', x: size * 0.25, z: size * 0.75 }, { id: 1, name: 'Eastreach', x: size * 0.75, z: size * 0.25 });
  const world = new World(map, { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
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

/** Player 0: a second city 160 m north and a Market in the capital. */
function tradeSetup(world: World): { market: Building; second: City } {
  const capital = capitalOf(world, 0);
  const spot = findSpot(world, 0, 'town_hall', capital.x, capital.z - 160, 0, 30);
  built(world, 0, 'town_hall', spot.x, spot.z, 0, -1);
  const second = world.cities.find((c) => c.owner === 0 && !c.capital)!;
  const th = townHall(world, 0);
  const p = localToWorld(th, th.rot, 0, 32);
  const market = built(world, 0, 'market', p.x, p.z, th.rot, capital.id);
  return { market, second };
}

const arrivals = (log: SimEvent[]): number => log.filter((e) => e.kind === 'tradeArrived').length;

describe('trade roads (sim)', () => {
  it('a route has an unshown road until its first caravan sets off, then wears in one step per trip on the same path', () => {
    const world = econWorld();
    const { market } = tradeSetup(world);
    run(world, 0.05);
    const route = world.routes[0]!;
    const rs = econOf(world).routes.get(route.id)!;
    const road = routeRoad(world, route.id)!;
    expect(road).toBeDefined();
    expect(tradeRoads(world)).toHaveLength(1);
    expect(road.points).toBe(rs.path);
    expect(roadShown(road)).toBe(false);

    const caravan = world.spawnSquad(0, 'jp_caravan', localToWorld(market, market.rot, 0, 10), 0);
    run(world, 2.1);
    expect(caravan.job).toEqual({ kind: 'trade', route: route.id });
    expect(road.started).toBe(true);
    expect(roadShown(road)).toBe(true);
    expect(roadWear(road)).toBe(0);
    const path = rs.path;
    const v0 = road.version;

    // Outbound: the caravan follows the cached path from its second point to the far end.
    expect(caravan.path.at(-1)).toEqual(path.at(-1));
    // It lays the road behind it as it goes, from the Market end.
    expect(roadLaid(road)).toBe(false);
    run(world, 20);
    expect(road.laidA).toBeGreaterThan(5);
    expect(road.laidA).toBeLessThan(roadLength(road));
    expect(road.laidB).toBe(0);
    const log = run(world, 300, [], (e) => e.kind === 'tradeArrived');
    expect(roadLaid(road)).toBe(true);
    expect(arrivals(log)).toBe(1);
    expect(road.trips).toBe(1);
    expect(roadWear(road)).toBeCloseTo(1 / ROAD.fullTrips, 6);
    expect(road.version).toBe(v0 + 1);
    // Home: the same cached path, reversed.
    expect(rs.path).toBe(path);
    expect(caravan.path.length).toBe(path.length - 1);
    for (let i = 0; i < caravan.path.length; i++) expect(caravan.path[i]).toEqual(path[path.length - 2 - i]);

    run(world, 300, log, (e) => e.kind === 'tradeArrived' && arrivals(log) >= 2);
    expect(road.trips).toBe(2);
    expect(road.points).toBe(path);

    // A lost caravan leaves the road as it is.
    killSoldier(world, combatStateOf(world), caravan.soldiers[0]!, caravan, null, 'melee', 0, 0, 0);
    run(world, 1);
    expect(route.caravan).toBe(-1);
    expect(road.trips).toBe(2);
    expect(roadShown(road)).toBe(true);
    expect(road.removed).toBe(false);
  });

  it('a path planned again keeps the road on the old line until the caravan has walked the new one', () => {
    const world = econWorld();
    const { market } = tradeSetup(world);
    run(world, 0.05);
    const route = world.routes[0]!;
    const rs = econOf(world).routes.get(route.id)!;
    const road = routeRoad(world, route.id)!;
    world.spawnSquad(0, 'jp_caravan', localToWorld(market, market.rot, 0, 10), 0);
    run(world, 2.1);
    const log = run(world, 300, [], (e) => e.kind === 'tradeArrived');
    expect(arrivals(log)).toBe(1);
    const old = road.points;
    // The nav grid changed: the next leg plans its path again when it starts (at the second arrival).
    rs.navVersion = -2;
    run(world, 300, log, (e) => e.kind === 'tradeArrived' && arrivals(log) >= 2);
    expect(road.trips).toBe(2);
    // The caravan now walks a fresh path; the road waits on the line it walked in full.
    expect(rs.path).not.toBe(old);
    expect(road.points).toBe(old);
    const fresh = rs.path;
    run(world, 300, log, (e) => e.kind === 'tradeArrived' && arrivals(log) >= 3);
    expect(road.trips).toBe(3);
    expect(road.points).toBe(fresh);
    expect(rs.path).toBe(fresh);
  });

  it('wear is full after ROAD.fullTrips and moves with the walked line', () => {
    const st = econOf(econWorld());
    const a = [{ x: 0, z: 0 }, { x: 50, z: 0 }];
    const road = newRoad(7, 0, 1, 2);
    road.points = a;
    st.roads.push(road);
    roadSetOff(road, a);
    expect(road.version).toBe(1);
    roadSetOff(road, a);
    expect(road.version).toBe(1);
    for (let i = 0; i < ROAD.fullTrips; i++) roadTrip(road, a);
    expect(roadWear(road)).toBe(1);
    const v = road.version;
    expect(v).toBe(1 + ROAD.fullTrips);
    // More trips on a full road: nothing to rebuild.
    roadTrip(road, a);
    roadTrip(road, [{ x: 0, z: 0 }, { x: 50, z: 0 }]);
    expect(road.version).toBe(v);
    expect(roadWear(road)).toBe(1);
    // A new line walked in full: the road and its wear move to it.
    const b = [{ x: 0, z: 0 }, { x: 25, z: 10 }, { x: 50, z: 0 }];
    roadTrip(road, b);
    expect(road.points).toBe(b);
    expect(road.version).toBe(v + 1);
    expect(roadWear(road)).toBe(1);
  });

  it('the first caravan lays the line from the end it set off from, only near the line and only forward', () => {
    const a = [{ x: 0, z: 0 }, { x: 40, z: 0 }, { x: 40, z: 40 }];
    const road = newRoad(8, 0, 1, 2);
    roadSetOff(road, a);
    expect(roadLength(road)).toBeCloseTo(80, 6);
    roadLay(road, a, false, 10, 1);
    expect(road.laidA).toBeCloseTo(10, 6);
    // Too far from the line, or behind the head: nothing.
    roadLay(road, a, false, 30, 20);
    roadLay(road, a, false, 4, 0);
    expect(road.laidA).toBeCloseTo(10, 6);
    roadLay(road, a, false, 40, 5);
    expect(road.laidA).toBeCloseTo(45, 6);
    // Another path (planned again) does not lay this line.
    roadLay(road, [...a], false, 40, 20);
    expect(road.laidA).toBeCloseTo(45, 6);
    // From the far end, until the two ends meet.
    roadLay(road, a, true, 41, 30);
    expect(road.laidB).toBeCloseTo(10, 6);
    expect(roadLaid(road)).toBe(false);
    roadLay(road, a, true, 40, 4);
    expect(roadLaid(road)).toBe(true);
    // Once a trip is done the road is laid in full and laying stops.
    const b = newRoad(9, 0, 1, 2);
    roadSetOff(b, a);
    roadTrip(b, a);
    expect(roadLaid(b)).toBe(true);
    roadLay(b, a, false, 20, 0);
    expect(b.laidA).toBe(0);
  });

  it('a removed route fades its road over ROAD.fadeS; an unstarted one goes at once', () => {
    const world = econWorld();
    const { market } = tradeSetup(world);
    run(world, 0.05);
    const route = world.routes[0]!;
    const road = routeRoad(world, route.id)!;
    world.spawnSquad(0, 'jp_caravan', localToWorld(market, market.rot, 0, 10), 0);
    run(world, 2.1);
    expect(road.started).toBe(true);
    market.state = 'razed';
    run(world, 1.1);
    expect(world.routes).toHaveLength(0);
    expect(road.removed).toBe(true);
    expect(routeRoad(world, route.id)).toBe(road);
    expect(road.fade).toBeLessThan(1);
    expect(road.fade).toBeGreaterThan(0.98);
    run(world, ROAD.fadeS / 2);
    expect(road.fade).toBeGreaterThan(0.45);
    expect(road.fade).toBeLessThan(0.52);
    expect(roadShown(road)).toBe(true);
    run(world, ROAD.fadeS / 2 + 1);
    expect(tradeRoads(world)).toHaveLength(0);
    expect(routeRoad(world, route.id)).toBeUndefined();

    const st = econOf(world);
    const fresh = newRoad(99, 0, 1, 2);
    st.roads.push(fresh);
    retireRoad(st, fresh);
    expect(st.roads).not.toContain(fresh);
    stepRoads(st, 1);
  });
});
