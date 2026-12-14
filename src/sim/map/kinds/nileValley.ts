// Nile Valley (GDD 16, docs/TECH.md sections 26.5 and 30): one great river splits the map. Its arms
// meet at an island in the middle, reached by a shallow crossing from each bank: the main gold mine
// lies in its middle and the landmark beside it (on 2 player maps with an odd relic count the odd
// relic too, so both banks are as far from it). Each arm has a ford further out (3 to 4 crossings in
// all). Upriver a dam holds back the water: break it and the low farmland valley below floods. Signal
// towers on high points, ruins, relics. Starts are low hills with a pond beside them (the Cataract
// fort's water).

import { RELICS_PER_SIZE } from '../../../data/relics';
import { planCities } from './cities';
import { addSite, SITE_RADIUS } from './sites';
import { riverPointAt } from '../river';
import type { MapData } from '../types';
import {
  buildArm,
  centreDist,
  inMapLength,
  midBand,
  noisyHalf,
  PEAK_ANGLES,
  perPlayerPeaks,
  placeCount,
  sharedPeaks,
  placeRelics,
} from './common';
import { NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, startDist, type Gen, type RiverFeature } from './gen';
import { addBesideGold, addGoldMine } from './gold';
import { variedCorners, ringLayout } from './layout';
import type { KindDef } from './pipeline';

const DEG = Math.PI / 180;
/** Island radius and the channel ring around it (m): room for the gold mine and the landmark beside it. */
const ISLAND_R = 38;
const RING_W = 22;
/** The landmark (and the odd relic) stands this far from the gold mine in the island's middle (m). */
const BESIDE_GOLD = 23;
/** Floodplain and dam keep this far from every start centre (m). */
const FLOOD_START_CLEAR = 92;
/**
 * Half length (m) of the river fords along the river, and of the island crossings along the ring
 * (play-test round 16: at least 30 m wide, room for an army block of 30 to 40 m).
 */
const FORD_HALF_MIN = 15;
const FORD_HALF_MAX = 18;
const ISLAND_FORD_HALF = 15;

