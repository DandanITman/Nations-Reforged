// Rare resources on the map (GDD 6.3, docs/TECH.md section 31): sites merchants work for wealth (best
// inside their owner's territory). Placed last, from their own seeded stream, so the rest of the map
// never changes:
// - start sites: one per start inside its level 1 territory, 40 to 58 m out, beside the start forest
//   or a deposit, off the farm fields and out of the Town Hall door's front;
// - near sites: 1 or 2 more per player, 90 to 160 m out on that player's side (reached by growing
//   the territory or by a second city): off the heart, reached from its own start on dry ground
//   without a long detour (no river, basin rim or pass between) and nearer it on foot than any other;
// - contested sites: 2 to 4 in the middle third, on the map's heart first (the island, the high
//   valley, the basin floor, between the rivers); every start's nearest site of a set is about as
//   far (on foot too where the layout is uneven), and on its own dry land for every start or for none
//   (never on one player's river bank).
// A per-player set lies at the same local offset from every start (start frames, mirrored where the
// layout mirrors). A contested set is the images of one spot at every start (one site where they meet
// on a mirror line), or on an uneven layout its images under the layout's symmetries, kept only when
// every start's nearest site of the set is about as far. Kinds come from RARE_KINDS by the seed, at
// most twice each on a map of up to 12 sites.

import { hash32, Rng } from '../../core/rng';
import { BUILDINGS, TERRITORY_RADIUS } from '../../data/buildings';
import { STANDALONE } from '../../data/forts';
import type { ObjectiveKind } from '../../data/objectives';
import { RARE_KINDS, RARE_RADIUS, type RareKind } from '../../data/rares';
import { TreeIndex } from './deposits';
import { heightAt } from './heightfield';
import type { RareSetInfo } from './info';
import { angleGap, toLocal, toWorld, type Pt, type StartFrame } from './kinds/layout';
import { SITE_RADIUS } from './kinds/sites';
import { clearOfFields, predictFields, type Field } from './rareFarms';
import { dryLand, Walker } from './rareWalk';
import type { MapData, RareSite } from './types';

const DEG = Math.PI / 180;
const R = RARE_RADIUS;

/** Start sites: distance band from the start centre (m); at 58 the whole site's territory cells are the start's. */
export const START_RARE_MIN = 40;
export const START_RARE_MAX = 58;
/** Start sites keep this angle (radians) off the Town Hall's facing: never in front of its door. */
export const START_RARE_FRONT = 45 * DEG;
/** Start site distances tried (m), best first, and how far one start's image may move to fit (m). */
const START_DISTS = [52, 49, 55, 46, 58, 43, 40];
const START_SHIFT = 4;
/** Start sites keep this far off the farm fields planFarmSlots will lay out (m). */
const FARM_PAD = 3;

/** Near sites: distance band from their own start (m), and how much nearer to it than to any other start. */
export const NEAR_RARE_MIN = 90;
export const NEAR_RARE_MAX = 160;
export const NEAR_RARE_SIDE = 25;
/** Distances drawn for the first and second near set (m): the first within reach of a grown capital. */
const NEAR_BANDS: readonly [number, number][] = [
  [92, 128],
  [112, 158],
];
const NEAR_SHIFT = 12;
/** A near site's dry walk from its own start is at most this many times its distance plus NEAR_DETOUR_PAD m. */
export const NEAR_DETOUR = 1.25;
export const NEAR_DETOUR_PAD = 10;

/** Contested sites: how many, and how far from every start they keep (m). */
export const CONTESTED_MIN = 2;
export const CONTESTED_MAX = 4;
export const CONTESTED_START = 120;
/** Images of a contested spot closer than SNAP m are pulled onto one another; closer than MERGE they are one site. */
const SNAP = 14;
const MERGE = 1;
/** Each start's nearest contested site of a set lies within this ratio of the others'. */
export const CONTESTED_FAIR = 1.1;

