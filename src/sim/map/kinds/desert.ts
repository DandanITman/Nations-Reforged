// Desert (play-test round 14): sand dunes and gravel flats, rocky mesas, a few oases and no river.
// Every start keeps its forest and its own oasis (the dome start's pond); one more oasis lies out at
// the same place round every start, and a shared one on each line between neighbouring starts. Palms
// ring every oasis and green ground round the water holds the farms; the rest of the map has a few
// dry groves at the same places round every start and a few thin clumps, so wood is scarce. Mesas
// (flat-topped sandstone hills with cliff faces) stand at the same places round every start. The
// contested stone and metal lie in rocky outcrops (a ring of boulders round a low knoll) at the same
// places too (on crowded maps, one on each line between neighbours), and boulders ring the main gold mine
// in the open middle, with a way in toward every start. Dry wadis (sandy beds a little below the
// plain, no water) run from near the middle out to the edges along the lines between neighbouring
// starts. Ruins and relics. Starts are low hills with their oasis beside them.

import { smoothstep } from '../../../core/math';
import { planCities } from './cities';
import { BANK_RISE, TAN28, TWO_PI, WATER_LEVEL } from '../constants';
import type { PlannedDeposits } from '../deposits';
import { heightAt } from '../heightfield';
import { bandedField, FAR, riverEdgeDist, type RiverInfo } from '../river';
import { maxSlopeAround } from '../slopes';
import { TerrainKind, type MapData, type RockInstance, type TreeInstance } from '../types';
import { buildArm, centreDist, midBand, placeCount, placeRelics } from './common';
import { insideMap, NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, reserved, startDist, vertexOf, type Circle, type Gen, type Pt } from './gen';
import { featureClearance, isolatedTrunk } from './kit';
import { angleFromCentre, angleGap, polar as polarPt, toLocal, toWorld } from './layout';
import { alongLine, centreGold, easeShores, localGrid, openStarts, perPlayer, splitAngles } from './open';
import type { KindDef } from './pipeline';
import { forDisc, meanHeight, START_EDGE } from './shape';

const DEG = Math.PI / 180;
/** Dunes: crest height (m), crest spacing (m) and the size of the dune fields between flatter sand (m). */
const DUNE_H = 2.4;
const DUNE_WAVE = 64;
const DUNE_PATCH = 260;
/** Oases: radius ranges (m) of the per-player and the shared ones; the ground round them eases down over SHORE m. */
const OASIS_MIN = 11;
const OASIS_MAX = 14;
const SHARED_MIN = 12;
const SHARED_MAX = 16;
const SHORE = 40;
/** Green ground (farmland) reaches about this far from the water (m). */
const GREEN = 24;
/** Palms ring each oasis between these distances past its water (m), about PALM_STEP m apart. */
const PALM_IN = 5;
const PALM_OUT = 14;
const PALM_STEP = 4.6;
/** Share of the inner ring's palm spots left empty (more further out), and two open gaps this wide either side. */
const PALM_SKIP = 0.4;
const PALM_GAP = 26 * DEG;
/** The start ponds sit in steep pits, so their palms stand farther out, up on the rim. */
const START_PALM_IN = 13;
const START_PALM_OUT = 22;
/** Palms stand at least this far above the water (m): past the bank. */
const PALM_DRY = BANK_RISE + 0.05;
/** Mesas: top radius and height ranges (m), the cliff face's run and the skirt below it (m), sets tried. */
const MESA_R_MIN = 13;
const MESA_R_MAX = 21;
const MESA_H_MIN = 9;
const MESA_H_MAX = 13;
const MESA_FACE = 7;
const MESA_SKIRT = 10;
const MESA_SETS = 2;
/** Wadis: half width of the dry bed, its banks and its depth (m); the bed stays WADI_DRY m above the water. */
const WADI_HALF = 8;
const WADI_BANK = 14;
const WADI_DEPTH = 2;
const WADI_DRY = BANK_RISE + 1.2;
/** Outcrops: the flat core, the boulder ring (m from the middle), the deposit radius (m), and the sets tried. */
const OUTCROP_CORE = 13;
const OUTCROP_IN = 15.5;
const OUTCROP_OUT = 24;
const OUTCROP_DEPOSIT = 6;
const OUTCROP_SETS = 2;
/** Boulders round the main gold mine (m from it), with a way in this wide either side toward every start. */
const GOLD_RING_IN = 35;
const GOLD_RING_OUT = 46;
const GOLD_GAP = 20 * DEG;
/** Tree count scale of the scattered clumps: wood is scarce. */
const TREE_SCALE = 0.05;
/** Dry groves (acacia and scrub clumps) per player, the same at the same places round every start: at most this many, one per this much land per player (m, the side of its square), their trees and size (m). */
const DRY_GROVES = 3;
const DRY_LAND = 130;
const DRY_TREES = 8;
const DRY_R = 9;

