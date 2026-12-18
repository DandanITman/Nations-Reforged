// The Fortify layouts (docs/TECH.md section 23.3, GDD 8.2 to 8.6). Tight and Roomy grow the hull of
// the city's buildings; the specials follow the land: Teikaku backs onto a cliff or river edge, Renkaku
// strings enclosures along a ridge, Cataract follows a hilltop and sends spur walls down to the water,
// Castle-and-Town builds a keep into the corner of a Roomy ring nearest the Town Hall. Layouts are work
// in chunks (TECH 31); the shapes of the specials are shared with the Fortify estimate.

import { localToWorld } from '../../core/math';
import { RING_MARGIN, type FortLayout } from '../../data/forts';
import { heightAt } from '../map/heightfield';
import type { World } from '../World';
import { NAV_BORDER } from '../nav/buildNav';
import { ringOpts, spotIn, unit, type CityGeo, type Layout, type P2 } from './citygeo';
import { cornerFlags, offsetConvex, rayToConvex, reversePoly, signedArea } from './geom';
import { arcDist, pointAt, samplePolygon, samplePolyline, wrapArc, type Samples } from './line';
import { rectBlocked } from './obstacles';
import { buildOpenWork, buildRingWork, nearestPoint, type Built, type Ctx, type RingOpts } from './ring';
import { barrierAlong, findRidge, FREE, GROUND, nearestWater, onHill, openRadius, pointKind } from './terrain';
import { BROW_REACH, EDGE_EXTEND, EDGE_MIN_SPAN, EDGE_REACH, HILL_RADIUS, KEEP_MIN, KEEP_SIDE, RIDGE_MAX_HALF, RIDGE_STEP, SPUR_GAP, SPUR_MAX } from './tuning';
import { fortsOf } from './state';
import { runAll, type Work } from './work';

/** Why a special finds no room beyond its ring (round 16, plain words for the Fortify menu). */
const WHY_CROSS = 'No room for the cross walls on the ridge';
const WHY_SPURS = 'No way down to the water for the spur walls';
const WHY_KEEP = 'No corner of the ring fits the keep';

/** The hull grown by `margin` (positive order). */
export const grown = (geo: CityGeo, margin: number): number[] => offsetConvex(geo.hull, margin);

/** Points about every 2 m around a polygon (in negative order) with outward normals. */
function ringPoints(poly: number[]): Samples {
  const p = poly.slice();
  if (signedArea(p) > 0) reversePoly(p);
  return samplePolygon(p, cornerFlags(p));
}

const flatOf = (sm: Samples): number[] => sm.x.flatMap((x, i) => [x, sm.z[i]!]);

/**
 * How far Tight, Roomy and Castle-and-Town rings may be pulled in when the full ring finds no room
 * (round 16): shares of the layout's margin, tried in turn. A pulled-in Roomy ring is still roomier
 * than Tight.
 */
export const PULL_IN: Record<FortLayout, readonly number[]> = {
  tight: [1, 0.6],
  roomy: [1, 0.7, 0.45],
  teikaku: [1],
  renkaku: [1],
  cataract: [1],
  castleTown: [1, 0.7],
  squareFort: [1],
};

/** A square encloses the Town Hall, even if the rest of the city sprawls. Try the hall's own
 * axes first, then turn or move the whole fort before enlarging it. Never bend a side around a
 * building or shift a tower away from its corner. Empty field slots can be replanned as for Tight. */
export function* squareFits(ctx: Ctx, geo: CityGeo): Generator<{ poly: number[]; op: RingOpts } | null> {
  const facing = Math.atan2(geo.door.x - geo.th.x, geo.door.z - geo.th.z);
  let tries = 0;
  let fits = 0;
  for (const half of [20, 22, 24, 26, 28, 30, 32, 34]) {
    for (const shift of [0, 4, 8]) {
      for (const turn of [0, 1, -1, 2, -2, 3]) {
        const rot = facing + turn * Math.PI / 12;
        for (let k = 0; k < (shift === 0 ? 1 : 8); k++) {
          if (++tries % 16 === 0) yield null; // Let the time-sliced planner pause between batches.
          const centre = localToWorld(geo.th, rot + k * Math.PI / 4, 0, shift);
          const poly = clearSquare(ctx, centre, rot, half);
          if (poly === null) continue;
          const front = { x: Math.sin(rot), z: Math.cos(rot) };
          const op: RingOpts = {
            fixedCorners: true, centre, gateDirs: [front, { x: -front.x, z: -front.z }],
            gateMin: 1, gateMax: 2, seed: geo.door, mode: 'carve', hull: null,
            spacing: Infinity, enemy: null,
          };
          yield { poly, op };
          if (++fits >= 12) return; // Bound the full gate and reachability checks on blocked terrain.
        }
      }
    }
  }
}

