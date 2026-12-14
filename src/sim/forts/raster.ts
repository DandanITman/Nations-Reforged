// The ground a ring encloses, worked out on a fine raster (docs/TECH.md section 23.3). The base shape
// (the hull grown by the layout's margin, or a special's shape) meets the obstacles grown by the wall's
// clearance. An obstacle the ring line would cross is taken inside (the ring bends out around it) or,
// for close rings, left outside when the wall still fits between it and the city's buildings; a free
// farm slot a close ring cannot get round is run over (the city plans its slots again). The outline of
// the result is traced, simplified and handed back as a polygon in negative order. The work runs in
// chunks (TECH 31) so a plan can be made in time slices; a coarse raster serves the Fortify estimate.

import { offsetConvex, reversePoly, segDistance, signedArea } from './geom';
import type { Obstacles } from './obstacles';
import { rectDistance } from '../cities/geometry';
import { CHUNK_CELLS, runAll, type Work } from './work';

/** Raster cell size (m). */
const RES = 0.5;
/** How far the outline may move from the base shape (m), plus room at the raster edge. */
const GROW = 48;
/** Simplification tolerance (m). */
const TOL = 0.4;
/** Outline vertices closer than this merge (m). */
const MERGE = 1.2;
/** Obstacles grow this much more on the raster, so cell edges keep their full clearance (m). */
const BIAS = RES * 0.5;

export interface RegionOpts {
  /** Base shape, any order. */
  poly: readonly number[];
  /** Convex hull of the city's buildings (positive order); null when there is no core. */
  hull: readonly number[] | null;
  /** Obstacles grow by this much plus their own clearance (m): the wall's half thickness and the raster slack. */
  grow: number;
  /** The core is the hull grown by this much (m): the wall's half thickness and its clearance. */
  coreGrow: number;
  /** 'carve' leaves an obstacle outside when it keeps clear of the core; 'add' always takes it inside. */
  mode: 'carve' | 'add';
  /**
   * In 'carve' mode, run over every free farm slot instead of leaving the ones clear of the core out
   * (Renkaku keeps its box along the ridge; the slots are planned again after Fortify).
   */
  overSlots?: boolean;
  /** A point that must stay inside (the Town Hall door). */
  seed: { x: number; z: number };
}

/** Fill rows j0 to j1 - 1 of a polygon into a raster (cells whose centre is inside, even-odd). */
function fillRows(
  mask: Uint8Array,
  w: number,
  x0: number,
  z0: number,
  p: readonly number[],
  res: number,
  j0: number,
  j1: number,
  xs: number[],
): void {
  const n = p.length >> 1;
  for (let j = j0; j < j1; j++) {
    const z = z0 + (j + 0.5) * res;
    xs.length = 0;
    for (let i = 0, k = n - 1; i < n; k = i++) {
      const zi = p[i * 2 + 1]!;
      const zk = p[k * 2 + 1]!;
      if (zi > z === zk > z) continue;
      const xi = p[i * 2]!;
      const xk = p[k * 2]!;
      xs.push(xi + ((z - zi) * (xk - xi)) / (zk - zi));
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const a = Math.max(0, Math.ceil((xs[q]! - x0) / res - 0.5));
      const b = Math.min(w - 1, Math.floor((xs[q + 1]! - x0) / res - 0.5));
      for (let i = a; i <= b; i++) mask[j * w + i] = 1;
    }
  }
}

/** Fill a polygon into a raster in bands of rows, yielding between bands. */
export function* fillPoly(mask: Uint8Array, w: number, h: number, x0: number, z0: number, p: readonly number[], res: number): Work<void> {
  const xs: number[] = [];
  const band = Math.max(1, Math.floor(CHUNK_CELLS / Math.max(1, w)));
  for (let j = 0; j < h; j += band) {
    fillRows(mask, w, x0, z0, p, res, j, Math.min(h, j + band), xs);
    yield 'raster:fill';
  }
}

/** The raster frame: origin, cell size and dimensions. */
export interface Frame {
  x0: number;
  z0: number;
  res: number;
  w: number;
  h: number;
}

/**
 * Mark the cells of a grown rotated rectangle (centre distance to the rectangle under `e`) as `v`,
 * leaving hard cells (1) alone. The shape is convex, so each row's inside cells run unbroken between
 * the first and last found from either end. Returns the cells of its box (work done).
 */
