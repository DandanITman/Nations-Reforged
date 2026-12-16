// Rings and wall lines turned into pieces (docs/TECH.md section 23.3): gates on the sides that face
// other own cities, the map centre and the nearest start areas; towers at corners and every
// towerSpacing m; walls between them; every piece clear of buildings, deposits and farm fields.

import { BUILDINGS } from '../../data/buildings';
import type { FortStyle } from '../../data/forts';
import type { MapData } from '../map/types';
import type { City } from '../types';
import type { World } from '../World';
import type { PlannedPiece } from './index';
import { drawbridgeCentre, turnAt } from './geom';
import {
  arcDist,
  chordDeviation,
  cutWalls,
  densify,
  groundAround,
  wallGroundLength,
  pointAt,
  samplePolygon,
  sealCells,
  spanOn,
  wrapArc,
  type Line,
  type Samples,
  type Span,
  type SpanType,
} from './line';
import { rectsOverlap } from '../cities/geometry';
import { lineSides, sideReached, type LineSides } from './flood';
import { rectBlocked, type Obstacles } from './obstacles';
import { regionOutlineWork } from './raster';
import { FREE, GROUND, pointKind, WATER, type PointKind } from './terrain';
import {
  CHORD_DEV,
  CLEAR,
  CORNER_GAP,
  CORNER_SNAP,
  CORNER_TURN,
  ENEMY_SIDE,
  ENEMY_SPACING,
  FLANK_SHIFT,
  GATE_HEIGHT,
  GATE_MERGE,
  GATE_MIN_GAP,
  GATE_SEARCH,
  RING_SLACK,
  SHARP_TURN,
  TOWER_SHIFT,
  WALL_NUDGE,
  WALL_SLACK,
} from './tuning';
import { runAll, type Work } from './work';

/** What every line of one plan shares: the owner, the wall style and its sizes, the obstacles. */
export interface Ctx {
  world: World;
  map: MapData;
  owner: number;
  city: City | null;
  style: FortStyle;
  era: number;
  /** Tower side, gate width and depth, wall thickness (m). */
  tower: number;
  gateW: number;
  gateD: number;
  thick: number;
  o: Obstacles;
  /**
   * The Fortify estimate's quick checks (TECH 31): ground read from the line's own points, a line of the
   * samples alone, walls measured along the ground. Never set for a plan.
   */
  lite?: boolean;
  /** Why the last line that failed found no room, in plain words for the Fortify menu (round 16). */
  why?: string;
}

/** Reasons a ring finds no room (round 16: the Fortify menu says why instead of a silent grey button). */
export const WHY_CROWDED = 'Buildings and rocks crowd the ring here';
export const WHY_NO_GATE = 'No open ground for a gate';
export const WHY_TOO_CLOSE = 'Buildings stand too close for a wall';
export const WHY_NO_WAY_OUT = 'No gate would lead out of the walls';
export const WHY_CUT_OFF = 'An inner yard would be cut off';
export const WHY_NO_ROOM = 'No room for walls here';

/** A piece of a plan with the nav cells that seal its stretch of the line. */
export interface Draft extends PlannedPiece {
  seal: Int32Array;
}

/** A line cut into pieces. */
export interface Built {
  line: Line;
  spans: Span[];
  drafts: Draft[];
}

const pa = { x: 0, z: 0, nx: 0, nz: 0 };
const pb = { x: 0, z: 0, nx: 0, nz: 0 };
const isGround = (k: PointKind): boolean => k === GROUND;

/** Facing of a piece running from a to b: local +x along the line, front (forward) to its +90 degree side. */
const rotOf = (ax: number, az: number, bx: number, bz: number): number => Math.atan2(-(bz - az), bx - ax);

/** Piece geometry of a span. */
function pieceOf(ctx: Ctx, line: Line, sp: Span): PlannedPiece {
  pointAt(line, sp.a, pa);
  pointAt(line, sp.b, pb);
  const rot = rotOf(pa.x, pa.z, pb.x, pb.z);
  const len = Math.hypot(pb.x - pa.x, pb.z - pa.z);
  const st = ctx.style;
  if (sp.type === 'tower') {
    pointAt(line, (sp.a + sp.b) * 0.5, pa);
    const off = sp.off ?? 0;
    return { type: 'tower', x: pa.x + pa.nx * off, z: pa.z + pa.nz * off, rot, w: ctx.tower, d: ctx.tower, height: st.towerHeight };
  }
  const x = (pa.x + pb.x) * 0.5;
  const z = (pa.z + pb.z) * 0.5;
  if (sp.type === 'gate') return { type: 'gate', x, z, rot, w: len, d: ctx.gateD, height: gateHeight(st) };
  // A wall may sit a hand's breadth off its line (sp.off along its front) to clear an obstacle.
  const off = sp.off ?? 0;
  return { type: 'wall', x: x + Math.sin(rot) * off, z: z + Math.cos(rot) * off, rot, w: len, d: ctx.thick, height: st.wallHeight };
}

/** Gatehouse height for a style. */
export const gateHeight = (st: FortStyle): number => Math.round(Math.max(st.wallHeight * GATE_HEIGHT, st.wallHeight + 1) * 10) / 10;

/** A span centred on arc s, wrapped so that a lies in [0, length). */
function centred(line: Line, type: SpanType, s: number, half: number): Span {
  const a = wrapArc(line, s - half);
  return { type, a, b: a + 2 * half };
}

