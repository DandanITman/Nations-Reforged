// Ring layout for render (docs/TECH.md 23.4): which way each piece faces (away from its ring's
// centre), how far each wall end reaches into a tower or up to a gate's side, and the
// joints where two walls meet at a bend. Plain functions over plain shapes, shared by the renderer and
// the Fortify ghost. Plus the instance matrix of a piece: walls and gates follow the ground along
// their length with a vertical shear, so neighbours meet at the same height.

import { heightAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import { groundLevel } from '../buildings/placement';
import type { Nominal } from './models';

export type PieceType = 'wall' | 'gate' | 'tower';

/** One piece for the layout pass. Inputs first, then the results the pass writes. */
export interface Shape {
  type: PieceType;
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  /** Ring id, or -1 (no ring: kept as placed). */
  ring: number;
  /** Display facing: forward(drot) points out of the ring. */
  drot: number;
  /** Wall end changes at local -x and +x (m): positive reaches further, negative stops short. */
  e0: number;
  e1: number;
  /** Distance to the ring centre (m), for the upgrade ripple. */
  dist: number;
}

export function newShape(): Shape {
  return { type: 'wall', x: 0, z: 0, rot: 0, w: 1, d: 1, h: 1, ring: -1, drot: 0, e0: 0, e1: 0, dist: 0 };
}

/** A joint at a bend between walls a and b (indices into the shapes list). */
export interface JointShape {
  x: number;
  z: number;
  rot: number;
  /** The thicker wall's thickness and the taller wall's height. */
  t: number;
  h: number;
  a: number;
  b: number;
}

/** Wall ends this close (m) are one joint. */
const JOINT_DIST = 0.75;
/** Bends below this (sine of the angle) need no joint: the two segments line up. */
const MIN_BEND = Math.sin((4 * Math.PI) / 180);
/** A wall or gate turns round when its facing points this far (cosine) toward its ring centre. */
const FLIP_COS = 0.25;
/** A wall end this close to a tower (m) runs into the tower's centre. */
const TOWER_REACH = 1.0;
/**
 * A wall end this close to a gate (m) ends at the gate's side: there a gatehouse's side blocks cover
 * it, or a gate's own wall stubs carry the same wall on to the passage without overlapping it (no
 * doubled faces to flicker), and both stand on the same ground height.
 */
const GATE_REACH = 0.6;

const wrap = (a: number): number => {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** True when (px, pz) is inside the footprint of s grown by `pad`. */
function inside(s: Shape, px: number, pz: number, pad: number): boolean {
  // Cheap reject first: outside a circle round the grown footprint (its half sides' sum reaches the corners).
  const dx = px - s.x;
  const dz = pz - s.z;
  const r = (s.w + s.d) / 2 + 2 * pad;
  if (dx * dx + dz * dz > r * r) return false;
  const c = Math.cos(s.rot);
  const n = Math.sin(s.rot);
  const lx = dx * c - dz * n;
  const lz = dx * n + dz * c;
  return Math.abs(lx) <= s.w / 2 + pad && Math.abs(lz) <= s.d / 2 + pad;
}

/**
 * Lay out the shapes: display facings, wall end changes and joints. Fills `joints` (reused, grown as
 * needed) and returns how many there are.
 */
export function analyze(shapes: readonly Shape[], joints: JointShape[]): number {
  // Ring centres.
  const centres = new Map<number, [number, number, number]>();
  for (const s of shapes) {
    if (s.ring < 0) continue;
    const c = centres.get(s.ring);
    if (c) {
      c[0] += s.x;
      c[1] += s.z;
      c[2]++;
    } else centres.set(s.ring, [s.x, s.z, 1]);
  }
  for (const s of shapes) {
    s.e0 = 0;
    s.e1 = 0;
    s.drot = s.rot;
    s.dist = 0;
    const c = s.ring >= 0 ? centres.get(s.ring) : undefined;
    if (!c || c[2] < 3) continue;
    const ox = s.x - c[0] / c[2];
    const oz = s.z - c[1] / c[2];
    s.dist = Math.hypot(ox, oz);
    if (s.dist < 0.5) continue;
    if (s.type === 'tower') {
      // Square towers keep their footprint: turn by quarter turns toward the outside.
      const want = Math.atan2(ox, oz);
      const step = Math.abs(s.w - s.d) < 0.05 ? Math.PI / 2 : Math.PI;
      let best = s.rot;
      let gap = Infinity;
      for (let a = s.rot; a < s.rot + Math.PI * 2 - 1e-6; a += step) {
        const g = Math.abs(wrap(a - want));
        if (g < gap) {
          gap = g;
          best = a;
        }
      }
      s.drot = best;
    } else if (Math.sin(s.rot) * ox + Math.cos(s.rot) * oz < -FLIP_COS * s.dist) {
      // Turn only pieces that clearly face the centre: a straight line (a border wall) keeps the
      // planner's facing, since its own centre lies on the line.
      s.drot = s.rot + Math.PI;
    }
  }

  // Towers and gates once, so each wall end checks only those.
  const towers: Shape[] = [];
  const gates: Shape[] = [];
  for (const s of shapes) {
    if (s.type === 'tower') towers.push(s);
    else if (s.type === 'gate') gates.push(s);
  }

  // Wall ends: into towers, short of gates, or free (joint candidates: wall index, end sign, x, z).
  const free: number[] = [];
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i]!;
    if (s.type !== 'wall') continue;
    const ux = Math.cos(s.drot);
    const uz = -Math.sin(s.drot);
    const h = s.w / 2;
    for (let sg = -1; sg <= 1; sg += 2) {
      const px = s.x + sg * h * ux;
      const pz = s.z + sg * h * uz;
      let e = NaN;
      for (let k = 0; k < towers.length; k++) {
        const t = towers[k]!;
        if (!inside(t, px, pz, TOWER_REACH)) continue;
        const along = (t.x - s.x) * ux + (t.z - s.z) * uz;
        e = Math.max(-h * 0.8, Math.min(Math.max(t.w, t.d), sg * along - h));
        break;
      }
      if (Number.isNaN(e)) {
        for (let k = 0; k < gates.length; k++) {
          const g = gates[k]!;
          if (!inside(g, px, pz, GATE_REACH)) continue;
          const along = (g.x - s.x) * ux + (g.z - s.z) * uz;
          e = Math.max(-h * 0.8, Math.min(1, sg * along - g.w / 2 - h));
          break;
        }
      }
      if (Number.isNaN(e)) {
        free.push(i, sg, px, pz);
        continue;
      }
      if (sg < 0) s.e0 = e;
      else s.e1 = e;
    }
  }

  // Joints at bends: free ends closer than JOINT_DIST pair up, found by a sweep over the ends by x.
  const m = free.length / 4;
  const order: number[] = [];
  for (let k = 0; k < m; k++) order.push(k * 4);
  order.sort((a, b) => free[a + 2]! - free[b + 2]!);
  const used = new Uint8Array(m);
  let n = 0;
  for (let oi = 0; oi < m; oi++) {
    const p = order[oi]!;
    if (used[p >> 2]) continue;
    const a = shapes[free[p]!]!;
    for (let oj = oi + 1; oj < m; oj++) {
      const q = order[oj]!;
      const dx = free[q + 2]! - free[p + 2]!;
      if (dx > JOINT_DIST) break;
      if (used[q >> 2] || free[q] === free[p]) continue;
      const dz = free[q + 3]! - free[p + 3]!;
      if (dx * dx + dz * dz > JOINT_DIST * JOINT_DIST) continue;
      const b = shapes[free[q]!]!;
      const cross = Math.abs(Math.cos(a.drot) * -Math.sin(b.drot) - -Math.sin(a.drot) * Math.cos(b.drot));
      used[p >> 2] = 1;
      used[q >> 2] = 1;
      if (cross < MIN_BEND) break;
      const sx = Math.sin(a.drot) + Math.sin(b.drot);
      const sz = Math.cos(a.drot) + Math.cos(b.drot);
      const j = joints[n] ?? { x: 0, z: 0, rot: 0, t: 0, h: 0, a: 0, b: 0 };
      joints[n++] = j;
      j.x = (free[p + 2]! + free[q + 2]!) / 2;
      j.z = (free[p + 3]! + free[q + 3]!) / 2;
      j.rot = sx * sx + sz * sz > 1e-4 ? Math.atan2(sx, sz) : a.drot;
      j.t = Math.max(a.d, b.d);
      j.h = Math.max(a.h, b.h);
      j.a = free[p]!;
      j.b = free[q]!;
      break;
    }
  }
  return n;
}

