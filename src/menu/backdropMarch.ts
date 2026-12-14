// The main menu backdrop's legion on the march (play-test round 11, titlescreen): a closed circuit round
// the town (MarchLoop, a road-like ring kept clear of every footprint) and a column of squads that walks
// it for ever (Column). Each squad gets a short single-squad move to a point a little ahead of it on the
// loop, renewed before it arrives, so it never stops; the nav grid routes it, so nothing walks through a
// building. Every squad keeps one walking pace (units/group.ts setPace, below the run gait), and squads
// behind ease that pace up or down to hold their place in the column. Turns are wheeled by the squads
// themselves as the loop bends.

import { clamp, type Vec2 } from '../core/math';
import { getUnitType } from '../data/units';
import { footprintCorners } from '../sim/cities';
import { setPace } from '../sim/units/group';
import { motionOf, syncLayout } from '../sim/units/motion';
import { moveSquadTo } from '../sim/units/orders';
import type { Squad } from '../sim/types';
import type { World } from '../sim/World';

/** Directions sampled round the town for the loop. */
const LOOP_POINTS = 48;
/** Clearance (m) the loop keeps from every footprint corner and edge point, and its least radius. */
const LOOP_CLEAR = 11;
const LOOP_MIN = 30;
/** Passes that fill notches in the loop's radius (each lifts a point to its neighbours' mean). */
const LOOP_SMOOTH = 4;
/** Rounds that push blocked legs out, by this much each (m), and the half width of a leg kept open (m). */
const LOOP_ROUNDS = 3;
const LOOP_PUSH = 4;
const LEG_FLANK = 3;
/** The loop stays this far inside the map edge (m). */
const LOOP_EDGE = 14;

/** Walking pace of the column (m/s): below every squad's run gait (65 percent of its run speed). */
export const MARCH_PACE = 1.5;
/** A squad behind eases its pace by this share per meter its gap is off, within these bounds. */
const GAP_GAIN = 0.06;
const PACE_MIN = 0.55;
const PACE_MAX = 1.25;
/** Each move aims this far ahead on the loop and is renewed when the squad is this close to its end (m). */
const LOOKAHEAD = 22;
const RENEW = 11;
/** Seconds before a move that found no path is tried again. */
const RETRY = 1;
/** Room between one squad's rear rank and the next squad's front (m). */
const COLUMN_GAP = 4;
/** Files of a column squad: narrow blocks of at most this many men across. */
const COLUMN_FILES = 4;

/** A closed polyline with arc length: points, the running length to each, and the total. */
export class MarchLoop {
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  /** Arc length at each point (n + 1 entries; the last is the full length). */
  readonly cum: Float64Array;
  readonly length: number;
  readonly n: number;

  constructor(points: readonly Vec2[]) {
    const n = points.length;
    this.n = n;
    this.xs = new Float64Array(n);
    this.zs = new Float64Array(n);
    this.cum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      this.xs[i] = points[i]!.x;
      this.zs[i] = points[i]!.z;
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.cum[i + 1] = this.cum[i]! + Math.hypot(this.xs[j]! - this.xs[i]!, this.zs[j]! - this.zs[i]!);
    }
    this.length = this.cum[n]!;
  }

  /** Arc length wrapped into [0, length). */
  wrap(s: number): number {
    const L = this.length;
    return ((s % L) + L) % L;
  }

  /** Segment holding arc length `s` (wrapped). */
  segmentAt(s: number): number {
    const w = this.wrap(s);
    let lo = 0;
    let hi = this.n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cum[mid]! <= w) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** The point at arc length `s` into `out`; returns the heading there (radians, atan2(dx, dz)). */
  pointAt(s: number, out: Vec2): number {
    const i = this.segmentAt(s);
    const j = (i + 1) % this.n;
    const seg = this.cum[i + 1]! - this.cum[i]!;
    const t = seg > 1e-9 ? (this.wrap(s) - this.cum[i]!) / seg : 0;
    const dx = this.xs[j]! - this.xs[i]!;
    const dz = this.zs[j]! - this.zs[i]!;
    out.x = this.xs[i]! + dx * t;
    out.z = this.zs[i]! + dz * t;
    return Math.atan2(dx, dz);
  }

  /** Arc length (wrapped) of the loop point nearest (x, z), searched on the segments near `seg`. */
  project(x: number, z: number, seg: number): number {
    const n = this.n;
    let best = 0;
    let bestD = Infinity;
    for (let k = -3; k <= 5; k++) {
      const i = (((seg + k) % n) + n) % n;
      const j = (i + 1) % n;
      const ax = this.xs[i]!;
      const az = this.zs[i]!;
      const dx = this.xs[j]! - ax;
      const dz = this.zs[j]! - az;
      const l2 = dx * dx + dz * dz;
      const t = l2 > 1e-9 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
      const ex = ax + dx * t - x;
      const ez = az + dz * t - z;
      const d = ex * ex + ez * ez;
      if (d < bestD) {
        bestD = d;
        best = this.cum[i]! + t * (this.cum[i + 1]! - this.cum[i]!);
      }
    }
    return best;
  }
}

