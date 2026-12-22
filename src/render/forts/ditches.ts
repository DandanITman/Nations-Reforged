// Castle ditches and moats on the ground (docs/TECH.md section 33.x, play-test rounds 3 and 4). The terrain
// mesh cannot be cut, so a ditch is drawn as a trench draped on it. The sim's pieces are straight rects on
// the 2 m nav grid, so drawn one by one they step and overlap; instead the pieces of a city are chained
// round the ring (by angle about their middle, broken at causeways), each wall's pieces are snapped to one
// straight line, the lines meet at their corners, and the line is resampled every metre and smoothed so
// the corners round off. One continuous ribbon follows that centre line with the trench cross-section: a
// soft edge that fades into the ground, a low spoil bank outside, a flat lip inside, sloped dark sides and
// a near-black floor. Smooth normals, leaned on the sides so the sun lights one side and shades the other.
// A chain that ends (a causeway, a gap) ends in a round, sloped cap. A site is a shallow outline that
// darkens and grows its bank with progress; a filled piece is a low patch of loose earth; a moat carries
// a water ribbon along the same line that rises with its city's flood. The look of each piece blends into
// the next over a couple of metres. Every ditch of the world is one merged mesh, rebuilt only when a
// piece's look changes (state, a tenth of progress, a twentieth of the flood); it is lit like the ground
// and shares the ground's fog of war. Enemy ditches show once the viewer has seen them.