/**
 * Thickness a wall, gate or joint is drawn at: its footprint's, kept within a band around its style's
 * nominal thickness. Planned pieces have exactly the style's; pieces upgraded to a new era keep their
 * old footprint, and a palisade's 0.6 m (or a rampart's 6 m) would squash (or bloat) the new model.
 */
export function drawDepth(d: number, nominal: number): number {
  return Math.max(nominal * 0.75, Math.min(nominal * 1.35, d));
}

/** Where a placed piece stands: base height, end height difference, instance centre and culling sphere. */
export interface Placement {
  y: number;
  /** Ground height at the +x end minus the -x end (walls and gates). */
  dy: number;
  cx: number;
  cz: number;
  /** Culling sphere centre height and radius. */
  sy: number;
  r: number;
}

export function newPlacement(): Placement {
  return { y: 0, dy: 0, cx: 0, cz: 0, sy: 0, r: 1 };
}

/** Ground under a wall end, biased low over samples across the thickness (fx, fz is the facing). */
function endGround(map: MapData, px: number, pz: number, fx: number, fz: number, hd: number): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = -1; k <= 1; k++) {
    const h = heightAt(map, px + fx * hd * k, pz + fz * hd * k);
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  return lo + (hi - lo) * 0.35;
}

/**
 * Write the instance matrix of a piece into out[o .. o + 15]: centre (x, z), facing drot, its model's
 * nominal size scaled to L by D by H. With `follow`, the piece follows the ground along its length (a
 * vertical shear, so walls step down slopes and meet their neighbours' ends at the same height).
 * `reach` widens the culling sphere along x (gate side blocks).
 */
