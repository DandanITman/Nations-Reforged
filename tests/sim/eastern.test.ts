import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { NationId } from '../../src/data/nations';
import { getUnitType } from '../../src/data/units';
import { flipCity } from '../../src/sim/capture/flip';
import { rebuildOffer } from '../../src/sim/capture/rebuild';
import { heldCells } from '../../src/sim/cities';
import { checkPlacement } from '../../src/sim/cities/placement';
import { placeBuilding } from '../../src/sim/economy/construction';
import { flushIncome } from '../../src/sim/economy/gather';
import { transferBuilding } from '../../src/sim/economy/ownership';
import { refreshPlayer } from '../../src/sim/economy/players';
import { researchPlanned } from '../../src/sim/economy/research';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { econOf } from '../../src/sim/economy/state';
import { enqueue, queueTime, trainTime } from '../../src/sim/economy/training';
import { assignJob, endJob } from '../../src/sim/economy/work';
import { shelterCapacity } from '../../src/sim/fieldworks/shelter';
import { applyEastern, easternChoices, easternDelivery, easternProblem, easternTradeMul, stepEastern } from '../../src/sim/nations/eastern';
import { amount, easternResearchMul, easternWorkMul } from '../../src/sim/nations/easternRules';
import { cargoOf, movingService } from '../../src/sim/nations/wagonCargo';
import { vanish } from '../../src/sim/objectives/util';
import { razeBuilding } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';

function setup(nation: NationId) {
  const w = new World(flat(),{seed:94, players:[
    {...FORT_PLAYERS[0]!,nation}, {...FORT_PLAYERS[1]!,isHuman:true}, {...FORT_PLAYERS[2]!,neutral:true},
  ]});
  rich(w,0,1000);
  w.player(0).age = 4;
  w.player(0).governor = 'off';
  const city = addCity(w,0,120,120);
  const hall = w.getBuilding(city.townHall)!;
  refreshPlayer(w,0);
  const site = (type: BuildingTypeId,x=145,z=120) => placeBuilding(w,0,type,x,z,0,city.id,true);
  const act = (b: Building,id:string) => {
    const c = easternChoices(w,b).find(x => x.id === id);
    if (!c) return 'Not offered';
    const reason = easternProblem(w,b,c);
    if (!reason) applyEastern(w,b,c);
    return reason;
  };
  const seconds = (n:number) => {
    for (let i=0;i<n;i++) {
      w.time++;
      stepEastern(w,1);
      flushIncome(w,econOf(w),1);
    }
  };
  const route = {id:4,owner:0,from:city.id,to:-1,caravan:-1,length:160};
  return {w, city, hall, route, ps:w.player(0), st:econOf(w), site, act, seconds};
}

