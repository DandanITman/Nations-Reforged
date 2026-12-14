// The Fortify estimate's outline (docs/TECH.md section 31): the ground a ring encloses as the planner's
// fine raster settles it (raster.ts), decided on the obstacle shapes themselves: which obstacles touch
// each other (a field chain is one obstacle), which the base shape crosses, and which touch the city's
// core. The settled shapes are then painted on a coarse raster and traced. Exact shape tests keep the
// take-in or leave-out choices the fine raster makes, which a coarse raster alone gets wrong near edges.

import { rectDistance, rectsOverlap } from '../cities/geometry';
import { offsetConvex, pointInPoly, segDistance } from './geom';
import type { Obstacles } from './obstacles';
import { fillPoly, markCircle, markRect, traceRegion, type Frame, type RegionOpts } from './raster';
import { runAll } from './work';

/** The fine raster's extra growth of obstacles and its reach past the base shape (raster.ts). */
const BIAS = 0.25;
const GROW = 48;
/** Obstacles closer than this join on the fine raster (its 0.5 m cells touch across the gap). */
const JOIN = 0.5;
/** Joined obstacles overlapping less than this get a bridge painted, so coarse cells keep them joined (m). */
const BRIDGE = 2;
/** Spacing of the points read round an obstacle's edge (m). */
const EDGE_STEP = 1;

/** The obstacles grown as the fine raster grows them. */
interface Shapes {
  n: number;
  /** 1 hard, 2 soft (a free farm slot). */
  kind: Uint8Array;
  circle: Uint8Array;
  x: Float64Array;
  z: Float64Array;
  hw: Float64Array;
  hd: Float64Array;
  rot: Float64Array;
  /** Growth of a rectangle, radius of a circle (m). */
  e: Float64Array;
  /** Bounding radius (m). */
  br: Float64Array;
}

/** Scratch reused between calls (the estimate runs at once, never in slices). */
const scratch = {
  shapes: makeShapes(64),
  region: new Uint8Array(4096),
  keep: new Uint8Array(4096),
  queue: new Int32Array(4096),
};

function makeShapes(cap: number): Shapes {
  return {
    n: 0,
    kind: new Uint8Array(cap),
    circle: new Uint8Array(cap),
    x: new Float64Array(cap),
    z: new Float64Array(cap),
    hw: new Float64Array(cap),
    hd: new Float64Array(cap),
    rot: new Float64Array(cap),
    e: new Float64Array(cap),
    br: new Float64Array(cap),
  };
}

function shapesOf(o: Obstacles, grow: number, bx0: number, bz0: number, bx1: number, bz1: number): Shapes {
  const cap = o.rx.length + o.cx.length;
  if (scratch.shapes.kind.length < cap) scratch.shapes = makeShapes(Math.max(cap, scratch.shapes.kind.length * 2));
  const s = scratch.shapes;
  s.n = 0;
  const push = (kind: number, circle: boolean, x: number, z: number, hw: number, hd: number, rot: number, e: number, br: number): void => {
    // Only what lies on the fine raster (the base shape's box grown by GROW) is an obstacle there.
    if (x + br < bx0 - GROW || x - br > bx1 + GROW || z + br < bz0 - GROW || z - br > bz1 + GROW) return;
    const k = s.n++;
    s.kind[k] = kind;
    s.circle[k] = circle ? 1 : 0;
    s.x[k] = x;
    s.z[k] = z;
    s.hw[k] = hw;
    s.hd[k] = hd;
    s.rot[k] = rot;
    s.e[k] = e;
    s.br[k] = br;
  };
  for (let k = 0; k < o.rx.length; k++) {
    const e = grow + o.rpad[k]! + BIAS;
    push(o.rsoft[k] ? 2 : 1, false, o.rx[k]!, o.rz[k]!, o.rhw[k]!, o.rhd[k]!, o.rrot[k]!, e, Math.hypot(o.rhw[k]!, o.rhd[k]!) + e);
  }
  for (let k = 0; k < o.cx.length; k++) {
    const r = o.cr[k]! + grow + o.cpad[k]! + BIAS;
    push(1, true, o.cx[k]!, o.cz[k]!, 0, 0, 0, r, r);
  }
  return s;
}