/** Negative winding, as for a traced outline. Corner pieces face out on the diagonal. */
function clearSquare(ctx: Ctx, centre: P2, rot: number, half: number): number[] | null {
  const poly: number[] = [];
  const t = ctx.tower / 2;
  for (let i = 0; i < 4; i++) {
    const a = rot + i * Math.PI / 2;
    const mid = localToWorld(centre, a, 0, half);
    if (rectBlocked(ctx.o, mid.x, mid.z, half - t, ctx.thick / 2, a)) return null;
    const p = localToWorld(centre, a, -half, half);
    if (pointKind(ctx.map, p.x, p.z) !== GROUND || rectBlocked(ctx.o, p.x, p.z, t, t, a - Math.PI / 4)) return null;
    poly.push(p.x, p.z);
  }
  return poly;
}

function* squareFort(ctx: Ctx, geo: CityGeo, banned: P2[]): Work<Layout | null> {
  for (const fit of squareFits(ctx, geo)) {
    if (!fit) {
      yield 'layout:square';
      continue;
    }
    const ring = yield* buildRingWork(ctx, fit.poly, fit.op, banned);
    if (ring) return { ring, extra: [], probes: [] };
  }
  ctx.why ??= 'No room for a square around the Town Hall';
  return null;
}

/** A ring's base shape bent to the ground, and the hull grown by `margin` (the shape its corner towers follow). */
export function plainShape(world: World, geo: CityGeo, margin: number): { shape: Shape; poly: number[] } {
  const poly = grown(geo, margin);
  return { shape: fitGround(world, geo, margin, poly), poly };
}

/** Ring options of a plain base shape: corners from the grown hull, towers where it meets an edge. */
export function plainOpts(
  world: World,
  ctx: Ctx,
  geo: CityGeo,
  base: 'tight' | 'roomy',
  fit: { shape: Shape; poly: number[] },
  corners: P2[] = [],
): RingOpts {
  return { ...ringOpts(world, ctx, geo, base, [], corners.concat(fit.shape.corners)), cornerPoly: fit.poly };
}

function* plainRing(world: World, ctx: Ctx, geo: CityGeo, base: 'tight' | 'roomy', banned: P2[], scale: number): Work<Layout | null> {
  const fit = plainShape(world, geo, RING_MARGIN[base] * scale);
  yield 'layout:fit';
  const ring = yield* buildRingWork(ctx, fit.shape.flat, plainOpts(world, ctx, geo, base, fit), banned);
  return ring === null ? null : { ring, extra: [], probes: [] };
}

/** A special's base shape: the ring polygon and the points on it that want a tower. */
export interface Shape {
  flat: number[];
  corners: P2[];
}

/**
 * Teikaku's shape (GDD 8.4): the Roomy ring with the points that face a cliff or river edge within
 * EDGE_REACH of the Town Hall moved onto it, and towers where the side walls leave the ring. Null when
 * no edge covers EDGE_MIN_SPAN of the ring's angle.
 */
export function teikakuShape(world: World, geo: CityGeo): Shape | null {
  return runAll(teikakuShapeWork(world, geo));
}

/** Rays cast toward the edge between two yields. */
const EDGE_RAYS = 24;

/** Ground fit (round 16): an edge at least this far past the hull holds the ring (m). */
const FIT_GAP = 2;
/** The ring moves onto an edge only when it would run at least this far past it (m). */
const FIT_SLACK = 1;
/** And only along runs of at least this many ring points (about 2 m apart): a lone steep bump is crossed. */
const FIT_RUN = 4;
/** How far into the edge the ring rests, so its line stays on the free wall (m). */
const FIT_INTO = 1;

/** Distance along a ray to the map's rim (its blocked border cells: free wall, like a cliff), or Infinity. */
function rimAlong(world: World, ox: number, oz: number, ux: number, uz: number): number {
  const nav = world.map.nav;
  const lo = NAV_BORDER * nav.cell;
  const hx = nav.cols * nav.cell - lo;
  const hz = nav.rows * nav.cell - lo;
  let t = Infinity;
  if (ux < -1e-9) t = Math.min(t, (lo - ox) / ux);
  else if (ux > 1e-9) t = Math.min(t, (hx - ox) / ux);
  if (uz < -1e-9) t = Math.min(t, (lo - oz) / uz);
  else if (uz > 1e-9) t = Math.min(t, (hz - oz) / uz);
  return t;
}

/**
 * A ring's base shape bent to the ground (round 16, GDD 8.1 and 8.3): where a cliff, deep water or the
 * map's rim lies between the city's buildings and the hull grown by `margin`, the ring rests on that
 * edge instead of running past it (the edge is free wall), with a tower where the wall meets the edge.
 * The grown hull as it is when no edge is near. Remembered per city and margin until what it reads changes.
 */
