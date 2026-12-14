// Stone, metal and oil deposits (docs/TECH.md section 22, GDD 6). Seeded from the map seed with
// their own random stream, so adding them leaves the rest of the map unchanged.
// Each start gets 1 stone and 1 metal deposit 35 to 55 m out on its flanks. The rest come in
// pairs mirrored through the map centre (fair for both starts): contested ones near the middle,
// the others spread over each half; an odd count adds one in the middle. Oil (later ages) the same.
// Deposits sit on open, gentle, walkable ground away from water, fords, trees and rocks. Their
// cells stay walkable.

import { hash32, Rng } from '../../core/rng';
import { heightAt } from './heightfield';
import type { Deposit, MapData } from './types';

export const DEPOSIT_RADIUS_MIN = 5;
export const DEPOSIT_RADIUS_MAX = 7;
/** Start deposits lie this far from their start centre (m). */
export const START_DEPOSIT_MIN = 35;
export const START_DEPOSIT_MAX = 55;
/** Deposits keep their centre this far beyond their radius from every ford (m), the main gold less. */
const FORD_GAP = 35;
export const GOLD_FORD_GAP = 22;
/** Speed byte of open ground in the nav grid. */
const OPEN = 255;
const DEG = Math.PI / 180;

interface Spot {
  x: number;
  z: number;
}

/** Bucketed tree positions for fast "any tree near" queries. */
export class TreeIndex {
  private readonly size = 16;
  private readonly cols: number;
  private readonly buckets: number[][];
  constructor(private readonly map: MapData) {
    this.cols = Math.ceil(map.width / this.size) + 1;
    const rows = Math.ceil(map.depth / this.size) + 1;
    this.buckets = Array.from({ length: this.cols * rows }, () => []);
    map.trees.forEach((t, i) => this.buckets[this.key(t.x, t.z)]!.push(i));
  }
  private key(x: number, z: number): number {
    const cx = Math.max(0, Math.min(this.cols - 1, Math.floor(x / this.size)));
    const cz = Math.max(0, Math.floor(z / this.size));
    return cz * this.cols + cx;
  }
  any(x: number, z: number, r: number): boolean {
    const s = this.size;
    const rows = this.buckets.length / this.cols;
    const x0 = Math.max(0, Math.floor((x - r) / s));
    const x1 = Math.min(this.cols - 1, Math.floor((x + r) / s));
    const z0 = Math.max(0, Math.floor((z - r) / s));
    const z1 = Math.min(rows - 1, Math.floor((z + r) / s));
    const trees = this.map.trees;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (const i of this.buckets[cz * this.cols + cx]!) {
          const t = trees[i]!;
          if (Math.hypot(t.x - x, t.z - z) < r) return true;
        }
      }
    }
    return false;
  }
}

interface Ctx {
  map: MapData;
  trees: TreeIndex;
  fords: readonly Spot[];
  placed: Deposit[];
}

/**
 * Is (x, z) a good deposit centre for radius r? Open, gentle, walkable ground under the outcrop,
 * no water within r + 10 m, no tree within r + 5 m, rocks clear, fords `fordGap` m clear of the
 * outcrop, other deposits at least `spacing` apart edge to edge.
 */
