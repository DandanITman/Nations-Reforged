// Snapping a refused build spot to one close by that works (play-test round 16, tight cities): the
// build cursor's ghost and the AI's site searches use it, so a click a little off a gap still finds it.
// Pure and deterministic: the same spot, facing and world always give the same answer.

import type { BuildingTypeId } from '../../data/buildings';
import type { World } from '../World';
import { checkPlacement } from './placement';

/** How far a refused spot may move to one that works (m). */
export const SNAP_REACH = 6;
/** Ring step of the search (m): rings this far apart, points this far apart along each ring. */
const SNAP_STEP = 1.5;

/** A spot that works near the one asked for. */
export interface SnapSpot {
  x: number;
  z: number;
  rot: number;
}

/** True when `type` can go at (x, z) facing `rot` for `owner`. */
const fits = (world: World, owner: number, type: BuildingTypeId, x: number, z: number, rot: number, variant?: string): boolean =>
  checkPlacement(world, owner, type, x, z, rot, variant).ok;

/**
 * The spot nearest (x, z) within `reach` m where `owner` can place `type`, facing `rot` or turned a
 * quarter (the same footprint as a half turn, so that is not tried): the spot itself turned a quarter
 * first, then rings SNAP_STEP m apart, each ring from straight ahead (the door side) round both ways.
 * Null when none works (or when the spot itself already does: the caller places it as it is).
 */
export function snapPlacement(
  world: World,
  owner: number,
  type: BuildingTypeId,
  x: number,
  z: number,
  rot: number,
  variant?: string,
  reach = SNAP_REACH,
  // Hand placement keeps the requested rotation and grid even at the edge of a gap.
  grid = 0,
): SnapSpot | null {
  const quarter = rot + Math.PI / 2;
  if (!grid && fits(world, owner, type, x, z, quarter, variant)) return { x, z, rot: quarter };
  for (let r = SNAP_STEP; r <= reach + 1e-6; r += SNAP_STEP) {
    const n = Math.max(6, Math.ceil((2 * Math.PI * r) / SNAP_STEP));
    for (let i = 0; i < n; i++) {
      // 0, +1, -1, +2, -2 ... steps round the ring from straight ahead.
      const k = ((i + 1) >> 1) * (i & 1 ? 1 : -1);
      const a = rot + (k * 2 * Math.PI) / n;
      let px = x + Math.sin(a) * r;
      let pz = z + Math.cos(a) * r;
      if (grid) {
        px = Math.round(px / grid) * grid;
        pz = Math.round(pz / grid) * grid;
        if (Math.hypot(px - x, pz - z) > reach) continue;
      }
      if (fits(world, owner, type, px, pz, rot, variant)) return { x: px, z: pz, rot };
      if (!grid && fits(world, owner, type, px, pz, quarter, variant)) return { x: px, z: pz, rot: quarter };
    }
  }
  return null;
}
