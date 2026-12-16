// Plane geometry for the Fortify planner: convex hulls, grown (offset) polygons and polygon helpers.
// Polygons are flat arrays [x0, z0, x1, z1, ...]. "Positive" order has a positive signed area by the
// shoelace formula on (x, z); a ring walked in negative order has its outside on the +90 degree side
// of travel, which is forward(rot) for rot = atan2(-dz, dx) (pieces face out).

import { DITCH } from '../../data/forts';
import { CORNER_TURN, HULL_FLAT, HULL_MERGE, MITRE_MAX_TURN } from './tuning';

/** The deck straddles the middle of the moat in front of a Square Fort gate. */
export function drawbridgeCentre(x: number, z: number, rot: number, gateHalfDepth: number): { x: number; z: number } {
  const reach = gateHalfDepth + DITCH.gap + DITCH.width / 2;
  return { x: x + Math.sin(rot) * reach, z: z + Math.cos(rot) * reach };
}

/** Shoelace signed area of a closed polygon. */
export function signedArea(p: readonly number[]): number {
  const n = p.length >> 1;
  let a = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += p[i * 2]! * p[j * 2 + 1]! - p[j * 2]! * p[i * 2 + 1]!;
  }
  return a * 0.5;
}

/** Area centroid of a closed polygon (the vertex mean when it has no area). */
export function centroid(p: readonly number[]): { x: number; z: number } {
  const n = p.length >> 1;
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = p[i * 2]!;
    const z0 = p[i * 2 + 1]!;
    const x1 = p[j * 2]!;
    const z1 = p[j * 2 + 1]!;
    const c = x0 * z1 - x1 * z0;
    a += c;
    cx += (x0 + x1) * c;
    cz += (z0 + z1) * c;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0;
    let sz = 0;
    for (let i = 0; i < n; i++) {
      sx += p[i * 2]!;
      sz += p[i * 2 + 1]!;
    }
    return { x: sx / Math.max(1, n), z: sz / Math.max(1, n) };
  }
  return { x: cx / (3 * a), z: cz / (3 * a) };
}

/** Reverse a polygon's vertex order in place. */
export function reversePoly(p: number[]): number[] {
  const n = p.length >> 1;
  for (let i = 0, j = n - 1; i < j; i++, j--) {
    const x = p[i * 2]!;
    const z = p[i * 2 + 1]!;
    p[i * 2] = p[j * 2]!;
    p[i * 2 + 1] = p[j * 2 + 1]!;
    p[j * 2] = x;
    p[j * 2 + 1] = z;
  }
  return p;
}

/** Convex hull (Andrew's monotone chain) of flat points, in positive order. */
export function convexHull(pts: readonly number[]): number[] {
  const n = pts.length >> 1;
  const idx: number[] = [];
  for (let i = 0; i < n; i++) idx.push(i);
  idx.sort((a, b) => pts[a * 2]! - pts[b * 2]! || pts[a * 2 + 1]! - pts[b * 2 + 1]!);
  if (n < 3) return idx.flatMap((i) => [pts[i * 2]!, pts[i * 2 + 1]!]);
  const cross = (o: number, a: number, b: number): number =>
    (pts[a * 2]! - pts[o * 2]!) * (pts[b * 2 + 1]! - pts[o * 2 + 1]!) - (pts[a * 2 + 1]! - pts[o * 2 + 1]!) * (pts[b * 2]! - pts[o * 2]!);
  const lower: number[] = [];
  for (const i of idx) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, i) <= 0) lower.pop();
    lower.push(i);
  }
  const upper: number[] = [];
  for (let k = idx.length - 1; k >= 0; k--) {
    const i = idx[k]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, i) <= 0) upper.pop();
    upper.push(i);
  }
  lower.pop();
  upper.pop();
  const out: number[] = [];
  for (const i of lower.concat(upper)) out.push(pts[i * 2]!, pts[i * 2 + 1]!);
  return out;
}

/** Turn angle (radians, 0 = straight) at vertex i of a closed polygon. */
export function turnAt(p: readonly number[], i: number): number {
  const n = p.length >> 1;
  const a = (i + n - 1) % n;
  const b = (i + 1) % n;
  const ux = p[i * 2]! - p[a * 2]!;
  const uz = p[i * 2 + 1]! - p[a * 2 + 1]!;
  const vx = p[b * 2]! - p[i * 2]!;
  const vz = p[b * 2 + 1]! - p[i * 2 + 1]!;
  const lu = Math.hypot(ux, uz);
  const lv = Math.hypot(vx, vz);
  if (lu < 1e-9 || lv < 1e-9) return 0;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uz * vz) / (lu * lv))));
}

/**
 * Tidy a convex polygon: merge vertices closer than HULL_MERGE and drop near-straight ones, so the
 * ring gets clean corners instead of clusters of tiny turns.
 */
export function simplifyConvex(poly: readonly number[]): number[] {
  let p = poly.slice();
  for (let guard = 0; guard < 64; guard++) {
    const n = p.length >> 1;
    if (n <= 3) break;
    let drop = -1;
    for (let i = 0; i < n && drop < 0; i++) {
      const j = (i + 1) % n;
      if (Math.hypot(p[j * 2]! - p[i * 2]!, p[j * 2 + 1]! - p[i * 2 + 1]!) < HULL_MERGE) drop = turnAt(p, i) < turnAt(p, j) ? i : j;
    }
    for (let i = 0; i < n && drop < 0; i++) if (turnAt(p, i) < HULL_FLAT) drop = i;
    if (drop < 0) break;
    p = p.slice(0, drop * 2).concat(p.slice(drop * 2 + 2));
  }
  return p;
}

