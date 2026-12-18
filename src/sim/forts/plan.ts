// The Fortify planner (docs/TECH.md section 23.3, GDD 8.2 to 8.6): the ring a layout puts around a
// city, bent to the terrain and around everything in its way, with its gates, towers and price. The
// layouts live in layouts.ts; this file checks a plan's ways in and out, prices it and caches it.
// Plans are work in chunks (TECH 31): made at once (planFor) or in time slices of at most a few ms
// (planStep, and the forts tick for plans a menu or an AI asked for), with the same result either way.

import { BUILDINGS } from '../../data/buildings';
import { isImperial } from '../cities/urban';
import { RENKAKU_PALACE, SQUARE_FORT, WALL_LIMIT, type FortLayout } from '../../data/forts';
import type { Cost } from '../../data/resources';
import type { City } from '../types';
import type { World } from '../World';
import { cityGeo, compactPalace, makeCtx, unit, type CityGeo, type P2 } from './citygeo';
import { addCost, assignTowerWeapon, isPalace, roundCost, styleOf } from './common';
import { floodPlanWork } from './flood';
import type { FortPlan } from './index';
import { buildLayoutWork, PULL_IN } from './layouts';
import { foundation } from './earthwork';
import { WHY_CUT_OFF, WHY_NO_WAY_OUT, type Ctx, type Draft } from './ring';
import { fortsOf, type FortState, type PlanEntry, type PlanJob } from './state';
import { PIECE_METERS, PLAN_REACH } from './tuning';
import { wallMs, type Work } from './work';

/** Plans keep their drafts (pieces with seal cells) for placing. */
const draftsByPlan = new WeakMap<FortPlan, Draft[]>();

/**
 * A plan taking more steps than this is given up as capped (the order is refused with "Planning the
 * walls, try again"). Ordinary plans take a few dozen to a few hundred steps; the cap only keeps a
 * runaway plan from holding up a tick. It counts steps, not time, so it caps the same plan the same
 * way in a game and in its replay.
 */
export const PLAN_MAX_STEPS = 20_000;
let stepCap = PLAN_MAX_STEPS;

/** Change the step cap (tests of the capped path); returns the old one. Plans already cached keep their answer. */
export function setPlanStepCap(steps: number): number {
  const old = stepCap;
  stepCap = steps;
  return old;
}

/** Default slice for planStep (ms). */
export const PLAN_SLICE_MS = 2;
/** Sim seconds a plan asked for keeps being made by the forts tick, and how long an unwanted one is kept. */
const WANT_TIME = 10;
const KEEP_TIME = 60;
/** Ticks between looks for counted plans nobody asks for any more. */
const SWEEP_TICKS = 20;
/** Plans in the making at most (the least wanted goes first). */
const JOB_LIMIT = 8;
/**
 * A slice stops when its next step would likely pass SLICE_FILL of the budget: the next step is guessed
 * SLICE_GUESS times the longest so far in the slice, and at least MIN_STEP_MS (ms).
 */
const MIN_STEP_MS = 0.05;
const SLICE_GUESS = 1.25;
const SLICE_FILL = 0.9;

/** The drafts of a plan made here (pieces with their seal cells), or null. */
export function planDrafts(plan: FortPlan): Draft[] | null {
  return draftsByPlan.get(plan) ?? null;
}

/** Price and worker-seconds of a set of pieces in a style (TECH 23.3: towers and gates count as 12 m). */
export function piecesPrice(style: Ctx['style'], wall: number, towers: number, gates: number, layout?: FortLayout, palace = false): { cost: Cost; buildTime: number } {
  const meters = wall + PIECE_METERS * (towers + gates);
  if (palace) {
    const { cost, walls } = RENKAKU_PALACE;
    return { cost: meters ? addCost(cost, walls.cost) : {...cost}, buildTime: walls.buildPerMeter * meters };
  }
  if (layout === 'squareFort') return { cost: { ...SQUARE_FORT.cost }, buildTime: SQUARE_FORT.buildPerMeter * meters };
  let cost = addCost({}, style.costPerMeter, wall);
  cost = addCost(cost, style.towerCost, towers);
  cost = addCost(cost, style.gateCost, gates);
  return { cost: roundCost(cost), buildTime: style.buildPerMeter * meters };
}

