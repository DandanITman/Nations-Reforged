// New city sites (docs/TECH.md sections 25.4 and 31): a coarse grid over the map is scored a slice per
// think (flat open ground, forest and deposits near, explored rare sites no one holds inside its first
// territory, a fair way from home, away from enemies the AI has seen, clear of every city it knows by
// CITY_MIN_SPACING), then the best few are tried with
// checkPlacement, one or two per think. The AI knows the land itself; other players only through
// world.vision (their seen Town Halls and forts). Play-test round 13 (Rise of Nations borders): only
// sites in its own land or at most FOUND_REACH past its edge are kept (the founding rule); the best site
// a little farther out (up to SITE_STEP_GAP more) is kept apart as the target a border fort steps toward
// when no site in reach is left (builds.ts, reach.ts StepReach).

import { CITY_MIN_SPACING, FOUND_REACH } from '../../../data/buildings';
import { isImperial, PLAZA_MIN, PLAZA_REACH } from '../../cities/urban';
import { checkPlacementOffFields, hostile, mineDepositAt } from '../../cities';
import { heightAt } from '../../map/heightfield';
import type { MapData } from '../../map/types';
import type { EconCtx } from './ctx';
import { raresOf } from './rares';
import type { Builder, Spot } from './spots';
import {
  RARE_CITY_BONUS,
  RARE_CITY_R,
  RARE_HALL_CLEAR,
  SITE_DANGER,
  SITE_EDGE,
  SITE_FAR,
  SITE_GRID,
  SITE_HOME,
  SITE_KEEP,
  SITE_RESCAN,
  SITE_SCANS_PER_THINK,
  SITE_STEP_GAP,
} from './tuning';

interface Candidate {
  x: number;
  z: number;
  score: number;
}

/** Trees per 16 m cell of a map (shared by every AI on it). */
interface TreeGrid {
  cols: number;
  rows: number;
  counts: Uint16Array;
}

const TREE_CELL = 16;
const treeGrids = new WeakMap<MapData, TreeGrid>();

function treeGridOf(map: MapData): TreeGrid {
  let g = treeGrids.get(map);
  if (g !== undefined) return g;
  const cols = Math.ceil(map.width / TREE_CELL);
  const rows = Math.ceil(map.depth / TREE_CELL);
  const counts = new Uint16Array(cols * rows);
  for (const t of map.trees) {
    const cx = Math.min(cols - 1, Math.max(0, Math.floor(t.x / TREE_CELL)));
    const cz = Math.min(rows - 1, Math.max(0, Math.floor(t.z / TREE_CELL)));
    if (counts[cz * cols + cx]! < 65535) counts[cz * cols + cx]!++;
  }
  g = { cols, rows, counts };
  treeGrids.set(map, g);
  return g;
}

/** Ring sample directions (8 around). */
const DIR_X = [0, 0.7071, 1, 0.7071, 0, -0.7071, -1, -0.7071];
const DIR_Z = [1, 0.7071, 0, -0.7071, -1, -0.7071, 0, 0.7071];
/** Verification offsets around a candidate (m). */
const TRY_X = [0, 8, -8, 0, 0];
const TRY_Z = [0, 0, 0, 8, -8];
/**
 * Most rise and fall (m) within 20 m of a site. Play-test round 13: 10 (was 6), since the founding rule leaves a
 * narrow band to choose from; flatter sites still score higher.
 */
const SITE_SLOPE = 10;

export class CitySites {
  readonly spot: Spot = { x: 0, z: 0, rot: 0 };
  private found = false;
  /** Next grid cell to score, or -1 when no scan runs. */
  private cursor = -1;
  private nextScanAt = 0;
  private cols = 0;
  private rows = 0;
  /** Best candidates of the last scan, best first; `tried` of them were checked. */
  private readonly best: Candidate[] = [];
  private tried = 0;
  /** Known cities (x, z pairs) and seen enemy strongholds (x, z pairs) at the scan start. */
  private cities = new Float64Array(16);
  private cityN = 0;
  private danger = new Float64Array(16);
  private dangerN = 0;
  /** Deposits with a mine at the scan start (by map index). */
  private mined = new Uint8Array(0);
  private homeX = 0;
  private homeZ = 0;
  /** Best site of the scan past founding reach that a border fort could bring in (stepScore -Infinity: none). */
  private readonly step = { x: 0, z: 0 };
  private stepScore = -Infinity;

