// Where to build (docs/TECH.md sections 25.1 and 31, the Builder): nearest-first ring searches around a
// city's Town Hall with checkPlacement (or around a rare site, for the Market its merchants walk from),
// a forest search for woodcutter camps, spots on deposits for mines, (sites.ts) new city sites and
// (reach.ts) border forts that take rare sites. Cheap tests weed out candidates first (rare sites stay
// clear: nothing may stand on one); checkPlacement calls are budgeted per think and each search keeps
// its place between thinks, so a search spreads over several thinks. A found spot is cached until it
// is used or turns bad (it is checked again right before building).

import { BUILDINGS, type BuildingTypeId } from '../../../data/buildings';
import { RARE_RADIUS } from '../../../data/rares';
import { getWonder, WONDERS } from '../../../data/wonders';
import { checkPlacementOffFields, WOOD_RADIUS, WOOD_TREES } from '../../cities';
import { pointInRect } from '../../cities/geometry';
import { TIGHT_CLEARANCE } from '../../cities/site';
import { standingNear, treeStanding } from '../../economy/trees';
import type { Deposit } from '../../map/types';
import type { Building } from '../../types';
import type { World } from '../../World';
import type { EconCtx } from './ctx';
import { raresOf, type Rares } from './rares';
import { RareReach, StepReach } from './reach';
import { CitySites } from './sites';
import { ARC_STEP, CHECKS_PER_THINK, FOREST_STEP, RING_START, RING_STEP, SCANS_PER_THINK, SEARCH_RETRY } from './tuning';
import { TI, type CityView } from './view';

export interface Spot {
  x: number;
  z: number;
  rot: number;
}

/** Trunks this close to a footprint are in the way (cities/site.ts TREE_CLEARANCE). */
const TREE_PAD = 1.5;
/**
 * Woodcutter camps keep their centres this far apart (m), so each has trees of its own (play-test round 16:
 * the half metre gap between buildings packed the camps onto the same trees).
 */
const CAMP_SPREAD = 10;
/** A Khmer temple's courtyards: how far from it they stand and half their size (m), and until when (s) the search insists on three open sides. */
const COURT_AT = 12;
const COURT_HALF = 5;
const COURTS_UNTIL = 240;
/** Farm fields are this big (half size, m). */
const FIELD_HALF = BUILDINGS.farm.w * 0.5;
/**
 * Mine candidates (play-test round 5: a mine stands next to its deposit): MINE_ANGLES points on each
 * of the rings MINE_RINGS m outside the outcrop, the hall's side first, each facing the hall or turned
 * a quarter.
 */
const MINE_ANGLES = 12;
const MINE_RINGS = [5, 7.5, 10];
const MINE_POINTS = MINE_ANGLES * MINE_RINGS.length;
/** Searches around a rare site reach this far beyond its first ring (m). */
const NEAR_SPAN = 16;
const MINE_TRIES = MINE_POINTS * 2;
/** Search keys: 1 + each wonder's index (0 for no wonder). */
const WONDER_INDEX = new Map(WONDERS.map((w, i) => [w.id, i + 1]));

/** One search's place and result. */
class Search {
  ring = 0;
  idx = 0;
  found = false;
  /** Sim time an exhausted search starts again (-1 while it runs). */
  retryAt = -1;
  readonly spot: Spot = { x: 0, z: 0, rot: 0 };

  restart(): void {
    this.ring = 0;
    this.idx = 0;
    this.found = false;
    this.retryAt = -1;
  }

  /** Exhausted for now: start over after SEARCH_RETRY seconds. */
  rest(time: number): void {
    this.found = false;
    this.retryAt = time + SEARCH_RETRY;
  }
}

/** Trees near one city (x, z pairs), for the cheap tree tests. */
interface LocalTrees {
  total: number;
  x: number;
  z: number;
  r: number;
  xz: Float32Array;
  /** Their map.trees indices (only standing trees count toward a camp spot). */
  idx: Int32Array;
  n: number;
}

