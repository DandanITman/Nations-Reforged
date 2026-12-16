import { describe, expect, it } from 'vitest';
import type { NationId } from '../../src/data/nations';
import type { Resource } from '../../src/data/resources';
import { civilTypeId, countJobs } from '../../src/sim/economy';
import { GOVERNOR_INTERVAL } from '../../src/sim/economy/tuning';
import type { Building, GovernorFocus } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { addBuilding, addCity, flat, FORT_PLAYERS } from './fortsHelpers';

function economy(count: number, nation: NationId = 'japan') {
  const map = flat();
  for (let i = 0; i < 20; i++) {
    map.trees.push({ x: 130 + (i % 5) * 3, z: 78 + Math.floor(i / 5) * 3, scale: 1, kind: 0, rot: 0 });
  }
  const world = new World(map, { seed: 52, players: [{ ...FORT_PLAYERS[0]!, nation }, FORT_PLAYERS[1]!] });
  const city = addCity(world, 0, 100, 100);
  addCity(world, 1, 320, 320);
  const citizen = civilTypeId(nation, 'citizen');
  const crew = Array.from({ length: count }, (_, i) =>
    world.spawnSquad(0, citizen, { x: 96 + (i % 5) * 2, z: 110 + Math.floor(i / 5) * 2 }, 0));
  const farm = (x: number) => addBuilding(world, 'farm', 0, city.id, x, 132);
  const camp = (z: number) => addBuilding(world, 'woodcutter', 0, city.id, 124, z);
  const mine = (resource: 'stone' | 'metal' | 'wealth', z: number) => {
    const b = addBuilding(world, 'mine', 0, city.id, 76, z);
    b.resource = resource;
    return b;
  };
  function tick() {
    // Allow a second governor pass for crews larger than the per-pass assignment limit.
    for (let i = 0; i < Math.round(GOVERNOR_INTERVAL / SIM_DT) + 2; i++) world.step();
  }
  function choose(focus: GovernorFocus, shares?: Partial<Record<Resource, number>>) {
    const weights = shares ? { food: 0, timber: 0, stone: 0, metal: 0, wealth: 0, knowledge: 1, oil: 0, ...shares } : null;
    world.issue({ kind: 'setGovernor', player: 0, focus, weights });
    tick();
  }
  const workers = (...sites: Building[]) => sites.reduce((n, b) => n + countJobs(world, b, 'gather'), 0);
  return { world, crew, farm, camp, mine, tick, choose, workers };
}

describe('Economy Governor worker shares', () => {
  it('moves an already employed workforce to each preset and Custom, then keeps settled assignments', () => {
    const { crew, farm, camp, mine, choose, tick, workers } = economy(20);
    const farms = [farm(73), farm(91), farm(109), farm(127)];
    const camps = [camp(90), camp(103)];
    const stone = mine('stone', 81);
    const metal = mine('metal', 96);
    const gold = mine('wealth', 111);
    const counts = () => [workers(...farms), workers(...camps), workers(stone), workers(metal), workers(gold)];
    choose('balanced');
    expect(counts()).toEqual([4, 4, 4, 4, 4]);
    choose('boom');
    expect(counts()).toEqual([8, 7, 2, 2, 1]);
    choose('military');
    expect(counts()).toEqual([6, 3, 1, 6, 4]);
    choose('custom', { food: .3, timber: .1, stone: .3, wealth: .3 });
    expect(counts()).toEqual([6, 2, 6, 0, 6]);
    const jobs = crew.map(s => s.job);
    for (let pass = 0; pass < 3; pass++) {
      tick();
      crew.forEach((s, i) => expect(s.job).toBe(jobs[i]));
    }
  });

  it('spreads missing and excess shares across available slots and keeps zero targets empty', () => {
    const { farm, mine, choose, workers } = economy(8);
    const field = farm(100);
    const stone = mine('stone', 81);
    const metal = mine('metal', 96);
    choose('custom', { food: .6, timber: .2, stone: .2 });
    expect([workers(field), workers(stone), workers(metal)]).toEqual([2, 6, 0]);
    choose('custom', { timber: .2, stone: .3, metal: .5 });
    expect([workers(field), workers(stone), workers(metal)]).toEqual([0, 3, 5]);
  });

  it('respects direct work orders and leaves existing workers and new arrivals alone when off', () => {
    const { world, crew, mine, choose, tick, workers } = economy(6);
    const stone = mine('stone', 81);
    const metal = mine('metal', 96);
    const gold = mine('wealth', 111);
    choose('custom', { stone: 1 });
    expect(workers(stone)).toBe(6);
    const manual = crew[0]!;
    world.issue({ kind: 'work', player: 0, squadIds: [manual.id], building: metal.id });
    choose('custom', { wealth: 1 });
    expect(metal.workers).toEqual([manual.id]);
    expect([workers(stone), workers(gold)]).toEqual([0, 5]);
    choose('off');
    const newcomer = world.spawnSquad(0, manual.type.id, { x: 100, z: 110 }, 0);
    tick();
    expect(newcomer.job).toBeNull();
    expect([workers(stone), workers(metal), workers(gold)]).toEqual([0, 1, 5]);
  });

  it('uses actual maple and basket output when staffing Haudenosaunee forest lodges', () => {
    const { world, camp, choose, workers } = economy(6, 'haudenosaunee');
    const maple = camp(90);
    const basket = camp(103);
    world.issue({ kind: 'districtProject', player: 0, building: maple.id, project: 'maple' });
    world.issue({ kind: 'districtProject', player: 0, building: basket.id, project: 'basket' });
    choose('custom', { food: .5, wealth: .5 });
    expect([workers(maple), workers(basket)]).toEqual([3, 3]);
  });
});
