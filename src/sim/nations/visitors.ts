import type { Vec2 } from '../../core/math';
import type { LegacyChoice } from '../../data/legacy';
import { civilTypeId } from '../economy/skirmish';
import { standingNear } from '../economy/trees';
import { doorOf, walkTo } from '../economy/work';
import { vanish } from '../objectives/util';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { earn } from './easternIncome';
import { frontOf } from './errands';
import { add, amount, choice, has, home, ready, stock } from './easternRules';
import { wayOut } from './ways';

const DISTRICT = 'kr_fair_district';
const fair = (w: World, b: Building) => b.type === 'market' && w.players[b.owner]?.nation === 'kievan_rus';
const craft = (w: World, b: Building) => b.type === 'house' && has(b,'ha_craft') && w.players[b.owner]?.nation === 'haudenosaunee';

export function visitorChoices(w: World, b: Building): LegacyChoice[] {
  return fair(w,b) ? [choice(DISTRICT, 'Permanent fair district',
    'Build permanent stalls. Earn 12 extra wealth per minute while the fair is open.',
    {timber:80, stone:50}, 'kr_fair', has(b,DISTRICT), 2)] : [];
}

export function applyVisit(w: World, b: Building, c: LegacyChoice): void {
  if (c.id === DISTRICT && fair(w,b)) add(b,DISTRICT);
}

// Only mature, naturally occurring woodland sustains the fur trade.
const furs = (w: World, b: Building) => Math.min(24, standingNear(w,b.x,b.z,40,t => t.planter === undefined)) / 2;

interface Visit {
  site: Building;
  origin: Vec2;
  door: Vec2;
  shelter?: Vec2;
  paid: boolean;
  leaveAt: number;
  /** Seconds a visit may take, and the match time it is given up. */
  patience: number;
  expires: number;
}
const visits = new WeakMap<World, Map<Squad, Visit>>();

export function visitorInfo(w: World, b: Building): string {
  if (fair(w,b)) {
    if (w.getCity(b.city)?.bell) return 'Merchants shelter at the Cityfort';
    return (has(b,DISTRICT) ? 'District +12 wealth/min · ' : '')+'12 wealth per visit · '+amount(b,'visits')+' visits';
  }
  if (!craft(w,b)) return '';
  return 'Baskets 12'+(has(b,'ha_medicine') ? ' · Medicine 6' : '')+' · Furs '+furs(w,b)+
    ' wealth/min · '+Math.floor(amount(b,'goods'))+' awaiting pickup · '+amount(b,'visits')+' visits';
}

const near = (s: Squad, p: Vec2) => Math.hypot(s.anchor.x-p.x, s.anchor.z-p.z) <= 4;

function invite(w: World, b: Building, list: Map<Squad,Visit>): boolean {
  const door = {x:0,z:0};
  doorOf(w,b,3,door);
  // From another side on each visit: a Free City, a wood or the edge of the map.
  const origin = wayOut(w,b.owner,door,b.id+amount(b,'guests')*3,true);
  if (!origin) return false;
  // Passage through friendly gates is required, particularly during a bell.
  // A delivery cart never takes a trade route or uses a population slot.
  const cart = w.spawnSquad(b.owner,civilTypeId(w.players[b.owner]!.nation,'caravan'),origin,Math.atan2(door.x-origin.x,door.z-origin.z));
  cart.name = fair(w,b) ? 'Gate Fair merchants' : 'Woodland traders';
  cart.levyPop = 0;
  cart.delivery = cart.guest = true;
  if (!walkTo(w,cart,door.x,door.z,b.rot)) { vanish(cart); return false; }
  stock(b).guests = amount(b,'guests')+1;
  let way = 0, last: Vec2 = origin;
  for (const p of cart.path) {
    way += Math.hypot(p.x-last.x,p.z-last.z);
    last = p;
  }
  // Time for both ways at the slowest pace, and some more.
  const patience = Math.max(120,60+way*1.6);
  list.set(cart,{site:b,origin,door,paid:false,leaveAt:Infinity,patience,expires:w.time+patience});
  return true;
}

function advance(w: World, s: Squad, v: Visit): boolean {
  const b = v.site;
  if (s.destroyed || b.owner !== s.owner || w.getBuilding(b.id) !== b || !ready(w,b) || !(fair(w,b) || craft(w,b))) return false;
  if (fair(w,b) && w.getCity(b.city)?.bell) {
    const hall = home(w,b);
    if (hall?.state !== 'done') return false;
    if (!v.shelter) {
      v.shelter = {x:0,z:0};
      doorOf(w,hall,3,v.shelter);
      if (!walkTo(w,s,v.shelter.x,v.shelter.z,hall.rot)) return false;
    }
    if (near(s,v.shelter)) {
      s.garrison = hall.id;
      s.moving = false;
      s.path = [];
      s.order = {kind:'hold'};
    }
    return true;
  }
  if (v.shelter) {
    s.garrison = -1;
    delete v.shelter;
    v.expires = w.time+v.patience;
    const p = v.paid ? v.origin : v.door;
    if (v.paid) v.leaveAt = 0;
    return walkTo(w,s,p.x,p.z,b.rot);
  }
  if (w.time >= v.expires) return false;
  if (!v.paid && near(s,v.door)) {
    const income = fair(w,b) ? 12 : Math.floor(amount(b,'goods'));
    if (craft(w,b)) stock(b).goods -= income;
    stock(b).visits = amount(b,'visits')+1;
    const got = earn(w,b.owner,'wealth',income);
    if (got >= 1) w.events.push({kind:'delivered',owner:b.owner,res:'wealth',amount:got,...frontOf(b)},w.tick);
    v.paid = true;
    v.leaveAt = w.time + 8;
  }
  if (w.time >= v.leaveAt && v.leaveAt > 0) {
    v.leaveAt = 0;
    return walkTo(w,s,v.origin.x,v.origin.z,b.rot);
  }
  return !v.paid || !near(s,v.origin);
}

/** Once per simulation second. Failed visits never pay. Unsold goods remain
 * available for the next caravan, up to two minutes of full production. */
export function stepVisitors(w: World): void {
  let list = visits.get(w);
  if (!list) {
    if (!w.players.some(p => p.nation === 'haudenosaunee' || p.nation === 'kievan_rus')) return;
    visits.set(w,list = new Map());
  }
  // The next merchant sets out while others are on the way: a long road costs no visits.
  const busy = new Map<Building,number>();
  for (const [s,v] of list) {
    if (advance(w,s,v)) busy.set(v.site,(busy.get(v.site) ?? 0)+1);
    else {
      if (!s.destroyed) vanish(s);
      list.delete(s);
    }
  }
  for (const b of w.buildings) {
    if (!(fair(w,b) || craft(w,b)) || !ready(w,b)) continue;
    const a = stock(b);
    if (fair(w,b)) {
      if (w.getCity(b.city)?.bell) continue;
      if (has(b,DISTRICT)) earn(w,b.owner,'wealth',12/60);
    } else {
      const rate = 12 + (has(b,'ha_medicine') ? 6 : 0) + furs(w,b);
      a.goods = Math.min(60, (a.goods ?? 0) + rate/60);
    }
    a.nextVisit ??= w.time + 12 + b.id%12;
    if ((busy.get(b) ?? 0) < (fair(w,b) ? 4 : 2) && w.time >= a.nextVisit) a.nextVisit = w.time + (invite(w,b,list) ? 60 : 15);
  }
}