/** A placed piece's footprint, for keeping gates and towers off each other. */
interface Rect {
  x: number;
  z: number;
  hw: number;
  hd: number;
  rot: number;
}

/** Footprint of a gate centred on arc s. */
function gateRect(ctx: Ctx, line: Line, s: number): Rect {
  const h = ctx.gateW * 0.5;
  pointAt(line, s - h, pa);
  pointAt(line, s + h, pb);
  return {
    x: (pa.x + pb.x) * 0.5,
    z: (pa.z + pb.z) * 0.5,
    hw: Math.hypot(pb.x - pa.x, pb.z - pa.z) * 0.5,
    hd: ctx.gateD * 0.5,
    rot: rotOf(pa.x, pa.z, pb.x, pb.z),
  };
}

/** Gate footprints of a gate list, remembered while the list (and its line) stay the same. */
const gateRectMemo = new WeakMap<readonly number[], { line: Line; n: number; rects: Rect[] }>();

function gateRects(ctx: Ctx, line: Line, gates: readonly number[]): Rect[] {
  const hit = gateRectMemo.get(gates);
  if (hit !== undefined && hit.line === line && hit.n === gates.length) return hit.rects;
  const rects = gates.map((g) => gateRect(ctx, line, g));
  gateRectMemo.set(gates, { line, n: gates.length, rects });
  return rects;
}

/** Footprint of a tower. */
function towerRect(ctx: Ctx, line: Line, t: Tower): Rect {
  const h = ctx.tower * 0.5;
  pointAt(line, t.s - h, pa);
  pointAt(line, t.s + h, pb);
  const rot = rotOf(pa.x, pa.z, pb.x, pb.z);
  pointAt(line, t.s, pa);
  return { x: pa.x + pa.nx * t.off, z: pa.z + pa.nz * t.off, hw: h, hd: h, rot };
}

/** Gap kept between a gate and a tower footprint, so squads get through the gate (m). */
const GATE_TOWER_GAP = 1;

/** Can a gate stand centred on arc s, clear of corners, other gates and placed towers? */
function gateOk(ctx: Ctx, line: Line, s: number, corners: readonly number[], gates: readonly number[], towers: readonly Tower[] = []): boolean {
  const h = ctx.gateW * 0.5;
  if (!line.closed && (s - h - 1 < 0 || s + h + 1 > line.length)) return false;
  // Cheap arc tests first (every test is pure, so the order does not change the answer).
  for (const c of corners) if (arcDist(line, c, s) < h + ctx.tower * 0.5 + 1) return false;
  for (const g of gates) if (arcDist(line, g, s) < GATE_MIN_GAP) return false;
  if (!onGround(ctx, line, s - h - 1, s + h + 1)) return false;
  if (chordDeviation(line, s - h, s + h) > CHORD_DEV) return false;
  const r = gateRect(ctx, line, s);
  if (rectBlocked(ctx.o, r.x, r.z, r.hw, r.hd, r.rot)) return false;
  for (const t of towers) {
    const q = towerRect(ctx, line, t);
    if (rectsOverlap(r.x, r.z, r.hw, r.hd, r.rot, q.x, q.z, q.hw, q.hd, q.rot, GATE_TOWER_GAP)) return false;
  }
  // Open ground on both faces (fields are fine), so squads can walk through.
  const fx = Math.sin(r.rot);
  const fz = Math.cos(r.rot);
  const nav = ctx.map.nav;
  for (const sign of [1, -1]) {
    const reach = ctx.gateD * 0.5 + 2.5;
    const px = r.x + fx * sign * reach;
    const pz = r.z + fz * sign * reach;
    const k = pointKind(ctx.map, px, pz);
    if ((k !== GROUND && k !== WATER) || !nav.isWalkable(px, pz)) return false;
  }
  return true;
}

/** True when a gate centred on arc s joins the city on one face to the land outside on the other. */
function gateLeadsOut(ctx: Ctx, line: Line, s: number, sides: LineSides): boolean {
  const r = gateRect(ctx, line, s);
  const reach = ctx.gateD * 0.5 + 2.5;
  const fx = Math.sin(r.rot) * reach;
  const fz = Math.cos(r.rot) * reach;
  const cell = ctx.map.nav.cell;
  const at = (sign: number, bit: number): boolean => sideReached(sides, cell, r.x + fx * sign, r.z + fz * sign, bit);
  return (at(1, 1) && at(-1, 2)) || (at(-1, 1) && at(1, 2));
}

/** Open ground under arc a to b (the estimate's quick test when ctx.lite). */
const onGround = (ctx: Ctx, line: Line, a: number, b: number): boolean =>
  ctx.lite === true ? groundAround(line, a, b) : spanOn(line, ctx.map, a, b, isGround);

/** True when a placed tower's centre lies closer than `gap` to (x, z). */
function crowded(towers: readonly Tower[], x: number, z: number, gap: number): boolean {
  const g2 = gap * gap;
  for (const t of towers) if ((t.x - x) * (t.x - x) + (t.z - z) * (t.z - z) < g2) return true;
  return false;
}

/**
 * Can a tower stand centred on arc s? Returns how far out from the line its footprint must sit to keep
 * clear of obstacles (the line still crosses the footprint), or NaN when it cannot stand there. With
 * `gap` (Tight rings) its centre also keeps that far from every placed tower, both on the line and
 * where it finally stands.
 */