/**
 * A loop round (cx, cz) that keeps LOOP_CLEAR from every footprint of `owner`'s buildings (corners and
 * edge points, walls and farms included): along each of LOOP_POINTS directions, the farthest point the
 * ray passes within the clearance of any of them, notches filled, inside the map edge, snapped to
 * walkable ground. Legs that trees, rocks or water block (legClear) are pushed out a little, and any
 * still blocked follow the nav grid path round. The loop runs from +z toward +x.
 */
export function loopAround(world: World, owner: number, cx: number, cz: number): Vec2[] {
  const radius = new Float64Array(LOOP_POINTS).fill(LOOP_MIN);
  const dirs: Vec2[] = [];
  for (let k = 0; k < LOOP_POINTS; k++) {
    const a = (k / LOOP_POINTS) * Math.PI * 2;
    dirs.push({ x: Math.sin(a), z: Math.cos(a) });
  }
  const reach = (px: number, pz: number): void => {
    const rx = px - cx;
    const rz = pz - cz;
    for (let k = 0; k < LOOP_POINTS; k++) {
      const d = dirs[k]!;
      const along = rx * d.x + rz * d.z;
      if (along <= 0) continue;
      const across = Math.abs(rx * d.z - rz * d.x);
      if (across >= LOOP_CLEAR) continue;
      const r = along + Math.sqrt(LOOP_CLEAR * LOOP_CLEAR - across * across);
      if (r > radius[k]!) radius[k] = r;
    }
  };
  for (const b of world.buildings) {
    if (b.owner !== owner || b.state === 'razed') continue;
    const cs = footprintCorners(b.type, b.x, b.z, b.rot, b.w, b.d);
    for (let i = 0; i < 4; i++) {
      const p = cs[i]!;
      const q = cs[(i + 1) % 4]!;
      reach(p.x, p.z);
      // Long edges: points every few meters so the clearance has no gaps.
      const steps = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 5);
      for (let t = 1; t < steps; t++) reach(p.x + ((q.x - p.x) * t) / steps, p.z + ((q.z - p.z) * t) / steps);
    }
  }
  const map = world.map;
  const nav = map.nav;
  const out: Vec2[] = [];
  nav.mover = owner;
  // Trees, rocks or water across a leg: push both its ends out a little and try again, a few times.
  for (let round = 0; round < LOOP_ROUNDS; round++) {
    smooth(radius);
    out.length = 0;
    for (let k = 0; k < LOOP_POINTS; k++) {
      const d = dirs[k]!;
      const p = {
        x: clamp(cx + d.x * radius[k]!, LOOP_EDGE, map.width - LOOP_EDGE),
        z: clamp(cz + d.z * radius[k]!, LOOP_EDGE, map.depth - LOOP_EDGE),
      };
      out.push(nav.isWalkable(p.x, p.z) ? p : (nav.nearestWalkable(p, 20) ?? p));
    }
    let clear = true;
    for (let k = 0; k < LOOP_POINTS; k++) {
      const j = (k + 1) % LOOP_POINTS;
      if (legClear(world, out[k]!, out[j]!)) continue;
      clear = false;
      radius[k] = radius[k]! + LOOP_PUSH;
      radius[j] = radius[j]! + LOOP_PUSH;
    }
    if (clear) break;
  }
  // Legs still blocked follow the nav grid's way round (a road bends round a wood or a pond).
  const road: Vec2[] = [];
  for (let k = 0; k < out.length; k++) {
    const a = out[k]!;
    const b = out[(k + 1) % out.length]!;
    road.push(a);
    if (legClear(world, a, b)) continue;
    const path = nav.findPath(a, b);
    if (path === null) continue;
    for (const q of path) {
      if (Math.hypot(q.x - b.x, q.z - b.z) < 1 || Math.hypot(q.x - a.x, q.z - a.z) < 1) continue;
      road.push({ x: q.x, z: q.z });
    }
  }
  nav.mover = -1;
  return road;
}