import * as THREE from 'three';
import { DITCH } from '../../data/forts';
import { ditchFlooded, moatLevel } from '../../sim/forts';
import { surfaceAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { applyGroundFog, groundUniformsFor } from '../fog/groundShader';
import { lin, type RGB } from '../world/palette';

/** One ditch piece as render draws it. */
export interface DitchLook {
  x: number;
  z: number;
  rot: number;
  /** Length along the ditch and width across it (m). */
  w: number;
  d: number;
  /** 0 untouched site to 1 fully dug; ignored when filled. */
  dig: number;
  /** Water level 0 (dry) to 1 (a full moat). */
  water: number;
  /** Filled in by the enemy (razed). */
  filled: boolean;
  /** Pieces of one group (a city's ditch) are drawn as one smooth trench; none: the piece alone. */
  group?: number;
}

const BANK = lin(0x77703f);
const RIM = lin(0x6e5c40);
const LIP = lin(0x5e4a33);
const SIDE = lin(0x6e5238);
const FLOOR = lin(0x3a2d21);
const FRESH = lin(0x7d6447);
const LOOSE = lin(0x8a7458);
const WATER = lin(0x3f6c78);
const WATER_EDGE = lin(0x5d7f86);

/** Centre line samples this far apart (m). */
const STEP = 1;
/** Smoothing passes of the centre line (a 1-2-1 blur each): rounds the corners to a radius of about 5 m. */
const SMOOTH = 40;
/** Smoothing passes of the per-piece look along the line: a site or a filled piece blends over about 2 m. */
const SMOOTH_LOOK = 4;
/** Pieces whose ends lie further apart than this (m) are not chained: a causeway or undug ground. */
const LINK = DITCH.causeway * 0.6;
/** Pieces of one wall within this (m) of each other across the line are snapped to one straight line. */
const SNAP = 2.5;
/** Two lines meet at their crossing when it lies this near (m) both ends; else at the middle. */
const JOIN = 8;
/** A chain's end cap is centred this far (m) in from its last piece's end, so the dark cut ends at the edge. */
const TRIM = 1.5;
/** Rows in a round end cap. */
const CAP_ROWS = 6;
/** Spoil bank reach past the trench edge (m), its crest, and its height when fully dug (m). */
const BANK_OUT = 1.7;
const BANK_TOP = 1.1;
const BANK_H = 0.2;
/** Width of the hard step from the lip to the side (m). */
const CUT = 0.07;
/** Side width (m) from the rim down to the floor. */
const SIDE_W = 0.9;
/** Water lift above the ground (m). */
const WATER_Y = 0.09;

const mixRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Columns of the trench cross-section, from the inner foot to the outer one (symmetric about the line). */
const COLS = 12;
/** Columns of the water ribbon. */
const WCOLS = 4;

/** A row's cross-section: offset out of the ring (m), lift above the ground (m), colour and alpha, side lean. */
interface Profile {
  off: Float64Array;
  lift: Float64Array;
  /** r, g, b, a per column. */
  col: Float64Array;
  /** How far the normal leans toward the trench middle (0 none). */
  lean: Float64Array;
}

const profileOf = (n: number): Profile => ({ off: new Float64Array(n), lift: new Float64Array(n), col: new Float64Array(n * 4), lean: new Float64Array(n) });

/** One row's look along the line: dug share, filled share, water level, width. */
interface RowLook {
  dig: number;
  fill: number;
  water: number;
  d: number;
}

/**
 * The trench cross-section of a row into `out` (COLS columns; column k mirrors column COLS - 1 - k). The
 * inner half (city side) is a flat lip; the outer half carries the spoil bank. Both edges fade out (alpha
 * 0) so the cut blends into whatever ground lies under it; the lip itself is a sharp edge (CUT wide).
 */
function trenchProfile(look: RowLook, out: Profile): void {
  const hd = look.d * 0.5;
  const half = [hd + BANK_OUT, hd + BANK_TOP, hd + CUT, hd, hd - SIDE_W, hd - SIDE_W - 2 * CUT];
  const p = clamp01(look.dig);
  const f = clamp01(look.fill);
  const side = mixRGB(FRESH, SIDE, p);
  const floor = mixRGB(FRESH, FLOOR, 0.3 + 0.7 * p);
  const lip = mixRGB(FRESH, LIP, p);
  const innerCol: RGB[] = [RIM, RIM, lip, side, side, floor];
  const outerCol: RGB[] = [BANK, BANK, lip, side, side, floor];
  const innerLift = [0.03, 0.04, 0.06, 0.045, 0.035, 0.03];
  const outerLift = [0.03, 0.05 + BANK_H * p, 0.07, 0.045, 0.035, 0.03];
  const fillCol: RGB[] = [LOOSE, LOOSE, FRESH, FRESH, FRESH, FRESH];
  const fillLift = [0.03, 0.12, 0.09, 0.08, 0.07, 0.07];
  const alpha = [0, 1, 1, 1, 1, 1];
  const lean = [0, 0, 0, 1.1, 1.1, 0];
  for (let j = 0; j < 6; j++) {
    for (let s = 0; s < 2; s++) {
      const k = s === 0 ? j : COLS - 1 - j;
      out.off[k] = s === 0 ? -half[j]! : half[j]!;
      const lift = s === 0 ? innerLift[j]! : outerLift[j]!;
      out.lift[k] = lift + (fillLift[j]! - lift) * f;
      const c = mixRGB(s === 0 ? innerCol[j]! : outerCol[j]!, fillCol[j]!, f);
      out.col[k * 4] = c[0];
      out.col[k * 4 + 1] = c[1];
      out.col[k * 4 + 2] = c[2];
      out.col[k * 4 + 3] = alpha[j]!;
      out.lean[k] = lean[j]! * p * (1 - f);
    }
  }
}

/** The water ribbon's cross-section of a row into `out` (WCOLS columns, symmetric). */
function waterProfile(look: RowLook, out: Profile): void {
  const hd = look.d * 0.5;
  const w = clamp01(look.water);
  const reach = hd - SIDE_W + SIDE_W * w;
  const y = WATER_Y + 0.06 * w;
  const off = [-reach, -reach * 0.7, reach * 0.7, reach];
  const col = [WATER_EDGE, WATER, WATER, WATER_EDGE];
  const a = [0.75, 0.95, 0.95, 0.75];
  for (let k = 0; k < WCOLS; k++) {
    out.off[k] = off[k]!;
    out.lift[k] = y;
    out.col[k * 4] = col[k]![0];
    out.col[k * 4 + 1] = col[k]![1];
    out.col[k * 4 + 2] = col[k]![2];
    out.col[k * 4 + 3] = a[k]!;
    out.lean[k] = 0;
  }
}

// ---- The centre line ----

/** A piece as a directed segment: ends, direction along the chain, and its outward normal. */
interface Seg {
  look: DitchLook;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  ang: number;
}

function segOf(look: DitchLook): Seg {
  // Local x runs along the piece, local z out of the ring: world = (x + lx c + lz s, z - lx s + lz c).
  const tx = Math.cos(look.rot);
  const tz = -Math.sin(look.rot);
  const h = look.w * 0.5;
  return { look, x0: look.x - tx * h, z0: look.z - tz * h, x1: look.x + tx * h, z1: look.z + tz * h, tx, tz, nx: -tz, nz: tx, ang: 0 };
}

function flip(s: Seg): void {
  const x = s.x0;
  const z = s.z0;
  s.x0 = s.x1;
  s.z0 = s.z1;
  s.x1 = x;
  s.z1 = z;
  s.tx = -s.tx;
  s.tz = -s.tz;
}

const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A run of pieces drawn as one trench: in order along it, and whether it closes on itself. */
interface Chain {
  segs: Seg[];
  closed: boolean;
}

/** The pieces of one group in order round their middle, cut where the ends lie apart (causeways, gaps). */
export function chainsOf(looks: readonly DitchLook[]): Chain[] {
  const segs = looks.map(segOf);
  if (segs.length === 1) return [{ segs, closed: false }];
  let cx = 0;
  let cz = 0;
  for (const s of segs) {
    cx += s.look.x;
    cz += s.look.z;
  }
  cx /= segs.length;
  cz /= segs.length;
  for (const s of segs) {
    s.ang = Math.atan2(s.look.z - cz, s.look.x - cx);
    if (wrapAngle(Math.atan2(s.z1 - cz, s.x1 - cx) - Math.atan2(s.z0 - cz, s.x0 - cx)) < 0) flip(s);
  }
  segs.sort((a, b) => a.ang - b.ang || a.look.x - b.look.x || a.look.z - b.look.z);
  const n = segs.length;
  const cut: boolean[] = [];
  let anyCut = false;
  for (let i = 0; i < n; i++) {
    const a = segs[i]!;
    const b = segs[(i + 1) % n]!;
    const far = Math.hypot(b.x0 - a.x1, b.z0 - a.z1) > LINK;
    cut.push(far);
    if (far) anyCut = true;
  }
  if (!anyCut) return [{ segs, closed: n >= 3 }];
  const out: Chain[] = [];
  const first = cut.indexOf(true);
  let cur: Seg[] = [];
  for (let k = 1; k <= n; k++) {
    const i = (first + k) % n;
    cur.push(segs[i]!);
    if (cut[i]) {
      out.push({ segs: cur, closed: false });
      cur = [];
    }
  }
  return out;
}

/** One straight stretch of the centre line: direction, normal, offset across and its reach along. */
interface Run {
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  /** Sum of length x offset and of length, for the length-weighted offset. */
  vw: number;
  w: number;
  u0: number;
  u1: number;
}

const runV = (r: Run): number => r.vw / r.w;
const runX = (r: Run, u: number): number => r.tx * u + r.nx * runV(r);
const runZ = (r: Run, u: number): number => r.tz * u + r.nz * runV(r);

function runOf(s: Seg): Run {
  const v = s.nx * s.look.x + s.nz * s.look.z;
  return { tx: s.tx, tz: s.tz, nx: s.nx, nz: s.nz, vw: v * s.look.w, w: s.look.w, u0: s.tx * s.x0 + s.tz * s.z0, u1: s.tx * s.x1 + s.tz * s.z1 };
}

/** True when segment-or-run `b` lies on run `a`'s line (same way, offset within SNAP). */
function sameLine(a: Run, tx: number, tz: number, v: number): boolean {
  return a.tx * tx + a.tz * tz > 0.9998 && Math.abs(v - runV(a)) < SNAP;
}

/** Where two runs meet: their crossing when it is near both ends, else the middle of the gap. */
function joint(a: Run, b: Run): [number, number] {
  const ex = runX(a, a.u1);
  const ez = runZ(a, a.u1);
  const sx = runX(b, b.u0);
  const sz = runZ(b, b.u0);
  const cross = a.tx * b.tz - a.tz * b.tx;
  if (Math.abs(cross) > 0.15) {
    // e + s a.t = st + r b.t, solved for s.
    const s = ((sx - ex) * b.tz - (sz - ez) * b.tx) / cross;
    const x = ex + a.tx * s;
    const z = ez + a.tz * s;
    if (Math.hypot(x - ex, z - ez) < JOIN && Math.hypot(x - sx, z - sz) < JOIN) return [x, z];
  }
  return [(ex + sx) * 0.5, (ez + sz) * 0.5];
}

/** The raw centre line of a chain: each wall's pieces on one line, the lines meeting at their corners. */
function rawLine(chain: Chain): { pts: number[]; closed: boolean } {
  const runs: Run[] = [];
  for (const s of chain.segs) {
    const last = runs[runs.length - 1];
    const v = s.nx * s.look.x + s.nz * s.look.z;
    if (last !== undefined && sameLine(last, s.tx, s.tz, v)) {
      last.vw += v * s.look.w;
      last.w += s.look.w;
      last.u1 = Math.max(last.u1, s.tx * s.x1 + s.tz * s.z1);
    } else runs.push(runOf(s));
  }
  let closed = chain.closed;
  if (closed && runs.length > 1) {
    const a = runs[runs.length - 1]!;
    const b = runs[0]!;
    if (sameLine(b, a.tx, a.tz, runV(a))) {
      b.vw += a.vw;
      b.w += a.w;
      b.u0 = Math.min(b.u0, a.u0);
      runs.pop();
    }
  }
  if (runs.length < 2) closed = false;
  const pts: number[] = [];
  const m = runs.length;
  if (!closed) pts.push(runX(runs[0]!, runs[0]!.u0), runZ(runs[0]!, runs[0]!.u0));
  for (let i = 0; i + 1 < m; i++) pts.push(...joint(runs[i]!, runs[i + 1]!));
  if (closed) pts.unshift(...joint(runs[m - 1]!, runs[0]!));
  else pts.push(runX(runs[m - 1]!, runs[m - 1]!.u1), runZ(runs[m - 1]!, runs[m - 1]!.u1));
  return { pts, closed };
}

/** Points every STEP metres along a polyline (x, z pairs); a closed one does not repeat its first point. */
function resample(pts: readonly number[], closed: boolean): number[] {
  const n = pts.length / 2;
  const segs = closed ? n : n - 1;
  let total = 0;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    total += Math.hypot(pts[j * 2]! - pts[i * 2]!, pts[j * 2 + 1]! - pts[i * 2 + 1]!);
  }
  const count = Math.max(closed ? 3 : 2, Math.ceil(total / STEP) + (closed ? 0 : 1));
  const step = total / (closed ? count : count - 1);
  const out: number[] = [];
  let seg = 0;
  let segStart = 0;
  let segLen = n > 1 ? Math.hypot(pts[2]! - pts[0]!, pts[3]! - pts[1]!) : 0;
  for (let k = 0; k < count; k++) {
    const s = k * step;
    while (seg < segs - 1 && s > segStart + segLen) {
      segStart += segLen;
      seg++;
      const j = (seg + 1) % n;
      segLen = Math.hypot(pts[j * 2]! - pts[seg * 2]!, pts[j * 2 + 1]! - pts[seg * 2 + 1]!);
    }
    const j = (seg + 1) % n;
    const t = segLen > 1e-9 ? Math.min(1, Math.max(0, (s - segStart) / segLen)) : 0;
    out.push(pts[seg * 2]! + (pts[j * 2]! - pts[seg * 2]!) * t, pts[seg * 2 + 1]! + (pts[j * 2 + 1]! - pts[seg * 2 + 1]!) * t);
  }
  return out;
}