/**
 * Plan a layout: build its lines, then flood the ground around them to make sure the inside reaches
 * the outside through the gates, every inner enclosure is reachable and every gate leads somewhere.
 * A ring gate that leads nowhere is banned and the ring planned again. Round 16: a ring that finds no
 * room is pulled in (PULL_IN) and planned again before it is given up; why it failed is kept.
 */
function* planWork(world: World, cityId: number, layout: FortLayout, out: { why: string }): Work<FortPlan | null> {
  const city = world.getCity(cityId);
  if (city === undefined || city.ruined || world.playerStates[city.owner] === undefined) return null;
  const geo = cityGeo(world, city);
  const ctx = makeCtx(world, geo);
  const palace = isPalace(world,city,layout);
  if (palace && hasPieces(world,cityId)) return assemble(ctx,city,layout,[]);
  try {
    for (const scale of palace && compactPalace(geo) ? [] : PULL_IN[layout]) {
      const plan = yield* planTries(world, city, ctx, geo, layout, scale);
      if (plan !== null && (!palace || plan.wallLength <= WALL_LIMIT[city.level]!)) return plan;
      // A special whose land does not fit says so at once (its terrain test leaves no reason).
      if (ctx.why === undefined) break;
    }
    // A developed capital need not clear its streets for a ridge. Try a close
    // perimeter, or leave the terrain alone and upgrade just the keep.
    if (palace) {
      for (const scale of PULL_IN.tight) {
        const plan = yield* planTries(world,city,ctx,geo,layout,scale,'tight');
        if (plan && plan.wallLength <= WALL_LIMIT[city.level]!) return plan;
      }
      return assemble(ctx,city,layout,[]);
    }
    return null;
  } finally {
    out.why = ctx.why ?? '';
  }
}

/** planWork's tries: a ring gate that leads nowhere is banned and the ring planned again. */
function* planTries(world: World, city: City, ctx: Ctx, geo: CityGeo, layout: FortLayout, scale: number, shape = layout): Work<FortPlan | null> {
  yield 'plan:city';
  const banned: P2[] = [];
  const center = layout === 'squareFort' ? geo.th : geo.c;
  for (let attempt = 0; attempt < 4; attempt++) {
    const lay = yield* buildLayoutWork(world, ctx, geo, shape, banned, scale);
    if (lay === null) return null;
    const ringDrafts = lay.ring.drafts;
    const drafts = ringDrafts.concat(...lay.extra.map((b) => b.drafts));
    yield 'plan:layout';
    const f = yield* floodPlanWork(world.map.nav, drafts, geo.door, lay.probes);
    const failed: P2[] = [];
    let gi = 0;
    let innerFail = false;
    for (let k = 0; k < drafts.length; k++) {
      const d = drafts[k]!;
      if (d.type !== 'gate') continue;
      if (f.gates[gi++]) continue;
      if (k < ringDrafts.length) failed.push(unit(d.x - center.x, d.z - center.z));
      else innerFail = true;
    }
    if (innerFail || f.probes.some((p) => !p)) {
      ctx.why = WHY_CUT_OFF;
      return null;
    }
    if (failed.length === 0 && f.out) {
      ctx.why = '';
      const plan = assemble(ctx, city, layout, drafts);
      if (lay.raised) plan.earthwork = foundation(ringDrafts);
      return plan;
    }
    if (failed.length === 0) {
      ctx.why = WHY_NO_WAY_OUT;
      return null;
    }
    banned.push(...failed);
    yield 'plan:retry';
  }
  ctx.why = WHY_NO_WAY_OUT;
  return null;
}