function towerAt(ctx: Ctx, line: Line, s: number, gates: readonly number[], towers: readonly Tower[], gap = 0): number {
  const h = ctx.tower * 0.5;
  if (!line.closed && (s - h < 0 || s + h > line.length)) return Number.NaN;
  if (!onGround(ctx, line, s - h - 0.5, s + h + 0.5)) return Number.NaN;
  for (const g of gates) if (arcDist(line, g, s) < h + ctx.gateW * 0.5 + 1) return Number.NaN;
  for (const t of towers) if (arcDist(line, t.s, s) < ctx.tower + 2) return Number.NaN;
  if (gap > 0) {
    pointAt(line, s, pa);
    if (crowded(towers, pa.x, pa.z, gap)) return Number.NaN;
  }
  const gr = gateRects(ctx, line, gates);
  pointAt(line, s - h, pa);
  pointAt(line, s + h, pb);
  const rot = rotOf(pa.x, pa.z, pb.x, pb.z);
  pointAt(line, s, pa);
  const cx = pa.x;
  const cz = pa.z;
  const nx = pa.nx;
  const nz = pa.nz;
  for (let off = 0; off <= h - 0.5; off += 0.5) {
    for (const sign of off === 0 || line.closed ? [1] : [1, -1]) {
      const x = cx + nx * off * sign;
      const z = cz + nz * off * sign;
      if (rectBlocked(ctx.o, x, z, h, h, rot)) continue;
      if (gr.some((r) => rectsOverlap(x, z, h, h, rot, r.x, r.z, r.hw, r.hd, r.rot, GATE_TOWER_GAP))) continue;
      if (gap > 0 && crowded(towers, x, z, gap)) continue;
      return off * sign;
    }
  }
  return Number.NaN;
}

/** Why a tower stands, for thinning a Tight ring (lower roles are kept first). */
const ROLE_WANTED = 0;
const ROLE_FLANK = 1;
const ROLE_CORNER = 2;
const ROLE_SPACING = 3;

/** A tower on a line: its arc, how far out its footprint sits, its centre and why it stands. */
interface Tower {
  s: number;
  off: number;
  x: number;
  z: number;
  /** ROLE_WANTED (a corner the layout asked for), ROLE_FLANK (beside a gate), ROLE_CORNER or ROLE_SPACING. */
  role: number;
}

/** Add a tower at arc s with footprint offset `off`. */
function pushTower(line: Line, towers: Tower[], s: number, off: number, role: number): void {
  pointAt(line, s, pa);
  towers.push({ s, off, x: pa.x + pa.nx * off, z: pa.z + pa.nz * off, role });
}

/** Place a tower at arc s or up to `shift` m either side, at least `gap` from every other tower. */
function placeTower(
  ctx: Ctx,
  line: Line,
  s: number,
  shift: number,
  gates: readonly number[],
  towers: Tower[],
  gap = 0,
  role = ROLE_CORNER,
): void {
  for (let d = 0; d <= shift; d++) {
    for (const sign of d === 0 ? [1] : [1, -1]) {
      const t = line.closed ? wrapArc(line, s + d * sign) : s + d * sign;
      const off = towerAt(ctx, line, t, gates, towers, gap);
      if (!Number.isNaN(off)) {
        pushTower(line, towers, t, off, role);
        return;
      }
    }
  }
}

/** Arc of the line point whose direction from (cx, cz) best matches (dx, dz). */
function arcFacing(line: Line, cx: number, cz: number, dx: number, dz: number): number {
  let best = 0;
  let bestDot = -Infinity;
  for (let k = 0; k < line.x.length; k++) {
    const ux = line.x[k]! - cx;
    const uz = line.z[k]! - cz;
    const l = Math.hypot(ux, uz) || 1;
    const d = (ux * dx + uz * dz) / l;
    if (d > bestDot) {
      bestDot = d;
      best = line.s[k]!;
    }
  }
  return best;
}

/** What a closed ring needs besides its base shape. */
export interface RingOpts {
  centre: { x: number; z: number };
  /** A pre-cleared, clockwise polygon with exactly one tower on each vertex. */
  fixedCorners?: boolean;
  /** Unit directions gates should face, most wanted first (GDD 8.3 counts are applied here). */
  gateDirs: readonly { x: number; z: number }[];
  gateMin: number;
  gateMax: number;
  /** Tower spacing (m), and the unit direction of the nearest enemy (closer towers on that side), or null. */
  spacing: number;
  enemy: { x: number; z: number } | null;
  /** Hull of the city's buildings (the core the ring keeps clear of), its door, and how obstacles are settled. */
  hull: readonly number[] | null;
  seed: { x: number; z: number };
  mode: 'carve' | 'add';
  /** Run over free farm slots in 'carve' mode (RegionOpts.overSlots). */
  overSlots?: boolean;
  /** Points on the ring that want a tower (where inner walls meet it). */
  corners?: readonly { x: number; z: number }[];
  /** The shape whose corners get towers when it is not the base shape itself (a shape bent to the ground). */
  cornerPoly?: readonly number[];
  /**
   * Tight rings (TECH 30): no two towers closer than `towerGap` m (corners closer than it merge), a tower
   * beside each side of every gate, and at most one tower per `towerMeters` m of built ring. Unset or 0
   * leaves the towers as placed.
   */
  towerGap?: number;
  towerMeters?: number;
}