export function markRect(
  solid: Uint8Array,
  f: Frame,
  v: number,
  rx: number,
  rz: number,
  hw: number,
  hd: number,
  rot: number,
  e: number,
  keepHard = true,
): number {
  const r = Math.hypot(hw, hd) + e;
  const { x0, z0, res, w, h } = f;
  const cx0 = rx - r;
  const cz0 = rz - r;
  const cx1 = rx + r;
  const cz1 = rz + r;
  const i0 = Math.max(0, Math.floor((cx0 - x0) / res));
  const j0 = Math.max(0, Math.floor((cz0 - z0) / res));
  const i1 = Math.min(w - 1, Math.floor((cx1 - x0) / res));
  const j1 = Math.min(h - 1, Math.floor((cz1 - z0) / res));
  for (let j = j0; j <= j1; j++) {
    const z = z0 + (j + 0.5) * res;
    let a = i0;
    while (a <= i1 && !(rectDistance(x0 + (a + 0.5) * res, z, rx, rz, hw, hd, rot) < e)) a++;
    if (a > i1) continue;
    let b = i1;
    while (b > a && !(rectDistance(x0 + (b + 0.5) * res, z, rx, rz, hw, hd, rot) < e)) b--;
    const row = j * w;
    for (let i = a; i <= b; i++) if (!keepHard || solid[row + i] !== 1) solid[row + i] = v;
  }
  return (i1 - i0 + 1) * (j1 - j0 + 1);
}

/** Mark the cells of a circle of radius r as v (1 by default: hard). Returns the cells of its box (work done). */
export function markCircle(solid: Uint8Array, f: Frame, cx: number, cz: number, r: number, v = 1): number {
  const { x0, z0, res, w, h } = f;
  const i0 = Math.max(0, Math.floor((cx - r - x0) / res));
  const j0 = Math.max(0, Math.floor((cz - r - z0) / res));
  const i1 = Math.min(w - 1, Math.floor((cx + r - x0) / res));
  const j1 = Math.min(h - 1, Math.floor((cz + r - z0) / res));
  const r2 = r * r;
  for (let j = j0; j <= j1; j++) {
    const z = z0 + (j + 0.5) * res;
    const dz2 = (z - cz) * (z - cz);
    let a = i0;
    for (; a <= i1; a++) {
      const x = x0 + (a + 0.5) * res;
      if ((x - cx) * (x - cx) + dz2 < r2) break;
    }
    if (a > i1) continue;
    let b = i1;
    for (; b > a; b--) {
      const x = x0 + (b + 0.5) * res;
      if ((x - cx) * (x - cx) + dz2 < r2) break;
    }
    const row = j * w;
    for (let i = a; i <= b; i++) solid[row + i] = v;
  }
  return (i1 - i0 + 1) * (j1 - j0 + 1);
}

/** Connected components (4-connected) of the obstacle cells, found in scan order. */
interface Comps {
  /** Component number + 1 of each cell (0: none yet). */
  label: Int32Array;
  queue: Int32Array;
  cells: number[][];
  kind: number[];
  touchesCore: boolean[];
}

/** Label the components that start at cells from to to - 1 (each found component is flooded whole). */
function labelRange(solid: Uint8Array, core: Uint8Array, w: number, n: number, cs: Comps, from: number, to: number): void {
  const { label, queue } = cs;
  for (let s0 = from; s0 < to; s0++) {
    const v = solid[s0]!;
    if (v === 0 || label[s0] !== 0) continue;
    const id = cs.cells.length + 1;
    const cells: number[] = [];
    let head = 0;
    let tail = 0;
    queue[tail++] = s0;
    label[s0] = id;
    let tc = false;
    while (head < tail) {
      const c = queue[head++]!;
      cells.push(c);
      if (core[c] === 1) tc = true;
      const ci = c % w;
      for (let k = 0; k < 4; k++) {
        const q = k === 0 ? (ci > 0 ? c - 1 : -1) : k === 1 ? (ci < w - 1 ? c + 1 : -1) : k === 2 ? c - w : c + w;
        if (q < 0 || q >= n || solid[q] !== v || label[q] !== 0) continue;
        label[q] = id;
        queue[tail++] = q;
      }
    }
    cs.cells.push(cells);
    cs.kind.push(v);
    cs.touchesCore.push(tc);
  }
}

/** The flood of the part holding the seed: cells kept, the queue and the lowest cell reached. */
interface Keep {
  keep: Uint8Array;
  queue: Int32Array;
  head: number;
  tail: number;
  top: number;
}