function assemble(ctx: Ctx, city: City, layout: FortLayout, drafts: Draft[]): FortPlan {
  // Towers and gates first (citizens build them first, GDD 8.2), then walls, each in line order.
  const rank = { tower: 0, gate: 1, wall: 2 } as const;
  const ordered = drafts
    .map((d, i) => ({ d, i }))
    .sort((a, b) => rank[a.d.type] - rank[b.d.type] || a.i - b.i)
    .map((e) => e.d);
  let wall = 0;
  let towers = 0;
  let gates = 0;
  const batteries: P2[] = [];
  for (const d of ordered) {
    if (d.type === 'wall') wall += d.w;
    else if (d.type === 'tower') {
      d.weapon = assignTowerWeapon(ctx.style, d, batteries);
      towers++;
    } else gates++;
  }
  const palace = isPalace(ctx.world,city,layout);
  const price = piecesPrice(ctx.style, wall, towers, gates, layout, palace);
  const plan: FortPlan = {
    palace,
    city: city.id,
    owner: city.owner,
    layout,
    era: ctx.era,
    pieces: ordered,
    cost: price.cost,
    buildTime: price.buildTime,
    wallLength: Math.round(wall * 10) / 10,
    towers,
    gates,
  };
  draftsByPlan.set(plan, ordered);
  return plan;
}

/** Word views of nav speed grids, for hashing four cells at a time (null when not word aligned). */
const speedWords = new WeakMap<Uint8Array, Uint32Array | null>();

function wordsOf(speed: Uint8Array): Uint32Array | null {
  let w = speedWords.get(speed);
  if (w === undefined) {
    w = (speed.byteOffset & 3) === 0 ? new Uint32Array(speed.buffer, speed.byteOffset, speed.length >> 2) : null;
    speedWords.set(speed, w);
  }
  return w;
}

/**
 * Hash of the nav speed bytes within PLAN_REACH of a city. The planner's flood and gate tests read
 * the nav grid, which more than buildings change (blocking field works, raised ladders, the dam flood):
 * a plan made earlier, or in slices, must be the plan the order would make now, or a game and its
 * replay would place different walls. Remembered per city until the nav version moves.
 */
function navSignature(world: World, city: City): number {
  const nav = world.map.nav;
  const sigs = fortsOf(world).navSigs;
  const hit = sigs.get(city.id);
  if (hit !== undefined && hit.version === nav.version) return hit.hash;
  const cell = nav.cell;
  const cx0 = Math.max(0, Math.floor((city.x - PLAN_REACH) / cell));
  const cz0 = Math.max(0, Math.floor((city.z - PLAN_REACH) / cell));
  const cx1 = Math.min(nav.cols - 1, Math.floor((city.x + PLAN_REACH) / cell));
  const cz1 = Math.min(nav.rows - 1, Math.floor((city.z + PLAN_REACH) / cell));
  const speed = nav.speed;
  const words = wordsOf(speed);
  let h = 0x811c9dc5;
  // The speed bytes of each row of the box, four at a time where they fill a word.
  for (let cz = cz0; cz <= cz1; cz++) {
    const end = cz * nav.cols + cx1 + 1;
    let i = cz * nav.cols + cx0;
    if (words !== null) {
      for (; i < end && (i & 3) !== 0; i++) h = Math.imul(h ^ speed[i]!, 0x01000193);
      const last = end >> 2;
      for (let k = i >> 2; k < last; k++) h = Math.imul(h ^ words[k]!, 0x01000193);
      if (last << 2 > i) i = last << 2;
    }
    for (; i < end; i++) h = Math.imul(h ^ speed[i]!, 0x01000193);
  }
  const hash = h >>> 0;
  if (hit !== undefined) {
    hit.version = nav.version;
    hit.hash = hash;
  } else {
    sigs.set(city.id, { version: nav.version, hash });
  }
  return hash;
}

/**
 * Hash of everything a plan depends on: the buildings within its reach (their footprints shape the
 * ring), the cities (gate directions), the city's farm slots, the owner's era, the terrain epoch (the
 * dam flood) and the nav grid round the city. Buildings far away do not touch it, so the cache
 * survives the rest of the map changing.
 */