/** Corners of shape k's rectangle, into out (8 numbers). */
function corners(s: Shapes, k: number, out: Float64Array): void {
  const c = Math.cos(s.rot[k]!);
  const n = Math.sin(s.rot[k]!);
  const hw = s.hw[k]!;
  const hd = s.hd[k]!;
  for (let q = 0; q < 4; q++) {
    const lx = q === 0 || q === 3 ? -hw : hw;
    const lz = q < 2 ? -hd : hd;
    out[q * 2] = s.x[k]! + lx * c + lz * n;
    out[q * 2 + 1] = s.z[k]! - lx * n + lz * c;
  }
}

const ca = new Float64Array(8);
const cb = new Float64Array(8);
const near = { x: 0, z: 0 };
/** Closest points of the last coreGap: p on shape a, q on shape b. */
const gap = { px: 0, pz: 0, qx: 0, qz: 0 };

/** The point of shape k's core (its rectangle, or a circle's centre) nearest (x, z), into `near`; returns the distance. */
function nearestOn(s: Shapes, k: number, x: number, z: number): number {
  const sx = s.x[k]!;
  const sz = s.z[k]!;
  if (s.circle[k] === 1) {
    near.x = sx;
    near.z = sz;
  } else {
    const c = Math.cos(s.rot[k]!);
    const n = Math.sin(s.rot[k]!);
    const dx = x - sx;
    const dz = z - sz;
    const hw = s.hw[k]!;
    const hd = s.hd[k]!;
    const lx = Math.max(-hw, Math.min(hw, dx * c - dz * n));
    const lz = Math.max(-hd, Math.min(hd, dx * n + dz * c));
    near.x = sx + lx * c + lz * n;
    near.z = sz - lx * n + lz * c;
  }
  return Math.hypot(x - near.x, z - near.z);
}

/** Distance between the cores of shapes a and b (0 when their rectangles overlap); closest points into `gap`. */
function coreGap(s: Shapes, a: number, b: number): number {
  if (s.circle[a] === 1) {
    const d = nearestOn(s, b, s.x[a]!, s.z[a]!);
    gap.px = s.x[a]!;
    gap.pz = s.z[a]!;
    gap.qx = near.x;
    gap.qz = near.z;
    return d;
  }
  if (s.circle[b] === 1) {
    const d = nearestOn(s, a, s.x[b]!, s.z[b]!);
    gap.px = near.x;
    gap.pz = near.z;
    gap.qx = s.x[b]!;
    gap.qz = s.z[b]!;
    return d;
  }
  if (rectsOverlap(s.x[a]!, s.z[a]!, s.hw[a]!, s.hd[a]!, s.rot[a]!, s.x[b]!, s.z[b]!, s.hw[b]!, s.hd[b]!, s.rot[b]!, 0)) {
    gap.px = gap.qx = (s.x[a]! + s.x[b]!) * 0.5;
    gap.pz = gap.qz = (s.z[a]! + s.z[b]!) * 0.5;
    return 0;
  }
  corners(s, a, ca);
  corners(s, b, cb);
  let best = Infinity;
  for (let q = 0; q < 4; q++) {
    let d = nearestOn(s, b, ca[q * 2]!, ca[q * 2 + 1]!);
    if (d < best) {
      best = d;
      gap.px = ca[q * 2]!;
      gap.pz = ca[q * 2 + 1]!;
      gap.qx = near.x;
      gap.qz = near.z;
    }
    d = nearestOn(s, a, cb[q * 2]!, cb[q * 2 + 1]!);
    if (d < best) {
      best = d;
      gap.px = near.x;
      gap.pz = near.z;
      gap.qx = cb[q * 2]!;
      gap.qz = cb[q * 2 + 1]!;
    }
  }
  return best;
}

/** Distance from (x, z) to the edges of a closed polygon. */
function edgeDistance(p: readonly number[], x: number, z: number): number {
  const n = p.length >> 1;
  let d = Infinity;
  for (let i = 0, j = n - 1; i < n; j = i++) d = Math.min(d, segDistance(x, z, p[j * 2]!, p[j * 2 + 1]!, p[i * 2]!, p[i * 2 + 1]!));
  return d;
}

/** True when grown shape k overlaps the convex polygon `core`. */
function touchesPoly(s: Shapes, k: number, core: readonly number[]): boolean {
  const x = s.x[k]!;
  const z = s.z[k]!;
  if (pointInPoly(core, x, z)) return true;
  if (s.circle[k] === 1) return edgeDistance(core, x, z) < s.e[k]!;
  const e = s.e[k]!;
  corners(s, k, ca);
  for (let q = 0; q < 4; q++) {
    const px = ca[q * 2]!;
    const pz = ca[q * 2 + 1]!;
    if (pointInPoly(core, px, pz) || edgeDistance(core, px, pz) < e) return true;
  }
  for (let i = 0; i < core.length; i += 2) {
    if (rectDistance(core[i]!, core[i + 1]!, x, z, s.hw[k]!, s.hd[k]!, s.rot[k]!) < e) return true;
  }
  return false;
}

