import { legacyService } from '../../data/legacy';
import { GARDEN_WIDTH } from '../../data/districts';
// Construction (docs/TECH.md sections 22.2 and 23.3): sites paid up front, built by citizens in
// worker-seconds, solid footprints on the nav grid from the moment a site is placed, cancel with a
// refund (all before work starts, half after), farms on farm slots, and what finishing a building
// does (found a city, raise a city level, open trade routes, push border territory, put builders to
// work, a wonder's `wonderDone`). Wall pieces carry their own build time and price in Building.fort;
// a wonder's size, price, build time and integrity come from its WonderDef (Building.variant).

import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import { eraOfAge } from '../../data/ages';
import { STANDALONE } from '../../data/forts';
import type { Cost, Resource } from '../../data/resources';
import { getWonder, type WonderDef } from '../../data/wonders';
import { clearFieldsUnder, cutTreesUnder, mineDepositAt, setFootprint } from '../cities';
import { clearWorksUnder } from '../fieldworks/dig';
import { treesNear } from '../cities/site';
import { razeBuilding, setGate, structureDefaults } from '../structures';
import type { Building } from '../types';
import type { World } from '../World';
import { revealCastle } from './castle';
import { refreshBonuses } from './bonuses';
import { foundCity, updateCityLevel } from './growth';
import { nationOf, rebuildTerritory, refreshPlayer, refund } from './players';
import type { EconState } from './state';
import { SITE_INTEGRITY, SITE_REFUND_STARTED } from './tuning';
import { builderDone, endJob, needsBuilders } from './work';
import { cityfortOrder, imperialEncloses, isImperial, staffCityfortSite } from '../cities/urban';

/** One-night castle (GDD 8.9): trees counted within this distance of a Japanese siege fort (m). */
export const CASTLE_FOREST_RADIUS = STANDALONE.forestRadius;

/** The WonderDef of a wonder building (Building.variant), or undefined for every other building. */
export const wonderOf = (b: Building): WonderDef | undefined => (b.variant !== null ? getWonder(b.variant) : undefined);

/** Worker-seconds to build `b`: a wall piece's own time from its plan, a wonder's from its WonderDef, else its type's. */
export const buildTimeOf = (b: Building): number =>
  b.fort !== null ? b.fort.buildTime : (wonderOf(b)?.buildTime ?? BUILDINGS[b.type].buildTime);

/** Full price of `b`: a wall piece's paid price, a wonder's WonderDef cost, else its type's cost. */
export const basePriceOf = (b: Building): Cost => (b.fort !== null ? b.fort.paid : (wonderOf(b)?.cost ?? BUILDINGS[b.type].cost));

/** Integrity an unhit site of `b` has at its progress: SITE_INTEGRITY of its maximum, rising to full. */
export function siteIntegrity(b: Building): number {
  const time = buildTimeOf(b);
  const share = time > 0 ? Math.min(1, b.progress / time) : 1;
  return b.maxIntegrity * (SITE_INTEGRITY + (1 - SITE_INTEGRITY) * share);
}

/**
 * Integrity a site has lost to hits (siege fire, rams, damageBuilding) below its unhit integrity, or
 * 0. Building keeps that damage: it is repaired after the site is finished, never by building it.
 */
export function siteDamage(b: Building): number {
  if (b.hitAt === -Infinity) return 0;
  const lost = siteIntegrity(b) - b.integrity;
  return lost > 1e-6 ? lost : 0;
}

/** What a site cost its owner (its cancel refund): a rebuild's half price, else its full price (basePriceOf). */
export function sitePriceOf(st: EconState, b: Building): Cost {
  return st.sitePaid.get(b.id) ?? basePriceOf(b);
}

/** What a building of `type` at (x, z) gathers: a mine takes its deposit's kind (gold gives wealth). */
export function resourceFor(world: World, type: BuildingTypeId, x: number, z: number): Resource | null {
  const def = BUILDINGS[type];
  if (type !== 'mine') return def.gathers;
  // The deposit the mine stands next to (play-test round 5: beside it, no longer on it).
  const d = mineDepositAt(world.map, x, z);
  if (d === null) return def.gathers;
  return d.kind === 'gold' ? 'wealth' : d.kind === 'metal' ? 'metal' : 'stone';
}

