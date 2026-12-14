// Helpers the 4 map kinds share (docs/TECH.md section 26.5): arms (river or range centrelines out from
// the centre), peaks with signal towers, relic and ruin sets, and fallbacks that keep site counts exact.

import { smoothstep } from '../../../core/math';
import type { ObjectiveKind } from '../../../data/objectives';
import { RELICS_PER_SIZE } from '../../../data/relics';
import { TWO_PI } from '../constants';
import { polyline, type RiverInfo } from '../river';
import type { MapData } from '../types';
import { featureClearance } from './kit';
import { addSite, groundFits, nearestSpot, placeFair, placeShared, SITE_RADIUS, spacingFits, type FairBand } from './sites';
import { insideMap, NO_SITES, reserveCircle, startDist, type Gen, type Pt } from './gen';
import { facingTo, polar, toWorld } from './layout';
import { floodplainClearance } from './shape';

const DEG = Math.PI / 180;

/** Distance from (x, z) along the unit direction (ux, uz) to the map boundary. */
export function rayToEdge(g: Gen, x: number, z: number, ux: number, uz: number): number {
  let t = Infinity;
  if (ux > 1e-9) t = Math.min(t, (g.width - x) / ux);
  else if (ux < -1e-9) t = Math.min(t, -x / ux);
  if (uz > 1e-9) t = Math.min(t, (g.depth - z) / uz);
  else if (uz < -1e-9) t = Math.min(t, -z / uz);
  return t;
}

export interface ArmShape {
  /** Start radius from the centre (m). */
  r0: number;
  /** Meander amplitude (m) and how far out it takes to grow in (m from r0). */
  amp: number;
  taper: number;
  /** Half width along the arm (u = 0 at r0, 1 at its far end). */
  half: (u: number) => number;
  /** Noise row, so arms differ. */
  row: number;
}

/** A centreline from radius r0 around the centre out past the map edge along angle `ang`, meandering. */
export function buildArm(g: Gen, ang: number, shape: ArmShape): RiverInfo {
  const ux = Math.sin(ang);
  const uz = Math.cos(ang);
  const px = uz;
  const pz = -ux;
  const len = rayToEdge(g, g.cx, g.cz, ux, uz) + 70 - shape.r0;
  const count = Math.max(2, Math.ceil(len / 4) + 1);
  const xs = new Float64Array(count);
  const zs = new Float64Array(count);
  const half = new Float64Array(count);
  const f1 = g.rng.range(1.2, 2.0);
  const ph1 = g.rng.next();
  const f2 = g.rng.range(3, 4.5);
  const ph2 = g.rng.next();
  const sign = g.rng.chance(0.5) ? 1 : -1;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const along = shape.r0 + u * len;
    const grow = smoothstep(0, shape.taper, along - shape.r0);
    const off =
      sign * grow * (shape.amp * Math.sin(TWO_PI * (f1 * u + ph1)) + shape.amp * 0.3 * Math.sin(TWO_PI * (f2 * u + ph2)) + 4 * g.riverN.noise(u * 5, shape.row));
    xs[i] = g.cx + ux * along + px * off;
    zs[i] = g.cz + uz * along + pz * off;
    half[i] = shape.half(u);
  }
  return polyline(xs, zs, half);
}

/** Arc length along an arm where it leaves the map (`margin` m inside the edge). */
export function inMapLength(g: Gen, info: RiverInfo, margin: number): number {
  let last = 0;
  for (let i = 0; i < info.xs.length; i++) {
    if (insideMap(g, info.xs[i]!, info.zs[i]!, margin)) last = info.s[i]!;
    else if (last > 0) break;
  }
  return last;
}

/** Half width of a river from noise: around `mid`, clamped to [lo, hi]. */
export const noisyHalf = (g: Gen, mid: number, lo: number, hi: number, row: number) => (u: number): number =>
  Math.min(hi, Math.max(lo, mid + 1.8 * g.riverN.noise(u * 6, row + 7.3)));

/** Peak size by map size: height and flat top (m) and foot radius (m). */
function peakSize(g: Gen): { height: number; radius: number } {
  return g.size === 'small' ? { height: 6.5, radius: 36 } : g.size === 'normal' ? { height: 8, radius: 42 } : { height: 9, radius: 48 };
}

/** A round hill (signal tower on a high point) with a flat top pad and the tower site on it. */
export function addPeakTower(g: Gen, x: number, z: number): void {
  const p = peakSize(g);
  g.peaks.push({ x, z, top: 10, height: p.height, radius: p.radius });
  g.pads.push({ x, z, r: 7, blend: 6, lift: 0 });
  addSite(g, 'signalTower', x, z, facingTo(x, z, g.cx, g.cz));
  reserveCircle(g, x, z, 30, NO_SITES);
}

/** Local angles (degrees from the facing, both sides) tried for per-player peaks: beside the way first. */
export const PEAK_ANGLES = [48, 36, 60, 24, 72, 12, 84, 0, 96, 108];

/**
 * Can a peak stand at (x, z)? Inside the map, clear of the planned features and the starts, and off
 * the floodable valley (which would flatten it and later drown its tower).
 */
export function peakFits(g: Gen, x: number, z: number): boolean {
  const r = peakSize(g).radius;
  return (
    insideMap(g, x, z, r + 16) &&
    startDist(g, x, z) >= 96 + (r - 34) &&
    featureClearance(g, x, z) >= r - 4 &&
    floodplainClearance(g, x, z) >= r
  );
}