export function placePiece(out: Float32Array, o: number, map: MapData, x: number, z: number, drot: number, n: Nominal, L: number, D: number, H: number, follow: boolean, reach: number, p: Placement): void {
  const c = Math.cos(drot);
  const s = Math.sin(drot);
  const sx = L / n.len;
  const sy = H / n.hgt;
  const sz = D / n.dep;
  let y: number;
  let dy = 0;
  if (follow) {
    const hx = L / 2;
    const y0 = endGround(map, x - c * hx, z + s * hx, s, c, D / 2);
    const y1 = endGround(map, x + c * hx, z - s * hx, s, c, D / 2);
    dy = Math.max(-0.6 * L, Math.min(0.6 * L, y1 - y0));
    y = (y0 + y1) / 2;
  } else {
    y = groundLevel(map, x, z, drot, L, D);
  }
  out[o] = c * sx;
  out[o + 1] = dy / n.len;
  out[o + 2] = -s * sx;
  out[o + 3] = 0;
  out[o + 4] = 0;
  out[o + 5] = sy;
  out[o + 6] = 0;
  out[o + 7] = 0;
  out[o + 8] = s * sz;
  out[o + 9] = 0;
  out[o + 10] = c * sz;
  out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = y;
  out[o + 14] = z;
  out[o + 15] = 1;
  p.y = y;
  p.dy = dy;
  p.cx = x;
  p.cz = z;
  p.sy = y + H * 0.45;
  p.r = 0.5 * Math.hypot(L + 2 * reach, D + 2, H + Math.abs(dy)) + 1.5;
}