interface Mesa {
  x: number;
  z: number;
  /** Top radius, height and how far its skirt reaches (m). */
  r: number;
  h: number;
  reach: number;
}

/** A set of outcrops: one per player at the same local offset (images in start order), or one on each line between neighbouring starts (shared). */
interface Outcrop {
  at: Pt[];
  kind: 'stone' | 'metal';
  shared: boolean;
}

interface DesertPlan {
  wadis: RiverInfo[];
  mesas: Mesa[];
  /** Per-player oasis sets (images in start order) and the shared oases on the lines between starts. */
  oasisSets: Circle[][];
  shared: Circle[];
  outcrops: Outcrop[];
  /** Direction of the dune crests (radians). */
  duneAng: number;
  /** Per vertex: share of the wadi's depth (1 on its bed, 0 past its banks), filled by relief(). */
  wadi: Float32Array;
}

const plans = new WeakMap<Gen, DesertPlan>();

/** Distance from (x, z) to the nearest wadi bed's edge (m), Infinity without one. */
function wadiClear(p: DesertPlan, x: number, z: number): number {
  let best = Infinity;
  for (const w of p.wadis) best = Math.min(best, riverEdgeDist(w, x, z));
  return best;
}

/** Plan an oasis (a pond) and keep sites off its shore. */
function addOasis(g: Gen, c: Circle): void {
  g.ponds.push(c);
  reserveCircle(g, c.x, c.z, c.r + 10, NO_SITES);
  const l = Math.hypot(g.cx - c.x, g.cz - c.z) || 1;
  const out = c.r + 20;
  g.regionSeeds.push({ x: c.x + ((g.cx - c.x) / l) * out, z: c.z + ((g.cz - c.z) / l) * out });
}

