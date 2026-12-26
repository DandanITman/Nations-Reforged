import type { LegacyChoice } from '../../data/legacy';
import { isNeutral } from '../economy/players';
import { applyResearch } from '../economy/research';
import { civilTypeId } from '../economy/skirmish';
import { econOf } from '../economy/state';
import { doorOf, walkTo } from '../economy/work';
import { vanish } from '../objectives/util';
import type { Building, City, Squad, TradeRoute } from '../types';
import type { World } from '../World';
import type { Vec2 } from '../../core/math';
import { earn } from './easternIncome';
import { frontOf } from './errands';
import { add, amount, choice, has, stock } from './easternRules';
import { cityGate } from './ways';

const ATTRACTIONS: Partial<Record<Building['type'], [string,string]>> = {
  stable:['pe_stable','Horse market'], temple:['pe_garden','Garden pavilion'], mine:['pe_mint','Royal mint'],
  house:['pe_carpet','Carpet loom'], market:['pe_spice','Spice stalls'], town_hall:['pe_embassy','Envoy lodge'],
};
const IMPORTS = [
  ['peSteel','Mining','Tempered blades','Melee attacks gain 6% kill chance.'],
  ['peRiders','Horse','Steppe tack','Cavalry train in 20% less time and horse armour deflects 4% more hits.'],
  ['peLearning','Scholarly','Archery manuals','Bows gain 0.08 piercing. Research runs 15% faster.'],
] as const;
function specialty(city: City) {
  const s = city.freeCity?.specialty;
  return s === 'metal' || s === 'stone' ? 'peSteel' : s === 'timber' || s === 'food' ? 'peRiders' : 'peLearning';
}
const free = (w: World, c: City) => c.freeCity && !c.ruined && isNeutral(w,c.owner) && w.getBuilding(c.townHall)?.state === 'done';
function attractions(w: World, inn: Building) {
  const found = new Set<string>();
  for (const b of w.buildings) {
    if (b.city !== inn.city || b.owner !== inn.owner || b.state !== 'done') continue;
    const id = ATTRACTIONS[b.type]?.[0];
    if (id && has(b,id)) found.add(id);
  }
  return found.size;
}
export function tradeChoices(w: World,b: Building): LegacyChoice[] {
  const options: LegacyChoice[] = [];
  const a = ATTRACTIONS[b.type];
  if (a) options.push(choice(a[0],a[1],'Draw visitors from Free Cities. Each distinct attraction increases inn traffic and fees.',{timber:55,wealth:30},a[0],has(b,a[0])));
  if (b.type === 'forge') {
    const p = w.player(b.owner);
    for (const [key,label,title,benefit] of IMPORTS) {
      options.push(choice('pe_import_'+key,title,'Spend two '+label.toLowerCase()+' imports. '+benefit,{wealth:90},'pe_import',!!amount(p,key),2));
    }
  }
  return options;
}
export function tradeProblem(w: World,b: Building,id: string): string {
  const row = IMPORTS.find(([key]) => 'pe_import_'+key === id);
  if (!row) return '';
  if (amount(w.player(b.owner),row[0]+'Cargo') >= 2) return '';
  const sources = w.cities.filter(c => free(w,c) && specialty(c) === row[0]);
  return sources.length ? 'Complete deliveries to '+sources.map(c => c.name).join(' or ') : 'No independent supplier remains';
}
export function applyTrade(w: World,b: Building,id: string): void {
  const row = IMPORTS.find(([key]) => 'pe_import_'+key === id);
  if (!row) return add(b,id);
  add(b,'pe_import');
  const stores = stock(w.player(b.owner));
  stores[row[0]+'Cargo'] -= 2;
  stores[row[0]] = 1;
  applyResearch(w,econOf(w),b.owner);
}
export function tradeInfo(w: World,b: Building): string {
  if (b.type === 'market') {
    const n = attractions(w,b);
    return 'Attractions '+n+'/6 · Visiting caravans pay '+(8+n*3)+' wealth within 28 m · '+amount(b,'peVisits')+' visits';
  }
  if (b.type === 'forge' || b.type === 'town_hall') {
    const p = w.player(b.owner);
    return 'Free City imports · '+IMPORTS.map(([k,label]) => label+' '+(amount(p,k) ? 'equipped' : amount(p,k+'Cargo')+'/2')).join(' · ');
  }
  return '';
}
/** The normal trade leg is the only place that grants equipment. Manually
 * walking a caravan to a town or attracting its merchants cannot mint imports. */
