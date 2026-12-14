// Terrain reading for the Fortify planner (docs/TECH.md section 23.3): what a ring sample stands on,
// cliff and river edges (Teikaku), ridges (Renkaku), hills near water (Cataract).

import { heightAt, terrainAt } from '../map/heightfield';
import { TerrainKind, type MapData } from '../map/types';
import { NAV_BORDER } from '../nav/buildNav';
import {
  HILL_RADIUS,
  HILL_RISE,
  RIDGE_DROP,
  RIDGE_MAX_HALF,
  RIDGE_MIN_HALF,
  RIDGE_RISE,
  RIDGE_SIDE,
  RIDGE_STEP,
  WATER_NEAR,
} from './tuning';

/** What a ring point stands on. */
export const FREE = 0;
export const WATER = 1;
export const GROUND = 2;
/** Inside a building the line starts from (border walls): no piece, but walkable cells there are sealed. */
export const COVERED = 3;
export type PointKind = typeof FREE | typeof WATER | typeof GROUND | typeof COVERED;

const TAN35 = Math.tan((35 * Math.PI) / 180);

/**
 * Ground under a ring point: FREE where the terrain itself blocks the nav cell (cliffs, deep water,
 * trunks, rocks, the map rim: free wall, no piece), WATER on shallow water (walls only), else GROUND.
 */
export function pointKind(map: MapData, x: number, z: number): PointKind {
  const nav = map.nav;
  const cx = Math.floor(x / nav.cell);
  const cz = Math.floor(z / nav.cell);
  if (cx < NAV_BORDER || cz < NAV_BORDER || cx >= nav.cols - NAV_BORDER || cz >= nav.rows - NAV_BORDER) return FREE;
  const ts = nav.terrainSpeed(nav.index(cx, cz));
  if (ts === 0) return FREE;
  if (heightAt(map, x, z) < map.waterLevel) return WATER;
  return GROUND;
}

/** True when (x, z) is a natural barrier: a nav cell blocked by a cliff, a steep face or deep water. */
function isBarrier(map: MapData, x: number, z: number): boolean {
  const nav = map.nav;
  const cx = Math.floor(x / nav.cell);
  const cz = Math.floor(z / nav.cell);
  if (!nav.inBounds(cx, cz) || cx < NAV_BORDER || cz < NAV_BORDER || cx >= nav.cols - NAV_BORDER || cz >= nav.rows - NAV_BORDER) {
    return false;
  }
  if (nav.terrainSpeed(nav.index(cx, cz)) !== 0) return false;
  if (heightAt(map, x, z) < map.waterLevel) return true;
  if (terrainAt(map, x, z) === TerrainKind.Cliff) return true;
  const e = nav.cell * 0.5;
  const sx = (heightAt(map, x + e, z) - heightAt(map, x - e, z)) / (2 * e);
  const sz = (heightAt(map, x, z + e) - heightAt(map, x, z - e)) / (2 * e);
  return sx * sx + sz * sz > TAN35 * TAN35;
}

/**
 * Distance along a ray from (ox, oz) to the first natural barrier, sampled every 0.5 m up to `max`;
 * Infinity when none. In a nav cell that cannot hold a barrier (open terrain, the rim) the ray jumps past
 * the samples it has left in the cell, so only blocked cells are read closely (the answer is the same:
 * every sample skipped lies inside the open cell).
 */
export function barrierAlong(map: MapData, ox: number, oz: number, ux: number, uz: number, max: number, open = 0): number {
  const cell = map.nav.cell;
  const steps = Math.floor(max * 2);
  // Samples closer than `open` (openRadius round the origin) cannot be barriers.
  for (let k = open > 0.5 ? Math.floor(open * 2) - 1 : 0; k <= steps; k++) {
    const t = k * 0.5;
    const x = ox + ux * t;
    const z = oz + uz * t;
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    if (mayBeBarrier(map, cx, cz)) {
      if (isBarrier(map, x, z)) return t;
      continue;
    }
    // Where the ray leaves this cell (with a margin), and the last sample before that.
    let exit = Infinity;
    if (ux > 1e-12) exit = Math.min(exit, ((cx + 1) * cell - ox) / ux);
    else if (ux < -1e-12) exit = Math.min(exit, (cx * cell - ox) / ux);
    if (uz > 1e-12) exit = Math.min(exit, ((cz + 1) * cell - oz) / uz);
    else if (uz < -1e-12) exit = Math.min(exit, (cz * cell - oz) / uz);
    // Every sample up to just before the exit lies inside this open cell: go on from the last of them.
    const last = Math.floor((exit - 1e-6) / 0.5);
    if (last > k) k = last;
  }
  return Infinity;
}

/**
 * How far from (x, z) every nav cell is free of barriers (the distance to the nearest cell that may hold
 * one), up to `max`: barrierAlong from (x, z) may start its rays there and find the same barriers.
 */