function plan(g: Gen): string {
  g.baseLevel = 9;
  g.baseAmp = 5;
  g.treeScale = TREE_SCALE;
  g.profile = 'dome';
  openStarts(g, 0.32);
  centreGold(g);
  const heart = g.heart!;
  const d = centreDist(g);
  const lines = splitAngles(g);
  const p: DesertPlan = { wadis: [], mesas: [], oasisSets: [], shared: [], outcrops: [], duneAng: g.rng.range(0, Math.PI), wadi: new Float32Array(g.hw * g.hd) };
  plans.set(g, p);

  // Dry wadis along the lines between neighbouring starts: both lines on 2 player maps, one axis (both
  // ends) on 4 player maps, every line on 3 player maps.
  const pick = g.players === 4 ? [0, 2].map((k) => (k + g.rng.int(0, 1)) % 4) : lines.map((_, k) => k);
  pick.forEach((k, idx) => {
    p.wadis.push(buildArm(g, lines[k]!, { r0: heart.r + 24, amp: 12, taper: 60, half: () => WADI_HALF, row: 31 + idx * 4.1 }));
  });

  // A shared oasis on each line between neighbouring starts, where it fits (in the wadi where one runs there).
  for (const ang of lines) {
    const r = g.rng.range(SHARED_MIN, SHARED_MAX);
    const near = heart.r + r + 50;
    const at = alongLine(g, ang, near, Math.max(near, d * 0.8), 4, (q) =>
      insideMap(g, q.x, q.z, r + 30) && startDist(g, q.x, q.z) >= START_EDGE + 30 + r && featureClearance(g, q.x, q.z) >= r + 40,
    );
    if (at === null) continue;
    const c = { x: at.x, z: at.z, r };
    p.shared.push(c);
    addOasis(g, c);
  }

  // One more oasis at the same place round every start, out where a second city could farm (closer
  // in to the shared ones where the map is crowded).
  const r = g.rng.range(OASIS_MIN, OASIS_MAX);
  const spots = localGrid(g, [45, 65, 30, 85, 105, 15, 125], [0.5, 0.62, 0.42, 0.75, 0.88].map((k) => Math.max(START_EDGE + 24 + r, d * k)));
  // On a crowded four-way map the gap between shared oases can be narrow.
  if (g.geography !== null && g.players === 4 && g.size === 'small') {
    spots.push(...localGrid(g, [0, 5, 10, 20, 25, 35], [START_EDGE + 22 + r, 148, 160]));
  }
  let oases: Pt[] | null = null;
  for (const room of [45, 30]) {
    oases ??= perPlayer(
      g,
      spots,
      (q) => insideMap(g, q.x, q.z, r + 30) && startDist(g, q.x, q.z) >= START_EDGE + 20 + r && featureClearance(g, q.x, q.z) >= r + room,
      r * 2 + 50,
    );
  }
  if (oases === null) return 'no room for the oases';
  const set = oases.map((q) => ({ x: q.x, z: q.z, r }));
  p.oasisSets.push(set);
  for (const c of set) addOasis(g, c);
  // City sites after the oases (a second city by water farms best), before the outcrops and the mesas.
  planCities(g);

  // Rocky outcrops for the contested stone and metal: the same at the same places round every start.
  const keep = Math.max(135, Math.min(g.width, g.depth) * 0.2 + 10);
  const ospots = localGrid(g, [40, 65, 90, 20, 115, 140, 160, 0], [0.62, 0.78, 0.5, 0.92, 1.05, 1.15].map((k) => Math.max(keep, d * k)));
  let kind: 'stone' | 'metal' = g.rng.chance(0.5) ? 'stone' : 'metal';
  for (let k = 0; k < OUTCROP_SETS; k++) {
    // A tight pass first; crowded maps (small with 4 players) take a looser one.
    const fits = (q: Pt, slack: number): boolean =>
      insideMap(g, q.x, q.z, OUTCROP_OUT + 24 - slack) &&
      startDist(g, q.x, q.z) >= keep - slack &&
      featureClearance(g, q.x, q.z) >= OUTCROP_OUT + 6 - slack &&
      Math.hypot(q.x - heart.x, q.z - heart.z) >= heart.r + OUTCROP_OUT + 10 - slack &&
      wadiClear(p, q.x, q.z) >= OUTCROP_OUT - 4 - slack / 2;
    let at = perPlayer(g, ospots, (q) => fits(q, 0), OUTCROP_OUT * 2 + 30) ?? perPlayer(g, ospots, (q) => fits(q, 12), OUTCROP_OUT * 2 + 20);
    let shared = false;
    if (at === null) {
      // No room for one each: one on every line between neighbouring starts instead (in the wadi is fine).
      const spots: Pt[] = [];
      for (const ang of lines) {
        const q = alongLine(g, ang, heart.r + OUTCROP_OUT + 10, Math.max(heart.r + OUTCROP_OUT + 10, d), 4, (c) =>
          insideMap(g, c.x, c.z, OUTCROP_OUT + 12) &&
          startDist(g, c.x, c.z) >= START_EDGE + OUTCROP_OUT + 30 &&
          featureClearance(g, c.x, c.z) >= OUTCROP_OUT + 2 &&
          spots.every((o) => Math.hypot(o.x - c.x, o.z - c.z) >= OUTCROP_OUT * 2 + 20),
        );
        if (q === null) break;
        spots.push(q);
      }
      if (spots.length < lines.length) continue;
      at = spots;
      shared = true;
    }
    p.outcrops.push({ at, kind, shared });
    kind = kind === 'stone' ? 'metal' : 'stone';
    for (const q of at) {
      g.pads.push({ x: q.x, z: q.z, r: OUTCROP_CORE, blend: 10, lift: 0.6 });
      reserveCircle(g, q.x, q.z, OUTCROP_OUT + 4, NO_TREES | NO_SITES);
      reserveCircle(g, q.x, q.z, OUTCROP_CORE, NO_ROCKS);
    }
  }

  // Mesas: the same at the same places round every start, out on the open ground.
  const mspots = localGrid(g, [30, 55, 80, 105, 130, 15, 155], [0.6, 0.75, 0.9, 1.05, 0.48].map((k) => Math.max(140, d * k)));
  for (let k = 0; k < MESA_SETS; k++) {
    const mr = g.rng.range(MESA_R_MIN, MESA_R_MAX);
    const mh = g.rng.range(MESA_H_MIN, MESA_H_MAX);
    const reach = mr * 1.15 + MESA_FACE + MESA_SKIRT;
    const fits = (q: Pt): boolean =>
      insideMap(g, q.x, q.z, reach + 6) &&
      startDist(g, q.x, q.z) >= START_EDGE + reach + 16 &&
      featureClearance(g, q.x, q.z) >= reach + 40 &&
      Math.hypot(q.x - heart.x, q.z - heart.z) >= heart.r + reach + 30 &&
      wadiClear(p, q.x, q.z) >= reach + 20;
    const at = perPlayer(g, mspots, fits, reach * 2 + 45);
    if (at === null) continue;
    for (const q of at) {
      p.mesas.push({ x: q.x, z: q.z, r: mr, h: mh, reach });
      g.obstacles.push({ x: q.x, z: q.z, r: reach });
      reserveCircle(g, q.x, q.z, reach + 4, NO_SITES);
    }
  }
  return '';
}