export function planSignature(world: World, city: City): number {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    h = Math.imul(h ^ (v | 0), 0x01000193);
  };
  const metropolis = isImperial(world, city.owner) && city.capital;
  const reach2 = metropolis ? Infinity : PLAN_REACH * PLAN_REACH;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    const dx = b.x - city.x;
    const dz = b.z - city.z;
    if (dx * dx + dz * dz > reach2) continue;
    mix(b.id);
    mix(b.state === 'razed' ? 3 : b.state === 'site' ? 1 : 2);
    mix(b.city);
    mix(Math.round(b.x * 4));
    mix(Math.round(b.z * 4));
    mix(Math.round(b.rot * 1000));
  }
  for (const c of world.cities) {
    mix(c.id);
    mix(c.owner);
    mix(c.ruined ? 1 : 0);
    mix(Math.round(c.x));
    mix(Math.round(c.z));
  }
  for (const s of city.farmSlots) {
    mix(Math.round(s.x * 4));
    mix(Math.round(s.z * 4));
    mix(s.building);
  }
  mix(styleOf(world, city.owner).era);
  mix(city.capital ? city.level : 0);
  mix(city.owner);
  mix(fortsOf(world).terrainEpoch);
  if (metropolis) mix(world.map.nav.version);
  mix(navSignature(world, city));
  return h >>> 0;
}

const keyOf = (city: number, layout: FortLayout): string => `${city}:${layout}`;

/** The finished plan of a city and layout for this signature, or undefined when there is none. */
function cached(st: FortState, key: string, sig: number): PlanEntry | undefined {
  const hit = st.plans.get(key);
  return hit !== undefined && hit.sig === sig ? hit : undefined;
}

/** A new job for a plan (not yet in the list). */
function newJob(world: World, city: number, layout: FortLayout, sig: number): PlanJob {
  const out = { why: '' };
  return { city, layout, sig, work: planWork(world, city, layout, out), out, steps: 0, wantUntil: world.time };
}

/**
 * End a job's work where it stands: a generator left suspended keeps its raster arrays, while ending it
 * runs its finally blocks, which hand them back to the pool (raster.ts). Done work is left as it is.
 */
function endWork(job: PlanJob): void {
  job.work.return(null);
}

/** Drop a job from a list, ending its work. */
function dropJob(list: Map<string, PlanJob>, key: string): void {
  const job = list.get(key);
  if (job === undefined) return;
  list.delete(key);
  endWork(job);
}

/** The listed job making this plan, started over when the city changed since it began; undefined when there is none. */
function liveJob(world: World, st: FortState, key: string, sig: number): PlanJob | undefined {
  const job = st.jobs.get(key);
  if (job !== undefined && job.sig !== sig) {
    endWork(job);
    job.sig = sig;
    job.out = { why: '' };
    job.work = planWork(world, job.city, job.layout, job.out);
    job.steps = 0;
  }
  return job;
}

/** The listed job making this plan, listed now when there is none (the least wanted goes when the list is full). */
function wantedJob(world: World, st: FortState, key: string, city: number, layout: FortLayout, sig: number): PlanJob {
  let job = liveJob(world, st, key, sig);
  if (job === undefined) {
    if (st.jobs.size >= JOB_LIMIT) dropLeastWanted(st);
    job = newJob(world, city, layout, sig);
    st.jobs.set(key, job);
  }
  job.wantUntil = Math.max(job.wantUntil, world.time + WANT_TIME);
  return job;
}

function dropLeastWanted(st: FortState): void {
  let worst: string | null = null;
  let at = Infinity;
  for (const [k, j] of st.jobs) {
    if (j.wantUntil < at) {
      at = j.wantUntil;
      worst = k;
    }
  }
  if (worst !== null) dropJob(st.jobs, worst);
}

/**
 * Run a job for at most `budgetMs` of wall time (Infinity: to the end). The slice stops before a step
 * that would likely pass the budget (steps are guessed as long as the longest one so far in the slice).
 * Finished jobs go to the cache. True when finished.
 */
