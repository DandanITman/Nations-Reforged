// Height shaping stages of a version 1 map (docs/TECH.md section 26.5), run in this order by the
// pipeline: base hills, the kind's relief (mountains, basin), river valleys eased down, start grounds,
// peaks, pads, the floodplain, back walls, then the hard water (river channels and fords, the island
// ring, ponds). Soft stages blend; the water comes last so banks and fords stay exact.

import { smoothstep } from '../../../core/math';
import { BANK_RISE, BANK_W, FORD_DEPTH, RIVER_DEPTH, WATER_LEVEL } from '../constants';
import { bandedField, FAR, riverEdgeDist, riverPointAt } from '../river';
import { angleGap, toLocal, type Pt, type StartFrame } from './layout';
import { vertexOf, type Gen } from './gen';

const BANK_TOP = WATER_LEVEL + BANK_RISE;
/** Lowest dry land the base hills make (no stray ponds). */
const MIN_LAND = BANK_TOP + 1.4;

/** Start ground: the core is shaped fully, then blends out to the edge (m from the start centre). */
export const START_CORE = 66;
export const START_EDGE = 100;
/** Dome and ridge starts: flat top, slope (rise over run) and how far the slope runs (m). */
const DOME_TOP = 16;
const DOME_RUN = 34;
const RIDGE_CREST = 8;
const RIDGE_RUN = 28;
const START_SLOPE = 0.15;
/** Back wall behind a 'wall' start: near face (m behind the start), half length, height. */
export const WALL_NEAR = 54;
export const WALL_HALF = 72;
const WALL_HEIGHT = 15;
/** Shore (m past the water's edge) over which the ground round a start's pond rises back to the start ground. */
const START_POND_SHORE = 34;

/** Base hills from layered noise, never below MIN_LAND. */
export function baseHeights(g: Gen): void {
  const { hw, hd, res, heights } = g;
  for (let iz = 0; iz < hd; iz++) {
    const z = iz * res;
    for (let ix = 0; ix < hw; ix++) {
      const x = ix * res;
      let h = g.baseLevel + g.baseAmp * g.hillsN.fbm(x / g.landscape.hills, z / g.landscape.hills, 4, 2, 0.45) + g.landscape.detail * g.detailN.fbm(x / 40, z / 40, 2);
      if (h < MIN_LAND) h = MIN_LAND;
      heights[iz * hw + ix] = h;
    }
  }
}

/** Distance fields of the rivers and range arms (banded around each centreline). */
export function buildFields(g: Gen): void {
  for (const r of g.rivers) {
    let maxHalf = 0;
    for (const h of r.info.halfWidth) maxHalf = Math.max(maxHalf, h);
    r.field = bandedField(r.info, g.hw, g.hd, g.res, maxHalf + BANK_W + r.valley + 8);
  }
  for (const a of g.arms) {
    let maxHalf = 0;
    for (const h of a.info.halfWidth) maxHalf = Math.max(maxHalf, h);
    a.field = bandedField(a.info, g.hw, g.hd, g.res, maxHalf + 16);
  }
}

/** Ease the land down toward the bank top beside every river and around the island ring. */
export function easeValleys(g: Gen): void {
  const { heights } = g;
  for (const r of g.rivers) {
    const f = r.field!;
    for (let i = 0; i < heights.length; i++) {
      const d = f.dist[i]!;
      if (d >= FAR) continue;
      const half = f.half[i]!;
      const vt = smoothstep(half + BANK_W, half + BANK_W + r.valley, d);
      if (vt < 1) heights[i] = BANK_TOP + (heights[i]! - BANK_TOP) * vt;
    }
  }
  const isl = g.island;
  if (isl !== null) {
    const valley = g.rivers.length > 0 ? g.rivers[0]!.valley : 80;
    const reach = isl.outer + BANK_W + valley;
    forDisc(g, isl.x, isl.z, reach, (i, d) => {
      const vt = smoothstep(isl.outer + BANK_W, reach, d);
      heights[i] = BANK_TOP + (heights[i]! - BANK_TOP) * vt;
    });
  }
}

