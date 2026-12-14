// Room to grow (play-test round 16, "building cities in tight areas"). Every player gets up to 2 planned
// sites for a second and a third city, the same count each, at the same local offset from every start
// where that fits (start frames, so it is fair), else each at its own best spot: 122 to 144 m out, in
// founding reach of the capital (GDD 7.6: the capital's land plus 60 m), with a dry way from the start,
// CITY_MIN_SPACING from every start and each other, on the player's own side and clear of the map's hard
// features (a pass or a ford is a place for a fort, never where a city must go). Each site's ground is
// eased nearly flat (fading out short of a river bank) and kept free of scattered trees, rocks and
// objective sites. Planned woods: a home wood behind every start and a wood past every city site, the
// same for every player, so the wood near each start is even (the scattered forest clumps keep off the
// start grounds); none in the Desert or on small maps with 3 or 4 players, where room comes first.

import { CITY_MIN_SPACING } from '../../../data/buildings';
import { smoothstep } from '../../../core/math';
import { BANK_RISE, BANK_W, TAN28, TWO_PI, WATER_LEVEL } from '../constants';
import { heightAt } from '../heightfield';
import type { RiverInfo } from '../river';
import { maxSlopeAround } from '../slopes';
import type { MapData, TreeInstance } from '../types';
import { insideMap, NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, vertexOf, type Circle, type Gen, type Pt } from './gen';
import { featureClearance, isolatedTrunk } from './kit';
import { polar, toLocal, toWorld, type StartFrame } from './layout';
import { floodplainClearance, floodShare, forDisc, inWall, meanHeight } from './shape';

const DEG = Math.PI / 180;
/** A city site's flat core (m from its centre); its shaping blends out to CITY_EDGE. */
export const CITY_CORE = 34;
export const CITY_EDGE = 62;
/** Share of the ground's own rise and fall a city core keeps (a little roll, still easy to build on). */
const CITY_KEEP = 0.15;
/** A city's shaping fades out over this far (m) from a river's bank. */
const BANK_FADE = 24;
/**
 * Local distances (m) and angles from the facing (degrees, both sides) tried for city sites: in reach of a
 * level 1 capital (70 m land plus 60) first, then of a level 2 or 3 one.
 */
const CITY_DISTS = [126, 122, 131, 137, 144];
const CITY_DEGS = [48, 60, 36, 72, 84, 24, 96, 108, 12, 120, 132, 0, 144, 156, 168];
/** City sites keep this far from every start and each other (m). */
const CITY_GAP = CITY_MIN_SPACING + 4;
/** And their centre this much nearer their own start than any other (m). */
const OWN_SIDE = 30;
/** City sites keep this far from the spots a kind keeps for its later sites (m). */
const KEEP_GAP = CITY_CORE + 24;
/** Search passes: clearance (m) from the hard features to a site's centre and from the map edge; strict first, looser for crowded maps. */
const PASSES: readonly { clear: number; edge: number }[] = [
  { clear: 42, edge: 62 },
  { clear: 30, edge: 50 },
  { clear: 20, edge: CITY_CORE + 8 },
];
/** The way from a start to its city site is checked for water and massif every this far (m). */
const WAY_STEP = 6;
/** Ponds and mesas at least this big (radius, m) block that way. */
const BIG_ROUND = 20;
/** Planned woods: a clearing for the woodcutter camp, trees out to WOOD_R (m). */
const WOOD_CLEAR = 8.5;
const WOOD_R = 20;
/** Home wood: local distances (m) and angles (degrees, both sides) from the start, behind or beside it first. */
const HOME_DISTS = [96, 106];
const HOME_DEGS = [180, 155, 130];
const HOME_SIDE_DEGS = [108, 92];
/**
 * A city's wood lies this far from the city centre (m), angles from straight out (degrees, both sides).
 * Only on the far side: a wood to the side would take the ground of the next site.
 */
const CITY_WOOD_DIST = 58;
const CITY_WOOD_DEGS = [0, 35];
/** floodShare under this stays open (no trees for the dam's water to drown), as for the scattered forest. */
const FLOOD_OPEN = 1.4;

