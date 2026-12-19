// Urban footprints and street reservations are shared by the mouse, command checks and AI.
import { BUILDINGS, CITY_MIN_SPACING, type BuildingTypeId } from '../../data/buildings';
import type { Cost } from '../../data/resources';
import type { Building, City } from '../types';
import type { World } from '../World';
import { rectsOverlap } from './geometry';

export const CITYFORT_TYPES: readonly BuildingTypeId[] = [
  'house', 'market', 'library', 'university', 'temple', 'forge', 'barracks', 'royal_keep',
];
export const CITYFORT_HINT = 'Select a Cityfort and choose Build (B). The town builds its own streets and walls.';
export const CITYFORT_FIELD = 43;
export const CITYFORT_LEVY = 15;
export const WALL_CREW_SECONDS = 20;
export const CITYFORT_CONSTRUCTION = 'The Cityfort builds this automatically. No citizens needed.';
export const PLAZA_MIN = 56;
export const PLAZA_REACH = 96;
export const DISTRICT_RADIUS = 52;
export const PLANNED_TYPES: readonly BuildingTypeId[] = [...CITYFORT_TYPES, 'siege_works', 'stable'];
/** The imperial curtain protects farms and resource districts as well as the planned core.
 * Standalone forts, fort pieces and map objectives never move the capital perimeter. */
export function imperialEncloses(type: BuildingTypeId): boolean {
  return BUILDINGS[type].kind === 'normal' || type === 'wonder';
}

export const isRus = (world: World, p: number): boolean => world.players[p]?.nation === 'kievan_rus';
export const isImperial = (world: World, p: number): boolean => world.players[p]?.nation === 'byzantines';
export function cityBuildMenu(world: World, city: City): boolean {
  return city.fortLayout === 'squareFort' || isRus(world, city.owner);
}
export function cityfortOrder(world: World, owner: number, type: BuildingTypeId): boolean {
  return isRus(world, owner) && CITYFORT_TYPES.includes(type);
}

/** The Cityfort supplies the entire crew, including on rebuilt and captured foundations. */
export function staffCityfortSite(world: World, b: Building): void {
  if (b.state !== 'site' || !isRus(world, b.owner)) return;
  if (BUILDINGS[b.type].kind === 'piece' || (b.city >= 0 && CITYFORT_TYPES.includes(b.type))) {
    b.municipal = 'cityfort';
  }
}

export const cityfortSite = (b: Building): boolean => b.state === 'site' && b.municipal === 'cityfort';

/** The wall levy pays the Rus town crew. It is charged once at order time, including under pause. */
export function urbanCost(world: World, owner: number, type: BuildingTypeId): Cost {
  // Keep enough stone for a first sale after opening the trading court.
  if (world.players[owner]?.nation === 'khmer' && type === 'temple') return {timber:100,stone:50};
  const price = BUILDINGS[type].cost;
  if (!cityfortOrder(world, owner, type)) return price;
  return { ...price, timber: (price.timber ?? 0) + CITYFORT_LEVY };
}

export function townSpacing(world: World, owner: number, other: number): number {
  return owner === other && isImperial(world, owner) ? PLAZA_MIN : CITY_MIN_SPACING;
}

/** A detached captured town cannot become a second expansion origin. Rebuild the component
 * on demand so that a captured plaza interrupts new construction until the city reconnects. */
export function imperialNetwork(world: World, owner: number): City[] {
  const capital = world.getCity(world.player(owner).capital);
  if (!capital || capital.owner !== owner || capital.ruined) return [];
  const linked = [capital];
  for (let i = 0; i < linked.length; ++i) {
    const head = linked[i]!;
    for (const c of world.cities) {
      if (c.owner !== owner || c.ruined || linked.includes(c)) continue;
      if ((head.x - c.x) ** 2 + (head.z - c.z) ** 2 <= PLAZA_REACH ** 2) linked.push(c);
    }
  }
  return linked;
}

export function inPlazaZone(cities: readonly City[], x: number, z: number, hall: boolean): boolean {
  if (!cities.length) return hall;
  let d2 = Infinity;
  for (const c of cities) d2 = Math.min(d2, (x - c.x) ** 2 + (z - c.z) ** 2);
  return hall ? d2 >= PLAZA_MIN ** 2 && d2 <= PLAZA_REACH ** 2 : d2 <= DISTRICT_RADIUS ** 2;
}

export function districtProblem(world: World, owner: number, type: BuildingTypeId, x: number, z: number, rot: number): string {
  const hall = type === 'town_hall';
  if (!hall && !PLANNED_TYPES.includes(type)) return '';
  const network = imperialNetwork(world, owner);
  if (!inPlazaZone(network, x, z, hall)) {
    return hall ? 'Place a City Plaza in the green band around a linked district' : 'Build within the green zone of a connected City Plaza';
  }
  // Keep an avenue between buildings, wider than the standard close-placement minimum.
  const def = BUILDINGS[type];
  for (const b of world.buildings) {
    if (b.owner === owner && (b.type === 'town_hall' || PLANNED_TYPES.includes(b.type)) &&
        rectsOverlap(x, z, def.w / 2, def.d / 2, rot, b.x, b.z, b.w / 2, b.d / 2, b.rot, 3)) {
      return 'Leave a 3 m avenue between buildings';
    }
  }
  return '';
}

export const CITY_TIERS: Partial<Record<BuildingTypeId, readonly [string, string]>> = {
  house: ['Courtyard Apartments', 'Residential Complex'],
  market: ['Covered Exchange', 'Grand Bazaar'],
  library: ['Scriptorium', 'Imperial Archives'],
  university: ['Academy', 'Imperial University'],
  temple: ['Domed Cathedral', 'Patriarchal Cathedral'],
  barracks: ['Military Quarters', 'Imperial Garrison'],
  stable: ['Cavalry Yard', 'Imperial Stables'],
  siege_works: ['Engine Works', 'Imperial Foundry'],
  forge: ['Arsenal Workshops', 'Grand Arsenal'],
};
export const CHARTERS = {
  commercial: ['Commercial', '+30 wealth per minute'],
  academic: ['Academic', 'Research 25% faster in this district'],
  housing: ['Residential', '+12 population capacity'],
  military: ['Military', 'Train units 25% faster in this district'],
  production: ['Industrial', 'Construct buildings 30% faster in this district'],
  religious: ['Religious', '+24 knowledge per minute'],
  administration: ['Administrative', '+1 to the plaza limit, once per empire'],
  entertainment: ['Entertainment', '+24 food per minute'],
} as const;

export function imperialName(b: Building): string | undefined {
  if (b.type === 'town_hall') return b.palace ? 'Imperial Palace' : 'City Plaza';
  return b.floor ? CITY_TIERS[b.type]?.[b.floor - 1] : undefined;
}
export function tierEffect(type: BuildingTypeId): string {
  if (type === 'house') return '+5 population capacity';
  if (type === 'market') return '+18 wealth per minute';
  if (type === 'temple') return '+12 knowledge per minute';
  if (type === 'library' || type === 'university' || type === 'forge') return 'Research 20% faster here';
  return 'Train units 20% faster here';
}
export const tierCost = (b: Building): Cost => b.floor
  ? { stone: 160, timber: 80, wealth: 100 }
  : { stone: 70, timber: 50, wealth: 40 };
export const tierDuration = (b: Building): number => b.floor ? 60 : 30;
export const CHARTER_COST: Cost = { stone: 80, wealth: 100 };
