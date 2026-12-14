// Where a start's farm fields will go (docs/TECH.md sections 31 and 32), for the rare site beside it: the
// same row layout (sim/cities/fieldLayout.ts), seed and ground rules as planFarmSlots for a capital at
// the start facing the map centre, worked out on the bare map (no building or rare site stands yet). A start's
// rare site keeps off these fields, so the Auto Farms ring keeps its open sectors.

import { FARMS_PER_LEVEL, TERRITORY_RADIUS } from '../../data/buildings';
import { fieldRise, FIELD_HALF, layoutFields, layoutSeed } from '../cities/fieldLayout';
import { heightAt } from './heightfield';
import type { MapData } from './types';

/** Half the side of a field (m). */
const HALF = FIELD_HALF;
/** Ground rules of a field (sim/cities/site.ts groundProblem with open ground, depositProblem). */
const DEPOSIT_CLEARANCE = 2;
const TREE_CLEARANCE = 1.5;
const ROCK_CLEARANCE = 1;
const WATER_MARGIN = 0.3;
const OPEN = 255;
const LOCAL_SLOPE = Math.tan((25 * Math.PI) / 180);
const MAX_RISE = Math.tan((14 * Math.PI) / 180) * 2 * Math.hypot(HALF, HALF);
/** Nav cells kept blocked along the map edge (sim/nav/buildNav NAV_BORDER). */
const NAV_BORDER = 2;

/** A planned field: centre and the Town Hall's rotation (fields line up with it). */
export interface Field {
  x: number;
  z: number;
  rot: number;
}

/** World point of a footprint-local offset (sim/cities/geometry footX and footZ). */
const wx = (x: number, rot: number, lx: number, lz: number): number => x + lx * Math.cos(rot) + lz * Math.sin(rot);
const wz = (z: number, rot: number, lx: number, lz: number): number => z - lx * Math.sin(rot) + lz * Math.cos(rot);

/** Distance from (px, pz) to the field square centred at (x, z) turned by rot (0 inside). */
export function fieldDistance(px: number, pz: number, x: number, z: number, rot: number): number {
  const dx = px - x;
  const dz = pz - z;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const lx = Math.abs(dx * c - dz * s) - HALF;
  const lz = Math.abs(dx * s + dz * c) - HALF;
  return Math.hypot(Math.max(0, lx), Math.max(0, lz));
}

/** Dry, gentle ground under the field: height samples 2 m apart, no step steeper than 25 degrees. */
function groundFits(map: MapData, fx: number, fz: number, rot: number): boolean {
  const n = Math.ceil(HALF);
  const step = (2 * HALF) / n;
  const dry = map.waterLevel + WATER_MARGIN;
  const row = new Float32Array(n + 1);
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j <= n; j++) {
    let prev = 0;
    for (let i = 0; i <= n; i++) {
      const h = heightAt(map, wx(fx, rot, -HALF + i * step, -HALF + j * step), wz(fz, rot, -HALF + i * step, -HALF + j * step));
      if (h < dry) return false;
      if (i > 0 && Math.abs(h - prev) > LOCAL_SLOPE * step) return false;
      if (j > 0 && Math.abs(h - row[i]!) > LOCAL_SLOPE * step) return false;
      row[i] = h;
      prev = h;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }
  return hi - lo <= MAX_RISE;
}

/** Nav cells whose centre lies under the field are all open ground (no forest floor, rock or water). */
function cellsOpen(map: MapData, fx: number, fz: number, rot: number): boolean {
  const nav = map.nav;
  const cell = nav.cell;
  const ext = HALF * (Math.abs(Math.cos(rot)) + Math.abs(Math.sin(rot)));
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const lim = HALF + 1e-6;
  for (let cz = Math.floor((fz - ext) / cell); cz <= Math.floor((fz + ext) / cell); cz++) {
    const pz = (cz + 0.5) * cell - fz;
    for (let cx = Math.floor((fx - ext) / cell); cx <= Math.floor((fx + ext) / cell); cx++) {
      const px = (cx + 0.5) * cell - fx;
      if (Math.abs(px * c - pz * s) > lim || Math.abs(px * s + pz * c) > lim) continue;
      if (!nav.inBounds(cx, cz) || nav.speed[nav.index(cx, cz)] !== OPEN) return false;
    }
  }
  return true;
}

/** Can a field go at local (lx, lz) of a capital at (x, z) facing rot? The planner's rules on the bare map. */
function fieldFits(map: MapData, x: number, z: number, rot: number, lx: number, lz: number): boolean {
  const reach = TERRITORY_RADIUS[1]!;
  const fx = wx(x, rot, lx, lz);
  const fz = wz(z, rot, lx, lz);
  const edge = (NAV_BORDER + 0.01) * map.nav.cell;
  // Every corner inside the level 1 territory and the map's walkable area.
  for (let k = 0; k < 4; k++) {
    const cx = lx + (k === 0 || k === 3 ? -HALF : HALF);
    const cz = lz + (k < 2 ? -HALF : HALF);
    if (Math.hypot(cx, cz) > reach) return false;
    const px = wx(x, rot, cx, cz);
    const pz = wz(z, rot, cx, cz);
    if (!(px >= edge && pz >= edge && px <= map.width - edge && pz <= map.depth - edge)) return false;
  }
  for (const d of map.deposits) if (fieldDistance(d.x, d.z, fx, fz, rot) < d.radius + DEPOSIT_CLEARANCE) return false;
  for (const r of map.rocks) if (fieldDistance(r.x, r.z, fx, fz, rot) < r.radius + ROCK_CLEARANCE) return false;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const lim = HALF + TREE_CLEARANCE;
  for (const t of map.trees) {
    const dx = t.x - fx;
    const dz = t.z - fz;
    if (Math.abs(dx * c - dz * s) <= lim && Math.abs(dx * s + dz * c) <= lim) return false;
  }
  return cellsOpen(map, fx, fz, rot) && groundFits(map, fx, fz, rot);
}

/**
 * The fields planFarmSlots will lay out around a capital at (x, z) facing rot (as many as the top
 * city level unlocks), in unlock order.
 */
export function predictFields(map: MapData, x: number, z: number, rot: number): Field[] {
  const want = FARMS_PER_LEVEL[FARMS_PER_LEVEL.length - 1]!;
  const picks = layoutFields(
    layoutSeed(map.seed, x, z),
    want,
    [],
    (lx, lz) => fieldFits(map, x, z, rot, lx, lz),
    (lx, lz) => fieldRise(map, x, z, rot, lx, lz),
  );
  return picks.map((p) => ({ x: wx(x, rot, p.lx, p.lz), z: wz(z, rot, p.lx, p.lz), rot }));
}

/** True when a circle of radius r at (x, z) keeps `pad` m off every field. */
export function clearOfFields(fields: readonly Field[], x: number, z: number, r: number, pad: number): boolean {
  for (const f of fields) if (fieldDistance(x, z, f.x, f.z, f.rot) < r + pad) return false;
  return true;
}