/** Local candidates: every distance and angle (each side), in order. */
function candidates(dists: readonly number[], degs: readonly number[]): Pt[] {
  const out: Pt[] = [];
  for (const d of dists) for (const a of degs) for (const s of a === 0 || a === 180 ? [1] : [1, -1]) out.push(polar(a * DEG * s, d));
  return out;
}

/** World images of a local offset in every start frame. */
function images(g: Gen, lp: Pt): Pt[] {
  return g.frames.map((f) => toWorld(f, lp.x, lp.z, { x: 0, z: 0 }));
}

/** A river's segments that come within `pad` m of the box (x0, z0)-(x1, z1): edge distances near it read only these. */
interface NearRiver {
  info: RiverInfo;
  ks: number[];
}

function nearRiver(info: RiverInfo, x0: number, z0: number, x1: number, z1: number, pad: number): NearRiver {
  const { xs, zs, halfWidth } = info;
  const ks: number[] = [];
  for (let k = 0; k < xs.length - 1; k++) {
    const p = pad + Math.max(halfWidth[k]!, halfWidth[k + 1]!);
    if (Math.max(xs[k]!, xs[k + 1]!) < x0 - p || Math.min(xs[k]!, xs[k + 1]!) > x1 + p) continue;
    if (Math.max(zs[k]!, zs[k + 1]!) < z0 - p || Math.min(zs[k]!, zs[k + 1]!) > z1 + p) continue;
    ks.push(k);
  }
  return { info, ks };
}

/** riverEdgeDist over the near segments only (Infinity when none: the river is further than the pad). */
function nearEdgeDist(r: NearRiver, x: number, z: number): number {
  const { xs, zs, halfWidth } = r.info;
  let best = Infinity;
  for (const k of r.ks) {
    const ax = xs[k]!;
    const az = zs[k]!;
    const ex = xs[k + 1]! - ax;
    const ez = zs[k + 1]! - az;
    const l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((x - ax) * ex + (z - az) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(ax + ex * t - x, az + ez * t - z) - (halfWidth[k]! + (halfWidth[k + 1]! - halfWidth[k]!) * t);
    if (d < best) best = d;
  }
  return best;
}

/** True when the straight way from a to b crosses water, a range, the island, the high valley, the basin or a mesa. */
function wayBlocked(g: Gen, a: Pt, b: Pt): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const box = (info: RiverInfo): NearRiver => nearRiver(info, Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z), 4);
  const rivers = g.rivers.map((r) => box(r.info)).filter((r) => r.ks.length > 0);
  const arms = g.arms.map((r) => box(r.info)).filter((r) => r.ks.length > 0);
  for (let t = WAY_STEP; t < len; t += WAY_STEP) {
    const x = a.x + ((b.x - a.x) * t) / len;
    const z = a.z + ((b.z - a.z) * t) / len;
    for (const r of rivers) if (nearEdgeDist(r, x, z) < 2) return true;
    for (const r of arms) if (nearEdgeDist(r, x, z) < 0) return true;
    // Only big ponds and mesas: an army walks round a small one.
    for (const p of g.ponds) if (p.r >= BIG_ROUND && Math.hypot(p.x - x, p.z - z) < p.r) return true;
    for (const o of g.obstacles) if (o.r >= BIG_ROUND && Math.hypot(o.x - x, o.z - z) < o.r) return true;
    if (g.island !== null && Math.hypot(g.island.x - x, g.island.z - z) < g.island.outer) return true;
    if (g.hub !== null && Math.hypot(g.hub.x - x, g.hub.z - z) < g.hub.radius + g.hub.ring) return true;
    if (g.basin !== null && Math.hypot(g.basin.x - x, g.basin.z - z) < g.basin.radius) return true;
  }
  return false;
}

/**
 * Can a city site stand at p for start k? Inside the map (`edge` m in), CITY_GAP from every start and
 * clearly on start k's side, off the back walls, `clear` m from the hard features, off the floodplain and
 * the open middle, KEEP_GAP from every `keep` spot, with a dry way from the start (no city across a river
 * or behind a range).
 */
