// Cities from the economy's side (docs/TECH.md section 22.2): founding a city when a Town Hall
// outside every city is finished, city levels from finished buildings (each level unlocks more
// farm slots), and which own city or farm slot a spot belongs to. Territory, slot plans, levels,
// regions and names come from sim/cities.

import { BUILDINGS, FARMS_PER_LEVEL, FIRST_HALL_FREE } from '../../data/buildings';
import { isImperial, isRus } from '../cities/urban';
import type { Cost } from '../../data/resources';
import type { NationId } from '../../data/nations';
import { cityLevelFor, nextCityName, planFarmSlots, regionAt } from '../cities';
import { cityDefaults } from '../structures';
import type { Building, City, FarmSlot } from '../types';
import type { World } from '../World';
import { isNeutral, rebuildTerritory, refreshPlayer } from './players';
import { removeEconomyBuilding } from './construction';
import type { EconState } from './state';

/**
 * Found a city around a finished Town Hall (the player's first city is the capital; the neutral
 * side's city-states never are). `nation` picks the name list (a city-state's flavour).
 */
export function foundCity(world: World, st: EconState, th: Building, quiet = false, nation?: NationId): City {
  const owner = th.owner;
  const ps = world.player(owner);
  const neutral = isNeutral(world, owner);
  const city: City = {
    id: world.newCityId(),
    owner,
    name: nextCityName(world, owner, nation),
    x: th.x,
    z: th.z,
    level: 1,
    capital: ps.capital === -1 && !neutral,
    radius: 0,
    townHall: th.id,
    region: regionAt(world.map, th.x, th.z),
    farmSlots: [],
    founded: world.time,
    ...cityDefaults(),
  };
  world.addCity(city);
  th.city = city.id;
  if (isImperial(world, owner) && city.capital) th.palace = true;
  if (isRus(world, owner) && !neutral) city.survey = true;
  if (city.capital) ps.capital = city.id;
  // Only Town Halls the player finished count (not cities laid out at the start, not captures).
  else if (!neutral && !quiet) ps.citiesFounded++;
  refreshPlayer(world, owner);
  rebuildTerritory(world);
  city.farmSlots = planFarmSlots(world, city);
  const level = clampLevel(cityLevelFor(world, city));
  if (level !== city.level) setLevel(world, city, level);
  st.routesDirty = true;
  if (!quiet) world.events.push({ kind: 'cityFounded', city: city.id, owner }, world.tick);
  return city;
}

/**
 * True while the player's next Town Hall skips FIRST_HALL_FREE: they have founded no city yet (beyond
 * the capital) and have no Town Hall site waiting outside every city. A cancelled or razed free site
 * leaves the hall free.
 */
export function firstHallFree(world: World, player: number): boolean {
  const ps = world.playerStates[player];
  if (ps === undefined || ps.citiesFounded !== 0 || isNeutral(world, player)) return false;
  for (const b of world.buildings) {
    if (b.owner === player && b.type === 'town_hall' && b.state === 'site' && b.city === -1) return false;
  }
  return true;
}

/** What the player's next Town Hall costs: the full price, without FIRST_HALL_FREE while firstHallFree. */
export function hallCost(world: World, player: number): Cost {
  const full = BUILDINGS.town_hall.cost;
  if (!firstHallFree(world, player)) return full;
  const out: Cost = { ...full };
  for (const r of FIRST_HALL_FREE) delete out[r];
  return out;
}

const clampLevel = (l: number): number => Math.max(1, Math.min(5, Math.round(l)));

function setLevel(world: World, city: City, level: number): void {
  city.level = level;
  refreshPlayer(world, city.owner);
  rebuildTerritory(world);
  // Farm slots are planned for every level (the level unlocks the first ones); planning again keeps
  // the slots that carry a farm and fits the rest around the new territory.
  city.farmSlots = planFarmSlots(world, city);
}

/**
 * Recount a city's level from its finished buildings; event `cityLevel` when it changed (none when
 * `quiet`, for cities laid out at the start). Ruins keep theirs.
 */
export function updateCityLevel(world: World, city: City, quiet = false): void {
  if (city.ruined || city.migration) return;
  const level = clampLevel(cityLevelFor(world, city));
  if (level === city.level) return;
  setLevel(world, city, level);
  if (!quiet) world.events.push({ kind: 'cityLevel', city: city.id, owner: city.owner, level }, world.tick);
}

/** The own city whose territory holds (x, z), or undefined. */
export function cityAt(world: World, owner: number, x: number, z: number): City | undefined {
  const c = world.getCity(world.territory.cityAt(x, z));
  return c !== undefined && c.owner === owner ? c : undefined;
}

/** The free, unlocked farm slot of one of `owner`'s cities nearest (x, z) within `reach` meters. */
export function freeSlotNear(world: World, owner: number, x: number, z: number, reach: number): { city: City; slot: FarmSlot } | undefined {
  let best: { city: City; slot: FarmSlot } | undefined;
  let bestD = reach * reach;
  for (const city of world.cities) {
    if (city.owner !== owner || city.ruined) continue;
    const open = Math.min(city.farmSlots.length, FARMS_PER_LEVEL[city.level] ?? 0);
    for (let i = 0; i < open; i++) {
      const s = city.farmSlots[i]!;
      if (s.building !== -1 && world.getBuilding(s.building) !== undefined) continue;
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = { city, slot: s };
      }
    }
  }
  return best;
}

/** Recheck every city level of a player (catches buildings lost to other systems). */
export function checkCityLevels(world: World, player: number): void {
  for (const c of world.cities) if (c.owner === player && !c.ruined) updateCityLevel(world, c);
}

/**
 * The dam broke (TECH 26.2): farms whose field `wet` reports flooded are taken away and their slots
 * freed, and every city that had a slot under the water plans its farm slots again (the new ones
 * keep off the water). Returns how many farms were lost.
 */
export function floodFarms(world: World, st: EconState, wet: (x: number, z: number, rot: number) => boolean): number {
  let lost = 0;
  for (const city of world.cities) {
    let touched = false;
    for (const s of city.farmSlots) {
      if (!wet(s.x, s.z, s.rot)) continue;
      touched = true;
      const b = s.building !== -1 ? world.getBuilding(s.building) : undefined;
      if (b !== undefined) {
        removeEconomyBuilding(world, st, b);
        lost++;
      }
      s.building = -1;
    }
    if (!touched || city.ruined) continue;
    // Planning again keeps the slots with farms and fits the rest around the new water.
    city.farmSlots = city.farmSlots.filter((s) => s.building !== -1 || !wet(s.x, s.z, s.rot));
    city.farmSlots = planFarmSlots(world, city);
  }
  return lost;
}
