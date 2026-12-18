import { BUILDINGS } from '../../data/buildings';
import type { LegacyChoice } from '../../data/legacy';
import type { Cost } from '../../data/resources';
import { legacyService, serviceName } from '../../data/legacy';
import { setFootprint } from '../cities';
import { buildingProblem, depositProblem, groundProblem, rareProblem } from '../cities/site';
import { urbanCost } from '../cities/urban';
import { finishBuilding, prepareBuilding, registerBuilding } from '../economy/construction';
import { updateCityLevel } from '../economy/growth';
import { releaseWorkers, transferBuilding } from '../economy/ownership';
import { rebuildTerritory, refreshPlayer, refund } from '../economy/players';
import { civilTypeId } from '../economy/skirmish';
import { econOf } from '../economy/state';
import { assignJob, doorOf, walkTo } from '../economy/work';
import { vanish } from '../objectives/util';
import type { Building } from '../types';
import type { World } from '../World';
import { annexSite } from './annex';
import { add, amount, choice, chooseOne, has, HORSE_LIMIT, policy, stock } from './easternRules';
import { goods, journeys, type Cargo } from './wagonCargo';
export { movingService } from './wagonCargo';

const DECISIONS = {
  war: ['War', 'Military recruits take 15% less time. Smith research runs 25% faster.'],
  migration: ['Migration', 'Moving wagons and camps travel 40% faster and unpack in half the time.'],
  breeding: ['Breeding', 'Double horse production at worked pastures and stud farms.'],
  trade: ['Trade', 'Caravan deliveries earn 30% more wealth.'],
  expansion: ['Expansion', 'Citizens build 30% faster.'],
} as const;
const PASTURE_TIME = 150;
const STUD_TIME = 40;
const SWAP = 'mo_council_';
const WAGONS = ['forge','market','university','temple','library'] as const;
const orderType = (id:string) => WAGONS.find(t => id === 'mo_dispatch_'+t);
export function wagonChoices(w: World, b: Building): LegacyChoice[] {
  const actions: LegacyChoice[] = [];
  const wagon = legacyService('mongols', b.type);
  if (wagon) actions.push(choice('mo_pack', 'Move wagon', 'Right-click open ground to set the flag, then pack. Work pauses until the cart arrives.', {}, wagon));
  if (b.type === 'stable') {
    actions.push(choice('mo_horse','Start a stud farm','Breed an extra horse every 40 seconds beside a worked pasture. Cavalry train in 25% less time with a mount, 25% more without.',{food:80,timber:40},'mo_horse',has(b,'mo_horse')));
    if (has(b,'mo_horse')) actions.push(choice('mo_sell','Sell remounts','Sell two horses for 65 wealth.',{},'mo_horse'));
  }
  if (b.type === 'town_hall') for (const type of WAGONS) {
    const built = (site: Building) => site.type === type && site.city === b.city && site.state !== 'razed';
    const active = w.buildings.some(built) || journeys.get(w)?.some(j => built(j.b));
    actions.push(choice('mo_dispatch_'+type,serviceName('mongols',type)!,
      'Send a cart to the rally flag or a free site nearby. Deploys in 20 seconds. One per camp.',
      urbanCost(w,b.owner,type),legacyService('mongols',type),!!active,BUILDINGS[type].minAge));
  }
  if (b.type === 'temple' || b.type === 'town_hall') for (const [key,[name,help]] of Object.entries(DECISIONS)) {
    actions.push(choice(SWAP+key, name, help + ' One Kurultai policy per empire. Change after 90 s.', {food:50}, 'mo_council', policy(w,b.owner,key)));
  }
  return actions;
}

export function wagonInfo(w: World, b: Building): string {
  const p = w.player(b.owner);
  const id = legacyService('mongols',b.type);
  const lines: string[] = [];
  if (id === 'mo_armorer') lines.push('Resting troops heal and refill at normal replacement cost within 32 m, even outside your borders.');
  if (id) lines.push('Set a rally flag, then move the wagon.');
  if (['town_hall','stable','farm','market'].includes(b.type)) lines.push('Horses ' + amount(p,'moHorses') + '/' + HORSE_LIMIT);
  if (b.type === 'town_hall') lines.push('First conquest of an enemy farm brings two horses.');
  if (b.type === 'farm') lines.push(b.workers.length ? 'Breeding '+amount(b,'moBreed')+'/'+PASTURE_TIME : 'Assign a herder to breed horses.');
  if (b.type === 'stable') lines.push(amount(p,'moHorses') ? 'Cavalry training time −25%' : 'No mounts · Cavalry training time +25%');
  if (b.type === 'stable' && has(b,'mo_horse')) {
    lines.push(!pasture(w,b) ? 'Staff a pasture within 55 m.' : 'Breeding ' + amount(b,'moBreed') + '/' + STUD_TIME);
  }
  if (b.type === 'town_hall' || b.type === 'temple') {
    const active = Object.entries(DECISIONS).find(([key]) => policy(w,b.owner,key));
    if (active) lines.push('Kurultai · '+ active[1][0]);
  }
  return lines.join(' · ');
}