/** Ring search key of a city, type and wonder. */
const ringKey = (city: number, type: BuildingTypeId, variant: string | null): number =>
  city * 4096 + TI[type] * 64 + (variant === null ? 0 : (WONDER_INDEX.get(variant) ?? 63));

/** Ring offset k (0, +1, -1, +2, -2, ...) of candidate index i, so each ring starts at its base angle. */
const ringOffset = (i: number): number => ((i + 1) >> 1) * (i & 1 ? 1 : -1);

export class Builder {
  /** checkPlacement calls and cheap candidate tests left this think. */
  checks = 0;
  scans = 0;
  readonly sites = new CitySites();
  readonly reach = new RareReach();
  /** Border forts that step toward a city site past founding reach (play-test round 13). */
  readonly step = new StepReach();
  private readonly rings = new Map<number, Search>();
  /** Searches around rare sites, by site index x 64 + building type index. */
  private readonly nears = new Map<number, Search>();
  private readonly forests = new Map<number, Search>();
  private readonly mines = new Map<number, Search>();
  private readonly trees = new Map<number, LocalTrees>();
  /** Own woodcutter camps near the city a forest search runs for (x, z pairs), refilled per call. */
  private readonly camps: number[] = [];

  begin(ctx: EconCtx): void {
    this.checks = CHECKS_PER_THINK[ctx.difficulty.id] ?? 6;
    this.scans = SCANS_PER_THINK;
  }

  /** A spot for a normal building (or the wonder `variant`) in a city, or null while the search runs. */
  ring(ctx: EconCtx, cv: CityView, type: BuildingTypeId, variant: string | null): Spot | null {
    const hall = cv.hall;
    if (hall === null || hall.state !== 'done') return null;
    const key = ringKey(cv.city.id, type, variant);
    let s = this.rings.get(key);
    if (s === undefined) {
      s = new Search();
      this.rings.set(key, s);
    }
    if (s.found) return s.spot;
    if (!this.resume(ctx, s)) return null;
    const wonder = variant !== null ? getWonder(variant) : undefined;
    const w = wonder?.w ?? BUILDINGS[type].w;
    const d = wonder?.d ?? BUILDINGS[type].d;
    const big = Math.max(w, d) * 0.5;
    const small = Math.min(w, d) * 0.5;
    const r0 = Math.max(hall.w, hall.d) * 0.5 + RING_START + big;
    const r1 = cv.city.radius - big - 2;
    const base = hall.rot + Math.PI;
    const council = type === 'castra' && ctx.view.nation === 'haudenosaunee';
    const temple = type === 'temple' && ctx.view.nation === 'khmer';
    while (this.scans > 0 && this.checks > 0) {
      const r = r0 + s.ring * RING_STEP;
      if (r > r1) {
        s.rest(ctx.time);
        return null;
      }
      const n = Math.max(8, Math.ceil((2 * Math.PI * r) / ARC_STEP));
      if (s.idx >= n) {
        s.ring++;
        s.idx = 0;
        continue;
      }
      const a = base + (ringOffset(s.idx++) * 2 * Math.PI) / n;
      const x = hall.x + Math.sin(a) * r;
      const z = hall.z + Math.cos(a) * r;
      this.scans--;
      const face = Math.atan2(hall.x - x, hall.z - z);
      if (!this.roughOk(ctx, cv, x, z, small)) continue;
      // Save the limited placement checks for actual forest clearings.
      if (council && standingNear(ctx.world, x, z, WOOD_RADIUS) < WOOD_TREES) continue;
      // Play-test round 16 (tight cities): trees in the way are cut, and a spot facing the hall that is
      // refused is tried turned a quarter (as the build cursor's snap does).
      if (temple && this.courts(ctx, cv, x, z, face) < (ctx.time < COURTS_UNTIL ? 3 : 1)) continue;
      const rot = this.fitTurned(ctx, type, x, z, face, variant);
      if (rot === null) continue;
      s.spot.x = x;
      s.spot.z = z;
      s.spot.rot = rot;
      s.found = true;
      return s.spot;
    }
    return null;
  }

