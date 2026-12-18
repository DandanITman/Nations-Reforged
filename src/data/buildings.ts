// Building types (GDD sections 6 and 7). Every nation has the same types; the look changes by nation and era.
// Build time is in worker-seconds: one citizen takes `buildTime` seconds, two take half.

import type { NationId } from './nations';
import type { Cost, Resource } from './resources';
import type { UnitLine } from './units';

export type BuildingTypeId =
  | 'town_hall'
  | 'farm'
  | 'woodcutter'
  | 'mine'
  | 'market'
  | 'library'
  | 'university'
  | 'barracks'
  | 'stable'
  | 'siege_works'
  | 'temple'
  // Milestone 4: wall pieces (placed by Fortify, sized per piece) and standalone forts (GDD 8.7).
  | 'wall'
  | 'gate'
  | 'tower'
  | 'watch_fort'
  | 'border_fort'
  | 'supply_fort'
  | 'siege_fort'
  | 'river_fort'
  // Milestone 7: wonders (one type; Building.variant names the wonder) and map sites placed by the map.
  | 'wonder'
  | 'signal_tower'
  | 'landmark'
  | 'dam'
  // Play-test round 3: a castle ditch piece (dug by Dig ditch round a wall ring, sized per piece; data/forts DITCH).
  | 'drawbridge'
  | 'ditch'
  // Play-test round 5: a general's siege camp (sim/camps, data/camps SIEGE_CAMP); pitched by the general's skill.
  | 'siege_camp'
  // Play-test round 6: a small house; each finished one raises the population cap (HOUSE_POP, HOUSES_PER_LEVEL).
  | 'house'
  // Play-test round 10b: the Forge, a research site for unit gear (data/techs.ts FORGE_TECHS; names in data/forge.ts).
  | 'forge'
  // Play-test round 10b: the nations' signature buildings (data/signatures.ts; BuildingDef.nation).
  | 'royal_keep'
  | 'castra'
  | 'relay_station'
  | 'royal_stables';

/**
 * 'normal': a city building (counts toward the city level). 'piece': a wall segment, gate or tower of a
 * city's ring; its size, cost, build time and integrity come from the Fortify plan and are kept on the
 * Building. 'fort': a standalone fort (GDD 8.7); it does not count toward a city level. 'wonder': a
 * wonder (Building.variant is its WonderDef id; size, cost and build time come from the WonderDef).
 * 'site': an objective placed by the map (signal tower, landmark, dam); never built by players.
 * 'earthwork': a castle ditch piece (play-test round 3): placed by Dig ditch, sized per piece like a wall
 * piece; not a structure siege fire picks, filled (not burned) by enemy foot.
 * 'camp': a general's siege camp (play-test round 5): pitched by the Siege Camp skill, never built by
 * citizens or shown in a build menu; burns as wood.
 */
export type BuildingKind = 'normal' | 'piece' | 'fort' | 'wonder' | 'site' | 'earthwork' | 'camp' | 'bridge';

/** Unit roles a building can train, beyond military lines. */
export type CivilRole = 'citizen' | 'caravan' | 'merchant' | 'scholar' | 'supply' | 'scout' | 'priest';

/** What a building must be placed on or near. */
export type SiteNeed = 'none' | 'forest' | 'stone' | 'metal';

export interface BuildingDef {
  id: BuildingTypeId;
  name: string;
  cost: Cost;
  /** Worker-seconds to build. */
  buildTime: number;
  /** Footprint in meters (x by z before rotation). */
  w: number;
  d: number;
  /** Blocks movement (farms are open fields). */
  solid: boolean;
  /** Earliest age. */
  minAge: number;
  /** Resource gathered here, and how many citizens can work it. */
  gathers: Resource | null;
  workers: number;
  need: SiteNeed;
  /** Military lines and civil roles trained here. */
  trainsLines: readonly UnitLine[];
  trainsRoles: readonly CivilRole[];
  /** Researches here: its own techs (data/techs.ts TechDef.at). The Town Hall researches the next age without it (play-test round 10). */
  research: boolean;
  /** Most of this building per city (0 = no limit). Farms are limited by the city's farm slots instead. */
  perCity: number;
  /** Structure points for sieges (milestone 4). Pieces take theirs from the wall style. */
  integrity: number;
  kind: BuildingKind;
  /** Play-test round 10b: only this nation builds it, at most one per player (a signature building, data/signatures.ts). */
  nation?: NationId;
  /** Play-test round 13: metres a finished one adds to the territory radius of the city it stands in. */
  borderBonus?: number;
}

