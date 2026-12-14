// What castle upgrades (play-test round 5, data/castle.ts) each piece or fort has, and the one running
// on it: kept per world beside it, in a WeakMap (not saved: saves replay the commands that bought them).
// Only data imports, so combat (mounted fire, iron gates burning slower) can read it without a cycle.

import { HOARD_INTEGRITY, IRON_INTEGRITY, type MountId, type PieceUpgradeId } from '../../data/castle';
import type { Building } from '../types';
import type { World } from '../World';

export interface PieceUpgrades {
  b: Building;
  /** Owner when last seen: a piece that changes hands drops the upgrade it was building. */
  owner: number;
  mount: MountId | null;
  hoardings: boolean;
  iron: boolean;
  /** Watch Fort (play-test round 10): it shoots arrows, and they are flaming. */
  slits: boolean;
  fireArrows: boolean;
  /** The upgrade being built and its seconds left of `total`, or null. */
  job: PieceUpgradeId | null;
  left: number;
  total: number;
  // ---- Mounted engine fire, or a Watch Fort's arrows (combat/structureFire.ts) ----
  shotT: number;
  scanT: number;
  /** Target squad id, or -1. */
  target: number;
  misses: number;
}

export interface UpgradeState {
  byId: Map<number, PieceUpgrades>;
  /** The same records in the order they were made (a fixed order for replays). */
  list: PieceUpgrades[];
}

const states = new WeakMap<World, UpgradeState>();

export function upgradesOf(world: World): UpgradeState {
  let st = states.get(world);
  if (st === undefined) {
    st = { byId: new Map(), list: [] };
    states.set(world, st);
  }
  return st;
}

/** Every record in a fixed order, without making the state (render reads it; do not change). */
export function upgradeList(world: World): readonly PieceUpgrades[] {
  return states.get(world)?.list ?? EMPTY;
}
const EMPTY: readonly PieceUpgrades[] = [];

/** The upgrades of building `b`, or undefined when it has none and builds none. Pure read. */
export function pieceUpgrades(world: World, b: Building): PieceUpgrades | undefined {
  const u = states.get(world)?.byId.get(b.id);
  return u !== undefined && u.b === b ? u : undefined;
}

/** The mounted engine on `b`, or null. Pure read (render, UI). */
export function mountOf(world: World, b: Building): MountId | null {
  return pieceUpgrades(world, b)?.mount ?? null;
}

/** Iron-bound gates, by building (torches read it with no world at hand). */
const iron = new WeakSet<Building>();

/** True when `b` is an iron-bound gate (it burns slower). */
export function ironBound(b: Building): boolean {
  return b.type === 'gate' && iron.has(b);
}

/** Mark `b` iron-bound or not (upgrades.ts keeps it in step with PieceUpgrades.iron). */
export function setIronBound(b: Building, on: boolean): void {
  if (on) iron.add(b);
  else iron.delete(b);
}

/** Integrity multiplier of `b`'s upgrades (hoardings, an iron-bound gate) over its style's integrity. */
export function integrityMul(world: World, b: Building): number {
  const u = pieceUpgrades(world, b);
  if (u === undefined) return 1;
  return (u.hoardings ? 1 + HOARD_INTEGRITY : 1) * (u.iron && b.type === 'gate' ? 1 + IRON_INTEGRITY : 1);
}
