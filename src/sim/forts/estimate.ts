// The Fortify estimate (docs/TECH.md section 31): price, wall length, towers and gates of a layout
// without making the plan. It cuts the same ring as the planner (the layout's base shape and terrain
// test, the gate and tower rules, walls between them) around an outline settled on the obstacle shapes
// and traced on a 1 to 2 m raster (rough.ts), and skips what is slow: the fine raster, wall pieces cut
// one by one, second tries, the seals and the flood. Within about 10 percent of the plan on generated
// maps; a finished plan gives the exact numbers.

import { GATE_WIDTH, RING_MARGIN, TOWER_SIZE, WALL_LIMIT, type FortLayout } from '../../data/forts';
import type { Cost } from '../../data/resources';
import type { City } from '../types';
import type { World } from '../World';
import { cityGeo, compactPalace, makeCtx, ringOpts, type CityGeo, type P2 } from './citygeo';
import { isPalace, styleOf } from './common';
import type { FortPlan } from './index';
import {
  cataractOpts,
  cataractShape,
  ridgeCut,
  ridgeOpts,
  innerLine,
  keepSpots,
  keepTowerArc,
  plainOpts,
  plainShape,
  ridgeAt,
  ridgeFrame,
  ridgeRun,
  spurLine,
  spurRoots,
  spursAt,
  squareFits,
  teikakuShape,
} from './layouts';
import { samplePolyline, wrapArc } from './line';
import { gatherObstacles, type Obstacles } from './obstacles';
import { hasPieces, piecesPrice, planSignature } from './plan';
import { roughOutline } from './rough';
import { regionOutline } from './raster';
import { measureOpen, measureRing, type Ctx, type RingMeasure, type RingOpts } from './ring';
import { fortsOf } from './state';
import { CLEAR, GATE_DEPTH_MIN } from './tuning';
import { runAll, type Work } from './work';

/** What a Fortify estimate (or a finished plan) says a ring costs and holds. */
export interface FortEstimate {
  /** Art era of the style it uses. */
  era: number;
  cost: Cost;
  /** Worker-seconds. */
  buildTime: number;
  /** Meters of new wall (free wall on cliffs and deep water not counted). */
  wallLength: number;
  towers: number;
  gates: number;
}

/** Cells the estimate's outline raster aims at (its cell size is 1 to 2 m). */
const EST_CELLS = 5000;
/** Obstacles this far past a ring's base shape can bend it: the planner's raster reach (m). */
const EST_REACH = 48;

const NO_OBSTACLES: Obstacles = { rx: [], rz: [], rhw: [], rhd: [], rrot: [], rpad: [], rsoft: [], cx: [], cz: [], cr: [], cpad: [] };

/** The exact numbers of a finished plan. */
export const estimateOf = (plan: FortPlan): FortEstimate => ({
  era: plan.era,
  cost: plan.cost,
  buildTime: plan.buildTime,
  wallLength: plan.wallLength,
  towers: plan.towers,
  gates: plan.gates,
});

/**
 * The estimate for a city and layout: a finished plan's numbers when there is one, else the estimate
 * (cached until the city changes). Null when no ring stands there: the city is in ruins, a special's
 * terrain test fails, a finished plan found no ring, or the estimate found none.
 */
export function estimateFor(world: World, city: City, layout: FortLayout): FortEstimate | null {
  return estimateEntry(world, city, layout).est;
}

/**
 * The estimate with how sure a missing ring is: `final` when the planner itself would find none (a
 * finished plan, a city in ruins, a special's terrain test: the planner runs the same test).
 */
export function estimateEntry(world: World, city: City, layout: FortLayout, sig = planSignature(world, city)): { est: FortEstimate | null; final: boolean } {
  const st = fortsOf(world);
  const key = `${city.id}:${layout}`;
  const plan = st.plans.get(key);
  if (plan !== undefined && plan.sig === sig && !plan.capped) return { est: plan.plan === null ? null : estimateOf(plan.plan), final: true };
  let hit = st.estimates.get(key);
  if (hit === undefined || hit.sig !== sig) {
    const t = estimateNow(world, city, layout);
    hit = { sig, est: t === TERRAIN ? null : t, final: t === TERRAIN };
    st.estimates.set(key, hit);
  }
  return hit;
}

/** estimateNow's answer when a special's terrain test fails (or the city is in ruins): no ring, for sure. */
export const TERRAIN = 'terrain';

/** Totals of the lines of a ring. */
interface Tally {
  wall: number;
  towers: number;
  gates: number;
}

/** Work the estimate's open lines use: done at once. */
function* done<T>(v: T): Work<T> {
  return v;
}

