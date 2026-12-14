// Path repair after dynamic obstacles appear (building footprints, docs/TECH.md section 22.2).
// A path whose legs cross newly blocked cells gets only the blocked stretch re-planned with a small
// local search; when that cannot reach the stretch's end, the whole path is planned again.

import type { Vec2 } from '../../core/math';
import type { NavGrid } from './NavGrid';

/** Nodes a local repair search may expand before falling back to a full search. */
export const REPAIR_BUDGET = 4000;

/** True when segment (ax, az) to (bx, bz) touches the box [x0, x1] by [z0, z1] (slab test). */
export function segmentHitsBox(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dz = bz - az;
  if (Math.abs(dx) < 1e-12) {
    if (ax < x0 || ax > x1) return false;
  } else {
    let ta = (x0 - ax) / dx;
    let tb = (x1 - ax) / dx;
    if (ta > tb) {
      const t = ta;
      ta = tb;
      tb = t;
    }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  if (Math.abs(dz) < 1e-12) {
    if (az < z0 || az > z1) return false;
  } else {
    let ta = (z0 - az) / dz;
    let tb = (z1 - az) / dz;
    if (ta > tb) {
      const t = ta;
      ta = tb;
      tb = t;
    }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * Index of the first leg of the path (leg 0 runs from `from` to path[0], leg k from path[k - 1] to
 * path[k]) that touches the box and crosses a blocked cell, or -1. Allocation free.
 */
export function firstBlockedLeg(
  nav: NavGrid,
  from: Vec2,
  path: readonly Vec2[],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): number {
  let ax = from.x;
  let az = from.z;
  for (let k = 0; k < path.length; k++) {
    const p = path[k]!;
    if (segmentHitsBox(ax, az, p.x, p.z, x0, z0, x1, z1) && !nav.lineWalkableXZ(ax, az, p.x, p.z)) return k;
    ax = p.x;
    az = p.z;
  }
  return -1;
}

/** What repairPath did. */
export type RepairResult = 'clear' | 'local' | 'full' | 'failed';

/**
 * Re-plan the part of `path` (followed from `from`) that crosses blocked cells inside the box, in
 * place. The blocked stretch runs from the first to the last leg that crosses the box and a blocked
 * cell; it is replaced by a local search between its ends. When the local search cannot reach the
 * stretch's end within `budget` nodes, the whole path is planned again to its final waypoint.
 */
export function repairPath(
  nav: NavGrid,
  from: Vec2,
  path: Vec2[],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  budget = REPAIR_BUDGET,
): RepairResult {
  const first = firstBlockedLeg(nav, from, path, x0, z0, x1, z1);
  if (first < 0) return 'clear';
  let last = first;
  let ax = path[first]!.x;
  let az = path[first]!.z;
  for (let k = first + 1; k < path.length; k++) {
    const p = path[k]!;
    if (segmentHitsBox(ax, az, p.x, p.z, x0, z0, x1, z1) && !nav.lineWalkableXZ(ax, az, p.x, p.z)) last = k;
    ax = p.x;
    az = p.z;
  }
  const start = first === 0 ? from : path[first - 1]!;
  const end = path[last]!;
  const goal = path[path.length - 1]!;
  const endOpen = nav.isWalkable(end.x, end.z);
  const sub = endOpen ? nav.findPathLimited(start, end, budget) : null;
  const tail = sub !== null && sub.length > 0 ? sub[sub.length - 1]! : null;
  if (sub !== null && tail !== null && Math.abs(tail.x - end.x) + Math.abs(tail.z - end.z) < 1e-3) {
    const out = path.slice(0, first);
    for (const p of sub) out.push(p);
    for (let k = last + 1; k < path.length; k++) out.push(path[k]!);
    path.length = 0;
    for (const p of out) path.push(p);
    return 'local';
  }
  const full = nav.findPath(from, goal);
  if (full === null) return 'failed';
  path.length = 0;
  for (const p of full) path.push(p);
  return 'full';
}