/** Visit every vertex within r of (x, z) with its index and distance. */
export function forDisc(g: Gen, x: number, z: number, r: number, fn: (i: number, d: number, vx: number, vz: number) => void): void {
  const res = g.res;
  const ix0 = Math.max(0, Math.floor((x - r) / res));
  const ix1 = Math.min(g.hw - 1, Math.ceil((x + r) / res));
  const iz0 = Math.max(0, Math.floor((z - r) / res));
  const iz1 = Math.min(g.hd - 1, Math.ceil((z + r) / res));
  for (let iz = iz0; iz <= iz1; iz++) {
    const vz = iz * res;
    for (let ix = ix0; ix <= ix1; ix++) {
      const vx = ix * res;
      const d = Math.hypot(vx - x, vz - z);
      if (d <= r) fn(iz * g.hw + ix, d, vx, vz);
    }
  }
}

/** Mean height within r of (x, z). */
export function meanHeight(g: Gen, x: number, z: number, r: number): number {
  let sum = 0;
  let n = 0;
  forDisc(g, x, z, r, (i) => {
    sum += g.heights[i]!;
    n++;
  });
  return n > 0 ? sum / n : g.baseLevel;
}

/**
 * Round hills with level tops (signal towers on high points), shaped after the start grounds so their
 * blend never tilts a top. The summit stands its own height above the ground at its centre and at
 * least 4 m over the highest ground around it (up to 6 m more); the flanks blend from the summit level
 * down to the ground, so the tower spot is the hill's highest point.
 */
export function applyPeaks(g: Gen): void {
  for (const p of g.peaks) {
    const centre = g.heights[vertexOf(g, p.x, p.z)]!;
    let highest = -Infinity;
    forDisc(g, p.x, p.z, p.radius * 0.9, (i) => {
      highest = Math.max(highest, g.heights[i]!);
    });
    const summit = centre + Math.min(p.height + 6, Math.max(p.height, highest - centre + 4));
    forDisc(g, p.x, p.z, p.radius, (i, d) => {
      const h = g.heights[i]!;
      if (h < summit) g.heights[i] = h + (summit - h) * (1 - smoothstep(p.top, p.radius, d));
    });
  }
}

/** The ground profile of a start at local (lx, lz), relative to its top height. */
function profileDrop(profile: Gen['profile'], lx: number, lz: number): number {
  if (profile === 'dome') return START_SLOPE * Math.min(DOME_RUN, Math.max(0, Math.hypot(lx, lz) - DOME_TOP));
  if (profile === 'ridge') return START_SLOPE * Math.min(RIDGE_RUN, Math.max(0, Math.abs(lz) - RIDGE_CREST));
  return 0;
}

/**
 * Start grounds (TECH 26.5): flat open ground for the Town Hall and its farm slots. A dome start is a
 * low hill (Cataract), a ridge start a long rise across the facing (Renkaku); both stay gentle enough
 * for fields, mines and the woodcutter camp.
 */
export function shapeStarts(g: Gen): void {
  const lift = g.profile === 'dome' ? 3 : g.profile === 'ridge' ? 2.5 : 0;
  const core = g.landscape.startCore;
  const local: Pt = { x: 0, z: 0 };
  for (const st of g.starts) {
    const f = st.frame;
    const top = Math.max(WATER_LEVEL + 2.5 + (lift > 0 ? 5.2 : 0), meanHeight(g, f.x, f.z, 45) + lift);
    // The blend ends short of any river bank, so banks and fords near a start stay gentle.
    let edge = START_EDGE + core - START_CORE;
    for (const r of g.rivers) edge = Math.min(edge, riverEdgeDist(r.info, f.x, f.z) - BANK_W - 6);
    edge = Math.max(core + 12, edge);
    forDisc(g, f.x, f.z, edge, (i, d, vx, vz) => {
      toLocal(f, vx, vz, local);
      const target = top - profileDrop(g.profile, local.x, local.z);
      const w = 1 - smoothstep(core, edge, d);
      g.heights[i] = g.heights[i]! + (target - g.heights[i]!) * w;
    });
  }
}

/** Flat pads: each flattened to its own mean plus its lift, blended at the edge. */
export function applyPads(g: Gen): void {
  for (const p of g.pads) {
    const target = meanHeight(g, p.x, p.z, p.r) + p.lift;
    forDisc(g, p.x, p.z, p.r + p.blend, (i, d) => {
      const w = 1 - smoothstep(p.r, p.r + p.blend, d);
      g.heights[i] = g.heights[i]! + (target - g.heights[i]!) * w;
    });
  }
}

