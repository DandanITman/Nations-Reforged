// Cities in milestone 4 (docs/TECH.md section 23): standalone fort placement (anywhere not in enemy
// territory; siege and river forts), border forts pushing territory (never into a city's ground), forts
// outside every city built by the governor, ruined cities holding no ground, own footprint sizes, and
// pieces and forts left out of city levels.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { STANDALONE } from '../../src/data/forts';
import { buildingAt, checkPlacement, cityLevelFor, SIEGE_FORT_MIN } from '../../src/sim/cities';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { rebuildTerritory } from '../../src/sim/economy/players';
import { econOf } from '../../src/sim/economy/state';
import { TerrainKind } from '../../src/sim/map/types';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function fortWorld(seed = 1, players = PLAYERS): World {
  const world = new World(flatMap(480), { players, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;

function built(world: World, p: number, type: BuildingTypeId, x: number, z: number, city: number): Building {
  const b = placeBuilding(world, p, type, x, z, 0, city, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

const reason = (world: World, p: number, type: BuildingTypeId, x: number, z: number): string =>
  checkPlacement(world, p, type, x, z, 0).reason;

describe('standalone fort placement', () => {
  it('siege forts go on any ground near an enemy Town Hall but not on top of it', () => {
    const world = fortWorld();
    const ps = world.player(0);
    const enemy = capitalOf(world, 1);
    const own = capitalOf(world, 0);
    // Medieval age first (data minAge).
    expect(reason(world, 0, 'siege_fort', enemy.x - 70, enemy.z + 70)).toMatch(/Medieval/);
    ps.age = 3;
    // Own ground is no refusal of its own, only the distance to the enemy hall is.
    expect(reason(world, 0, 'siege_fort', own.x + 20, own.z - 30)).toBe('Must be near an enemy Town Hall');
    expect(reason(world, 0, 'siege_fort', 240, 240)).toBe('Must be near an enemy Town Hall');
    expect(reason(world, 0, 'siege_fort', enemy.x - 30, enemy.z + 30)).toBe('Too close to the enemy Town Hall');
    // Inside the enemy land, at the edge of its hall's reach: allowed (that is its job).
    expect(world.territory.ownerAt(enemy.x - 46, enemy.z + 46)).toBe(1);
    expect(checkPlacement(world, 0, 'siege_fort', enemy.x - 46, enemy.z + 46, 0)).toEqual({ ok: true, reason: '' });
    const d = (SIEGE_FORT_MIN + STANDALONE.siegeReach) / 2;
    const ok = checkPlacement(world, 0, 'siege_fort', enemy.x - d * Math.SQRT1_2, enemy.z + d * Math.SQRT1_2, 0);
    expect(ok).toEqual({ ok: true, reason: '' });
  });

  it('watch, border, supply and river forts go anywhere not in enemy territory; river forts need a ford', () => {
    const world = fortWorld();
    world.player(0).age = 2;
    const own = capitalOf(world, 0);
    const enemy = capitalOf(world, 1);
    const x = own.x + 30;
    const z = own.z - 34;
    expect(reason(world, 0, 'river_fort', x, z)).toBe('Must be near a river ford');
    expect(checkPlacement(world, 0, 'border_fort', x, z, 0).ok).toBe(true);
    // Open ground (the map centre belongs to no one).
    expect(world.territory.ownerAt(240, 240)).toBe(-1);
    for (const type of ['watch_fort', 'border_fort', 'supply_fort'] as const) {
      expect(checkPlacement(world, 0, type, 240, 240, 0)).toEqual({ ok: true, reason: '' });
      // Enemy ground, or a footprint corner on it.
      expect(reason(world, 0, type, enemy.x + 30, enemy.z + 30)).toBe('In enemy territory');
    }
    // A watch fort whose centre is open ground but whose corner reaches into enemy land.
    let edge = 0;
    for (let d = 40; d < 140; d += 1) {
      if (world.territory.ownerAt(enemy.x - d, enemy.z) === -1) {
        edge = d;
        break;
      }
    }
    expect(edge).toBeGreaterThan(0);
    expect(world.territory.ownerAt(enemy.x - edge - 1, enemy.z)).toBe(-1);
    expect(reason(world, 0, 'watch_fort', enemy.x - edge - 1, enemy.z)).toBe('In enemy territory');
    expect(reason(world, 0, 'watch_fort', enemy.x - edge - 8, enemy.z)).not.toBe('In enemy territory');
    // A shallow ford 32 m away.
    const map = world.map;
    const ix = Math.round((x + 32) / map.heightRes);
    const iz = Math.round(z / map.heightRes);
    map.kinds[iz * map.hw + ix] = TerrainKind.Shallow;
    expect(checkPlacement(world, 0, 'river_fort', x, z, 0)).toEqual({ ok: true, reason: '' });
    expect(reason(world, 0, 'river_fort', 240, 240)).toBe('Must be near a river ford');
    // A ford on open ground too.
    const fx = Math.round(260 / map.heightRes);
    const fz = Math.round(240 / map.heightRes);
    map.kinds[fz * map.hw + fx] = TerrainKind.Shallow;
    expect(checkPlacement(world, 0, 'river_fort', 240, 240, 0)).toEqual({ ok: true, reason: '' });
  });

  it("an ally's ground is not enemy ground", () => {
    const world = fortWorld(1, PLAYERS.map((p) => ({ ...p, team: 1 })));
    const ally = capitalOf(world, 1);
    expect(world.territory.ownerAt(ally.x + 30, ally.z + 30)).toBe(1);
    expect(checkPlacement(world, 0, 'watch_fort', ally.x + 30, ally.z + 30, 0)).toEqual({ ok: true, reason: '' });
  });

  it('the build command gives a fort its own city, or none outside own territory', () => {
    const world = fortWorld();
    const ps = world.player(0);
    ps.age = 3;
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 5000;
    const own = capitalOf(world, 0);
    const enemy = capitalOf(world, 1);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'watch_fort', x: own.x + 30, z: own.z - 34, rot: 0 });
    const d = 100 * Math.SQRT1_2;
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'siege_fort', x: enemy.x - d, z: enemy.z + d, rot: 0 });
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'wall', x: own.x - 30, z: own.z, rot: 0 });
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'border_fort', x: 240, z: 240, rot: 0 });
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'supply_fort', x: enemy.x + 30, z: enemy.z + 30, rot: 0 });
    world.step();
    const watch = world.buildings.find((b) => b.type === 'watch_fort')!;
    const siege = world.buildings.find((b) => b.type === 'siege_fort')!;
    const border = world.buildings.find((b) => b.type === 'border_fort')!;
    expect(world.buildings.some((b) => b.type === 'supply_fort')).toBe(false);
    expect(border.city).toBe(-1);
    expect(border.owner).toBe(0);
    expect(watch.city).toBe(own.id);
    expect(siege.city).toBe(-1);
    expect(siege.state).toBe('site');
    expect(world.buildings.some((b) => b.type === 'wall')).toBe(false);
  });
});