/** `passes` 1-2-1 blurs of an array of `dim`-wide items in place; an open one keeps its ends. */
function blur(a: number[], dim: number, closed: boolean, passes: number): void {
  const n = a.length / dim;
  if (n < 3) return;
  const tmp = a.slice();
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) continue;
      const l = (i - 1 + n) % n;
      const r = (i + 1) % n;
      for (let c = 0; c < dim; c++) tmp[i * dim + c] = 0.25 * a[l * dim + c]! + 0.5 * a[i * dim + c]! + 0.25 * a[r * dim + c]!;
    }
    for (let i = 0; i < a.length; i++) a[i] = tmp[i]!;
  }
}

/** An open line cut back by `trim` at each end (keeps at least a short middle). */
function trimLine(pts: number[], trim: number): number[] {
  const n = pts.length / 2;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i * 2]! - pts[i * 2 - 2]!, pts[i * 2 + 1]! - pts[i * 2 - 1]!));
  const total = cum[n - 1]!;
  const t = Math.max(0, Math.min(trim, (total - 0.5) * 0.5));
  if (t <= 0) return pts;
  const at = (s: number): [number, number] => {
    let i = 1;
    while (i < n - 1 && cum[i]! < s) i++;
    const len = cum[i]! - cum[i - 1]!;
    const f = len > 1e-9 ? (s - cum[i - 1]!) / len : 0;
    return [pts[i * 2 - 2]! + (pts[i * 2]! - pts[i * 2 - 2]!) * f, pts[i * 2 - 1]! + (pts[i * 2 + 1]! - pts[i * 2 - 1]!) * f];
  };
  const out: number[] = [...at(t)];
  for (let i = 0; i < n; i++) if (cum[i]! > t + 0.05 && cum[i]! < total - t - 0.05) out.push(pts[i * 2]!, pts[i * 2 + 1]!);
  out.push(...at(total - t));
  return out;
}

