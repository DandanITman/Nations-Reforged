// Where a building model stands (docs/TECH.md sections 22.4 and 32). Solid buildings stand on the
// highest ground under their footprint: the pad's earth foundation reaches down past the lowest point,
// so nothing sinks into a slope and the downhill side shows a foundation. Farm fields follow the slope
// instead: a plane fitted to the ground, lifted just clear of its highest bump (fieldTilt).

import type { BuildingTypeId } from '../../data/buildings';
import { pointInRect } from '../../sim/cities/geometry';
import { heightAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import { FOUNDATION } from './kit/parts';

/** Share of the way from the lowest to the highest ground sample (groundLevel). */
const LEVEL = 0.4;
/** The foundation keeps at least this much below the lowest ground (m). */
const FOUNDATION_MARGIN = 0.3;
/** A tilted field floats this much over its highest bump (m). */
const FIELD_LIFT = 0.03;
/** Steepest tilt of a field (rise per meter along each axis). */
const MAX_TILT = 0.5;
/** Plane fit samples per side of a field. */
const FIT_N = 8;

/** Height of the visible part of a construction site in model space, from its pad to its roof. */
export function siteClip(height: number, progress: number): number {
  return 0.12 + (height - 0.12) * progress;
}

/**
 * Ground level for a w by d footprint at (x, z) facing `rot`: 9 samples (corners, edges, centre), 40%
 * up from the lowest. For things that sit loosely on the ground (wall pieces, rare site stalls, rings).
 */
export function groundLevel(map: MapData, x: number, z: number, rot: number, w: number, d: number): number {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const hw = w * 0.45;
  const hd = d * 0.45;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = -1; i <= 1; i++) {
    for (let k = -1; k <= 1; k++) {
      const lx = i * hw;
      const lz = k * hd;
      const h = heightAt(map, x + lx * c + lz * s, z - lx * s + lz * c);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }
  return lo + (hi - lo) * LEVEL;
}

/** Scratch corners of a footprint (world x, z). */
const cornerX = new Float64Array(4);
const cornerZ = new Float64Array(4);

/**
 * Visit every point where the terrain under a w by d footprint can peak or dip: the 4 corners, every
 * height grid vertex inside it, and every crossing of its edges with the grid lines and the triangle
 * diagonals (x = k res, z = k res, x - z = k res, x + z = k res). The terrain is flat on each triangle,
 * so its highest and lowest points over the footprint are among these.
 */
export function forFootprintBreaks(
  map: MapData,
  x: number,
  z: number,
  rot: number,
  w: number,
  d: number,
  fn: (px: number, pz: number, h: number) => void,
): void {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const hw = w * 0.5;
  const hd = d * 0.5;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let k = 0; k < 4; k++) {
    const lx = k === 0 || k === 3 ? -hw : hw;
    const lz = k < 2 ? -hd : hd;
    const px = x + lx * c + lz * s;
    const pz = z - lx * s + lz * c;
    cornerX[k] = px;
    cornerZ[k] = pz;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (pz < minZ) minZ = pz;
    if (pz > maxZ) maxZ = pz;
    fn(px, pz, heightAt(map, px, pz));
  }
  const res = map.heightRes;
  // Grid vertices inside.
  for (let iz = Math.ceil(minZ / res); iz * res <= maxZ; iz++) {
    for (let ix = Math.ceil(minX / res); ix * res <= maxX; ix++) {
      const px = ix * res;
      const pz = iz * res;
      if (pointInRect(px, pz, x, z, hw, hd, rot)) fn(px, pz, heightAt(map, px, pz));
    }
  }
  // Edge crossings with the four line families.
  for (let k = 0; k < 4; k++) {
    const x0 = cornerX[k]!;
    const z0 = cornerZ[k]!;
    const x1 = cornerX[(k + 1) & 3]!;
    const z1 = cornerZ[(k + 1) & 3]!;
    for (let f = 0; f < 4; f++) {
      const ux = f === 1 ? 0 : 1;
      const uz = f === 0 ? 0 : f === 2 ? -1 : 1;
      const f0 = (x0 * ux + z0 * uz) / res;
      const f1 = (x1 * ux + z1 * uz) / res;
      if (Math.abs(f1 - f0) < 1e-9) continue;
      const lo = Math.min(f0, f1);
      const hi = Math.max(f0, f1);
      for (let q = Math.ceil(lo); q <= hi; q++) {
        const t = (q - f0) / (f1 - f0);
        const px = x0 + (x1 - x0) * t;
        const pz = z0 + (z1 - z0) * t;
        fn(px, pz, heightAt(map, px, pz));
      }
    }
  }
}

/** Running low and high of footprintRange (no closure per call). */
let rangeLo = 0;
let rangeHi = 0;
const rangeVisit = (_px: number, _pz: number, h: number): void => {
  if (h < rangeLo) rangeLo = h;
  if (h > rangeHi) rangeHi = h;
};