describe('Mobile workshops', () => {
  it('refuses ordinary and city build orders for every Great Tent wagon without charging', () => {
    const {w,city,ps} = setup('mongols');
    const before = {...ps.resources};
    const worker = w.spawnSquad(0,civilTypeId('mongols','citizen'),{x:134,z:133},0);
    const types = ['forge','market','university','temple','library'] as const;
    for (const building of types) {
      expect(checkPlacement(w,0,building,145,120,0).reason).toContain('Great Tent');
      const order = {kind:'build' as const,player:0,building,squadIds:[worker.id],x:145,z:120,rot:0};
      w.issue(order);
      w.issue({...order,autoCity:city.id,squadIds:[]});
    }
    w.step();
    expect(w.buildings.map(b=>b.type)).toEqual(['town_hall']);
    expect(cargoOf(w)).toHaveLength(0);
    expect(ps.resources).toEqual(before);
  });
  it('replaces a lost wagon through the Great Tent without reopening a duplicate foundation', () => {
    const {w,hall,city,site} = setup('mongols');
    razeBuilding(w,site('market'));
    expect(rebuildOffer(w,city.id)).toBeNull();
    w.issue({kind:'tradition',player:0,building:hall.id,choice:'mo_dispatch_market'});
    w.step();
    expect(cargoOf(w).map(j=>j.b.type)).toEqual(['market']);
    expect(rebuildOffer(w,city.id)).toBeNull();
  });
  it('lets a Mongol AI deploy all five workshops through actual Great Tent orders', () => {
    const {w,city,hall} = setup('mongols');
    w.players[0] = {...w.players[0]!,isHuman:false,difficulty:'normal'};
    rich(w,0);
    w.recorder = [];
    const types = ['forge','market','university','temple','library'];
    const workshops = () => w.buildings.filter(b=>b.city===city.id && b.state==='done' && types.includes(b.type));
    for (let i=0;i<200*20 && workshops().length<5;i++) w.step();
    const orders = w.recorder.map(r=>r.cmd);
    expect(orders.filter(c=>c.kind==='build' && types.includes(c.building))).toEqual([]);
    for (const type of types) {
      expect(orders).toContainEqual({kind:'tradition',player:0,building:hall.id,choice:'mo_dispatch_'+type});
      expect(workshops().filter(b=>b.type===type)).toHaveLength(1);
    }
  });
  it.each(['forge','market','university','temple','library'] as const)('dispatches a %s cart from a Great Tent and deploys it only on arrival', type => {
    const {w,hall,ps} = setup('mongols');
    const id = 'mo_dispatch_'+type;
    const c = easternChoices(w,hall).find(x => x.id===id)!;
    const order = {kind:'tradition' as const,player:0,building:hall.id,choice:id};
    const before = ps.resources.timber;
    w.issue(order);
    w.step();
    const trip = cargoOf(w)[0]!;
    expect(trip.b.type).toBe(type);
    expect(movingService(w.getSquad(trip.cart)!)).toBe(c.icon);
    expect(w.getBuilding(trip.b.id)).toBeUndefined();
    expect(w.getBuilding(hall.id)).toBe(hall);
    expect(ps.resources.timber).toBe(before-c.cost.timber!);
    w.issue(order);
    w.step();
    expect(cargoOf(w)).toHaveLength(1);
    expect(ps.resources.timber).toBe(before-c.cost.timber!);
    for (let i=0;i<1400 && cargoOf(w).length;i++) w.step();
    expect(w.getBuilding(trip.b.id)).toMatchObject({type,state:'done',service:c.icon,x:trip.target.x,z:trip.target.z});
    expect(heldCells(w,trip.b.id)?.length).toBeGreaterThan(0);
    expect(ps.stats.buildings).toBe(1);
  });
  it('honours a clear rally flag, refuses occupied ground before payment and salvages a destroyed order once', () => {
    const {w,hall,ps,site} = setup('mongols');
    const order = {kind:'tradition' as const,player:0,building:hall.id,choice:'mo_dispatch_forge'};
    site('stable',170,120);
    hall.rally = {x:170,z:120};
    const before = ps.resources.timber;
    w.issue(order);
    w.step();
    expect(cargoOf(w)).toHaveLength(0);
    expect(ps.resources.timber).toBe(before);
    hall.rally = {x:180,z:152};
    w.issue(order);
    w.step();
    const trip = cargoOf(w)[0]!;
    expect(trip.target).toEqual(hall.rally);
    const paid = before-ps.resources.timber;
    vanish(w.getSquad(trip.cart)!);
    w.step();
    w.step();
    expect(cargoOf(w)).toHaveLength(0);
    expect(w.getBuilding(trip.b.id)).toBeUndefined();
    expect(ps.resources.timber).toBe(before-paid/2);
  });
  it('moves the smith as an actual wagon, pausing its queue and reserving both plots', () => {
    const {w,site,city} = setup('mongols');
    const b = site('forge');
    b.rally = {x:195,z:124};
    b.research = {id:'bronze_edges',progress:2,time:60,paid:{}};
    w.issue({kind:'tradition',player:0,building:b.id,choice:'mo_pack'});
    w.step();
    const j = cargoOf(w)[0]!;
    expect(j.b).toBe(b);
    expect(movingService(w.getSquad(j.cart)!)).toBe('mo_smith');
    expect(w.getBuilding(b.id)).toBeUndefined();
    expect(heldCells(w,b.id)).toBeUndefined();
    expect(researchPlanned(w,0,'bronze_edges')).toBe(true);
    expect(checkPlacement(w,0,'house',145,120,0).ok).toBe(false);
    expect(checkPlacement(w,0,'forge',120,158,0).ok).toBe(false);
    for (let i=0;i<1900 && cargoOf(w).length;i++) w.step();
    expect(cargoOf(w)).toHaveLength(0);
    expect(w.getBuilding(b.id)).toMatchObject({x:195,z:124,city:city.id});
    expect(heldCells(w,b.id)?.length).toBeGreaterThan(0);
    expect(b.research!.progress).toBeLessThan(2.2);
    for (let i=0;i<30;i++) w.step();
    expect(b.research!.progress).toBeGreaterThan(3);
  });
  it.each(['library','university','temple','market'] as const)('restores a damaged %s if its wagon is lost', type => {
    const {w,site,act} = setup('mongols');
    const b = site(type);
    expect(act(b,'mo_pack')).toMatch(/Right-click/);
    b.rally = {x:170,z:156};
    expect(act(b,'mo_pack')).toBe('');
    vanish(w.getSquad(cargoOf(w)[0]!.cart)!);
    w.step();
    expect(w.getBuilding(b.id)).toMatchObject({x:145,z:120,integrity:b.maxIntegrity*.6});
  });
  it('requires pasture labour, enforces a single policy, spends stock once per order and sells surplus', () => {
    const {w,site,act,seconds,ps,st} = setup('mongols');
    const b = site('stable'), f = site('farm',145,145), temple = site('temple',90,120);
    expect(act(b,'mo_horse')).toBe('');
    expect(act(temple,'mo_council_breeding')).toBe('');
    seconds(20);
    expect(amount(ps,'moHorses')).toBe(0);
    expect(act(temple,'mo_council_war')).toMatch(/Kurultai/);
    const herder = w.spawnSquad(0,civilTypeId('mongols','citizen'),{x:140,z:145},0);
    assignJob(w,st,herder,f,'gather');
    seconds(60);
    expect(amount(ps,'moHorses')).toBe(3);
    const barracks = site('barracks',85,160), general = getUnitType('mo_taisho');
    enqueue(w,st,barracks,general);
    expect(barracks.queue[0]!.time).toBeCloseTo(trainTime(w,0,general));
    expect(amount(ps,'moHorses')).toBe(3);
    const t = getUnitType('mo_elite');
    enqueue(w,st,b,t);
    expect(b.queue[0]!.time).toBeCloseTo(trainTime(w,0,t)*.75);
    const before = ps.resources.wealth;
    expect(act(b,'mo_sell')).toBe('');
    expect(amount(ps,'moHorses')).toBe(0);
    expect(ps.resources.wealth).toBe(before+65);
    expect(act(b,'mo_sell')).toMatch(/two horses/);
  });
  it('breeds at a worked pasture before a stud, with one Kurultai vote from either the tent or wagon', () => {
    const {w,site,act,hall,seconds,ps,st} = setup('mongols');
    const pasture = site('farm'), stable = site('stable',105,158), temple = site('temple',90,120);
    const t = getUnitType('mo_elite');
    expect(queueTime(w,stable,t)).toBeCloseTo(trainTime(w,0,t)*1.25);
    expect(act(hall,'mo_council_breeding')).toBe('');
    expect(act(temple,'mo_council_war')).toMatch(/Kurultai/);
    seconds(15);
    const worker = w.spawnSquad(0,civilTypeId('mongols','citizen'),{x:140,z:120},0);
    assignJob(w,st,worker,pasture,'gather');
    seconds(74);
    expect(amount(ps,'moHorses')).toBe(0);
    seconds(1);
    expect(amount(ps,'moHorses')).toBe(1);
    expect(queueTime(w,stable,t)).toBeCloseTo(trainTime(w,0,t)*.75);
    expect(act(temple,'mo_council_war')).toBe('');
    expect(queueTime(w,stable,t)).toBeCloseTo(trainTime(w,0,t)*.75*.85);
    endJob(w,st,worker,false);
    seconds(160);
    expect(amount(ps,'moHorses')).toBe(1);
  });
  it('captures a herd once per completed enemy farm and never from peaceful transfers', () => {
    const {w,ps} = setup('mongols');
    const target = addCity(w,1,290,250);
    target.capital = false;
    placeBuilding(w,1,'farm',269,250,0,target.id,true);
    placeBuilding(w,1,'farm',310,250,0,target.id,false);
    flipCity(w,target,0);
    expect(amount(ps,'moHorses')).toBe(2);
    flipCity(w,target,1);
    flipCity(w,target,0);
    expect(amount(ps,'moHorses')).toBe(2);
    const peaceful = addCity(w,1,100,290);
    placeBuilding(w,1,'farm',76,290,0,peaceful.id,true);
    flipCity(w,peaceful,0,true);
    expect(amount(ps,'moHorses')).toBe(2);
  });
});