/** Where a vertex lies in the floodplain's ellipse: 0 at its middle, 1 on its rim, above 1 outside. */
export function floodShare(g: Gen, i: number): number {
  const fp = g.floodplain;
  if (fp === null) return Infinity;
  const f = g.rivers[fp.river]!.field!;
  const d = f.dist[i]!;
  if (d >= FAR) return Infinity;
  const lat = Math.max(0, d - f.half[i]!);
  const a = (f.s[i]! - fp.s) / fp.halfLen;
  const b = lat / fp.lat;
  return a * a + b * b;
}

/** floodShare below this: the floodplain lowers the ground there (applyFloodplain blends out to it). */
export const FLOOD_REACH = 1.7;

/**
 * Distance from (x, z) to the ground the floodplain lowers, from the plan alone (before the fields
 * exist): its reach is taken as the full lateral extent along the whole stretch, so it never
 * underestimates. Infinity on maps without a floodplain.
 */
export function floodplainClearance(g: Gen, x: number, z: number): number {
  const fp = g.floodplain;
  if (fp === null) return Infinity;
  const info = g.rivers[fp.river]!.info;
  const k = Math.sqrt(FLOOD_REACH);
  let best = Infinity;
  for (let s = fp.s - fp.halfLen * k; s <= fp.s + fp.halfLen * k + 3; s += 6) {
    const p = riverPointAt(info, s);
    best = Math.min(best, Math.hypot(p.x - x, p.z - z) - p.half - fp.lat * k);
  }
  return best;
}

/** The floodable valley: a low flat floor beside the river, rising gently to its rim. */
export function applyFloodplain(g: Gen): void {
  if (g.floodplain === null) return;
  const { heights } = g;
  for (let i = 0; i < heights.length; i++) {
    const e = floodShare(g, i);
    if (e >= FLOOD_REACH) continue;
    const floor = BANK_TOP + 0.5 * Math.min(1, e);
    const w = 1 - smoothstep(1, FLOOD_REACH, e);
    if (heights[i]! > floor) heights[i] = heights[i]! + (floor - heights[i]!) * w;
  }
}

/** Back walls behind 'wall' starts (Teikaku): a steep massif block from WALL_NEAR m behind out to the edge. */
export function applyWalls(g: Gen): void {
  if (g.profile !== 'wall') return;
  const local: Pt = { x: 0, z: 0 };
  for (const st of g.starts) {
    const f = st.frame;
    const reach = Math.hypot(g.width, g.depth);
    forDisc(g, f.x, f.z, reach, (i, _d, vx, vz) => {
      toLocal(f, vx, vz, local);
      // The faces wander a little (the near face stays within 3 m of WALL_NEAR, for the Teikaku edge).
      const back = -local.z - 3 * g.shapeN.noise(local.x / 26, 4.7 + f.x * 0.01);
      const side = Math.abs(local.x) + 8 * g.shapeN.noise(back / 30, 9.1 + f.z * 0.01);
      if (back < WALL_NEAR - 3 || side > WALL_HALF) return;
      const p = smoothstep(WALL_NEAR - 3, WALL_NEAR, back) * (1 - smoothstep(WALL_HALF - 3, WALL_HALF, side));
      if (p <= 0) return;
      const rough = 1 + 0.18 * g.shapeN.fbm(vx / 30, vz / 30, 2);
      g.heights[i] = g.heights[i]! + WALL_HEIGHT * rough * p;
      g.massif[i] = Math.max(g.massif[i]!, p);
    });
  }
}

/** Whether (x, z) lies in the back wall block of a 'wall' start (with a margin). */
export function inWall(g: Gen, f: StartFrame, x: number, z: number, margin: number): boolean {
  if (g.profile !== 'wall') return false;
  const local = toLocal(f, x, z, { x: 0, z: 0 });
  return -local.z > WALL_NEAR - 6 - margin && Math.abs(local.x) < WALL_HALF + 8 + margin;
}