/** True when a site of `type` for `owner` at (x, z) is a hidden one-night castle (a Japanese siege fort in a forest). */
export function concealedSite(world: World, owner: number, type: BuildingTypeId, x: number, z: number): boolean {
  if (type !== 'siege_fort' || nationOf(world, owner) !== 'japan') return false;
  return treesNear(world.map, x, z, CASTLE_FOREST_RADIUS, STANDALONE.forestTrees) >= STANDALONE.forestTrees;
}

/**
 * Add a building to the world: a site (or `done` for start buildings), its footprint blocked on
 * the nav grid when solid. City -1 for a Town Hall that will found a new city (and for a
 * standalone fort outside own territory). A 'wonder' takes `variant` (its WonderDef id): its size,
 * integrity and build time come from the WonderDef.
 */
export function placeBuilding(
  world: World,
  owner: number,
  type: BuildingTypeId,
  x: number,
  z: number,
  rot: number,
  city: number,
  done: boolean,
  variant: string | null = null,
): Building {
  const b = prepareBuilding(world, owner, type, x, z, rot, city, done, variant);
  staffCityfortSite(world, b);
  registerBuilding(world,b);
  return b;
}

/** A new workshop can travel in a wagon before it occupies land or offers services. */
export function prepareBuilding(
  world: World, owner: number, type: BuildingTypeId, x: number, z: number, rot: number,
  city: number, done: boolean, variant: string | null = null,
): Building {
  const wonder = type === 'wonder' && variant !== null ? getWonder(variant) : undefined;
  const base = BUILDINGS[type];
  const def = wonder === undefined ? base : { ...base, integrity: wonder.integrity, buildTime: wonder.buildTime };
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city,
    x,
    z,
    rot,
    state: done ? 'done' : 'site',
    progress: done ? def.buildTime : 0,
    integrity: done ? def.integrity : def.integrity * SITE_INTEGRITY,
    maxIntegrity: def.integrity,
    resource: resourceFor(world, type, x, z),
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: eraOfAge(world.player(owner).age),
    ...structureDefaults(type),
  };
  const service = legacyService(world.players[owner]?.nation, type);
  if (service) b.service = service;
  if (service === 'in_sun' && b.type==='temple') b.resource = 'knowledge';
  if (type==='farm' && world.players[owner]?.nation==='haudenosaunee') {
    b.w = b.d = GARDEN_WIDTH;
    b.gardenSections = 1;
  }
  if (wonder !== undefined) {
    b.variant = wonder.id;
    b.w = wonder.w;
    b.d = wonder.d;
  }
  if (!done) b.concealed = concealedSite(world, owner, type, x, z);
  return b;
}

export function registerBuilding(world: World, b: Building): void {
  const {owner, x, z, rot, type} = b;
  world.addBuilding(b);
  if (BUILDINGS[type].solid) setFootprint(world, b, true);
  // Play-test round 16: full grown trees in its way are cut (placement let it stand over them).
  cutTreesUnder(world, b);
  // Own field works on the spot (a guard's entrenchment in the city) make way for the building.
  if (world.fieldworks.length > 0) clearWorksUnder(world, owner, x, z, b.w * 0.5, b.d * 0.5, rot);
  // Free farm fields under it move on (play-test round 10); a farm takes its slot in the build order (claimFarmSlot).
  if (type !== 'farm') clearFieldsUnder(world, b);
}

/** Release the farm slot a farm stands on. */
function freeSlot(world: World, b: Building): void {
  const city = world.getCity(b.city);
  if (city === undefined) return;
  for (const s of city.farmSlots) if (s.building === b.id) s.building = -1;
}