/** Distance squared from (x, z) to a segment. */
function segDist2(s: Seg, x: number, z: number): number {
  const dx = s.x1 - s.x0;
  const dz = s.z1 - s.z0;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - s.x0) * dx + (z - s.z0) * dz) / l2)) : 0;
  const ex = s.x0 + dx * t - x;
  const ez = s.z0 + dz * t - z;
  return ex * ex + ez * ez;
}

// ---- The mesh ----

/** Growing buffers of one merged geometry. */
class MeshWriter {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];
  /** Per vertex: the direction its normal leans (x, z) times how far. */
  readonly lean: number[] = [];
  private readonly map: MapData;

  constructor(map: MapData) {
    this.map = map;
  }

  /**
   * One row of `prof` about (px, pz): column k at off along the normal (nx, nz). In a cap (theta above 0)
   * the columns swing round the centre toward (ex, ez) on circles of their own offset, and the look blends
   * to the mean of each column and its mirror so the tip meets itself. Returns the row's first vertex.
   */
  row(prof: Profile, n: number, px: number, pz: number, nx: number, nz: number, theta = 0, ex = 0, ez = 0): number {
    const first = this.pos.length / 3;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    for (let k = 0; k < n; k++) {
      const o = prof.off[k]!;
      const m = n - 1 - k;
      const ao = Math.abs(o);
      const x = px + nx * o * c + ex * ao * s;
      const z = pz + nz * o * c + ez * ao * s;
      const lift = prof.lift[k]! + (0.5 * (prof.lift[k]! + prof.lift[m]!) - prof.lift[k]!) * s;
      this.pos.push(x, surfaceAt(this.map, x, z) + lift, z);
      for (let q = 0; q < 4; q++) {
        const v = prof.col[k * 4 + q]!;
        this.col.push(v + (0.5 * (v + prof.col[m * 4 + q]!) - v) * s);
      }
      // The side faces the trench middle: toward the centre of the row's circle.
      const sg = o < 0 ? -1 : 1;
      const l = prof.lean[k]!;
      this.lean.push(-(nx * sg * c + ex * s) * l, -(nz * sg * c + ez * s) * l);
    }
    return first;
  }

  /** Triangle a, b, c wound to face up; slivers are skipped. */
  tri(a: number, b: number, c: number): void {
    const p = this.pos;
    const e1x = p[b * 3]! - p[a * 3]!;
    const e1z = p[b * 3 + 2]! - p[a * 3 + 2]!;
    const e2x = p[c * 3]! - p[a * 3]!;
    const e2z = p[c * 3 + 2]! - p[a * 3 + 2]!;
    const ny = e1z * e2x - e1x * e2z;
    if (Math.abs(ny) < 1e-6) return;
    if (ny > 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }

  /** Quads between two rows of n columns. */
  stitch(r0: number, r1: number, n: number): void {
    for (let k = 0; k + 1 < n; k++) {
      this.tri(r0 + k, r0 + k + 1, r1 + k + 1);
      this.tri(r0 + k, r1 + k + 1, r1 + k);
    }
  }
}