/** Gate spots tried between two yields (each try may test every obstacle near the ring). */
const GATE_TRIES = 16;
/** Tower spots placed between two yields. */
const TOWER_TRIES = 6;

/**
 * Pick the ring's gates; arcs, most wanted first. `allowed` rules out spots on sides where a gate
 * turned out to lead nowhere, so the fill up to gateMin never lands there either. Yields between
 * directions and every GATE_TRIES spots tried.
 */
function* pickGates(
  ctx: Ctx,
  line: Line,
  op: RingOpts,
  corners: readonly number[],
  allowed: (s: number) => boolean,
  leads: ((s: number) => boolean) | null = null,
): Work<number[]> {
  const gates: number[] = [];
  const taken: { x: number; z: number }[] = [];
  const suitable = (s: number): boolean => {
    if (!gateOk(ctx, line, s, corners, gates)) return false;
    if (op.fixedCorners) {
      // Leave a clear deck and a way onto the far bank, even when the city sprawls past the square.
      const r = gateRect(ctx, line, s);
      const p = drawbridgeCentre(r.x, r.z, r.rot, r.hd);
      const { w, d } = BUILDINGS.drawbridge;
      if (rectBlocked(ctx.o, p.x, p.z, w / 2, d / 2, r.rot)) return false;
      const reach = d / 2 + ctx.map.nav.cell;
      if (!ctx.map.nav.lineWalkableXZ(r.x, r.z, p.x + Math.sin(r.rot) * reach, p.z + Math.cos(r.rot) * reach)) return false;
    }
    return leads === null || leads(s);
  };
  let tries = 0;
  for (const d of op.gateDirs) {
    if (gates.length >= op.gateMax) break;
    if (taken.some((t) => Math.acos(Math.max(-1, Math.min(1, t.x * d.x + t.z * d.z))) < GATE_MERGE)) continue;
    const s0 = arcFacing(line, op.centre.x, op.centre.z, d.x, d.z);
    for (let k = 0; k <= GATE_SEARCH; k++) {
      let found = false;
      for (const sign of k === 0 ? [1] : [1, -1]) {
        const s = wrapArc(line, s0 + k * sign);
        if (!allowed(s)) continue;
        tries++;
        if (suitable(s)) {
          gates.push(s);
          taken.push(d);
          found = true;
          break;
        }
      }
      if (found) break;
      if (tries >= GATE_TRIES) {
        tries = 0;
        yield 'ring:gates';
      }
    }
  }
  // Too few: fill the widest stretches without a gate. Every meter is a spot; the one kept is the spot
  // farthest from the gates that fits (the first such along the ring), so spots are tried farthest first.
  const spots: number[] = [];
  const gaps: number[] = [];
  const order: number[] = [];
  while (gates.length < op.gateMin) {
    spots.length = 0;
    gaps.length = 0;
    order.length = 0;
    for (let s = 0; s < line.length; s += 1) {
      let gap = line.length;
      for (const g of gates) gap = Math.min(gap, arcDist(line, g, s));
      order.push(spots.length);
      spots.push(s);
      gaps.push(gap);
    }
    order.sort((a, b) => gaps[b]! - gaps[a]! || a - b);
    let best = Number.NaN;
    for (const i of order) {
      const s = spots[i]!;
      if (!allowed(s)) continue;
      tries++;
      if (suitable(s)) {
        best = s;
        break;
      }
      if (tries >= GATE_TRIES) {
        tries = 0;
        yield 'ring:gates';
      }
    }
    if (Number.isNaN(best)) break;
    gates.push(best);
  }
  return gates;
}

/** Towers: corners first, then every spacing m between towers and gates. Yields every TOWER_TRIES towers. */
function* pickTowers(ctx: Ctx, line: Line, op: RingOpts, corners: readonly number[], gates: readonly number[]): Work<Tower[]> {
  const towers: Tower[] = [];
  if (op.fixedCorners) {
    for (const s of corners) {
      if (towerAt(ctx, line, s, gates, towers) !== 0) return [];
      pushTower(line, towers, s, 0, ROLE_WANTED);
    }
    return towers;
  }
  let tries = 0;
  for (const c of corners) {
    placeTower(ctx, line, c, TOWER_SHIFT, gates, towers);
    if (++tries % TOWER_TRIES === 0) yield 'ring:towers';
  }
  const anchors = towers
    .map((t) => t.s)
    .concat(gates)
    .map((s) => wrapArc(line, s))
    .sort((a, b) => a - b);
  if (anchors.length === 0) anchors.push(0);
  const L = line.length;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]!;
    const b = i + 1 < anchors.length ? anchors[i + 1]! : anchors[0]! + L;
    const gap = b - a;
    let spacing = op.spacing;
    if (op.enemy !== null) {
      pointAt(line, (a + b) * 0.5, pa);
      const ux = pa.x - op.centre.x;
      const uz = pa.z - op.centre.z;
      const l = Math.hypot(ux, uz) || 1;
      if ((ux * op.enemy.x + uz * op.enemy.z) / l >= Math.cos(ENEMY_SIDE)) spacing *= ENEMY_SPACING;
    }
    if (gap <= spacing) continue;
    const m = Math.ceil(gap / spacing) - 1;
    for (let j = 1; j <= m; j++) {
      placeTower(ctx, line, a + (gap * j) / (m + 1), Math.max(TOWER_SHIFT, spacing * 0.25), gates, towers);
      if (++tries % TOWER_TRIES === 0) yield 'ring:towers';
    }
  }
  return towers;
}

