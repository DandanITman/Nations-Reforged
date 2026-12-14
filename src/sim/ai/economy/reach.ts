// Growing the AI's land toward rare sites (docs/TECH.md section 31): a finished border fort pushes its
// owner's territory STANDALONE.borderTerritory around it, so one placed inside its land near the edge
// takes an explored rare site that lies just outside every territory. The search picks the nearest
// such site within a city's reach and tries spots on the line from the site toward the city (and a
// little to each side), cheap tests first and checkPlacement within the think's budget, a few per
// think. A site with no spot rests a while. New city sites near rare sites are sites.ts's part.
// Play-test round 13: StepReach puts a border fort toward a good city site just past founding reach.

import { BUILDINGS, FOUND_REACH } from '../../../data/buildings';
import { STANDALONE } from '../../../data/forts';
import { checkPlacementOffFields, cityRadiusOf } from '../../cities';
import type { EconCtx } from './ctx';
import { FORT_PUSH, fortGap, raresOf, SITE_OUTSIDE, type Rares } from './rares';
import type { Builder, Spot } from './spots';
import { RARE_FORT_BACK, RARE_FORT_INSET, RARE_FORT_REST, RARE_FORT_SIDE } from './tuning';
import type { CityView } from './view';

const TRIES = RARE_FORT_BACK.length * RARE_FORT_SIDE.length;
/** Half the border fort's smaller side (m), for the cheap tests. */
const HALF = Math.min(BUILDINGS.border_fort.w, BUILDINGS.border_fort.d) * 0.5;

export class RareReach {
  readonly spot: Spot = { x: 0, z: 0, rot: 0 };
  private found = false;
  /** Site (map.rares index) searched for, or -1; the next candidate to try. */
  private target = -1;
  private idx = 0;
  /** Per site: sim time until which it is not searched again. */
  private restUntil = new Float64Array(0);

  /** A border fort spot that takes an explored rare site outside every territory, or null (none, or still searching). */
  find(ctx: EconCtx, builder: Builder, rares: Rares): Spot | null {
    const sites = raresOf(ctx.world.map);
    if (this.restUntil.length !== sites.length) {
      this.restUntil = new Float64Array(sites.length);
      this.target = -1;
      this.found = false;
    }
    if (this.target >= 0 && rares.state[this.target] !== SITE_OUTSIDE) {
      this.target = -1;
      this.found = false;
    }
    if (this.found) return this.spot;
    if (rares.reachable === 0) return null;
    if (this.target < 0) {
      this.target = this.pick(ctx, rares);
      this.idx = 0;
      if (this.target < 0) return null;
    }
    const s = sites[this.target]!;
    const cv = this.cityFor(ctx, s.x, s.z);
    if (cv === null) {
      this.rest(ctx);
      return null;
    }
    const c = cv.city;
    const inner = cityRadiusOf(c) - RARE_FORT_INSET;
    const d = Math.max(1e-6, Math.hypot(c.x - s.x, c.z - s.z));
    const ux = (c.x - s.x) / d;
    const uz = (c.z - s.z) / d;
    const world = ctx.world;
    while (this.idx < TRIES && builder.checks > 0 && builder.scans > 0) {
      const k = this.idx++;
      const back = RARE_FORT_BACK[(k / RARE_FORT_SIDE.length) | 0]!;
      const side = RARE_FORT_SIDE[k % RARE_FORT_SIDE.length]!;
      const x = s.x + ux * back - uz * side;
      const z = s.z + uz * back + ux * side;
      builder.scans--;
      // Inside its own land (with room for the footprint), and near enough for the push to reach the site.
      if (Math.hypot(x - s.x, z - s.z) > FORT_PUSH || Math.hypot(x - c.x, z - c.z) > inner + 1e-6) continue;
      if (!builder.roughOk(ctx, cv, x, z, HALF)) continue;
      const rot = Math.atan2(s.x - x, s.z - z);
      builder.checks--;
      if (!checkPlacementOffFields(world, ctx.player, 'border_fort', x, z, rot).ok) continue;
      this.spot.x = x;
      this.spot.z = z;
      this.spot.rot = rot;
      this.found = true;
      return this.spot;
    }
    if (this.idx >= TRIES) this.rest(ctx);
    return null;
  }

  /** The spot was used or went bad: the next search looks again. */
  drop(spot: Spot): void {
    if (spot !== this.spot) return;
    this.found = false;
    this.target = -1;
  }

  /** The current site found no spot: leave it a while. */
  private rest(ctx: EconCtx): void {
    if (this.target >= 0) this.restUntil[this.target] = ctx.time + RARE_FORT_REST;
    this.target = -1;
    this.found = false;
  }

