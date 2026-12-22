// The counters used by ordinary training, work and research. Keep these reads
// cheap: a worker can call them every tick. Commands and the once-per-second
// city scan do the bookkeeping, never the HUD.
import type { LegacyChoice } from '../../data/legacy';
import type { Cost } from '../../data/resources';
import type { UnitTypeDef } from '../../data/units';
import { isCavalry } from '../economy/rares';
import type { Building, PlayerState, TradeRoute } from '../types';
import type { World } from '../World';

export const choice = (id: string, name: string, description: string, cost: Cost = {},
  icon: string = id, active = false, age = 1): LegacyChoice => ({ id, name, description, cost, icon, active, age });

export const has = (b: Building | undefined, id: string): boolean => !!b?.additions?.includes(id);
export function add(b: Building, id: string): void {
  if (!has(b, id)) (b.additions ??= []).push(id);
}
export function chooseOne(b: Building, prefix: string, id: string): void {
  b.additions = b.additions?.filter(x => !x.startsWith(prefix)) ?? [];
  add(b, id);
}
export const stock = (b: Building | PlayerState) => b.legacy ??= {};
/** The Inca start's Qullqa is full to the roof: it does no other work before its food is handed out. */
export const FULL_STORE = 'The Qullqa is full. Redistribute its food first';
export const sealed = (b: Building): boolean => (b.legacy?.inFull ?? 0) > 0 && (b.reserve ?? 0) > 0;
export const amount = (b: Building | PlayerState | undefined, key: string) => b?.legacy?.[key] ?? 0;
export const HORSE_LIMIT = 12;
// A farm's ordinary local perks reset on transfer. Its herd can only be
// captured once, even if the same plot changes owners several more times.
const raided = new WeakSet<Building>();
export function captureHerd(w: World, farm: Building, to: number): void {
  if (farm.state !== 'done' || raided.has(farm)) return;
  raided.add(farm);
  if (w.players[to]?.nation !== 'mongols') return;
  const ps = w.player(to);
  stock(ps).moHorses = Math.min(HORSE_LIMIT,amount(ps,'moHorses') + 2);
}
export function home(w: World, site: Building): Building | undefined {
  const c = w.getCity(site.city);
  return c?.owner === site.owner && !c.ruined ? w.getBuilding(c.townHall) : undefined;
}
export const ready = (w: World, b: Building): boolean => {
  if (b.state !== 'done' || !w.players[b.owner] || w.player(b.owner).defeated) return false;
  const city = w.getCity(b.city);
  return !city || city.owner === b.owner && !city.ruined && !city.migration;
};

// One court for the empire. The chosen policy ceases to apply in transit.
export function policy(w: World, owner: number, name: string): boolean {
  const court = w.getBuilding(amount(w.player(owner), 'moCourt') - 1);
  return !!court && court.owner === owner && court.state === 'done' && has(court, 'mo_council_' + name);
}

/** A ministry gets the next available official. Losing a scholar suspends the
 * most recent appointment first. A new scholar picks up that office for free. */
export function officials(w: World, hall: Building): number {
  let n = 0;
  for (const id of hall.workers) {
    const s = w.getSquad(id);
    if (s && s.owner === hall.owner && !s.destroyed && s.type.role === 'scholar' &&
        s.job?.kind === 'gather' && s.job.building === hall.id && s.garrison < 0) n++;
  }
  return n;
}
export const ministries = (b: Building) => b.additions?.filter(s => s.startsWith('cn_ministry_')) ?? [];
export function minister(w: World, b: Building, office: string): boolean {
  const hall = w.getBuilding(amount(home(w,b), 'cnAcademy') - 1);
  if (!hall || hall.owner !== b.owner || hall.state !== 'done' || hall.city !== b.city) return false;
  const slot = ministries(hall).indexOf('cn_ministry_' + office);
  return slot >= 0 && officials(w, hall) > slot;
}

export function easternWorkMul(w: World, b: Building, building: boolean): number {
  switch (w.players[b.owner]?.nation) {
    case 'mongols': return building && policy(w, b.owner, 'expansion') ? 1.3 : 1;
    case 'kievan_rus': return building && amount(home(w, b), 'krBuilders') > w.time ? 1.25 : 1;
    case 'chinese': {
      if (building) return minister(w, b, 'works') ? 1.25 : 1;
      if (b.type === 'farm') return minister(w, b, 'farms') ? 1.2 : 1;
      if (b.type === 'university') return minister(w, b, 'schools') ? 1.2 : 1;
    }
  }
  return 1;
}

export function easternResearchMul(w: World, b: Building): number {
  const n = w.players[b.owner]?.nation;
  if (n === 'chinese') return (minister(w, b, 'schools') ? 1.2 : 1) * (amount(home(w,b),'cnBooks') > w.time ? 1.2 : 1);
  if (n === 'persians') return amount(w.player(b.owner), 'peLearning') ? 1.15 : 1;
  if (n === 'mongols' && b.type === 'forge' && policy(w, b.owner, 'war')) return 1.25;
  return 1;
}

export function easternTradeMul(w: World, r: TradeRoute): number {
  const city = w.getCity(r.from);
  const hall = city && w.getBuilding(city.townHall);
  switch (w.players[r.owner]?.nation) {
    case 'kievan_rus':
      if (city?.bell || w.getCity(r.to)?.bell && w.getCity(r.to)?.owner === r.owner) return 0;
      return amount(hall, 'krTrade') > w.time ? 1.3 : 1;
    case 'mongols': return policy(w, r.owner, 'trade') ? 1.3 : 1;
    case 'chinese': return (hall && minister(w, hall, 'trade') ? 1.25 : 1) * (amount(hall,'cnSilk') > w.time ? 1.25 : 1);
  }
  return 1;
}
// A mounted commander rides an individual horse. Only cavalry formations draw remounts.
const horseman = (t: UnitTypeDef) => isCavalry(t) && t.mount === 'horse' && t.gun === null;
export function easternTrainMul(w: World, b: Building, t: UnitTypeDef): number {
  const p = w.player(b.owner);
  switch (w.players[b.owner]?.nation) {
    case 'mongols':
      if (t.role !== 'military') return 1;
      return (horseman(t) ? (amount(p, 'moHorses') >= 1 ? .75 : 1.25) : 1) * (policy(w,b.owner,'war') ? .85 : 1);
    case 'chinese':
      return t.role === 'military' && minister(w,b,'war') ? .8 : 1;
    case 'persians':
      return horseman(t) && amount(p, 'peRiders') ? .8 : 1;
    case 'byzantines':
      if (b.type === 'siege_works' && amount(home(w,b),'bySiege') > w.time) return .75;
      if (t.role === 'supply' && amount(home(w,b),'bySupply') > w.time) return .6;
  }
  return 1;
}
export function easternEnqueued(w: World, b: Building, t: UnitTypeDef): void {
  if (w.players[b.owner]?.nation !== 'mongols' || !horseman(t)) return;
  const ps = w.player(b.owner);
  if (amount(ps,'moHorses') >= 1) stock(ps).moHorses--;
}
export function easternPopulation(w: World, owner: number): number {
  const nation = w.players[owner]?.nation;
  if (nation !== 'chinese' && nation !== 'byzantines') return 0;
  let count = 0;
  for (const b of w.buildings) {
    if (b.owner !== owner || b.state !== 'done' || w.getCity(b.city)?.ruined) continue;
    if (nation === 'byzantines' && has(b,'by_tailor')) count += 4;
    if (nation === 'chinese' && b.type === 'temple' && b.service === 'cn_hall') count += 6;
  }
  return count;
}
