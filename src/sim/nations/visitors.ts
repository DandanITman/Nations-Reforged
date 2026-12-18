import type { Vec2 } from '../../core/math';
import type { LegacyChoice } from '../../data/legacy';
import { civilTypeId } from '../economy/skirmish';
import { standingNear } from '../economy/trees';
import { doorOf, walkTo } from '../economy/work';
import { vanish } from '../objectives/util';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { earn } from './easternIncome';
import { add, amount, choice, has, home, ready, stock } from './easternRules';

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

// Use a different approach on each visit. The map may have no Free Cities.
function approach(w: World, b: Building, door: Vec2): Vec2 | undefined {
  const nav = w.map.nav;
  const origin = {x:0,z:0};
  nav.mover = b.owner;
  nav.heavy = true;
  const end = nav.cellAt(door.x,door.z);
  const start = b.id + amount(b,'visits')*3;
  let found = false;
  for (let i=0;i<8;i++) {
    const a = (start+i)*Math.PI/4;
    const x = door.x + Math.sin(a)*64, z = door.z + Math.cos(a)*64;
    if (!nav.nearestWalkableInto(x,z,12,origin) || Math.hypot(origin.x-door.x,origin.z-door.z)<40) continue;
    if (nav.connected(nav.cellAt(origin.x,origin.z),end)) { found = true; break; }
  }
  nav.mover = -1;
  nav.heavy = false;
  return found ? origin : undefined;
}

function invite(w: World, b: Building, list: Map<Squad,Visit>): boolean {
  const door = {x:0,z:0};
  doorOf(w,b,3,door);
  const origin = approach(w,b,door);
  if (!origin) return false;
  // Passage through friendly gates is required, particularly during a bell.
  // A delivery cart never takes a trade route or uses a population slot.
  const cart = w.spawnSquad(b.owner,civilTypeId(w.players[b.owner]!.nation,'caravan'),origin,Math.atan2(door.x-origin.x,door.z-origin.z));
  cart.name = fair(w,b) ? 'Gate Fair merchants' : 'Woodland traders';
  cart.levyPop = 0;
  cart.delivery = true;
  if (!walkTo(w,cart,door.x,door.z,b.rot)) { vanish(cart); return false; }
  list.set(cart,{site:b,origin,door,paid:false,leaveAt:Infinity,expires:w.time+120});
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
    v.expires = w.time+120;
    const p = v.paid ? v.origin : v.door;
    if (v.paid) v.leaveAt = 0;
    return walkTo(w,s,p.x,p.z,b.rot);
  }
  if (w.time >= v.expires) return false;
  if (!v.paid && near(s,v.door)) {
    const income = fair(w,b) ? 12 : Math.floor(amount(b,'goods'));
    if (craft(w,b)) stock(b).goods -= income;
    stock(b).visits = amount(b,'visits')+1;
    earn(w,b.owner,'wealth',income);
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
  const busy = new Set<Building>();
  for (const [s,v] of list) {
    if (advance(w,s,v)) busy.add(v.site);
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
    if (!busy.has(b) && w.time >= a.nextVisit) a.nextVisit = w.time + (invite(w,b,list) ? 60 : 15);
  }
}