/** Rare sites keep their centres this far apart (m). */
export const RARE_GAP = 30;
/** Edge to edge gaps (m): deposits, and the woodcutter camp at its clearing. */
export const RARE_DEPOSIT_GAP = 8;
export const RARE_WOOD_GAP = 8;
const CAMP_HALF = Math.hypot(BUILDINGS.woodcutter.w, BUILDINGS.woodcutter.d) / 2;
/**
 * Gap to an objective site's ground (m); the dam's ends reach past its own; the ground a city-state
 * or a pass fort holds for the neutral side stays clear (its 8 m territory cells and a little more).
 */
const SITE_GAP = 4;
const DAM_GAP = SITE_RADIUS.dam + 16;
const CITY_STATE_GAP = TERRITORY_RADIUS[2]! + 10;
const FORT_GAP = STANDALONE.borderTerritory + 8;
/** Sites stay this far inside the map (m). */
const EDGE = R + 16;
/** Ground: a walkable ring this wide round the site for the merchant, no water this far past its edge (m). */
const RING = 2;
const WATER_GAP = 4;
/**
 * Ground under the site and its ring stands this far above the water (m) and rises at most 10 degrees
 * across (14, the steepest a building stands on, where the map has no flatter spot).
 */
const DRY = 0.4;
export const RARE_FLAT = Math.tan(10 * DEG);
export const RARE_FLAT_MAX = Math.tan(14 * DEG);
/** Trunks and rocks keep this far off the site's edge (m). */
const TREE_GAP = 2;
const ROCK_GAP = 2;
/** Speed byte of open ground in the nav grid. */
const OPEN = 255;

export interface RareCircle {
  x: number;
  z: number;
  r: number;
}

/** The map's heart, where contested sites go first: a test, and the circle to draw spots from. */
export interface RareHeart {
  x: number;
  z: number;
  reach: number;
  test: (x: number, z: number) => boolean;
}

/** What a map tells the rare placer. */
export interface RarePlan {
  /** Start frames in player order: spot, facing toward the centre, handedness (kinds/layout.ts). */
  frames: readonly StartFrame[];
  /** Each start's woodcutter clearing, or null where the map plans none. */
  woods: readonly (Pt | null)[];
  /** Circles every site keeps its whole disc off (fords, passes). */
  avoid: readonly RareCircle[];
  /** Where contested sites go first, or null (the middle third only). */
  heart: RareHeart | null;
  /** Salt of the seeded stream (per map type and player count). */
  salt: number;
}

export interface RarePlacement {
  sites: RareSite[];
  sets: RareSetInfo[];
}

interface Ctx {
  map: MapData;
  plan: RarePlan;
  rng: Rng;
  trees: TreeIndex;
  /** Height-grid vertices the dam's flood reaches (1), or null on maps without one. */
  flood: Uint8Array | null;
  /** Sites placed so far. */
  placed: Pt[];
  /** Each start's farm fields to keep off. */
  fields: Field[][];
  /** Walks from each start on dry ground (no wading). */
  walk: Walker[];
  /** Dry land id per nav cell (rareWalk.ts dryLand), and each start's. */
  land: Int32Array;
  startLand: number[];
  /** Walks from each start (fords waded), made when an uneven layout needs them. */
  wade: Walker[] | null;
}

const scratch: Pt = { x: 0, z: 0 };
const local: Pt = { x: 0, z: 0 };

/** Ground an objective site of `kind` keeps clear for a rare site's edge (m). */
function siteGap(kind: ObjectiveKind): number {
  if (kind === 'cityState') return CITY_STATE_GAP;
  if (kind === 'neutralFort') return FORT_GAP;
  if (kind === 'dam') return DAM_GAP;
  return SITE_RADIUS[kind] + SITE_GAP;
}

function clearOf(list: readonly Pt[], x: number, z: number, gap: number): boolean {
  for (const p of list) if (Math.hypot(p.x - x, p.z - z) < gap) return false;
  return true;
}