export function fitGround(world: World, geo: CityGeo, margin: number, poly = grown(geo, margin)): Shape {
  const fits = fortsOf(world).fits;
  const id = `${geo.city.id}:${margin}`;
  const key = edgeKey(world, geo);
  const hit = fits.get(id);
  if (hit !== undefined && hit.key === key) return hit.shape;
  const shape = fitShape(world, geo, poly);
  fits.set(id, { key, shape });
  return shape;
}

function fitShape(world: World, geo: CityGeo, poly: number[]): Shape {
  const map = world.map;
  const sm = ringPoints(poly);
  const n = sm.x.length;
  const { c } = geo;
  let reach = 0;
  for (let i = 0; i < n; i++) reach = Math.max(reach, Math.hypot(sm.x[i]! - c.x, sm.z[i]! - c.z));
  // Rays start where barriers may begin; most cities stand on open ground and cast none at all.
  const open = openRadius(map, c.x, c.z, reach);
  const to = new Float64Array(n).fill(-1);
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const ux0 = sm.x[i]! - c.x;
    const uz0 = sm.z[i]! - c.z;
    const r = Math.hypot(ux0, uz0);
    const u = unit(ux0, uz0);
    const rim = rimAlong(world, c.x, c.z, u.x, u.z);
    if (r <= open && rim >= r) continue;
    const t = Math.min(rim, r <= open ? Infinity : barrierAlong(map, c.x, c.z, u.x, u.z, r, open));
    if (!(t < r - FIT_SLACK) || t < rayToConvex(geo.hull, c.x, c.z, u.x, u.z) + FIT_GAP) continue;
    to[i] = Math.min(r, t + FIT_INTO);
    hits++;
  }
  // Every point on an edge leaves no ground for a gate either way: keep the shape as it is.
  if (hits === 0 || hits === n) return { flat: poly, corners: [] };
  // Runs of FIT_RUN points or more move onto the edge; the points either side of a run get towers.
  let start = 0;
  while (to[start]! >= 0) start++;
  const corners: P2[] = [];
  const moved = new Uint8Array(n);
  for (let k = 0; k < n; ) {
    if (to[(start + k) % n]! < 0) {
      k++;
      continue;
    }
    let len = 0;
    while (k + len < n && to[(start + k + len) % n]! >= 0) len++;
    if (len >= FIT_RUN) {
      for (let q = 0; q < len; q++) moved[(start + k + q) % n] = 1;
      const before = (start + k + n - 1) % n;
      const after = (start + k + len) % n;
      corners.push({ x: sm.x[before]!, z: sm.z[before]! }, { x: sm.x[after]!, z: sm.z[after]! });
    }
    k += len;
  }
  if (corners.length === 0) return { flat: poly, corners: [] };
  for (let i = 0; i < n; i++) {
    if (moved[i] !== 1) continue;
    const u = unit(sm.x[i]! - c.x, sm.z[i]! - c.z);
    sm.x[i] = c.x + u.x * to[i]!;
    sm.z[i] = c.z + u.z * to[i]!;
  }
  return { flat: flatOf(sm), corners };
}

const keyBits = new Float64Array(1);
const keyWords = new Int32Array(keyBits.buffer);

/** Hash of exactly what Teikaku's edge test reads: the hull, the Town Hall and the terrain epoch. */
function edgeKey(world: World, geo: CityGeo): number {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    h = Math.imul(h ^ (v | 0), 0x01000193);
  };
  const exact = (v: number): void => {
    keyBits[0] = v;
    mix(keyWords[0]!);
    mix(keyWords[1]!);
  };
  mix(geo.hull.length);
  for (let i = 0; i < geo.hull.length; i++) exact(geo.hull[i]!);
  exact(geo.th.x);
  exact(geo.th.z);
  mix(fortsOf(world).terrainEpoch);
  return h >>> 0;
}

/** teikakuShape as work in chunks (TECH 31); remembered per city until what it reads changes. */
export function* teikakuShapeWork(world: World, geo: CityGeo): Work<Shape | null> {
  const edges = fortsOf(world).edges;
  const key = edgeKey(world, geo);
  const hit = edges.get(geo.city.id);
  if (hit !== undefined && hit.key === key) return hit.shape;
  const shape = yield* edgeShape(world, geo);
  edges.set(geo.city.id, { key, shape });
  return shape;
}