describe('territory', () => {
  it('a finished border fort pushes its owner territory; razed, it gives it back', () => {
    const world = fortWorld();
    const own = capitalOf(world, 0);
    const fx = own.x + 60;
    const fz = own.z;
    const out = { x: fx + STANDALONE.borderTerritory - 10, z: fz };
    expect(world.territory.ownerAt(out.x, out.z)).toBe(-1);
    const site = placeBuilding(world, 0, 'border_fort', fx, fz, 0, own.id, false);
    rebuildTerritory(world);
    expect(world.territory.ownerAt(out.x, out.z)).toBe(-1);
    const version = world.territory.version;
    finishBuilding(world, econOf(world), site);
    expect(world.territory.version).toBeGreaterThan(version);
    expect(world.territory.ownerAt(out.x, out.z)).toBe(0);
    expect(world.territory.cityAt(out.x, out.z)).toBe(own.id);
    // A fresh rebuild for any other reason keeps it.
    rebuildTerritory(world);
    expect(world.territory.ownerAt(out.x, out.z)).toBe(0);
    // Razed: the borders follow within a second.
    razeBuilding(world, site);
    for (let t = 0; t < 20; t++) world.step();
    expect(world.territory.ownerAt(out.x, out.z)).toBe(-1);
  });

  it('a border fort outside every city claims open ground (no city) but never a city ground', () => {
    const world = fortWorld();
    const own = capitalOf(world, 0);
    const enemy = capitalOf(world, 1);
    // On open ground: its push is the player's ground, with no city.
    const out = built(world, 0, 'border_fort', 240, 240, -1);
    expect(world.territory.ownerAt(240 + STANDALONE.borderTerritory - 10, 240)).toBe(0);
    expect(world.territory.cityAt(240 + STANDALONE.borderTerritory - 10, 240)).toBe(-1);
    // City buildings need a city; a merchant or another fort does not.
    world.player(0).age = 2;
    expect(reason(world, 0, 'barracks', 240 + 30, 240)).toBe('Too far from your cities');
    expect(checkPlacement(world, 0, 'watch_fort', 240 + 30, 240, 0).ok).toBe(true);
    // Next to the enemy city, it takes none of the enemy's cells, nor its own city's.
    let edge = 0;
    for (let d = 40; d < 140; d += 1) {
      if (world.territory.ownerAt(enemy.x - d, enemy.z) === -1) {
        edge = d;
        break;
      }
    }
    const enemyCells = (): number => world.territory.owner.reduce((n, o) => n + (o === 1 ? 1 : 0), 0);
    const ownCity = (): number => world.territory.city.reduce((n, c) => n + (c === own.id ? 1 : 0), 0);
    const before = enemyCells();
    const cityBefore = ownCity();
    const near = built(world, 0, 'border_fort', enemy.x - edge - 10, enemy.z, -1);
    expect(enemyCells()).toBe(before);
    expect(world.territory.ownerAt(enemy.x - edge - 20, enemy.z)).toBe(0);
    const inner = built(world, 0, 'border_fort', own.x + 40, own.z, own.id);
    expect(ownCity()).toBeGreaterThan(cityBefore);
    // An outside fort beside the own city: the city keeps its cells.
    const cityNow = ownCity();
    built(world, 0, 'border_fort', own.x + 60, own.z + 60, -1);
    expect(ownCity()).toBe(cityNow);
    expect([out, near, inner].every((b) => b.state === 'done')).toBe(true);
  });

  it('citizens walk out and build a fort on open ground, sent or by the governor', () => {
    const world = fortWorld();
    const ps = world.player(0);
    ps.age = 2;
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 5000;
    const citizens = world.squads.filter((q) => q.owner === 0 && q.type.role === 'citizen');
    // Sent: the citizens named in the order.
    world.issue({ kind: 'build', player: 0, squadIds: [citizens[0]!.id], building: 'watch_fort', x: 240, z: 240, rot: 0 });
    world.step();
    const sent = world.buildings.find((b) => b.type === 'watch_fort')!;
    expect(sent.city).toBe(-1);
    // Not sent: the governor finds builders for it (idle citizens only).
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'supply_fort', x: 200, z: 280, rot: 0 });
    world.step();
    const left = world.buildings.find((b) => b.type === 'supply_fort')!;
    expect(world.territory.ownerAt(left.x, left.z)).toBe(-1);
    for (let t = 0; t < 20 * 400 && (sent.state !== 'done' || left.state !== 'done'); t++) world.step();
    expect(sent.state).toBe('done');
    expect(left.state).toBe('done');
    expect(left.owner).toBe(0);
  });

  it('a ruined city holds no ground', () => {
    const world = fortWorld();
    const enemy = capitalOf(world, 1);
    expect(world.territory.ownerAt(enemy.x, enemy.z)).toBe(1);
    enemy.ruined = true;
    rebuildTerritory(world);
    expect(world.territory.ownerAt(enemy.x, enemy.z)).toBe(-1);
    expect(world.territory.sync(world.cities, world.buildings)).toBe(false);
    enemy.ruined = false;
    expect(world.territory.sync(world.cities, world.buildings)).toBe(true);
    expect(world.territory.ownerAt(enemy.x, enemy.z)).toBe(1);
  });
});

