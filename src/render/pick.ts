// Ground picking by ray-marching the heightfield (docs/TECH.md section 13).
// The ray is clipped to the map box first, then marched in 2 m steps and refined by bisection.

import * as THREE from 'three';
import { surfaceAt } from '../sim/map/heightfield';
import type { MapData } from '../sim/map/types';

/** March step along the ray in meters. */
const STEP = 2;
/** Bisection rounds after a crossing is found (2 m / 2^12 is about 0.5 mm). */
const REFINE = 12;
/** Extra headroom above the highest surface when clipping the ray. */
const MARGIN = 2;

interface HeightRange {
  min: number;
  max: number;
}

const ranges = new WeakMap<MapData, HeightRange>();

/** Lowest and highest walking surface on the map (ground and bridge decks), cached per map. */
function heightRange(map: MapData): HeightRange {
  let r = ranges.get(map);
  if (r) return r;
  let min = Infinity;
  let max = -Infinity;
  const h = map.heights;
  for (let i = 0; i < h.length; i++) {
    const v = h[i]!;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  for (const b of map.bridges) {
    if (b.deckY < min) min = b.deckY;
    if (b.deckY > max) max = b.deckY;
  }
  if (min > max) {
    min = 0;
    max = 0;
  }
  r = { min, max };
  // Only cache once the map has real heights, so a map filled after first use still works.
  if (h.length > 0) ranges.set(map, r);
  return r;
}

const origin = new THREE.Vector3();
const dir = new THREE.Vector3();

/**
 * Ground hit under normalised device coords (ndcX, ndcY in -1..1), or null if the ray misses the map.
 * Pass `out` to reuse a vector instead of allocating one.
 */
export function screenToGround(
  camera: THREE.Camera,
  ndcX: number,
  ndcY: number,
  map: MapData,
  out?: THREE.Vector3,
): THREE.Vector3 | null {
  origin.set(ndcX, ndcY, -1).unproject(camera);
  dir.set(ndcX, ndcY, 1).unproject(camera).sub(origin);
  const len = dir.length();
  if (len < 1e-9) return null;
  dir.multiplyScalar(1 / len);

  // Clip t to the map footprint and the height slab.
  let t0 = 0;
  let t1 = Infinity;
  const range = heightRange(map);
  const top = range.max + MARGIN;
  const bottom = range.min - MARGIN;
  const ox = origin.x;
  const oy = origin.y;
  const oz = origin.z;
  const dx = dir.x;
  const dy = dir.y;
  const dz = dir.z;

  if (Math.abs(dx) < 1e-12) {
    if (ox < 0 || ox > map.width) return null;
  } else {
    const a = (0 - ox) / dx;
    const b = (map.width - ox) / dx;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (Math.abs(dz) < 1e-12) {
    if (oz < 0 || oz > map.depth) return null;
  } else {
    const a = (0 - oz) / dz;
    const b = (map.depth - oz) / dz;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (Math.abs(dy) < 1e-12) {
    if (oy < bottom || oy > top) return null;
  } else {
    const a = (bottom - oy) / dy;
    const b = (top - oy) / dy;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (!(t1 >= t0)) return null;

  // March until the ray goes below the walking surface.
  // Starting under the surface (camera inside a hill) gives no meaningful hit.
  if (oy + dy * t0 - surfaceAt(map, ox + dx * t0, oz + dz * t0) <= 0) return null;
  let prevT = t0;
  let t = t0;
  while (t < t1) {
    t = Math.min(t + STEP, t1);
    const f = oy + dy * t - surfaceAt(map, ox + dx * t, oz + dz * t);
    if (f <= 0) {
      let lo = prevT;
      let hi = t;
      for (let i = 0; i < REFINE; i++) {
        const mid = (lo + hi) * 0.5;
        const fm = oy + dy * mid - surfaceAt(map, ox + dx * mid, oz + dz * mid);
        if (fm > 0) lo = mid;
        else hi = mid;
      }
      // The hit stays on the ray. On smooth ground this equals surfaceAt to well under 1 mm; at a
      // bridge deck edge (a step in surfaceAt) it is the point on the deck's side under the cursor.
      const th = (lo + hi) * 0.5;
      const res = out ?? new THREE.Vector3();
      return res.set(ox + dx * th, oy + dy * th, oz + dz * th);
    }
    prevT = t;
  }
  return null;
}

/** Alias named in docs/TECH.md section 6. */
export const pickGround = screenToGround;