export function easternDelivery(w: World,r: TradeRoute): void {
  if (w.players[r.owner]?.nation !== 'persians') return;
  const c = w.getCity(r.to);
  if (!c || !free(w,c)) return;
  const cargo = stock(w.player(r.owner));
  const key = specialty(c);
  if (cargo[key]) return;
  const count = c.freeCity!.embassies.includes(r.owner) ? 2 : 1;
  cargo[key+'Cargo'] = Math.min(2, (cargo[key+'Cargo'] ?? 0) + count);
}

// Independent traders use ordinary caravan movement. Charge once on entering
// an inn's range, never per second spent there or when the same cart dithers.
const visits = new WeakMap<Building,WeakMap<Squad,number>>();
interface Guest {
  inn: Building;
  /** The inn's door, and the gate of their own city they came out of. */
  door: Vec2;
  from: Vec2;
  /** Match time they set out for home (Infinity until they stand at the inn), and when they are given up. */
  homeAt: number;
  leaveAt: number;
}
const guests = new WeakMap<World,Map<Squad,Guest>>();
/** Seconds they rest at the door. */
const REST = 10;
const atInn = (b: Building,s: Squad) => (b.x-s.anchor.x)**2 + (b.z-s.anchor.z)**2 <= 28**2;
function welcome(w: World,b: Building,n: number,s: Squad): void {
  const log = visits.get(b) ?? new WeakMap<Squad,number>();
  visits.set(b,log);
  if (!atInn(b,s)) {
    if ((log.get(s) ?? Infinity) < w.time) log.delete(s);
    return;
  }
  if (log.has(s)) return;
  log.set(s,w.time+30);
  stock(b).peVisits = amount(b,'peVisits')+1;
  const got = earn(w,b.owner,'wealth',8+n*3);
  if (got >= 1) w.events.push({kind:'delivered',owner:b.owner,res:'wealth',amount:got,...frontOf(b)},w.tick);
}
export function stepInn(w: World,b: Building): void {
  const n = attractions(w,b);
  for (const s of w.squads) {
    if (s.owner === b.owner || s.destroyed || s.type.role !== 'caravan' || s.job?.kind !== 'trade') continue;
    welcome(w,b,n,s);
  }
  if (!n) return;
  const a = stock(b);
  a.peTraffic = (a.peTraffic ?? 0) + 1 + .35*n;
  if (a.peTraffic < 160) return;
  const travelers = guests.get(w) ?? new Map<Squad,Guest>();
  guests.set(w,travelers);
  for (const visit of travelers.values()) if (visit.inn === b && visit.homeAt === Infinity) return;
  const origins = w.cities.filter(c => free(w,c));
  if (!origins.length) { a.peTraffic = 135; return; }
  const c = origins[(a.peSource ?? 0)%origins.length]!;
  a.peSource = (a.peSource ?? 0)+1;
  const to = {x:0,z:0};
  doorOf(w,b,3,to);
  const from = cityGate(w,b.owner,c,to,true);
  if (!from) { a.peTraffic = 105; return; }
  // Under the inn's protection: his gates open to them and his towers let them live.
  const s = w.spawnSquad(b.owner,civilTypeId('persians','caravan'),from,0);
  s.name = c.name+' traders';
  s.levyPop = 0;
  s.delivery = s.guest = true;
  if (!walkTo(w,s,to.x,to.z,b.rot)) { vanish(s); a.peTraffic = 105; return; }
  a.peTraffic = 0;
  const d = Math.hypot(from.x-to.x,from.z-to.z);
  travelers.set(s,{inn:b,door:to,from,homeAt:Infinity,leaveAt:w.time+120+3*d});
}
/** They come to the inn's door, rest there and go home to the city they came from. */
export function stepGuests(w: World): void {
  const list = guests.get(w);
  if (!list) return;
  for (const [s,g] of list) {
    if (s.destroyed) { list.delete(s); continue; }
    const {inn} = g;
    const active = w.getBuilding(inn.id) === inn && inn.state === 'done' && w.players[inn.owner]?.nation === 'persians';
    const near = (p: Vec2) => Math.hypot(s.anchor.x-p.x,s.anchor.z-p.z) < 4;
    if (g.homeAt === Infinity) {
      if (active) {
        if (atInn(inn,s)) welcome(w,inn,attractions(w,inn),s);
        if (near(g.door) || !s.moving) g.homeAt = w.time+REST;
      } else g.homeAt = w.time;
    }
    // Under way home they keep walking: only the first second of it plans the road.
    const leaving = w.time >= g.homeAt;
    if (leaving && !s.moving && !near(g.from) && !walkTo(w,s,g.from.x,g.from.z,0) || leaving && near(g.from) || w.time >= g.leaveAt) {
      vanish(s);
      list.delete(s);
    }
  }
}