function cityFits(g: Gen, k: number, p: Pt, pass: { clear: number; edge: number }, keep: readonly Pt[]): boolean {
  if (!insideMap(g, p.x, p.z, pass.edge)) return false;
  const own = g.frames[k]!;
  const dOwn = Math.hypot(p.x - own.x, p.z - own.z);
  for (const f of g.frames) {
    const d = Math.hypot(p.x - f.x, p.z - f.z);
    if (d < CITY_GAP || (f !== own && d < dOwn + OWN_SIDE)) return false;
    if (inWall(g, f, p.x, p.z, CITY_CORE - 6)) return false;
  }
  for (const q of keep) if (Math.hypot(q.x - p.x, q.z - p.z) < KEEP_GAP) return false;
  if (featureClearance(g, p.x, p.z) < pass.clear) return false;
  if (floodplainClearance(g, p.x, p.z) < CITY_CORE - 6) return false;
  if (g.heart !== null && Math.hypot(p.x - g.heart.x, p.z - g.heart.z) < g.heart.r + 6) return false;
  // The way is the same in every pass: test it once per spot.
  let ways = wayCache.get(g);
  if (ways === undefined) wayCache.set(g, (ways = new Map()));
  const key = `${k} ${p.x.toFixed(3)} ${p.z.toFixed(3)}`;
  let blocked = ways.get(key);
  if (blocked === undefined) ways.set(key, (blocked = wayBlocked(g, own, p)));
  return !blocked;
}

/** wayBlocked results per start and spot, for the passes of one plan. */
const wayCache = new WeakMap<Gen, Map<string, boolean>>();

/** True when every site of `a` keeps CITY_GAP from every site of `b`. */
const apart = (a: readonly Pt[], b: readonly Pt[]): boolean => a.every((p) => b.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= CITY_GAP));

/** Fewest sites any player has. */
const fewest = (per: readonly Pt[][]): number => Math.min(...per.map((s) => s.length));

/**
 * Shared layout: the first pair of local offsets (in candidate order) whose images fit every start and
 * keep CITY_GAP from each other; else the first single one. Per player: its sites.
 */
function sharedPick(g: Gen, list: readonly Pt[], pass: { clear: number; edge: number }, keep: readonly Pt[]): Pt[][] {
  const valid: Pt[][] = [];
  for (const lp of list) {
    const set = images(g, lp);
    if (set.every((p, k) => cityFits(g, k, p, pass, keep) && apart([p], set.slice(0, k)))) valid.push(set);
  }
  const per = (sets: Pt[][]): Pt[][] => g.frames.map((_, k) => sets.map((s) => s[k]!));
  for (let i = 0; i < valid.length; i++) {
    for (let j = i + 1; j < valid.length; j++) if (apart(valid[i]!, valid[j]!)) return per([valid[i]!, valid[j]!]);
  }
  return per(valid.slice(0, 1));
}

/**
 * Each player's own layout (where the starts' ground differs too much for one shared one, the 3 player
 * triangle by two rivers): two rounds, each player in turn taking its first fitting candidate.
 */
function ownPick(g: Gen, list: readonly Pt[], pass: { clear: number; edge: number }, keep: readonly Pt[]): Pt[][] {
  const per: Pt[][] = g.frames.map(() => []);
  for (let round = 0; round < 2; round++) {
    g.frames.forEach((f, k) => {
      const taken = per.flat();
      for (const lp of list) {
        const p = toWorld(f, lp.x, lp.z, { x: 0, z: 0 });
        if (cityFits(g, k, p, pass, keep) && apart([p], taken)) {
          per[k]!.push(p);
          return;
        }
      }
    });
  }
  return per;
}

/**
 * Plan the city sites (call in a kind's plan once its hard features and shared sites are in, before the
 * softer per-player ones that keep off them). Two per player at the same local offset from every start
 * where they fit (strict pass first); where not, each player's own best; KEEP_GAP m from each `keep` spot
 * (sites the kind places later). Never fails: a crowded map may get one site per player, or none.
 */
export function planCities(g: Gen, keep: readonly Pt[] = []): void {
  const list = candidates(CITY_DISTS, CITY_DEGS);
  let best: Pt[][] = g.frames.map(() => []);
  for (const pass of PASSES) {
    const shared = sharedPick(g, list, pass, keep);
    if (fewest(shared) >= 2) {
      best = shared;
      break;
    }
    const own = ownPick(g, list, pass, keep);
    const pick = fewest(own) > fewest(shared) ? own : shared;
    if (fewest(pick) > fewest(best)) best = pick;
    if (fewest(best) >= 2) break;
  }
  // The same count for every player: no planned site one player gets and another does not.
  const n = fewest(best);
  best.forEach((sites, k) => {
    for (const p of sites.slice(0, n)) {
      g.cities.push({ x: p.x, z: p.z, r: CITY_CORE, start: k });
      reserveCircle(g, p.x, p.z, CITY_CORE + 6, NO_TREES | NO_SITES);
      reserveCircle(g, p.x, p.z, CITY_EDGE, NO_ROCKS);
    }
  });
}

