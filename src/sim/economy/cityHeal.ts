// Healing in own cities (play-test round 1; GDD 9.1 and 9.7, docs/TECH.md sections 22.2 and 32).
// A military squad in one of its owner's cities that is out of combat heals. In a city means its anchor
// is within the city limits (its territory radius, at least CITY_HEAL_RADIUS of the Town Hall), or
// inside the city's wall rings (play-test round 9: the old 50 m core missed most of the city). Out of
// combat means it did not fight for CITY_HEAL_QUIET seconds: nothing hit, swung or shot at it, it struck
// or shot at nobody, and no man of it stood in a melee. Play-test round 10: it no longer has to stand
// still, have no target or keep CITY_HEAL_CLEAR from every enemy, so the defenders of a city (on Defend
// City, walking their beats, posted, dug in or on the walls) heal between fights; before, they never did.
// While healing, one wounded soldier recovers every CITY_WOUND_EVERY seconds. Once none is wounded, one
// missing soldier joins every CITY_REFILL_EVERY seconds (twice as fast inside a Roomy ring, its muster
// yard) for 1 / squadSize of the unit's price: he comes out of the door of the Town Hall or of the
// city's barracks nearest the squad and walks to his place. An own Temple or Supply Fort near the squad
// (HEAL_SITE_RADIUS) speeds both up HEAL_SITE_MULT times. An unaffordable refill waits silently. A city
// whose water is cut heals no one. Squads are visited once a second, on the same spread of ticks as
// attrition and supply.
// Play-test round 5: a squad resting inside a pitched siege camp of its owner (sim/camps), standing still
// with no target and no enemy within CITY_HEAL_CLEAR, heals and refills there too, at SIEGE_CAMP.heal of
// the city speed (no muster yard).

import { SIEGE_CAMP } from '../../data/camps';
import { RESOURCES, type Cost, type Resource } from '../../data/resources';
import type { UnitTypeDef } from '../../data/units';
import { isLoose } from '../capture/bellState';
import { campAt } from '../camps/state';
import { cityRadiusOf } from '../cities/territory';
import { combatStateOf, squadCombatOf } from '../combat/state';
import { cityInside, insideAt } from '../forts/inside';
import { nileHeal } from '../nations/egypt';
import type { Building, City, Squad } from '../types';
import type { World } from '../World';
import { isNeutral, missing, pay } from './players';
import { econOf, ensureHeal, type CityHealRec, type EconState } from './state';
import { healWound, isHurt } from '../combat/health';
import {
  CITY_HEAL_CLEAR,
  CITY_HEAL_QUIET,
  CITY_HEAL_RADIUS,
  CITY_REFILL_EVERY,
  CITY_WOUND_EVERY,
  HEAL_SITE_MULT,
  HEAL_SITE_RADIUS,
  MUSTER_REFILL,
  SUPPLY_TICKS,
} from './tuning';

/**
 * The first own, standing city whose limits hold (x, z): within its territory radius of its centre,
 * within CITY_HEAL_RADIUS of its Town Hall, or inside its wall rings. Pure (no water or combat checks),
 * so other code can share the definition.
 */
export function cityCoreAt(world: World, owner: number, x: number, z: number): City | null {
  const cities = world.cities;
  const r2 = CITY_HEAL_RADIUS * CITY_HEAL_RADIUS;
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i]!;
    if (c.owner !== owner || c.ruined) continue;
    const th = world.getBuilding(c.townHall);
    const dx = x - (th?.x ?? c.x);
    const dz = z - (th?.z ?? c.z);
    const d2 = dx * dx + dz * dz;
    if (d2 <= r2) return c;
    const rr = cityRadiusOf(c);
    const cx = x - c.x;
    const cz = z - c.z;
    if (cx * cx + cz * cz <= rr * rr) return c;
    if (d2 > rr * rr) continue;
    const inside = cityInside(world, c);
    if (inside !== null && insideAt(inside, x, z)) return c;
  }
  return null;
}

/**
 * True when a military squad heals now, the place aside: a living, unsheltered squad of a player still
 * in the match, not retreating, that did not fight for CITY_HEAL_QUIET seconds (no man in a melee, no
 * charge, nothing struck or shot by it or at it).
 */
export function outOfCombat(world: World, sq: Squad): boolean {
  if (sq.type.role !== 'military' || sq.destroyed || sq.garrison >= 0 || sq.retreating) return false;
  if (isNeutral(world, sq.owner) || world.player(sq.owner).defeated) return false;
  return !fighting(world, sq);
}

/** True while the squad fights: a man of it in a melee, a charge, or a blow or shot by it or at it within CITY_HEAL_QUIET s. */
export function fighting(world: World, sq: Squad): boolean {
  if (sq.engaged || sq.charging) return true;
  const sc = squadCombatOf(sq);
  const now = world.time;
  return now - sc.attackedAt < CITY_HEAL_QUIET || now - sc.shotAt < CITY_HEAL_QUIET || now - sc.struckAt < CITY_HEAL_QUIET;
}