/** Arc from gate g to tower t going the way of `sign` (+1 along the ring, -1 against it). */
function sideArc(line: Line, g: number, t: number, sign: number): number {
  const d = wrapArc(line, t - g);
  return sign > 0 ? d : d === 0 ? 0 : line.length - d;
}

/** Length of a ring that pieces stand on: free wall (cliffs, deep water) left out (m). */
function builtLength(line: Line): number {
  let len = 0;
  const n = line.x.length;
  const segs = line.closed ? n : n - 1;
  for (let k = 0; k < segs; k++) {
    const j = (k + 1) % n;
    if (line.kind[k] === FREE && line.kind[j] === FREE) continue;
    len += Math.hypot(line.x[j]! - line.x[k]!, line.z[j]! - line.z[k]!);
  }
  return len;
}

/**
 * Towers of a Tight ring (TECH 30): the corners the layout asks for, a tower close beside each side of
 * every gate, the (merged) corners, then spacing towers, none closer than `towerGap` to another. Past
 * the cap of one tower per `towerMeters` m, the most crowded spacing towers go first, then corners;
 * asked-for corners and gate flanks stay.
 */
function* pickTowersTight(
  ctx: Ctx,
  line: Line,
  op: RingOpts,
  corners: readonly number[],
  wanted: number,
  gates: readonly number[],
): Work<Tower[]> {
  const gap = op.towerGap ?? 0;
  const towers: Tower[] = [];
  for (let i = 0; i < wanted; i++) placeTower(ctx, line, corners[i]!, TOWER_SHIFT, gates, towers, 0, ROLE_WANTED);
  yield 'ring:towers';
  // Flanks stand half a gap from the gate (so a pair keeps the gap), clear of the gatehouse.
  const flank = Math.max(gap * 0.5 + 0.25, ctx.gateW * 0.5 + ctx.tower * 0.5 + 1.25);
  const reach = flank + gap * 0.5;
  for (const g of gates) {
    for (const sign of [-1, 1]) {
      let near = false;
      for (const t of towers) {
        const d = sideArc(line, g, t.s, sign);
        if (d > 0 && d <= reach) near = true;
      }
      if (near) continue;
      for (let d = 0; d <= FLANK_SHIFT; d += 0.5) {
        const s = wrapArc(line, g + sign * (flank + d));
        const off = towerAt(ctx, line, s, gates, towers, gap);
        if (Number.isNaN(off)) continue;
        pushTower(line, towers, s, off, ROLE_FLANK);
        break;
      }
    }
  }
  yield 'ring:towers';
  let tries = 0;
  for (let i = wanted; i < corners.length; i++) {
    placeTower(ctx, line, corners[i]!, TOWER_SHIFT, gates, towers, gap, ROLE_CORNER);
    if (++tries % TOWER_TRIES === 0) yield 'ring:towers';
  }
  const anchors = towers
    .map((t) => t.s)
    .concat(gates)
    .map((s) => wrapArc(line, s))
    .sort((a, b) => a - b);
  if (anchors.length === 0) anchors.push(0);
  const L = line.length;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]!;
    const b = i + 1 < anchors.length ? anchors[i + 1]! : anchors[0]! + L;
    const span = b - a;
    let spacing = op.spacing;
    if (op.enemy !== null) {
      pointAt(line, (a + b) * 0.5, pa);
      const ux = pa.x - op.centre.x;
      const uz = pa.z - op.centre.z;
      const l = Math.hypot(ux, uz) || 1;
      if ((ux * op.enemy.x + uz * op.enemy.z) / l >= Math.cos(ENEMY_SIDE)) spacing *= ENEMY_SPACING;
    }
    if (span <= spacing) continue;
    const m = Math.ceil(span / spacing) - 1;
    for (let j = 1; j <= m; j++) {
      placeTower(ctx, line, a + (span * j) / (m + 1), Math.max(TOWER_SHIFT, spacing * 0.25), gates, towers, gap, ROLE_SPACING);
      if (++tries % TOWER_TRIES === 0) yield 'ring:towers';
    }
  }
  const per = op.towerMeters ?? 0;
  if (per > 0) {
    const cap = Math.max(1, Math.floor(builtLength(line) / per));
    while (towers.length > cap) if (!dropCrowded(line, towers)) break;
  }
  return towers;
}

/**
 * Drop the most crowded tower of the weakest role present (spacing towers, then corners): the one whose
 * neighbours along the ring stand closest together. False when only kept towers are left.
 */
function dropCrowded(line: Line, towers: Tower[]): boolean {
  let weakest = ROLE_FLANK;
  for (const t of towers) if (t.role > weakest) weakest = t.role;
  if (weakest <= ROLE_FLANK) return false;
  const order = towers.map((_, i) => i).sort((p, q) => wrapArc(line, towers[p]!.s) - wrapArc(line, towers[q]!.s) || p - q);
  const n = order.length;
  let worst = -1;
  let worstSpan = Infinity;
  for (let k = 0; k < n; k++) {
    const t = towers[order[k]!]!;
    if (t.role !== weakest) continue;
    const prev = towers[order[(k + n - 1) % n]!]!;
    const next = towers[order[(k + 1) % n]!]!;
    const span = arcDist(line, prev.s, t.s) + arcDist(line, t.s, next.s);
    if (span < worstSpan) {
      worstSpan = span;
      worst = order[k]!;
    }
  }
  if (worst < 0) return false;
  towers.splice(worst, 1);
  return true;
}

