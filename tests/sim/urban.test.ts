import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/maps';
import { createMatch } from '../../src/game/match';
import { trainProblem } from '../../src/sim/economy/training';
import { FORT_PLAYERS, flat } from './fortsHelpers';
import { World } from '../../src/sim/World';
import { placeBuilding, finishBuilding } from '../../src/sim/economy/construction';
import { foundCity } from '../../src/sim/economy/growth';
import { econOf } from '../../src/sim/economy/state';
import { applyEconomyCommand, stepEconomy } from '../../src/sim/economy';
import { checkPlacement } from '../../src/sim/cities';
import { squareSite } from '../../src/sim/cities/squareBuild';
import { imperialNetwork } from '../../src/sim/cities/urban';
import { stepCityWalls } from '../../src/sim/forts/urban';
import { stepPieces } from '../../src/sim/forts/pieces';
import { cityInside, insideAt } from '../../src/sim/forts/inside';
import { applyFortCommand } from '../../src/sim/forts';
import { rectsOverlap } from '../../src/sim/cities/geometry';

const make = (nation: 'kievan_rus' | 'byzantines') => {
  const w = new World(flat(512), { seed: 9, players: [{ ...FORT_PLAYERS[0]!, nation }] });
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
    world.step();
    expect(world.buildings.find(b => b.city === city.id && b.type === 'house')?.municipal).toBe('cityfort');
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
      applyEconomyCommand(w,{kind:'build', player:0, building, squadIds:[], autoCity:city.id,x:0,z:0,rot:0});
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
  it('charges for charters and floors, respects the maximum and increases population', () => {
    const {w,p,city,hall}=make('byzantines');
    const house=placeBuilding(w,0,'house',195,250,0,city.id,false);
    finishBuilding(w,econOf(w),house);
    const cap=p.popCap, wealth=p.resources.wealth;
    const charter={kind:'improveDistrict', player:0, building:hall.id, charter:'housing'} as const;
    w.issue(charter);w.issue(charter);
    for(let i=0;i<3;i++) w.issue({kind:'improveDistrict',player:0,building:house.id});
    w.step();
    expect(city.charter).toBe('housing');
    expect(p.resources.wealth).toBe(wealth-240);
    expect(house.floor).toBe(2);
    expect(p.popCap).toBe(cap+22);
  });
});
