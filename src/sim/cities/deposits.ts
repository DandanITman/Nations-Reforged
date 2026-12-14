// Read-only deposit queries for the render and the UI (play-test round 1, TECH 32): which deposits show,
// the deposit under a point, the mine on a deposit and whose mine a viewer may see (fog of war), and
// a spot for a mine beside a deposit (play-test round 5).
// No sim state and no allocation.

import { LAST_AGE } from '../../data/ages';
import type { Deposit, MapData } from '../map/types';
import type { Building } from '../types';
import type { World } from '../World';
import { checkPlacementOffFields, mineDepositAt } from './placement';
import { hostile } from './sides';

/** First age with oil (Industrial). Oil deposits stay hidden while the game cannot reach it. */
export const OIL_FIRST_AGE = 6;

/** True when the deposit is drawn and named at all: every stone, metal and gold deposit, oil from its age. */
export function depositShown(d: Deposit): boolean {
  return d.kind !== 'oil' || LAST_AGE >= OIL_FIRST_AGE;
}

/** Index in map.deposits of the nearest shown deposit whose outcrop, grown by `pad` m, holds (x, z). -1 when none. */
export function depositIndexAt(map: MapData, x: number, z: number, pad = 2): number {
  const list = map.deposits;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const d = list[i]!;
    if (!depositShown(d)) continue;
    const dx = d.x - x;
    const dz = d.z - z;
    const dist2 = dx * dx + dz * dz;
    const r = d.radius + pad;
    if (dist2 <= r * r && dist2 < bestD) {
      best = i;
      bestD = dist2;
    }
  }
  return best;
}

/** Index in map.deposits of the deposit a mine at (x, z) works, or -1. */
export function mineDepositIndex(map: MapData, x: number, z: number): number {
  const d = mineDepositAt(map, x, z);
  return d === null ? -1 : map.deposits.indexOf(d);
}

/** The mine (a site or finished, not razed) on deposit `index`, or null. */
export function mineOn(world: World, index: number): Building | null {
  const list = world.buildings;
  for (let k = 0; k < list.length; k++) {
    const b = list[k]!;
    if (b.type !== 'mine' || b.state === 'razed') continue;
    if (mineDepositIndex(world.map, b.x, b.z) === index) return b;
  }
  return null;
}

/** True when `viewer` may see the building: its own, an ally's, or a hostile one in sight (or as last seen). */
export function buildingSeenBy(world: World, viewer: number, b: Building): boolean {
  if (viewer < 0 || b.owner === viewer || !hostile(world, viewer, b.owner)) return true;
  return !b.concealed && world.vision.buildingSeen(viewer, b);
}

/** Owner of the mine on deposit `index` as `viewer` may see it (a negative viewer sees all), or -1. */
export function seenMineOwner(world: World, viewer: number, index: number): number {
  const b = mineOn(world, index);
  return b !== null && buildingSeenBy(world, viewer, b) ? b.owner : -1;
}

/** Fill `out` (one slot per deposit) with seenMineOwner for every deposit in one pass over the buildings. */
export function fillSeenMineOwners(world: World, viewer: number, out: Int16Array): void {
  out.fill(-1);
  const list = world.buildings;
  for (let k = 0; k < list.length; k++) {
    const b = list[k]!;
    if (b.type !== 'mine' || b.state === 'razed') continue;
    const i = mineDepositIndex(world.map, b.x, b.z);
    if (i < 0 || i >= out.length || out[i]! >= 0) continue;
    if (buildingSeenBy(world, viewer, b)) out[i] = b.owner;
  }
}

/** Rings (m outside the outcrop) and points per ring mineSpotBeside tries. */
const BESIDE_RINGS = [5, 7.5, 10];
const BESIDE_ANGLES = 16;

/**
 * A spot where `owner` may place a mine beside deposit `d` (play-test round 5: a mine stands next to
 * its deposit, not on it), into `out` with its facing: the first that fits on rings just outside the
 * outcrop, starting on the side of `face` (an angle from the deposit, e.g. toward the Town Hall) and
 * facing that way. False when none fits. Read-only.
 */
export function mineSpotBeside(world: World, owner: number, d: Deposit, face: number, out: { x: number; z: number; rot: number }): boolean {
  for (const ring of BESIDE_RINGS) {
    const r = d.radius + ring;
    for (let j = 0; j < BESIDE_ANGLES; j++) {
      // 0, +1, -1, +2, -2 ... steps from the `face` side.
      const step = j === 0 ? 0 : (j & 1) === 1 ? (j + 1) >> 1 : -(j >> 1);
      const a = face + (step * 2 * Math.PI) / BESIDE_ANGLES;
      const x = d.x + Math.sin(a) * r;
      const z = d.z + Math.cos(a) * r;
      if (mineDepositAt(world.map, x, z) !== d) continue;
      for (const rot of [face, a]) {
        if (!checkPlacementOffFields(world, owner, 'mine', x, z, rot).ok) continue;
        out.x = x;
        out.z = z;
        out.rot = rot;
        return true;
      }
    }
  }
  return false;
}