describe('own footprint sizes', () => {
  it('placement and picking read Building.w and Building.d', () => {
    const world = fortWorld();
    const own = capitalOf(world, 0);
    const x = own.x + 30;
    const z = own.z - 40;
    const wall = placeBuilding(world, 0, 'wall', x, z, 0, own.id, false);
    // A long wall piece from a plan: 24 m by 3 m (the type's nominal size is 10 by 2).
    wall.w = 24;
    wall.d = 3;
    expect(buildingAt(world, x + 11, z)).toBe(wall);
    expect(buildingAt(world, x + 13, z)).toBeNull();
    expect(reason(world, 0, 'watch_fort', x + 14, z)).toBe('Too close to another building');
    expect(reason(world, 0, 'watch_fort', x + 18, z)).not.toBe('Too close to another building');
  });
});

describe('city levels', () => {
  it('count normal buildings only: wall pieces and forts do not raise a level', () => {
    const world = fortWorld();
    const own = capitalOf(world, 0);
    for (let i = 0; i < 12; i++) {
      const b = built(world, 0, i % 2 === 0 ? 'wall' : 'tower', own.x - 50 + i * 8, own.z - 60, own.id);
      expect(BUILDINGS[b.type].kind).toBe('piece');
    }
    built(world, 0, 'watch_fort', own.x + 40, own.z + 40, own.id);
    built(world, 0, 'supply_fort', own.x - 40, own.z + 40, own.id);
    expect(cityLevelFor(world, own)).toBe(1);
    expect(own.level).toBe(1);
    for (let i = 0; i < 4; i++) built(world, 0, 'barracks', own.x - 30 + i * 16, own.z + 60, own.id);
    expect(cityLevelFor(world, own)).toBe(2);
    expect(own.level).toBe(2);
  });
});