/**
 * Ease every city site's ground nearly flat (run after the start grounds): toward its mean height, keeping
 * CITY_KEEP of the roll, blended out to CITY_EDGE and short of any river bank; massif and mesas untouched.
 */
export function shapeCities(g: Gen): void {
  const low = WATER_LEVEL + BANK_RISE + 1;
  for (const c of g.cities) {
    const target = Math.max(low, meanHeight(g, c.x, c.z, c.r));
    // Fade out toward a river's bank: a city must never steepen the bank beside a ford.
    const rivers = g.rivers
      .map((r) => nearRiver(r.info, c.x - CITY_EDGE, c.z - CITY_EDGE, c.x + CITY_EDGE, c.z + CITY_EDGE, BANK_W + BANK_FADE))
      .filter((r) => r.ks.length > 0);
    forDisc(g, c.x, c.z, CITY_EDGE, (i, d, vx, vz) => {
      let w = (1 - CITY_KEEP) * (1 - smoothstep(c.r, CITY_EDGE, d)) * (1 - g.massif[i]!);
      for (const r of rivers) w *= smoothstep(BANK_W + 2, BANK_W + BANK_FADE, nearEdgeDist(r, vx, vz));
      g.heights[i] = g.heights[i]! + (target - g.heights[i]!) * w;
    });
  }
}

/** Can a planned wood stand at p (one image)? Inside the map, off the hard features, cities, walls and start cores. */
function woodFits(g: Gen, p: Pt, avoid: readonly Circle[]): boolean {
  if (!insideMap(g, p.x, p.z, WOOD_R + 12)) return false;
  if (featureClearance(g, p.x, p.z) < WOOD_R + 4 || floodplainClearance(g, p.x, p.z) < WOOD_R) return false;
  for (const f of g.frames) {
    if (Math.hypot(p.x - f.x, p.z - f.z) < 72 + WOOD_R) return false;
    if (inWall(g, f, p.x, p.z, WOOD_R)) return false;
  }
  for (const a of avoid) if (Math.hypot(a.x - p.x, a.z - p.z) < a.r + WOOD_R) return false;
  for (const w of g.woods) if (Math.hypot(w.x - p.x, w.z - p.z) < WOOD_R * 2 + 16) return false;
  return true;
}

/** The first local spot whose images all fit: the woods, in start order, or null. */
function placeWoods(g: Gen, list: readonly Pt[], avoid: readonly Circle[]): Pt[] | null {
  for (const lp of list) {
    const set = images(g, lp);
    if (set.every((p, k) => woodFits(g, p, avoid) && set.every((q, j) => j >= k || Math.hypot(q.x - p.x, q.z - p.z) >= WOOD_R * 2 + 16))) return set;
  }
  return null;
}

/**
 * Plan the woods (after the start kits): a home wood beside every start, then one beside each city site,
 * each the same at every start. Woods that find no room are left out.
 */
