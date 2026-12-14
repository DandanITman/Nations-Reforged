// Wall lines (docs/TECH.md section 23.3): a ring or an open line of points along the ground, read for
// the ground under it, cut into towers, gates and wall pieces, and the nav cells that seal it. Arc positions (m along the line) name every spot; closed rings wrap at `length`.

import { MAX_SEGMENT } from '../../data/forts';
import type { MapData } from '../map/types';
import { segDistance, walkCells } from './geom';
import { COVERED, FREE, GROUND, pointKind, WATER, type PointKind } from './terrain';
import { CHORD_DEV, DENSE, MIN_PIECE, SAMPLE } from './tuning';

/** Base samples of a line, with outward normals. */
export interface Samples {
  closed: boolean;
  x: number[];
  z: number[];
  nx: number[];
  nz: number[];
  /** Corner of the shape it was sampled from (a tower spot). */
  corner: boolean[];
  /** A vertex of the shape (the line runs straight between vertices). */
  vertex: boolean[];
}

/** A densified line: points at most DENSE apart with their arc positions and ground. */
export interface Line {
  closed: boolean;
  x: number[];
  z: number[];
  nx: number[];
  nz: number[];
  s: number[];
  kind: PointKind[];
  corner: boolean[];
  /** Arcs of the points where the line may bend (the shape's vertices and the ends), ascending. */
  bends: number[];
  length: number;
}

export type SpanType = 'wall' | 'gate' | 'tower';

/** A stretch of a line taken by one piece, from arc a to arc b (b may pass `length` on a ring). */
export interface Span {
  type: SpanType;
  a: number;
  b: number;
  /** Towers: how far the footprint sits out from the line along its normal (m), so it clears obstacles. */
  off?: number;
}

const emptySamples = (closed: boolean): Samples => ({ closed, x: [], z: [], nx: [], nz: [], corner: [], vertex: [] });

/**
 * Sample a closed polygon in negative order (outside on the +90 degree side of travel) about every
 * SAMPLE m, vertices included. Vertex normals bisect their edges' normals.
 */
export function samplePolygon(poly: readonly number[], corners: readonly boolean[]): Samples {
  const out = emptySamples(true);
  const n = poly.length >> 1;
  const enx: number[] = [];
  const enz: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = poly[j * 2]! - poly[i * 2]!;
    const dz = poly[j * 2 + 1]! - poly[i * 2 + 1]!;
    const l = Math.hypot(dx, dz) || 1;
    enx.push(-dz / l);
    enz.push(dx / l);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const p = (i + n - 1) % n;
    const x0 = poly[i * 2]!;
    const z0 = poly[i * 2 + 1]!;
    const dx = poly[j * 2]! - x0;
    const dz = poly[j * 2 + 1]! - z0;
    const k = Math.max(1, Math.round(Math.hypot(dx, dz) / SAMPLE));
    for (let t = 0; t < k; t++) {
      out.x.push(x0 + (dx * t) / k);
      out.z.push(z0 + (dz * t) / k);
      if (t === 0) {
        let bx = enx[p]! + enx[i]!;
        let bz = enz[p]! + enz[i]!;
        const bl = Math.hypot(bx, bz);
        if (bl < 1e-9) {
          bx = enx[i]!;
          bz = enz[i]!;
        } else {
          bx /= bl;
          bz /= bl;
        }
        out.nx.push(bx);
        out.nz.push(bz);
        out.corner.push(corners[i] === true);
        out.vertex.push(true);
      } else {
        out.nx.push(enx[i]!);
        out.nz.push(enz[i]!);
        out.corner.push(false);
        out.vertex.push(false);
      }
    }
  }
  return out;
}