/** A sampled centre line: points, unit normals out of the ring, unit directions along it, and each row's look. */
interface Line {
  pts: number[];
  nrm: number[];
  dir: number[];
  looks: RowLook[];
  closed: boolean;
}

/** One ribbon of `n` columns along the given rows of `line` in order; a ring closes on itself, else both ends are capped. */
function ribbon(out: MeshWriter, line: Line, at: readonly number[], ring: boolean, n: number, fill: (look: RowLook, p: Profile) => void): void {
  const prof = profileOf(n);
  const rows: number[] = [];
  for (const i of at) {
    fill(line.looks[i]!, prof);
    rows.push(out.row(prof, n, line.pts[i * 2]!, line.pts[i * 2 + 1]!, line.nrm[i * 2]!, line.nrm[i * 2 + 1]!));
  }
  for (let r = 0; r + 1 < rows.length; r++) out.stitch(rows[r]!, rows[r + 1]!, n);
  if (ring) {
    out.stitch(rows[rows.length - 1]!, rows[0]!, n);
    return;
  }
  // Round caps: rows that swing the cross-section round the end point, outward along the line.
  for (const [i, sg, edge] of [
    [at[0]!, -1, rows[0]!],
    [at[at.length - 1]!, 1, rows[rows.length - 1]!],
  ] as const) {
    fill(line.looks[i]!, prof);
    const ex = line.dir[i * 2]! * sg;
    const ez = line.dir[i * 2 + 1]! * sg;
    let prev = edge;
    for (let j = 1; j <= CAP_ROWS; j++) {
      const th = (j / CAP_ROWS) * Math.PI * 0.5;
      const r = out.row(prof, n, line.pts[i * 2]!, line.pts[i * 2 + 1]!, line.nrm[i * 2]!, line.nrm[i * 2 + 1]!, th, ex, ez);
      out.stitch(prev, r, n);
      prev = r;
    }
  }
}