/** A siege camp's rest (play-test round 5): standing still, no target and no enemy within CITY_HEAL_CLEAR. */
function campResting(sq: Squad): boolean {
  const sc = squadCombatOf(sq);
  if (sq.moving || sq.path.length > 0 || sq.order.kind === 'move' || sc.creep) return false;
  if (sq.target !== -1 || sq.targetBuilding !== -1) return false;
  return sc.enemyGap > CITY_HEAL_CLEAR;
}

/** True when an own finished Temple or Supply Fort stands within HEAL_SITE_RADIUS of the squad (play-test round 10). */
export function nearHealSite(world: World, sq: Squad): boolean {
  const list = world.buildings;
  const r2 = HEAL_SITE_RADIUS * HEAL_SITE_RADIUS;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.owner !== sq.owner || b.state !== 'done' || (b.type !== 'temple' && b.type !== 'supply_fort')) continue;
    const dx = b.x - sq.anchor.x;
    const dz = b.z - sq.anchor.z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

/** The city a resting squad rests in, or null. */
function restCity(world: World, sq: Squad): City | null {
  const city = cityCoreAt(world, sq.owner, sq.anchor.x, sq.anchor.z);
  if (city === null || (city.waterCut && !world.buildings.some(b => b.owner === sq.owner &&
    b.city === city.id && b.state === 'done' && b.additions?.includes('by_cellar_cistern')))) return null;
  return city;
}

/** True when the squad stands inside the city's Roomy ring (its muster yard). */
function muster(world: World, city: City, sq: Squad): boolean {
  if (city.fortLayout !== 'roomy') return false;
  const inside = cityInside(world, city);
  return inside !== null && insideAt(inside, sq.anchor.x, sq.anchor.z);
}

const refillCosts = new WeakMap<UnitTypeDef, Cost>();

/** One soldier's share of the unit's price, exact (no rounding). */
function refillCost(type: UnitTypeDef): Cost {
  let c = refillCosts.get(type);
  if (c === undefined) {
    c = {};
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      const v = type.cost[r];
      if (v !== undefined && v > 0) c[r] = v / type.squadSize;
    }
    refillCosts.set(type, c);
  }
  return c;
}

const spot = { x: 0, z: 0 };

/**
 * The building a new soldier of `sq` comes out of in `city` (play-test round 10): the Town Hall or a
 * finished barracks of the city, whichever stands nearest the squad. Undefined when neither stands.
 */