/** Spans of towers and gates. */
function occupied(ctx: Ctx, line: Line, gates: readonly number[], towers: readonly Tower[]): Span[] {
  const out: Span[] = [];
  for (const g of gates) out.push(centred(line, 'gate', g, ctx.gateW * 0.5));
  for (const t of towers) out.push({ ...centred(line, 'tower', t.s, ctx.tower * 0.5), off: t.off });
  return out;
}

/** Wall spans whose piece touches an obstacle even nudged a little off the line (the raster's error). */
function badWalls(ctx: Ctx, line: Line, walls: Span[]): Span[] {
  const bad: Span[] = [];
  for (const w of walls) {
    let ok = false;
    for (const off of WALL_NUDGE) {
      w.off = off;
      const p = pieceOf(ctx, line, w);
      if (!rectBlocked(ctx.o, p.x, p.z, p.w * 0.5, p.d * 0.5, p.rot, -WALL_SLACK)) {
        ok = true;
        break;
      }
    }
    if (!ok) {
      w.off = 0;
      bad.push(w);
    }
  }
  return bad;
}

/** Drafts (pieces with seals) of a line's spans, in arc order. */
function draftsOf(ctx: Ctx, line: Line, spans: Span[]): Draft[] {
  spans.sort((p, q) => p.a - q.a);
  const seals = sealCells(line, ctx.map, spans);
  return spans.map((sp, i) => ({ ...pieceOf(ctx, line, sp), seal: seals[i]! }));
}

/** Arcs of the corner points of a line. */
function cornerArcs(line: Line): number[] {
  const out: number[] = [];
  for (let k = 0; k < line.x.length; k++) if (line.corner[k]) out.push(line.s[k]!);
  return out;
}

/** Vertices of a closed polygon that turn at least `min`. */
function turnFlags(p: readonly number[], min: number): boolean[] {
  const out: boolean[] = [];
  for (let i = 0; i < p.length >> 1; i++) out.push(turnAt(p, i) >= min);
  return out;
}

/**
 * Tower corners of a ring (TECH 23.3): the points callers ask for, the corners of the base shape (its
 * hull corners), then the sharp bends of the outline, none closer than CORNER_GAP to a kept one. The
 * first `wanted` arcs are the asked-for points. With `gap` (Tight rings, TECH 30) the other corners
 * closer than it merge into one at their middle, and those within it of an asked-for point go.
 */
function ringCorners(
  line: Line,
  base: readonly number[],
  wantedPts: readonly { x: number; z: number }[],
  gap = 0,
): { arcs: number[]; wanted: number } {
  const cand: { s: number; pri: number }[] = [];
  const near = (x: number, z: number, pri: number): void => {
    const k = nearestPoint(line, x, z);
    if (Math.hypot(line.x[k]! - x, line.z[k]! - z) <= CORNER_SNAP) cand.push({ s: line.s[k]!, pri });
  };
  for (const p of wantedPts) near(p.x, p.z, 0);
  const flags = turnFlags(base, CORNER_TURN);
  for (let i = 0; i < flags.length; i++) if (flags[i]) near(base[i * 2]!, base[i * 2 + 1]!, 1);
  for (const s of cornerArcs(line)) cand.push({ s, pri: 2 });
  cand.sort((a, b) => a.pri - b.pri || a.s - b.s);
  const kept: number[] = [];
  let wanted = 0;
  for (const c of cand) {
    if (c.pri > 0 && kept.some((k) => arcDist(line, k, c.s) < CORNER_GAP)) continue;
    kept.push(c.s);
    if (c.pri === 0) wanted++;
  }
  if (!(gap > 0)) return { arcs: kept, wanted };
  return { arcs: mergeCorners(line, kept, wanted, gap), wanted };
}

/**
 * Merge corners closer than `gap` along a closed ring. The first `wanted` stay as they are and swallow
 * any other corner within `gap`. Walking round from the widest space between the rest, each corner
 * starts a group that takes the next ones within `gap` of it, and the group becomes one corner at its
 * middle.
 */
function mergeCorners(line: Line, kept: readonly number[], wanted: number, gap: number): number[] {
  const out = kept.slice(0, wanted);
  const rest = kept
    .slice(wanted)
    .filter((s) => !out.some((f) => arcDist(line, f, s) < gap))
    .map((s) => wrapArc(line, s))
    .sort((a, b) => a - b);
  const n = rest.length;
  if (n <= 1) return out.concat(rest);
  const L = line.length;
  let start = 0;
  let widest = -1;
  for (let i = 0; i < n; i++) {
    const space = i + 1 < n ? rest[i + 1]! - rest[i]! : rest[0]! + L - rest[i]!;
    if (space > widest) {
      widest = space;
      start = (i + 1) % n;
    }
  }
  // Arcs from the start on, unwrapped so they only grow.
  const arcs: number[] = [];
  for (let k = 0; k < n; k++) {
    const s = rest[(start + k) % n]!;
    arcs.push(k > 0 && s < arcs[0]! ? s + L : s);
  }
  let i = 0;
  while (i < n) {
    const first = arcs[i]!;
    let j = i + 1;
    while (j < n && arcs[j]! - first < gap) j++;
    out.push(wrapArc(line, (first + arcs[j - 1]!) * 0.5));
    i = j;
  }
  return out;
}