  /** Sides of a Khmer temple at (x, z) with open ground for a courtyard (nations/annex.ts templeSite). */
  private courts(ctx: EconCtx, cv: CityView, x: number, z: number, face: number): number {
    let open = 0;
    for (let i = 0; i < 4; i++) {
      const a = face + (i * Math.PI) / 2;
      if (this.roughOk(ctx, cv, x + Math.sin(a) * COURT_AT, z + Math.cos(a) * COURT_AT, COURT_HALF)) open++;
    }
    return open;
  }

  /**
   * The facing `type` fits at (x, z) with: `face`, else `face` turned a quarter (square footprints are
   * not tried twice); null when neither does. Each try is one checkPlacement off this think's budget.
   */
  private fitTurned(ctx: EconCtx, type: BuildingTypeId, x: number, z: number, face: number, variant: string | null): number | null {
    const world = ctx.world;
    this.checks--;
    if (checkPlacementOffFields(world, ctx.player, type, x, z, face, variant ?? undefined).ok) return face;
    const wonder = variant !== null ? getWonder(variant) : undefined;
    if ((wonder?.w ?? BUILDINGS[type].w) === (wonder?.d ?? BUILDINGS[type].d) || this.checks <= 0) return null;
    this.checks--;
    const turned = face + Math.PI / 2;
    return checkPlacementOffFields(world, ctx.player, type, x, z, turned, variant ?? undefined).ok ? turned : null;
  }

  /**
   * A spot for a normal building close to rare site `site` inside a city's land (merchants walk less
   * from a Market there), facing the Town Hall; null while the search runs or when it rests.
   */
  nearSite(ctx: EconCtx, cv: CityView, type: BuildingTypeId, site: number): Spot | null {
    const hall = cv.hall;
    const rare = raresOf(ctx.world.map)[site];
    if (hall === null || hall.state !== 'done' || rare === undefined) return null;
    const key = site * 64 + TI[type];
    let s = this.nears.get(key);
    if (s === undefined) {
      s = new Search();
      this.nears.set(key, s);
    }
    if (s.found) return s.spot;
    if (!this.resume(ctx, s)) return null;
    const w = BUILDINGS[type].w;
    const d = BUILDINGS[type].d;
    const small = Math.min(w, d) * 0.5;
    // Just clear of the site (roughOk keeps the footprint's corners off it), out to NEAR_SPAN beyond.
    const r0 = RARE_RADIUS + small * 1.42 + 2;
    const r1 = r0 + NEAR_SPAN;
    const base = Math.atan2(hall.x - rare.x, hall.z - rare.z);
    while (this.scans > 0 && this.checks > 0) {
      const r = r0 + s.ring * RING_STEP;
      if (r > r1) {
        s.rest(ctx.time);
        return null;
      }
      const n = Math.max(8, Math.ceil((2 * Math.PI * r) / ARC_STEP));
      if (s.idx >= n) {
        s.ring++;
        s.idx = 0;
        continue;
      }
      const a = base + (ringOffset(s.idx++) * 2 * Math.PI) / n;
      const x = rare.x + Math.sin(a) * r;
      const z = rare.z + Math.cos(a) * r;
      this.scans--;
      if (!this.roughOk(ctx, cv, x, z, small)) continue;
      const rot = this.fitTurned(ctx, type, x, z, Math.atan2(hall.x - x, hall.z - z), null);
      if (rot === null) continue;
      s.spot.x = x;
      s.spot.z = z;
      s.spot.rot = rot;
      s.found = true;
      return s.spot;
    }
    return null;
  }