/** Lowest and highest ground under a footprint, exactly (see forFootprintBreaks). */
export function footprintRange(map: MapData, x: number, z: number, rot: number, w: number, d: number, out: { lo: number; hi: number }): { lo: number; hi: number } {
  rangeLo = Infinity;
  rangeHi = -Infinity;
  forFootprintBreaks(map, x, z, rot, w, d, rangeVisit);
  out.lo = rangeLo;
  out.hi = rangeHi;
  return out;
}

const range = { lo: 0, hi: 0 };

/**
 * Level of a solid building: the highest ground under its footprint, so no corner sinks. Capped so the
 * foundation (FOUNDATION below the pad) still reaches FOUNDATION_MARGIN under the lowest ground.
 */
export function plinthLevel(map: MapData, x: number, z: number, rot: number, w: number, d: number): number {
  footprintRange(map, x, z, rot, w, d, range);
  return Math.min(range.hi, range.lo - FOUNDATION - FOUNDATION_MARGIN);
}

/** A tilted field: the height of its centre and its rise per meter along local x and z. */
export interface Tilt {
  y: number;
  gx: number;
  gz: number;
}

/** The plane being lifted by fieldTilt (no closure per call). */
const plane = { x: 0, z: 0, c: 1, s: 0, a: 0, gx: 0, gz: 0, lift: 0 };
const liftVisit = (px: number, pz: number, h: number): void => {
  const p = plane;
  const dx = px - p.x;
  const dz = pz - p.z;
  const over = h - (p.a + p.gx * (dx * p.c - dz * p.s) + p.gz * (dx * p.s + dz * p.c));
  if (over > p.lift) p.lift = over;
};

/**
 * The plane a farm field lies on: a least squares fit to the ground (FIT_N by FIT_N samples), tilt
 * capped at MAX_TILT, then lifted so it clears every ground point under the field by FIELD_LIFT.
 * Height at local (lx, lz) is y + gx lx + gz lz.
 */
export function fieldTilt(map: MapData, x: number, z: number, rot: number, w: number, d: number, out: Tilt): Tilt {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  let sum = 0;
  let sx = 0;
  let sz = 0;
  let xx = 0;
  let zz = 0;
  for (let j = 0; j < FIT_N; j++) {
    const lz = -d * 0.5 + (j * d) / (FIT_N - 1);
    for (let i = 0; i < FIT_N; i++) {
      const lx = -w * 0.5 + (i * w) / (FIT_N - 1);
      const h = heightAt(map, x + lx * c + lz * s, z - lx * s + lz * c);
      sum += h;
      sx += lx * h;
      sz += lz * h;
      xx += lx * lx;
      zz += lz * lz;
    }
  }
  const a = sum / (FIT_N * FIT_N);
  const gx = Math.max(-MAX_TILT, Math.min(MAX_TILT, xx > 0 ? sx / xx : 0));
  const gz = Math.max(-MAX_TILT, Math.min(MAX_TILT, zz > 0 ? sz / zz : 0));
  plane.x = x;
  plane.z = z;
  plane.c = c;
  plane.s = s;
  plane.a = a;
  plane.gx = gx;
  plane.gz = gz;
  plane.lift = -Infinity;
  forFootprintBreaks(map, x, z, rot, w, d, liftVisit);
  out.y = a + plane.lift + FIELD_LIFT;
  out.gx = gx;
  out.gz = gz;
  return out;
}

/**
 * Placement level of a dam across a river: its crest stands near the bank tops (the high ground
 * along its long axis) and always above the water, its body reaching down into the riverbed.
 */
export function damLevel(map: MapData, x: number, z: number, rot: number, w: number): number {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  let hi = -Infinity;
  for (let i = -4; i <= 4; i++) {
    const lx = (i / 4) * w * 0.48;
    const h = heightAt(map, x + lx * c, z - lx * s);
    if (h > hi) hi = h;
  }
  return Math.max(map.waterLevel + 1.2, hi - 0.8);
}

/** The footprint fields standLevel reads. */
export interface Stand {
  type: BuildingTypeId;
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
}

const tilt: Tilt = { y: 0, gx: 0, gz: 0 };

/** Height a building's model origin stands at: the dam's crest rule, a farm's field centre, or the plinth level. */
export function standLevel(map: MapData, b: Stand): number {
  if (b.type === 'dam') return damLevel(map, b.x, b.z, b.rot, b.w);
  if (b.type === 'farm' || b.type === 'drawbridge') return fieldTilt(map, b.x, b.z, b.rot, b.w, b.d, tilt).y;
  return plinthLevel(map, b.x, b.z, b.rot, b.w, b.d);
}
