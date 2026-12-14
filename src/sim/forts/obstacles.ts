// What a wall must keep clear of (docs/TECH.md section 23.3): other buildings (by their own footprint
// size) and deposits by CLEAR, farms (walls may run along a field's edge), and the city's free farm
// slots. Free slots are soft: a close ring that cannot get round one runs over it, and the city's
// slots are planned again around the new walls (the slot moves, no farm is lost).

import { BUILDINGS } from '../../data/buildings';
import { RARE_RADIUS } from '../../data/rares';
import { circleHitsRect, rectDistance, rectsOverlap } from '../cities/geometry';
import type { City } from '../types';
import type { World } from '../World';
import { CLEAR } from './tuning';

const FIELD_HALF = BUILDINGS.farm.w * 0.5;

export interface Obstacles {
  /** Rotated rectangles: centre, half sizes, facing and the clearance pieces keep from them. */
  rx: number[];
  rz: number[];
  rhw: number[];
  rhd: number[];
  rrot: number[];
  rpad: number[];
  /** Free farm slots: kept clear where the ring can, never checked against single pieces. */
  rsoft: boolean[];
  /** Circles and their clearance. */
  cx: number[];
  cz: number[];
  cr: number[];
  cpad: number[];
}

/**
 * Obstacles whose reach comes within `reach` of the box [x0, x1] x [z0, z1]: every building except
 * the ids in `skip`, the map's deposits and the farm fields of `city` (when given).
 */
export function gatherObstacles(
  world: World,
  city: City | null,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  reach: number,
  skip: readonly number[] = [],
): Obstacles {
  const o: Obstacles = { rx: [], rz: [], rhw: [], rhd: [], rrot: [], rpad: [], rsoft: [], cx: [], cz: [], cr: [], cpad: [] };
  const near = (x: number, z: number, r: number): boolean =>
    x + r >= x0 - reach && x - r <= x1 + reach && z + r >= z0 - reach && z - r <= z1 + reach;
  const rect = (x: number, z: number, hw: number, hd: number, rot: number, pad: number, soft: boolean): void => {
    if (!near(x, z, Math.hypot(hw, hd))) return;
    o.rx.push(x);
    o.rz.push(z);
    o.rhw.push(hw);
    o.rhd.push(hd);
    o.rrot.push(rot);
    o.rpad.push(pad);
    o.rsoft.push(soft);
  };
  for (const b of world.buildings) {
    if (skip.includes(b.id)) continue;
    // Farms are open fields like the slots they stand on.
    rect(b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, b.type === 'farm' ? 0 : CLEAR, false);
  }
  for (const d of world.map.deposits) {
    if (!near(d.x, d.z, d.radius)) continue;
    o.cx.push(d.x);
    o.cz.push(d.z);
    o.cr.push(d.radius);
    o.cpad.push(CLEAR);
  }
  // Rare resources (TECH 31): no wall piece may stand on a site.
  for (const r of world.map.rares) {
    if (!near(r.x, r.z, RARE_RADIUS)) continue;
    o.cx.push(r.x);
    o.cz.push(r.z);
    o.cr.push(RARE_RADIUS);
    o.cpad.push(CLEAR);
  }
  if (city !== null) {
    for (const s of city.farmSlots) {
      // A slot with a farm is the farm building itself (above).
      if (s.building !== -1 && world.getBuilding(s.building) !== undefined) continue;
      rect(s.x, s.z, FIELD_HALF, FIELD_HALF, s.rot, 0, true);
    }
  }
  return o;
}

/** True when a circle of radius r at (x, z) comes within a (hard) obstacle's clearance. */
export function circleBlocked(o: Obstacles, x: number, z: number, r: number): boolean {
  for (let i = 0; i < o.rx.length; i++) {
    if (o.rsoft[i]) continue;
    if (circleHitsRect(x, z, r + o.rpad[i]!, o.rx[i]!, o.rz[i]!, o.rhw[i]!, o.rhd[i]!, o.rrot[i]!)) return true;
  }
  for (let i = 0; i < o.cx.length; i++) {
    const dx = x - o.cx[i]!;
    const dz = z - o.cz[i]!;
    const rr = r + o.cr[i]! + o.cpad[i]!;
    if (dx * dx + dz * dz < rr * rr) return true;
  }
  return false;
}

/**
 * True when a rotated rectangle comes within a (hard) obstacle's clearance plus `extra` (which may be
 * negative to allow some slack; it never lets a piece overlap an obstacle).
 */
export function rectBlocked(o: Obstacles, x: number, z: number, hw: number, hd: number, rot: number, extra = 0): boolean {
  for (let i = 0; i < o.rx.length; i++) {
    if (o.rsoft[i]) continue;
    const gap = Math.max(0, o.rpad[i]! + extra);
    if (rectsOverlap(x, z, hw, hd, rot, o.rx[i]!, o.rz[i]!, o.rhw[i]!, o.rhd[i]!, o.rrot[i]!, gap)) return true;
  }
  for (let i = 0; i < o.cx.length; i++) {
    if (rectDistance(o.cx[i]!, o.cz[i]!, x, z, hw, hd, rot) < o.cr[i]! + Math.max(0, o.cpad[i]! + extra)) return true;
  }
  return false;
}