/** Teikaku's edge test itself (teikakuShape). */
function* edgeShape(world: World, geo: CityGeo): Work<Shape | null> {
  const sm = ringPoints(grown(geo, RING_MARGIN.roomy));
  const n = sm.x.length;
  const { c, th } = geo;
  const hit: number[] = [];
  // Rays start where barriers may begin (the same answers, without walking the open ground).
  let reach = 0;
  for (let i = 0; i < n; i++) reach = Math.max(reach, Math.hypot(sm.x[i]! - c.x, sm.z[i]! - c.z) + EDGE_EXTEND);
  const open = openRadius(world.map, c.x, c.z, reach);
  for (let i = 0; i < n; i++) {
    if (i > 0 && i % EDGE_RAYS === 0) yield 'layout:edge';
    const ux0 = sm.x[i]! - c.x;
    const uz0 = sm.z[i]! - c.z;
    const r = Math.hypot(ux0, uz0);
    const u = unit(ux0, uz0);
    const h = rayToConvex(geo.hull, c.x, c.z, u.x, u.z);
    const t = barrierAlong(world.map, c.x, c.z, u.x, u.z, r + EDGE_EXTEND, open);
    const ok = t !== Infinity && t >= h + 2 && Math.hypot(c.x + u.x * t - th.x, c.z + u.z * t - th.z) <= EDGE_REACH;
    hit.push(ok ? t : -1);
  }
  // The longest run of points facing the edge (around the ring).
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < n; i++) {
    if (hit[i]! < 0 || hit[(i + n - 1) % n]! >= 0) continue;
    let len = 0;
    while (len < n && hit[(i + len) % n]! >= 0) len++;
    if (len > bestLen) {
      bestLen = len;
      bestStart = i;
    }
  }
  if (bestStart < 0 || bestLen < 3) return null;
  // The angle the run covers, summed step by step (a run may wrap more than half way round).
  let span = 0;
  let prev = Math.atan2(sm.x[bestStart]! - c.x, sm.z[bestStart]! - c.z);
  for (let k = 1; k < bestLen; k++) {
    const i = (bestStart + k) % n;
    const a = Math.atan2(sm.x[i]! - c.x, sm.z[i]! - c.z);
    let d = Math.abs(a - prev);
    if (d > Math.PI) d = Math.PI * 2 - d;
    span += d;
    prev = a;
  }
  if (span < EDGE_MIN_SPAN) return null;
  for (let k = 0; k < bestLen; k++) {
    const i = (bestStart + k) % n;
    const u = unit(sm.x[i]! - c.x, sm.z[i]! - c.z);
    // Just past the first barrier point, so the back of the ring lies on the edge.
    const t = hit[i]! + 0.5;
    sm.x[i] = c.x + u.x * t;
    sm.z[i] = c.z + u.z * t;
  }
  // Towers where the side walls leave the ring.
  const before = (bestStart + n - 1) % n;
  const after = (bestStart + bestLen) % n;
  const corners = [
    { x: sm.x[before]!, z: sm.z[before]! },
    { x: sm.x[after]!, z: sm.z[after]! },
  ];
  return { flat: flatOf(sm), corners };
}

/**
 * Teikaku (GDD 8.4): a Roomy ring whose back runs along a cliff or river edge within EDGE_REACH of the
 * Town Hall. Points facing the edge move onto it (free wall); the stretches between become side walls.
 */
function* teikaku(world: World, ctx: Ctx, geo: CityGeo, banned: P2[]): Work<Layout | null> {
  const shape = yield* teikakuShapeWork(world, geo);
  if (shape === null) return null;
  yield 'layout:edge';
  const ring = yield* buildRingWork(ctx, shape.flat, ringOpts(world, ctx, geo, 'roomy', [], shape.corners), banned);
  return ring === null ? null : { ring, extra: [], probes: [] };
}

/** The points of a wall line between two points of a ring line, each end snapped onto it. */
export function innerLine(line: Built['line'], pts: readonly P2[]): number[] {
  const a = nearestPoint(line, pts[0]!.x, pts[0]!.z);
  const b = nearestPoint(line, pts[pts.length - 1]!.x, pts[pts.length - 1]!.z);
  const flat: number[] = [line.x[a]!, line.z[a]!];
  for (let k = 1; k < pts.length - 1; k++) flat.push(pts[k]!.x, pts[k]!.z);
  flat.push(line.x[b]!, line.z[b]!);
  return flat;
}

/** A wall line between two points of a ring (each end snapped onto the ring line), with a gate when asked. */
function innerWall(ctx: Ctx, ring: Built, pts: P2[], gate: boolean, towers: number[] = []): Work<Built | null> {
  return buildOpenWork(ctx, samplePolyline(innerLine(ring.line, pts)), { gate, towers, endMargin: ctx.tower * 0.5 + 2 });
}

/** An artificial hill has just one way through the outer wall. Internal gates still connect the yards. */
function earthGates(opts: RingOpts, raised: boolean): RingOpts {
  return raised ? { ...opts, gateMin: 1, gateMax: 1 } : opts;
}