  /** True while the search near rare site `site` for `type` rests after finding no spot. */
  nearResting(site: number, type: BuildingTypeId): boolean {
    const s = this.nears.get(site * 64 + TI[type]);
    return s !== undefined && s.retryAt >= 0;
  }

  /** The nearest spot in a city's land where a woodcutter camp fits by a forest, or null while the search runs. */
  forest(ctx: EconCtx, cv: CityView): Spot | null {
    const hall = cv.hall;
    if (hall === null || hall.state !== 'done') return null;
    let s = this.forests.get(cv.city.id);
    if (s === undefined) {
      s = new Search();
      this.forests.set(cv.city.id, s);
    }
    if (s.found) return s.spot;
    if (!this.resume(ctx, s)) return null;
    const def = BUILDINGS.woodcutter;
    const hw = def.w * 0.5;
    const hd = def.d * 0.5;
    const r0 = Math.max(hall.w, hall.d) * 0.5 + 6;
    const r1 = cv.city.radius - hw - 1;
    const base = hall.rot + Math.PI;
    const world = ctx.world;
    const local = this.localTrees(world, cv);
    const wood2 = WOOD_RADIUS * WOOD_RADIUS;
    const camps = this.camps;
    camps.length = 0;
    const reach = cv.city.radius + CAMP_SPREAD;
    for (const b of world.buildings) {
      if (b.type === 'woodcutter' && b.owner === ctx.player && Math.abs(b.x - hall.x) <= reach && Math.abs(b.z - hall.z) <= reach) camps.push(b.x, b.z);
    }
    while (this.scans > 0 && this.checks > 0) {
      const r = r0 + s.ring * FOREST_STEP;
      if (r > r1) {
        s.rest(ctx.time);
        return null;
      }
      const n = Math.max(8, Math.ceil((2 * Math.PI * r) / FOREST_STEP));
      if (s.idx >= n) {
        s.ring++;
        s.idx = 0;
        continue;
      }
      const a = base + (ringOffset(s.idx++) * 2 * Math.PI) / n;
      const x = hall.x + Math.sin(a) * r;
      const z = hall.z + Math.cos(a) * r;
      this.scans--;
      // Enough standing trunks within WOOD_RADIUS (cheap count over the city's own trees; stumps of a
      // cut forest do not count, play-test round 5).
      let near = 0;
      const xz = local.xz;
      for (let k = 0; k < local.n && near < WOOD_TREES; k++) {
        const dx = xz[2 * k]! - x;
        const dz = xz[2 * k + 1]! - z;
        if (dx * dx + dz * dz <= wood2 && treeStanding(world, local.idx[k]!)) near++;
      }
      if (near < WOOD_TREES || nearCamp(camps, x, z)) continue;
      const rot = Math.atan2(hall.x - x, hall.z - z);
      if (!this.roughOk(ctx, cv, x, z, Math.min(hw, hd))) continue;
      if (treeIn(local, x, z, hw, hd, rot)) continue;
      this.checks--;
      if (!checkPlacementOffFields(world, ctx.player, 'woodcutter', x, z, rot).ok) continue;
      s.spot.x = x;
      s.spot.z = z;
      s.spot.rot = rot;
      s.found = true;
      return s.spot;
    }
    return null;
  }