function pasture(w: World, b: Building) {
  return w.buildings.some(f => f.owner === b.owner && f.type === 'farm' && f.state === 'done' &&
    f.workers.length && (f.x-b.x)**2 + (f.z-b.z)**2 <= 55**2);
}
export function breed(w: World, b: Building): void {
  const p = w.player(b.owner);
  if (amount(p,'moHorses') >= HORSE_LIMIT) return;
  if (b.type === 'farm' ? !b.workers.length : !has(b,'mo_horse') || !pasture(w,b)) return;
  const period = b.type === 'farm' ? PASTURE_TIME : STUD_TIME;
  const progress = stock(b);
  progress.moBreed = amount(b,'moBreed') + (policy(w,b.owner,'breeding') ? 2 : 1);
  if (progress.moBreed < period) return;
  progress.moBreed -= period;
  stock(p).moHorses = amount(p,'moHorses')+1;
}

function destination(w: World, b: Building, type: Building['type']): string {
  if (!b.rally) return 'Right-click open ground to set the destination';
  const {x,z} = b.rally;
  if (![x,z].every(Number.isFinite)) return 'Choose a place on the map';
  const land = w.territory.ownerAt(x,z);
  if (land >= 0 && land !== b.owner) return 'Choose your territory or open land';
  if (Math.hypot(x-b.x,z-b.z)<13) return 'Move at least 13 m';
  const a = BUILDINGS[type].w/2, d = BUILDINGS[type].d/2;
  return buildingProblem(w,type,x,z,a,d,b.rot) || groundProblem(w,x,z,a,d,b.rot,true,false,true) ||
    depositProblem(w.map,x,z,a,d,b.rot,null) || rareProblem(w.map,x,z,a,d,b.rot);
}
export function wagonProblem(w: World, b: Building, id: string): string {
  const p = w.player(b.owner);
  if (id === 'mo_sell' && amount(p,'moHorses') < 2) return 'Breed two horses first';
  if (id.startsWith(SWAP) && amount(p,'moVote') > w.time) return 'Next Kurultai in ' + Math.ceil(amount(p,'moVote')-w.time) + ' s';
  const order = orderType(id);
  if (!order && id !== 'mo_pack') return '';
  const c = w.getCity(b.city);
  if (!c || c.capture > 0 || c.bell || c.migration || w.time - b.hitAt < 15) return 'Secure the camp and clear the bell first';
  if (order) return b.rally ? destination(w,b,order) : '';
  if (w.relics.some(r => r.temple === b.id)) return 'Move the relic first';
  if (w.squads.some(s => s.garrison === b.id && !s.destroyed)) return 'Wait until the shelter is clear';
  return destination(w,b,b.type);
}

function sync(w: World, b: Building): void {
  const c = w.getCity(b.city);
  if (c) updateCityLevel(w,c);
  if (b.type === 'market') econOf(w).routesDirty = true;
  refreshPlayer(w,b.owner);
  rebuildTerritory(w);
}
export function applyWagon(w: World, b: Building, id: string): void {
  const ps = w.player(b.owner);
  if (id === 'mo_horse') return add(b,id);
  if (id === 'mo_sell') {
    stock(ps).moHorses -= 2;
    ps.resources.wealth += 65;
    return;
  }
  if (id.startsWith(SWAP)) {
    const old = w.getBuilding(amount(ps,'moCourt')-1);
    if (old && old.owner === b.owner) old.additions = old.additions?.filter(a => !a.startsWith(SWAP));
    chooseOne(b, SWAP, id);
    add(b,'mo_council');
    stock(ps).moCourt = b.id+1;
    stock(ps).moVote = w.time+90;
    return;
  }
  const order = orderType(id);
  if (order) {
    const cost = urbanCost(w,b.owner,order);
    const target = b.rally ?? annexSite(w,b,order);
    if (typeof target === 'string') {
      refund(ps,cost);
      w.events.push({kind:'refused',owner:b.owner,reason:target},w.tick);
      return;
    }
    const workshop = prepareBuilding(w,b.owner,order,target.x,target.z,b.rot,b.city,false);
    sendWagon(w,b,workshop,{x:target.x,z:target.z},cost);
  } else if (id === 'mo_pack' && b.rally) sendWagon(w,b,b,{...b.rally});
}