/** Dunes on the base hills, the wadis, the oasis hollows and the mesas. */
function relief(g: Gen): void {
  const p = plans.get(g)!;
  const wadiDist = carveWadis(g, p);
  dunes(g, p, wadiDist);
  easeShores(g, SHORE);
  for (const m of p.mesas) raiseMesa(g, m);
}

/** Lower the wadi beds (never below WADI_DRY over the water) and record their share per vertex; returns the distance to the nearest bed's middle. */
function carveWadis(g: Gen, p: DesertPlan): Float32Array {
  const heights = g.heights;
  const dist = new Float32Array(heights.length).fill(FAR);
  for (const w of p.wadis) {
    const f = bandedField(w, g.hw, g.hd, g.res, WADI_HALF + WADI_BANK + 24);
    for (let i = 0; i < dist.length; i++) if (f.dist[i]! < dist[i]!) dist[i] = f.dist[i]!;
  }
  const floor = WATER_LEVEL + WADI_DRY;
  for (let i = 0; i < heights.length; i++) {
    const dd = dist[i]!;
    if (dd >= FAR) continue;
    const share = 1 - smoothstep(WADI_HALF, WADI_HALF + WADI_BANK, dd);
    p.wadi[i] = share;
    if (share <= 0) continue;
    const h = heights[i]!;
    const low = Math.max(floor, h - WADI_DEPTH * share);
    if (low < h) heights[i] = low;
  }
  return dist;
}

/**
 * Dune fields: long parallel crests, a gentle windward side and a steeper slip face (under 15 degrees),
 * crests rising and falling along their length, between flat sand. Calm round the oases, the middle,
 * the outcrops, the mesas and in the wadis.
 */
function dunes(g: Gen, p: DesertPlan, wadiDist: Float32Array): void {
  const { hw, hd, res, heights } = g;
  const damp = new Float32Array(hw * hd);
  for (let i = 0; i < damp.length; i++) damp[i] = smoothstep(WADI_HALF, WADI_HALF + WADI_BANK + 16, wadiDist[i]!);
  const calm = (x: number, z: number, from: number, to: number): void =>
    forDisc(g, x, z, to, (i, dist) => {
      damp[i] = Math.min(damp[i]!, smoothstep(from, to, dist));
    });
  for (const c of g.ponds) calm(c.x, c.z, c.r + 6, c.r + 60);
  const heart = g.heart!;
  calm(heart.x, heart.z, heart.r * 0.5, heart.r + 30);
  for (const o of p.outcrops) for (const q of o.at) calm(q.x, q.z, OUTCROP_OUT, OUTCROP_OUT + 30);
  for (const m of p.mesas) calm(m.x, m.z, m.reach, m.reach + 20);
  const ux = Math.cos(p.duneAng);
  const uz = Math.sin(p.duneAng);
  for (let iz = 0; iz < hd; iz++) {
    const z = iz * res;
    for (let ix = 0; ix < hw; ix++) {
      const i = iz * hw + ix;
      if (damp[i]! <= 0) continue;
      const x = ix * res;
      const field = smoothstep(-0.05, 0.35, g.shapeN.fbm(x / DUNE_PATCH, z / DUNE_PATCH, 2));
      if (field <= 0) continue;
      const along = (x * ux + z * uz) / DUNE_WAVE + 0.35 * g.shapeN.noise(x / 140 + 7.1, z / 140 - 3.3);
      const t = along - Math.floor(along);
      const prof = t < 0.7 ? smoothstep(0, 0.7, t) : 1 - smoothstep(0.7, 1, t);
      const crest = 0.65 + 0.35 * g.shapeN.noise(x / 45 - 11.3, z / 45 + 5.9);
      heights[i] = heights[i]! + DUNE_H * field * crest * prof * damp[i]!;
    }
  }
}