/** Renkaku's frame (GDD 8.4): the ridge axes from the Town Hall and the box of the city's hull across them, grown by the Tight margin. */
export interface RidgeFrame {
  raised: boolean;
  /** Unit axis along the ridge and across it. */
  ax: number;
  az: number;
  px: number;
  pz: number;
  o: P2;
  /** The grown box: a along the ridge, p across it (m from the Town Hall). */
  a0: number;
  a1: number;
  p0: number;
  p1: number;
  /** How far enclosures may run along the ridge each way (m). */
  limit: number;
}

/** Orient a built ridge toward the clearest approach. All yards sit between town and gate. */
function approach(world: World, geo: CityGeo) {
  let best = -1, ax = 1, az = 0;
  for (const dir of [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }]) {
    const reach = barrierAlong(world.map, geo.th.x, geo.th.z, dir.x, dir.z, RIDGE_MAX_HALF + RIDGE_STEP);
    if (reach > best) {
      best = reach;
      ax = dir.x;
      az = dir.z;
    }
  }
  return { ax, az, half: RIDGE_MAX_HALF };
}

/** Use the natural ridge when available. */
export function ridgeFrame(world: World, geo: CityGeo): RidgeFrame {
  const natural = findRidge(world.map, geo.th.x, geo.th.z);
  const ridge = natural ?? approach(world, geo);
  const o = geo.th;
  const ax = ridge.ax;
  const az = ridge.az;
  const px = az;
  const pz = -ax;
  let amin = Infinity;
  let amax = -Infinity;
  let pmin = Infinity;
  let pmax = -Infinity;
  for (let i = 0; i < geo.hull.length; i += 2) {
    const dx = geo.hull[i]! - o.x;
    const dz = geo.hull[i + 1]! - o.z;
    const a = dx * ax + dz * az;
    const p = dx * px + dz * pz;
    amin = Math.min(amin, a);
    amax = Math.max(amax, a);
    pmin = Math.min(pmin, p);
    pmax = Math.max(pmax, p);
  }
  const m = RING_MARGIN.tight;
  return { raised: !natural, ax, az, px, pz, o, a0: amin - m, a1: amax + m, p0: pmin - m, p1: pmax + m, limit: ridge.half + RIDGE_STEP };
}

/** The point at a along the ridge and p across it. */
export const ridgeAt = (f: RidgeFrame, a: number, p: number): P2 => ({ x: f.o.x + f.ax * a + f.px * p, z: f.o.z + f.az * a + f.pz * p });

/** Where `count` enclosures run along the ridge (b0 to b1, len long), or null when they do not fit on it. */
export function ridgeRun(f: RidgeFrame, count: number): { b0: number; b1: number; len: number } | null {
  const width = f.p1 - f.p0;
  if (f.raised) {
    // Splitting the city itself would leave an enclosed yard behind the Town Hall with no exit.
    const yard = Math.max(18, Math.min(28, width * 0.75));
    const b1 = f.a1 + (count - 1) * yard;
    return b1 <= f.limit ? { b0: f.a0, b1, len: b1 - f.a0 } : null;
  }
  const len = Math.max(f.a1 - f.a0, count * width * 0.85);
  if (len > 2 * f.limit) return null;
  let b0 = (f.a0 + f.a1) * 0.5 - len * 0.5;
  if (b0 < -f.limit) b0 = -f.limit;
  if (b0 + len > f.limit) b0 = f.limit - len;
  const b1 = b0 + len;
  if (b0 > f.a0 + 1e-6 || b1 < f.a1 - 1e-6) return null;
  return { b0, b1, len };
}

export function ridgeCut(f: RidgeFrame, run: { b0: number; b1: number; len: number }, count: number, k: number) {
  if (f.raised) return { ideal: f.a1 + (run.b1 - f.a1) * (k - 1) / (count - 1), room: 0 };
  return { ideal: run.b0 + run.len * k / count, room: run.len / (2 * count) - 4 };
}

export function ridgeOpts(world: World, ctx: Ctx, geo: CityGeo, f: RidgeFrame, junctions: P2[]): RingOpts {
  const dirs = f.raised ? [{ x: f.ax, z: f.az }] : [];
  return earthGates({ ...ringOpts(world, ctx, geo, 'tight', dirs, junctions), overSlots: true }, f.raised);
}