function sendWagon(w: World, from: Building, b: Building, target: {x:number;z:number}, order?: Cost): void {
  const start = {x:0,z:0};
  doorOf(w,from,3,start);
  const cart = w.spawnSquad(b.owner,civilTypeId('mongols','caravan'),start,b.rot);
  if (!walkTo(w,cart,target.x,target.z,b.rot) || cart.order.kind !== 'move' ||
      Math.hypot(cart.order.target.x-target.x,cart.order.target.z-target.z)>5) {
    vanish(cart);
    if (order) refund(w.player(b.owner),order);
    w.events.push({kind:'refused', owner:b.owner, reason:'No wagon route to the flag'},w.tick);
    return;
  }
  const fast = policy(w,b.owner,'migration');
  cart.migrationCity = b.city;
  cart.name = serviceName('mongols',b.type)!;
  cart.levyPop = 0;
  if (fast) cart.speedMult = 1.4;
  goods.set(cart,legacyService('mongols',b.type)!);
  const trips = journeys.get(w) ?? [];
  journeys.set(w,trips);
  const length = cart.path.reduce((total,pt,i) => {
    const last = cart.path[i-1] ?? start;
    return total + Math.hypot(pt.x-last.x,pt.z-last.z);
  },0);
  trips.push({b,order,cart:cart.id,target,workers:b.workers.slice(),departed:w.time,retry:w.time+3,
    deadline:w.time+90+length,unpack:(order ? 20 : 4) * (fast ? .5 : 1)});
  if (order) return;
  releaseWorkers(w,b);
  econOf(w).work.delete(b.id);
  setFootprint(w,b,false);
  w.removeBuilding(b.id);
  sync(w,b);
}

function land(w: World, j: Cargo, ok: boolean): void {
  const b = j.b;
  const cart = w.getSquad(j.cart);
  if (cart && !cart.destroyed) vanish(cart);
  const city = w.getCity(b.city);
  if (j.order) {
    if (!ok || !city || city.ruined || city.owner !== b.owner) {
      refund(w.player(b.owner),j.order,.5);
      w.events.push({kind:'refused',owner:b.owner,reason:'Wagon lost. Half the materials recovered.'},w.tick);
      return;
    }
    registerBuilding(w,b);
    finishBuilding(w,econOf(w),b);
    return;
  }
  if (!city || city.ruined) return;
  if (ok) {
    b.x = j.target.x;
    b.z = j.target.z;
  } else {
    b.integrity = Math.max(1,b.integrity*.6);
    w.events.push({kind:'refused',owner:b.owner,reason:'The damaged workshop regrouped at its old camp.'},w.tick);
  }
  if (city.owner !== b.owner) transferBuilding(w,b,city.owner);
  b.rally = null;
  registerBuilding(w,b);
  sync(w,b);
  if (b.resource) for (const id of j.workers) {
    const sq = w.getSquad(id);
    if (sq && !sq.destroyed && !sq.job && sq.owner === b.owner && sq.manualAt < j.departed) assignJob(w,econOf(w),sq,b,'gather');
  }
  w.events.push({kind:'buildingDone',building:b.id,owner:b.owner}, w.tick);
}
export function stepWagons(w: World, dt: number): void {
  const trips = journeys.get(w);
  if (!trips) return;
  for (let i = trips.length-1; i >= 0; --i) {
    const j = trips[i]!;
    const cart = w.getSquad(j.cart);
    const {x,z} = j.target;
    if (cart && !cart.destroyed && w.time < j.deadline && w.getCity(j.b.city)?.owner === j.b.owner) {
      if (Math.hypot(cart.anchor.x-x,cart.anchor.z-z) <= 5) {
        j.unpack -= dt;
        if (j.unpack > 0) continue;
      } else {
        if (w.time >= j.retry && !cart.engaged && !cart.retreating && !cart.moving) {
          j.retry = w.time+3;
          walkTo(w,cart,x,z,j.b.rot);
        }
        continue;
      }
    }
    trips.splice(i,1);
    const landOwner = w.territory.ownerAt(x,z);
    land(w,j,j.unpack <= 0 && (landOwner === -1 || landOwner === j.b.owner));
  }
  if (!trips.length) journeys.delete(w);
}