function siteOk(ctx: Ctx, x: number, z: number, r: number, spacing: number, fordGap = FORD_GAP): boolean {
  const { map } = ctx;
  const nav = map.nav;
  const margin = r + 14;
  if (x < margin || z < margin || x > map.width - margin || z > map.depth - margin) return false;
  for (const d of ctx.placed) if (Math.hypot(d.x - x, d.z - z) < d.radius + r + spacing) return false;
  for (const f of ctx.fords) if (Math.hypot(f.x - x, f.z - z) < r + fordGap) return false;
  for (const rk of map.rocks) if (Math.hypot(rk.x - x, rk.z - z) < rk.radius + r + 3) return false;
  if (ctx.trees.any(x, z, r + 5)) return false;
  // Under the outcrop (and a little around it): open walkable ground, gentle.
  const reach = r + 2;
  let lo = Infinity;
  let hi = -Infinity;
  for (let dz = -reach; dz <= reach; dz += 2) {
    for (let dx = -reach; dx <= reach; dx += 2) {
      if (dx * dx + dz * dz > reach * reach) continue;
      const px = x + dx;
      const pz = z + dz;
      const cx = nav.cellX(px);
      const cz = nav.cellZ(pz);
      if (!nav.inBounds(cx, cz) || nav.speed[nav.index(cx, cz)] !== OPEN) return false;
      const h = heightAt(map, px, pz);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }
  if (hi - lo > Math.tan(10 * DEG) * 2 * reach) return false;
  // No water close by.
  const wet = map.waterLevel + 0.5;
  const far = r + 10;
  for (let dz = -far; dz <= far; dz += 3) {
    for (let dx = -far; dx <= far; dx += 3) {
      if (dx * dx + dz * dz > far * far) continue;
      if (heightAt(map, x + dx, z + dz) < wet) return false;
    }
  }
  return true;
}

function add(ctx: Ctx, kind: Deposit['kind'], x: number, z: number, radius: number): Deposit {
  const d: Deposit = { id: ctx.placed.length, kind, x, z, radius };
  ctx.placed.push(d);
  return d;
}

/** The valid site nearest to (x, z) within `search` meters (rings of tries), or null. */
function nearestSite(ctx: Ctx, rng: Rng, x: number, z: number, r: number, spacing: number, search: number): Spot | null {
  if (siteOk(ctx, x, z, r, spacing)) return { x, z };
  for (let ring = 4; ring <= search; ring += 4) {
    const tries = Math.max(8, Math.round(ring * 0.8));
    const phase = rng.next() * Math.PI * 2;
    for (let k = 0; k < tries; k++) {
      const a = phase + (k / tries) * Math.PI * 2;
      const px = x + Math.sin(a) * ring;
      const pz = z + Math.cos(a) * ring;
      if (siteOk(ctx, px, pz, r, spacing)) return { x: px, z: pz };
    }
  }
  return null;
}

/** 1 stone and 1 metal deposit per start, on its flanks, with the same layout for every start. */
function placeStartDeposits(ctx: Ctx, rng: Rng): void {
  const { map } = ctx;
  const cx = map.width / 2;
  const cz = map.depth / 2;
  // One shared layout (side, angles, distances, radii) keeps the starts fair; each start searches
  // near it when its own ground does not fit.
  const side = rng.chance(0.5) ? 1 : -1;
  const layout = [
    { kind: 'stone' as const, ang: side * rng.range(70, 115) * DEG, dist: rng.range(38, 50), r: rng.range(5, 6.5) },
    { kind: 'metal' as const, ang: -side * rng.range(70, 115) * DEG, dist: rng.range(38, 50), r: rng.range(5, 6.5) },
  ];
  for (const st of map.starts) {
    const toCentre = Math.atan2(cx - st.x, cz - st.z);
    for (const l of layout) {
      let spot: Spot | null = null;
      for (let tries = 0; tries < 160 && spot === null; tries++) {
        // First the shared layout, then nearby angles and distances, then anywhere in the band.
        const spread = tries === 0 ? 0 : Math.min(1, tries / 60);
        const a = toCentre + l.ang + rng.range(-1, 1) * spread * Math.PI;
        const d = tries === 0 ? l.dist : rng.range(START_DEPOSIT_MIN, START_DEPOSIT_MAX);
        const px = st.x + Math.sin(a) * d;
        const pz = st.z + Math.cos(a) * d;
        if (siteOk(ctx, px, pz, l.r, 12)) spot = { x: px, z: pz };
      }
      if (spot !== null) add(ctx, l.kind, spot.x, spot.z, l.r);
    }
  }
}

/** Distance from (x, z) to the nearest start centre. */
function startDist(map: MapData, x: number, z: number): number {
  let best = Infinity;
  for (const s of map.starts) best = Math.min(best, Math.hypot(s.x - x, s.z - z));
  return best;
}

/** True when (x, z) lies on start 0's side of the map (nearer to start 0 than to start 1). */
function homeSide(map: MapData, x: number, z: number): boolean {
  const a = map.starts[0]!;
  const b = map.starts[1] ?? { x: map.width - a.x, z: map.depth - a.z };
  return Math.hypot(a.x - x, a.z - z) < Math.hypot(b.x - x, b.z - z);
}

/**
 * Place `count` deposits of the given kinds: pairs mirrored through the map centre, one in the
 * middle when the count is odd. `contested` pairs go near the middle, the rest spread out.
 */
function placeSpread(
  ctx: Ctx,
  rng: Rng,
  count: number,
  kinds: readonly Deposit['kind'][],
  contested: number,
  minStart: number,
): void {
  const { map } = ctx;
  const cx = map.width / 2;
  const cz = map.depth / 2;
  const span = Math.min(map.width, map.depth);
  const spacing = span * 0.07;
  const pairs = Math.floor(count / 2);
  let kindIx = rng.int(0, kinds.length - 1);
  for (let p = 0; p < pairs; p++) {
    const kind = kinds[kindIx++ % kinds.length]!;
    const near = p < contested;
    let done = false;
    for (let tries = 0; tries < 600 && !done; tries++) {
      // A crowded map relaxes the spacing rules after a while rather than dropping the pair.
      const relax = tries < 300 ? 1 : 0.6;
      const gap = spacing * relax;
      const keepOff = minStart * (relax === 1 ? 1 : 0.85);
      const r = rng.range(DEPOSIT_RADIUS_MIN, DEPOSIT_RADIUS_MAX);
      let x: number;
      let z: number;
      if (near) {
        const a = rng.range(0, Math.PI * 2);
        const d = rng.range(span * 0.1, span * 0.25);
        x = cx + Math.sin(a) * d;
        z = cz + Math.cos(a) * d;
      } else {
        x = rng.range(0, map.width);
        z = rng.range(0, map.depth);
      }
      if (!homeSide(map, x, z) || startDist(map, x, z) < keepOff) continue;
      if (!siteOk(ctx, x, z, r, gap)) continue;
      const mirror = nearestSite(ctx, rng, map.width - x, map.depth - z, r, gap, 32);
      if (mirror === null || startDist(map, mirror.x, mirror.z) < keepOff) continue;
      // The mirror must not crowd the first one (near the centre they can come close).
      if (Math.hypot(mirror.x - x, mirror.z - z) < r * 2 + gap) continue;
      add(ctx, kind, x, z, r);
      add(ctx, kind, mirror.x, mirror.z, r);
      done = true;
    }
  }
  if (count % 2 === 1) {
    const kind = kinds[kindIx % kinds.length]!;
    const r = rng.range(DEPOSIT_RADIUS_MIN, DEPOSIT_RADIUS_MAX);
    const spot = nearestSite(ctx, rng, cx, cz, r, spacing, span * 0.3);
    if (spot !== null) add(ctx, kind, spot.x, spot.z, r);
  }
}

/** Stone, metal and oil deposits for a finished map (deterministic from map.seed). */
export function placeDeposits(map: MapData, fords: readonly Spot[]): Deposit[] {
  const rng = new Rng(hash32((map.seed ^ 0x5eed0de9) >>> 0));
  const ctx: Ctx = { map, trees: new TreeIndex(map), fords, placed: [] };
  placeStartDeposits(ctx, rng);
  const span = Math.min(map.width, map.depth);
  placeSpread(ctx, rng, rng.int(6, 10), ['stone', 'metal'], 1, span * 0.2);
  placeSpread(ctx, rng, rng.int(4, 6), ['oil'], 0, span * 0.22);
  return ctx.placed;
}

// ---------------------------------------------------------------------------------------------
// Version 1 maps (docs/TECH.md section 26.5)

/** A circle a kind map plans (start deposits, the gold, ground to avoid). */
export interface DepositSpot {
  x: number;
  z: number;
  r: number;
}

/** A planned set of contested deposits of one kind, one per player at the same local offset (the Desert's outcrops). */
export interface PlannedDeposits {
  kind: 'stone' | 'metal';
  spots: DepositSpot[];
}

/** A planned deposit may move this far (m) to fit; a set is kept only when every deposit of it fits. */
const PLANNED_SHIFT = 8;

/** A start frame: spot, facing toward the centre and handedness (kinds/layout.ts). */
export interface DepositFrame {
  x: number;
  z: number;
  rot: number;
  hand: 1 | -1;
}

export interface KindDepositPlan {
  /** Planned start deposits, per start: stone then metal. */
  starts: { frame: DepositFrame; stone: DepositSpot; metal: DepositSpot }[];
  /** Sets of contested stone and metal deposits, one per player in each set, at the same local offset. */
  orbits: number;
  /** Planned contested sets, placed before the orbits (none on most kinds). */
  planned?: readonly PlannedDeposits[];
  /** The main gold deposit (every map kind), or null. */
  gold: DepositSpot | null;
  /** Put the gold deposit at its planned spot even where no spot fits (the last attempt at a map). */
  forceGold?: boolean;
  /** Ground stone and metal deposits keep off (sites, the floodplain): circles grown by the deposit radius plus 6 m. */
  avoid: readonly DepositSpot[];
  /** Ground the gold deposit keeps off (the other sites' walkable ground): circles grown by its radius plus 2 m. */
  goldAvoid: readonly DepositSpot[];
  fords: readonly Spot[];
}

function frameWorld(f: DepositFrame, lx: number, lz: number): Spot {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const ax = lx * f.hand;
  return { x: f.x + ax * c + lz * s, z: f.z - ax * s + lz * c };
}

function clearOfAvoid(avoid: readonly DepositSpot[], x: number, z: number, r: number, pad = 6): boolean {
  for (const a of avoid) if (Math.hypot(a.x - x, a.z - z) < a.r + r + pad) return false;
  return true;
}

/**
 * Deposits of a version 1 map (deterministic from map.seed): each start's stone and metal at the
 * planned spots (or the nearest fitting spot 35 to 55 m out), the main gold deposit at the map's gold
 * mine site, the kind's planned contested sets (each deposit at its spot or within PLANNED_SHIFT m,
 * else the set is left out), then `orbits` sets of contested stone and metal deposits at the same
 * local offset from every start. No oil: the version 1 game ends before the Industrial age.
 */
export function placeKindDeposits(map: MapData, plan: KindDepositPlan): Deposit[] {
  const rng = new Rng(hash32((map.seed ^ 0x6b1d0e95) >>> 0));
  const ctx: Ctx = { map, trees: new TreeIndex(map), fords: plan.fords, placed: [] };
  const fits = (x: number, z: number, r: number, spacing: number): boolean =>
    siteOk(ctx, x, z, r, spacing) && clearOfAvoid(plan.avoid, x, z, r);

  for (const st of plan.starts) {
    for (const [kind, d] of [['stone', st.stone], ['metal', st.metal]] as const) {
      let spot: Spot | null = fits(d.x, d.z, d.r, 12) ? { x: d.x, z: d.z } : null;
      // Nearby first, then anywhere in the 35 to 55 m band.
      const base = Math.atan2(d.x - st.frame.x, d.z - st.frame.z);
      for (let tries = 0; tries < 200 && spot === null; tries++) {
        const spread = Math.min(1, tries / 80);
        const a = base + rng.range(-1, 1) * (0.15 + spread) * Math.PI * 0.5;
        const dist = rng.range(START_DEPOSIT_MIN + 1, START_DEPOSIT_MAX - 1);
        const px = st.frame.x + Math.sin(a) * dist;
        const pz = st.frame.z + Math.cos(a) * dist;
        if (fits(px, pz, d.r, 12)) spot = { x: px, z: pz };
      }
      if (spot !== null) add(ctx, kind, spot.x, spot.z, d.r);
    }
  }

  if (plan.gold !== null) {
    // At the gold mine site, else the nearest spot within 24 m that keeps clear of the other sites
    // (the map then moves the gold mine site onto it).
    const g = plan.gold;
    const goldFits = (x: number, z: number): boolean => siteOk(ctx, x, z, g.r, 12, GOLD_FORD_GAP) && clearOfAvoid(plan.goldAvoid, x, z, g.r, 2);
    let spot: Spot | null = goldFits(g.x, g.z) ? { x: g.x, z: g.z } : null;
    for (let ring = 4; ring <= 24 && spot === null; ring += 4) {
      const tries = Math.max(8, Math.round(ring * 0.8));
      const phase = rng.next() * Math.PI * 2;
      for (let k = 0; k < tries && spot === null; k++) {
        const a = phase + (k / tries) * Math.PI * 2;
        const px = g.x + Math.sin(a) * ring;
        const pz = g.z + Math.cos(a) * ring;
        if (goldFits(px, pz)) spot = { x: px, z: pz };
      }
    }
    if (spot === null && plan.forceGold === true) spot = { x: g.x, z: g.z };
    if (spot !== null) add(ctx, 'gold', spot.x, spot.z, g.r);
  }

  let plannedStone = 0;
  let plannedMetal = 0;
  for (const set of plan.planned ?? []) {
    const spots: DepositSpot[] = [];
    for (const d of set.spots) {
      let spot: Spot | null = fits(d.x, d.z, d.r, 12) ? { x: d.x, z: d.z } : null;
      for (let ring = 2; ring <= PLANNED_SHIFT && spot === null; ring += 2) {
        for (let k = 0; k < 12 && spot === null; k++) {
          const a = (k / 12) * Math.PI * 2;
          if (fits(d.x + Math.sin(a) * ring, d.z + Math.cos(a) * ring, d.r, 12)) spot = { x: d.x + Math.sin(a) * ring, z: d.z + Math.cos(a) * ring };
        }
      }
      if (spot === null) break;
      const at = spot;
      if (spots.some((q) => Math.hypot(q.x - at.x, q.z - at.z) < q.r + d.r + 12)) break;
      spots.push({ x: at.x, z: at.z, r: d.r });
    }
    if (spots.length < set.spots.length) continue;
    for (const s of spots) add(ctx, set.kind, s.x, s.z, s.r);
    if (set.kind === 'stone') plannedStone++;
    else plannedMetal++;
  }

  const span = Math.min(map.width, map.depth);
  const frames = plan.starts.map((s) => s.frame);
  const keepOff = span * 0.2;
  let kindIx = rng.int(0, 1);
  // After planned sets the orbits start with the kind they left short.
  if (plannedStone !== plannedMetal) kindIx = plannedStone > plannedMetal ? 1 : 0;
  for (let o = 0; o < plan.orbits; o++) {
    const kind = kindIx++ % 2 === 0 ? 'stone' : 'metal';
    for (let tries = 0; tries < 400; tries++) {
      const relax = tries < 200 ? 1 : 0.7;
      const r = rng.range(DEPOSIT_RADIUS_MIN, DEPOSIT_RADIUS_MAX);
      const ang = rng.range(-0.62, 0.62) * Math.PI;
      const dist = rng.range(span * 0.26, span * 0.5);
      const lx = Math.sin(ang) * dist;
      const lz = Math.cos(ang) * dist;
      const spots: Spot[] = [];
      for (const f of frames) {
        const p = frameWorld(f, lx, lz);
        if (startDist(map, p.x, p.z) < keepOff * relax) break;
        const s = nearestSite(ctx, rng, p.x, p.z, r, span * 0.06 * relax, 32);
        if (s === null || !clearOfAvoid(plan.avoid, s.x, s.z, r) || startDist(map, s.x, s.z) < keepOff * relax) break;
        if (spots.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < r * 2 + span * 0.06)) break;
        spots.push(s);
      }
      if (spots.length < frames.length) continue;
      for (const s of spots) add(ctx, kind, s.x, s.z, r);
      break;
    }
  }
  return ctx.placed;
}
