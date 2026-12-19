import { expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { hpPerMan } from '../../src/data/counters';
import { ELITE_OF, HERO_OF } from '../../src/data/heroes';
import { DEFAULT_RULES } from '../../src/data/maps';
import { EXPANSION_IDS } from '../../src/data/nations';
import { EXTRA_UNITS, extrasFor, unitForAge } from '../../src/data/roster';
import { UNIT_TYPES, getUnitType } from '../../src/data/units';
import { costValue } from '../../src/sim/ai/economy/budget';
import { soldierWeight } from '../../src/sim/armies/strength';
import { accuracyOf } from '../../src/sim/combat/state';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { applyEconomyCommand } from '../../src/sim/economy/commands';
import { retype } from '../../src/sim/economy/lines';
import { refreshPlayer } from '../../src/sim/economy/players';
import { trainProblem, unitCost } from '../../src/sim/economy/training';
import { SIM_DT, World } from '../../src/sim/World';
import { trainList } from '../../src/ui/trainList';
import { FORT_PLAYERS, addBuilding, addCity, flat } from './fortsHelpers';

it('shows the Medieval Elephant Guard at both Khmer stables and trains a herd at the Royal Elephant Stables', () => {
  const world = new World(flat(), { players: [{...FORT_PLAYERS[0]!, nation: 'khmer'}, FORT_PLAYERS[1]!], seed: 37 });
  const city = addCity(world, 0, 100, 100);
  const yard = addBuilding(world, 'stable', 0, city.id, 120, 100);
  const royal = addBuilding(world, 'royal_stables', 0, city.id, 100, 130);
  const ps = world.player(0);
  const herd = getUnitType('kh_elite');
  ps.age = 2;
  expect(trainList(ps, 'khmer', BUILDINGS.stable)).toContainEqual({ type: herd, unlock: 3, extra: true });
  expect(trainProblem(world, yard, herd.id)).toContain('Medieval');
  ps.age = 3;
  refreshPlayer(world, 0);
  for (const b of [yard, royal]) {
    expect(extrasFor('khmer', b.type, ps.age).map(e => e.id)).toContain(herd.id);
    expect(trainList(ps, 'khmer', BUILDINGS[b.type])).toContainEqual({ type: herd, unlock: 0, extra: true });
    expect(trainProblem(world, b, herd.id)).toBe('');
  }
  expect(trainProblem(world, royal, HERO_OF.khmer)).not.toBe('');
  expect(trainList(ps, 'egypt', BUILDINGS.royal_stables).some(e => e.type.id === herd.id)).toBe(false);
  Object.assign(ps.resources, herd.cost);
  world.issue({kind: 'train', player: 0, building: royal.id, typeId: herd.id, count: 1});
  world.step();
  expect(royal.queue[0]).toMatchObject({typeId: herd.id, paid: herd.cost, time: herd.trainTime});
  for (let i = 0; i < herd.trainTime / SIM_DT; i++) world.step();
  expect(royal.queue).toHaveLength(0);
  expect(world.squads.find(s => s.owner === 0 && s.type.id === herd.id)?.soldiers).toHaveLength(6);
});

it('keeps the Elephant Guard the most expensive squad even with a sanctuary', () => {
  const world = new World(flat(), { players: [{...FORT_PLAYERS[0]!, nation: 'khmer'}, FORT_PLAYERS[1]!], seed: 37 });
  const city = addCity(world, 0, 100, 100);
  const stable = addBuilding(world, 'stable', 0, city.id, 120, 100);
  const herd = getUnitType('kh_elite');
  const ps = world.player(0);
  ps.age = 2;
  expect(trainProblem(world, stable, herd.id)).toContain('Medieval');
  ps.age = 3;
  refreshPlayer(world, 0);
  expect(trainProblem(world, stable, herd.id)).toBe('');
  expect(trainProblem(world, world.getBuilding(city.townHall)!, herd.id)).not.toBe('');
  const base = unitCost(world, 0, herd, stable);
  expect(base).toEqual({ food: 480, metal: 200, wealth: 200 });
  stable.practice = 'sanctuary';
  const price = unitCost(world, 0, herd, stable);
  expect(price).toEqual({ food: 360, metal: 150, wealth: 150 });
  const others = UNIT_TYPES.filter(t => t.id !== herd.id);
  const raw = (cost: typeof price) => Object.values(cost).reduce((a, b) => a + b, 0);
  for (const value of [raw, costValue]) {
    expect(value(price)).toBeGreaterThan(Math.max(...others.map(t => value(t.cost))));
  }
  expect(herd.squadSize * hpPerMan(herd)).toBeGreaterThan(Math.max(...others.map(t => t.squadSize * hpPerMan(t))));
  expect(herd.squadSize * soldierWeight(herd)).toBeGreaterThan(Math.max(...others.map(t => t.squadSize * soldierWeight(t))));
  Object.assign(ps.resources, price);
  const order = { kind: 'train' as const, player: 0, building: stable.id, typeId: herd.id, count: 1 };
  ps.resources.wealth--;
  applyEconomyCommand(world, order);
  expect(stable.queue).toHaveLength(0);
  ps.resources.wealth++;
  applyEconomyCommand(world, order);
  expect(stable.queue[0]).toMatchObject({ paid: price, time: 60 });
  expect(ps.resources).toMatchObject({ food: 0, metal: 0, wealth: 0 });
});

it('trains five lighter Chinese squads for the cost of four, preserving heroes and specialists', () => {
  const world = new World(flat(), { players: [{...FORT_PLAYERS[0]!, nation: 'chinese'}, FORT_PLAYERS[1]!], seed: 53 });
  for (const type of UNIT_TYPES.filter(t => t.nation === 'chinese' && t.role === 'military' && t.id !== 'cn_elite')) {
    const peer = getUnitType('jp_' + type.id.slice(3));
    if (type.special) {
      expect(type.cost).toEqual(peer.cost);
      expect(hpPerMan(type)).toBe(hpPerMan(peer));
      continue;
    }
    expect(costValue(type.cost) * 5).toBeCloseTo(costValue(peer.cost) * 4);
    expect(type.trainTime).toBeCloseTo(peer.trainTime * (type.line === 'siege' ? 0.85 : 0.9));
    expect(hpPerMan(type)).toBeCloseTo(hpPerMan(peer) * 0.88);
    expect(type.skill).toBeLessThan(peer.skill);
  }
  const riders = world.spawnSquad(0, unitForAge('chinese', 'lightCav', 2)!, {x: 100, z: 100}, 0);
  retype(world, riders, unitForAge('chinese', 'lightCav', 3)!);
  expect(accuracyOf(riders)).toBeCloseTo(0.86);
  const city = addCity(world, 0, 100, 100);
  const barracks = addBuilding(world, 'barracks', 0, city.id, 120, 100);
  const ps = world.player(0);
  ps.age = 3;
  refreshPlayer(world, 0);
  Object.assign(ps.resources, { food: 240, timber: 240, wealth: 80 });
  applyEconomyCommand(world, { kind: 'train', player: 0, building: barracks.id, typeId: 'cn_elite', count: 5 });
  expect(barracks.queue).toHaveLength(5);
  expect(ps.resources).toMatchObject({ food: 0, timber: 0, wealth: 0 });
});

it.each(EXPANSION_IDS)('%s trains its named hero and elite through the real queue and moves them', nation => {
  const world = new World(flat(), { players:[{...FORT_PLAYERS[0]!,nation}, FORT_PLAYERS[1]!],
    seed: 135, rules:{...DEFAULT_RULES,startAge:4}});
  setupSkirmishPlayer(world,0);
  setupSkirmishPlayer(world,1);
  const ps = world.player(0);
  ps.governor = 'off';
  for(const key of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[key] = 5000;
  const city = world.getCity(ps.capital)!;
  const ids = [HERO_OF[nation],ELITE_OF[nation]];
  if (nation==='kievan_rus') ids.push('kr_cossack');
  const sites = ids.map((id,i) => {
    const site = EXTRA_UNITS.find(e=>e.id===id)?.building ?? 'barracks';
    const b = site==='town_hall' ? world.getBuilding(city.townHall)!
      : addBuilding(world,site,0,city.id,city.x-30+i*28,city.z-42);
    if (id==='kr_cossack') world.issue({kind:'improveDistrict',player:0,building:b.id,sich:true});
    world.issue({kind:'train',player:0,building:b.id,typeId:id,count:1});
    return b;
  });
  world.step();
  sites.forEach((b,i)=>expect(b.queue[0]?.typeId,ids[i]).toBe(ids[i]));
  const duration = Math.max(...sites.map(b=>b.queue[0]!.time));
  for(let i=0; i<(duration+2)/SIM_DT; i++) world.step();
  const spawned = ids.map(id => {
    const squads = world.squads.filter(s=>s.type.id===id && s.owner===0);
    expect(squads.length,id).toBe(1);
    const sq = squads[0]!;
    expect(sq.soldiers.length,id).toBe(getUnitType(id).squadSize);
    const from = {...sq.anchor};
    world.issue({kind:'move',squadIds:[sq.id],target:{x:from.x,z:from.z-26},facing:null,frontage:null});
    return {sq,from};
  });
  for(let i=0; i<4/SIM_DT; i++) world.step();
  for(const {sq,from} of spawned) expect(Math.hypot(sq.anchor.x-from.x,sq.anchor.z-from.z),sq.type.id).toBeGreaterThan(1);
});
