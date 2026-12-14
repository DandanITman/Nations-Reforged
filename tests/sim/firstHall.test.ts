// The first Town Hall a player founds costs no wealth (docs/TECH.md section 32): only founded halls use
// it up, a second site while the free one waits pays, a cancelled free site refunds no wealth, and the
// hall after the first new city pays full price. A captured city leaves the free hall.

import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { checkPlacement } from '../../src/sim/cities';
import { flipCity } from '../../src/sim/capture';
import { firstHallFree, hallCost, setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function hallWorld(): World {
  const world = new World(flatMap(640), { players: PLAYERS, seed: 3 });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

function run(world: World, seconds: number): void {
  for (let t = 0; t < Math.round(seconds * 20); t++) world.step();
}

function spot(world: World, x: number, z: number): { x: number; z: number } {
  for (let r = 0; r <= 60; r += 2) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (checkPlacement(world, 0, 'town_hall', px, pz, 0).ok) return { x: px, z: pz };
    }
  }
  throw new Error('no Town Hall spot');
}

function placeHall(world: World, x: number, z: number): Building {
  const at = spot(world, x, z);
  world.issue({ kind: 'build', player: 0, squadIds: [], building: 'town_hall', x: at.x, z: at.z, rot: 0 });
  const seq = world.events.lastSeq;
  run(world, 0.05);
  world.events.forEachSince(seq, (e) => {
    if (e.kind === 'refused') throw new Error(e.reason);
  });
  const sites = world.buildings.filter((b) => b.owner === 0 && b.type === 'town_hall' && b.state === 'site');
  return sites[sites.length - 1]!;
}

const fullWealth = BUILDINGS.town_hall.cost.wealth!;

describe('first Town Hall', () => {
  it('is free of wealth until a city is founded, then pays full price', () => {
    const world = hallWorld();
    const ps = world.player(0);
    ps.cityLimit = 4;
    for (const r of ['timber', 'stone'] as const) ps.resources[r] = 5000;
    expect(firstHallFree(world, 0)).toBe(true);
    expect(hallCost(world, 0).wealth).toBeUndefined();
    const capital = world.getCity(ps.capital)!;
    const wealth = ps.resources.wealth;
    const site = placeHall(world, capital.x, capital.z - 170);
    expect(ps.resources.wealth).toBe(wealth);
    // While the free site waits, the next site pays.
    expect(firstHallFree(world, 0)).toBe(false);
    ps.resources.wealth = 500;
    const second = placeHall(world, capital.x + 170, capital.z);
    expect(ps.resources.wealth).toBe(500 - fullWealth);
    world.issue({ kind: 'cancelSite', player: 0, building: second.id });
    run(world, 0.05);
    expect(ps.resources.wealth).toBe(500);

    finishBuilding(world, econOf(world), site);
    // Founding recounts the limit from research (Taxation would raise it).
    ps.cityLimit = 4;
    expect(ps.citiesFounded).toBe(1);
    expect(firstHallFree(world, 0)).toBe(false);
    expect(hallCost(world, 0).wealth).toBe(fullWealth);
    placeHall(world, capital.x + 170, capital.z);
    expect(ps.resources.wealth).toBe(500 - fullWealth);
  });

  it('a cancelled free site refunds no wealth and leaves the hall free', () => {
    const world = hallWorld();
    const ps = world.player(0);
    const capital = world.getCity(ps.capital)!;
    const site = placeHall(world, capital.x, capital.z - 170);
    expect(ps.resources.wealth).toBe(100);
    world.issue({ kind: 'cancelSite', player: 0, building: site.id });
    run(world, 0.05);
    expect(ps.resources.wealth).toBe(100);
    expect(ps.resources.timber).toBe(300);
    expect(firstHallFree(world, 0)).toBe(true);
  });

  it('a captured city does not use up the free hall', () => {
    const world = hallWorld();
    const ps = world.player(0);
    flipCity(world, world.getCity(world.player(1).capital)!, 0);
    expect(ps.citiesFounded).toBe(0);
    expect(firstHallFree(world, 0)).toBe(true);
  });

  it('the capital laid out at the start does not count', () => {
    const world = hallWorld();
    expect(world.player(0).citiesFounded).toBe(0);
    expect(world.player(1).citiesFounded).toBe(0);
  });
});