  /** A Town Hall site for a new city, or null while the search runs. */
  find(ctx: EconCtx, builder: Builder): Spot | null {
    if (this.found) return this.spot;
    const home = ctx.view.capital?.city;
    if (home === undefined) return null;
    if (this.cursor < 0 && this.tried >= this.best.length) {
      if (ctx.time < this.nextScanAt) return null;
      this.startScan(ctx, home.x, home.z);
    }
    if (this.cursor >= 0) {
      this.scanSlice(ctx);
      if (this.cursor >= 0) return null;
      this.nextScanAt = ctx.time + SITE_RESCAN;
    }
    this.verify(ctx, builder);
    return this.found ? this.spot : null;
  }

  /** The spot was used or went bad: the next best candidate is tried. */
  drop(spot: Spot): void {
    if (spot === this.spot) this.found = false;
  }

  /**
   * The best site past founding reach (by at most SITE_STEP_GAP) of the last scan, once every site in
   * reach was tried and none passed; null otherwise. A border fort toward it brings it in (StepReach).
   */
  stepTarget(): { x: number; z: number } | null {
    if (this.found || this.cursor >= 0 || this.tried < this.best.length || this.stepScore === -Infinity) return null;
    return this.step;
  }

  /** Forget the scan (a city was founded or lost): the next search scans again. */
  reset(): void {
    this.found = false;
    this.cursor = -1;
    this.best.length = 0;
    this.tried = 0;
    this.nextScanAt = 0;
    this.stepScore = -Infinity;
  }

  private startScan(ctx: EconCtx, hx: number, hz: number): void {
    const world = ctx.world;
    const p = ctx.player;
    this.homeX = hx;
    this.homeZ = hz;
    this.cols = Math.floor((world.map.width - 2 * SITE_EDGE) / SITE_GRID) + 1;
    this.rows = Math.floor((world.map.depth - 2 * SITE_EDGE) / SITE_GRID) + 1;
    this.cursor = 0;
    this.best.length = 0;
    this.tried = 0;
    this.stepScore = -Infinity;
    this.cityN = 0;
    this.dangerN = 0;
    for (const c of world.cities) {
      if (c.owner === p && !c.ruined) this.addCity(c.x, c.z);
    }
    for (const b of world.buildings) {
      if (b.owner === p) {
        if (b.type === 'town_hall' && b.state === 'site') this.addCity(b.x, b.z);
        continue;
      }
      if (b.type !== 'town_hall' && b.type !== 'border_fort' && b.type !== 'river_fort' && b.type !== 'siege_fort') continue;
      if (b.state === 'razed' || !world.vision.buildingSeen(p, b)) continue;
      if (b.type === 'town_hall') this.addCity(b.x, b.z);
      if (hostile(world, p, b.owner)) this.addDanger(b.x, b.z);
    }
    const deps = world.map.deposits;
    if (this.mined.length !== deps.length) this.mined = new Uint8Array(deps.length);
    this.mined.fill(0);
    for (const b of world.buildings) {
      if (b.type !== 'mine' || b.state === 'razed') continue;
      if (b.owner !== p && !world.vision.buildingSeen(p, b)) continue;
      const d = mineDepositAt(world.map, b.x, b.z);
      if (d !== null) {
        const i = deps.indexOf(d);
        if (i >= 0) this.mined[i] = 1;
      }
    }
  }