function musterHouse(world: World, sq: Squad, city: City): Building | undefined {
  const th = world.getBuilding(city.townHall);
  let best = th !== undefined && th.state !== 'razed' ? th : undefined;
  let bestD = best !== undefined ? (best.x - sq.anchor.x) ** 2 + (best.z - sq.anchor.z) ** 2 : Infinity;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type !== 'barracks' || b.city !== city.id || b.owner !== sq.owner || b.state !== 'done') continue;
    const d = (b.x - sq.anchor.x) ** 2 + (b.z - sq.anchor.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/**
 * A new soldier joins the squad and walks to his slot: in a city out of the door of its Town Hall or
 * nearest barracks (play-test round 10, so the player sees him come), else 3 m behind its block.
 */
export function reinforce(world: World, st: EconState, sq: Squad, city: City | null): void {
  const sc = squadCombatOf(sq);
  const back = sc.radius + 3;
  let x = sc.cx - Math.sin(sq.facing) * back;
  let z = sc.cz - Math.cos(sq.facing) * back;
  const house = city !== null ? musterHouse(world, sq, city) : undefined;
  if (house !== undefined) {
    const out = house.d / 2 + 1.5;
    x = house.x + Math.sin(house.rot) * out;
    z = house.z + Math.cos(house.rot) * out;
  }
  const nav = world.map.nav;
  nav.mover = sq.owner;
  if (nav.nearestWalkableInto(x, z, 8, spot)) {
    x = spot.x;
    z = spot.z;
  } else {
    x = sc.cx;
    z = sc.cz;
  }
  nav.mover = -1;
  const so = world.addSoldier(sq, x, z, sq.facing);
  sc.alive++;
  // Grow the per-soldier arrays now, so writes later this tick are not dropped.
  combatStateOf(world);
  ensureHeal(st, world.soldierIdLimit);
  world.events.push({ kind: 'reinforced', soldier: so.id, squad: sq.id, owner: sq.owner, x, z }, world.tick);
}

/** This tick's share of city healing (each squad once every SUPPLY_TICKS ticks). */
export function stepCityHeal(world: World, st: EconState, dt: number): void {
  const squads = world.squads;
  const slot = world.tick % SUPPLY_TICKS;
  const interval = SUPPLY_TICKS * dt;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.id % SUPPLY_TICKS !== slot || sq.type.role !== 'military' || isLoose(sq)) continue;
    let rec = st.cityHeal.get(sq);
    const quiet = outOfCombat(world, sq);
    const city = quiet ? restCity(world, sq) : null;
    const camp: Building | null =
      quiet && city === null && campResting(sq) ? campAt(world, sq.owner, sq.anchor.x, sq.anchor.z) : null;
    const armorer = quiet && world.players[sq.owner]?.nation === 'mongols' && world.buildings.some(b =>
      b.owner === sq.owner && b.state === 'done' && b.service === 'mo_armorer' &&
      (b.x - sq.anchor.x) ** 2 + (b.z - sq.anchor.z) ** 2 <= 32 ** 2);
    if (city === null && camp === null && !armorer) {
      if (rec !== undefined) {
        rec.t = 0;
        rec.at = -1;
        rec.need = null;
      }
      continue;
    }
    if (rec === undefined) {
      rec = { t: 0, at: -1, city: -1, need: null };
      st.cityHeal.set(sq, rec);
    }
    rec.at = world.tick;
    rec.city = city !== null ? city.id : -1;
    rec.camp = camp !== null ? camp.id : -1;
    // Herbal Medicine (library upgrade) speeds up the rest; a siege camp is a little slower than a city;
    // a Temple or Supply Fort near the squad makes it much faster (play-test round 10).
    // Egypt's Nile Granaries (round 10b, sim/nations/egypt.ts): a city with its water heals faster.
    const site = armorer || city !== null && nearHealSite(world, sq) ? HEAL_SITE_MULT : 1;
    rec.t += interval * (st.players[sq.owner]?.fx.cityHeal ?? 1) * (camp !== null ? SIEGE_CAMP.heal : 1) * site * nileHeal(world, sq.owner, city);
    const soldiers = sq.soldiers;
    let alive = 0;
    let wounded = -1;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      if (!so.alive) continue;
      alive++;
      // Play-test round 13: a hurt squad pool heals first (combat/health.ts).
      if (wounded < 0 && isHurt(sq)) wounded = i;
    }
    if (wounded >= 0) {
      rec.need = null;
      if (rec.t >= CITY_WOUND_EVERY - 1e-9) {
        const so = soldiers[wounded]!;
        healWound(sq);
        st.heal[so.id] = 0;
        rec.t = 0;
        world.events.push({ kind: 'healed', soldier: so.id, squad: sq.id, owner: sq.owner }, world.tick);
      }
      continue;
    }
    if (alive >= sq.type.squadSize) {
      rec.t = 0;
      rec.need = null;
      continue;
    }
    const every = CITY_REFILL_EVERY / (city !== null && muster(world, city, sq) ? MUSTER_REFILL : 1);
    if (rec.t < every - 1e-9) continue;
    // Hold ready: join as soon as it is affordable.
    rec.t = every;
    const cost = refillCost(sq.type);
    const ps = world.player(sq.owner);
    rec.need = missing(ps, cost);
    if (rec.need !== null) continue;
    pay(ps, cost);
    reinforce(world, st, sq, city);
    rec.t = 0;
  }
}

// ---- UI queries ----

export type CityHealState = 'none' | 'healing' | 'waiting';

/** The squad's resting record when it rested on its last visit, else undefined. */
function recentRec(world: World, sq: Squad): CityHealRec | undefined {
  const rec = econOf(world).cityHeal.get(sq);
  if (rec === undefined || rec.at < 0 || world.tick - rec.at > SUPPLY_TICKS) return undefined;
  return rec;
}

/** 'healing' while a resting squad heals or refills, 'waiting' while a refill lacks resources. */
export function cityHealState(world: World, sq: Squad): CityHealState {
  const rec = recentRec(world, sq);
  if (rec === undefined) return 'none';
  let alive = 0;
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive) continue;
    if (isHurt(sq)) return 'healing';
    alive++;
  }
  if (alive >= sq.type.squadSize) return 'none';
  return rec.need !== null ? 'waiting' : 'healing';
}

/** The resource a resting squad's refill waits for, or null. */
export function cityHealNeed(world: World, sq: Squad): Resource | null {
  return recentRec(world, sq)?.need ?? null;
}

/** Id of the city a squad rests in, or -1. */
export function cityHealCity(world: World, sq: Squad): number {
  return recentRec(world, sq)?.city ?? -1;
}

/** Id of the siege camp a squad rests in (play-test round 5), or -1. */
export function cityHealCamp(world: World, sq: Squad): number {
  return recentRec(world, sq)?.camp ?? -1;
}