export function openRadius(map: MapData, x: number, z: number, max: number): number {
  const nav = map.nav;
  const cell = nav.cell;
  const ci = Math.floor(x / cell);
  const cj = Math.floor(z / cell);
  const rings = Math.ceil(max / cell) + 1;
  let best = max;
  for (let d = 0; d <= rings; d++) {
    // Every cell of ring d lies at least (d - 1) cells away.
    if ((d - 1) * cell >= best) break;
    for (let j = cj - d; j <= cj + d; j++) {
      const edge = j === cj - d || j === cj + d;
      for (let i = ci - d; i <= ci + d; i += edge ? 1 : 2 * d) {
        if (!mayBeBarrier(map, i, j)) continue;
        const dx = Math.max(i * cell - x, 0, x - (i + 1) * cell);
        const dz = Math.max(j * cell - z, 0, z - (j + 1) * cell);
        const dist = Math.hypot(dx, dz);
        if (dist < best) best = dist;
        if (d === 0) break;
      }
    }
  }
  return Math.max(0, best - 1e-6);
}

/** False when no point of nav cell (cx, cz) is a barrier: off the inner grid, or terrain that is not blocked. */
function mayBeBarrier(map: MapData, cx: number, cz: number): boolean {
  const nav = map.nav;
  if (!nav.inBounds(cx, cz) || cx < NAV_BORDER || cz < NAV_BORDER || cx >= nav.cols - NAV_BORDER || cz >= nav.rows - NAV_BORDER) {
    return false;
  }
  return nav.terrainSpeed(nav.index(cx, cz)) === 0;
}

/** A ridge through a point: its unit axis and how far it runs each way (m). */
export interface Ridge {
  ax: number;
  az: number;
  half: number;
}

/**
 * The ridge through (x, z) (GDD 8.4, Renkaku): a line of high ground that stands at least RIDGE_RISE
 * above the ground RIDGE_SIDE m to both sides, at least RIDGE_MIN_HALF m each way from the point and
 * never dropping more than RIDGE_DROP below it. The longest (then highest) of 12 headings; null when none.
 */
export function findRidge(map: MapData, x: number, z: number): Ridge | null {
  const h0 = heightAt(map, x, z);
  let best: Ridge | null = null;
  let bestRise = -Infinity;
  for (let k = 0; k < 12; k++) {
    const ang = (k * Math.PI) / 12;
    const ax = Math.sin(ang);
    const az = Math.cos(ang);
    // Perpendicular: local +x of the heading.
    const px = az;
    const pz = -ax;
    let half = 0;
    let rise = 0;
    let n = 0;
    for (let s = 0; s <= RIDGE_MAX_HALF; s += RIDGE_STEP) {
      let ok = true;
      for (const sign of s === 0 ? [1] : [1, -1]) {
        const lx = x + ax * s * sign;
        const lz = z + az * s * sign;
        const hl = heightAt(map, lx, lz);
        const side = Math.max(heightAt(map, lx + px * RIDGE_SIDE, lz + pz * RIDGE_SIDE), heightAt(map, lx - px * RIDGE_SIDE, lz - pz * RIDGE_SIDE));
        const r = hl - side;
        if (r < RIDGE_RISE || h0 - hl > RIDGE_DROP || hl < map.waterLevel) {
          ok = false;
          break;
        }
        rise += r;
        n++;
      }
      if (!ok) break;
      half = s;
    }
    if (half < RIDGE_MIN_HALF) continue;
    const mean = rise / Math.max(1, n);
    if (best === null || half > best.half || (half === best.half && mean > bestRise)) {
      best = { ax, az, half };
      bestRise = mean;
    }
  }
  return best;
}

/** True when (x, z) stands HILL_RISE above the mean ground HILL_RADIUS around it (Cataract). */
export function onHill(map: MapData, x: number, z: number): boolean {
  const h0 = heightAt(map, x, z);
  let sum = 0;
  const n = 16;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    sum += heightAt(map, x + Math.sin(a) * HILL_RADIUS, z + Math.cos(a) * HILL_RADIUS);
  }
  return h0 - sum / n >= HILL_RISE;
}

/** The nearest water (a height vertex under the water level) within WATER_NEAR of (x, z), or null. */
export function nearestWater(map: MapData, x: number, z: number, reach = WATER_NEAR): { x: number; z: number } | null {
  const res = map.heightRes;
  const ix0 = Math.max(0, Math.floor((x - reach) / res));
  const ix1 = Math.min(map.hw - 1, Math.ceil((x + reach) / res));
  const iz0 = Math.max(0, Math.floor((z - reach) / res));
  const iz1 = Math.min(map.hd - 1, Math.ceil((z + reach) / res));
  let best: { x: number; z: number } | null = null;
  let bestD = reach * reach;
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      if (map.heights[iz * map.hw + ix]! >= map.waterLevel) continue;
      const wx = ix * res;
      const wz = iz * res;
      const d = (wx - x) * (wx - x) + (wz - z) * (wz - z);
      if (d < bestD) {
        bestD = d;
        best = { x: wx, z: wz };
      }
    }
  }
  return best;
}