/**
 * A mesa: a flat top with a wavering rim, a cliff face all round and a short skirt of scree below. The
 * top and face are massif (rock); the face is steeper than a cliff, so the top stays out of reach.
 */
function raiseMesa(g: Gen, m: Mesa): void {
  const base = meanHeight(g, m.x, m.z, m.reach);
  const top = base + m.h;
  const ox = m.x * 0.013;
  const oz = m.z * 0.017;
  forDisc(g, m.x, m.z, m.reach + 2, (i, d, vx, vz) => {
    const a = Math.atan2(vx - m.x, vz - m.z);
    const rr = m.r * (1 + 0.13 * g.shapeN.noise(Math.sin(a) * 1.4 + ox, Math.cos(a) * 1.4 + oz));
    const h = g.heights[i]!;
    if (d <= rr + MESA_FACE) {
      const target = d <= rr ? top + 0.4 * g.detailN.noise(vx / 9, vz / 9) : top - m.h * 0.85 * ((d - rr) / MESA_FACE);
      g.heights[i] = Math.max(h, target);
    } else {
      const w = 1 - smoothstep(rr + MESA_FACE, rr + MESA_FACE + MESA_SKIRT, d);
      g.heights[i] = Math.max(h, h + (base + m.h * 0.15 - h) * w);
    }
    g.massif[i] = Math.max(g.massif[i]!, 1 - smoothstep(rr + MESA_FACE * 0.5, rr + MESA_FACE, d));
  });
}

function sites(g: Gen, map: MapData, slope: Float32Array): string {
  const n = g.frames.length;
  const d = centreDist(g);
  const ruins = n === 2 ? 2 * g.rng.int(1, 2) : n;
  if (!placeCount(g, map, slope, 'ruins', ruins, midBand(g, 20, 120, 0.45, 0.9), d * 0.35, d * 0.8)) return 'ruins';
  return placeRelics(g, map, slope, d * 0.35, d * 0.85) ? '' : 'relics';
}

/** One palm of an oasis ring, in the oasis' own terms (offset from its middle). */
interface Palm {
  x: number;
  z: number;
  scale: number;
  rot: number;
  kind: 0 | 1;
}

/** A ring of palms round an oasis of radius r, from inner to outer m past the water: rows thinning outward, two open gaps down to it. */
function palmRing(g: Gen, r: number, inner = PALM_IN, outer = PALM_OUT): Palm[] {
  const out: Palm[] = [];
  const gap1 = g.rng.range(0, TWO_PI);
  const gap2 = gap1 + g.rng.range(0.7, 1.3) * Math.PI;
  for (let rad = r + inner; rad <= r + outer; rad += PALM_STEP) {
    const n = Math.max(6, Math.floor((TWO_PI * rad) / PALM_STEP));
    const phase = g.rng.range(0, TWO_PI);
    const skip = PALM_SKIP + ((rad - r - inner) / (outer - inner)) * 0.25;
    for (let k = 0; k < n; k++) {
      const a = phase + ((k + g.rng.range(-0.3, 0.3)) / n) * TWO_PI;
      const rr = rad + g.rng.range(-1.2, 1.2);
      const empty = g.rng.next() < skip;
      const scale = g.rng.range(1.0, 1.35);
      const rot = g.rng.range(0, TWO_PI);
      const kind: 0 | 1 = g.rng.chance(0.15) ? 0 : 1;
      if (empty || angleGap(a, gap1) < PALM_GAP || angleGap(a, gap2) < PALM_GAP) continue;
      out.push({ x: Math.sin(a) * rr, z: Math.cos(a) * rr, scale, rot, kind });
    }
  }
  return out;
}