function advance(st: FortState, key: string, job: PlanJob, budgetMs: number, start = Number.NaN): boolean {
  const timed = budgetMs !== Infinity;
  const t0 = !timed ? 0 : Number.isNaN(start) ? wallMs() : start;
  let last = t0;
  let longest = MIN_STEP_MS;
  for (;;) {
    const r = job.work.next();
    job.steps++;
    let entry: PlanEntry | null = null;
    if (r.done === true) entry = { sig: job.sig, plan: r.value, capped: false, why: r.value === null ? job.out.why : '' };
    else if (job.steps >= stepCap) entry = { sig: job.sig, plan: null, capped: true, why: '' };
    if (entry !== null) {
      st.plans.set(key, entry);
      st.jobs.delete(key);
      if (entry.capped) endWork(job);
      return true;
    }
    if (!timed) continue;
    const now = wallMs();
    if (now - last > longest) longest = now - last;
    last = now;
    if (now - t0 + longest * SLICE_GUESS > budgetMs * SLICE_FILL) return false;
  }
}

/** The plan entry of a city and layout, made now (finishing any slices already run). */
function planEntry(world: World, city: City, layout: FortLayout): PlanEntry {
  const st = fortsOf(world);
  const key = keyOf(city.id, layout);
  const sig = planSignature(world, city);
  const hit = cached(st, key, sig);
  if (hit !== undefined) return hit;
  // Finish the slices already run (a menu's, else an AI's counted ones), or plan from the start.
  let job = liveJob(world, st, key, sig);
  if (job === undefined) {
    const counted = st.counted.get(key);
    if (counted !== undefined && counted.sig === sig) job = counted;
  }
  advance(st, key, job ?? newJob(world, city.id, layout, sig), Infinity);
  dropJob(st.counted, key);
  return st.plans.get(key)!;
}

/** Plan a ring for a city and layout now (cached until the city, the nav grid or the era changes). */
export function planFor(world: World, cityId: number, layout: FortLayout): FortPlan | null {
  const city = world.getCity(cityId);
  if (city === undefined) return null;
  return planEntry(world, city, layout).plan;
}

/**
 * The plan for the fortify order: made now when it is not ready (TECH 31). `capped` when it would take
 * more than PLAN_MAX_STEPS steps (the order is refused; never for ordinary cities).
 */
export function planForOrder(world: World, city: City, layout: FortLayout): { plan: FortPlan | null; capped: boolean; why: string } {
  const e = planEntry(world, city, layout);
  return { plan: e.plan, capped: e.capped, why: e.why };
}

/**
 * A finished plan without doing any planning: the plan (or null when no ring fits or it was capped), or
 * undefined when it has not been made for the city as it stands.
 */
export function readyPlan(world: World, cityId: number, layout: FortLayout, sig?: number): PlanEntry | undefined {
  const city = world.getCity(cityId);
  if (city === undefined) return undefined;
  return cached(fortsOf(world), keyOf(cityId, layout), sig ?? planSignature(world, city));
}

/**
 * Make a plan in a time slice of at most `budgetMs` (TECH 31): the plan (null when no ring fits) once
 * it is finished, undefined while it is still being made. Asking also keeps it wanted, so the forts
 * tick goes on making it between calls.
 */
export function planStep(
  world: World,
  cityId: number,
  layout: FortLayout,
  budgetMs = PLAN_SLICE_MS,
  sig?: number,
): FortPlan | null | undefined {
  // The slice counts from here: reading the city takes part of it.
  const start = budgetMs > 0 && budgetMs !== Infinity ? wallMs() : Number.NaN;
  const city = world.getCity(cityId);
  if (city === undefined) return null;
  const st = fortsOf(world);
  const key = keyOf(cityId, layout);
  sig ??= planSignature(world, city);
  const hit = cached(st, key, sig);
  if (hit !== undefined) return hit.plan;
  const job = wantedJob(world, st, key, cityId, layout, sig);
  if (!(budgetMs > 0)) return undefined;
  return advance(st, key, job, budgetMs, start) ? st.plans.get(key)!.plan : undefined;
}