/** Fill notches in a loop's radius: each pass lifts a point to its neighbours' mean. */
function smooth(radius: Float64Array): void {
  const n = radius.length;
  for (let pass = 0; pass < LOOP_SMOOTH; pass++) {
    for (let k = 0; k < n; k++) {
      const mean = (radius[(k + n - 1) % n]! + radius[(k + 1) % n]!) / 2;
      if (mean > radius[k]!) radius[k] = mean;
    }
  }
}

/** True when a squad's block can walk the leg a to b straight: its centre line and both flanks are open (nav.mover set). */
export function legClear(world: World, a: Vec2, b: Vec2): boolean {
  const nav = world.map.nav;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  const sx = (dz / l) * LEG_FLANK;
  const sz = (-dx / l) * LEG_FLANK;
  return (
    nav.lineWalkableXZ(a.x, a.z, b.x, b.z) &&
    nav.lineWalkableXZ(a.x + sx, a.z + sz, b.x + sx, b.z + sz) &&
    nav.lineWalkableXZ(a.x - sx, a.z - sz, b.x - sx, b.z - sz)
  );
}

/** Column order from the head (the full column; lower quality takes a shorter one). */
export const COLUMN_HIGH: readonly string[] = [
  'ro_caesar',
  'ro_legate',
  'ro_praetorian',
  'ro_legionary',
  'ro_legionary',
  'ro_triarius',
  'ro_sagittarius',
  'ro_eques',
  'ro_eques',
];
export const COLUMN_MEDIUM: readonly string[] = ['ro_caesar', 'ro_legate', 'ro_praetorian', 'ro_legionary', 'ro_triarius', 'ro_sagittarius', 'ro_eques'];
export const COLUMN_LOW: readonly string[] = ['ro_caesar', 'ro_legate', 'ro_legionary', 'ro_triarius', 'ro_sagittarius', 'ro_eques'];

interface Marcher {
  sq: Squad;
  files: number;
  /** Arc length of the anchor, unwrapped (it grows lap after lap), and its loop segment. */
  s: number;
  seg: number;
  /** Arc length (unwrapped) of the current move's end. */
  aim: number;
  /** Wanted arc gap to the squad ahead (anchor to anchor). */
  gap: number;
  /** Seconds until a failed move is tried again. */
  wait: number;
}

/** A column of squads walking the loop, head first. */
export class Column {
  private readonly marchers: Marcher[] = [];
  private readonly p: Vec2 = { x: 0, z: 0 };

