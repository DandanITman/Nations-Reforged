import { CHARTERS, CHARTER_COST, CITY_TIERS, isImperial, isRus, tierCost, tierDuration, WALL_CREW_SECONDS } from '../cities/urban';
import type { Building, Command } from '../types';
import type { World } from '../World';
import { buildTimeOf, finishBuilding, siteDamage, siteIntegrity } from './construction';
import { missing, notEnough, pay, refreshPlayer } from './players';
import { RES_INDEX, type EconState } from './state';

type Order = Extract<Command, { kind: 'improveDistrict' }>;

export const SICH_COST = { timber: 120, wealth: 80 };

export function sichProblem(world: World, p: number, b: Building): string {
  if (b.type !== 'stable' || !isRus(world, p) || b.owner !== p || b.state !== 'done') return 'Requires a finished Frontier Stable';
  if (b.sich) return 'Already a Cossack Sich';
  const ps = world.player(p);
  if (ps.age < 4) return 'Requires Age IV';
  const short = missing(ps, SICH_COST);
  return short ? notEnough(short) : '';
}

export function improveProblem(world: World, p: number, b: Building, charter?: Order['charter']): string {
  if (!isImperial(world, p) || b.owner !== p || b.state !== 'done') return 'Requires a finished Byzantine building';
  const ps = world.player(p);
  const city = world.getCity(b.city);
  if (!city || city.ruined || city.owner !== p) return 'Requires a standing district';
  if (charter !== undefined) {
    if (b.type !== 'town_hall' || typeof charter !== 'string' || !Object.hasOwn(CHARTERS, charter)) return 'Choose a district charter';
    if (city.charter) return 'This district already has a charter';
    if (charter === 'administration' && world.cities.some(c => !c.ruined && c.owner === p && c.charter === charter)) {
      return 'Only one administrative district';
    }
  } else {
    if (!CITY_TIERS[b.type] || b.floor === 2) return 'No higher tier';
    if (b.floorProgress !== undefined) return 'Upgrade in progress';
    if (ps.age < (b.floor ? 3 : 2)) return b.floor ? 'Requires the Medieval Age' : 'Requires the Classical Age';
  }
  const short = missing(ps, charter ? CHARTER_COST : tierCost(b));
  return short ? notEnough(short) : '';
}

/** One city preference or one floor per order. Validate against simulation state on resume. */
export function improveDistrict(world: World, c: Order): string {
  const b = world.getBuilding(c.building);
  if (!b) return 'No building';
  if (c.sich && c.charter === undefined) {
    const why = sichProblem(world, c.player, b);
    if (why) return why;
    pay(world.player(c.player), SICH_COST);
    b.sich = true;
    b.integrity += 350;
    b.maxIntegrity += 350;
    return '';
  }
  const why = improveProblem(world, c.player, b, c.charter);
  if (why) return why;
  pay(world.player(c.player), c.charter ? CHARTER_COST : tierCost(b));
  if (c.charter) {
    world.getCity(b.city)!.charter = c.charter;
    refreshPlayer(world, c.player);
  } else if (world.replaying && !c.timed) {
    finishTier(world, b);
  } else {
    b.floorProgress = 0;
  }
  return '';
}

/** Run after production so the improved building starts contributing on the next tick. */
export function stepTier(world: World, b: Building, dt: number): void {
  b.floorProgress = b.floorProgress! + dt;
  if (b.floorProgress + 1e-7 < tierDuration(b)) return;
  delete b.floorProgress;
  finishTier(world, b);
  world.events.push({ kind: 'buildingDone', building: b.id, owner: b.owner }, world.tick);
}

function finishTier(world: World, b: Building): void {
  b.floor = b.floor === 1 ? 2 : 1;
  const added = Math.round(b.maxIntegrity * 0.2);
  b.maxIntegrity += added;
  b.integrity += added;
  if (b.type === 'house') refreshPlayer(world, b.owner);
}

/** Cityfort blocks take 150% of a single builder's time. Walls rise in parallel.
 * Attached buildings keep their shorter construction time, including in a Cityfort. */
export function stepMunicipal(world: World, st: EconState, b: Building, dt: number): void {
  const wall = b.fort !== null;
  // A border wall between two standalone forts has no parent city.
  if (!wall || b.city >= 0) {
    const city = world.getCity(b.city);
    if (!city || city.ruined || city.owner !== b.owner || world.getBuilding(city.townHall)?.state !== 'done') return;
  }
  const time = buildTimeOf(b);
  if (b.municipal !== 'annex' && !isRus(world, b.owner) && !(wall && isImperial(world, b.owner))) return;
  const damage = siteDamage(b);
  const rate = wall ? time / WALL_CREW_SECONDS : b.annexOf !== undefined ? time / 22 : 2 / 3;
  b.progress += rate * dt * (st.players[b.owner]?.fx.buildMul ?? 1);
  b.integrity = Math.max(1, siteIntegrity(b) - damage);
  if (b.progress + 1e-7 >= time) finishBuilding(world, st, b);
}

/** Feed all ongoing benefits through the usual gather caps and rate counters. */
export function districtIncome(world: World, st: EconState, b: Building, dt: number): void {
  const pe = st.players[b.owner];
  if (!pe || !isImperial(world, b.owner)) return;
  const minute = dt / 60;
  if (b.type === 'town_hall') {
    const charter = world.getCity(b.city)?.charter;
    if (charter === 'commercial') pe.pending[RES_INDEX.wealth] += 30 * minute;
    if (charter === 'religious') pe.pending[RES_INDEX.knowledge] += 24 * minute;
    if (charter === 'entertainment') pe.pending[RES_INDEX.food] += 24 * minute;
  }
  if (b.type === 'market' && b.floor) pe.pending[RES_INDEX.wealth] += 18 * b.floor * minute;
  if (b.type === 'temple' && b.floor) pe.pending[RES_INDEX.knowledge] += 12 * b.floor * minute;
}

export function districtSpeed(world: World, b: Building, task: 'training' | 'research' | 'build'): number {
  if (!isImperial(world, b.owner)) return 1;
  const charter = world.getCity(b.city)?.charter;
  if (task === 'build') return charter === 'production' ? 1.3 : 1;
  return 1 + (b.floor ?? 0) * 0.2 + (charter === (task === 'training' ? 'military' : 'academic') ? 0.25 : 0);
}