/**
 * Shared peaks: for each line from the centre through `toward`, the spot along it (from `from` to
 * `to` m out) midway between the nearest fitting spots; false when one line has no room.
 */
export function sharedPeaks(g: Gen, toward: readonly Pt[], from: number, to: number): boolean {
  const spots: Pt[] = [];
  for (const t of toward) {
    const l = Math.hypot(t.x - g.cx, t.z - g.cz) || 1;
    const ux = (t.x - g.cx) / l;
    const uz = (t.z - g.cz) / l;
    let lo = -1;
    let hi = -1;
    for (let d = from; d <= to; d += 4) {
      if (!peakFits(g, g.cx + ux * d, g.cz + uz * d)) continue;
      if (lo < 0) lo = d;
      hi = d;
    }
    if (lo < 0) return false;
    const d = (lo + hi) / 2;
    spots.push({ x: g.cx + ux * d, z: g.cz + uz * d });
  }
  for (const s of spots) addPeakTower(g, s.x, s.z);
  return true;
}

/**
 * One peak with a signal tower per player, at the same local offset from every start: the first
 * candidate whose images all keep clear of the planned features, the starts and each other.
 */
export function perPlayerPeaks(g: Gen, angles: number[], dists: number[]): boolean {
  const p: Pt = { x: 0, z: 0 };
  for (const dist of dists) {
    for (const a of angles) {
      for (const sign of [1, -1]) {
        const lp = polar(a * DEG * sign, dist);
        const spots: Pt[] = [];
        for (const f of g.frames) {
          toWorld(f, lp.x, lp.z, p);
          if (!peakFits(g, p.x, p.z)) break;
          if (spots.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < peakSize(g).radius * 2 + 24)) break;
          spots.push({ x: p.x, z: p.z });
        }
        if (spots.length < g.frames.length) continue;
        for (const s of spots) addPeakTower(g, s.x, s.z);
        return true;
      }
    }
  }
  return false;
}

/** Sites of `kind` anywhere they fit, as far from every start as possible (keeps counts exact). */
export function placeAnywhere(g: Gen, map: MapData, slope: Float32Array, kind: ObjectiveKind, count: number): number {
  const r = SITE_RADIUS[kind];
  let placed = 0;
  for (let k = 0; k < count; k++) {
    let best: Pt | null = null;
    let bestScore = -Infinity;
    for (let t = 0; t < 400; t++) {
      const x = g.rng.range(r + 24, g.width - r - 24);
      const z = g.rng.range(r + 24, g.depth - r - 24);
      if (!groundFits(g, map, slope, x, z, r) || !spacingFits(g, x, z, r, kind, 14)) continue;
      // Fair-ish: as even as possible between the two nearest starts.
      const ds = g.frames.map((f) => Math.hypot(f.x - x, f.z - z)).sort((a, b) => a - b);
      const score = -(ds[1]! - ds[0]!);
      if (score > bestScore) {
        bestScore = score;
        best = { x, z };
      }
    }
    if (best === null) break;
    addSite(g, kind, best.x, best.z, facingTo(best.x, best.z, g.cx, g.cz));
    placed++;
  }
  return placed;
}

/** Distance from a start to the map centre (m). */
export const centreDist = (g: Gen): number => Math.hypot(g.frames[0]!.x - g.cx, g.frames[0]!.z - g.cz);

/** A band of local offsets between a start and the map centre. */
export function midBand(g: Gen, angMin: number, angMax: number, near = 0.42, far = 0.9): FairBand {
  const d = centreDist(g);
  return { distMin: Math.max(110, d * near), distMax: Math.max(130, d * far), angMin: angMin * DEG, angMax: angMax * DEG };
}

/**
 * Exactly `count` sites of `kind`: as many per-player sets as fit the count, the rest shared (on the
 * line between 2 starts or around the centre), then anywhere they fit. False when the count fails.
 */
export function placeCount(g: Gen, map: MapData, slope: Float32Array, kind: ObjectiveKind, count: number, band: FairBand, sharedMin: number, sharedMax: number): boolean {
  const n = g.frames.length;
  const orbits = Math.floor(count / n);
  let placed = placeFair(g, map, slope, kind, orbits, band) * n;
  if (placed < count) placed += placeShared(g, map, slope, kind, count - placed, sharedMin, sharedMax);
  if (placed < count) placed += placeAnywhere(g, map, slope, kind, count - placed);
  return placed === count;
}

/** The relic sites of the map size (RELICS_PER_SIZE), less the ones the plan already placed. */
export function placeRelics(g: Gen, map: MapData, slope: Float32Array, sharedMin: number, sharedMax: number): boolean {
  let planned = 0;
  for (const s of g.sites) if (s.site.kind === 'relicSite') planned++;
  const count = RELICS_PER_SIZE[g.size] - planned;
  return count <= 0 || placeCount(g, map, slope, 'relicSite', count, midBand(g, 25, 115, 0.45, 0.85), sharedMin, sharedMax);
}

/** Try a list of spots, each searched within `search` m, for one site of `kind`; true when placed. */
export function placeNear(g: Gen, map: MapData, slope: Float32Array, kind: ObjectiveKind, spots: readonly Pt[], search: number, nation = ''): boolean {
  const r = SITE_RADIUS[kind];
  for (const s of spots) {
    const spot = nearestSpot(g, s.x, s.z, search, (x, z) => groundFits(g, map, slope, x, z, r) && spacingFits(g, x, z, r, kind));
    if (spot === null) continue;
    addSite(g, kind, spot.x, spot.z, facingTo(spot.x, spot.z, g.cx, g.cz), nation);
    return true;
  }
  return false;
}