/**
 * Make a plan at most `steps` steps at a time (TECH 31): the plan (null when no ring fits) once it is
 * finished, undefined while it is still being made. Unlike planStep it counts steps, not wall time, and
 * the forts tick never advances it (it only drops one nobody asked for in KEEP_TIME sim seconds), so how
 * far a plan got is the same in every run of a game: an AI may act on it. A step is a small bounded chunk
 * (well under a ms on a mid-range machine).
 */
export function planStepsFor(world: World, cityId: number, layout: FortLayout, steps: number): FortPlan | null | undefined {
  const city = world.getCity(cityId);
  if (city === undefined) return null;
  const st = fortsOf(world);
  const key = keyOf(cityId, layout);
  const sig = planSignature(world, city);
  const hit = cached(st, key, sig);
  if (hit !== undefined) {
    dropJob(st.counted, key);
    return hit.plan;
  }
  let job = st.counted.get(key);
  if (job === undefined || job.sig !== sig) {
    if (job !== undefined) endWork(job);
    job = newJob(world, cityId, layout, sig);
    st.counted.set(key, job);
  }
  // Kept while it is asked for (stepPlans drops it KEEP_TIME after the last ask).
  job.wantUntil = world.time + WANT_TIME;
  for (let k = 0; k < steps; k++) {
    const r = job.work.next();
    job.steps++;
    let entry: PlanEntry | null = null;
    if (r.done === true) entry = { sig, plan: r.value, capped: false, why: r.value === null ? job.out.why : '' };
    else if (job.steps >= stepCap) entry = { sig, plan: null, capped: true, why: '' };
    if (entry === null) continue;
    st.plans.set(key, entry);
    dropJob(st.counted, key);
    return entry.plan;
  }
  return undefined;
}

/**
 * The forts tick's share of plan making (TECH 31): wanted plans go on in slices sharing `budgetMs` of
 * wall time, oldest first; stale ones (their city changed) start over; long unwanted ones (counted ones
 * too) are dropped. The result of a plan never depends on how it was sliced, so this cannot change the game.
 */
export function stepPlans(world: World, budgetMs: number): void {
  const st = fortsOf(world);
  // Counted plans nobody asks for any more go (by sim time, so the same way in every run).
  if (st.counted.size > 0 && world.tick % SWEEP_TICKS === 0) {
    for (const [key, job] of st.counted) if (job.wantUntil + KEEP_TIME < world.time) dropJob(st.counted, key);
  }
  if (st.jobs.size === 0) return;
  const t0 = wallMs();
  for (const [key, job] of st.jobs) {
    if (job.wantUntil < world.time) {
      if (job.wantUntil + KEEP_TIME < world.time) dropJob(st.jobs, key);
      continue;
    }
    // Each job's slice counts from here, so reading its city is paid from the budget too.
    const now = wallMs();
    const left = budgetMs - (now - t0);
    if (left <= 0) break;
    const city = world.getCity(job.city);
    if (city === undefined) {
      dropJob(st.jobs, key);
      continue;
    }
    const sig = planSignature(world, city);
    if (cached(st, key, sig) !== undefined) {
      dropJob(st.jobs, key);
      continue;
    }
    advance(st, key, liveJob(world, st, key, sig)!, left, now);
  }
}

/** Meters of wall a city has (every wall piece, any state). */
export function cityWall(world: World, cityId: number): number {
  let m = 0;
  for (const b of world.buildings) if (b.type === 'wall' && b.city === cityId) m += b.w;
  return m;
}

/** True when the city has any wall piece (wall, gate or tower) in any state. */
export function hasPieces(world: World, cityId: number): boolean {
  for (const b of world.buildings) if (b.city === cityId && b.fort !== null && BUILDINGS[b.type].kind === 'piece') return true;
  return false;
}