/** Renkaku (GDD 8.4): 2 or 3 enclosures in a row along a ridge, sharing their cross walls. */
function* renkaku(world: World, ctx: Ctx, geo: CityGeo, banned: P2[]): Work<Layout | null> {
  const f = ridgeFrame(world, geo);
  const { p0, p1 } = f;
  const at = (a: number, p: number): P2 => ridgeAt(f, a, p);
  for (const count of f.raised ? [2] : [3, 2]) {
    const run = ridgeRun(f, count);
    if (run === null) continue;
    const { b0, b1 } = run;
    // Cross walls: where each fits (shifted a little when buildings are in the way).
    const cuts: number[] = [];
    for (let k = 1; k < count; k++) {
      const { ideal, room } = ridgeCut(f, run, count, k);
      for (let d = 0; d <= room; d += 2) {
        let done = false;
        for (const sign of d === 0 ? [1] : [1, -1]) {
          const c = ideal + d * sign;
          const s = at(c, p0);
          const e = at(c, p1);
          const wall = yield* buildOpenWork(ctx, samplePolyline([s.x, s.z, e.x, e.z]), { gate: true, endMargin: ctx.tower * 0.5 + 2 });
          yield 'layout:cut';
          if (wall !== null) {
            cuts.push(c);
            done = true;
            break;
          }
        }
        if (done) break;
      }
    }
    if (cuts.length === 0) continue;
    const poly = [at(b0, p0), at(b1, p0), at(b1, p1), at(b0, p1)].flatMap((v) => [v.x, v.z]);
    const junctions: P2[] = [];
    for (const c of cuts) junctions.push(at(c, p0), at(c, p1));
    // Free farm slots along the ridge do not cut the box short: the walls run over them.
    const ring = yield* buildRingWork(ctx, poly, ridgeOpts(world, ctx, geo, f, junctions), banned);
    if (ring === null) continue;
    const cross: Built[] = [];
    for (const c of cuts) {
      const wall = yield* innerWall(ctx, ring, [at(c, p0), at(c, p1)], true);
      if (wall !== null) cross.push(wall);
    }
    if (cross.length === 0) continue;
    const probes: P2[] = [];
    const edges = [b0, ...cuts, b1];
    for (let k = 0; k + 1 < edges.length; k++) {
      const q0 = at(edges[k]!, p0);
      const q1 = at(edges[k + 1]!, p0);
      const q2 = at(edges[k + 1]!, p1);
      const q3 = at(edges[k]!, p1);
      const box = [q0.x, q0.z, q1.x, q1.z, q2.x, q2.z, q3.x, q3.z];
      const mid = at((edges[k]! + edges[k + 1]!) * 0.5, (p0 + p1) * 0.5);
      probes.push(spotIn(ctx, box, mid.x, mid.z));
    }
    yield 'layout:cross';
    return { ring, extra: cross, probes, raised: f.raised };
  }
  ctx.why ??= WHY_CROSS;
  return null;
}

/** The spur line from arc s of a ring straight down to the nearest water, ending in it: flat points, or null. */
export function spurLine(map: Ctx['map'], line: Built['line'], s: number): number[] | null {
  const p = { x: 0, z: 0, nx: 0, nz: 0 };
  pointAt(line, s, p);
  const w = nearestWater(map, p.x, p.z, SPUR_MAX);
  if (w === null) return null;
  const u = unit(w.x - p.x, w.z - p.z);
  if (u.x * p.nx + u.z * p.nz < 0.2) return null;
  const toW = Math.hypot(w.x - p.x, w.z - p.z);
  let end = Math.min(SPUR_MAX, toW + 6);
  for (let t = 2; t <= SPUR_MAX; t += 1) {
    if (pointKind(map, p.x + u.x * t, p.z + u.z * t) === FREE) {
      end = t + 1;
      break;
    }
  }
  if (end < 4) return null;
  return [p.x, p.z, p.x + u.x * end, p.z + u.z * end];
}

/** A spur wall from arc s of the ring straight down to the nearest water, ending in it. */
function* spurFrom(ctx: Ctx, line: Built['line'], s: number): Work<Built | null> {
  const pts = spurLine(ctx.map, line, s);
  if (pts === null) return null;
  return yield* buildOpenWork(ctx, samplePolyline(pts), { gate: false });
}

/** Cataract's shape (GDD 8.5): the Tight ring pushed out to the brow of the hill, and the way to the water. The workers provide a hill on level ground. */
export function cataractShape(world: World, geo: CityGeo): { flat: number[]; water: P2; toWater: P2; raised: boolean } | null {
  const map = world.map;
  const { th, c } = geo;
  const water = nearestWater(map, th.x, th.z);
  if (water === null) return null;
  const toWater = unit(water.x - c.x, water.z - c.z);
  if (!onHill(map, th.x, th.z)) return { flat: grown(geo, RING_MARGIN.tight), water, toWater, raised: true };
  const h0 = heightAt(map, th.x, th.z);
  let mean = 0;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    mean += heightAt(map, th.x + Math.sin(a) * HILL_RADIUS, th.z + Math.cos(a) * HILL_RADIUS);
  }
  const brow = (h0 + mean / 16) * 0.5;
  const sm = ringPoints(grown(geo, RING_MARGIN.tight));
  for (let i = 0; i < sm.x.length; i++) {
    const x0 = sm.x[i]!;
    const z0 = sm.z[i]!;
    let best = 0;
    for (let t = 1; t <= BROW_REACH; t++) {
      if (heightAt(map, x0 + sm.nx[i]! * t, z0 + sm.nz[i]! * t) < brow) break;
      best = t;
    }
    sm.x[i] = x0 + sm.nx[i]! * best;
    sm.z[i] = z0 + sm.nz[i]! * best;
  }
  return { flat: flatOf(sm), water, toWater, raised: false };
}