/**
 * Build a closed ring around a base shape (TECH 23.3): the raster outline takes in (or leaves out) every
 * obstacle the shape crosses, then the ground is read and gates, towers and walls are placed. A wall
 * that still touches something makes the obstacles grow and the outline is traced again. `banned`
 * holds directions (from the centre) where gates turned out useless. Null when it cannot fit.
 */
export function buildRing(ctx: Ctx, poly: readonly number[], op: RingOpts, banned: readonly { x: number; z: number }[] = []): Built | null {
  return runAll(buildRingWork(ctx, poly, op, banned));
}

/** buildRing as work in chunks (TECH 31). */
export function* buildRingWork(
  ctx: Ctx,
  poly: readonly number[],
  op: RingOpts,
  banned: readonly { x: number; z: number }[] = [],
): Work<Built | null> {
  for (const slack of op.fixedCorners ? [0] : RING_SLACK) {
    const outline = op.fixedCorners ? poly : yield* regionOutlineWork(ctx.o, {
      poly,
      hull: op.hull,
      grow: ctx.thick * 0.5 + slack,
      coreGrow: ctx.thick * 0.5 + CLEAR,
      mode: op.mode,
      overSlots: op.overSlots,
      seed: op.seed,
    });
    if (outline === null) {
      ctx.why = WHY_CROWDED;
      return null;
    }
    yield 'ring:outline';
    const sharp = outline.length > 0 ? turnFlags(outline, SHARP_TURN) : [];
    const line = densify(samplePolygon(outline, sharp), ctx.map);
    if (line.length < 4 || (op.fixedCorners && line.kind.includes(FREE))) {
      ctx.why = WHY_NO_ROOM;
      return null;
    }
    const gap = op.towerGap ?? 0;
    const { arcs: corners, wanted } = ringCorners(line, op.cornerPoly ?? poly, op.corners ?? [], gap);
    yield 'ring:line';
    const cosBan = Math.cos(GATE_MERGE * 0.5);
    const dirs = op.gateDirs.filter((d) => !banned.some((b) => b.x * d.x + b.z * d.z > cosBan));
    const allowed = (s: number): boolean => {
      if (banned.length === 0) return true;
      pointAt(line, s, pa);
      const ux = pa.x - op.centre.x;
      const uz = pa.z - op.centre.z;
      const l = Math.hypot(ux, uz) || 1;
      return !banned.some((b) => (ux * b.x + uz * b.z) / l > cosBan);
    };
    // Gates only where they join the city to the land outside (round 16): never onto a pocket
    // between the ring and a cliff or the water.
    const sides = lineSides(ctx.map.nav, line.x, line.z, op.seed);
    yield 'ring:sides';
    let dead = false;
    const leads = (s: number): boolean => {
      const ok = gateLeadsOut(ctx, line, s, sides);
      if (!ok) dead = true;
      return ok;
    };
    const gates = yield* pickGates(ctx, line, { ...op, gateDirs: dirs }, corners, allowed, leads);
    if (gates.length === 0) {
      ctx.why = dead ? WHY_NO_WAY_OUT : WHY_NO_GATE;
      return null;
    }
    yield 'ring:gates';
    const towers = gap > 0 ? yield* pickTowersTight(ctx, line, op, corners, wanted, gates) : yield* pickTowers(ctx, line, op, corners, gates);
    if (op.fixedCorners && towers.length !== poly.length / 2) {
      ctx.why = WHY_CROWDED;
      return null;
    }
    yield 'ring:towers';
    const occ = occupied(ctx, line, gates, towers);
    const walls = cutWalls(line, ctx.map, occ);
    yield 'ring:walls';
    const bad = badWalls(ctx, line, walls).length > 0;
    yield 'ring:clear';
    if (bad) continue;
    const spans = occ.concat(walls);
    const drafts = draftsOf(ctx, line, spans);
    yield 'ring:seal';
    return { line, spans, drafts };
  }
  ctx.why = WHY_TOO_CLOSE;
  return null;
}

/** What a ring would hold, counted without placing it (the Fortify estimate, TECH 31). */
export interface RingMeasure {
  line: Line;
  /** Gate arcs, towers and meters of wall pieces. */
  gates: number[];
  towers: number;
  wall: number;
}

/** Sum of the chord lengths of wall spans (what the pieces measure). */
function wallMeters(line: Line, walls: readonly Span[]): number {
  let m = 0;
  for (const w of walls) {
    pointAt(line, w.a, pa);
    pointAt(line, w.b, pb);
    m += Math.hypot(pb.x - pa.x, pb.z - pa.z);
  }
  return m;
}

/**
 * Meters of wall pieces between the gates and towers: cut as buildRing cuts them, or (ctx.lite) the
 * wall ground less what the gates and towers take.
 */
function measureWalls(ctx: Ctx, line: Line, gateCount: number, towerCount: number, gates: readonly number[], towers: readonly Tower[]): number {
  if (ctx.lite === true) return Math.max(0, wallGroundLength(line) - gateCount * ctx.gateW - towerCount * ctx.tower);
  return wallMeters(line, cutWalls(line, ctx.map, occupied(ctx, line, gates, towers)));
}

