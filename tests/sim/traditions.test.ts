import { describe, expect, it } from 'vitest';
import { BoxGeometry, Vector3 } from 'three';
import { publishShownBuildings } from '../../src/render/buildings/looks';
import type { BuildingModel } from '../../src/render/buildings/models';
import { visibleBuilding } from '../../src/input/visibleBuilding';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { NationId } from '../../src/data/nations';
import { World } from '../../src/sim/World';
import type { Building } from '../../src/sim/types';
import { addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';
import { placeBuilding } from '../../src/sim/economy/construction';
import { refreshPlayer } from '../../src/sim/economy/players';
import { templeProblem } from '../../src/sim/objectives/relics';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { trainProblem } from '../../src/sim/economy/training';
import { canGather } from '../../src/sim/economy/work';
import { transferBuilding } from '../../src/sim/economy/ownership';
import { applyTradition, traditionChoices, traditionInfo } from '../../src/sim/nations/traditions';
import { westernTraining } from '../../src/sim/nations/western';
import { harvest } from '../../src/sim/nations/projects';
import { PausedProduction } from '../../src/ui/pausedProduction';

function setup(nation: NationId) {
  const w = new World(flat(),{seed:94,players:[{...FORT_PLAYERS[0]!,nation}, FORT_PLAYERS[1]!]});
  const city = addCity(w,0,120,120);
  const hall = w.getBuilding(city.townHall)!;
  rich(w,0,5000);
  const ps = w.player(0);
  ps.age = 4;
  ps.governor = 'off';
  refreshPlayer(w,0);
  const site = (type:BuildingTypeId,x=145,z=120) => placeBuilding(w,0,type,x,z,0,city.id,true);
  const act = (b:Building,choice:string,player=0) => applyTradition(w,{kind:'tradition',player,building:b.id,choice});
  return {w,city,hall,ps,site,act};
}

describe('Local building traditions',()=>{
  it('pays once for each wing, limits the Longhouse to two, and clears the effects on capture',()=>{
    const {w,ps,site,act} = setup('haudenosaunee');
    const house = site('house');
    refreshPlayer(w,0);
    const start = ps.popCap, cash = ps.resources.timber;
    act(house,'ha_family',1);
    act(house,'mx_jaguar');
    expect(house.additions).toBeUndefined();
    act(house,'ha_family');
    act(house,'ha_family');
    expect(ps.popCap).toBe(start+6);
    expect(ps.resources.timber).toBe(cash-35);
    act(house,'ha_craft');
    act(house,'ha_elders');
    expect(house.additions).toEqual(['ha_family','ha_craft']);
    act(house,'attach_market');
    expect(w.buildings.find(x=>x.annexOf===house.id)?.type).toBe('market');
    transferBuilding(w,house,1);
    expect(house.additions).toBeUndefined();
  });
  it('lets medicine wings receive relics outside the capital and train healers',()=>{
    const {w,act} = setup('haudenosaunee');
    const city = addCity(w,0,270,120);
    const b = placeBuilding(w,0,'house',250,120,0,city.id,true);
    const id = civilTypeId('haudenosaunee','priest');
    const priest = w.spawnSquad(0,id,{x:240,z:120},0);
    expect(trainProblem(w,b,id)).toBeTruthy();
    expect(templeProblem(w,b,priest)).toBeTruthy();
    act(b,'ha_medicine');
    expect(trainProblem(w,b,id)).toBe('');
    expect(templeProblem(w,b,priest)).toBeNull();
  });
  it('supports scholars and national works at Inca buildings',()=>{
    const {w,site,act} = setup('inca');
    const sun = site('temple');
    const id = civilTypeId('inca','scholar');
    const scholar = w.spawnSquad(0,id,{x:140,z:130},0);
    expect(trainProblem(w,sun,id)).toBe('');
    expect(canGather(scholar,sun)).toBe(true);
    const fort = site('castra',103,100), hp = fort.maxIntegrity;
    act(fort,'in_fortify');
    expect(fort.maxIntegrity).toBe(hp+1000);
    transferBuilding(w,fort,1);
    expect(fort.maxIntegrity).toBe(hp);
  });
  it('keeps paused purchases out of live state and refuses duplicate orders',()=>{
    const {w,site,ps} = setup('haudenosaunee');
    const b = site('house'), pause = new PausedProduction(w,0);
    const before = ps.resources.timber;
    const cmd = {kind:'tradition' as const,player:0,building:b.id,choice:'ha_family'};
    pause.update([cmd,cmd]);
    expect(ps.resources.timber).toBe(before);
    expect(pause.queues.player(0).resources.timber).toBe(before-35);
    expect(b.additions).toBeUndefined();
    w.issue(cmd);
    w.step();
    expect(b.additions).toContain('ha_family');
  });
  it('supports eight distinct Khmer courtyards on dry ground and stops at the current enclosure',()=>{
    const {site,w,act} = setup('khmer');
    const temple = site('temple');
    for (const t of ['barracks','market','forge','stable','house']) act(temple,'attach_'+t);
    const attached = () => w.buildings.filter(b=>b.annexOf===temple.id);
    expect(attached()).toHaveLength(4);
    act(temple,'kh_inner');
    act(temple,'attach_house');
    act(temple,'attach_university');
    expect(attached()).toHaveLength(6);
    const hosts = [temple];
    for (const court of attached()) {
      // The front door leads straight across a short gallery to an earlier court.
      const faces = hosts.some(h => {
        const dx = h.x-court.x, dz = h.z-court.z;
        const sn = Math.sin(court.rot), cs = Math.cos(court.rot);
        const depth = Math.abs(Math.cos(h.rot-court.rot)) > .9 ? h.d : h.w;
        const gap = dx*sn+dz*cs - (depth+court.d)/2;
        return Math.abs(dx*cs-dz*sn)<.01 && gap >= 2.6 && gap <= 4.51;
      });
      expect(faces).toBe(true);
      hosts.push(court);
    }
    act(temple,'kh_outer');
    act(temple,'kh_grain');
    act(temple,'kh_monastery');
    expect(traditionInfo(w,temple)).toContain('8/8');
    for(let i=0;i<600;i++) w.step();
    expect(attached().every(x=>x.state==='done')).toBe(true);
    expect(harvest(w,site('farm',100,100),100)).toBeCloseTo(115);
  });
  it('expands Inca housing and storage, gates equipment by age and applies each tier once',()=>{
    const {w,ps,site,act} = setup('inca');
    const store = site('market',100,100), farm = site('farm');
    refreshPlayer(w,0);
    const pop = ps.popCap;
    act(farm,'in_expand');
    expect(ps.popCap).toBe(pop+6);
    store.practice='stock'; store.reserve=300;
    expect(harvest(w,farm,100)).toBe(80);
    ps.age = 1;
    act(farm,'in_weave_padded_coats');
    expect(ps.techs).not.toContain('padded_coats');
    ps.age = 3;
    act(farm,'in_weave_padded_coats');
    act(farm,'in_weave_padded_coats');
    expect(ps.techs.filter(t=>t==='padded_coats')).toHaveLength(1);
    expect(traditionChoices(w,farm).some(c=>c.id==='in_weave_mail')).toBe(true);
  });
  it('sends food to the poorer Qullqa only after the supply train arrives',()=>{
    const {w,site,act} = setup('inca');
    const city = addCity(w,0,260,120);
    const from = site('market'), to = placeBuilding(w,0,'market',239,120,0,city.id,true);
    from.reserve = 100;
    act(from,'in_share');
    for(let i=0;i<25;i++)w.step();
    expect(from.reserve).toBe(50);
    expect(to.reserve ?? 0).toBe(0);
    for(let i=0;i<2200 && !to.reserve;i++)w.step();
    expect(to.reserve).toBe(50);
  });
  it('delivers food by an independent caravan and loses cargo when intercepted',()=>{
    const {site,w,ps,act} = setup('inca');
    addCity(w,0,260,120);
    const store = site('market');
    act(store,'in_exchange');
    const before = ps.resources.food;
    for (let i=0; i<30; i++) w.step();
    const first = w.squads.find(s=>s.delivery && !s.destroyed);
    expect(first?.job).toBeNull();
    expect(ps.resources.food).toBe(before-40);
    expect(store.legacy?.deliveries).toBeUndefined();
    first!.destroyed=true;
    for (let i=0; i<650; i++) w.step();
    expect(store.legacy?.deliveries).toBeUndefined();
    for (let i=0; i<3000 && !store.legacy?.deliveries; i++) w.step();
    expect(store.legacy?.deliveries).toBe(1);
  });
  it('walks the food and the wealth of an only city to its own hall',()=>{
    const {w,site,ps,act} = setup('inca');
    const store = site('market');
    ps.governor = 'off';
    store.reserve = 120;
    ps.resources.food = 0;
    ps.resources.timber = 200;
    act(store,'in_share');
    const food = () => ps.resources.food+(store.reserve ?? 0);
    for(let i=0;i<25;i++) w.step();
    expect(food()).toBe(70);
    // Two llamas, for 100 food; the last 20 stay in the store.
    for(let i=0;i<1200 && food()<120;i++) w.step();
    expect(ps.resources.food).toBeCloseTo(100);
    expect(store.reserve).toBeCloseTo(20);
    act(store,'in_exchange');
    ps.resources.food = 180;
    const {wealth} = ps.resources;
    for(let i=0;i<30;i++) w.step();
    expect(ps.resources.food).toBe(140);
    expect(ps.resources.wealth).toBe(wealth);
    for(let i=0;i<1200 && !store.legacy?.deliveries;i++) w.step();
    expect(ps.resources.wealth).toBe(wealth+16);
  });
  it('accumulates local tribute, suspends work at the bell and pays only on delivery',()=>{
    const {w,site,act,ps} = setup('mexica');
    const temple = site('temple');
    const city = addCity(w,0,220,120);
    const hall = w.getBuilding(city.townHall)!;
    hall.legacy={conquered:1};
    act(hall,'mx_tribute');
    expect(hall.legacy.settled).toBeUndefined();
    for (const n of [2,3,4]) act(temple,'mx_stage'+n);
    act(hall,'mx_tribute');
    expect(hall.legacy.families).toBe(4);
    city.bell=true;
    for(let i=0;i<60;i++)w.step();
    expect(hall.legacy.stores).toBeUndefined();
    city.bell=false;
    const before = ps.resources.wealth;
    for(let i=0;i<3400 && !hall.legacy.deliveries;i++)w.step();
    expect(hall.legacy.deliveries).toBe(1);
    expect(ps.resources.wealth).toBeGreaterThan(before);
  });
  it('allows one national pyramid and one irrevocable settlement decision per conquest',()=>{
    const {w,hall,ps,site,act} = setup('mexica');
    const pyramid = site('temple'), other = site('temple',95,95);
    act(pyramid,'mx_stage5');
    expect(pyramid.additions).toBeUndefined();
    act(pyramid,'mx_stage2');
    act(other,'mx_stage2');
    expect(other.additions).toBeUndefined();
    for (const k of [3,4,5]) act(pyramid,'mx_stage'+k);
    act(pyramid,'mx_fire');
    const balance = ps.resources.knowledge;
    act(pyramid,'mx_fire');
    expect(ps.resources.knowledge).toBe(balance);
    hall.legacy={conquered:1};
    act(hall,'mx_colony');
    act(hall,'mx_tribute');
    expect(hall.additions).toEqual(['mx_colony']);
    expect(westernTraining(w,site('barracks',115,150))).toBeCloseTo(.675);
  });
  it.each([
    ['kievan_rus','town_hall','market'],['byzantines','house','market'],['chinese','house','temple'],
    ['chinese','town_hall','forge'],['inca','temple','university'],['mexica','town_hall','market'],
  ] as const)('commissions %s services from the %s', (nation,type,service)=>{
    const {hall,site,act,w} = setup(nation);
    const host = type==='town_hall' ? hall : site(type);
    act(host,'attach_'+service);
    act(host,'attach_'+service);
    const sites = w.buildings.filter(b=>b.annexOf===host.id);
    expect(sites).toHaveLength(1);
    expect(sites[0]!.type).toBe(service);
    expect(sites[0]!.municipal).toBe(nation === 'kievan_rus' ? 'cityfort' : 'annex');
  });
});

it('picks visible roofs through the empty portion of an overlapping foreground footprint',()=>{
  const {w,site} = setup('england');
  const front = site('market',146,132), back = site('house',146,120);
  const model = (size:number,y:number) => ({
    geometry:new BoxGeometry(size,4,size).translate(0,y,0),height:12,w:size,d:size,
  } as unknown as BuildingModel);
  const small = {...model(2,2),w:front.w,d:front.d};
  const tall = {...model(back.w,10),d:back.d};
  const pose = (id:number) => ({model:id===front.id?small:tall,era:1,y:0,gx:0,gz:0,progress:1});
  publishShownBuildings(w,pose,true);
  const origin = new Vector3(148,15,155), dir = new Vector3(0,-5,-35).normalize();
  expect(visibleBuilding(w,origin,dir,()=>true)).toBe(back);
  expect(visibleBuilding(w,origin,dir,b=>b===front)).toBeNull();
  publishShownBuildings(w,pose,false);
});