  /** The outside site a border fort can reach most easily (deepest in reach of an own city), or -1. */
  private pick(ctx: EconCtx, rares: Rares): number {
    const sites = raresOf(ctx.world.map);
    let best = -1;
    let bestGap = Infinity;
    for (let k = 0; k < sites.length; k++) {
      if (rares.state[k] !== SITE_OUTSIDE || ctx.time < this.restUntil[k]!) continue;
      const s = sites[k]!;
      const cv = this.cityFor(ctx, s.x, s.z);
      if (cv === null) continue;
      const gap = fortGap(cv.city, s.x, s.z);
      if (gap < bestGap) {
        bestGap = gap;
        best = k;
      }
    }
    return best;
  }

  /** The own city (finished hall, no bell) whose border fort can reach (x, z), the nearest edge first, or null. */
  private cityFor(ctx: EconCtx, x: number, z: number): CityView | null {
    const view = ctx.view;
    let best: CityView | null = null;
    let bestGap = Infinity;
    for (let i = 0; i < view.count; i++) {
      const cv = view.cities[i]!;
      const c = cv.city;
      if (cv.hall === null || cv.hall.state !== 'done' || c.bell) continue;
      const gap = fortGap(c, x, z);
      if (gap <= 0 && gap < bestGap) {
        bestGap = gap;
        best = cv;
      }
    }
    return best;
  }
}

/** Distances from a city site to try a stepping border fort at (m, its land then brings the site within FOUND_REACH), and side offsets. */
const STEP_REACH = STANDALONE.borderTerritory - 8 + FOUND_REACH;
const STEP_BACK: readonly number[] = [STEP_REACH, STEP_REACH - 8, STEP_REACH - 16, STEP_REACH - 24, STEP_REACH - 32, STEP_REACH - 40];
const STEP_SIDE: readonly number[] = [0, 8, -8, 16, -16];
const STEP_TRIES = STEP_BACK.length * STEP_SIDE.length;

/**
 * Play-test round 13 (Rise of Nations borders): a border fort that steps the AI's land toward a good city
 * site just past founding reach (CitySites.stepTarget). Spots on the line from the site toward the nearest
 * own city, inside that city's land, near enough for the fort's land to bring the site within FOUND_REACH;
 * cheap tests first and checkPlacement within the think's budget. A site with no spot rests a while.
 */
export class StepReach {
  readonly spot: Spot = { x: 0, z: 0, rot: 0 };
  private found = false;
  private tx = Number.NaN;
  private tz = Number.NaN;
  private idx = 0;
  private restUntil = -Infinity;

  /** A border fort spot toward the city site (tx, tz), or null (none, resting, or still searching). */
  find(ctx: EconCtx, builder: Builder, tx: number, tz: number): Spot | null {
    if (tx !== this.tx || tz !== this.tz) {
      this.tx = tx;
      this.tz = tz;
      this.idx = 0;
      this.found = false;
      this.restUntil = -Infinity;
    }
    if (this.found) return this.spot;
    if (ctx.time < this.restUntil) return null;
    const cv = nearestCity(ctx, tx, tz);
    if (cv === null) {
      this.restUntil = ctx.time + RARE_FORT_REST;
      return null;
    }
    const c = cv.city;
    const d = Math.max(1e-6, Math.hypot(c.x - tx, c.z - tz));
    const ux = (c.x - tx) / d;
    const uz = (c.z - tz) / d;
    const world = ctx.world;
    while (this.idx < STEP_TRIES && builder.checks > 0 && builder.scans > 0) {
      const k = this.idx++;
      const back = STEP_BACK[(k / STEP_SIDE.length) | 0]!;
      const side = STEP_SIDE[k % STEP_SIDE.length]!;
      const x = tx + ux * back - uz * side;
      const z = tz + uz * back + ux * side;
      builder.scans--;
      if (Math.hypot(x - tx, z - tz) > STEP_REACH) continue;
      if (!builder.roughOk(ctx, cv, x, z, HALF)) continue;
      const rot = Math.atan2(tx - x, tz - z);
      builder.checks--;
      if (!checkPlacementOffFields(world, ctx.player, 'border_fort', x, z, rot).ok) continue;
      this.spot.x = x;
      this.spot.z = z;
      this.spot.rot = rot;
      this.found = true;
      return this.spot;
    }
    if (this.idx >= STEP_TRIES) {
      this.idx = 0;
      this.restUntil = ctx.time + RARE_FORT_REST;
    }
    return null;
  }

  /** The spot was used or went bad: the next search looks again. */
  drop(spot: Spot): void {
    if (spot === this.spot) this.found = false;
  }
}

/** The own city (finished hall, no bell) nearest (x, z), or null. */
function nearestCity(ctx: EconCtx, x: number, z: number): CityView | null {
  const view = ctx.view;
  let best: CityView | null = null;
  let bestD = Infinity;
  for (let i = 0; i < view.count; i++) {
    const cv = view.cities[i]!;
    const c = cv.city;
    if (cv.hall === null || cv.hall.state !== 'done' || c.bell) continue;
    const d = Math.hypot(c.x - x, c.z - z);
    if (d < bestD) {
      bestD = d;
      best = cv;
    }
  }
  return best;
}
