// Farm field layout (GDD 6.2, docs/TECH.md sections 22.7 and 32): fields in short rows of touching
// 14 m squares, on a 7 m lattice aligned to the Town Hall, with lanes of at least 7 m between rows.
// A seed from the map and the Town Hall's place picks the city's pattern: the side it prefers, the row
// length (2 to 4), the inner ring and the lattice phase. Flatter ground goes first. Pure: the caller
// says which spots fit, so the sim (planFarmSlots) and the map maker (predictFields) share it.

import { hash32 } from '../../core/rng';
import { BUILDINGS } from '../../data/buildings';
import { heightAt } from '../map/heightfield';
import type { MapData } from '../map/types';

/** Side of a field (m), from the farm's footprint, and half of it. */
export const FIELD = BUILDINGS.farm.w;
export const FIELD_HALF = FIELD / 2;
/** Lattice step in Town Hall local space (m): half a field. */
export const FIELD_STEP = 7;
/** Field centres lie at most this far from the Town Hall (m). */
export const FARM_RING_MAX = 60;
/** Half width of the lane kept clear in front of the Town Hall door (m, from the axis to a field edge). */
const DOOR_LANE = 8;
/** Least lane between two fields that do not touch (m). */
const ROW_GAP = 7;
/** Score bonus for a field that extends a row (m of distance). */
const ROW_BONUS = 14;
/** Score cost of the far side of the Town Hall from the preferred one, and of 1 m of rise. */
const SIDE_WEIGHT = 10;
const RISE_WEIGHT = 4;
/** Preferred sides (angle atan2(lx, lz) in Town Hall local space): back, back corners, left, right. */
const PREFERRED = [Math.PI, 0.75 * Math.PI, -0.75 * Math.PI, Math.PI / 2, -Math.PI / 2];
/** Tolerance for touching fields (m). */
const EPS = 1e-3;

/** A field centre in Town Hall local space (x right, z toward the door). */
export interface FieldPick {
  lx: number;
  lz: number;
}

/** The layout seed of a city: the map seed and the Town Hall's place (whole meters). */
export function layoutSeed(mapSeed: number, x: number, z: number): number {
  return hash32(hash32(mapSeed >>> 0) ^ Math.imul(Math.round(x), 73856093) ^ Math.imul(Math.round(z), 19349663));
}