/** A site is complete (or a start building was placed done). */
export function finishBuilding(world: World, st: EconState, b: Building): void {
  const ps = world.player(b.owner);
  // Hits taken while it was a site stay (citizens repair them once it is done).
  const lost = b.state === 'site' ? siteDamage(b) : 0;
  delete b.municipal;
  b.state = 'done';
  b.progress = buildTimeOf(b);
  b.integrity = lost > 0 ? Math.max(1, b.maxIntegrity - lost) : b.maxIntegrity;
  // A wall piece keeps its style's era (Building.fort.era); upgrades move it, not age-ups.
  if (b.fort === null) b.era = eraOfAge(ps.age);
  st.sitePaid.delete(b.id);
  ps.stats.buildings++;
  world.events.push({ kind: 'buildingDone', building: b.id, owner: b.owner }, world.tick);
  if (b.type === 'town_hall' && b.city === -1) {
    foundCity(world, st, b);
  } else {
    const city = world.getCity(b.city);
    if (city !== undefined) updateCityLevel(world, city);
  }
  if (b.type === 'market') st.routesDirty = true;
  if (cityfortOrder(world, b.owner, b.type)) {
    const city = world.getCity(b.city);
    if (city) city.survey = true;
  } else if (isImperial(world, b.owner) && imperialEncloses(b.type)) {
    const palace = world.getCity(ps.capital);
    if (palace?.owner === b.owner && palace.fortLayout) palace.survey = true;
  }
  // A house raises its owner's population cap (play-test round 6).
  if (b.type === 'house') refreshPlayer(world, b.owner);
  // A border fort pushes its owner's territory out around it (GDD 8.7).
  if (b.type === 'border_fort') rebuildTerritory(world);
  // Play-test round 13: a Temple, University or Wonder pushes its city's border out (BuildingDef.borderBonus).
  if (BUILDINGS[b.type].borderBonus !== undefined && refreshPlayer(world, b.owner)) rebuildTerritory(world);
  // A wonder gives its bonus from now on; a Great Wonder starts the countdown (sim/objectives).
  if (b.type === 'wonder' && b.variant !== null) {
    world.events.push({ kind: 'wonderDone', building: b.id, owner: b.owner, wonder: b.variant }, world.tick);
    refreshBonuses(world, st);
  }
  // A one-night castle shows itself to the enemy city (GDD 8.9).
  if (b.concealed) revealCastle(world, b);
  // Builders of a gather building stay on as its first workers; the rest go idle. A site finished
  // with damage keeps its builders until they have repaired it.
  if (b.workers.length > 0 && !needsBuilders(b)) {
    for (const id of b.workers.slice()) {
      const sq = world.getSquad(id);
      if (sq !== undefined && sq.job !== null && sq.job.kind === 'build' && sq.job.building === b.id) builderDone(world, st, sq, b);
    }
  }
}

/** Cancel a construction site: refund all of its price before any work, half after, and clear it away. */
export function cancelSite(world: World, st: EconState, b: Building): void {
  refund(world.player(b.owner), sitePriceOf(st, b), b.progress > 0 ? SITE_REFUND_STARTED : 1);
  if (b.drawbridge) {
    // Rebuilding a crossing must never remove the water by cancelling its site.
    for (const id of b.workers.slice()) {
      const sq = world.getSquad(id);
      if (sq) endJob(world, st, sq, false);
    }
    st.sitePaid.delete(b.id);
    razeBuilding(world, b, true);
    return;
  }
  removeEconomyBuilding(world, st, b);
}

/** Take a building out of the world with everything the economy hangs on it. */
export function removeEconomyBuilding(world: World, st: EconState, b: Building): void {
  for (const id of b.workers.slice()) {
    const sq = world.getSquad(id);
    if (sq !== undefined) endJob(world, st, sq, false);
  }
  b.workers.length = 0;
  if (b.type === 'farm') freeSlot(world, b);
  if (BUILDINGS[b.type].solid) setFootprint(world, b, false);
  setGate(world, b, false);
  world.removeBuilding(b.id);
  st.work.delete(b.id);
  st.sitePaid.delete(b.id);
  if (b.type === 'market') st.routesDirty = true;
  if (b.state === 'done') {
    const city = world.getCity(b.city);
    if (city !== undefined) updateCityLevel(world, city);
    if (b.type === 'border_fort') rebuildTerritory(world);
    if (b.type === 'wonder') refreshBonuses(world, st);
    if (b.type === 'house') refreshPlayer(world, b.owner);
    if (BUILDINGS[b.type].borderBonus !== undefined && refreshPlayer(world, b.owner)) rebuildTerritory(world);
  }
}