/** Flood up to `budget` cells of the kept part. False when it reached the raster edge (no ring). */
function keepSome(region: Uint8Array, w: number, h: number, k: Keep, budget: number): boolean {
  const { keep, queue } = k;
  let head = k.head;
  let tail = k.tail;
  let top = k.top;
  const end = head + budget;
  while (head < tail && head < end) {
    const c = queue[head++]!;
    const ci = c % w;
    const cj = (c - ci) / w;
    if (ci === 0 || cj === 0 || ci === w - 1 || cj === h - 1) return false;
    if (c < top) top = c;
    for (let d = 0; d < 4; d++) {
      const q = d === 0 ? c - 1 : d === 1 ? c + 1 : d === 2 ? c - w : c + w;
      if (region[q] === 0 || keep[q] === 1) continue;
      keep[q] = 1;
      queue[tail++] = q;
    }
  }
  k.head = head;
  k.tail = tail;
  k.top = top;
  return true;
}

/** Douglas-Peucker on points i..j of a flat polyline; keeps flags in `keep`. */
function dp(p: readonly number[], i: number, j: number, keep: Uint8Array, tol: number): void {
  if (j <= i + 1) return;
  let worst = -1;
  let at = -1;
  for (let k = i + 1; k < j; k++) {
    const d = segDistance(p[k * 2]!, p[k * 2 + 1]!, p[i * 2]!, p[i * 2 + 1]!, p[j * 2]!, p[j * 2 + 1]!);
    if (d > worst) {
      worst = d;
      at = k;
    }
  }
  if (worst <= tol) return;
  keep[at] = 1;
  dp(p, i, at, keep, tol);
  dp(p, at, j, keep, tol);
}

/** Simplify a closed polygon: Douglas-Peucker, then merge vertices closer than `merge`. */
function simplifyClosed(p: number[], tol: number, merge: number): number[] {
  const n = p.length >> 1;
  if (n <= 4) return p;
  // Split at vertex 0 and the vertex farthest from it.
  let far = 0;
  let fd = -1;
  for (let k = 1; k < n; k++) {
    const d = Math.hypot(p[k * 2]! - p[0]!, p[k * 2 + 1]! - p[1]!);
    if (d > fd) {
      fd = d;
      far = k;
    }
  }
  const ext = p.concat([p[0]!, p[1]!]);
  const keep = new Uint8Array(n + 1);
  keep[0] = 1;
  keep[far] = 1;
  keep[n] = 1;
  dp(ext, 0, far, keep, tol);
  dp(ext, far, n, keep, tol);
  const out: number[] = [];
  for (let k = 0; k < n; k++) if (keep[k]) out.push(p[k * 2]!, p[k * 2 + 1]!);
  // Drop the second vertex of the first close pair, again and again. Pairs before the last drop do not
  // change, so each search starts just before it.
  let from = 0;
  for (let guard = 0; guard < 256; guard++) {
    const m = out.length >> 1;
    if (m <= 3) break;
    let drop = -1;
    let at = 0;
    for (let k = from; k < m && drop < 0; k++) {
      const q = (k + 1) % m;
      if (Math.hypot(out[q * 2]! - out[k * 2]!, out[q * 2 + 1]! - out[k * 2 + 1]!) < merge) {
        drop = q;
        at = k;
      }
    }
    if (drop < 0) break;
    out.splice(drop * 2, 2);
    from = Math.max(0, at - 1);
  }
  return out;
}

/**
 * The outline of the ground a ring encloses: the base shape with every obstacle it crosses taken in or
 * (in 'carve' mode, when clear of the core) left out. Negative order. Null when the ring cannot close
 * within reach of the base shape or the seed ends up outside.
 */
export function regionOutline(o: Obstacles, op: RegionOpts): number[] | null {
  return runAll(regionOutlineWork(o, op));
}

/** The arrays of one fine raster, kept for the next one (planning would otherwise churn megabytes). */
interface RasterBufs {
  cells: number;
  region: Uint8Array;
  core: Uint8Array;
  solid: Uint8Array;
  label: Int32Array;
  queue: Int32Array;
  keep: Uint8Array;
}

/** Spare raster arrays: at most POOL_SETS sets, none over POOL_CELLS cells (plans in slices may hold one each). */
const pool: RasterBufs[] = [];
const POOL_SETS = 2;
const POOL_CELLS = 600_000;

/** Raster arrays of at least n cells, the first n cleared (the queue needs no clearing). */
function takeBufs(n: number): RasterBufs {
  for (let i = pool.length - 1; i >= 0; i--) {
    const b = pool[i]!;
    if (b.cells < n) continue;
    pool.splice(i, 1);
    b.region.fill(0, 0, n);
    b.core.fill(0, 0, n);
    b.solid.fill(0, 0, n);
    b.label.fill(0, 0, n);
    b.keep.fill(0, 0, n);
    return b;
  }
  const cells = Math.max(n, 1 << 16);
  return {
    cells,
    region: new Uint8Array(cells),
    core: new Uint8Array(cells),
    solid: new Uint8Array(cells),
    label: new Int32Array(cells),
    queue: new Int32Array(cells),
    keep: new Uint8Array(cells),
  };
}