/** River channels, banks and fords; the island and its ring; ponds. Banks and channels only lower the land. */
export function carveWater(g: Gen): void {
  const { heights, hw, res } = g;
  for (const r of g.rivers) {
    const f = r.field!;
    for (let i = 0; i < heights.length; i++) {
      const d = f.dist[i]!;
      if (d >= FAR) continue;
      const half = f.half[i]!;
      if (d >= half + BANK_W) continue;
      let h: number;
      if (d >= half) {
        h = WATER_LEVEL + (BANK_RISE * (d - half)) / BANK_W;
      } else {
        const x = (i % hw) * res;
        const z = Math.floor(i / hw) * res;
        let dep = r.depth * (1 + 0.12 * g.riverN.noise(x / 30, z / 30));
        const s = f.s[i]!;
        for (const fd of r.fords) {
          const k = smoothstep(fd.halfLength, fd.halfLength + 10, Math.abs(s - fd.s));
          dep = Math.min(dep, FORD_DEPTH + (dep - FORD_DEPTH) * k);
        }
        h = WATER_LEVEL - Math.max(0.05, dep * smoothstep(0, 3.5, half - d));
      }
      if (h < heights[i]!) heights[i] = h;
    }
  }

  const isl = g.island;
  if (isl !== null) {
    const mid = (isl.radius + isl.outer) / 2;
    forDisc(g, isl.x, isl.z, isl.outer + BANK_W, (i, d, vx, vz) => {
      if (d <= isl.radius) {
        // The island: a bank up from the water, then a low flat top.
        const inn = isl.radius - d;
        heights[i] = WATER_LEVEL + BANK_RISE * Math.min(1, inn / BANK_W) + 0.8 * smoothstep(BANK_W, BANK_W + 6, inn);
        return;
      }
      let h: number;
      if (d >= isl.outer) {
        h = WATER_LEVEL + (BANK_RISE * (d - isl.outer)) / BANK_W;
      } else {
        const a = Math.atan2(vx - isl.x, vz - isl.z);
        let dep = RIVER_DEPTH * (1 + 0.1 * g.riverN.noise(vx / 30, vz / 30));
        for (const fa of isl.fordAngles) {
          const arc = angleGap(a, fa) * mid;
          const k = smoothstep(isl.fordHalf, isl.fordHalf + 8, arc);
          dep = Math.min(dep, FORD_DEPTH + (dep - FORD_DEPTH) * k);
        }
        h = WATER_LEVEL - Math.max(0.05, dep * smoothstep(0, 3.5, Math.min(d - isl.radius, isl.outer - d)));
      }
      if (h < heights[i]!) heights[i] = h;
    });
  }

  for (const p of g.ponds) {
    // A start's pond lies by the raised start ground: a longer shore keeps its bank under cliff steepness
    // (play-test round 16: it sat in a pit ringed by cliffs).
    const reach = p.r + (g.starts.some((s) => s.pond === p) ? START_POND_SHORE : 18);
    forDisc(g, p.x, p.z, reach, (i, d) => {
      let h: number;
      if (d < p.r) h = WATER_LEVEL - Math.max(0.05, 2.2 * smoothstep(0, 5, p.r - d));
      else if (d < p.r + BANK_W) h = WATER_LEVEL + (BANK_RISE * (d - p.r)) / BANK_W;
      else h = BANK_TOP + (heights[i]! - BANK_TOP) * smoothstep(p.r + BANK_W, reach, d);
      if (h < heights[i]!) heights[i] = h;
    });
  }
}

/** Distance from every vertex to the nearest water edge (rivers, the island ring, ponds). */
export function computeWet(g: Gen): void {
  const wet = g.wet;
  wet.fill(FAR);
  for (const r of g.rivers) {
    const f = r.field!;
    for (let i = 0; i < wet.length; i++) {
      const d = f.dist[i]!;
      if (d >= FAR) continue;
      const e = d - f.half[i]!;
      if (e < wet[i]!) wet[i] = e;
    }
  }
  const isl = g.island;
  if (isl !== null) {
    forDisc(g, isl.x, isl.z, isl.outer + 120, (i, d) => {
      const e = d < isl.radius ? isl.radius - d : d > isl.outer ? d - isl.outer : -Math.min(d - isl.radius, isl.outer - d);
      if (e < wet[i]!) wet[i] = e;
    });
  }
  for (const p of g.ponds) {
    forDisc(g, p.x, p.z, p.r + 120, (i, d) => {
      const e = d - p.r;
      if (e < wet[i]!) wet[i] = e;
    });
  }
}