function plan(g: Gen): string {
  const side = Math.min(g.width, g.depth);
  g.baseLevel = 11;
  g.baseAmp = 10;
  g.treeScale = 0.75;
  g.profile = 'dome';

  // Starts and the arms of the river between them (angles from the centre).
  let arms: number[];
  let upstream: number;
  if (g.players === 3) {
    g.frames = ringLayout(g.width, g.depth, 0, side * 0.32 * g.landscape.radius);
    arms = [60 * DEG, Math.PI, 300 * DEG];
    upstream = 1;
  } else if (g.players === 4) {
    g.frames = variedCorners(g, 4, side * 0.2);
    arms = [Math.PI, 0];
    upstream = 0;
  } else {
    g.frames = variedCorners(g, 2, side * 0.2);
    const a = g.frames[0]!;
    const b = g.frames[1]!;
    // Square to the line between the starts; the upstream arm is the northern one.
    const split = Math.atan2(-(b.z - a.z), b.x - a.x);
    const a1 = split;
    const a2 = split + Math.PI;
    arms = Math.cos(a1) < Math.cos(a2) ? [a1, a2] : [a2, a1];
    upstream = 0;
  }

  // The island ring and its crossings (midway between neighbouring arms, toward each bank).
  // More compact islands leave room for longer river arms. On a small board the northern
  // arm must still fit the entire floodplain and dam, including in three-player games.
  const radius = g.geography?.range(38, side < 600 ? 41 : 50) ?? ISLAND_R;
  const outer = radius + (g.geography?.range(19, side < 600 ? 23 : 28) ?? RING_W);
  const sorted = arms.slice().sort((p, q) => p - q);
  const fordAngles: number[] = [];
  for (let k = 0; k < sorted.length; k++) {
    const a = sorted[k]!;
    const b = k + 1 < sorted.length ? sorted[k + 1]! : sorted[0]! + Math.PI * 2;
    fordAngles.push((a + b) / 2);
  }
  const mid = (radius + outer) / 2;
  g.island = {
    x: g.cx,
    z: g.cz,
    radius,
    outer,
    fords: fordAngles.map((a) => ({ x: g.cx + Math.sin(a) * mid, z: g.cz + Math.cos(a) * mid })),
    fordAngles,
    fordHalf: ISLAND_FORD_HALF,
  };

  // The arms: broad, meandering less near the island; the dam's stretch narrows into a gorge.
  const amp = side * (g.players === 2 ? 0.055 : 0.032) * (g.geography?.range(0.55, 1.25) ?? 1);
  const channel = g.geography?.range(10, 13.5) ?? 11.5;
  g.rivers = arms.map((a, k): RiverFeature => ({
    info: buildArm(g, a, { r0: outer - 6, amp, taper: 80, half: noisyHalf(g, channel, 10, 13.5, k * 3.1), row: k * 5.7 }),
    field: null,
    valley: 100,
    depth: 2.4,
    fords: [],
  }));

  // Floodplain, dam and fords along the upstream arm; every arm gets a ford at the floodplain's distance.
  const up = g.rivers[upstream]!;
  const lenIn = inMapLength(g, up.info, 30);
  let halfLen = Math.min(75, Math.max(46, lenIn * 0.2));
  let sMid = Math.max(70, lenIn * (g.geography?.range(0.34, 0.54) ?? 0.42));
  while (sMid + halfLen + 38 > lenIn - 52 && halfLen > 34) {
    halfLen -= 4;
    sMid = Math.max(60, Math.min(sMid, lenIn - 52 - 38 - halfLen));
  }
  const sDam = sMid + halfLen + 38;
  if (sDam > lenIn - 40) return 'no room for the dam';
  // How far the floodplain may reach from the water, keeping clear of every start.
  let lat = 42;
  for (let s = sMid - halfLen; s <= sMid + halfLen; s += 8) {
    const p = riverPointAt(up.info, s);
    lat = Math.min(lat, startDist(g, p.x, p.z) - p.half - FLOOD_START_CLEAR);
  }
  if (lat < 18) return 'no room for the floodplain';
  g.floodplain = { river: upstream, s: sMid, halfLen, lat };

  const fordS = sMid;
  g.rivers.forEach((r, k) => {
    const len = inMapLength(g, r.info, 30);
    const at = Math.min(fordS, len - 60);
    const p = riverPointAt(r.info, at);
    r.fords.push({ kind: 'ford', x: p.x, z: p.z, s: at, halfLength: g.rng.range(FORD_HALF_MIN, FORD_HALF_MAX), river: k });
  });
  // A 4th crossing on 2 player maps, now and then: a second ford down the other arm.
  if (g.players === 2 && g.rng.chance(0.5)) {
    const r = g.rivers[1 - upstream]!;
    const len = inMapLength(g, r.info, 30);
    const at = fordS + len * 0.32;
    if (at < len - 55) {
      const p = riverPointAt(r.info, at);
      r.fords.push({ kind: 'ford', x: p.x, z: p.z, s: at, halfLength: g.rng.range(FORD_HALF_MIN, FORD_HALF_MAX), river: 1 - upstream });
    }
  }

  // The dam across the gorge, facing downstream (toward the island); a reservoir behind it.
  const hw = up.info.halfWidth;
  for (let i = 0; i < hw.length; i++) {
    const s = up.info.s[i]!;
    if (Math.abs(s - sDam) < 24) hw[i] = Math.min(hw[i]!, 10.5);
    else if (s > sDam + 14 && s < sDam + 90) hw[i] = Math.min(16, hw[i]! * 1.35);
  }
  const dp = riverPointAt(up.info, sDam);
  if (startDist(g, dp.x, dp.z) < FLOOD_START_CLEAR + 20) return 'dam near a start';
  const rot = Math.atan2(-dp.tx, -dp.tz);
  addSite(g, 'dam', dp.x, dp.z, rot);
  const nx = Math.cos(rot);
  const nz = -Math.sin(rot);
  for (const sgn of [-1, 1]) g.pads.push({ x: dp.x + nx * 22 * sgn, z: dp.z + nz * 22 * sgn, r: 7, blend: 8, lift: 0.3 });
  reserveCircle(g, dp.x, dp.z, 32, NO_TREES | NO_ROCKS);
  reserveCircle(g, dp.x, dp.z, 44, NO_SITES);

  // The island: the main gold mine in its middle, every crossing leading straight to it; the landmark
  // beside it toward a river arm, so the starts either side of that arm are as far from it. On 2 player
  // maps the island lies on the line where both starts are as far: the odd relic goes there too.
  addGoldMine(g, g.cx, g.cz);
  const lmArm = g.rng.int(0, arms.length - 1);
  addBesideGold(g, 'landmark', arms[lmArm]!, BESIDE_GOLD);
  if (g.players === 2 && RELICS_PER_SIZE[g.size] % 2 === 1) addBesideGold(g, 'relicSite', arms[1 - lmArm]!, BESIDE_GOLD);
  reserveCircle(g, g.cx, g.cz, outer + 12, NO_SITES | NO_TREES | NO_ROCKS);
  for (const r of g.rivers) for (const f of r.fords) reserveCircle(g, f.x, f.z, f.halfLength + 16, NO_TREES | NO_ROCKS | NO_SITES);
  for (const f of g.island.fords) reserveCircle(g, f.x, f.z, ISLAND_FORD_HALF + 10, NO_TREES | NO_ROCKS);

  // Signal towers on high points: one per player between the start and the river; with 4 players,
  // one on each bank between the two starts there.
  const d = centreDist(g);
  if (g.players === 4) {
    const half = Math.min(g.width, g.depth) / 2;
    if (!sharedPeaks(g, [{ x: 0, z: g.cz }, { x: g.width, z: g.cz }], half * 0.3, half - 60)) return 'peaks';
  } else if (!perPlayerPeaks(g, PEAK_ANGLES, [0.55, 0.64, 0.74, 0.46, 0.84].map((k) => Math.max(100, d * k)))) return 'peaks';

  // Second and third city sites on each bank, clear of the river, the fords, the floodplain and the peaks.
  planCities(g);

  g.regionSeeds.push({ x: g.cx, z: g.cz });
  const fp = riverPointAt(up.info, sMid);
  g.regionSeeds.push({ x: fp.x, z: fp.z }, { x: dp.x, z: dp.z });
  for (const r of g.rivers) for (const f of r.fords) g.regionSeeds.push({ x: f.x, z: f.z });
  return '';
}

function sites(g: Gen, map: MapData, slope: Float32Array): string {
  const n = g.frames.length;
  const ruins = n === 2 ? 2 * g.rng.int(1, 2) : n;
  const d = centreDist(g);
  if (!placeCount(g, map, slope, 'ruins', ruins, midBand(g, 20, 120, 0.5, 0.95), d * 0.35, d * 0.8)) return 'ruins';
  return placeRelics(g, map, slope, Math.max(SITE_RADIUS.landmark + 70, d * 0.3), d * 0.8) ? '' : 'relics';
}

export const nileValley: KindDef = {
  plan,
  sites,
  dirt: 0.22,
  depositOrbits: (g) => (g.players === 2 ? g.rng.int(3, 4) : g.players === 3 ? g.rng.int(2, 3) : 2),
};