const b = (d: BuildingDef): BuildingDef => d;

export const BUILDINGS: Record<BuildingTypeId, BuildingDef> = {
  town_hall: b({ id: 'town_hall', name: 'Town Hall', cost: { timber: 250, stone: 150, wealth: 100 }, buildTime: 120, w: 12, d: 12, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: ['citizen', 'scout'], research: false, perCity: 1, integrity: 3000, kind: 'normal' }),
  farm: b({ id: 'farm', name: 'Farm', cost: { timber: 60 }, buildTime: 30, w: 14, d: 14, solid: false, minAge: 1, gathers: 'food', workers: 2, need: 'none', trainsLines: [], trainsRoles: [], research: true, perCity: 0, integrity: 300, kind: 'normal' }),
  woodcutter: b({ id: 'woodcutter', name: 'Woodcutter Camp', cost: { timber: 50 }, buildTime: 30, w: 6, d: 6, solid: true, minAge: 1, gathers: 'timber', workers: 6, need: 'forest', trainsLines: [], trainsRoles: [], research: true, perCity: 0, integrity: 500, kind: 'normal' }),
  mine: b({ id: 'mine', name: 'Mine', cost: { timber: 75 }, buildTime: 40, w: 7, d: 7, solid: true, minAge: 1, gathers: 'stone', workers: 6, need: 'stone', trainsLines: [], trainsRoles: [], research: true, perCity: 0, integrity: 600, kind: 'normal' }),
  market: b({ id: 'market', name: 'Market', cost: { timber: 150 }, buildTime: 60, w: 10, d: 10, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: ['caravan', 'merchant', 'supply'], research: false, perCity: 1, integrity: 1200, kind: 'normal' }),
  library: b({ id: 'library', name: 'Library', cost: { timber: 120, stone: 60 }, buildTime: 60, w: 9, d: 9, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: true, perCity: 1, integrity: 1200, kind: 'normal' }),
  university: b({ id: 'university', name: 'University', cost: { timber: 150, stone: 100, wealth: 100 }, buildTime: 80, w: 10, d: 10, solid: true, minAge: 2, gathers: 'knowledge', workers: 7, need: 'none', trainsLines: [], trainsRoles: ['scholar'], research: false, perCity: 1, integrity: 1400, kind: 'normal', borderBonus: 10 }),
  barracks: b({ id: 'barracks', name: 'Barracks', cost: { timber: 150 }, buildTime: 60, w: 11, d: 9, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: ['spear', 'shock', 'archers', 'gunpowder'], trainsRoles: [], research: true, perCity: 0, integrity: 1500, kind: 'normal' }),
  stable: b({ id: 'stable', name: 'Stable', cost: { timber: 175, wealth: 50 }, buildTime: 70, w: 12, d: 9, solid: true, minAge: 2, gathers: null, workers: 0, need: 'none', trainsLines: ['lightCav', 'heavyCav'], trainsRoles: [], research: true, perCity: 0, integrity: 1500, kind: 'normal' }),
  siege_works: b({ id: 'siege_works', name: 'Siege Works', cost: { timber: 200, metal: 50 }, buildTime: 80, w: 12, d: 10, solid: true, minAge: 2, gathers: null, workers: 0, need: 'none', trainsLines: ['siege', 'artillery'], trainsRoles: [], research: true, perCity: 0, integrity: 1500, kind: 'normal' }),
  temple: b({ id: 'temple', name: 'Temple', cost: { timber: 120, stone: 120 }, buildTime: 70, w: 9, d: 9, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: ['priest'], research: true, perCity: 1, integrity: 1300, kind: 'normal', borderBonus: 20 }),
  // Pieces: w and d here are the nominal size; each piece keeps its own (Building.w and Building.d).
  wall: b({ id: 'wall', name: 'Wall', cost: {}, buildTime: 0, w: 10, d: 2, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 0, kind: 'piece' }),
  // A gate does not block its owner: its cells are open to the owner and closed to everyone else (TECH 23.3).
  gate: b({ id: 'gate', name: 'Gate', cost: {}, buildTime: 0, w: 6, d: 4, solid: false, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 0, kind: 'piece' }),
  tower: b({ id: 'tower', name: 'Tower', cost: {}, buildTime: 0, w: 5, d: 5, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 0, kind: 'piece' }),
  watch_fort: b({ id: 'watch_fort', name: 'Watch Fort', cost: { timber: 120, stone: 40 }, buildTime: 60, w: 6, d: 6, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 1000, kind: 'fort' }),
  border_fort: b({ id: 'border_fort', name: 'Border Fort', cost: { timber: 200, stone: 150 }, buildTime: 120, w: 12, d: 12, solid: true, minAge: 2, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 3000, kind: 'fort' }),
  supply_fort: b({ id: 'supply_fort', name: 'Supply Fort', cost: { timber: 150, stone: 50, wealth: 50 }, buildTime: 80, w: 10, d: 10, solid: true, minAge: 2, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: ['supply'], research: false, perCity: 0, integrity: 1500, kind: 'fort' }),
  siege_fort: b({ id: 'siege_fort', name: 'Siege Fort', cost: { timber: 250, stone: 50 }, buildTime: 100, w: 14, d: 14, solid: true, minAge: 3, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 2000, kind: 'fort' }),
  wonder: b({ id: 'wonder', name: 'Wonder', cost: {}, buildTime: 0, w: 20, d: 20, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 1, integrity: 0, kind: 'wonder', borderBonus: 30 }),
  signal_tower: b({ id: 'signal_tower', name: 'Signal Tower', cost: {}, buildTime: 1, w: 6, d: 6, solid: true, minAge: 99, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 2500, kind: 'site' }),
  landmark: b({ id: 'landmark', name: 'Evolving Landmark', cost: {}, buildTime: 1, w: 14, d: 14, solid: true, minAge: 99, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 6000, kind: 'site' }),
  dam: b({ id: 'dam', name: 'Dam', cost: {}, buildTime: 1, w: 40, d: 8, solid: true, minAge: 99, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 4000, kind: 'site' }),
  // A ditch piece does not block: its cells slow foot and close to mounts and wheels (sim/forts/ditch.ts).
  drawbridge: b({ id: 'drawbridge', name: 'Drawbridge', cost: { timber: 20 }, buildTime: 14, w: 8, d: 7, solid: false, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 420, kind: 'bridge' }),
  ditch: b({ id: 'ditch', name: 'Ditch', cost: {}, buildTime: 0, w: 10, d: 4, solid: false, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 0, kind: 'earthwork' }),
  river_fort: b({ id: 'river_fort', name: 'River Fort', cost: { timber: 150, stone: 200 }, buildTime: 110, w: 10, d: 10, solid: true, minAge: 2, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 2500, kind: 'fort' }),
  // Play-test round 5: the Siege Camp skill pays for it and pitches it in buildTime seconds (data/camps SIEGE_CAMP).
  siege_camp: b({ id: 'siege_camp', name: 'Siege Camp', cost: {}, buildTime: 15, w: 14, d: 14, solid: false, minAge: 99, gathers: null, workers: 0, need: 'none', trainsLines: ['siege'], trainsRoles: [], research: false, perCity: 0, integrity: 400, kind: 'camp' }),
  // Play-test round 6: +HOUSE_POP population cap when finished, up to HOUSES_PER_LEVEL a city. It never counts
  // toward the city level (sim/cities cityLevelFor), so cheap houses do not level a city.
  house: b({ id: 'house', name: 'House', cost: { timber: 40 }, buildTime: 20, w: 5, d: 4, solid: true, minAge: 1, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 0, integrity: 400, kind: 'normal' }),
  // Play-test round 10b: weapon, armour and gear upgrades for the whole nation (data/forge.ts). Its name is the nation's (FORGE_NAMES).
  forge: b({ id: 'forge', name: 'Forge', cost: { timber: 150, stone: 50 }, buildTime: 50, w: 9, d: 8, solid: true, minAge: 2, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: true, perCity: 1, integrity: 1200, kind: 'normal' }),
  // Play-test round 10b: signature buildings, one per player, each for its own nation (data/signatures.ts, sim/signature).
  royal_keep: b({ id: 'royal_keep', name: 'Royal Keep', cost: { timber: 200, stone: 400, wealth: 150 }, buildTime: 150, w: 14, d: 14, solid: true, minAge: 3, gathers: null, workers: 0, need: 'none', trainsLines: [], trainsRoles: [], research: false, perCity: 1, integrity: 4500, kind: 'normal', nation: 'england' }),
  castra: b({ id: 'castra', name: 'Castra Praetoria', cost: { timber: 300, stone: 200, wealth: 150 }, buildTime: 120, w: 16, d: 14, solid: true, minAge: 3, gathers: null, workers: 0, need: 'none', trainsLines: ['spear', 'shock', 'archers', 'gunpowder'], trainsRoles: [], research: false, perCity: 1, integrity: 3000, kind: 'normal', nation: 'rome' }),
  relay_station: b({ id: 'relay_station', name: 'Hayauma Relay Station', cost: { timber: 300, stone: 100, wealth: 200 }, buildTime: 100, w: 14, d: 12, solid: true, minAge: 3, gathers: null, workers: 0, need: 'none', trainsLines: ['lightCav'], trainsRoles: ['scout'], research: false, perCity: 1, integrity: 2200, kind: 'normal', nation: 'japan' }),
  royal_stables: b({ id: 'royal_stables', name: 'Pi-Ramesses Royal Stables', cost: { timber: 250, stone: 150, wealth: 200 }, buildTime: 110, w: 16, d: 14, solid: true, minAge: 3, gathers: null, workers: 0, need: 'none', trainsLines: ['lightCav', 'heavyCav'], trainsRoles: [], research: false, perCity: 1, integrity: 2500, kind: 'normal', nation: 'egypt' }),
};

