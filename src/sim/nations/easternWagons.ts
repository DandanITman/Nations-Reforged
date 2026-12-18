import type { LegacyChoice } from '../../data/legacy';
import { legacyService, serviceName } from '../../data/legacy';
import { clearFieldsUnder, setFootprint } from '../cities';
import { buildingProblem, cutTreesUnder, depositProblem, groundProblem, rareProblem } from '../cities/site';
import { updateCityLevel } from '../economy/growth';
import { releaseWorkers, transferBuilding } from '../economy/ownership';
import { rebuildTerritory, refreshPlayer } from '../economy/players';
import { civilTypeId } from '../economy/skirmish';
import { econOf } from '../economy/state';
import { assignJob, doorOf, walkTo } from '../economy/work';
import { vanish } from '../objectives/util';
import type { Building } from '../types';
import type { World } from '../World';
import { add, amount, choice, chooseOne, has, policy, stock } from './easternRules';
import { goods, journeys, type Cargo } from './wagonCargo';
export { movingService } from './wagonCargo';

const DECISIONS = {
  war: ['War', 'Military recruits take 15% less time. Smith research runs 25% faster.'],
  migration: ['Migration', 'Moving wagons and camps travel 40% faster and unpack in half the time.'],
  breeding: ['Breeding', 'Double horse production at stud farms.'],
  trade: ['Trade', 'Caravan deliveries earn 30% more wealth.'],
  expansion: ['Expansion', 'Citizens build 30% faster.'],
} as const;
const STOCK_LIMIT = 12;
const SWAP = 'mo_council_';
export function wagonChoices(w: World, b: Building): LegacyChoice[] {
  const actions: LegacyChoice[] = [];
  const wagon = legacyService('mongols', b.type);
  if (wagon) actions.push(choice('mo_pack', 'Move wagon', 'Right-click open ground to set the flag, then pack. Work pauses until the cart arrives.', {}, wagon));
  if (b.type === 'stable') {
    actions.push(choice('mo_horse','Start a stud farm','Breed a horse every 40 seconds beside a worked pasture. Each mount cuts 25% from one cavalry training time.',{food:80,timber:40},'mo_horse',has(b,'mo_horse')));
    if (has(b,'mo_horse')) actions.push(choice('mo_sell','Sell remounts','Sell two horses for 65 wealth.',{},'mo_horse'));
  }
  if (b.type === 'temple') for (const [key,[name,help]] of Object.entries(DECISIONS)) {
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
  if (['town_hall','stable','farm','market'].includes(b.type)) lines.push('Horses ' + amount(p,'moHorses') + '/' + STOCK_LIMIT);
  if (b.type === 'stable' && has(b,'mo_horse')) {
    lines.push(!pasture(w,b) ? 'Staff a pasture within 55 m.' : 'Breeding ' + Math.floor(amount(b,'moBreed')) + '/40');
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
  if (!has(b,'mo_horse') || amount(p,'moHorses') >= STOCK_LIMIT || !pasture(w,b)) return;
  const progress = stock(b);
  progress.moBreed = amount(b,'moBreed') + (policy(w,b.owner,'breeding') ? 2 : 1);
  if (progress.moBreed < 40) return;
  progress.moBreed -= 40;
  stock(p).moHorses = amount(p,'moHorses')+1;
}

export function wagonProblem(w: World, b: Building, id: string): string {
  const p = w.player(b.owner);
  if (id === 'mo_sell' && amount(p,'moHorses') < 2) return 'Breed two horses first';
  if (id.startsWith(SWAP) && amount(p,'moVote') > w.time) return 'Next Kurultai in ' + Math.ceil(amount(p,'moVote')-w.time) + ' s';
  if (id !== 'mo_pack') return '';
  if (!b.rally) return 'Right-click open ground to set the destination';
  const c = w.getCity(b.city);
  if (!c || c.capture > 0 || c.bell || c.migration || w.time - b.hitAt < 15) return 'Secure the camp and clear the bell first';
  if (w.relics.some(r => r.temple === b.id)) return 'Move the relic first';
  if (w.squads.some(s => s.garrison === b.id && !s.destroyed)) return 'Wait until the shelter is clear';
  const {x,z} = b.rally;
  if (![x,z].every(Number.isFinite)) return 'Choose a place on the map';
  const land = w.territory.ownerAt(x,z);
  if (land >= 0 && land !== b.owner) return 'Choose your territory or open land';
  if (Math.hypot(x-b.x,z-b.z)<13) return 'Move at least 13 m';
  const a = b.w/2, d = b.d/2;
  return buildingProblem(w,b.type,x,z,a,d,b.rot) || groundProblem(w,x,z,a,d,b.rot,true,false,true) ||
    depositProblem(w.map,x,z,a,d,b.rot,null) || rareProblem(w.map,x,z,a,d,b.rot);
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
  if (id !== 'mo_pack' || !b.rally) return;
  const start = {x:0,z:0};
  doorOf(w,b,3,start);
  const target = {...b.rally};
  const cart = w.spawnSquad(b.owner,civilTypeId('mongols','caravan'),start,b.rot);
  if (!walkTo(w,cart,target.x,target.z,b.rot) || cart.order.kind !== 'move' ||
      Math.hypot(cart.order.target.x-target.x,cart.order.target.z-target.z)>5) {
    vanish(cart);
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
  trips.push({b,cart:cart.id,target,workers:b.workers.slice(),departed:w.time,retry:w.time+3,deadline:w.time+90+length,unpack:fast ? 2 : 4});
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
  w.addBuilding(b);
  cutTreesUnder(w,b);
  setFootprint(w,b,true);
  clearFieldsUnder(w,b);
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