/** True when a vertex the dam's flood reaches lies within r of (x, z). */
function floods(c: Ctx, x: number, z: number, r: number): boolean {
  const { map, flood } = c;
  if (flood === null) return false;
  const res = map.heightRes;
  const ix0 = Math.max(0, Math.floor((x - r) / res));
  const ix1 = Math.min(map.hw - 1, Math.ceil((x + r) / res));
  const iz0 = Math.max(0, Math.floor((z - r) / res));
  const iz1 = Math.min(map.hd - 1, Math.ceil((z + r) / res));
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      if (flood[iz * map.hw + ix] === 1 && Math.hypot(ix * res - x, iz * res - z) <= r) return true;
    }
  }
  return false;
}

/**
 * Walkable flat dry ground: every nav cell under the site and its ring walkable, dry, and no water
 * WATER_GAP past its edge. `strict`: open ground under the site itself, rising at most RARE_FLAT
 * across; else at most RARE_FLAT_MAX.
 */
export function rareGroundFits(map: MapData, x: number, z: number, strict: boolean): boolean {
  const nav = map.nav;
  const reach = R + RING;
  const reach2 = reach * reach;
  const r2 = R * R;
  const far = R + WATER_GAP;
  const dry = map.waterLevel + DRY;
  let lo = Infinity;
  let hi = -Infinity;
  for (let dz = -far; dz <= far; dz += 1) {
    for (let dx = -far; dx <= far; dx += 1) {
      const d2 = dx * dx + dz * dz;
      if (d2 > far * far) continue;
      const px = x + dx;
      const pz = z + dz;
      const h = heightAt(map, px, pz);
      if (d2 > reach2) {
        if (h < map.waterLevel) return false;
        continue;
      }
      if (h < dry) return false;
      const cx = nav.cellX(px);
      const cz = nav.cellZ(pz);
      if (!nav.inBounds(cx, cz)) return false;
      const sp = nav.speed[nav.index(cx, cz)]!;
      if (sp === 0 || (strict && d2 <= r2 && sp !== OPEN)) return false;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }
  return hi - lo <= (strict ? RARE_FLAT : RARE_FLAT_MAX) * 2 * reach;
}

/** Can a rare site stand at (x, z)? Clear of everything the map holds and of the sites placed so far. */
function fits(c: Ctx, x: number, z: number, strict: boolean): boolean {
  const { map, plan } = c;
  if (x < EDGE || z < EDGE || x > map.width - EDGE || z > map.depth - EDGE) return false;
  if (!clearOf(c.placed, x, z, RARE_GAP)) return false;
  for (const d of map.deposits) if (Math.hypot(d.x - x, d.z - z) < d.radius + R + RARE_DEPOSIT_GAP) return false;
  for (const w of plan.woods) if (w !== null && Math.hypot(w.x - x, w.z - z) < CAMP_HALF + R + RARE_WOOD_GAP) return false;
  for (const s of map.sites) if (Math.hypot(s.x - x, s.z - z) < siteGap(s.kind) + R) return false;
  for (const a of plan.avoid) if (Math.hypot(a.x - x, a.z - z) < a.r + R) return false;
  for (const k of map.rocks) if (Math.hypot(k.x - x, k.z - z) < k.radius + R + ROCK_GAP) return false;
  if (c.trees.any(x, z, R + TREE_GAP)) return false;
  if (floods(c, x, z, R + WATER_GAP)) return false;
  return rareGroundFits(map, x, z, strict);
}

/** The spot nearest (x, z) within `shift` m (rings 2 m apart) where `ok` holds, or null. */
function nudge(x: number, z: number, shift: number, ok: (x: number, z: number) => boolean): Pt | null {
  if (ok(x, z)) return { x, z };
  for (let ring = 2; ring <= shift; ring += 2) {
    const tries = Math.max(8, Math.round(ring * 1.5));
    for (let k = 0; k < tries; k++) {
      const a = (k / tries) * Math.PI * 2;
      const px = x + Math.sin(a) * ring;
      const pz = z + Math.cos(a) * ring;
      if (ok(px, pz)) return { x: px, z: pz };
    }
  }
  return null;
}

/**
 * One site per start at local offset (lx, lz) of every start frame: start 0's exactly, the others'
 * moved up to `shift` m where their own ground needs it. Null when one does not fit.
 */
function perPlayer(c: Ctx, lx: number, lz: number, shift: number, ok: (k: number, x: number, z: number) => boolean): Pt[] | null {
  const frames = c.plan.frames;
  const out: Pt[] = [];
  for (let k = 0; k < frames.length; k++) {
    toWorld(frames[k]!, lx, lz, scratch);
    const test = (x: number, z: number): boolean => clearOf(out, x, z, RARE_GAP) && ok(k, x, z);
    const spot = nudge(scratch.x, scratch.z, k === 0 ? 0 : shift, test);
    if (spot === null) return null;
    out.push(spot);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Start sites

/** Local angles of start k's kit in its own frame: the woodcutter clearing and its stone and metal deposits. */
function kitAngles(c: Ctx, k: number): number[] {
  const f = c.plan.frames[k]!;
  const out: number[] = [];
  const wood = c.plan.woods[k] ?? null;
  if (wood !== null) {
    toLocal(f, wood.x, wood.z, local);
    out.push(Math.atan2(local.x, local.z));
  }
  for (const d of c.map.deposits) {
    if (d.kind !== 'stone' && d.kind !== 'metal') continue;
    const dist = Math.hypot(d.x - f.x, d.z - f.z);
    if (dist < 30 || dist > 62) continue;
    toLocal(f, d.x, d.z, local);
    out.push(Math.atan2(local.x, local.z));
  }
  return out;
}

/** The start-site rules for start k at (x, z): the band, out of the door's front, off the farm fields. */
function startOk(c: Ctx, k: number, x: number, z: number): boolean {
  const f = c.plan.frames[k]!;
  const d = Math.hypot(x - f.x, z - f.z);
  if (d < START_RARE_MIN || d > START_RARE_MAX) return false;
  toLocal(f, x, z, local);
  if (Math.abs(Math.atan2(local.x, local.z)) < START_RARE_FRONT) return false;
  return clearOfFields(c.fields[k]!, x, z, R, FARM_PAD);
}

/**
 * The start set: the local spot beside the kit (forest, stone or metal) that fits every start,
 * out of the door's front and off the farm fields, so the fields keep their open sectors.
 */
function startSet(c: Ctx): Pt[] {
  const frames = c.plan.frames;
  const kits = frames.map((_, k) => kitAngles(c, k));
  const cands: { lx: number; lz: number; score: number }[] = [];
  for (let deg = -180; deg < 180; deg += 3) {
    const ang = deg * DEG;
    if (Math.abs(ang) < START_RARE_FRONT) continue;
    // Beside the kit at every start: the worst start's gap to its nearest kit element.
    let gap = 0;
    for (const anchors of kits) {
      let near = anchors.length > 0 ? Math.PI : 0;
      for (const a of anchors) near = Math.min(near, angleGap(ang, a));
      gap = Math.max(gap, near);
    }
    for (const dist of START_DISTS) {
      cands.push({ lx: Math.sin(ang) * dist, lz: Math.cos(ang) * dist, score: gap / DEG + Math.abs(dist - START_DISTS[0]!) * 0.6 + c.rng.next() * 6 });
    }
  }
  cands.sort((a, b) => a.score - b.score);
  for (const strict of [true, false]) {
    const ok = (k: number, x: number, z: number): boolean => startOk(c, k, x, z) && fits(c, x, z, strict);
    for (const cd of cands) {
      const set = perPlayer(c, cd.lx, cd.lz, strict ? START_SHIFT : START_SHIFT * 2, ok);
      if (set !== null) return set;
    }
  }
  // Not expected: each start on its own, else the best spot as it is.
  return frames.map((f, k) => {
    for (const cd of cands) {
      toWorld(f, cd.lx, cd.lz, scratch);
      const spot = nudge(scratch.x, scratch.z, START_SHIFT * 2, (x, z) => startOk(c, k, x, z) && fits(c, x, z, false));
      if (spot !== null) return spot;
    }
    toWorld(f, cands[0]!.lx, cands[0]!.lz, scratch);
    return { x: scratch.x, z: scratch.z };
  });
}

// ---------------------------------------------------------------------------------------------
// Near sites

/**
 * The near-site rules for player k at (x, z): the band from its own start, on its side of the map
 * (nearer its own start by NEAR_RARE_SIDE, both as the crow flies and on foot), off the map's heart,
 * and reached from its own start without a long detour.
 */
function nearOk(c: Ctx, k: number, x: number, z: number): boolean {
  const frames = c.plan.frames;
  const own = Math.hypot(x - frames[k]!.x, z - frames[k]!.z);
  if (own < NEAR_RARE_MIN || own > NEAR_RARE_MAX) return false;
  for (let j = 0; j < frames.length; j++) {
    if (j !== k && Math.hypot(x - frames[j]!.x, z - frames[j]!.z) < own + NEAR_RARE_SIDE) return false;
  }
  const heart = c.plan.heart;
  if (heart !== null && heart.test(x, z)) return false;
  const walk = c.walk[k]!.to(x, z, own * NEAR_DETOUR + NEAR_DETOUR_PAD);
  if (walk === Infinity) return false;
  for (let j = 0; j < frames.length; j++) {
    if (j !== k && c.walk[j]!.to(x, z, walk + NEAR_RARE_SIDE) < walk + NEAR_RARE_SIDE) return false;
  }
  return true;
}

/** Up to `want` near sets (one site per player each); at least one unless nothing fits. */
function nearSets(c: Ctx, want: number): Pt[][] {
  const out: Pt[][] = [];
  for (let s = 0; s < want; s++) {
    const [lo, hi] = NEAR_BANDS[Math.min(s, NEAR_BANDS.length - 1)]!;
    let set: Pt[] | null = null;
    // Open flat ground in the set's band first; then anywhere in the rule's band on walkable ground.
    for (let t = 0; t < 600 && set === null; t++) {
      const strict = t < 400;
      const ang = c.rng.range(-Math.PI, Math.PI);
      const dist = strict ? c.rng.range(lo, hi) : c.rng.range(NEAR_RARE_MIN + 1, NEAR_RARE_MAX - 1);
      set = perPlayer(c, Math.sin(ang) * dist, Math.cos(ang) * dist, NEAR_SHIFT, (k, x, z) => nearOk(c, k, x, z) && fits(c, x, z, strict));
    }
    if (set === null) break;
    out.push(set);
    c.placed.push(...set);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Contested sites

interface Phase {
  /** Half side of the square round the map centre (the middle third: a sixth of the side). */
  half: number;
  heart: RareHeart | null;
  /** Least distance from every start (m). */
  keep: number;
  strict: boolean;
  /** Every start's nearest site of a set about as far on foot too (uneven layouts). */
  walk: boolean;
  /** Only while there are fewer than CONTESTED_MIN sites. */
  fallback: boolean;
}

/** Dry land id at (x, z): 0 off the map, on blocked cells and in shallow water. */
function landAt(c: Ctx, x: number, z: number): number {
  const nav = c.map.nav;
  const cx = nav.cellX(x);
  const cz = nav.cellZ(z);
  return nav.inBounds(cx, cz) ? c.land[nav.index(cx, cz)]! : 0;
}

/** Distance from (x, z) to the nearest start. */
function startDist(c: Ctx, x: number, z: number): number {
  let best = Infinity;
  for (const f of c.plan.frames) best = Math.min(best, Math.hypot(f.x - x, f.z - z));
  return best;
}

/** A map from start i's frame to start j's: a point goes to the same local offset from start j. */
type Pair = readonly [number, number];

/** Image of (x, z) under the pair's map, into `out`. */
function mapPoint(frames: readonly StartFrame[], pair: Pair, x: number, z: number, out: Pt): Pt {
  toLocal(frames[pair[0]]!, x, z, local);
  return toWorld(frames[pair[1]]!, local.x, local.z, out);
}

/**
 * The layout's symmetries: the frame-to-frame maps that carry every start onto a start, each once.
 * On the even layouts (corners, ring) they take start 0 to every start; on the 3 player triangle only
 * the mirror between its two northern starts is left; on the classic map (its starts a little off
 * true) only the identity.
 */
function symmetries(frames: readonly StartFrame[]): Pair[] {
  const out: Pair[] = [];
  const seen: Pt[][] = [];
  const f0 = frames[0]!;
  const probes: Pt[] = [
    { x: f0.x, z: f0.z },
    { x: f0.x + 137, z: f0.z + 59 },
  ];
  const q: Pt = { x: 0, z: 0 };
  for (let i = 0; i < frames.length; i++) {
    for (let j = 0; j < frames.length; j++) {
      const pair: Pair = [i, j];
      const onto = frames.every((f) => {
        mapPoint(frames, pair, f.x, f.z, q);
        return frames.some((g) => Math.hypot(g.x - q.x, g.z - q.z) < MERGE);
      });
      if (!onto) continue;
      const images = probes.map((p) => {
        mapPoint(frames, pair, p.x, p.z, q);
        return { x: q.x, z: q.z };
      });
      if (seen.some((s) => s.every((p, k) => Math.hypot(p.x - images[k]!.x, p.z - images[k]!.z) < MERGE))) continue;
      seen.push(images);
      out.push(pair);
    }
  }
  return out;
}

/**
 * The contested set of a spot under `maps` (the frame maps from start 0, or the layout's symmetries):
 * its images, pulled onto a mirror line when they nearly meet (then one site stands for them), or null
 * when one breaks the rules or the set is unfair.
 */
function contestedSet(c: Ctx, x: number, z: number, ph: Phase, maps: readonly Pair[]): Pt[] | null {
  const { map, plan } = c;
  const frames = plan.frames;
  let px = x;
  let pz = z;
  for (let it = 0; it < 4; it++) {
    let best = SNAP;
    let bx = px;
    let bz = pz;
    for (const m of maps) {
      mapPoint(frames, m, px, pz, scratch);
      const d = Math.hypot(scratch.x - px, scratch.z - pz);
      if (d > MERGE * 0.5 && d < best) {
        best = d;
        bx = scratch.x;
        bz = scratch.z;
      }
    }
    if (best >= SNAP) break;
    px = (px + bx) / 2;
    pz = (pz + bz) / 2;
  }
  const pts: Pt[] = [];
  for (const m of maps) {
    mapPoint(frames, m, px, pz, scratch);
    if (!clearOf(pts, scratch.x, scratch.z, MERGE)) continue;
    pts.push({ x: scratch.x, z: scratch.z });
  }
  const cx = map.width / 2;
  const cz = map.depth / 2;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    if (Math.max(Math.abs(p.x - cx), Math.abs(p.z - cz)) > ph.half) return null;
    if (ph.heart !== null && !ph.heart.test(p.x, p.z)) return null;
    if (startDist(c, p.x, p.z) < ph.keep) return null;
    for (let j = 0; j < i; j++) if (Math.hypot(pts[j]!.x - p.x, pts[j]!.z - p.z) < RARE_GAP) return null;
  }
  // Fair: every start's nearest site of the set about as far, and on that start's own dry land for
  // every start or for none (a site on one bank of a river only one player reaches without a ford).
  let lo = Infinity;
  let hi = 0;
  let dry = -1;
  for (let k = 0; k < frames.length; k++) {
    const f = frames[k]!;
    let near = Infinity;
    let at: Pt = pts[0]!;
    for (const p of pts) {
      const d = Math.hypot(p.x - f.x, p.z - f.z);
      if (d < near) {
        near = d;
        at = p;
      }
    }
    lo = Math.min(lo, near);
    hi = Math.max(hi, near);
    const own = landAt(c, at.x, at.z) === c.startLand[k] ? 1 : 0;
    if (dry === -1) dry = own;
    else if (dry !== own) return null;
  }
  if (hi > lo * CONTESTED_FAIR) return null;
  for (const p of pts) if (!fits(c, p.x, p.z, ph.strict)) return null;
  if (ph.walk && !fairOnFoot(c, pts)) return null;
  return pts;
}

/** Every start's nearest site of the set on foot (fords waded) within CONTESTED_FAIR of the others'. */
function fairOnFoot(c: Ctx, pts: readonly Pt[]): boolean {
  const frames = c.plan.frames;
  if (c.wade === null) c.wade = frames.map((f) => new Walker(c.map.nav, f.x, f.z, false));
  let lo = Infinity;
  let hi = 0;
  for (let k = 0; k < frames.length; k++) {
    const walker = c.wade[k]!;
    let near = Infinity;
    for (const p of pts) near = Math.min(near, walker.to(p.x, p.z));
    lo = Math.min(lo, near);
    hi = Math.max(hi, near);
  }
  return hi <= lo * CONTESTED_FAIR;
}

/** Contested sets until there are `target` sites (2 to 4): the heart first, then the middle third. */
function contestedSets(c: Ctx, target: number): Pt[][] {
  const { map, plan } = c;
  const frames = plan.frames;
  const side = Math.min(map.width, map.depth);
  const cx = map.width / 2;
  const cz = map.depth / 2;
  const third = side / 6;
  // Sets of a spot: its image at every start; where the layout is not that even, its images under the
  // layout's symmetries (fair when the starts' nearest are about as far, there on foot too).
  const frameMaps: Pair[] = frames.map((_, k) => [0, k] as const);
  const sym = symmetries(frames);
  const uneven = sym.length !== frames.length;
  const mapSets = uneven ? [frameMaps, sym] : [frameMaps];
  // The heart (open, then any walkable flat ground), the middle third (the same); on an uneven layout
  // the same again without the walk rule while there are fewer than 2; and, not expected, a wider
  // middle until there are 2.
  const round = (walk: boolean, fallback: boolean): Phase[] => [
    ...(plan.heart !== null
      ? [
          { half: third, heart: plan.heart, keep: CONTESTED_START, strict: true, walk, fallback },
          { half: third, heart: plan.heart, keep: CONTESTED_START, strict: false, walk, fallback },
        ]
      : []),
    { half: third, heart: null, keep: CONTESTED_START, strict: true, walk, fallback },
    { half: third, heart: null, keep: CONTESTED_START, strict: false, walk, fallback },
  ];
  const phases: Phase[] = [
    ...round(uneven, false),
    ...(uneven ? round(false, true) : []),
    { half: side / 4, heart: null, keep: CONTESTED_START - 20, strict: false, walk: false, fallback: true },
  ];
  const out: Pt[][] = [];
  let count = 0;
  for (const ph of phases) {
    if (ph.fallback && count >= CONTESTED_MIN) break;
    const goal = ph.fallback ? CONTESTED_MIN : target;
    // Spots from the heart's circle (within the middle) or the whole middle square.
    const h = ph.heart;
    const x0 = h !== null ? Math.max(cx - ph.half, h.x - h.reach) : cx - ph.half;
    const x1 = h !== null ? Math.min(cx + ph.half, h.x + h.reach) : cx + ph.half;
    const z0 = h !== null ? Math.max(cz - ph.half, h.z - h.reach) : cz - ph.half;
    const z1 = h !== null ? Math.min(cz + ph.half, h.z + h.reach) : cz + ph.half;
    if (x1 <= x0 || z1 <= z0) continue;
    for (let t = 0; t < 600 && count < goal; t++) {
      const x = c.rng.range(x0, x1);
      const z = c.rng.range(z0, z1);
      if (h !== null && !h.test(x, z)) continue;
      for (const maps of mapSets) {
        const set = contestedSet(c, x, z, ph, maps);
        if (set === null || count + set.length > CONTESTED_MAX) continue;
        out.push(set);
        c.placed.push(...set);
        count += set.length;
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Kinds

/**
 * Kinds for sets of the given sizes, from RARE_KINDS shuffled by the seed: each set takes the kind
 * with the most room left (the whole set one kind when the cap allows, else pairs of players), at
 * most twice per kind on maps of up to 12 sites, evenly spread on larger ones.
 */
function assignKinds(rng: Rng, sizes: readonly number[]): RareKind[][] {
  const order = RARE_KINDS.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const t = order[i]!;
    order[i] = order[j]!;
    order[j] = t;
  }
  let total = 0;
  for (const m of sizes) total += m;
  const cap = total <= order.length * 2 ? 2 : Math.ceil(total / order.length);
  const used = new Array<number>(order.length).fill(0);
  let next = 0;
  return sizes.map((m, s) => {
    const kinds = new Array<RareKind>(m);
    let filled = 0;
    while (filled < m) {
      // The kind with the most room left; ties go to the first in turn after the last one taken.
      let pick = next;
      let room = -Infinity;
      for (let i = 0; i < order.length; i++) {
        const k = (next + i) % order.length;
        if (cap - used[k]! > room) {
          room = cap - used[k]!;
          pick = k;
        }
      }
      // A whole set when the kind has room for it, else pairs, so a split set stays as even as it can.
      const take = filled === 0 && room >= m ? m : Math.max(1, Math.min(room, 2, m - filled));
      // Which of the set's sites share it turns with the set, so no player always gets the odd one.
      for (let i = 0; i < take; i++) kinds[(filled + i + s) % m] = order[pick]!;
      filled += take;
      used[pick] = used[pick]! + take;
      next = (pick + 1) % order.length;
    }
    return kinds;
  });
}

// ---------------------------------------------------------------------------------------------

/** The rare sites of a finished map (deterministic from map.seed and the plan's salt). */
export function placeRares(map: MapData, plan: RarePlan): RarePlacement {
  if (plan.frames.length === 0) return { sites: [], sets: [] };
  const rng = new Rng(hash32((map.seed ^ plan.salt) >>> 0));
  let flood: Uint8Array | null = null;
  if (map.flood !== null) {
    flood = new Uint8Array(map.hw * map.hd);
    for (const v of map.flood.vertices) flood[v] = 1;
  }
  const land = dryLand(map.nav);
  const nav = map.nav;
  const c: Ctx = {
    map,
    plan,
    rng,
    trees: new TreeIndex(map),
    flood,
    placed: [],
    fields: plan.frames.map((f) => predictFields(map, f.x, f.z, f.rot)),
    walk: plan.frames.map((f) => new Walker(nav, f.x, f.z, true)),
    land,
    startLand: plan.frames.map((f) => (nav.inBounds(nav.cellX(f.x), nav.cellZ(f.z)) ? land[nav.index(nav.cellX(f.x), nav.cellZ(f.z))]! : 0)),
    wade: null,
  };
  const nearWant = rng.int(1, 2);
  const contestedWant = rng.int(CONTESTED_MIN, CONTESTED_MAX);

  const start = startSet(c);
  c.placed.push(...start);
  // The contested ones before the near ones, so the heart's few spots go to them.
  const contested = contestedSets(c, contestedWant);
  const near = nearSets(c, nearWant);

  const groups: { role: RareSetInfo['role']; pts: Pt[] }[] = [
    { role: 'start', pts: start },
    ...near.map((pts) => ({ role: 'near' as const, pts })),
    ...contested.map((pts) => ({ role: 'contested' as const, pts })),
  ];
  const kinds = assignKinds(rng, groups.map((g) => g.pts.length));
  const sites: RareSite[] = [];
  const sets: RareSetInfo[] = [];
  groups.forEach((g, s) => {
    const ids: number[] = [];
    g.pts.forEach((p, i) => {
      ids.push(sites.length);
      sites.push({ id: sites.length, kind: kinds[s]![i]!, x: p.x, z: p.z });
    });
    sets.push({ role: g.role, ids });
  });
  return { sites, sets };
}
