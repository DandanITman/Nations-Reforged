import { applyTradition } from '../../src/sim/nations/traditions';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/maps';
import { createMatch } from '../../src/game/match';
import { worldHash } from '../../src/save/hash';
import { Replay } from '../../src/save/replay';
import { trainProblem } from '../../src/sim/economy/training';
import { FORT_PLAYERS, flat } from './fortsHelpers';
import { SIM_DT, World } from '../../src/sim/World';
import { EconView } from '../../src/sim/ai/economy/view';
import { buildTimeOf, placeBuilding, finishBuilding } from '../../src/sim/economy/construction';
import { reopenSite } from '../../src/sim/economy/ownership';
import { builderCapFor, needsBuilders } from '../../src/sim/economy/work';
import { foundCity } from '../../src/sim/economy/growth';
import { econOf } from '../../src/sim/economy/state';
import { applyEconomyCommand, stepEconomy, transferBuilding } from '../../src/sim/economy';
import { razeBuilding } from '../../src/sim/structures';
import { checkPlacement } from '../../src/sim/cities';
import { squareSite } from '../../src/sim/cities/squareBuild';
import { imperialNetwork } from '../../src/sim/cities/urban';
import { stepCityWalls } from '../../src/sim/forts/urban';
import { stepPieces } from '../../src/sim/forts/pieces';
import { cityInside, insideAt } from '../../src/sim/forts/inside';
import { applyFortCommand } from '../../src/sim/forts';
import { rectsOverlap } from '../../src/sim/cities/geometry';

const make = (nation: 'kievan_rus' | 'byzantines') => {
  const w = new World(flat(512), { seed: 9, players: [{ ...FORT_PLAYERS[0]!, nation }, { ...FORT_PLAYERS[1]!, isHuman: true }] });
  const p = w.player(0);
  p.age = 3;
  Object.assign(p.resources, { timber: 12000, stone: 12000, wealth: 12000 });
  const hall = placeBuilding(w, 0, 'town_hall', 172, 250, 0, -1, true);
  const city = foundCity(w, econOf(w), hall, true);
  return { w, p, hall, city };
};

function runWorks(w: World, seconds: number) {
  for (let i = 0; i < seconds; i++) {
    stepEconomy(w, 1);
    stepCityWalls(w);
    stepPieces(w);
  }
}