  /** A spot for a mine on deposit `dep` (map index `index`), or null while the search runs. */
  mine(ctx: EconCtx, cv: CityView, dep: Deposit, index: number): Spot | null {
    const hall = cv.hall;
    let s = this.mines.get(index);
    if (s === undefined) {
      s = new Search();
      this.mines.set(index, s);
    }
    if (s.found) return s.spot;
    if (!this.resume(ctx, s)) return null;
    const face = hall !== null ? Math.atan2(hall.x - dep.x, hall.z - dep.z) : 0;
    const world = ctx.world;
    while (this.checks > 0) {
      if (s.idx >= MINE_TRIES) {
        s.rest(ctx.time);
        return null;
      }
      const k = s.idx++;
      const p = k >> 1;
      const ring = Math.floor(p / MINE_ANGLES);
      const j = p % MINE_ANGLES;
      // Angles 0, +1, -1, +2, -2 ... steps from the hall's side.
      const step = j === 0 ? 0 : (j & 1) === 1 ? (j + 1) >> 1 : -(j >> 1);
      const a = face + (step * 2 * Math.PI) / MINE_ANGLES;
      const off = dep.radius + MINE_RINGS[ring]!;
      const x = dep.x + Math.sin(a) * off;
      const z = dep.z + Math.cos(a) * off;
      const rot = face + (k & 1) * (Math.PI / 2);
      if (world.territory.ownerAt(x, z) !== ctx.player) continue;
      this.checks--;
      if (!checkPlacementOffFields(world, ctx.player, 'mine', x, z, rot).ok) continue;
      s.spot.x = x;
      s.spot.z = z;
      s.spot.rot = rot;
      s.found = true;
      return s.spot;
    }
    return null;
  }

  /** A site for a new city's Town Hall, or null while the search runs (sites.ts). */
  hall(ctx: EconCtx): Spot | null {
    return this.sites.find(ctx, this);
  }

  /** A border fort spot that takes an explored rare site outside every territory, or null (reach.ts). */
  rareFort(ctx: EconCtx, rares: Rares): Spot | null {
    return this.reach.find(ctx, this, rares);
  }

  /** A border fort spot that brings the best city site past founding reach within it, or null (reach.ts StepReach). */
  stepFort(ctx: EconCtx): Spot | null {
    const t = this.sites.stepTarget();
    return t === null ? null : this.step.find(ctx, this, t.x, t.z);
  }

  /**
   * Check a found spot again right before building there (always allowed, off the search budget).
   * False when it went bad: the search moves on from where it was.
   */
  confirm(ctx: EconCtx, type: BuildingTypeId, spot: Spot, variant: string | null): boolean {
    if (checkPlacementOffFields(ctx.world, ctx.player, type, spot.x, spot.z, spot.rot, variant ?? undefined).ok) return true;
    this.drop(spot);
    return false;
  }

  /** The spot was used (or went bad): its search looks for the next one. */
  drop(spot: Spot): void {
    for (const s of this.rings.values()) if (s.spot === spot) s.found = false;
    for (const s of this.nears.values()) if (s.spot === spot) s.found = false;
    for (const s of this.forests.values()) if (s.spot === spot) s.found = false;
    for (const s of this.mines.values()) if (s.spot === spot) s.found = false;
    this.sites.drop(spot);
    this.reach.drop(spot);
    this.step.drop(spot);
  }

  /** True while the ring search for a city, type and wonder rests after finding no spot. */
  ringResting(cv: CityView, type: BuildingTypeId, variant: string | null): boolean {
    const s = this.rings.get(ringKey(cv.city.id, type, variant));
    return s !== undefined && s.retryAt >= 0;
  }

  /** Forget a city's searches (it was lost, or its land changed a lot). */
  forgetCity(city: number): void {
    for (const [key, s] of this.rings) if (Math.floor(key / 4096) === city) s.restart();
    this.forests.get(city)?.restart();
    this.trees.delete(city);
  }

  /** Start an exhausted search again once its rest is over. */
  private resume(ctx: EconCtx, s: Search): boolean {
    if (s.retryAt < 0) return true;
    if (ctx.time < s.retryAt) return false;
    s.restart();
    return true;
  }