export function planWoods(g: Gen): void {
  // Not on small maps with 3 or 4 players: there the ground round a start is the room for its next cities.
  // Not in the Desert: its wood is scarce on purpose (the palms by each player's oasis).
  if (g.starts.length === 0 || (g.size === 'small' && g.players > 2) || g.kind === 'desert') return;
  // Keep off the kit: the start forest, the deposits and the pond.
  const avoid: Circle[] = [];
  for (const st of g.starts) {
    avoid.push({ x: st.wood.x, z: st.wood.z, r: 30 }, { x: st.stone.x, z: st.stone.z, r: st.stone.r + 10 }, { x: st.metal.x, z: st.metal.z, r: st.metal.r + 10 });
    if (st.pond !== null) avoid.push({ x: st.pond.x, z: st.pond.z, r: st.pond.r + 10 });
  }
  const add = (p: Pt, start: number): void => {
    g.woods.push({ x: p.x, z: p.z, r: WOOD_R, start });
    reserveCircle(g, p.x, p.z, WOOD_R + 4, NO_SITES);
  };
  // Behind the start; beside it only where a back wall leaves no room behind and the map is not small.
  const home = placeWoods(g, candidates(HOME_DISTS, HOME_DEGS), avoid) ?? (g.size === 'small' ? null : placeWoods(g, candidates(HOME_DISTS, HOME_SIDE_DEGS), avoid));
  home?.forEach(add);
  // Each city site's wood, straight out from it first. Sites at the same local offset from every start
  // share one wood offset; a player's own site gets its own.
  const local = (c: Pt, k: number): Pt => toLocal(g.frames[k]!, c.x, c.z, { x: 0, z: 0 });
  const byStart = g.frames.map((_, k) => g.cities.filter((c) => c.start === k).map((c) => local(c, k)));
  const most = Math.max(...byStart.map((s) => s.length));
  for (let i = 0; i < most; i++) {
    const l0 = byStart[0]![i];
    const shared = l0 !== undefined && byStart.every((s) => s[i] !== undefined && Math.hypot(s[i]!.x - l0.x, s[i]!.z - l0.z) < 1);
    if (shared) {
      placeWoods(g, cityWoodSpots(l0), avoid)?.forEach(add);
      continue;
    }
    byStart.forEach((s, k) => {
      const lc = s[i];
      if (lc === undefined) return;
      const p = cityWoodSpots(lc)
        .map((lp) => toWorld(g.frames[k]!, lp.x, lp.z, { x: 0, z: 0 }))
        .find((q) => woodFits(g, q, avoid));
      if (p !== undefined) add(p, k);
    });
  }
}

/** Local spots for the wood beside a city site at local lc: straight out from the start first. */
function cityWoodSpots(lc: Pt): Pt[] {
  const out = Math.atan2(lc.x, lc.z);
  const list: Pt[] = [];
  for (const a of CITY_WOOD_DEGS) {
    for (const s of a === 0 ? [1] : [1, -1]) {
      const o = polar(out + a * DEG * s, CITY_WOOD_DIST);
      list.push({ x: lc.x + o.x, z: lc.z + o.z });
    }
  }
  return list;
}

/** Local offsets of a planned wood's trees round its middle: a jittered grid ring, shared by every image. */
function woodRing(g: Gen): Pt[] {
  const out: Pt[] = [];
  const step = 4.4;
  const n = Math.ceil(WOOD_R / step);
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const x = i * step + g.rng.range(-1.2, 1.2);
      const z = j * step + g.rng.range(-1.2, 1.2);
      const d = Math.hypot(x, z);
      if (d < WOOD_CLEAR || d > WOOD_R) continue;
      out.push({ x, z });
    }
  }
  return out;
}

/** Plant the planned woods: one ring layout, turned with each image's start frame so every player gets the same. */
export function plantWoods(g: Gen, map: MapData, slope: Float32Array, trunk: Uint8Array): TreeInstance[] {
  const trees: TreeInstance[] = [];
  if (g.woods.length === 0) return trees;
  const ring = woodRing(g);
  const p: Pt = { x: 0, z: 0 };
  for (const w of g.woods) {
    const f: StartFrame = g.frames[w.start]!;
    const lc = toLocal(f, w.x, w.z, { x: 0, z: 0 });
    for (const o of ring) {
      toWorld(f, lc.x + o.x, lc.z + o.z, p);
      if (!insideMap(g, p.x, p.z, 10)) continue;
      const vi = vertexOf(g, p.x, p.z);
      if ((g.reserve[vi]! & NO_TREES) !== 0 || g.massif[vi]! > 0.05 || g.wet[vi]! < 8) continue;
      if (g.floodplain !== null && floodShare(g, vi) < FLOOD_OPEN) continue;
      if (heightAt(map, p.x, p.z) < WATER_LEVEL + 0.8 || maxSlopeAround(map, slope, p.x, p.z) > TAN28) continue;
      if (!isolatedTrunk(map.nav, trunk, p.x, p.z)) continue;
      trees.push({ x: p.x, z: p.z, scale: g.rng.range(0.8, 1.35), kind: g.rng.chance(0.5) ? 0 : 1, rot: g.rng.range(0, TWO_PI) });
    }
  }
  return trees;
}
