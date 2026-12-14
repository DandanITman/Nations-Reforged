// Play-test round 13 (Rise of Nations borders): what sets a city's territory radius. The level's base
// (TERRITORY_RADIUS), every age past the first (AgeDef.borderBonus, all cities), research
// (TechDef.borderBonus: Administration, Nation State, Theocracy; all cities) and the finished buildings
// that stand in the city (BuildingDef.borderBonus: Temple, University, a Wonder). The economy keeps
// City.radius equal to cityBorderRadius (sim/economy/players.ts refreshPlayer).

import { ageBorderBonus } from '../../data/ages';
import { BUILDINGS, TERRITORY_RADIUS } from '../../data/buildings';
import { getTech } from '../../data/techs';
import { getWonder } from '../../data/wonders';
import type { Building, City } from '../types';
import type { World } from '../World';

/** One line of a city's border radius for the UI: where it comes from and how many metres. */
export interface BorderSource {
  label: string;
  m: number;
}

/** Territory radius every city of a player gains from its research (m). */
export function techBorderBonus(techs: readonly string[]): number {
  let m = 0;
  for (let i = 0; i < techs.length; i++) m += getTech(techs[i]!)?.borderBonus ?? 0;
  return m;
}

/** Metres a building adds to its city's radius: its type's borderBonus once finished, else 0. */
export function buildingBorderBonus(b: Building): number {
  if (b.state !== 'done') return 0;
  return BUILDINGS[b.type]?.borderBonus ?? 0;
}

/** Metres the finished buildings standing in `city` add to its radius. */
export function cityBuildingBorder(world: World, city: City): number {
  let m = 0;
  const list = world.buildings;
  for (let k = 0; k < list.length; k++) {
    const b = list[k]!;
    if (b.city === city.id) m += buildingBorderBonus(b);
  }
  return m;
}

/** Base radius of a city level (1 to 5). */
const baseRadius = (level: number): number => TERRITORY_RADIUS[Math.max(1, Math.min(5, level))] ?? 0;

/** A city's territory radius from every source (0 when ruined). */
export function cityBorderRadius(world: World, city: City): number {
  if (city.ruined) return 0;
  const ps = world.playerStates[city.owner];
  const age = ps !== undefined ? ageBorderBonus(ps.age) : 0;
  const tech = ps !== undefined ? techBorderBonus(ps.techs) : 0;
  return baseRadius(city.level) + age + tech + cityBuildingBorder(world, city);
}

/** The sources of a city's radius, for the city panel: the level first, then ages, research and buildings. */
export function borderSources(world: World, city: City): BorderSource[] {
  const out: BorderSource[] = [{ label: `City level ${Math.max(1, Math.min(5, city.level))}`, m: baseRadius(city.level) }];
  if (city.ruined) return out;
  const ps = world.playerStates[city.owner];
  if (ps !== undefined) {
    const age = ageBorderBonus(ps.age);
    if (age > 0) out.push({ label: 'Ages', m: age });
    for (const id of ps.techs) {
      const t = getTech(id);
      if (t?.borderBonus) out.push({ label: t.name, m: t.borderBonus });
    }
  }
  for (const b of world.buildings) {
    if (b.city !== city.id) continue;
    const m = buildingBorderBonus(b);
    if (m <= 0) continue;
    const label = b.type === 'wonder' ? (getWonder(b.variant ?? '')?.name ?? BUILDINGS.wonder.name) : BUILDINGS[b.type].name;
    out.push({ label, m });
  }
  return out;
}

/**
 * A building's share of its owner's border signature (order free: the shares are summed). 0 for a
 * building that pushes no border.
 */
export function borderKey(b: Building): number {
  const m = buildingBorderBonus(b);
  if (m <= 0) return 0;
  return Math.imul(b.city + 2, 0x9e3779b1) ^ Math.imul(m, 0x10001);
}

/** The part of the border signature that the player's age gives. */
export const ageKey = (age: number): number => Math.imul(age + 1, 0x85ebca6b);

/**
 * What decides the player's city radii beyond research and levels: its age and its finished border
 * buildings by city. The economy refreshes the player when this changes (built, razed, captured, age-up).
 */
export function borderSignature(world: World, player: number): number {
  let h = ageKey(world.playerStates[player]?.age ?? 1);
  const list = world.buildings;
  for (let k = 0; k < list.length; k++) {
    const b = list[k]!;
    if (b.owner === player) h = (h + borderKey(b)) | 0;
  }
  return h;
}