/** The sampled, smoothed centre line of a chain with each row's look. */
function lineOf(chain: Chain): Line {
  const raw0 = rawLine(chain);
  let pts = resample(raw0.pts, raw0.closed);
  const closed = raw0.closed && pts.length >= 6;
  blur(pts, 2, closed, SMOOTH);
  if (!closed) pts = trimLine(resample(pts, false), TRIM);
  const n = pts.length / 2;
  const dir: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = closed ? (i - 1 + n) % n : Math.max(0, i - 1);
    const b = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
    let dx = pts[b * 2]! - pts[a * 2]!;
    let dz = pts[b * 2 + 1]! - pts[a * 2 + 1]!;
    const l = Math.hypot(dx, dz);
    if (l > 1e-9) {
      dx /= l;
      dz /= l;
    } else {
      dx = chain.segs[0]!.tx;
      dz = chain.segs[0]!.tz;
    }
    dir.push(dx, dz);
  }
  // Each row takes the look of the nearest piece, blurred along the line; the normal points out of the ring.
  const raw: number[] = [];
  let side = 0;
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2]!;
    const z = pts[i * 2 + 1]!;
    let best = chain.segs[0]!;
    let bd = Infinity;
    for (const s of chain.segs) {
      const d = segDist2(s, x, z);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    side += -dir[i * 2 + 1]! * best.nx + dir[i * 2]! * best.nz;
    const l = best.look;
    raw.push(l.filled ? 1 : clamp01(l.dig), l.filled ? 1 : 0, l.filled ? 0 : clamp01(l.water), l.d);
  }
  blur(raw, 4, closed, SMOOTH_LOOK);
  const sg = side < 0 ? -1 : 1;
  const nrm: number[] = [];
  const looks: RowLook[] = [];
  for (let i = 0; i < n; i++) {
    nrm.push(-dir[i * 2 + 1]! * sg, dir[i * 2]! * sg);
    looks.push({ dig: raw[i * 4]!, fill: raw[i * 4 + 1]!, water: raw[i * 4 + 2]!, d: raw[i * 4 + 3]! });
  }
  return { pts, nrm, dir, looks, closed };
}