/** Estimate a layout now (no cache): null when the estimate finds no ring, TERRAIN when there surely is none. */
export function estimateNow(world: World, city: City, layout: FortLayout): FortEstimate | null | typeof TERRAIN {
  if (city.ruined || world.playerStates[city.owner] === undefined) return TERRAIN;
  const geo = cityGeo(world, city);
  const { era, style } = styleOf(world, city.owner);
  const ctx: Ctx = {
    world,
    map: world.map,
    owner: city.owner,
    city,
    style,
    era,
    tower: TOWER_SIZE[era] ?? 5,
    gateW: GATE_WIDTH,
    gateD: Math.max(GATE_DEPTH_MIN, style.wallThickness + 1),
    thick: style.wallThickness,
    o: NO_OBSTACLES,
    lite: true,
  };
  const palace = isPalace(world,city,layout);
  const built = palace && hasPieces(world,city.id);
  let t = built || (palace && compactPalace(geo)) ? null : tally(world, ctx, geo, layout);
  if (palace && !built && (!t || t === TERRAIN || t.wall > WALL_LIMIT[city.level]!)) {
    t = tally(world,ctx,geo,'tight');
  }
  if (palace && (!t || t === TERRAIN || t.wall > WALL_LIMIT[city.level]!)) t = {wall:0,towers:0,gates:0};
  if (t === null || t === TERRAIN) return t;
  const price = piecesPrice(style, t.wall, t.towers, t.gates, layout, palace);
  return { era, cost: price.cost, buildTime: price.buildTime, wallLength: Math.round(t.wall * 10) / 10, towers: t.towers, gates: t.gates };
}

/**
 * The outline a ring around `poly` follows (negative order): settled on the obstacle shapes and traced
 * on a raster of 1 to 2 m cells (about EST_CELLS of them). Null where the planner's would be. The
 * obstacles near it become ctx.o, so towers and gates keep clear of them as the planner's do.
 */
function outlineOf(world: World, ctx: Ctx, geo: CityGeo, poly: readonly number[], mode: 'carve' | 'add', overSlots = false): number[] | null {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < poly.length; i += 2) {
    x0 = Math.min(x0, poly[i]!);
    x1 = Math.max(x1, poly[i]!);
    z0 = Math.min(z0, poly[i + 1]!);
    z1 = Math.max(z1, poly[i + 1]!);
  }
  const o = gatherObstacles(world, geo.city, x0, z0, x1, z1, EST_REACH);
  ctx.o = o;
  const res = Math.max(1, Math.min(2, Math.sqrt(((x1 - x0 + 20) * (z1 - z0 + 20)) / EST_CELLS)));
  return roughOutline(
    o,
    { poly, hull: geo.hull, grow: ctx.thick * 0.5, coreGrow: ctx.thick * 0.5 + CLEAR, mode, overSlots, seed: geo.door },
    res,
  );
}

/** Measure a closed ring of a base kind around `poly` (its outline traced now unless given). */
function ring(
  world: World,
  ctx: Ctx,
  geo: CityGeo,
  poly: readonly number[],
  base: 'tight' | 'roomy',
  first: P2[] = [],
  corners: P2[] = [],
  outline?: number[] | null,
  opts?: RingOpts,
): RingMeasure | null {
  const op = opts ?? ringOpts(world, ctx, geo, base, first, corners);
  const out = outline !== undefined ? outline : outlineOf(world, ctx, geo, poly, op.mode);
  return out === null ? null : measureRing(ctx, out, poly, op);
}

const ofRing = (m: RingMeasure): Tally => ({ wall: m.wall, towers: m.towers, gates: m.gates.length });

/** Add an open line's pieces. */
function add(t: Tally, m: { wall: number; towers: number; gates: number }): void {
  t.wall += m.wall;
  t.towers += m.towers;
  t.gates += m.gates;
}

/** Gate spans of a measured ring (as the planner's spans: a in [0, length), b = a + width). */
function gateSpans(ctx: Ctx, m: RingMeasure): { a: number; b: number }[] {
  const h = ctx.gateW * 0.5;
  return m.gates.map((g) => {
    const a = wrapArc(m.line, g - h);
    return { a, b: a + 2 * h };
  });
}