  /** Cheap tests before checkPlacement: on the map, in the city's land, walkable, clear of fields, rare sites and buildings. */
  roughOk(ctx: EconCtx, cv: CityView, x: number, z: number, small: number): boolean {
    const world = ctx.world;
    const map = world.map;
    if (x < 8 || z < 8 || x > map.width - 8 || z > map.depth - 8) return false;
    if (world.territory.cityAt(x, z) !== cv.city.id) return false;
    const nav = map.nav;
    nav.mover = ctx.player;
    const ok = nav.isWalkable(x, z);
    nav.mover = -1;
    if (!ok) return false;
    const slots = cv.city.farmSlots;
    const fr = FIELD_HALF + small;
    for (let i = 0; i < slots.length; i++) {
      const sl = slots[i]!;
      const dx = sl.x - x;
      const dz = sl.z - z;
      if (dx * dx + dz * dz < fr * fr) return false;
    }
    const rares = raresOf(map);
    // The footprint's corners count too (about its half diagonal).
    const rr = RARE_RADIUS + small * 1.42 + 1;
    for (let i = 0; i < rares.length; i++) {
      const dx = rares[i]!.x - x;
      const dz = rares[i]!.z - z;
      if (dx * dx + dz * dz < rr * rr) return false;
    }
    // The ground round a Khmer temple is for its courtyards.
    if (ctx.view.nation === 'khmer') {
      const keep = COURT_AT + COURT_HALF + small;
      for (const t of ctx.view.temples) if ((t.x - x) ** 2 + (t.z - z) ** 2 < keep * keep) return false;
    }
    return !blocked(world.buildings, x, z, small);
  }

  /** Rebuild after the border grows or new woodland is planted. */
  private localTrees(world: World, cv: CityView): LocalTrees {
    const c = cv.city;
    const r = c.radius + WOOD_RADIUS + 4;
    let t = this.trees.get(c.id);
    const trees = world.map.trees;
    if (t !== undefined && t.total === trees.length && t.r >= r && t.x === c.x && t.z === c.z) return t;
    let n = 0;
    const r2 = r * r;
    for (let k = 0; k < trees.length; k++) {
      const dx = trees[k]!.x - c.x;
      const dz = trees[k]!.z - c.z;
      if (dx * dx + dz * dz <= r2) n++;
    }
    const xz = new Float32Array(n * 2);
    const idx = new Int32Array(n);
    let i = 0;
    for (let k = 0; k < trees.length; k++) {
      const tr = trees[k]!;
      const dx = tr.x - c.x;
      const dz = tr.z - c.z;
      if (dx * dx + dz * dz > r2) continue;
      idx[i >> 1] = k;
      xz[i++] = tr.x;
      xz[i++] = tr.z;
    }
    t = { x: c.x, z: c.z, r, xz, idx, n, total: trees.length };
    this.trees.set(c.id, t);
    return t;
  }
}

/** True when a trunk stands on or right next to the footprint. */
function treeIn(t: LocalTrees, x: number, z: number, hw: number, hd: number, rot: number): boolean {
  const xz = t.xz;
  const reach = Math.max(hw, hd) * 1.42 + TREE_PAD;
  for (let k = 0; k < t.n; k++) {
    const tx = xz[2 * k]!;
    const tz = xz[2 * k + 1]!;
    if (Math.abs(tx - x) > reach || Math.abs(tz - z) > reach) continue;
    if (pointInRect(tx, tz, x, z, hw, hd, rot, TREE_PAD)) return true;
  }
  return false;
}

/** True when an own woodcutter camp in `camps` (x, z pairs) stands within CAMP_SPREAD of (x, z). */
function nearCamp(camps: readonly number[], x: number, z: number): boolean {
  for (let k = 0; k < camps.length; k += 2) {
    const dx = camps[k]! - x;
    const dz = camps[k + 1]! - z;
    if (dx * dx + dz * dz < CAMP_SPREAD * CAMP_SPREAD) return true;
  }
  return false;
}

/** True when a building's inner circle overlaps the candidate's (surely in the way). */
function blocked(list: readonly Building[], x: number, z: number, small: number): boolean {
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    const r = Math.min(b.w, b.d) * 0.5 + small + TIGHT_CLEARANCE;
    const dx = b.x - x;
    const dz = b.z - z;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}