describe('Urban choices', () => {
  it('pays tailors, consumes metal at jewelers and stores the food vault reserve until the bell', () => {
    const {site,act,ps,seconds,city} = setup('byzantines');
    const garment = site('house'), jewels = site('house',85,125);
    expect(act(garment,'by_tailor')).toBe('');
    expect(act(garment,'by_cellar_food')).toBe('');
    expect(act(jewels,'by_jeweler')).toBe('');
    ps.resources.metal = 2;
    seconds(60);
    expect(ps.resources.metal).toBe(0);
    expect(ps.resources.wealth).toBeCloseTo(1016);
    expect(amount(garment,'byReserve')).toBe(15);
    seconds(210);
    expect(amount(garment,'byReserve')).toBe(60);
    expect(ps.resources.food).toBe(1000);
    city.bell = true;
    seconds(5);
    expect(ps.resources.food).toBe(1060);
    expect(amount(garment,'byReserve')).toBe(0);
    city.bell = false;
    seconds(40);
    ps.resources.food = 95;
    seconds(1);
    expect(ps.resources.food).toBe(105);
  });
  it('adds one independent shop and one cellar and clears local perks on capture', () => {
    const {w,site,act,ps} = setup('byzantines');
    const b = site('house');
    refreshPlayer(w,0);
    const pop = ps.popCap;
    w.issue({kind:'tradition',player:1,building:b.id,choice:'by_tailor'});
    w.step();
    expect(b.additions).toBeUndefined();
    w.issue({kind:'tradition',player:0,building:b.id,choice:'by_tailor'});
    w.step();
    expect(ps.popCap).toBe(pop+4);
    expect(act(b,'by_baker')).toBe('Not offered');
    expect(act(b,'by_cellar_escape')).toBe('');
    expect(shelterCapacity(w,b)).toBe(8);
    expect(act(b,'by_cellar_treasury')).toBe('Not offered');
    transferBuilding(w,b,1);
    expect(shelterCapacity(w,b)).toBe(0);
    expect(b.additions).toBeUndefined();
  });
  it.each([['byzantines','by_industry_armour'],['kievan_rus','kr_guild_armorer']] as const)('supplies real %s equipment only while its source stands', (nation,id) => {
    const {w,st,site,act,seconds} = setup(nation);
    const b = site('forge');
    const start = st.players[0]!.fx.gear.footArmor;
    expect(act(b,id)).toBe('');
    seconds(1);
    expect(st.players[0]!.fx.gear.footArmor).toBeCloseTo(start+.04);
    transferBuilding(w,b,1);
    seconds(1);
    expect(st.players[0]!.fx.gear.footArmor).toBe(start);
  });
  it('suspends the Rus fair and the outgoing trade bonus when the bell rings', () => {
    const {w,site,city,ps,act,seconds,route} = setup('kievan_rus');
    site('market');
    expect(act(site('forge',120,146),'kr_guild_merchant')).toBe('');
    seconds(10);
    expect(easternTradeMul(w,route)).toBe(1.3);
    expect(ps.resources.wealth).toBeCloseTo(1004);
    city.bell = true;
    seconds(10);
    expect(easternTradeMul(w,route)).toBe(0);
    expect(ps.resources.wealth).toBeCloseTo(1004);
  });
  it('funds at most two active bands independently, replaces losses and releases them when the Sich falls', () => {
    const {w,site,act,ps,seconds} = setup('kievan_rus');
    const b = site('stable',165);
    b.sich = true;
    expect(act(b,'kr_hetman_captain')).toBe('');
    expect(act(b,'kr_hetman_trader')).toMatch(/election/);
    const before = {...ps.resources};
    seconds(240);
    expect(w.squads).toHaveLength(2);
    expect(w.squads.every(s => s.type.id==='kr_cossack' && s.levyPop===0)).toBe(true);
    expect(ps.pop).toBe(0);
    expect(ps.resources).toEqual(before);
    vanish(w.squads[0]!);
    seconds(1);
    expect(w.squads.filter(s=>!s.destroyed)).toHaveLength(2);
    transferBuilding(w,b,1);
    seconds(1);
    expect(w.squads.filter(s=>!s.destroyed).every(s=>s.levyPop===undefined)).toBe(true);
  });
});

