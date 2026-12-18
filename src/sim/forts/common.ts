// Small shared helpers of the forts module: nations, sides, prices and the wall style a player builds.

import { eraOfAge } from '../../data/ages';
import { BATTERY_SPACING, FORT_STYLES, towerWeaponAtAge, type FortLayout, type FortStyle, type TowerWeapon } from '../../data/forts';
import type { NationId } from '../../data/nations';
import type { PlayerInfo } from '../../data/players';
import { RESOURCE_NAMES, RESOURCES, type Cost, type Resource } from '../../data/resources';
import type { City, PlayerState } from '../types';
import type { World } from '../World';

function infoOf(world: World, player: number): PlayerInfo | undefined {
  const p = world.players[player];
  return p !== undefined && p.id === player ? p : world.players.find((q) => q.id === player);
}

/** Nation of a player. */
export function nationOf(world: World, player: number): NationId {
  return infoOf(world, player)?.nation ?? 'japan';
}

export function isPalace(world: World, city: City, layout: FortLayout): boolean {
  return layout === 'renkaku' && city.capital && nationOf(world, city.owner) === 'japan';
}

/** Lobby team of a player, or a team of its own. */
function teamOf(world: World, player: number): number {
  const t = (infoOf(world, player) as { team?: unknown } | undefined)?.team;
  return typeof t === 'number' && Number.isFinite(t) ? t : -1 - player;
}

/** True when both are players and not on the same side (GDD 13.1). */
export function hostile(world: World, a: number, b: number): boolean {
  return a >= 0 && b >= 0 && a !== b && teamOf(world, a) !== teamOf(world, b);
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

/** The first resource the player lacks for `cost`, or null. */
export function lacking(ps: PlayerState, cost: Cost): Resource | null {
  for (const r of RESOURCES) {
    const c = cost[r];
    if (c !== undefined && c > 0 && ps.resources[r] + 1e-9 < c) return r;
  }
  return null;
}

export const notEnough = (r: Resource): string => `Not enough ${RESOURCE_NAMES[r]}`;

export function payCost(ps: PlayerState, cost: Cost): void {
  for (const r of RESOURCES) {
    const c = cost[r];
    if (c !== undefined) ps.resources[r] = Math.max(0, ps.resources[r] - c);
  }
}

/** A short refusal for the UI. */
export function refuse(world: World, owner: number, reason: string): void {
  world.events.push({ kind: 'refused', owner, reason }, world.tick);
}

/** True when `p` names a player of this world. */
export const validPlayer = (world: World, p: number): boolean => Number.isInteger(p) && p >= 0 && p < world.playerStates.length;