  constructor(
    private readonly world: World,
    readonly loop: MarchLoop,
    owner: number,
    types: readonly string[],
    headS: number,
  ) {
    const nav = world.map.nav;
    let s = headS;
    let prevDepth = 0;
    let prevRadius = 0;
    for (let i = 0; i < types.length; i++) {
      const type = getUnitType(types[i]!);
      if (i > 0) s -= prevDepth + prevRadius + type.radius + COLUMN_GAP;
      const facing = loop.pointAt(s, this.p);
      nav.mover = owner;
      const spot = nav.nearestWalkable(this.p, 20) ?? { x: this.p.x, z: this.p.z };
      nav.mover = -1;
      const sq = world.spawnSquad(owner, type.id, spot, facing);
      const files = Math.min(type.files, COLUMN_FILES);
      const m: Marcher = { sq, files, s, seg: loop.segmentAt(s), aim: s, gap: i === 0 ? 0 : headS - s, wait: 0 };
      this.marchers.push(m);
      this.order(m);
      formUp(sq);
      prevDepth = depthOf(sq);
      prevRadius = type.radius;
    }
  }

  /** The squads, head first. */
  get squads(): readonly Squad[] {
    return this.marchers.map((m) => m.sq);
  }

  /** Arc length (unwrapped) of the head squad and of the middle of the column. */
  get headS(): number {
    return this.marchers[0]?.s ?? 0;
  }

  get midS(): number {
    const ms = this.marchers;
    if (ms.length === 0) return 0;
    return (ms[0]!.s + ms[ms.length - 1]!.s) / 2;
  }

  /** Follow the squads along the loop, set each one's pace, and renew moves near their end. Call once a frame or tick. */
  step(dt: number): void {
    const loop = this.loop;
    const L = loop.length;
    const ms = this.marchers;
    for (const m of ms) {
      const a = m.sq.anchor;
      const w = loop.project(a.x, a.z, m.seg);
      m.seg = loop.segmentAt(w);
      let d = w - loop.wrap(m.s);
      if (d > L / 2) d -= L;
      else if (d < -L / 2) d += L;
      m.s += d;
    }
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]!;
      const sq = m.sq;
      if (sq.destroyed) continue;
      let pace = MARCH_PACE;
      if (i > 0) {
        // Keep the place behind the squad ahead: too far back walks faster, too close slower.
        const ahead = ms[i - 1]!;
        const gapNow = ahead.s - m.s;
        const wantGap = m.gap - ahead.gap;
        pace = MARCH_PACE * clamp(1 + (gapNow - wantGap) * GAP_GAIN, PACE_MIN, PACE_MAX);
      }
      m.wait = Math.max(0, m.wait - dt);
      if ((sq.order.kind !== 'move' || m.aim - m.s < RENEW) && m.wait <= 0) this.order(m);
      if (sq.order.kind === 'move') setPace(sq, pace);
    }
  }

  /** A move LOOKAHEAD ahead on the loop, facing the way the loop runs there. */
  private order(m: Marcher): void {
    const aim = m.s + LOOKAHEAD;
    const facing = this.loop.pointAt(aim, this.p);
    if (moveSquadTo(this.world.map.nav, m.sq, this.p, facing, m.files, null)) {
      m.aim = aim;
      setPace(m.sq, MARCH_PACE);
    } else m.wait = RETRY;
  }
}

/** Depth of a squad's block from its front rank (m), from its layout. */
function depthOf(sq: Squad): number {
  const m = motionOf(sq);
  syncLayout(sq, m);
  let d = 0;
  for (let i = 0; i < m.oz.length; i++) d = Math.max(d, Math.abs(m.oz[i]!));
  return d;
}

/** Put every man on his slot of the squad's current layout at once (a fresh column starts formed). */
function formUp(sq: Squad): void {
  const m = motionOf(sq);
  syncLayout(sq, m);
  if (m.ox.length < sq.soldiers.length) return;
  const a = sq.anchor;
  const c = Math.cos(sq.facing);
  const s = Math.sin(sq.facing);
  for (const so of sq.soldiers) {
    const ox = m.ox[so.slot] ?? 0;
    const oz = m.oz[so.slot] ?? 0;
    so.pos.x = a.x + ox * c + oz * s;
    so.pos.z = a.z - ox * s + oz * c;
    so.prevPos.x = so.pos.x;
    so.prevPos.z = so.pos.z;
    so.facing = sq.facing;
    so.prevFacing = sq.facing;
  }
}