describe('Cityfort', () => {
  it('can grow at a generated skirmish start, with no worker detached from the economy', () => {
    const { world } = createMatch({
      mode: 'skirmish', seed: 11, debug: false,
      players: [{ ...FORT_PLAYERS[0]!, nation: 'kievan_rus' }, FORT_PLAYERS[1]!],
      rules: { ...DEFAULT_RULES, size: 'small', map: 'openPlains', events: false },
    });
    const city = world.getCity(world.player(0).capital)!;
    world.step();
    expect(city.curtain?.sections.length).toBeGreaterThan(0);
    expect(city.farmSlots.length).toBeGreaterThan(1);
    world.issue({ kind: 'build', player: 0, building: 'house', squadIds: [], autoCity: city.id, x: 0, z: 0, rot: 0 });
    for (let i = 0; i < 3 / SIM_DT; i++) world.step();
    const house = world.buildings.find(b => b.city === city.id && b.type === 'house')!;
    const sites = [house, ...city.curtain!.sections.map(id => world.getBuilding(id)!)];
    for (const site of sites) {
      expect(site.municipal).toBe('cityfort');
      expect(site.progress).toBeGreaterThan(0);
      expect(site.workers).toHaveLength(0);
      expect(builderCapFor(site)).toBe(0);
      expect(needsBuilders(site)).toBe(false);
    }
  });

  it('keeps rural jobs and queues intact through Cityfort orders, direct work and Shift-clicks', () => {
    const { w, city } = make('kievan_rus');
    stepCityWalls(w);
    const citizen = w.spawnSquad(0, 'kr_citizen', { x: 220, z: 250 }, 0);
    const stable = placeBuilding(w, 0, 'stable', 225, 250, 0, city.id, false);
    const farm = placeBuilding(w, 0, 'farm', 225, 270, 0, city.id, false);
    const squadIds = [citizen.id];
    const work = (building: number, queue?: true) =>
      applyEconomyCommand(w, { kind: 'work', player: 0, squadIds, building, queue });
    work(stable.id);
    work(farm.id, true);
    applyEconomyCommand(w, { kind: 'build', player: 0, building: 'house', squadIds, autoCity: city.id, x: 0, z: 0, rot: 0 });
    applyTradition(w, { kind: 'tradition', player: 0, building: city.townHall, choice: 'attach_market' });
    const house = w.buildings.find(b => b.type === 'house')!;
    const market = w.buildings.find(b => b.type === 'market')!;
    const wall = w.buildings.find(b => b.type === 'wall')!;
    const view = new EconView('kievan_rus');
    view.refresh(w, 0);
    expect(view.sites).toBe(2); // Only the farm and stable need builders.
    expect(view.pieceSites).toBe(0);
    for (const b of [house, market, wall, w.buildings.find(b => b.type === 'gate')!]) {
      work(b.id, true);
      work(b.id);
      expect(b.workers).toHaveLength(0);
      expect(citizen.job).toEqual({ kind: 'build', building: stable.id });
      expect(citizen.jobQueue).toEqual([farm.id]);
    }
    runWorks(w, 5);
    expect(house.progress).toBeCloseTo(5 * 2 / 3);
    expect(market.progress).toBeCloseTo(buildTimeOf(market) * 5 / 22);
    expect(wall.progress).toBeCloseTo(buildTimeOf(wall) * 5 / 20);
    runWorks(w, 14);
    expect(wall.state).toBe('site');
    runWorks(w, 1);
    expect(wall.state).toBe('done');
    wall.integrity -= 10;
    work(wall.id);
    expect(citizen.job).toEqual({ kind: 'build', building: wall.id });
  });

  it('builds standalone wall lines and rebuilt foundations without citizens, until ownership changes', () => {
    const { w, city } = make('kievan_rus');
    const a = placeBuilding(w, 0, 'watch_fort', 320, 120, 0, -1, true);
    const b = placeBuilding(w, 0, 'watch_fort', 320, 280, 0, -1, true);
    applyFortCommand(w, { kind: 'borderWall', player: 0, from: a.id, to: b.id });
    const line = w.buildings.filter(piece => piece.fort && piece.city === -1);
    expect(line.length).toBeGreaterThan(1);
    expect(line.some(needsBuilders)).toBe(false);
    runWorks(w, 31);
    expect(line.every(piece => piece.state === 'done')).toBe(true);
    const wall = w.buildings.find(piece => piece.city === city.id && piece.type === 'wall')!;
    razeBuilding(w, wall);
    reopenSite(w, wall, {});
    expect(needsBuilders(wall)).toBe(false);
    runWorks(w, 1);
    expect(wall.progress).toBeGreaterThan(0);
    transferBuilding(w, wall, 1);
    expect(needsBuilders(wall)).toBe(true);
    transferBuilding(w, wall, 0);
    expect(needsBuilders(wall)).toBe(false);
  });

  it('unlocks Cossacks independently at a paid Age IV Frontier Stable upgrade', () => {
    const { w, p, city } = make('kievan_rus');
    const a = placeBuilding(w, 0, 'stable', 222, 250, 0, city.id, true);
    const b = placeBuilding(w, 0, 'stable', 222, 270, 0, city.id, true);
    const order = { kind: 'improveDistrict', player: 0, building: a.id, sich: true } as const;
    applyEconomyCommand(w, order);
    expect(a.sich).toBeUndefined();
    p.age = 4;
    p.resources.food = 500;
    expect(trainProblem(w, a, 'kr_cossack')).toMatch(/Sich/);
    const before = a.maxIntegrity;
    applyEconomyCommand(w, order);
    applyEconomyCommand(w, order);
    expect(a.sich).toBe(true);
    expect(a.maxIntegrity).toBe(before + 350);
    expect(p.resources.wealth).toBe(11920);
    expect(trainProblem(w, b, 'kr_cossack')).toMatch(/Sich/);
    expect(trainProblem(w, a, 'kr_cossack')).toBe('');
    applyEconomyCommand(w, { kind: 'train', player: 0, building: a.id, typeId: 'kr_cossack', count: 1 });
    expect(a.queue).toHaveLength(1);
  });

  it('grows a guarded core while reserving the rural outskirts, automatic sites and walking lanes', () => {
    const {w, p, city} = make('kievan_rus');
    expect(city.farmSlots.length).toBeGreaterThan(3);
    expect(city.farmSlots.every(s=>Math.hypot(s.x-city.x,s.z-city.z)>=43)).toBe(true);
    expect(checkPlacement(w,0,'house',188,270,0).ok).toBe(false);
    expect(checkPlacement(w,0,'stable',191,250,0).ok).toBe(false);
    runWorks(w, 31);
    const old = w.buildings.filter(b => b.fort);
    expect(old.length).toBeGreaterThan(3);
    expect(old.every(b => b.state === 'done')).toBe(true);
    for (const building of ['house','barracks','market'] as const) {
      expect(squareSite(w,0,city.id,building)).toMatchObject({type:building});
      if (building === 'market') {
        applyTradition(w,{kind:'tradition',player:0,building:city.townHall,choice:'attach_market'});
      } else applyEconomyCommand(w,{kind:'build', player:0, building, squadIds:[], autoCity:city.id,x:0,z:0,rot:0});
    }
    expect(p.resources.timber).toBe(12000-40-150-150-3*15);
    runWorks(w, 12);
    expect(w.buildings.find(b=>b.type==='house')?.progress).toBeCloseTo(8);
    runWorks(w, 25);
    expect(old.every(b=>w.getBuilding(b.id)!==undefined)).toBe(true);
    runWorks(w, 130);
    expect(old.every(b=>w.getBuilding(b.id)===undefined)).toBe(true);
    const inside = cityInside(w,city)!;
    const buildings=w.buildings.filter(b=>!b.fort && b.type!=='town_hall');
    expect(buildings).toHaveLength(3);
    for (const b of buildings) {
      expect(b.state).toBe('done');
      expect(insideAt(inside,b.x,b.z)).toBe(true);
      for (const other of buildings) if(b!==other) expect(rectsOverlap(b.x,b.z,b.w/2,b.d/2,b.rot,other.x,other.z,other.w/2,other.d/2,other.rot,3)).toBe(false);
    }
  });
});

