// Skirmish start (docs/TECH.md section 22.3): a finished capital Town Hall at each start area facing
// the map centre, its city and territory, 6 citizens and a scout, START_RESOURCES, Ancient age.

import { describe, expect, it } from 'vitest';
import { localService } from '../../src/data/legacy';
import { localToWorld } from '../../src/core/math';
import { ageDef } from '../../src/data/ages';
import { POP_PER_CITY_LEVEL } from '../../src/data/buildings';
import { NATIONS, type NationId } from '../../src/data/nations';
import { START_RESOURCES } from '../../src/data/resources';
import { SANDBOX_PLAYERS } from '../../src/game/sandbox';
import { setupSkirmish } from '../../src/game/skirmish';
import { cargoOf } from '../../src/sim/nations/wagonCargo';
import { generateMap } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function checkStart(world: World): void {
  const map = world.map;
  for (const info of world.players) {
    const p = info.id;
    const ps = world.player(p);
    const halls = world.buildings.filter((b) => b.owner === p && b.type === 'town_hall');
    expect(halls).toHaveLength(1);
    const th = halls[0]!;
    expect(th.state).toBe('done');
    expect(th.integrity).toBe(th.maxIntegrity);
    const start = map.starts[p]!;
    expect(Math.hypot(th.x - start.x, th.z - start.z)).toBeLessThan(1e-6);
    // It faces the map centre.
    const want = Math.atan2(map.width / 2 - th.x, map.depth / 2 - th.z);
    expect(Math.abs(Math.atan2(Math.sin(th.rot - want), Math.cos(th.rot - want)))).toBeLessThan(1e-6);
    // Its solid footprint blocks the nav grid.
    expect(map.nav.isWalkable(th.x, th.z)).toBe(false);

    const city = world.getCity(ps.capital)!;
    expect(city).toBeDefined();
    expect(city.capital).toBe(true);
    expect(city.owner).toBe(p);
    expect(city.townHall).toBe(th.id);
    expect(th.city).toBe(city.id);
    expect(city.level).toBe(1);
    expect(city.farmSlots.length).toBeGreaterThan(0);
    expect(world.territory.ownerAt(th.x, th.z)).toBe(p);
    expect(world.territory.ownerAt(th.x + city.radius * 0.8, th.z)).toBe(p);

    const mine = world.squads.filter((s) => s.owner === p);
    const citizens = mine.filter((s) => s.type.role === 'citizen');
    const scouts = mine.filter((s) => s.type.role === 'scout');
    expect(citizens).toHaveLength(6);
    expect(scouts).toHaveLength(1);
    expect(mine).toHaveLength(7);
    for (const sq of mine) {
      expect(sq.type.nation).toBe(info.nation);
      expect(sq.job).toBeNull();
      expect(sq.stance).toBe('holdFire');
      const so = sq.soldiers[0]!;
      expect(map.nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
      expect(Math.hypot(so.pos.x - th.x, so.pos.z - th.z)).toBeLessThan(30);
    }

    expect(ps.resources).toEqual(START_RESOURCES);
    expect(ps.resources.wealth).toBe(0);
    expect(ps.age).toBe(1);
    expect(ps.pop).toBe(7);
    expect(ps.popCap).toBe(POP_PER_CITY_LEVEL[1]);
    expect(ps.cityLimit).toBe(2);
    expect(ps.caps.food).toBeGreaterThan(0);
  }
  expect(world.territory.version).toBeGreaterThan(0);
}

describe('skirmish start', () => {
  it.each(Object.keys(NATIONS) as NationId[])('%s can fund the Classical Age from zero wealth by selling at a Market', nation => {
    const world = new World(flatMap(), { players: [{ ...PLAYERS[0]!, nation }], seed: 3 });
    setupSkirmish(world);
    const ps = world.player(0);
    const hall = world.getBuilding(world.getCity(ps.capital)!.townHall)!;
    expect(ps.resources.wealth).toBe(0);

    // The Rus order city buildings through their Cityfort instead of assigning citizens.
    const order = nation === 'kievan_rus'
      ? { squadIds: [], autoCity: ps.capital, x: 0, z: 0 }
      : { squadIds: world.squads.filter(s => s.type.role === 'citizen').map(s => s.id), ...localToWorld(hall, hall.rot, 0, 32) };
    if (nation === 'mongols') {
      world.issue({kind:'tradition',player:0,building:hall.id,choice:'mo_dispatch_market'});
    } else if (localService(nation,'market')) {
      let host = hall;
      if (nation === 'khmer' || nation === 'byzantines' || nation === 'haudenosaunee') {
        const building = nation === 'khmer' ? 'temple' : 'house';
        world.issue({kind:'build',player:0,building,...order,rot:hall.rot});
        world.step();
        host = world.buildings.find(b=>b.type===building)!;
        expect(host?.state).toBe('site');
        for (let i=0;i<120*20 && host.state!=='done';i++) world.step();
        expect(host.state).toBe('done');
      }
      if (nation === 'haudenosaunee') world.issue({kind:'tradition',player:0,building:host.id,choice:'ha_craft'});
      world.issue({kind:'tradition',player:0,building:host.id,choice:'attach_market'});
    } else world.issue({ kind: 'build', player: 0, building: 'market', ...order, rot: hall.rot });
    world.step();
    if (nation === 'mongols') {
      expect(cargoOf(world)[0]?.b.type).toBe('market');
      for (let i = 0; i < 120 * 20 && cargoOf(world).length; i++) world.step();
    }
    const market = world.buildings.find(b => b.type === 'market')!;
    expect(market?.state).toBe(nation === 'mongols' ? 'done' : 'site');
    for (let i = 0; i < 120 * 20 && market.state !== 'done'; i++) world.step();
    expect(market.state).toBe('done');
    for (const resource of ['stone', 'metal'] as const) {
      world.issue({ kind: 'marketTrade', player: 0, building: market.id, resource, sell: true, lots: 1 });
    }
    world.step();
    const classical = ageDef(2);
    expect(ps.resources.wealth).toBeGreaterThanOrEqual(classical.cost.wealth!);
    world.issue({ kind: 'research', player: 0, building: hall.id, tech: 'age' });
    for (let i = 0; i < (classical.time + 1) * 20 && ps.age === 1; i++) world.step();
    expect(ps.age).toBe(2);
  });

  it('sets up every player on a flat map', () => {
    const world = new World(flatMap(480), { players: PLAYERS, seed: 3 });
    setupSkirmish(world);
    checkStart(world);
    expect(world.cities[0]!.name).not.toBe(world.cities[1]!.name);
  });

  it('sets up every player on the generated map, and the start economy runs', () => {
    const map: MapData = generateMap(42);
    const world = new World(map, { players: SANDBOX_PLAYERS, seed: 42 });
    setupSkirmish(world);
    checkStart(world);
    // Auto Farms and the governor get the first farms built and worked.
    for (const p of world.players) world.issue({ kind: 'autoFarms', player: p.id, city: world.player(p.id).capital });
    for (let t = 0; t < 20 * 90; t++) world.step();
    for (const p of world.players) {
      const farms = world.buildings.filter((b) => b.owner === p.id && b.type === 'farm');
      expect(farms.length).toBeGreaterThan(0);
      expect(farms.some((f) => f.state === 'done')).toBe(true);
      expect(world.player(p.id).stats.gathered.food).toBeGreaterThan(0);
    }
  }, 60000);
});