/** Plant a palm at (x, z) where a tree may stand: dry, gentle, off reserved ground and the mesas. */
function plantPalm(g: Gen, map: MapData, slope: Float32Array, trunk: Uint8Array, x: number, z: number, palm: Palm, out: TreeInstance[]): void {
  if (!insideMap(g, x, z, 10)) return;
  const vi = vertexOf(g, x, z);
  if ((g.reserve[vi]! & NO_TREES) !== 0 || g.massif[vi]! > 0.05) return;
  if (heightAt(map, x, z) < WATER_LEVEL + PALM_DRY || maxSlopeAround(map, slope, x, z) > TAN28) return;
  if (!isolatedTrunk(map.nav, trunk, x, z)) return;
  out.push({ x, z, scale: palm.scale, kind: palm.kind, rot: palm.rot });
}

/** Palms round every oasis: one layout per per-player set (the start oases too), the same at every start. */
function trees(g: Gen, map: MapData, slope: Float32Array, trunk: Uint8Array): TreeInstance[] {
  const p = plans.get(g)!;
  const out: TreeInstance[] = [];
  const sets: { set: Circle[]; inner: number; outer: number }[] = [];
  if (g.starts.length > 0 && g.starts.every((s) => s.pond !== null)) sets.push({ set: g.starts.map((s) => s.pond!), inner: START_PALM_IN, outer: START_PALM_OUT });
  for (const set of p.oasisSets) sets.push({ set, inner: PALM_IN, outer: PALM_OUT });
  const local: Pt = { x: 0, z: 0 };
  const world: Pt = { x: 0, z: 0 };
  for (const { set, inner, outer } of sets) {
    const ring = palmRing(g, set[0]!.r, inner, outer);
    set.forEach((c, k) => {
      const f = g.frames[k]!;
      toLocal(f, c.x, c.z, local);
      for (const palm of ring) {
        toWorld(f, local.x + palm.x, local.z + palm.z, world);
        plantPalm(g, map, slope, trunk, world.x, world.z, palm, out);
      }
    });
  }
  for (const c of p.shared) for (const palm of palmRing(g, c.r)) plantPalm(g, map, slope, trunk, c.x + palm.x, c.z + palm.z, palm, out);
  // A few dry groves out on the sand, one layout through every start's frame so the wood stays even.
  const groves = Math.max(1, Math.min(DRY_GROVES, Math.round(Math.sqrt((g.width * g.depth) / g.frames.length) / DRY_LAND)));
  for (let k = 0; k < groves; k++) {
    const side = g.rng.chance(0.5) ? 1 : -1;
    const centre = polarPt(side * g.rng.range(35, 150) * DEG, g.rng.range(70, 130));
    const grove: Palm[] = [];
    for (let n = 0; n < DRY_TREES; n++) {
      const a = g.rng.range(0, TWO_PI);
      const rr = DRY_R * Math.sqrt(g.rng.next());
      grove.push({ x: centre.x + Math.sin(a) * rr, z: centre.z + Math.cos(a) * rr, scale: g.rng.range(0.8, 1.15), rot: g.rng.range(0, TWO_PI), kind: g.rng.chance(0.6) ? 0 : 1 });
    }
    for (const f of g.frames) {
      for (const t of grove) {
        toWorld(f, t.x, t.z, world);
        if (startDist(g, world.x, world.z) < START_EDGE + 12) continue;
        plantPalm(g, map, slope, trunk, world.x, world.z, t, out);
      }
    }
  }
  return out;
}

/** A boulder in some ring's own terms. */
interface Boulder {
  x: number;
  z: number;
  radius: number;
  rot: number;
}

/** `n` boulders between `inner` and `outer` m from a middle, none within `gap` of the given angles. */
function boulderRing(g: Gen, inner: number, outer: number, n: number, gaps: readonly number[], gap: number): Boulder[] {
  const out: Boulder[] = [];
  const phase = g.rng.range(0, TWO_PI);
  for (let k = 0; k < n; k++) {
    const a = phase + ((k + g.rng.range(-0.35, 0.35)) / n) * TWO_PI;
    const u = g.rng.next();
    const radius = 1.3 + 1.3 * u * u;
    const dist = g.rng.range(inner + radius, Math.max(inner + radius, outer));
    const rot = g.rng.range(0, TWO_PI);
    if (gaps.some((b) => angleGap(a, b) < gap)) continue;
    out.push({ x: Math.sin(a) * dist, z: Math.cos(a) * dist, radius, rot });
  }
  return out;
}