/**
 * Measure a ring around an outline (negative order, as regionOutline returns it) the way buildRing cuts
 * it: gates, towers and wall pieces, checked against ctx.o (the estimate passes no obstacles), with no
 * seals and no second tries. Null when it gets no gate.
 */
export function measureRing(ctx: Ctx, outline: readonly number[], poly: readonly number[], op: RingOpts): RingMeasure | null {
  const sharp = outline.length > 0 ? turnFlags(outline, SHARP_TURN) : [];
  const line = densify(samplePolygon(outline, sharp), ctx.map, undefined, ctx.lite === true ? Infinity : undefined);
  if (line.length < 4 || (op.fixedCorners && line.kind.includes(FREE))) return null;
  const gap = op.towerGap ?? 0;
  const { arcs: corners, wanted } = ringCorners(line, op.cornerPoly ?? poly, op.corners ?? [], gap);
  const gates = runAll(pickGates(ctx, line, op, corners, () => true));
  if (gates.length === 0) return null;
  const towers = runAll(gap > 0 ? pickTowersTight(ctx, line, op, corners, wanted, gates) : pickTowers(ctx, line, op, corners, gates));
  if (op.fixedCorners && towers.length !== poly.length / 2) return null;
  return { line, gates, towers: towers.length, wall: measureWalls(ctx, line, gates.length, towers.length, gates, towers) };
}

/** Index of the line point nearest (x, z). */
export function nearestPoint(line: Line, x: number, z: number): number {
  let best = 0;
  let bd = Infinity;
  for (let k = 0; k < line.x.length; k++) {
    const d = (line.x[k]! - x) * (line.x[k]! - x) + (line.z[k]! - z) * (line.z[k]! - z);
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/** What an open line needs. */
export interface OpenOpts {
  /** A gate as near the middle as fits (cross walls, keeps), or none. */
  gate: boolean;
  /** Arcs (m from the start) that want a tower. */
  towers?: readonly number[];
  /** Points inside a building the line starts or ends in (border walls). */
  covered?: (x: number, z: number) => boolean;
  /** Keep the ends free of gates and towers this far (m). */
  endMargin?: number;
}

/**
 * Build an open wall line through fixed points (cross walls, keep walls, spurs, border walls). It is not
 * bent: null when a piece would touch an obstacle or a wanted gate does not fit.
 */
export function buildOpen(ctx: Ctx, sm: Samples, op: OpenOpts): Built | null {
  return runAll(buildOpenWork(ctx, sm, op));
}

/** The towers and gate of an open line (null when a wanted gate does not fit). Yields every GATE_TRIES spots. */
function* openPieces(ctx: Ctx, line: Line, op: OpenOpts): Work<{ gates: number[]; towers: Tower[] } | null> {
  const gates: number[] = [];
  const margin = op.endMargin ?? 0;
  // Wanted towers first (the corner of a keep), then the gate clear of them.
  const towers: Tower[] = [];
  for (const t of op.towers ?? []) placeTower(ctx, line, t, TOWER_SHIFT, gates, towers);
  if (op.gate) {
    const mid = line.length * 0.5;
    let tries = 0;
    for (let k = 0; k <= mid; k++) {
      let found = false;
      for (const sign of k === 0 ? [1] : [1, -1]) {
        const s = mid + k * sign;
        if (s - ctx.gateW * 0.5 < margin || s + ctx.gateW * 0.5 > line.length - margin) continue;
        if (towers.some((t) => arcDist(line, t.s, s) < ctx.tower * 0.5 + ctx.gateW * 0.5 + 1)) continue;
        tries++;
        if (gateOk(ctx, line, s, [], gates, towers)) {
          gates.push(s);
          found = true;
          break;
        }
      }
      if (found) break;
      if (tries >= GATE_TRIES) {
        tries = 0;
        yield 'open:gate';
      }
    }
    if (gates.length === 0) return null;
  }
  return { gates, towers };
}

/** buildOpen as work in chunks (TECH 31). */
export function* buildOpenWork(ctx: Ctx, sm: Samples, op: OpenOpts): Work<Built | null> {
  const line = densify(sm, ctx.map, op.covered);
  if (line.length < 1) return null;
  const picked = yield* openPieces(ctx, line, op);
  if (picked === null) return null;
  const occ = occupied(ctx, line, picked.gates, picked.towers);
  const walls = cutWalls(line, ctx.map, occ);
  yield 'open:walls';
  if (badWalls(ctx, line, walls).length > 0) return null;
  const spans = occ.concat(walls);
  if (spans.length === 0) return null;
  yield 'open:clear';
  const drafts = draftsOf(ctx, line, spans);
  yield 'open:seal';
  return { line, spans, drafts };
}

/** Measure an open line the way buildOpen cuts it, checked against ctx.o only for its gate and towers (the estimate). */
export function measureOpen(ctx: Ctx, sm: Samples, op: OpenOpts): { gates: number; towers: number; wall: number } | null {
  const line = densify(sm, ctx.map, op.covered, ctx.lite === true ? Infinity : undefined);
  if (line.length < 1) return null;
  const picked = runAll(openPieces(ctx, line, op));
  if (picked === null) return null;
  const wall = measureWalls(ctx, line, picked.gates.length, picked.towers.length, picked.gates, picked.towers);
  if (wall <= 0 && picked.gates.length + picked.towers.length === 0) return null;
  return { gates: picked.gates.length, towers: picked.towers.length, wall };
}