describe('Production and imports', () => {
  it('consumes domestic paper for books, exports porcelain and suspends ministries if an official leaves', () => {
    const {w,hall,st,site,act,ps,seconds} = setup('chinese');
    const mill = site('library'), school = site('university',85,120), farm = site('farm',90,90), kiln = site('market',120,153);
    expect(act(school,'cn_ministry_farms')).toMatch(/scholar/);
    const scholar = w.spawnSquad(0,'cn_scholar',{x:80,z:120},0);
    assignJob(w,st,scholar,school,'gather');
    expect(act(school,'cn_ministry_farms')).toBe('');
    expect(act(school,'cn_ministry_works')).toMatch(/scholar/);
    expect(easternWorkMul(w,farm,false)).toBe(1.2);
    endJob(w,st,scholar,false);
    expect(easternWorkMul(w,farm,false)).toBe(1);
    expect(act(school,'cn_print_use')).toBe('');
    seconds(35);
    expect(easternResearchMul(w,hall)).toBe(1);
    expect(act(mill,'cn_paper_use')).toBe('');
    expect(act(kiln,'cn_porcelain_sell')).toBe('');
    seconds(59);
    expect(ps.resources).toMatchObject({stone:992,wealth:1020,timber:990,knowledge:1015});
    expect(amount(hall,'cnSheets')).toBe(0);
    expect(easternResearchMul(w,hall)).toBe(1.2);
    expect(act(kiln,'cn_porcelain_pause')).toBe('');
    seconds(60);
    expect(ps.resources.stone).toBe(992);
  });
  it('requires successful specialist trade for permanent imports and charges foreign caravans once per visit', () => {
    const {w,site,route,act,ps,st,seconds} = setup('persians');
    const b = site('forge'), inn = site('market',120,85);
    const c = addCity(w,2,270,300);
    c.freeCity = {specialty:'metal',embassies:[],deliveries:0,nextTax:100,protector:-1,level:1};
    route.to = c.id;
    expect(act(b,'pe_import_peSteel')).toMatch(/deliveries/);
    easternDelivery(w,route);
    expect(act(b,'pe_import_peSteel')).toMatch(/deliveries/);
    easternDelivery(w,route);
    const start = st.players[0]!.fx.gear.meleeKill;
    expect(act(b,'pe_import_peSteel')).toBe('');
    expect(st.players[0]!.fx.gear.meleeKill).toBeCloseTo(start+.06);
    expect(act(inn,'pe_spice')).toBe('');
    const caravan = w.spawnSquad(1,civilTypeId('england','caravan'),{x:129,z:85},0);
    caravan.job = {kind:'trade',route:23};
    seconds(45);
    expect(ps.resources.wealth).toBeCloseTo(1011);
    caravan.anchor.x = 200;
    seconds(1);
    caravan.anchor.x = 125;
    seconds(1);
    expect(ps.resources.wealth).toBeCloseTo(1022);
  });
  it('sends an actual independent caravan to a Persian city with attractions', () => {
    const {w,site,act,seconds} = setup('persians');
    const inn = site('market',145,120);
    const c = addCity(w,2,240,120);
    c.freeCity = {specialty:'food',embassies:[],deliveries:0,nextTax:1000,protector:-1,level:1};
    seconds(130);
    expect(w.squads).toHaveLength(0);
    expect(act(inn,'pe_spice')).toBe('');
    seconds(120);
    // They travel under the inn's protection: his own towers shot them before (round 18).
    const guest = w.squads.find(s=>s.owner===0 && s.type.role==='caravan')!;
    expect(guest).toMatchObject({delivery:true,levyPop:0});
    const from = {...guest.anchor};
    expect(amount(inn,'peVisits')).toBe(0);
    for (let i=0;i<1600 && !amount(inn,'peVisits');i++) w.step();
    expect(amount(inn,'peVisits')).toBe(1);
    // To the inn's door, a rest, and home again: nobody vanishes in the open.
    let door = Infinity;
    for (let i=0;i<3000 && !guest.destroyed;i++) {
      w.step();
      door = Math.min(door,Math.hypot(guest.anchor.x-inn.x,guest.anchor.z-inn.z));
    }
    expect(door).toBeLessThan(inn.d/2+5);
    expect(guest.destroyed).toBe(true);
    expect(Math.hypot(guest.anchor.x-from.x,guest.anchor.z-from.z)).toBeLessThan(15);
    expect(amount(inn,'peVisits')).toBe(1);
    expect(amount(w.player(0),'peRidersCargo')).toBe(0);
  });
});