function giveBufs(b: RasterBufs): void {
  if (b.cells > POOL_CELLS) return;
  if (pool.length >= POOL_SETS) {
    // Keep the bigger sets.
    let small = 0;
    for (let i = 1; i < pool.length; i++) if (pool[i]!.cells < pool[small]!.cells) small = i;
    if (pool[small]!.cells >= b.cells) return;
    pool.splice(small, 1);
  }
  pool.push(b);
}

/** regionOutline as work in chunks (TECH 31). */
export function* regionOutlineWork(o: Obstacles, op: RegionOpts): Work<number[] | null> {
  let bx0 = Infinity;
  let bz0 = Infinity;
  let bx1 = -Infinity;
  let bz1 = -Infinity;
  for (let i = 0; i < op.poly.length; i += 2) {
    bx0 = Math.min(bx0, op.poly[i]!);
    bx1 = Math.max(bx1, op.poly[i]!);
    bz0 = Math.min(bz0, op.poly[i + 1]!);
    bz1 = Math.max(bz1, op.poly[i + 1]!);
  }
  const x0 = Math.floor(bx0 - GROW);
  const z0 = Math.floor(bz0 - GROW);
  const w = Math.ceil((bx1 + GROW - x0) / RES);
  const h = Math.ceil((bz1 + GROW - z0) / RES);
  const bufs = takeBufs(w * h);
  try {
    return yield* settle(o, op, bufs, { x0, z0, res: RES, w, h });
  } finally {
    // Also when a plan is given up mid-way (its generator returned).
    giveBufs(bufs);
  }
}

/** The fine raster's work on arrays it was given: mark, settle and trace (regionOutlineWork). */
function* settle(o: Obstacles, op: RegionOpts, bufs: RasterBufs, frame: Frame): Work<number[] | null> {
  const { x0, z0, res, w, h } = frame;
  const n = w * h;
  const { region, core, solid } = bufs;
  yield* fillPoly(region, w, h, x0, z0, op.poly, res);
  if (op.hull !== null) yield* fillPoly(core, w, h, x0, z0, offsetConvex(op.hull, op.coreGrow), res);

  // Obstacles grown by `grow` plus their clearance: hard ones (1) and free farm slots (2).
  let work = 0;
  // Hard obstacles first, so a cell both hard and soft counts as hard.
  for (let pass = 1; pass <= 2; pass++) {
    for (let k = 0; k < o.rx.length; k++) {
      if ((o.rsoft[k] ? 2 : 1) !== pass) continue;
      work += markRect(solid, frame, pass, o.rx[k]!, o.rz[k]!, o.rhw[k]!, o.rhd[k]!, o.rrot[k]!, op.grow + o.rpad[k]! + BIAS);
      if (work >= CHUNK_CELLS) {
        work = 0;
        yield 'raster:mark';
      }
    }
    if (pass !== 1) continue;
    for (let k = 0; k < o.cx.length; k++) {
      work += markCircle(solid, frame, o.cx[k]!, o.cz[k]!, o.cr[k]! + op.grow + o.cpad[k]! + BIAS);
      if (work >= CHUNK_CELLS) {
        work = 0;
        yield 'raster:mark';
      }
    }
  }
  yield 'raster:mark';
  // Connected components of each kind (4-connected).
  const cs: Comps = { label: bufs.label, queue: bufs.queue, cells: [], kind: [], touchesCore: [] };
  for (let s0 = 0; s0 < n; s0 += CHUNK_CELLS) {
    labelRange(solid, core, w, n, cs, s0, Math.min(n, s0 + CHUNK_CELLS));
    yield 'raster:label';
  }
  const comps = cs.cells;
  const { kind, touchesCore } = cs;

  // Settle every obstacle the outline crosses: take it in, leave it out (close rings, clear of the
  // core), or for a free farm slot a close ring cannot get round, run over it.
  const settled = new Uint8Array(comps.length);
  for (let guard = 0; guard < 64; guard++) {
    let changed = false;
    for (let k = 0; k < comps.length; k++) {
      if (settled[k] === 1) continue;
      const cells = comps[k]!;
      let inside = 0;
      for (const c of cells) inside += region[c]!;
      if (inside === 0 || inside === cells.length) continue;
      const carve = op.mode === 'carve' && !touchesCore[k];
      if (op.mode === 'carve' && (!carve || op.overSlots === true) && kind[k] === 2) {
        settled[k] = 1;
        continue;
      }
      const v = carve ? 0 : 1;
      for (const c of cells) region[c] = v;
      changed = true;
    }
    yield 'raster:settle';
    if (!changed) break;
  }
  return yield* traceRegion(region, frame, op.seed, TOL, MERGE, bufs.queue, bufs.keep);
}

