// Small shared helpers of the forts module: nations, sides, prices and the wall style a player builds.

import { eraOfAge } from '../../data/ages';
import { BATTERY_SPACING, FORT_STYLES, towerWeaponAtAge, type FortLayout, type FortStyle, type TowerWeapon } from '../../data/forts';
import type { NationId } from '../../data/nations';
import { RESOURCES, type Cost } from '../../data/resources';
import type { City } from '../types';
import type { World } from '../World';

/** Nation of a player. */
export function nationOf(world: World, player: number): NationId {
  return world.players.find((p) => p.id === player)?.nation ?? 'japan';
}

export function isPalace(world: World, city: City, layout: FortLayout): boolean {
  return layout === 'renkaku' && city.capital && nationOf(world, city.owner) === 'japan';
}

/** Art era a player builds in and its wall style (FORT_STYLES[nation][era - 1]). */
export function styleOf(world: World, player: number): { era: number; style: FortStyle } {
  const age = world.player(player).age;
  const era = Math.max(1, Math.min(4, eraOfAge(age)));
  const style = FORT_STYLES[nationOf(world, player)][era - 1]!;
  const towerWeapon = towerWeaponAtAge(style.towerWeapon, age);
  return { era, style: towerWeapon === style.towerWeapon ? style : { ...style, towerWeapon } };
}

/** Allocate batteries once, in ring order. Neighbouring towers retain their gun crews.
 * Keep the choice on the piece so destroying a battery never arms another tower. */
export function assignTowerWeapon(style: FortStyle, tower: { x: number; z: number }, batteries: { x: number; z: number }[]): TowerWeapon {
  if (style.towerWeapon !== 'cannon') return style.towerWeapon;
  for (const p of batteries) {
    if (Math.hypot(p.x - tower.x, p.z - tower.z) < BATTERY_SPACING) return 'guns';
  }
  batteries.push(tower);
  return 'cannon';
}

/** a + b x k, per resource. */
export function addCost(a: Cost, b: Cost, k = 1): Cost {
  const out: Cost = { ...a };
  for (const r of RESOURCES) {
    const v = b[r];
    if (v !== undefined && v !== 0) out[r] = (out[r] ?? 0) + v * k;
  }
  return out;
}

/** Cost rounded to whole units (zero entries dropped). */
export function roundCost(c: Cost): Cost {
  const out: Cost = {};
  for (const r of RESOURCES) {
    const v = c[r];
    if (v !== undefined && Math.round(v) > 0) out[r] = Math.round(v);
  }
  return out;
}

/** True when `p` names a player of this world. */
export const validPlayer = (world: World, p: number): boolean => Number.isInteger(p) && p >= 0 && p < world.playerStates.length;