describe('Imperial metropolis', () => {
  it('links plazas, restricts urban sites and grows the palace perimeter around new districts', () => {
    const {w, city, hall, p}=make('byzantines');
    expect(hall.palace).toBe(true);
    expect(checkPlacement(w,0,'town_hall',198,250,0).ok).toBe(false);
    expect(checkPlacement(w,0,'town_hall',286,250,0).ok).toBe(false);
    expect(checkPlacement(w,0,'house',233,250,0).ok).toBe(false);
    expect(checkPlacement(w,0,'town_hall',252,250,0)).toMatchObject({ok:true});
    applyFortCommand(w,{kind:'fortify',player:0,city:city.id,layout:'tight'});
    expect(city.fortLayout).toBe('tight');
    for(const b of w.buildings) if(b.fort) finishBuilding(w,econOf(w),b);
    stepPieces(w);
    p.cityLimit=4;
    applyEconomyCommand(w,{kind:'build',player:0,building:'town_hall',squadIds:[],x:252,z:250,rot:0});
    const plaza=w.buildings.find(b=>b.type==='town_hall'&&b!==hall)!;
    finishBuilding(w,econOf(w),plaza);
    expect(imperialNetwork(w,0)).toHaveLength(2);
    runWorks(w,40);
    expect(insideAt(cityInside(w,city)!,plaza.x,plaza.z)).toBe(true);
    const field = placeBuilding(w, 0, 'farm', 277, 280, 0, plaza.city, false);
    finishBuilding(w, econOf(w), field);
    runWorks(w, 40);
    expect(insideAt(cityInside(w, city)!, field.x, field.z)).toBe(true);
    // A detached conquest does not seed a second independent capital.
    const detached = placeBuilding(w, 0, 'town_hall', 420, 250, 0, -1, true);
    foundCity(w, econOf(w), detached, false);
    expect(imperialNetwork(w, 0)).toHaveLength(2);
    expect(checkPlacement(w, 0, 'house', 430, 270, 0).ok).toBe(false);
  });
  it('charges once at the start of each tier and grants its bonuses after 30 and 60 seconds', () => {
    const { w, p, city, hall } = make('byzantines');
    const house = placeBuilding(w, 0, 'house', 195, 250, 0, city.id, false);
    finishBuilding(w, econOf(w), house);
    const cap = p.popCap, wealth = p.resources.wealth, hp = house.maxIntegrity;
    const charter = { kind: 'improveDistrict', player: 0, building: hall.id, charter: 'housing' } as const;
    const upgrade = { kind: 'improveDistrict', player: 0, building: house.id } as const;
    w.issue(charter);
    w.issue(charter);
    w.issue(upgrade);
    w.issue(upgrade);
    w.step();
    expect(city.charter).toBe('housing');
    expect(p.resources.wealth).toBe(wealth - 140);
    expect(house.floorProgress).toBe(SIM_DT);
    stepEconomy(w, 30 - 2 * SIM_DT);
    expect(house.floor).toBeUndefined();
    expect(p.popCap).toBe(cap + 12);
    expect(house.maxIntegrity).toBe(hp);
    house.integrity -= 100;
    stepEconomy(w, SIM_DT);
    expect(house.floor).toBe(1);
    expect(house.maxIntegrity).toBe(hp * 1.2);
    expect(house.integrity).toBe(house.maxIntegrity - 100);
    expect(p.popCap).toBe(cap + 17);

    applyEconomyCommand(w, upgrade);
    stepEconomy(w, 59);
    expect(house.floor).toBe(1);
    stepEconomy(w, 1);
    applyEconomyCommand(w, upgrade);
    expect(p.resources.wealth).toBe(wealth - 240);
    expect(house.floorProgress).toBeUndefined();
    expect(house.floor).toBe(2);
    expect(p.popCap).toBe(cap + 22);
  });

  it('drops paid work when the building is razed or captured', () => {
    const { w, city } = make('byzantines');
    const market = placeBuilding(w, 0, 'market', 195, 250, 0, city.id, true);
    const temple = placeBuilding(w, 0, 'temple', 195, 270, 0, city.id, true);
    for (const b of [market, temple]) {
      applyEconomyCommand(w, { kind: 'improveDistrict', player: 0, building: b.id });
      expect(b.floorProgress).toBe(0);
    }
    stepEconomy(w, 15);
    razeBuilding(w, market);
    transferBuilding(w, temple, 1);
    stepEconomy(w, 30);
    for (const b of [market, temple]) {
      expect(b.floorProgress).toBeUndefined();
      expect(b.floor).toBeUndefined();
    }
  });

  it('keeps research running, restores upgrade progress on replay and respects older instant orders', () => {
    function setup() {
      const { w, city } = make('byzantines');
      const b = placeBuilding(w, 0, 'library', 195, 250, 0, city.id, true);
      b.research = { id: 'civic_1', time: 120, progress: 0, paid: {} };
      w.recorder = [];
      return { w, b };
    }
    const { w, b } = setup();
    const order = { kind: 'improveDistrict', player: 0, building: b.id } as const;
    w.issue(order);
    while (w.tick < 20) w.step();
    const loaded = setup();
    const replay = new Replay(loaded.w, { tick: w.tick, log: w.recorder! });
    replay.runAll();
    replay.finish();
    expect(worldHash(loaded.w)).toEqual(worldHash(w));
    expect(loaded.b.floorProgress).toBeCloseTo(1);
    expect(loaded.b.research!.progress).toBeCloseTo(1);
    stepEconomy(loaded.w, 29);
    expect(loaded.b.floor).toBe(1);
    expect(loaded.b.research!.progress).toBeCloseTo(30);
    stepEconomy(loaded.w, 1);
    expect(loaded.b.research!.progress).toBeCloseTo(31.2);

    const old = setup();
    const legacy = new Replay(old.w, { tick: 1, log: [{ tick: 0, cmd: order }] });
    legacy.runAll();
    legacy.finish();
    expect(old.b.floor).toBe(1);
    old.w.issue(order);
    old.w.step();
    expect(old.b.floorProgress).toBe(SIM_DT);
  });
});