/**
 * The outline of the part of a region raster holding the seed (or the region cell nearest it within
 * 3 m), traced along cell edges and simplified (tolerance tol; vertices closer than merge merge).
 * Negative order. Null when that part reaches the raster edge or no region cell is near the seed.
 * The queue (and keep, cleared, when given) are scratch of at least the raster's size.
 */
export function* traceRegion(
  region: Uint8Array,
  f: Frame,
  seed: { x: number; z: number },
  tol: number,
  merge: number,
  queue: Int32Array,
  keepScratch?: Uint8Array,
): Work<number[] | null> {
  const { x0, z0, res, w, h } = f;
  const n = w * h;
  // Keep the part holding the seed; it must not reach the raster edge.
  const si = Math.floor((seed.x - x0) / res);
  const sj = Math.floor((seed.z - z0) / res);
  if (si < 0 || sj < 0 || si >= w || sj >= h) return null;
  let start = sj * w + si;
  if (region[start] === 0) {
    // The seed may sit on a carved cell; take the nearest region cell within 3 m.
    const r = Math.round(3 / res);
    let best = -1;
    let bd = Infinity;
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        const i = si + di;
        const j = sj + dj;
        if (i < 0 || j < 0 || i >= w || j >= h || region[j * w + i] === 0) continue;
        const d = di * di + dj * dj;
        if (d < bd) {
          bd = d;
          best = j * w + i;
        }
      }
    }
    if (best < 0) return null;
    start = best;
  }
  const kp: Keep = { keep: keepScratch ?? new Uint8Array(n), queue, head: 0, tail: 0, top: start };
  if (keepScratch === undefined) yield 'raster:alloc';
  kp.queue[kp.tail++] = start;
  kp.keep[start] = 1;
  while (kp.head < kp.tail) {
    if (!keepSome(region, w, h, kp, CHUNK_CELLS)) return null;
    yield 'raster:keep';
  }
  const keep = kp.keep;
  const top = kp.top;

  // Trace the outer boundary along cell edges, region on the right, from the top-left cell's north edge.
  const inK = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < w && j < h && keep[j * w + i] === 1;
  const ti = top % w;
  const tj = (top - ti) / w;
  const pts: number[] = [];
  let cx = ti;
  let cz = tj;
  let dx = 1;
  let dz = 0;
  const sx = cx;
  const sz = cz;
  for (let guard = 0; guard < n * 4; guard++) {
    // Cells ahead-left and ahead-right of the corner (cx, cz) heading (dx, dz). Right is (-dz, dx).
    const rx = -dz;
    const rz = dx;
    const frI = cx + Math.min(0, dx) + Math.min(0, rx);
    const frJ = cz + Math.min(0, dz) + Math.min(0, rz);
    const flI = cx + Math.min(0, dx) + Math.min(0, -rx);
    const flJ = cz + Math.min(0, dz) + Math.min(0, -rz);
    if (inK(flI, flJ)) {
      // Turn left.
      const t = dx;
      dx = dz;
      dz = -t;
    } else if (!inK(frI, frJ)) {
      // Turn right.
      const t = dx;
      dx = -dz;
      dz = t;
    }
    // Back at the start corner about to set off the same way: the loop is closed.
    if (guard > 0 && cx === sx && cz === sz && dx === 1 && dz === 0) break;
    pts.push(x0 + cx * res, z0 + cz * res);
    cx += dx;
    cz += dz;
  }
  yield 'raster:trace';
  // Drop the points in the middle of straight runs, then simplify.
  const m = pts.length >> 1;
  const runs: number[] = [];
  for (let k = 0; k < m; k++) {
    const a = (k + m - 1) % m;
    const b = (k + 1) % m;
    const ux = pts[k * 2]! - pts[a * 2]!;
    const uz = pts[k * 2 + 1]! - pts[a * 2 + 1]!;
    const vx = pts[b * 2]! - pts[k * 2]!;
    const vz = pts[b * 2 + 1]! - pts[k * 2 + 1]!;
    if (ux * vz - uz * vx !== 0) runs.push(pts[k * 2]!, pts[k * 2 + 1]!);
  }
  if (runs.length < 6) return null;
  const out = simplifyClosed(runs, tol, merge);
  if (out.length < 6) return null;
  if (signedArea(out) > 0) reversePoly(out);
  return out;
}
