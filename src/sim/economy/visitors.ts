import { angleTo, copy, dist, type Vec2 } from '../../core/math';
import { hash32, Rng } from '../../core/rng';
import type { Building } from '../types';
import type { World } from '../World';
import { creditIndex } from './gather';
import { RES_INDEX, type EconState } from './state';
import { FM_STAND, FM_WALK, FOLK_MERCHANT, makeFolk, walkPath, type Folk } from './townsfolk';
import { doorOf, nearestFor } from './work';

/** One itinerant buyer per nation. No population, orders, route slots or free scouting. */
export interface MerchantVisit {
  buyer: Folk;
  origin: Vec2;
  target: Vec2;
  value: number;
  navVersion: number;
  paid: boolean;
}

function route(world: World, visit: MerchantVisit): boolean {
  const { buyer, target } = visit;
  const nav = world.map.nav;
  const prev = nav.mover;
  nav.mover = buyer.owner;
  const path = nav.findPathLimited(buyer.so.pos, target, 1600);
  nav.mover = prev;
  // A partial path to a sealed city cannot deliver goods.
  if (!path?.length || dist(path[path.length - 1]!, target) > 2) return false;
  buyer.next = 0;
  buyer.path.length = 0;
  for (const pt of path) buyer.path.push(pt.x, pt.z);
  visit.navVersion = nav.version;
  return true;
}

function arrive(world: World, owner: number, rng: Rng): MerchantVisit | null {
  const markets: Building[] = [], halls: Building[] = [];
  for (const b of world.buildings) {
    if (b.owner !== owner || b.state !== 'done' || (b.type !== 'market' && b.type !== 'town_hall')) continue;
    const city = world.getCity(b.city);
    if (!city || city.ruined || city.owner !== owner) continue;
    (b.type === 'market' ? markets : halls).push(b);
  }
  if (!markets.length && !halls.length) return null;
  const host = rng.pick(markets.length ? markets : halls);
  const target = copy(host);
  doorOf(world, host, 2, target);
  const origin = copy(target);
  const nation = rng.pick(['egypt', 'japan', 'rome', 'england'] as const);
  const buyer = makeFolk(-1 - world.tick * 8 - owner, host, nation, FOLK_MERCHANT, -1);
  buyer.mode = FM_WALK;
  buyer.pace = 1.9;
  const value = rng.int(18, 30) + (host.type === 'market' ? 8 : 0);
  const visit = { buyer, origin, target, value, navVersion: -1, paid: false };
  for (let i = 0; i < 4; i++) {
    const a = rng.range(0, Math.PI * 2);
    if (!nearestFor(world, owner, target.x + 40 * Math.cos(a), target.z + 40 * Math.sin(a), 8, origin)) continue;
    buyer.so.pos = copy(origin);
    if (!route(world, visit)) continue;
    buyer.so.prevPos = copy(origin);
    buyer.so.facing = buyer.so.prevFacing = angleTo(origin, target);
    return visit;
  }
  return null;
}

export function stepVisitors(world: World, st: EconState, dt: number): void {
  for (const ps of world.playerStates) {
    const pe = st.players[ps.id]!;
    if (!pe.fx.commercePerMinute) continue;
    if (ps.defeated || ps.popCap <= 0) {
      ps.merchantVisit = null;
      continue;
    }
    pe.pending[RES_INDEX.wealth] += pe.fx.commercePerMinute * dt / 60;
    const v = ps.merchantVisit;
    if (!v) {
      if (ps.nextMerchant !== undefined && world.time < ps.nextMerchant) continue;
      const rng = new Rng(hash32(world.map.seed ^ (world.tick * 8 + ps.id)));
      if (ps.nextMerchant === undefined) ps.nextMerchant = world.time + rng.int(6, 15);
      else {
        ps.merchantVisit = arrive(world, ps.id, rng);
        ps.nextMerchant = world.time + rng.int(65, 95);
      }
      continue;
    }
    const f = v.buyer, so = f.so;
    so.prevPos.x = so.pos.x;
    so.prevPos.z = so.pos.z;
    so.prevFacing = so.facing;
    const host = world.getBuilding(f.house);
    if (!host || host.owner !== ps.id || host.state !== 'done' || world.getCity(f.city)?.ruined) {
      ps.merchantVisit = null;
      continue;
    }
    if (f.mode === FM_STAND) {
      if (world.time < f.until) continue;
      f.mode = FM_WALK;
      v.target = v.origin;
      v.navVersion = -1;
    }
    if (v.navVersion !== world.map.nav.version && !route(world, v)) {
      ps.merchantVisit = null;
      continue;
    }
    if (!walkPath(f, dt)) continue;
    if (v.paid) {
      ps.merchantVisit = null;
      continue;
    }
    v.paid = true;
    f.mode = FM_STAND;
    f.until = world.time + 6;
    so.facing = angleTo(so.pos, host);
    const amount = creditIndex(world, st, ps.id, RES_INDEX.wealth, v.value);
    world.events.push({ kind: 'tradeArrived', owner: ps.id, route: -1, visitor: true, amount, ...so.pos }, world.tick);
  }
}
