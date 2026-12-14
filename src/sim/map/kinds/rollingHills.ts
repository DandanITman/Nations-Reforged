// Rolling Hills (play-test round 8, an open map without hard chokepoints): gentle round hills with
// many ways round them, forest patches between, and a few shallow streams from near the middle out to
// the edges with a wide ford every 50 m or so (and the open middle, where the streams begin, to march
// round them). The main gold mine stands in the middle with the landmark beside it; a signal tower on
// a peak between each start and the middle; the same hills at the same places round every start;
// ruins and relics. Starts are long low ridges.

import { smoothstep } from '../../../core/math';
import { planCities } from './cities';
import { riverPointAt } from '../river';
import type { MapData } from '../types';
import { buildArm, centreDist, inMapLength, midBand, noisyHalf, PEAK_ANGLES, perPlayerPeaks, placeCount, placeRelics } from './common';
import { insideMap, NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, startDist, type Gen, type Pt, type RiverFeature } from './gen';
import { addBesideGold } from './gold';
import { featureClearance } from './kit';
import { centreGold, localGrid, openStarts, perPlayer, splitAngles } from './open';
import type { KindDef } from './pipeline';
import { forDisc, START_EDGE } from './shape';

/** Stream half width (m) about its middle, its valley (m) and its depth (m) between the fords. */
const STREAM_HALF = 5.5;
const STREAM_VALLEY = 60;
const STREAM_DEPTH = 1.3;
/** A ford every this far along a stream (m), each this long either way (m). */
const FORD_STEP = 50;
const FORD_HALF_MIN = 14;
const FORD_HALF_MAX = 16;
/** The landmark stands this far from the gold mine (m), toward a stream's head. */
const LANDMARK_OFF = 25;
/** Hills: height (m) and foot radius (m) ranges, and how many sets (one hill per player each). */
const HILL_H_MIN = 6;
const HILL_H_MAX = 9;
const HILL_R_MIN = 50;
const HILL_R_MAX = 70;
const HILL_SETS = 4;

interface Hill {
  x: number;
  z: number;
  r: number;
  h: number;
}

/** The hills planned with the layout, raised in relief(). */
const hillsOf = new WeakMap<Gen, Hill[]>();

function plan(g: Gen): string {
  g.baseLevel = 9;
  g.baseAmp = 8;
  g.treeScale = 1.15;
  g.profile = 'ridge';
  openStarts(g, 0.34);
  centreGold(g);
  const d = centreDist(g);
  const heart = g.heart!;

  // Streams along the lines between neighbouring starts: both lines on 2 player maps, one axis (both
  // ends) on 4 player maps, every line on 3 player maps.
  const lines = splitAngles(g);
  const pick = g.players === 4 ? [0, 2].map((k) => (k + g.rng.int(0, 1)) % 4) : lines.map((_, k) => k);
  const r0 = Math.max(70, heart.r + (g.geography?.range(12, 50) ?? 20));
  pick.forEach((k, idx) => {
    const info = buildArm(g, lines[k]!, { r0, amp: 10, taper: 60, half: noisyHalf(g, STREAM_HALF, 4.5, 6.5, 11 + idx * 3.7), row: 21 + idx * 5.3 });
    const stream: RiverFeature = { info, field: null, valley: STREAM_VALLEY, depth: STREAM_DEPTH, fords: [] };
    const end = inMapLength(g, info, 24);
    for (let s = 16; s <= end - 6; s += FORD_STEP + g.rng.range(-6, 6)) {
      const p = riverPointAt(info, s);
      const halfLength = g.rng.range(FORD_HALF_MIN, FORD_HALF_MAX);
      stream.fords.push({ kind: 'ford', x: p.x, z: p.z, s, halfLength, river: g.rivers.length });
      reserveCircle(g, p.x, p.z, halfLength + 14, NO_TREES | NO_ROCKS | NO_SITES);
    }
    g.rivers.push(stream);
  });
  // The landmark beside the gold mine on a flat pad, toward the head of a stream.
  const lm = addBesideGold(g, 'landmark', lines[pick[g.rng.int(0, pick.length - 1)]!]!, LANDMARK_OFF).site;
  g.pads.push({ x: lm.x, z: lm.z, r: 13, blend: 10, lift: 0.3 });

  // Signal towers on peaks, one per player, between the start and the middle; then the city sites (the
  // hills below keep off them).
  if (!perPlayerPeaks(g, PEAK_ANGLES, [0.6, 0.7, 0.5, 0.8, 0.42, 0.9].map((k) => Math.max(100, d * k)))) return 'peaks';
  planCities(g);

  // The hills: the same at the same places round every start, out on the open ground.
  const hills: Hill[] = [];
  const spots = localGrid(g, [40, 70, 100, 130, 20, 160, 55, 85, 115], [0.5, 0.75, 0.62, 0.9, 1.05].map((k) => Math.max(140, d * k)));
  for (let set = 0; set < HILL_SETS; set++) {
    const r = g.rng.range(HILL_R_MIN, HILL_R_MAX);
    const h = g.rng.range(HILL_H_MIN, HILL_H_MAX);
    const fits = (p: Pt): boolean =>
      insideMap(g, p.x, p.z, -r * 0.3) &&
      startDist(g, p.x, p.z) >= START_EDGE + r * 0.5 &&
      featureClearance(g, p.x, p.z) >= r * 0.8 &&
      Math.hypot(p.x - g.cx, p.z - g.cz) >= heart.r + r * 0.6 &&
      hills.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= (q.r + r) * 0.75);
    const at = perPlayer(g, spots, fits, r * 1.5);
    if (at === null) continue;
    for (const p of at) hills.push({ x: p.x, z: p.z, r, h });
  }
  hillsOf.set(g, hills);
  return '';
}

/** Raise the hills: a smooth round bump each, gentle enough to march over (under 13 degrees). */
function relief(g: Gen): void {
  const { heights } = g;
  for (const hl of hillsOf.get(g) ?? []) {
    forDisc(g, hl.x, hl.z, hl.r, (i, dist) => {
      heights[i] = heights[i]! + hl.h * (1 - smoothstep(0, hl.r, dist));
    });
  }
}

function sites(g: Gen, map: MapData, slope: Float32Array): string {
  const n = g.frames.length;
  const d = centreDist(g);
  const ruins = n === 2 ? 2 * g.rng.int(1, 2) : n;
  if (!placeCount(g, map, slope, 'ruins', ruins, midBand(g, 25, 125, 0.45, 0.9), d * 0.35, d * 0.8)) return 'ruins';
  return placeRelics(g, map, slope, d * 0.35, d * 0.85) ? '' : 'relics';
}

export const rollingHills: KindDef = {
  plan,
  relief,
  sites,
  dirt: 0.34,
  depositOrbits: (g) => (g.players === 2 ? g.rng.int(3, 4) : 2),
};