/** Outward unit normal of edge a to b of a positive-order polygon. */
function edgeNormal(p: readonly number[], a: number, b: number, out: { x: number; z: number }): void {
  const dx = p[b * 2]! - p[a * 2]!;
  const dz = p[b * 2 + 1]! - p[a * 2 + 1]!;
  const l = Math.hypot(dx, dz) || 1;
  out.x = dz / l;
  out.z = -dx / l;
}

/**
 * Grow a convex positive-order polygon by `margin` with mitred corners. Corners turning more than
 * MITRE_MAX_TURN are cut into two half turns. Returns the new polygon in positive order.
 */
export function offsetConvex(poly: readonly number[], margin: number): number[] {
  const n = poly.length >> 1;
  const out: number[] = [];
  const n1 = { x: 0, z: 0 };
  const n2 = { x: 0, z: 0 };
  const mitre = (ax: number, az: number, bx: number, bz: number, vx: number, vz: number): void => {
    const d = 1 + ax * bx + az * bz;
    const k = margin / Math.max(1e-6, d);
    out.push(vx + (ax + bx) * k, vz + (az + bz) * k);
  };
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n;
    const b = (i + 1) % n;
    edgeNormal(poly, a, i, n1);
    edgeNormal(poly, i, b, n2);
    const vx = poly[i * 2]!;
    const vz = poly[i * 2 + 1]!;
    const turn = Math.acos(Math.max(-1, Math.min(1, n1.x * n2.x + n1.z * n2.z)));
    if (turn <= MITRE_MAX_TURN) {
      mitre(n1.x, n1.z, n2.x, n2.z, vx, vz);
    } else {
      let mx = n1.x + n2.x;
      let mz = n1.z + n2.z;
      const ml = Math.hypot(mx, mz);
      if (ml < 1e-9) {
        mx = -n1.z;
        mz = n1.x;
      } else {
        mx /= ml;
        mz /= ml;
      }
      mitre(n1.x, n1.z, mx, mz, vx, vz);
      mitre(mx, mz, n2.x, n2.z, vx, vz);
    }
  }
  return out;
}

/** Which vertices of a closed polygon are corners (turn of at least CORNER_TURN). */
export function cornerFlags(p: readonly number[]): boolean[] {
  const n = p.length >> 1;
  const out: boolean[] = [];
  for (let i = 0; i < n; i++) out.push(turnAt(p, i) >= CORNER_TURN);
  return out;
}

/** True when (x, z) is inside the closed polygon (even-odd rule). */
export function pointInPoly(p: readonly number[], x: number, z: number): boolean {
  const n = p.length >> 1;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[i * 2]!;
    const zi = p[i * 2 + 1]!;
    const xj = p[j * 2]!;
    const zj = p[j * 2 + 1]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from (px, pz) to segment a to b. */
export function segDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-12 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + dx * t - px;
  const qz = az + dz * t - pz;
  return Math.sqrt(qx * qx + qz * qz);
}

/** Distance along a ray from (ox, oz) in unit direction (ux, uz) to the boundary of a convex polygon containing the origin. */
export function rayToConvex(p: readonly number[], ox: number, oz: number, ux: number, uz: number): number {
  const n = p.length >> 1;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[i * 2]! - ox;
    const az = p[i * 2 + 1]! - oz;
    const ex = p[j * 2]! - p[i * 2]!;
    const ez = p[j * 2 + 1]! - p[i * 2 + 1]!;
    const den = ux * ez - uz * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (ax * ez - az * ex) / den;
    const s = (ax * uz - az * ux) / den;
    if (t >= 0 && s >= -1e-9 && s <= 1 + 1e-9 && t < best) best = t;
  }
  return best === Infinity ? 0 : best;
}

/**
 * Walk the nav cells a segment crosses as a 4-connected chain (Amanatides and Woo; a corner crossing
 * steps along x first). Calls `visit(cx, cz, t)` with the middle of each cell's stretch, t in [0, 1].
 */
export function walkCells(
  cell: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  visit: (cx: number, cz: number, t: number) => void,
): void {
  const x0 = ax / cell;
  const z0 = az / cell;
  const x1 = bx / cell;
  const z1 = bz / cell;
  let cx = Math.floor(x0);
  let cz = Math.floor(z0);
  const ex = Math.floor(x1);
  const ez = Math.floor(z1);
  const dx = x1 - x0;
  const dz = z1 - z0;
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Infinity;
  let tMaxX = stepX > 0 ? (cx + 1 - x0) * tDeltaX : stepX < 0 ? (x0 - cx) * tDeltaX : Infinity;
  let tMaxZ = stepZ > 0 ? (cz + 1 - z0) * tDeltaZ : stepZ < 0 ? (z0 - cz) * tDeltaZ : Infinity;
  let tIn = 0;
  let guard = Math.abs(ex - cx) + Math.abs(ez - cz) + 2;
  while ((cx !== ex || cz !== ez) && guard-- > 0) {
    const tOut = Math.min(1, tMaxX <= tMaxZ ? tMaxX : tMaxZ);
    visit(cx, cz, (tIn + tOut) * 0.5);
    tIn = tOut;
    if (tMaxX <= tMaxZ) {
      cx += stepX;
      tMaxX += tDeltaX;
    } else {
      cz += stepZ;
      tMaxZ += tDeltaZ;
    }
  }
  visit(cx, cz, (tIn + 1) * 0.5);
}