/**
 * Where Cataract's spurs leave the ring: either side of the gate that faces the water (a guarded way
 * down to it), else the ring point nearest the water. `gates` are the ring's gate spans.
 */
export function spurRoots(line: Built['line'], gates: readonly { a: number; b: number }[], c: P2, toWater: P2, water: P2): number[] {
  let roots: number[] = [];
  let bestDot = Math.cos(Math.PI / 4);
  const p = { x: 0, z: 0, nx: 0, nz: 0 };
  for (const sp of gates) {
    pointAt(line, (sp.a + sp.b) * 0.5, p);
    const u = unit(p.x - c.x, p.z - c.z);
    const d = u.x * toWater.x + u.z * toWater.z;
    if (d > bestDot) {
      bestDot = d;
      roots = [(sp.a + sp.b) * 0.5 - SPUR_GAP * 0.5, (sp.a + sp.b) * 0.5 + SPUR_GAP * 0.5];
    }
  }
  if (roots.length === 0) roots = [line.s[nearestPoint(line, water.x, water.z)]!];
  return roots;
}

/** One spur near each root, clear of the gates, made by `tryAt` (null where it does not fit). */
export function* spursAt<T>(
  line: Built['line'],
  roots: readonly number[],
  gates: readonly { a: number; b: number }[],
  tryAt: (s: number) => Work<T | null>,
): Work<T[]> {
  const out: T[] = [];
  for (const root of roots) {
    for (let d = 0; d <= 20; d += 4) {
      let done = false;
      for (const sign of d === 0 ? [1] : [1, -1]) {
        const s = wrapArc(line, root + d * sign);
        if (gates.some((g) => arcDist(line, s, (g.a + g.b) * 0.5) < (g.b - g.a) * 0.5 + 2)) continue;
        const spur = yield* tryAt(s);
        if (spur !== null) {
          out.push(spur);
          done = true;
          break;
        }
      }
      if (done) break;
    }
  }
  return out;
}

/** Keep the only approach on land, outside the spur walls that end at the river. */
export function cataractOpts(world: World, ctx: Ctx, geo: CityGeo, shape: { toWater: P2; raised: boolean }): RingOpts {
  const dir = shape.raised ? { x: -shape.toWater.x, z: -shape.toWater.z } : shape.toWater;
  return earthGates(ringOpts(world, ctx, geo, 'tight', [dir]), shape.raised);
}

/**
 * Cataract (GDD 8.5): a Tight ring pushed out to the brow of the hill, a water gate on the side facing
 * the river, and 1 or 2 spur walls from the ring down into the water.
 */
function* cataract(world: World, ctx: Ctx, geo: CityGeo, banned: P2[]): Work<Layout | null> {
  const shape = cataractShape(world, geo);
  if (shape === null) return null;
  yield 'layout:brow';
  const ring = yield* buildRingWork(ctx, shape.flat, cataractOpts(world, ctx, geo, shape), banned);
  if (ring === null) return null;
  const line = ring.line;
  const gates = ring.spans.filter((sp) => sp.type === 'gate');
  const roots = spurRoots(line, gates, geo.c, shape.toWater, shape.water);
  const spurs = yield* spursAt(line, roots, gates, (s) => spurFrom(ctx, line, s));
  if (spurs.length === 0) {
    ctx.why = WHY_SPURS;
    return null;
  }
  return { ring, extra: spurs, probes: [], raised: shape.raised };
}

/** A spot for Castle-and-Town's keep: the ring corner P, the keep's ends A and B on the ring, and its inner corner Q. */
export interface KeepSpot {
  P: P2;
  A: P2;
  B: P2;
  Q: P2;
}

/**
 * Keep spots in the order Castle-and-Town tries them (GDD 8.6): the three corners of the grown ring
 * `off` nearest the Town Hall, each with sides of KEEP_SIDE down to KEEP_MIN m.
 */
