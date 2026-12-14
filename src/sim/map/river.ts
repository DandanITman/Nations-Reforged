// River centrelines and their distance fields (docs/TECH.md section 7). A river is a polyline of
// samples with an arc length and a half width at each; the field gives every height vertex its
// distance to the centreline, the arc length there and the half width there.

import type { Noise2D } from '../../core/noise';
import type { Rng } from '../../core/rng';
import { TWO_PI } from './constants';

export interface RiverInfo {
  /** Centreline samples (x, z), arc length along the river and half width at each sample. */
  xs: Float64Array;
  zs: Float64Array;
  s: Float64Array;
  halfWidth: Float64Array;
}

export interface RiverField {
  /** Distance from each height vertex to the centreline (FAR beyond the field's reach). */
  dist: Float32Array;
  /** Arc length of the nearest centreline point. */
  s: Float32Array;
  /** Half width at the nearest centreline point. */
  half: Float32Array;
}

/** Distance a banded field reports for vertices beyond its reach. */
export const FAR = 1e6;

/** An empty river (maps without one). */
export function emptyRiver(): RiverInfo {
  return { xs: new Float64Array(0), zs: new Float64Array(0), s: new Float64Array(0), halfWidth: new Float64Array(0) };
}

/**
 * The classic milestone 1 river: a meandering line through the middle, roughly north-west to
 * south-east, so it splits the south-west start from the north-east one.
 */
export function buildRiver(rng: Rng, noise: Noise2D, width: number, depth: number): RiverInfo {
  const cx = width / 2 + rng.range(-40, 40);
  const cz = depth / 2 + rng.range(-40, 40);
  const ang = Math.PI / 4 + rng.range(-0.4, 0.4);
  const dx = Math.cos(ang);
  const dz = Math.sin(ang);
  const reach = Math.hypot(width, depth) * 0.5 + 60;
  const px = -dz;
  const pz = dx;
  const amp1 = rng.range(28, 45);
  const f1 = rng.range(2.4, 3.6);
  const ph1 = rng.next();
  const amp2 = rng.range(6, 12);
  const f2 = rng.range(5, 7);
  const ph2 = rng.next();

  const count = Math.ceil((reach * 2) / 4) + 1;
  const xs = new Float64Array(count);
  const zs = new Float64Array(count);
  const s = new Float64Array(count);
  const halfWidth = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const along = -reach + u * reach * 2;
    const off =
      amp1 * Math.sin(TWO_PI * (f1 * u + ph1)) + amp2 * Math.sin(TWO_PI * (f2 * u + ph2)) + 6 * noise.noise(u * 5, 0.5);
    xs[i] = cx + dx * along + px * off;
    zs[i] = cz + dz * along + pz * off;
    halfWidth[i] = Math.min(12, Math.max(8, 10 + 2.2 * noise.noise(u * 6, 7.3)));
    s[i] = i === 0 ? 0 : s[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, zs[i]! - zs[i - 1]!);
  }
  return { xs, zs, s, halfWidth };
}

/** A polyline from its points, with arc lengths and the given half widths (one per point). */
export function polyline(xs: Float64Array, zs: Float64Array, halfWidth: Float64Array): RiverInfo {
  const n = xs.length;
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, zs[i]! - zs[i - 1]!);
  return { xs, zs, s, halfWidth };
}

/** The exact field over the whole height grid (classic map: every vertex against every segment). */
export function riverField(river: RiverInfo, hw: number, hd: number, res: number): RiverField {
  const n = hw * hd;
  const dist = new Float32Array(n);
  const sOut = new Float32Array(n);
  const half = new Float32Array(n);
  const { xs, zs, s, halfWidth } = river;
  const segs = xs.length - 1;
  for (let iz = 0; iz < hd; iz++) {
    const z = iz * res;
    for (let ix = 0; ix < hw; ix++) {
      const x = ix * res;
      let best = Infinity;
      let bestSeg = 0;
      let bestT = 0;
      for (let k = 0; k < segs; k++) {
        const ax = xs[k]!;
        const az = zs[k]!;
        const ex = xs[k + 1]! - ax;
        const ez = zs[k + 1]! - az;
        const l2 = ex * ex + ez * ez;
        let t = ((x - ax) * ex + (z - az) * ez) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ax + ex * t - x;
        const qz = az + ez * t - z;
        const d2 = qx * qx + qz * qz;
        if (d2 < best) {
          best = d2;
          bestSeg = k;
          bestT = t;
        }
      }
      const i = iz * hw + ix;
      dist[i] = Math.sqrt(best);
      sOut[i] = s[bestSeg]! + (s[bestSeg + 1]! - s[bestSeg]!) * bestT;
      half[i] = halfWidth[bestSeg]! + (halfWidth[bestSeg + 1]! - halfWidth[bestSeg]!) * bestT;
    }
  }
  return { dist, s: sOut, half };
}

