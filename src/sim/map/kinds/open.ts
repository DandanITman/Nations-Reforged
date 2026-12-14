// Helpers of the open maps (play-test round 8: Open Plains, Rolling Hills and Lakelands, maps without
// hard chokepoints): their start layouts, the main gold mine in the open middle with the heart round it,
// the lines from the middle between neighbouring starts (shared features go on them, so the starts on
// either side are as far), and per-player features at one local offset from every start (start frames,
// mirrored where the layout mirrors), so every player gets the same.

import { smoothstep } from '../../../core/math';
import { BANK_RISE, BANK_W, WATER_LEVEL } from '../constants';
import { centreDist } from './common';
import { NO_SITES, reserveCircle, startDist, type Gen, type Pt } from './gen';
import { addGoldMine } from './gold';
import { angleFromCentre, cornerLayout, variedCorners, polar, ringLayout, toWorld } from './layout';
import { forDisc, START_EDGE } from './shape';

const DEG = Math.PI / 180;
/** Flat pad under the main gold mine (m). */
const GOLD_PAD = 16;
/** The heart: at most this radius (m), and its edge at least this far from every start (m). */
const HEART_MAX = 85;
const HEART_START = 110;

/**
 * Starts far apart for 2 to 4 players: opposite corners for 2, every corner for 4, 3 on a ring at 120
 * degrees (`ring` of the shorter side from the middle).
 */
export function openStarts(g: Gen, ring: number): void {
  const side = Math.min(g.width, g.depth);
  if (g.players === 3) {
    const bearing = (g.geography?.range(-30, 30) ?? 0) * DEG;
    g.frames = ringLayout(g.width, g.depth, bearing, side * ring * g.landscape.radius);
  } else if (g.players === 2 && g.geography !== null) {
    // Keep opposite starts, but let the front swing away from the same corner-to-corner diagonal.
    const x = side * 0.2 + g.landscape.insetX;
    const z = side * 0.2 + g.landscape.insetZ;
    const tilt = g.geography.range(-0.17, 0.17) * side;
    g.frames = cornerLayout(g.width, g.depth, 2, x + Math.max(0, tilt), z + Math.max(0, -tilt));
  } else g.frames = variedCorners(g, g.players === 4 ? 4 : 2, side * 0.2);
}

/**
 * Angles (direction (sin a, cos a)) of the lines from the middle between neighbouring starts: square to
 * the line between them on 2 player maps (both ways), else midway between each pair of neighbours.
 */
export function splitAngles(g: Gen): number[] {
  const toward = g.frames.map((f) => angleFromCentre(f.x, f.z, g.cx, g.cz)).sort((p, q) => p - q);
  const out: number[] = [];
  for (let k = 0; k < toward.length; k++) {
    const a = toward[k]!;
    const b = k + 1 < toward.length ? toward[k + 1]! : toward[0]! + Math.PI * 2;
    out.push((a + b) / 2);
  }
  return out;
}

/** The point `dist` m from the middle along angle `ang`. */
export const fromMiddle = (g: Gen, ang: number, dist: number): Pt => ({ x: g.cx + Math.sin(ang) * dist, z: g.cz + Math.cos(ang) * dist });

/** The main gold mine in the middle on a flat pad, and the heart round it (contested rare sites go there first). */
export function centreGold(g: Gen): void {
  addGoldMine(g, g.cx, g.cz);
  g.pads.push({ x: g.cx, z: g.cz, r: GOLD_PAD, blend: 12, lift: 0.3 });
  reserveCircle(g, g.cx, g.cz, GOLD_PAD + 30, NO_SITES);
  g.heart = { x: g.cx, z: g.cz, r: Math.max(40, Math.min(HEART_MAX, centreDist(g) - HEART_START)) };
  g.regionSeeds.unshift({ x: g.cx, z: g.cz });
}

/** The first spot along the line at `ang` from `far` m in toward `near` m (every `step` m) where `test` holds, or null. */
export function alongLine(g: Gen, ang: number, near: number, far: number, step: number, test: (p: Pt) => boolean): Pt | null {
  for (let d = far; d >= near; d -= step) {
    const p = fromMiddle(g, ang, d);
    if (test(p)) return p;
  }
  return null;
}

/** One candidate of a per-player feature: local angle from the facing (degrees) and distance (m). */
export interface LocalSpot {
  deg: number;
  dist: number;
}

/**
 * The images at every start of the first candidate (each tried on both sides of the facing) whose
 * images all pass `test` and keep `gap` m apart, or null. Images are in start order.
 */
export function perPlayer(g: Gen, candidates: readonly LocalSpot[], test: (p: Pt) => boolean, gap: number, sides: readonly number[] = [1, -1]): Pt[] | null {
  const p: Pt = { x: 0, z: 0 };
  for (const c of candidates) {
    for (const sign of sides) {
      const lp = polar(c.deg * DEG * sign, c.dist);
      const spots: Pt[] = [];
      for (const f of g.frames) {
        toWorld(f, lp.x, lp.z, p);
        if (!test(p) || spots.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < gap)) break;
        spots.push({ x: p.x, z: p.z });
      }
      if (spots.length === g.frames.length) return spots;
    }
  }
  return null;
}

/** Shuffle once per feature, so mirrored terrain moves together and still has every fallback. */
export function localGrid(g: Gen, degs: readonly number[], dists: readonly number[]): LocalSpot[] {
  const out: LocalSpot[] = [];
  for (const dist of dists) for (const deg of degs) out.push({ deg, dist });
  if (g.geography !== null) {
    for (let i = out.length - 1; i > 0; i--) {
      const j = g.geography.int(0, i);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
  }
  return out;
}

/**
 * Gentle shores (run in the kind's relief): the ground round every pond and lake lobe out past the
 * start grounds eases down to the bank top over `shore` m, so the water lies in a shallow dip rather
 * than a pit with cliffs round it.
 */
export function easeShores(g: Gen, shore: number): void {
  const low = WATER_LEVEL + BANK_RISE;
  const heights = g.heights;
  for (const p of g.ponds) {
    if (startDist(g, p.x, p.z) < START_EDGE + p.r) continue;
    const inner = p.r + BANK_W;
    forDisc(g, p.x, p.z, inner + shore, (i, d) => {
      const h = heights[i]!;
      if (h > low) heights[i] = low + (h - low) * smoothstep(inner, inner + shore, d);
    });
  }
}