/** Sample an open polyline (flat points) about every SAMPLE m; normals point to the +90 degree side. */
export function samplePolyline(pts: readonly number[]): Samples {
  const out = emptySamples(false);
  const n = pts.length >> 1;
  for (let i = 0; i < n - 1; i++) {
    const x0 = pts[i * 2]!;
    const z0 = pts[i * 2 + 1]!;
    const dx = pts[i * 2 + 2]! - x0;
    const dz = pts[i * 2 + 3]! - z0;
    const l = Math.hypot(dx, dz) || 1;
    const k = Math.max(1, Math.round(l / SAMPLE));
    for (let t = 0; t < k; t++) {
      out.x.push(x0 + (dx * t) / k);
      out.z.push(z0 + (dz * t) / k);
      out.nx.push(-dz / l);
      out.nz.push(dx / l);
      out.corner.push(t === 0 && i > 0);
      out.vertex.push(t === 0);
    }
  }
  if (n > 0) {
    const l = out.nx.length;
    out.x.push(pts[(n - 1) * 2]!);
    out.z.push(pts[(n - 1) * 2 + 1]!);
    out.nx.push(l > 0 ? out.nx[l - 1]! : 1);
    out.nz.push(l > 0 ? out.nz[l - 1]! : 0);
    out.corner.push(false);
    out.vertex.push(true);
  }
  return out;
}

/**
 * Points at most `step` (DENSE) apart along the samples, with arc positions and the ground under each.
 * The Fortify estimate passes Infinity: the samples themselves.
 */
export function densify(sm: Samples, map: MapData, covered?: (x: number, z: number) => boolean, step = DENSE): Line {
  const line: Line = { closed: sm.closed, x: [], z: [], nx: [], nz: [], s: [], kind: [], corner: [], bends: [], length: 0 };
  const n = sm.x.length;
  const segs = sm.closed ? n : n - 1;
  let s = 0;
  const add = (x: number, z: number, nx: number, nz: number, corner: boolean, bend: boolean): void => {
    const k = line.x.length;
    if (k > 0) s += Math.hypot(x - line.x[k - 1]!, z - line.z[k - 1]!);
    line.x.push(x);
    line.z.push(z);
    const l = Math.hypot(nx, nz) || 1;
    line.nx.push(nx / l);
    line.nz.push(nz / l);
    line.s.push(s);
    let kind = pointKind(map, x, z);
    if (covered !== undefined && covered(x, z)) kind = COVERED;
    line.kind.push(kind);
    line.corner.push(corner);
    if (bend) line.bends.push(s);
  };
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    const x0 = sm.x[i]!;
    const z0 = sm.z[i]!;
    const dx = sm.x[j]! - x0;
    const dz = sm.z[j]! - z0;
    const k = Math.max(1, Math.ceil(Math.hypot(dx, dz) / step));
    for (let t = 0; t < k; t++) {
      const f = t / k;
      add(
        x0 + dx * f,
        z0 + dz * f,
        sm.nx[i]! * (1 - f) + sm.nx[j]! * f,
        sm.nz[i]! * (1 - f) + sm.nz[j]! * f,
        t === 0 && sm.corner[i]!,
        t === 0 && (sm.vertex[i]! || i === 0),
      );
    }
  }
  if (!sm.closed && n > 0) add(sm.x[n - 1]!, sm.z[n - 1]!, sm.nx[n - 1]!, sm.nz[n - 1]!, false, true);
  const m = line.x.length;
  line.length = sm.closed && m > 0 ? s + Math.hypot(line.x[0]! - line.x[m - 1]!, line.z[0]! - line.z[m - 1]!) : s;
  return line;
}

/** Arc wrapped into [0, length) on a ring, clamped on an open line. */
export function wrapArc(line: Line, s: number): number {
  const L = line.length;
  if (!line.closed) return s < 0 ? 0 : s > L ? L : s;
  if (L <= 0) return 0;
  const r = s % L;
  return r < 0 ? r + L : r;
}

/** Shortest arc distance between two arc positions (around the ring when closed). */
export function arcDist(line: Line, a: number, b: number): number {
  const d = Math.abs(wrapArc(line, a) - wrapArc(line, b));
  return line.closed ? Math.min(d, line.length - d) : d;
}