/**
 * The same field, but only within `reach` meters of the centreline (each segment visits the vertices
 * of its own box): far vertices get dist FAR, s 0 and the first half width. Inside the reach the
 * values equal riverField's.
 */
export function bandedField(river: RiverInfo, hw: number, hd: number, res: number, reach: number): RiverField {
  const n = hw * hd;
  const best = new Float64Array(n).fill(Infinity);
  const dist = new Float32Array(n).fill(FAR);
  const sOut = new Float32Array(n);
  const half = new Float32Array(n).fill(river.halfWidth.length > 0 ? river.halfWidth[0]! : 0);
  const { xs, zs, s, halfWidth } = river;
  const segs = xs.length - 1;
  const r2 = reach * reach;
  for (let k = 0; k < segs; k++) {
    const ax = xs[k]!;
    const az = zs[k]!;
    const ex = xs[k + 1]! - ax;
    const ez = zs[k + 1]! - az;
    const l2 = ex * ex + ez * ez;
    if (l2 <= 0) continue;
    const ix0 = Math.max(0, Math.floor((Math.min(ax, ax + ex) - reach) / res));
    const ix1 = Math.min(hw - 1, Math.ceil((Math.max(ax, ax + ex) + reach) / res));
    const iz0 = Math.max(0, Math.floor((Math.min(az, az + ez) - reach) / res));
    const iz1 = Math.min(hd - 1, Math.ceil((Math.max(az, az + ez) + reach) / res));
    for (let iz = iz0; iz <= iz1; iz++) {
      const z = iz * res;
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = ix * res;
        let t = ((x - ax) * ex + (z - az) * ez) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ax + ex * t - x;
        const qz = az + ez * t - z;
        const d2 = qx * qx + qz * qz;
        const i = iz * hw + ix;
        if (d2 < best[i]! && d2 <= r2) {
          best[i] = d2;
          sOut[i] = s[k]! + (s[k + 1]! - s[k]!) * t;
          half[i] = halfWidth[k]! + (halfWidth[k + 1]! - halfWidth[k]!) * t;
        }
      }
    }
  }
  for (let i = 0; i < n; i++) if (best[i]! < Infinity) dist[i] = Math.sqrt(best[i]!);
  return { dist, s: sOut, half };
}

/** Point and tangent on the centreline at arc length `at`. */
export function riverPointAt(river: RiverInfo, at: number): { x: number; z: number; tx: number; tz: number; half: number } {
  const { xs, zs, s, halfWidth } = river;
  let k = 0;
  while (k < s.length - 2 && s[k + 1]! < at) k++;
  const seg = s[k + 1]! - s[k]!;
  const t = seg > 0 ? Math.min(1, Math.max(0, (at - s[k]!) / seg)) : 0;
  const ex = xs[k + 1]! - xs[k]!;
  const ez = zs[k + 1]! - zs[k]!;
  const l = Math.hypot(ex, ez) || 1;
  return {
    x: xs[k]! + ex * t,
    z: zs[k]! + ez * t,
    tx: ex / l,
    tz: ez / l,
    half: halfWidth[k]! + (halfWidth[k + 1]! - halfWidth[k]!) * t,
  };
}

/** Distance from (px, pz) to the segment (ax, az) to (bx, bz). */
export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const ex = bx - ax;
  const ez = bz - az;
  const l2 = ex * ex + ez * ez;
  let t = l2 > 0 ? ((px - ax) * ex + (pz - az) * ez) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(ax + ex * t - px, az + ez * t - pz);
}

/** Distance from (x, z) to the river centreline. */
export function riverDist(river: RiverInfo, x: number, z: number): number {
  let best = Infinity;
  for (let k = 0; k < river.xs.length - 1; k++) {
    best = Math.min(best, segDist(x, z, river.xs[k]!, river.zs[k]!, river.xs[k + 1]!, river.zs[k + 1]!));
  }
  return best;
}

/** Distance from (x, z) to the river's water edge (centreline distance minus the local half width). */
export function riverEdgeDist(river: RiverInfo, x: number, z: number): number {
  let best = Infinity;
  const { xs, zs, halfWidth } = river;
  for (let k = 0; k < xs.length - 1; k++) {
    const ax = xs[k]!;
    const az = zs[k]!;
    const ex = xs[k + 1]! - ax;
    const ez = zs[k + 1]! - az;
    const l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((x - ax) * ex + (z - az) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(ax + ex * t - x, az + ez * t - z) - (halfWidth[k]! + (halfWidth[k + 1]! - halfWidth[k]!) * t);
    if (d < best) best = d;
  }
  return best;
}