  private addCity(x: number, z: number): void {
    if (this.cityN * 2 + 2 > this.cities.length) {
      const next = new Float64Array(this.cities.length * 2);
      next.set(this.cities);
      this.cities = next;
    }
    this.cities[this.cityN * 2] = x;
    this.cities[this.cityN * 2 + 1] = z;
    this.cityN++;
  }

  private addDanger(x: number, z: number): void {
    if (this.dangerN * 2 + 2 > this.danger.length) {
      const next = new Float64Array(this.danger.length * 2);
      next.set(this.danger);
      this.danger = next;
    }
    this.danger[this.dangerN * 2] = x;
    this.danger[this.dangerN * 2 + 1] = z;
    this.dangerN++;
  }

  /** Score the next slice of the grid. */
  private scanSlice(ctx: EconCtx): void {
    const total = this.cols * this.rows;
    const territory = ctx.world.territory;
    // A player with no land founds anywhere (the founding rule, sim/cities foundingInReach).
    const free = territory.landOf(ctx.player) === 0;
    let n = SITE_SCANS_PER_THINK;
    while (n-- > 0 && this.cursor < total) {
      const i = this.cursor++;
      const x = SITE_EDGE + (i % this.cols) * SITE_GRID;
      const z = SITE_EDGE + Math.floor(i / this.cols) * SITE_GRID;
      // Too far from home for score anyway: skip the gap search (most of the map).
      const hx = x - this.homeX;
      const hz = z - this.homeZ;
      if (hx * hx + hz * hz > SITE_FAR * SITE_FAR) continue;
      const gap = free ? 0 : territory.gapTo(ctx.player, x, z, FOUND_REACH + SITE_STEP_GAP);
      if (gap === Infinity) continue;
      const s = this.score(ctx, x, z);
      if (s === -Infinity) continue;
      if (gap <= FOUND_REACH) this.keep(x, z, s);
      else if (s > this.stepScore) {
        this.stepScore = s;
        this.step.x = x;
        this.step.z = z;
      }
    }
    if (this.cursor >= total) this.cursor = -1;
  }

  /** Keep (x, z) among the best SITE_KEEP candidates (sorted best first). */
  private keep(x: number, z: number, score: number): void {
    const best = this.best;
    if (best.length >= SITE_KEEP && score <= best[best.length - 1]!.score) return;
    let c: Candidate;
    if (best.length >= SITE_KEEP) c = best.pop()!;
    else c = { x: 0, z: 0, score: 0 };
    c.x = x;
    c.z = z;
    c.score = score;
    let k = best.length;
    best.push(c);
    while (k > 0 && best[k - 1]!.score < score) {
      best[k] = best[k - 1]!;
      k--;
    }
    best[k] = c;
  }