export function keepSpots(geo: CityGeo, off: readonly number[], fit?: Shape): KeepSpot[] {
  const flags = cornerFlags(off);
  const n = off.length >> 1;
  const order: number[] = [];
  // A corner the ring left for a cliff or the water (round 16) holds no keep.
  const onRing = (i: number): boolean => {
    if (fit === undefined || fit.flat === off) return true;
    const f = fit.flat;
    for (let k = 0; k < f.length; k += 2) if (Math.hypot(f[k]! - off[i * 2]!, f[k + 1]! - off[i * 2 + 1]!) < 3) return true;
    return false;
  };
  for (let i = 0; i < n; i++) if (flags[i] && onRing(i)) order.push(i);
  const dist = (i: number): number => Math.hypot(off[i * 2]! - geo.th.x, off[i * 2 + 1]! - geo.th.z);
  order.sort((a, b) => dist(a) - dist(b) || a - b);
  const out: KeepSpot[] = [];
  for (const ci of order.slice(0, 3)) {
    const P = { x: off[ci * 2]!, z: off[ci * 2 + 1]! };
    const prev = (ci + n - 1) % n;
    const next = (ci + 1) % n;
    const l1 = Math.hypot(off[prev * 2]! - P.x, off[prev * 2 + 1]! - P.z);
    const l2 = Math.hypot(off[next * 2]! - P.x, off[next * 2 + 1]! - P.z);
    const e1 = unit(off[prev * 2]! - P.x, off[prev * 2 + 1]! - P.z);
    const e2 = unit(off[next * 2]! - P.x, off[next * 2 + 1]! - P.z);
    for (const k0 of [KEEP_SIDE, (KEEP_SIDE + KEEP_MIN) * 0.5, KEEP_MIN]) {
      const k = Math.min(k0, l1 * 0.45, l2 * 0.45);
      if (k < KEEP_MIN) continue;
      const A = { x: P.x + e1.x * k, z: P.z + e1.z * k };
      const B = { x: P.x + e2.x * k, z: P.z + e2.z * k };
      out.push({ P, A, B, Q: { x: A.x + B.x - P.x, z: A.z + B.z - P.z } });
    }
  }
  return out;
}

/** Arc along the keep line from A to the tower at its inner corner Q (A snapped onto the ring line). */
export function keepTowerArc(line: Built['line'], spot: KeepSpot): number {
  const ka = nearestPoint(line, spot.A.x, spot.A.z);
  return Math.hypot(spot.Q.x - line.x[ka]!, spot.Q.z - line.z[ka]!);
}

/** Castle-and-Town (GDD 8.6): a Roomy ring with a small keep built into the corner nearest the Town Hall. */
function* castleTown(world: World, ctx: Ctx, geo: CityGeo, banned: P2[], scale: number): Work<Layout | null> {
  const fit = plainShape(world, geo, RING_MARGIN.roomy * scale);
  yield 'layout:fit';
  for (const spot of keepSpots(geo, fit.poly, fit.shape)) {
    const { P, A, B, Q } = spot;
    const ring = yield* buildRingWork(ctx, fit.shape.flat, plainOpts(world, ctx, geo, 'roomy', fit, [A, B]), banned);
    if (ring === null) return null;
    const keep = yield* innerWall(ctx, ring, [A, Q, B], true, [keepTowerArc(ring.line, spot)]);
    if (keep === null) continue;
    const box = [A.x, A.z, P.x, P.z, B.x, B.z, Q.x, Q.z];
    return { ring, extra: [keep], probes: [spotIn(ctx, box, (P.x + Q.x) * 0.5, (P.z + Q.z) * 0.5)] };
  }
  ctx.why ??= WHY_KEEP;
  return null;
}

/** Build a layout's lines, or null when it does not fit (or a special's terrain test fails). */
export function buildLayout(world: World, ctx: Ctx, geo: CityGeo, layout: FortLayout, banned: P2[], scale = 1): Layout | null {
  return runAll(buildLayoutWork(world, ctx, geo, layout, banned, scale));
}

/** buildLayout as work in chunks (TECH 31). `scale` pulls Tight, Roomy and Castle-and-Town in (PULL_IN). */
export function buildLayoutWork(world: World, ctx: Ctx, geo: CityGeo, layout: FortLayout, banned: P2[], scale = 1): Work<Layout | null> {
  switch (layout) {
    case 'tight':
    case 'roomy':
      return plainRing(world, ctx, geo, layout, banned, scale);
    case 'teikaku':
      return teikaku(world, ctx, geo, banned);
    case 'renkaku':
      return renkaku(world, ctx, geo, banned);
    case 'cataract':
      return cataract(world, ctx, geo, banned);
    case 'castleTown':
      return castleTown(world, ctx, geo, banned, scale);
    case 'squareFort':
      return squareFort(ctx, geo, banned);
  }
  return nothing();
}

/** Work that finds nothing (an unknown layout). */
function* nothing(): Work<null> {
  return null;
}