/** Rise of the ground under a field at local (lx, lz) of a Town Hall at (x, z) facing rot: 9 samples. */
export function fieldRise(map: MapData, x: number, z: number, rot: number, lx: number, lz: number): number {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  let lo = Infinity;
  let hi = -Infinity;
  for (let a = -1; a <= 1; a++) {
    for (let b = -1; b <= 1; b++) {
      const px = lx + a * FIELD_HALF;
      const pz = lz + b * FIELD_HALF;
      const h = heightAt(map, x + px * c + pz * s, z - px * s + pz * c);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }
  return hi - lo;
}

/** How two fields stand: side by side on a row, a lane or more apart, or too close. */
const TOUCH = 0;
const APART = 1;
const CLASH = 2;

function relation(ax: number, az: number, bx: number, bz: number): number {
  const dx = Math.abs(ax - bx);
  const dz = Math.abs(az - bz);
  if ((Math.abs(dx - FIELD) < EPS && dz < EPS) || (Math.abs(dz - FIELD) < EPS && dx < EPS)) return TOUCH;
  if (dx >= FIELD + ROW_GAP - EPS || dz >= FIELD + ROW_GAP - EPS) return APART;
  return CLASH;
}

/** True when two fields overlap (touching is fine). */
const overlaps = (ax: number, az: number, bx: number, bz: number): boolean => Math.abs(ax - bx) < FIELD - EPS && Math.abs(az - bz) < FIELD - EPS;

/** Angle between two directions (0 to pi). */
function angleGap(a: number, b: number): number {
  let d = Math.abs(a - b) % (2 * Math.PI);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
}

interface Row {
  n: number;
  /** -1 for a single field, 0 along local x (same lz), 1 along local z. */
  axis: number;
  /** Bent or full: takes no more fields. */
  closed: boolean;
}

/**
 * Lay out up to `want` fields, `kept` (fields that already have a farm) first and in their order,
 * then the best free spots in pick order (which is the unlock order). `fits` says if a field can go at
 * a local spot, `rise` how uneven its ground is. A strict pass keeps rows straight, at most the seed's
 * length, and 7 m apart; a loose pass (only when the strict one runs short) just avoids overlap.
 */
export function layoutFields(
  seed: number,
  want: number,
  kept: readonly FieldPick[],
  fits: (lx: number, lz: number) => boolean,
  rise: (lx: number, lz: number) => number,
): FieldPick[] {
  seed >>>= 0;
  const pref = PREFERRED[seed % PREFERRED.length]!;
  const rowMax = 2 + ((seed >>> 3) % 3);
  const inner = (seed >>> 5) & 1 ? 17 : 13;
  const phx = ((seed >>> 6) & 1) * 3.5;
  const phz = ((seed >>> 7) & 1) * 3.5;

  const chosen: FieldPick[] = kept.map((k) => ({ lx: k.lx, lz: k.lz }));
  if (chosen.length >= want) return chosen;

  // Rows of the kept fields: groups of touching fields.
  const rowOf: number[] = [];
  const rows: Row[] = [];
  for (let i = 0; i < chosen.length; i++) {
    if (rowOf[i] !== undefined) continue;
    const members = [i];
    rowOf[i] = rows.length;
    for (let q = 0; q < members.length; q++) {
      const a = chosen[members[q]!]!;
      for (let j = 0; j < chosen.length; j++) {
        if (rowOf[j] !== undefined) continue;
        const b = chosen[j]!;
        if (relation(a.lx, a.lz, b.lx, b.lz) !== TOUCH) continue;
        rowOf[j] = rows.length;
        members.push(j);
      }
    }
    const f0 = chosen[members[0]!]!;
    const alongX = members.every((m) => Math.abs(chosen[m]!.lz - f0.lz) < EPS);
    const alongZ = members.every((m) => Math.abs(chosen[m]!.lx - f0.lx) < EPS);
    const n = members.length;
    const axis = n === 1 ? -1 : alongX ? 0 : alongZ ? 1 : -1;
    rows.push({ n, axis, closed: (n > 1 && axis === -1) || n >= rowMax });
  }

  // Candidate spots on the lattice, in a fixed scan order.
  const cx: number[] = [];
  const cz: number[] = [];
  const base: number[] = [];
  const n = Math.ceil(FARM_RING_MAX / FIELD_STEP) + 1;
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const lx = i * FIELD_STEP + phx;
      const lz = j * FIELD_STEP + phz;
      const d = Math.hypot(lx, lz);
      if (d > FARM_RING_MAX) continue;
      if (Math.hypot(Math.max(0, Math.abs(lx) - FIELD_HALF), Math.max(0, Math.abs(lz) - FIELD_HALF)) < inner) continue;
      if (lz + FIELD_HALF > 0 && Math.abs(lx) - FIELD_HALF < DOOR_LANE) continue;
      if (chosen.some((k) => overlaps(lx, lz, k.lx, k.lz))) continue;
      if (!fits(lx, lz)) continue;
      cx.push(lx);
      cz.push(lz);
      base.push(d + (SIDE_WEIGHT * angleGap(Math.atan2(lx, lz), pref)) / Math.PI + RISE_WEIGHT * rise(lx, lz));
    }
  }
  const used = new Uint8Array(cx.length);

  // Strict pass: straight rows of touching fields, lanes between rows.
  while (chosen.length < want) {
    let best = -1;
    let bestScore = Infinity;
    let bestRow = -1;
    let bestAxis = -1;
    for (let c = 0; c < cx.length; c++) {
      if (used[c] === 1) continue;
      const lx = cx[c]!;
      const lz = cz[c]!;
      let ok = true;
      let join = -1;
      let joinAxis = -1;
      for (let k = 0; k < chosen.length; k++) {
        const s = chosen[k]!;
        const r = relation(lx, lz, s.lx, s.lz);
        if (r === APART) continue;
        if (r === CLASH) {
          ok = false;
          break;
        }
        const ri = rowOf[k]!;
        const row = rows[ri]!;
        const axis = Math.abs(lz - s.lz) < EPS ? 0 : 1;
        if (row.closed || row.n >= rowMax || (row.n >= 2 && row.axis !== axis) || (join !== -1 && join !== ri)) {
          ok = false;
          break;
        }
        join = ri;
        joinAxis = axis;
      }
      if (!ok) continue;
      const score = base[c]! - (join >= 0 ? ROW_BONUS : 0);
      if (score < bestScore) {
        bestScore = score;
        best = c;
        bestRow = join;
        bestAxis = joinAxis;
      }
    }
    if (best < 0) break;
    used[best] = 1;
    if (bestRow < 0) {
      bestRow = rows.length;
      rows.push({ n: 1, axis: -1, closed: false });
    } else {
      const row = rows[bestRow]!;
      row.n++;
      row.axis = bestAxis;
    }
    rowOf[chosen.length] = bestRow;
    chosen.push({ lx: cx[best]!, lz: cz[best]! });
  }

  // Loose pass: any spot that does not overlap a chosen field.
  while (chosen.length < want) {
    let best = -1;
    let bestScore = Infinity;
    for (let c = 0; c < cx.length; c++) {
      if (used[c] === 1) continue;
      const lx = cx[c]!;
      const lz = cz[c]!;
      let ok = true;
      let touch = false;
      for (const s of chosen) {
        if (overlaps(lx, lz, s.lx, s.lz)) {
          ok = false;
          break;
        }
        if (relation(lx, lz, s.lx, s.lz) === TOUCH) touch = true;
      }
      if (!ok) continue;
      const score = base[c]! - (touch ? ROW_BONUS : 0);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best < 0) break;
    used[best] = 1;
    chosen.push({ lx: cx[best]!, lz: cz[best]! });
  }
  return chosen;
}