/** Points round the edge of grown shape k about every EDGE_STEP m, each passed to `visit`. */
function edgePoints(s: Shapes, k: number, visit: (x: number, z: number) => void): void {
  const x = s.x[k]!;
  const z = s.z[k]!;
  const e = s.e[k]!;
  if (s.circle[k] === 1) {
    const m = Math.max(8, Math.ceil((2 * Math.PI * e) / EDGE_STEP));
    for (let q = 0; q < m; q++) {
      const a = (q / m) * Math.PI * 2;
      visit(x + Math.sin(a) * e, z + Math.cos(a) * e);
    }
    return;
  }
  const c = Math.cos(s.rot[k]!);
  const n = Math.sin(s.rot[k]!);
  const hw = s.hw[k]!;
  const hd = s.hd[k]!;
  const at = (lx: number, lz: number): void => visit(x + lx * c + lz * n, z - lx * n + lz * c);
  // Straight sides pushed out by e, and quarter circles of radius e at the corners.
  const mw = Math.max(1, Math.ceil((2 * hw) / EDGE_STEP));
  const md = Math.max(1, Math.ceil((2 * hd) / EDGE_STEP));
  for (let q = 0; q < mw; q++) {
    const lx = -hw + (2 * hw * q) / mw;
    at(lx, -hd - e);
    at(-lx, hd + e);
  }
  for (let q = 0; q < md; q++) {
    const lz = -hd + (2 * hd * q) / md;
    at(hw + e, lz);
    at(-hw - e, -lz);
  }
  for (let q = 0; q < 4; q++) {
    const sx = q === 0 || q === 3 ? -1 : 1;
    const sz = q < 2 ? -1 : 1;
    for (const t of [0.25, 0.5, 0.75]) {
      const a = (t * Math.PI) / 2;
      at(sx * (hw + Math.cos(a) * e), sz * (hd + Math.sin(a) * e));
    }
  }
}

/** Union-find root. */
function root(parent: Int32Array, k: number): number {
  while (parent[k] !== k) {
    parent[k] = parent[parent[k]!]!;
    k = parent[k]!;
  }
  return k;
}

/**
 * The outline regionOutline would trace (TECH 23.3), settled on the shapes and traced on a `res` m
 * raster. Negative order. Null where the fine raster would find none (the ring cannot close within
 * reach, or the seed ends up outside).
 */