/** The pieces of a layout's lines, or null when it finds no ring (TERRAIN when a special's terrain test fails). */
function tally(world: World, ctx: Ctx, geo: CityGeo, layout: FortLayout): Tally | null | typeof TERRAIN {
  const end = ctx.tower * 0.5 + 2;
  switch (layout) {
    case 'squareFort': {
      // The square is already the exact outline. Keep its ground samples identical to the plan.
      const square = makeCtx(world, geo);
      for (const fit of squareFits(square, geo)) {
        if (!fit) continue;
        const m = measureRing(square, fit.poly, fit.poly, fit.op);
        if (m) return ofRing(m);
      }
      return null;
    }
    case 'tight':
    case 'roomy': {
      // The base shape bent to the ground, as the planner's (round 16).
      const fit = plainShape(world, geo, RING_MARGIN[layout]);
      const m = ring(world, ctx, geo, fit.shape.flat, layout, [], [], undefined, plainOpts(world, ctx, geo, layout, fit));
      return m === null ? null : ofRing(m);
    }
    case 'teikaku': {
      const shape = teikakuShape(world, geo);
      if (shape === null) return TERRAIN;
      const m = ring(world, ctx, geo, shape.flat, 'roomy', [], shape.corners);
      return m === null ? null : ofRing(m);
    }
    case 'renkaku': {
      const f = ridgeFrame(world, geo);
      for (const count of f.raised ? [2] : [3, 2]) {
        const run = ridgeRun(f, count);
        if (run === null) continue;
        const poly = [ridgeAt(f, run.b0, f.p0), ridgeAt(f, run.b1, f.p0), ridgeAt(f, run.b1, f.p1), ridgeAt(f, run.b0, f.p1)].flatMap((v) => [v.x, v.z]);
        // Obstacles round the box, then the cross walls where they fit (as the planner shifts them).
        // A raised yard has only one cross wall. Use the planner's exact outline so a narrow
        // gap around a mine or a shoreline cannot change the price by an entire yard.
        if (f.raised) ctx = makeCtx(world, geo);
        const outline = f.raised
          ? regionOutline(ctx.o, { poly, hull: geo.hull, grow: ctx.thick * 0.5, coreGrow: ctx.thick * 0.5 + CLEAR, mode: 'carve', overSlots: true, seed: geo.door })
          : outlineOf(world, ctx, geo, poly, 'carve', true);
        const cuts: number[] = [];
        for (let k = 1; k < count; k++) {
          const { ideal, room } = ridgeCut(f, run, count, k);
          // At most one cut per k, as the planner (a cut that fits nowhere is left out).
          let found = false;
          for (let d = 0; d <= room && !found; d += 2) {
            for (const sign of d === 0 ? [1] : [1, -1]) {
              const c = ideal + d * sign;
              const a = ridgeAt(f, c, f.p0);
              const b = ridgeAt(f, c, f.p1);
              if (measureOpen(ctx, samplePolyline([a.x, a.z, b.x, b.z]), { gate: true, endMargin: end }) === null) continue;
              cuts.push(c);
              found = true;
              break;
            }
          }
        }
        if (cuts.length === 0) continue;
        const junctions: P2[] = [];
        for (const c of cuts) junctions.push(ridgeAt(f, c, f.p0), ridgeAt(f, c, f.p1));
        const opts = ridgeOpts(world, ctx, geo, f, junctions);
        const m = ring(world, ctx, geo, poly, 'tight', [], junctions, outline, opts);
        if (m === null) continue;
        const t = ofRing(m);
        let cross = 0;
        for (const c of cuts) {
          const pts = innerLine(m.line, [ridgeAt(f, c, f.p0), ridgeAt(f, c, f.p1)]);
          const w = measureOpen(ctx, samplePolyline(pts), { gate: true, endMargin: end });
          if (w === null) continue;
          add(t, w);
          cross++;
        }
        if (cross > 0) return t;
      }
      return null;
    }
    case 'cataract': {
      const shape = cataractShape(world, geo);
      if (shape === null) return TERRAIN;
      const opts = cataractOpts(world, ctx, geo, shape);
      const m = ring(world, ctx, geo, shape.flat, 'tight', [shape.toWater], [], undefined, opts);
      if (m === null) return null;
      const t = ofRing(m);
      const spans = gateSpans(ctx, m);
      const roots = spurRoots(m.line, spans, geo.c, shape.toWater, shape.water);
      const spurs = runAll(
        spursAt(m.line, roots, spans, (s) => {
          const pts = spurLine(ctx.map, m.line, s);
          return done(pts === null ? null : measureOpen(ctx, samplePolyline(pts), { gate: false }));
        }),
      );
      if (spurs.length === 0) return null;
      for (const sp of spurs) add(t, sp);
      return t;
    }
    case 'castleTown': {
      const fit = plainShape(world, geo, RING_MARGIN.roomy);
      const spots = keepSpots(geo, fit.poly, fit.shape);
      // Every spot rings the same shape: trace it once.
      const outline = spots.length > 0 ? outlineOf(world, ctx, geo, fit.shape.flat, 'add') : [];
      for (const spot of spots) {
        const m = ring(world, ctx, geo, fit.shape.flat, 'roomy', [], [], outline, plainOpts(world, ctx, geo, 'roomy', fit, [spot.A, spot.B]));
        if (m === null) return null;
        const pts = innerLine(m.line, [spot.A, spot.Q, spot.B]);
        const keep = measureOpen(ctx, samplePolyline(pts), { gate: true, towers: [keepTowerArc(m.line, spot)], endMargin: end });
        if (keep === null) continue;
        const t = ofRing(m);
        add(t, keep);
        return t;
      }
      return null;
    }
  }
  return null;
}