/** Place a boulder at (x, z) where a rock may lie: dry, off reserved ground, the massif and the trees. */
function placeBoulder(g: Gen, map: MapData, slope: Float32Array, x: number, z: number, b: Boulder, out: RockInstance[]): void {
  if (!insideMap(g, x, z, 12)) return;
  const vi = vertexOf(g, x, z);
  if (reserved(g, x, z, b.radius, NO_ROCKS) || g.wet[vi]! < b.radius + 6 || g.massif[vi]! > 0.05) return;
  if (heightAt(map, x, z) < WATER_LEVEL + 0.6 || maxSlopeAround(map, slope, x, z) > TAN28) return;
  for (const t of map.trees) if (Math.hypot(t.x - x, t.z - z) < b.radius + 3) return;
  for (const r of out) if (Math.hypot(r.x - x, r.z - z) < r.radius + b.radius + 1.5) return;
  out.push({ x, z, radius: b.radius, rot: b.rot });
}

/** Boulders: the outcrop rings (one layout per set, the same at every start), round the gold mine and at the mesas' feet. */
function rocks(g: Gen, map: MapData, slope: Float32Array): RockInstance[] {
  const p = plans.get(g)!;
  const out: RockInstance[] = [];
  const local: Pt = { x: 0, z: 0 };
  const world: Pt = { x: 0, z: 0 };
  for (const o of p.outcrops) {
    const n = g.rng.int(9, 12);
    if (o.shared) {
      // A way in from both neighbouring starts.
      for (const c of o.at) {
        const near = [...g.frames].sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z)).slice(0, 2);
        const ways = near.map((f) => angleFromCentre(f.x, f.z, c.x, c.z));
        for (const b of boulderRing(g, OUTCROP_IN, OUTCROP_OUT, n, ways, 24 * DEG)) placeBoulder(g, map, slope, c.x + b.x, c.z + b.z, b, out);
      }
      continue;
    }
    const ring = boulderRing(g, OUTCROP_IN, OUTCROP_OUT, n, [g.rng.range(0, TWO_PI)], 24 * DEG);
    o.at.forEach((c, k) => {
      const f = g.frames[k]!;
      toLocal(f, c.x, c.z, local);
      for (const b of ring) {
        toWorld(f, local.x + b.x, local.z + b.z, world);
        placeBoulder(g, map, slope, world.x, world.z, b, out);
      }
    });
  }
  const heart = g.heart!;
  const ways = g.frames.map((f) => angleFromCentre(f.x, f.z, heart.x, heart.z));
  for (const b of boulderRing(g, GOLD_RING_IN, GOLD_RING_OUT, g.rng.int(12, 16), ways, GOLD_GAP)) {
    placeBoulder(g, map, slope, heart.x + b.x, heart.z + b.z, b, out);
  }
  for (const m of p.mesas) {
    for (const b of boulderRing(g, m.r + MESA_FACE, m.reach + 2, g.rng.int(5, 8), [], 0)) placeBoulder(g, map, slope, m.x + b.x, m.z + b.z, b, out);
  }
  return out;
}

/** Open ground: green round the oases, bare gravel on the wadi beds, the mesas' skirts and in patches, else sand. */
function ground(g: Gen, i: number, x: number, z: number): TerrainKind {
  const p = plans.get(g)!;
  if (g.wet[i]! < GREEN + 8 * g.dirtN.noise(x / 18, z / 18)) return TerrainKind.Grass;
  if (g.massif[i]! > 0.05 || p.wadi[i]! > 0.45) return TerrainKind.Dirt;
  return g.dirtN.fbm(x / 55, z / 55, 2) > 0.3 ? TerrainKind.Dirt : TerrainKind.Sand;
}

/** The outcrops' stone and metal, one set each. */
function deposits(g: Gen): PlannedDeposits[] {
  return plans.get(g)!.outcrops.map((o) => ({ kind: o.kind, spots: o.at.map((q) => ({ x: q.x, z: q.z, r: OUTCROP_DEPOSIT })) }));
}

export const desert: KindDef = {
  plan,
  relief,
  sites,
  dirt: 0.3,
  // The outcrops hold most contested stone and metal; one more random set (2 player maps: up to the usual 3 or 4).
  depositOrbits: (g) => Math.max(1, (g.players === 2 ? g.rng.int(3, 4) : 2) - (plans.get(g)?.outcrops.length ?? 0)),
  trees,
  rocks,
  ground,
  deposits,
};