  /** How good a city at (x, z) would be, or -Infinity when it cannot or should not go there. */
  private score(ctx: EconCtx, x: number, z: number): number {
    const world = ctx.world;
    const map = world.map;
    const p = ctx.player;
    // Others' land counts where the player has looked. Own land is fine past CITY_MIN_SPACING (round 13).
    const owner = world.territory.ownerAt(x, z);
    if (owner !== -1 && owner !== p && world.vision.explored(p, x, z)) return -Infinity;
    const plaza = isImperial(world, p);
    const space = (plaza ? PLAZA_MIN : CITY_MIN_SPACING) + 4;
    if (plaza && !world.cities.some(c => !c.ruined && c.owner === p &&
      (c.x - x) ** 2 + (c.z - z) ** 2 <= PLAZA_REACH ** 2)) return -Infinity;
    for (let k = 0; k < this.cityN; k++) {
      const dx = this.cities[2 * k]! - x;
      const dz = this.cities[2 * k + 1]! - z;
      if (dx * dx + dz * dz < space * space) return -Infinity;
    }
    const home = Math.hypot(x - this.homeX, z - this.homeZ);
    if (home > SITE_FAR) return -Infinity;
    // Dry, gentle ground for the hall and its fields.
    const h0 = heightAt(map, x, z);
    if (h0 < map.waterLevel + 1) return -Infinity;
    let lo = h0;
    let hi = h0;
    for (let k = 0; k < 8; k++) {
      const h = heightAt(map, x + DIR_X[k]! * 20, z + DIR_Z[k]! * 20);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    if (hi - lo > SITE_SLOPE || lo < map.waterLevel + 0.3) return -Infinity;
    const nav = map.nav;
    nav.mover = p;
    let open = nav.isWalkable(x, z) ? 1 : 0;
    if (open === 1) {
      for (let k = 0; k < 8; k++) {
        if (nav.isWalkable(x + DIR_X[k]! * 18, z + DIR_Z[k]! * 18)) open++;
        if (nav.isWalkable(x + DIR_X[k]! * 36, z + DIR_Z[k]! * 36)) open++;
      }
    }
    nav.mover = -1;
    if (open < 12) return -Infinity;
    let score = open * 2 - (hi - lo) * 3;
    // Forest near (for a woodcutter camp).
    const g = treeGridOf(map);
    const cx = Math.floor(x / TREE_CELL);
    const cz = Math.floor(z / TREE_CELL);
    let trees = 0;
    for (let j = Math.max(0, cz - 3); j <= Math.min(g.rows - 1, cz + 3); j++) {
      for (let i = Math.max(0, cx - 3); i <= Math.min(g.cols - 1, cx + 3); i++) trees += g.counts[j * g.cols + i]!;
    }
    score += trees >= 8 ? 12 + Math.min(trees, 40) * 0.3 : trees;
    // Free deposits near (gold above all: wealth).
    const deps = map.deposits;
    for (let k = 0; k < deps.length; k++) {
      const d = deps[k]!;
      if (d.kind === 'oil' || this.mined[k] === 1) continue;
      const dx = d.x - x;
      const dz = d.z - z;
      if (dx * dx + dz * dz > 60 * 60) continue;
      score += d.kind === 'gold' ? 60 : 14;
    }
    // Rare sites it has explored that no one's land holds yet, inside the new city's first territory
    // (GDD 6.3: a merchant's steady wealth). The hall keeps clear of every site.
    const rares = raresOf(map);
    for (let k = 0; k < rares.length; k++) {
      const r = rares[k]!;
      const dx = r.x - x;
      const dz = r.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < RARE_HALL_CLEAR * RARE_HALL_CLEAR) return -Infinity;
      if (d2 > RARE_CITY_R * RARE_CITY_R || !world.vision.explored(p, r.x, r.z)) continue;
      if (world.territory.ownerAt(r.x, r.z) === -1) score += RARE_CITY_BONUS;
    }
    // A fair way from home, away from enemies seen.
    score -= Math.abs(home - SITE_HOME) * 0.12;
    for (let k = 0; k < this.dangerN; k++) {
      const d = Math.hypot(this.danger[2 * k]! - x, this.danger[2 * k + 1]! - z);
      if (d < SITE_DANGER) score -= (SITE_DANGER - d) * 0.25;
    }
    if (!world.vision.explored(p, x, z)) score -= 20;
    return score;
  }

  /** Try the best candidates with checkPlacement, a few positions each, within the think's budget. */
  private verify(ctx: EconCtx, builder: Builder): void {
    const world = ctx.world;
    const map = world.map;
    while (this.tried < this.best.length && builder.checks > 0) {
      const c = this.best[this.tried]!;
      for (let k = 0; k < TRY_X.length; k++) {
        const x = c.x + TRY_X[k]!;
        const z = c.z + TRY_Z[k]!;
        const rot = Math.atan2(map.width / 2 - x, map.depth / 2 - z);
        builder.checks--;
        if (checkPlacementOffFields(world, ctx.player, 'town_hall', x, z, rot).ok) {
          this.spot.x = x;
          this.spot.z = z;
          this.spot.rot = rot;
          this.found = true;
          this.tried++;
          return;
        }
      }
      this.tried++;
    }
  }
}