/**
 * One merged geometry for the given pieces, draped on the map surface: per chain of pieces a smooth
 * trench ribbon, plus water ribbons where it is a moat. Attributes: position, color (linear rgba), normal.
 * Empty when there are no pieces.
 */
export function buildDitchGeometry(map: MapData, looks: readonly DitchLook[]): THREE.BufferGeometry {
  const out = new MeshWriter(map);
  const groups = new Map<number, DitchLook[]>();
  const alone: DitchLook[][] = [];
  for (const look of looks) {
    if (look.group === undefined) {
      alone.push([look]);
      continue;
    }
    let g = groups.get(look.group);
    if (g === undefined) groups.set(look.group, (g = []));
    g.push(look);
  }
  for (const list of [...groups.values(), ...alone]) {
    for (const chain of chainsOf(list)) {
      const line = lineOf(chain);
      const n = line.pts.length / 2;
      const all: number[] = [];
      for (let i = 0; i < n; i++) all.push(i);
      ribbon(out, line, all, line.closed, COLS, trenchProfile);
      // Water along each stretch of rows that is wet and not filled (on a ring, starting after a dry row).
      const wet = (i: number): boolean => line.looks[i]!.water > 0.01 && line.looks[i]!.fill < 0.5;
      let dry = -1;
      for (let i = n - 1; i >= 0 && dry < 0; i--) if (!wet(i)) dry = i;
      if (dry < 0) {
        ribbon(out, line, all, line.closed, WCOLS, waterProfile);
        continue;
      }
      const start = line.closed ? dry + 1 : 0;
      let run: number[] = [];
      for (let k = 0; k <= n; k++) {
        const i = (start + k) % n;
        if (k < n && wet(i)) {
          run.push(i);
          continue;
        }
        if (run.length > 1) ribbon(out, line, run, false, WCOLS, waterProfile);
        run = [];
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 4));
  const count = out.pos.length / 3;
  if (out.idx.length > 0) g.setIndex(count > 65535 ? new THREE.Uint32BufferAttribute(out.idx, 1) : new THREE.Uint16BufferAttribute(out.idx, 1));
  g.computeVertexNormals();
  // Lean the side normals toward the trench middle, so the sun lights one side and shades the other.
  const nor = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (nor !== undefined) {
    const a = nor.array as Float32Array;
    for (let v = 0; v < count; v++) {
      let x = a[v * 3]! + out.lean[v * 2]!;
      let y = a[v * 3 + 1]!;
      let z = a[v * 3 + 2]! + out.lean[v * 2 + 1]!;
      const l = Math.hypot(x, y, z) || 1;
      x /= l;
      y /= l;
      z /= l;
      a[v * 3] = x;
      a[v * 3 + 1] = y;
      a[v * 3 + 2] = z;
    }
  }
  return g;
}

/** How render draws ditch piece `b` now (into `out`). */
export function lookOfDitch(world: World, b: Building, out: DitchLook): DitchLook {
  out.x = b.x;
  out.z = b.z;
  out.rot = b.rot;
  out.w = b.w;
  // A drawbridge spans the gate's gap in the simulated ditch. Keep its water in the same
  // continuous ribbon whether the deck is down, raised, broken or being rebuilt.
  out.group = b.city >= 0 ? b.city : -1 - b.id;
  if (b.type === 'drawbridge') {
    out.d = DITCH.width;
    out.filled = false;
    out.dig = out.water = 1;
    return out;
  }
  out.d = b.d;
  out.filled = b.state === 'razed';
  const time = b.fort !== null && b.fort.buildTime > 0 ? b.fort.buildTime : 1;
  out.dig = b.state === 'done' ? 1 : b.state === 'site' ? Math.min(1, b.progress / time) : 0;
  out.water = b.state !== 'done' ? 0 : ditchFlooded(world, b) ? 1 : moatLevel(world, b.city);
  return out;
}

/** Draws every castle ditch of the world. Owned by the BuildingRenderer. */
export class DitchView {
  private readonly world: World;
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly scratch: DitchLook = { x: 0, z: 0, rot: 0, w: 0, d: 0, dig: 0, water: 0, filled: false, group: 0 };
  private sig = -1;
  /** Whose eyes the ditches are drawn for (-1: everything). */
  viewer = -1;
  /** Mesh builds so far (tests and debug). */
  builds = 0;
  /** Pieces in the mesh now (tests and debug). */
  count = 0;

  constructor(parent: THREE.Object3D, scene: THREE.Object3D, world: World) {
    this.world = world;
    // Soft edges (vertex alpha) blend the cut into the ground; drawn over it, so no depth writes.
    this.material = new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    applyGroundFog(this.material, groundUniformsFor(scene));
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.name = 'castle-ditches';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    parent.add(this.mesh);
  }

  /** True when the viewer may see ditch piece `b`: own, allied or seen before. */
  private shown(b: Building): boolean {
    const v = this.viewer;
    return v < 0 || b.owner === v || this.world.vision.buildingSeen(v, b);
  }

  /** Match the mesh to the sim's ditch pieces (cheap when nothing changed: one pass over the buildings). */
  sync(): void {
    const list = this.world.buildings;
    const look = this.scratch;
    let h = 0x811c9dc5;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if ((b.type !== 'ditch' && b.type !== 'drawbridge') || !this.shown(b)) continue;
      lookOfDitch(this.world, b, look);
      h = Math.imul(h ^ b.id, 0x01000193);
      h = Math.imul(h ^ (look.filled ? 7 : Math.round(look.dig * 10)), 0x01000193);
      h = Math.imul(h ^ Math.round(look.water * 20), 0x01000193);
      n++;
    }
    h >>>= 0;
    if (h === this.sig && n === this.count) return;
    this.sig = h;
    this.count = n;
    const looks: DitchLook[] = [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if ((b.type === 'ditch' || b.type === 'drawbridge') && this.shown(b)) looks.push(lookOfDitch(this.world, b, { ...look }));
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = buildDitchGeometry(this.world.map, looks);
    this.builds++;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