export function roughOutline(o: Obstacles, op: RegionOpts, res: number): number[] | null {
  const poly = op.poly;
  let bx0 = Infinity;
  let bz0 = Infinity;
  let bx1 = -Infinity;
  let bz1 = -Infinity;
  for (let i = 0; i < poly.length; i += 2) {
    bx0 = Math.min(bx0, poly[i]!);
    bx1 = Math.max(bx1, poly[i]!);
    bz0 = Math.min(bz0, poly[i + 1]!);
    bz1 = Math.max(bz1, poly[i + 1]!);
  }
  const s = shapesOf(o, op.grow, bx0, bz0, bx1, bz1);
  const n = s.n;
  // Obstacles that touch form one (the raster's components): hard ones, and free farm slots apart.
  const parent = new Int32Array(n);
  for (let k = 0; k < n; k++) parent[k] = k;
  // Joined pairs that barely overlap: shape a, then p and q (closest core points) and the bridge radius.
  const bridges: number[] = [];
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      if (s.kind[a] !== s.kind[b]) continue;
      const dx = s.x[a]! - s.x[b]!;
      const dz = s.z[a]! - s.z[b]!;
      const reach = s.br[a]! + s.br[b]! + JOIN;
      if (dx * dx + dz * dz >= reach * reach) continue;
      const d = coreGap(s, a, b);
      const grown = s.e[a]! + s.e[b]!;
      if (d >= grown + JOIN) continue;
      if (d > grown - BRIDGE) bridges.push(a, gap.px, gap.pz, gap.qx, gap.qz, Math.min(s.e[a]!, s.e[b]!));
      const ra = root(parent, a);
      const rb = root(parent, b);
      if (ra !== rb) parent[rb] = ra;
    }
  }
  // Which part of the base shape each obstacle covers, and which touch the city's core.
  const inside = new Uint8Array(n);
  const outside = new Uint8Array(n);
  const core = new Uint8Array(n);
  // Shapes wholly inside the base shape: taking them in changes nothing.
  const within = new Uint8Array(n);
  const coreShape = op.hull !== null && op.mode === 'carve' ? offsetConvex(op.hull, op.coreGrow) : null;
  for (let k = 0; k < n; k++) {
    const r = root(parent, k);
    const near = edgeDistance(poly, s.x[k]!, s.z[k]!) <= s.br[k]!;
    if (!near) {
      if (pointInPoly(poly, s.x[k]!, s.z[k]!)) {
        inside[r] = 1;
        within[k] = 1;
      } else {
        outside[r] = 1;
      }
    } else {
      edgePoints(s, k, (x, z) => {
        if (pointInPoly(poly, x, z)) inside[r] = 1;
        else outside[r] = 1;
      });
    }
    if (coreShape !== null && core[r] === 0 && touchesPoly(s, k, coreShape)) core[r] = 1;
  }
  // Settle each obstacle the base shape crosses: 1 take it in, 2 leave it out (raster.ts rules).
  const fate = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    if (parent[k] !== k || inside[k] === 0 || outside[k] === 0) continue;
    const carve = op.mode === 'carve' && core[k] === 0;
    if (op.mode === 'carve' && (!carve || op.overSlots === true) && s.kind[k] === 2) continue;
    fate[k] = carve ? 2 : 1;
  }
  // Paint the settled ground on a coarse raster round the base shape and what it takes in.
  let x0 = bx0;
  let z0 = bz0;
  let x1 = bx1;
  let z1 = bz1;
  for (let k = 0; k < n; k++) {
    if (fate[root(parent, k)] !== 1 || within[k] === 1) continue;
    const br = s.br[k]!;
    x0 = Math.min(x0, s.x[k]! - br);
    x1 = Math.max(x1, s.x[k]! + br);
    z0 = Math.min(z0, s.z[k]! - br);
    z1 = Math.max(z1, s.z[k]! + br);
  }
  // Taken in past the fine raster's reach: there the ring could not close.
  if (x0 < bx0 - GROW + 1 || z0 < bz0 - GROW + 1 || x1 > bx1 + GROW - 1 || z1 > bz1 + GROW - 1) return null;
  const pad = res * 3;
  const fx = Math.floor(x0 - pad);
  const fz = Math.floor(z0 - pad);
  const f: Frame = { x0: fx, z0: fz, res, w: Math.ceil((x1 + pad - fx) / res), h: Math.ceil((z1 + pad - fz) / res) };
  const cells = f.w * f.h;
  if (scratch.region.length < cells) {
    const size = Math.max(cells, scratch.region.length * 2);
    scratch.region = new Uint8Array(size);
    scratch.keep = new Uint8Array(size);
    scratch.queue = new Int32Array(size);
  }
  const region = scratch.region;
  region.fill(0, 0, cells);
  scratch.keep.fill(0, 0, cells);
  runAll(fillPoly(region, f.w, f.h, f.x0, f.z0, poly, res));
  for (const want of [1, 2]) {
    for (let k = 0; k < n; k++) {
      if (fate[root(parent, k)] !== want || (want === 1 && within[k] === 1)) continue;
      const v = want === 1 ? 1 : 0;
      if (s.circle[k] === 1) markCircle(region, f, s.x[k]!, s.z[k]!, s.e[k]!, v);
      else markRect(region, f, v, s.x[k]!, s.z[k]!, s.hw[k]!, s.hd[k]!, s.rot[k]!, s.e[k]!, false);
    }
  }
  // What is taken in stays in one piece across gaps the coarse cells would open.
  for (let i = 0; i < bridges.length; i += 6) {
    if (fate[root(parent, bridges[i]!)] !== 1) continue;
    const px = bridges[i + 1]!;
    const pz = bridges[i + 2]!;
    const qx = bridges[i + 3]!;
    const qz = bridges[i + 4]!;
    const half = Math.hypot(qx - px, qz - pz) * 0.5;
    markRect(region, f, 1, (px + qx) * 0.5, (pz + qz) * 0.5, half, 0, Math.atan2(-(qz - pz), qx - px), bridges[i + 5]!, false);
  }
  return runAll(traceRegion(region, f, op.seed, res * 0.8, res * 2.4, scratch.queue, scratch.keep));
}