/** Index k of the segment k to k + 1 holding arc s (s already wrapped). */
function segAt(line: Line, s: number): number {
  const arr = line.s;
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arr[mid]! <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The point at arc s, into `out`; also its outward normal. */
export function pointAt(line: Line, s: number, out: { x: number; z: number; nx: number; nz: number }): typeof out {
  const w = wrapArc(line, s);
  const n = line.x.length;
  const k = segAt(line, w);
  const j = k + 1 < n ? k + 1 : line.closed ? 0 : k;
  const s0 = line.s[k]!;
  const s1 = k + 1 < n ? line.s[k + 1]! : line.length;
  const f = s1 > s0 ? (w - s0) / (s1 - s0) : 0;
  out.x = line.x[k]! + (line.x[j]! - line.x[k]!) * f;
  out.z = line.z[k]! + (line.z[j]! - line.z[k]!) * f;
  const nx = line.nx[k]! + (line.nx[j]! - line.nx[k]!) * f;
  const nz = line.nz[k]! + (line.nz[j]! - line.nz[k]!) * f;
  const l = Math.hypot(nx, nz) || 1;
  out.nx = nx / l;
  out.nz = nz / l;
  return out;
}

const pa = { x: 0, z: 0, nx: 0, nz: 0 };
const pb = { x: 0, z: 0, nx: 0, nz: 0 };
const pc = { x: 0, z: 0, nx: 0, nz: 0 };

/** Ground under arc s. */
function kindAt(line: Line, map: MapData, s: number): PointKind {
  pointAt(line, s, pc);
  return pointKind(map, pc.x, pc.z);
}

/**
 * Arcs of the line points strictly between a and b (b may pass `length` on a ring), in order: the
 * points shifted back a lap (rings, when a is below 0), as they are, and a lap on (rings).
 */
function arcsBetween(line: Line, a: number, b: number): number[] {
  const out: number[] = [];
  const lo = a + 1e-6;
  const hi = b - 1e-6;
  if (line.closed && a < 0) pushShifted(line.s, -line.length, lo, hi, out);
  pushShifted(line.s, 0, lo, hi, out);
  if (line.closed) pushShifted(line.s, line.length, lo, hi, out);
  return out;
}

/** Push arr[k] + shift for every k with lo < arr[k] + shift < hi (arr ascending), found by binary search. */
function pushShifted(arr: readonly number[], shift: number, lo: number, hi: number, out: number[]): void {
  let l = 0;
  let h = arr.length;
  while (l < h) {
    const m = (l + h) >> 1;
    if (arr[m]! + shift > lo) h = m;
    else l = m + 1;
  }
  for (let k = l; k < arr.length; k++) {
    const s = arr[k]! + shift;
    if (!(s < hi)) break;
    out.push(s);
  }
}

/** True when every point between a and b (and both ends) is of an accepted kind. */
export function spanOn(line: Line, map: MapData, a: number, b: number, ok: (k: PointKind) => boolean): boolean {
  if (!ok(kindAt(line, map, a)) || !ok(kindAt(line, map, b))) return false;
  for (const s of arcsBetween(line, a, b)) if (!ok(kindAt(line, map, s))) return false;
  return true;
}

const isWallGround = (k: PointKind): boolean => k === GROUND || k === WATER;

/**
 * Quick ground test for the Fortify estimate (TECH 31): true when every line point from the one at or
 * before arc a to the first one at or after b stands on open ground. spanOn reads the ground at a and b
 * themselves; this reads the line's own points, which the estimate needs no closer than that.
 */
export function groundAround(line: Line, a: number, b: number): boolean {
  const n = line.s.length;
  if (n === 0) return false;
  const wa = wrapArc(line, a);
  let k = segAt(line, wa);
  let base = line.closed ? a - wa : 0;
  for (let guard = 0; guard <= n; guard++) {
    if (line.kind[k] !== GROUND) return false;
    if (line.s[k]! + base >= b) return true;
    k++;
    if (k >= n) {
      if (!line.closed) return true;
      k = 0;
      base += line.length;
    }
  }
  return true;
}

/**
 * Meters of the line on ground a wall can stand on (open ground or shallow water at both ends of a
 * stretch), for the Fortify estimate: cutWalls cuts its pieces from these stretches.
 */
export function wallGroundLength(line: Line): number {
  const n = line.x.length;
  const segs = line.closed ? n : n - 1;
  let m = 0;
  for (let k = 0; k < segs; k++) {
    const j = (k + 1) % n;
    if (!isWallGround(line.kind[k]!) || !isWallGround(line.kind[j]!)) continue;
    m += (k + 1 < n ? line.s[k + 1]! : line.length) - line.s[k]!;
  }
  return m;
}

/**
 * Largest distance of the line between a and b from the chord a to b. The line runs straight between
 * its bends and the distance to a segment is convex, so only the bends between a and b need checking.
 */
export function chordDeviation(line: Line, a: number, b: number): number {
  pointAt(line, a, pa);
  pointAt(line, b, pb);
  const lo = a + 1e-6;
  const hi = b - 1e-6;
  let worst = 0;
  if (line.closed && a < 0) worst = bendDeviation(line, -line.length, lo, hi, worst);
  worst = bendDeviation(line, 0, lo, hi, worst);
  if (line.closed) worst = bendDeviation(line, line.length, lo, hi, worst);
  return worst;
}

/** Largest distance from the chord pa to pb of the bends at arc + shift in (lo, hi), at least `worst`. */
function bendDeviation(line: Line, shift: number, lo: number, hi: number, worst: number): number {
  const arr = line.bends;
  let l = 0;
  let h = arr.length;
  while (l < h) {
    const m = (l + h) >> 1;
    if (arr[m]! + shift > lo) h = m;
    else l = m + 1;
  }
  for (let k = l; k < arr.length; k++) {
    const s = arr[k]! + shift;
    if (!(s < hi)) break;
    pointAt(line, s, pc);
    const d = segDistance(pc.x, pc.z, pa.x, pa.z, pb.x, pb.z);
    if (d > worst) worst = d;
  }
  return worst;
}

/**
 * Wall spans for the stretches no tower or gate takes (TECH 23.3): runs of open ground or shallow
 * water, cut into straight sections, then into equal pieces of at most MAX_SEGMENT m. Cliffs and deep
 * water are left open as free wall.
 */
export function cutWalls(line: Line, map: MapData, occupied: readonly Span[]): Span[] {
  const L = line.length;
  const occ = occupied.map((sp) => ({ a: sp.a, b: sp.b })).sort((p, q) => p.a - q.a);
  const gaps: [number, number][] = [];
  if (occ.length === 0) {
    gaps.push([0, L]);
  } else if (line.closed) {
    for (let i = 0; i < occ.length; i++) {
      const u = occ[i]!.b;
      const v = i + 1 < occ.length ? occ[i + 1]!.a : occ[0]!.a + L;
      if (v > u + 1e-6) gaps.push([u, v]);
    }
  } else {
    if (occ[0]!.a > 1e-6) gaps.push([0, occ[0]!.a]);
    for (let i = 0; i + 1 < occ.length; i++) if (occ[i + 1]!.a > occ[i]!.b + 1e-6) gaps.push([occ[i]!.b, occ[i + 1]!.a]);
    const last = occ[occ.length - 1]!.b;
    if (last < L - 1e-6) gaps.push([last, L]);
  }
  const out: Span[] = [];
  for (const [u, v] of gaps) {
    const q = [u, ...arcsBetween(line, u, v), v];
    let run: number[] = [];
    const flush = (): void => {
      if (run.length >= 2 && run[run.length - 1]! - run[0]! >= MIN_PIECE) sections(line, run, out);
      run = [];
    };
    for (const s of q) {
      if (isWallGround(kindAt(line, map, s))) run.push(s);
      else flush();
    }
    flush();
  }
  return out;
}

/** Split a run of arcs into straight sections, each cut into equal wall pieces. */
function sections(line: Line, q: readonly number[], out: Span[]): void {
  let i0 = 0;
  while (i0 < q.length - 1) {
    let j = i0 + 1;
    while (j + 1 < q.length && chordDeviation(line, q[i0]!, q[j + 1]!) <= CHORD_DEV) j++;
    const a = q[i0]!;
    const b = q[j]!;
    pointAt(line, a, pa);
    pointAt(line, b, pb);
    const chord = Math.hypot(pb.x - pa.x, pb.z - pa.z);
    const k = Math.max(1, Math.ceil(chord / MAX_SEGMENT - 1e-9));
    for (let t = 0; t < k; t++) {
      const s0 = a + ((b - a) * t) / k;
      const s1 = a + ((b - a) * (t + 1)) / k;
      if (s1 - s0 >= MIN_PIECE * 0.5) out.push({ type: 'wall', a: s0, b: s1 });
    }
    i0 = j;
  }
}

/** True when span sp covers arc s (around the ring when closed). */
function covers(line: Line, sp: Span, s: number): boolean {
  if (s >= sp.a - 1e-9 && s <= sp.b + 1e-9) return true;
  if (!line.closed) return false;
  const L = line.length;
  return (s + L >= sp.a - 1e-9 && s + L <= sp.b + 1e-9) || (s - L >= sp.a - 1e-9 && s - L <= sp.b + 1e-9);
}

/** Arc distance from s to the nearest end of span sp (0 inside). */
function spanGap(line: Line, sp: Span, s: number): number {
  if (covers(line, sp, s)) return 0;
  return Math.min(arcDist(line, s, sp.a), arcDist(line, s, sp.b));
}

/**
 * The nav cells that seal the line, per span: the 4-connected chain of cells the line crosses, each
 * given to the span over it (a gate wins), to the nearest span where no piece stands, and to none
 * where the line crosses blocked free wall (the terrain there blocks already). Neighbouring points always sit
 * in touching cells, so the chain plus the free wall closes the ring.
 */
export function sealCells(line: Line, map: MapData, spans: readonly Span[]): Int32Array[] {
  const nav = map.nav;
  const owner = new Map<number, number>();
  const n = line.x.length;
  const segs = line.closed ? n : n - 1;
  for (let k = 0; k < segs; k++) {
    const j = (k + 1) % n;
    const s0 = line.s[k]!;
    const s1 = k + 1 < n ? line.s[k + 1]! : line.length;
    const freeRun = line.kind[k] === FREE && line.kind[j] === FREE;
    walkCells(nav.cell, line.x[k]!, line.z[k]!, line.x[j]!, line.z[j]!, (cx, cz, t) => {
      if (!nav.inBounds(cx, cz)) return;
      const s = s0 + (s1 - s0) * t;
      let pick = -1;
      for (let i = 0; i < spans.length; i++) {
        if (!covers(line, spans[i]!, s)) continue;
        if (pick < 0 || spans[i]!.type === 'gate') pick = i;
      }
      if (pick < 0) {
        // Free wall blocks already, but the line between two free points can clip a walkable cell
        // (a ring resting on a cliff edge, round 16): that cell is sealed too.
        if (freeRun && !(nav.speed[nav.index(cx, cz)]! > 0)) return;
        let best = Infinity;
        for (let i = 0; i < spans.length; i++) {
          const g = spanGap(line, spans[i]!, s) + (spans[i]!.type === 'gate' ? 0.5 : 0);
          if (g < best) {
            best = g;
            pick = i;
          }
        }
        if (pick < 0) return;
      }
      const idx = nav.index(cx, cz);
      const cur = owner.get(idx);
      if (cur === undefined || (spans[pick]!.type === 'gate' && spans[cur]!.type !== 'gate')) owner.set(idx, pick);
    });
  }
  const lists: number[][] = spans.map(() => []);
  for (const [idx, i] of owner) lists[i]!.push(idx);
  return lists.map((l) => Int32Array.from(l));
}