/** Farm slots per city by city level 1 to 5 (Auto Farms fills these). */
export const FARMS_PER_LEVEL: readonly number[] = [0, 4, 5, 6, 7, 8];

/** Territory radius of a city by level (m). */
export const TERRITORY_RADIUS: readonly number[] = [0, 70, 80, 90, 100, 110];

/** Base population capacity a city contributes before housing and other bonuses. */
export const POP_PER_CITY_LEVEL: readonly number[] = [0, 30, 40, 50, 60, 70];

/** Population cap each finished House adds (play-test round 6). */
export const HOUSE_POP = 5;
export const houseCapacity = (nation?: NationId): number => nation === 'chinese' ? 16 : HOUSE_POP;
/** Most houses a city takes by level 1 to 5 (sites count); only these many add to the cap. */
export const HOUSES_PER_LEVEL: readonly number[] = [0, 4, 5, 6, 8, 10];

/** New cities must be at least this far from any other city (m). Play-test round 13: 120 (was 140). */
export const CITY_MIN_SPACING = 120;

/**
 * Play-test round 13 (Rise of Nations borders): a new Town Hall's centre lies inside its player's own land
 * (city or border fort land) or at most this far past its edge (m). A player with no land founds anywhere.
 */
export const FOUND_REACH = 60;

/** Play-test round 13: a city always holds its own ground this near its centre (m), however far a rival's border pushes. */
export const CITY_CORE = 40;

/** The first Town Hall a player founds (after the capital) skips these parts of its cost. */
export const FIRST_HALL_FREE: readonly Resource[] = ['wealth'];

/** All worker panels and the simulation use the same upgraded capacity. */
export function gatherLimit(b: {type: BuildingTypeId; gardenSections?: number; service?:string}):number {
  if (b.service==='in_sun' && b.type==='temple') return 3;
  return b.gardenSections ? 2 * b.gardenSections : BUILDINGS[b.type].workers;
}
