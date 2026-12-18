import { describe, expect, it, vi } from 'vitest';
import { World } from '../../src/sim/World';
import { setupSkirmish } from '../../src/game/skirmish';
import { heldCells } from '../../src/sim/cities';
import { addBuilding, flat, FORT_PLAYERS } from './fortsHelpers';
import { packProblem } from '../../src/sim/nations/migration';
import { graze, grassLeft } from '../../src/sim/nations/pasture';
import { vanish } from '../../src/sim/objectives/util';

function camp() {
  const w = new World(flat(520),{seed:7,players:[
    {...FORT_PLAYERS[0]!,nation:'mongols'}, {...FORT_PLAYERS[1]!,isHuman:true},
  ]});
  setupSkirmish(w);
  w.player(0).governor = 'off';
  w.player(1).governor = 'off';
  const city = w.getCity(w.player(0).capital)!;
  const hall = w.getBuilding(city.townHall)!;
  const house = addBuilding(w,'house',0,city.id,city.x - 18,city.z);
  const pit = addBuilding(w,'mine',0,city.id,city.x + 33,city.z);
  const field = city.farmSlots[0]!;
  const pasture = addBuilding(w,'farm',0,city.id,field.x,field.z,field.rot);
  field.building = pasture.id;
  return {w,city,hall,house,pit,pasture};
}

describe('Mongol migration', () => {
  it('checks the entire site and heavy route, caching only the preview and rechecking when packing',()=>{
    const {w,city,hall} = camp();
    const nav = w.map.nav;
    hall.rally = {x:w.cities[1]!.x,z:w.cities[1]!.z};
    expect(packProblem(w,0,city)).toContain('other towns');
    hall.rally = {x:hall.x+100,z:hall.z};
    const search = vi.spyOn(nav,'findPath');
    const state = {mover:nav.mover,heavy:nav.heavy,lastExpanded:nav.lastExpanded};
    expect(packProblem(w,0,city)).toBe('');
    expect(packProblem(w,0,city)).toBe('');
    expect(search).toHaveBeenCalledTimes(1);
    expect(nav).toMatchObject(state);
    search.mockReturnValue(null);
    w.issue({kind:'moveCamp',player:0,city:city.id,seasonal:false});
    w.step();
    expect(city.migration).toBeUndefined();
    nav.version++;
    expect(packProblem(w,0,city)).toContain('No wagon route');
    search.mockRestore();
  });
  it('uses a real moving cart, pausing the camp until people and gers arrive', () => {
    const {w,city,hall,house,pit,pasture} = camp();
    const x = hall.x, z = hall.z;
    hall.rally = { x:x+100,z };
    expect(packProblem(w,0,city)).toBe('');
    w.issue({kind:'moveCamp',player:0,city:city.id,seasonal:true});
    w.step();
    expect(city.migration).toBeDefined();
    expect(w.getBuilding(house.id)).toBeUndefined();
    expect(w.getBuilding(hall.id)).toBeUndefined();
    expect(heldCells(w,house.id)).toBeUndefined();
    expect(w.getBuilding(pit.id)).toBe(pit);
    const id = city.migration!.cart;
    expect(w.getSquad(id)?.moving).toBe(true);
    for(let t=0;t<3900 && city.migration;t++) w.step();
    expect(city.migration).toBeUndefined();
    expect(city.seasonalCamp).toEqual({x,z});
    expect(w.getSquad(id)).toBeUndefined();
    expect(w.getBuilding(city.townHall)).toBe(hall);
    expect(w.getBuilding(house.id)).toBe(house);
    expect(heldCells(w,house.id)).toBeDefined();
    expect(city.x).toBeCloseTo(x+100);
    expect(w.territory.cityAt(city.x,city.z)).toBe(city.id);
    expect(city.farmSlots.some(f => f.building === pasture.id && f.x === pasture.x)).toBe(true);
    expect(w.player(0).capital).toBe(city.id);
    expect(w.squads.filter(s=>s.owner===0 && s.type.role==='citizen').every(s=>s.anchor.x > x+64)).toBe(true);
    w.issue({kind:'moveCamp',player:0,city:city.id,seasonal:true});
    w.step();
    expect(city.seasonalCamp).toBeUndefined();
  });
  it('refuses an occupied target and safely restores a camp if its caravan is lost',()=>{
    const {w,city,hall} = camp();
    const origin = {x:hall.x,z:hall.z};
    hall.rally = {x:w.cities[1]!.x,z:w.cities[1]!.z};
    w.issue({kind:'moveCamp',player:0,city:city.id,seasonal:false});
    w.step();
    expect(city.migration).toBeUndefined();
    hall.rally = {x:origin.x+100,z:origin.z};
    w.issue({kind:'moveCamp',player:0,city:city.id,seasonal:false});
    w.step();
    vanish(w.getSquad(city.migration!.cart)!);
    w.step();
    expect(city.migration).toBeUndefined();
    expect(w.getBuilding(hall.id)).toMatchObject(origin);
    expect(hall.integrity).toBeCloseTo(.6*hall.maxIntegrity);
    expect(heldCells(w,hall.id)).toBeDefined();
  });
  it('binds grazing to land, recovering while unoccupied',()=>{
    const {w,pasture} = camp();
    const fresh = graze(w,pasture,.05);
    let lean = fresh;
    for(let t=0;t<7200;t++) {
      graze(w,pasture,.05);
      lean = graze(w,pasture,.05);
      w.time += .05;
    }
    expect(lean).toBeLessThan(.80);
    expect(grassLeft(w,{x:pasture.x+90,z:pasture.z})).toBe(1);
    w.time+=220;
    expect(grassLeft(w,pasture)).toBe(1);
  });
});
