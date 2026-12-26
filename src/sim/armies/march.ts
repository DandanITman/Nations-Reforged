// Marching as one (docs/TECH.md section 24.2): plan the route, gather at the army centre before a
// long march, then walk the route in legs. Every squad gets its slot of the march box around the
// next leg point; the next leg is given once the slowest squad is half way to its slot, and the
// squads of a leg pace themselves to reach their slots together (units/group.ts setPace), so the
// army moves as one box at the pace of its slowest squad with siege engines and carts inside. A brisk
// march (Conquer City and Siege) leaves the engines, guns and carts out of the box:
// the rest keep the pace of the slowest foot, and the slow ones walk to their places at the goal at
// their own speed and catch up there.
// Only squads in the box set the pace. A squad more than STRAY behind the box (one that
// just joined or was just trained, a straggler) is a stray: it sprints to its slot (group.ts SPRINT), the
// next leg does not wait for it and the pace leaves it out, until it is within STRAY_BACK of the box. A
// stray too slow to catch up even sprinting (an engine behind foot) caps the pace at its run speed. Priests
// never set the pace or hold a leg. Squads far from the army (JOIN_FAR) sprint to it, and a long march's
// gathering does not wait on them while most of the army is near.
// A shooter with a live attack (engage.ts keepsShot: its target seen
// and within reach) is not called back into the box; it shoots on, and neither holds a leg nor the pace.

import type { Vec2 } from '../../core/math';
import { ARMY } from '../../data/armies';
import type { ArmyOrder, Squad } from '../types';
import { setPace, setSprint, setsPace, SPRINT } from '../units/group';
import { away } from './catchup';
import { committed, dist, roleOf, type Ctx } from './ctx';
import { halt, moveTo } from './drive';
import { foughtAt, keepsShot } from './engage';
import { approachSlots, boxSlots, lineSlots, slotX, slotZ } from './layout';
import { planRoute, pointAt, progressOf, routeBlocked, writePath } from './route';
import { clearMarch, recOf, type ArmiesState, type Brain } from './state';

/** A march longer than this starts with gathering (m). */
const LONG_MARCH = 150;
/** Leg length (m). */
const LEG = 32;
/** The next leg is given once every squad is within this distance of its slot (m). */
const LEG_NEAR = LEG * 0.55;
/** Squads farther than this from the army walk to it on their own and do not hold the march up (m). */
const JOIN_FAR = 110;
/** Slowest pace a squad of a leg is held to (m/s). */
const PACE_MIN = 0.5;
/** Gathering gives up after this long (s). */
const GATHER_MAX = 45;
/** A goal that moved less than this keeps its route (m). */
const GOAL_MOVE = 8;
/** The army is at its goal when its centre is this close (m). */
const AT_GOAL = 14;
/** Brisk march: the next leg goes once this share of the moving squads is near its slot, none farther than BRISK_FAR (m). */
const BRISK_SHARE = 0.75;
const BRISK_FAR = LEG * 1.75;
/** A squad this much farther from its slot than the box (the lower quarter of the squads' distances) is a stray; back in the box within STRAY_BACK (m). */
const STRAY = 16;
const STRAY_BACK = 4;
/** A stray still caps the pace unless its sprint beats the slowest squad in the box by this factor. */
const CATCH_MIN = 1.1;

/**
 * The marching order. The march box has the melee in front, the engines,
 * the general and carts in the middle, the shooters behind and the riders on the flanks (layout.ts). Riders
 * scouting 38 m ahead of the box were tried and dropped: in the scenario (scenarioArmyBrain case a) the army
 * won 2 of 12 equal fights with them and 11 of 12 without.
 * A brisk march leaves the engines behind the box: one foot squad (spears first) walks with them as their
 * rear guard, GUARD_AHEAD m ahead of them, when the army has at least GUARD_MIN foot squads, until they are
 * within GUARD_NEAR m of the box.
 */
const GUARD_AHEAD = 8;
const GUARD_MIN = 3;
const GUARD_NEAR = 30;

/** Orders whose brisk march guards its engines. */
const WAR_MARCH: ReadonlySet<ArmyOrder['kind']> = new Set(['attackRegion', 'conquer', 'chainConquest', 'siege', 'captureObjective']);

/** The rear guard of each brain's brisk march (squad id), kept for the order. */
const guards = new WeakMap<Brain, { serial: number; id: number }>();
/** Pace of the slowest engine or cart of the think in progress (m/s). */
let enginePace = 1;
/** The rear guard of the think in progress (left out of the box), or null. */
let guard: Squad | null = null;

export type MarchState = 'wait' | 'gather' | 'march' | 'arrived';

export interface MarchOpts {
  /** Gather first when the march is long. */
  gather: boolean;
  /** Final facing at the goal (NaN: along the route). */
  facing: number;
  /** Brisk: engines, guns and carts do not set the pace; they walk to the goal on their own (laggard). */
  brisk?: boolean;
}

/** Squads a brisk march leaves out of its box: siege engines, rams, ladders, guns and carts. */
export function laggard(sq: Squad): boolean {
  const role = roleOf(sq);
  return role === 'siege' || role === 'gun' || (role === 'support' && sq.type.mount === 'cart');
}

/**
 * A march that stopped for a fight goes on QUIET s after its last squad was sent in: an enemy at the edge of its
 * reach had the squads walk to their places and back at every think (round 18). It waits HELD s in one go at
 * most, and then walks for WALK s in any case.
 */
const QUIET = 2.5;
const HELD = 8;
const WALK = 12;
const pauses = new WeakMap<Brain, { since: number; last: number; walk: number }>();

function paused(c: Ctx): boolean {
  const quiet = c.time - foughtAt(c.b);
  if (quiet <= 0 || quiet > QUIET) return false;
  let w = pauses.get(c.b);
  if (w === undefined) {
    w = { since: c.time, last: c.time, walk: -Infinity };
    pauses.set(c.b, w);
  }
  if (c.time < w.walk) return false;
  if (c.time - w.last > QUIET * 2) w.since = c.time;
  w.last = c.time;
  if (c.time - w.since <= HELD) return true;
  w.walk = c.time + WALK;
  return false;
}

const p: Vec2 = { x: 0, z: 0 };
const q: Vec2 = { x: 0, z: 0 };
const core: Squad[] = [];
const dists: number[] = [];

/** Slowest speed among the squads (m/s). */
function slowest(squads: readonly Squad[]): number {
  let v = Infinity;
  for (let i = 0; i < squads.length; i++) {
    const t = squads[i]!.type;
    v = Math.min(v, t.runSpeed * squads[i]!.speedMult);
  }
  return v === Infinity ? 1 : Math.max(0.3, v);
}

/**
 * March the army to (gx, gz). Call every think with the same goal; returns where the march stands.
 * 'wait' means the route could not be planned this tick (search budget): try again next think.
 */
export function marchTo(c: Ctx, gx: number, gz: number, o: MarchOpts): MarchState {
  const b = c.b;
  const world = c.world;
  if (b.march === 'none' || !(Math.abs(b.goalX - gx) < GOAL_MOVE && Math.abs(b.goalZ - gz) < GOAL_MOVE)) {
    clearMarch(b);
    if (!planRoute(world, c.st, b, c.owner, c.cx, c.cz, gx, gz)) return 'wait';
    b.goalX = gx;
    b.goalZ = gz;
    b.goalFacing = o.facing;
    b.legAt = -Infinity;
    if (dist(c.cx, c.cz, gx, gz) < AT_GOAL) b.march = 'arrived';
    else if (o.gather && b.routeLen > LONG_MARCH && c.squads.length > 1) {
      b.march = 'gather';
      b.gatherAt = c.time;
    } else b.march = 'march';
  }
  b.goalFacing = o.facing;
  if (b.march === 'arrived') return 'arrived';
  if (paused(c)) return b.march;
  if (c.squads.length === 0) return b.march;
  if (b.march === 'march' && routeBlocked(world, b, c.owner, b.legS)) {
    // A wall went up or a gate closed across the route: plan again from here.
    const legS = b.legS;
    if (!planRoute(world, c.st, b, c.owner, c.cx, c.cz, gx, gz)) {
      b.legS = legS;
      return 'wait';
    }
    b.legS = 0;
    b.legAt = -Infinity;
  }
  if (b.march === 'gather') {
    if (gather(c)) return 'gather';
    b.march = 'march';
    b.legS = 0;
    b.legAt = -Infinity;
  }
  return legs(c, o);
}

/** Gather at the route start (the army centre when the march began). True while still gathering. */
function gather(c: Ctx): boolean {
  const b = c.b;
  const r0 = b.route[0]!;
  const f = pointAt(b, 1, p);
  const rad = boxSlots(c.squads, r0.x, r0.z, f);
  const near = Math.max(ARMY.gatherRadius, rad + 6);
  // While most of the army is within JOIN_FAR, the far ones (reinforcements on their way) sprint in and are not waited for.
  let close = 0;
  for (let i = 0; i < c.squads.length; i++) if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, r0.x, r0.z) <= JOIN_FAR) close++;
  const skipFar = close * 2 >= c.squads.length;
  let all = true;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const d = dist(sq.anchor.x, sq.anchor.z, r0.x, r0.z);
    const far = skipFar && d > JOIN_FAR;
    if (keepsShot(c, sq)) continue;
    if (d > near && !far && setsPace(sq)) all = false;
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f);
    if (sq.order.kind === 'move') setSprint(sq, far);
  }
  c.army.label = 'Gathering';
  writePath(c.army, b, c.cx, c.cz, 0);
  return !all && c.time - b.gatherAt < GATHER_MAX;
}

/** Walk the route leg by leg. */
function legs(c: Ctx, o: MarchOpts): MarchState {
  const b = c.b;
  const world = c.world;
  const st = c.st;
  // Core squads hold the pace; far ones (reinforcements, stragglers) catch up on their own, and so
  // do the slow ones of a brisk march.
  guard = null;
  if (o.brisk === true) laggards(c, o);
  core.length = 0;
  pointAt(b, b.legS, p);
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (o.brisk === true && laggard(sq)) continue;
    if (sq === guard) continue;
    if (keepsShot(c, sq)) continue;
    if (b.legAt !== -Infinity && dist(sq.anchor.x, sq.anchor.z, p.x, p.z) > JOIN_FAR) {
      moveTo(world, st, sq, p.x, p.z, Number.NaN);
      if (sq.order.kind === 'move') setSprint(sq, true);
      recOf(st, sq).stray = true;
      continue;
    }
    core.push(sq);
  }
  if (core.length === 0) {
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (sq !== guard && (o.brisk !== true || !laggard(sq)) && !keepsShot(c, sq)) core.push(sq);
    }
  }
  if (core.length === 0) {
    // Only engines and carts: they walk on their own (laggards), and the march ends when they are near.
    if (dist(c.cx, c.cz, b.goalX, b.goalZ) < AT_GOAL) {
      b.march = 'arrived';
      c.army.path.length = 0;
      return 'arrived';
    }
    writePath(c.army, b, c.cx, c.cz, progressOf(b, c.cx, c.cz));
    return 'march';
  }
  const end = b.legS >= b.routeLen - 0.5;
  let ready = b.legAt === -Infinity;
  if (!ready) {
    ready = true;
    place(c, o, p.x, p.z, legFacing(c, b.legS, end, o), end);
    let moving = 0;
    let behind = 0;
    for (let i = 0; i < core.length; i++) {
      const sq = core[i]!;
      const d = dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!);
      // A squad that stopped short (its slot was out of reach) does not hold the march up, nor does a
      // stray sprinting after the box or a priest.
      if (!(sq.order.kind === 'move' || sq.path.length > 0)) continue;
      if (!setsPace(sq) || recOf(st, sq).stray) continue;
      moving++;
      if (d <= (end ? 6 : LEG_NEAR)) continue;
      behind++;
      // A brisk march does not wait on a few squads held up on the way (a wood, a detour): they run
      // on to the next leg at full speed. The last leg (the formed approach) waits for all.
      if (o.brisk !== true || end || d > BRISK_FAR) ready = false;
    }
    if (o.brisk === true && !end && behind > moving * (1 - BRISK_SHARE)) ready = false;
    const timeout = (LEG / slowest(core)) * 2.5 + 8;
    if (c.time - b.legAt > timeout) ready = true;
  }
  if (ready && end && b.legAt !== -Infinity) {
    b.march = 'arrived';
    c.army.path.length = 0;
    return 'arrived';
  }
  if (ready) {
    b.legS = Math.min(b.routeLen, b.legS + LEG);
    // A box right at the stage would overshoot it with its front ranks,
    // then have to double back to form the line a few metres behind them.
    if (o.brisk && b.phase === 'approach' && b.routeLen - b.legS < LEG_NEAR) b.legS = b.routeLen;
    b.legAt = c.time;
    const atEnd = b.legS >= b.routeLen - 0.5;
    pointAt(b, b.legS, p);
    const f = legFacing(c, b.legS, atEnd, o);
    place(c, o, p.x, p.z, f, atEnd);
    for (let i = 0; i < core.length; i++) moveTo(world, st, core[i]!, slotX[i]!, slotZ[i]!, f);
    keepPace(st, core, o.brisk === true);
  } else {
    // Keep stragglers walking to their slots of the current leg.
    for (let i = 0; i < core.length; i++) moveTo(world, st, core[i]!, slotX[i]!, slotZ[i]!, b.goalFacing === b.goalFacing && end ? b.goalFacing : Number.NaN);
    keepPace(st, core, o.brisk === true);
  }
  writePath(c.army, b, c.cx, c.cz, progressOf(b, c.cx, c.cz));
  return 'march';
}

/**
 * The leg's squads arrive at their slots (slotX / slotZ) together: each walks at the pace that gets it
 * there when the last one gets there at full speed, so the box keeps together instead of the horse
 * running ahead and waiting. In a brisk march a squad left behind (farther than
 * BRISK_FAR from its slot) does not set that pace: it runs at full speed and catches up. Strays (more
 * than STRAY behind the box) and priests do not set it either; strays sprint to their slots.
 */
function keepPace(st: ArmiesState, squads: readonly Squad[], brisk: boolean): void {
  // Where the box is: the lower quarter of the moving pace setters' distances to their slots.
  dists.length = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.order.kind === 'move' && setsPace(sq)) dists.push(dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!));
  }
  dists.sort((a, b) => a - b);
  const box = dists.length > 0 ? dists[(dists.length - 1) >> 2]! : 0;
  let t = 0;
  let slow = Infinity;
  let far = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.order.kind !== 'move') continue;
    const r = recOf(st, sq);
    const d = dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!);
    if (!r.stray && d - box > STRAY) r.stray = true;
    else if (r.stray && d - box < STRAY_BACK) r.stray = false;
    if (r.stray || !setsPace(sq) || (brisk && d > BRISK_FAR)) continue;
    const v = Math.max(0.3, sq.type.runSpeed * sq.speedMult);
    slow = Math.min(slow, v);
    far = Math.max(far, d);
    t = Math.max(t, d / v);
  }
  // A stray that cannot catch up even sprinting caps the box at its run speed.
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.order.kind !== 'move' || !setsPace(sq) || !recOf(st, sq).stray) continue;
    const v = Math.max(0.3, sq.type.runSpeed * sq.speedMult);
    if (v * SPRINT < slow * CATCH_MIN) t = Math.max(t, far / v);
  }
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.order.kind !== 'move') continue;
    const stray = recOf(st, sq).stray;
    setSprint(sq, stray);
    const d = dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!);
    setPace(sq, t > 0 && !stray && !(brisk && d > BRISK_FAR) ? Math.max(PACE_MIN, d / t) : Number.NaN);
  }
}

/**
 * A brisk march's slow squads (laggard) walk straight to their places in the battle line at the goal,
 * at their own full speed, so they never hold the box up.
 */
function laggards(c: Ctx, o: MarchOpts): void {
  const b = c.b;
  let any = false;
  for (let i = 0; i < c.squads.length && !any; i++) any = laggard(c.squads[i]!);
  if (!any) return;
  const f = legFacing(c, b.routeLen, true, o);
  lineSlots(c.squads, b.goalX, b.goalZ, f);
  let lx = 0;
  let lz = 0;
  let n = 0;
  enginePace = Infinity;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!laggard(sq)) continue;
    enginePace = Math.min(enginePace, sq.type.runSpeed * sq.speedMult);
    lx += sq.anchor.x;
    lz += sq.anchor.z;
    n++;
    if (!keepsShot(c, sq)) moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f);
  }
  rearGuard(c, lx / n, lz / n);
}

/**
 * The engines of a brisk march, centred on (lx, lz), get a rear guard: the foot squad
 * nearest them (a spear squad before a sword squad), kept for the order, walks GUARD_AHEAD m ahead of them
 * on their way while they are more than GUARD_NEAR m from the rest of the army. Sets `guard`.
 */
function rearGuard(c: Ctx, lx: number, lz: number): void {
  if (!WAR_MARCH.has(c.army.order.kind)) return;
  // The main column reaching its final leg does not mean its slow engines have caught up.
  // Keep their escort until the distance check below releases it.
  let foot = 0;
  let bx = 0;
  let bz = 0;
  let k = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'melee' || role === 'spear') foot++;
    if (laggard(sq)) continue;
    bx += sq.anchor.x;
    bz += sq.anchor.z;
    k++;
  }
  if (foot < GUARD_MIN || k === 0) return;
  let g = guards.get(c.b);
  if (g === undefined) {
    g = { serial: -1, id: -1 };
    guards.set(c.b, g);
  }
  if (g.serial !== c.b.serial) {
    g.serial = c.b.serial;
    g.id = -1;
  }
  // A small change in the gap must not switch the guard between the
  // engines and the head of the column on successive thinks.
  if (dist(bx / k, bz / k, lx, lz) <= (g.id < 0 ? GUARD_NEAR : GUARD_NEAR * 0.6)) {
    g.id = -1;
    return;
  }
  let best: Squad | null = null;
  let bestS = Infinity;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if ((role !== 'melee' && role !== 'spear') || sq.engaged || keepsShot(c, sq)) continue;
    const s = sq.id === g.id ? -Infinity : dist(sq.anchor.x, sq.anchor.z, lx, lz) + (role === 'spear' ? 0 : 40);
    if (s < bestS) {
      bestS = s;
      best = sq;
    }
  }
  if (best === null) return;
  g.id = best.id;
  guard = best;
  const d = Math.max(1e-6, dist(c.b.goalX, c.b.goalZ, lx, lz));
  const ux = (c.b.goalX - lx) / d;
  const uz = (c.b.goalZ - lz) / d;
  // How far it is short of its place ahead of the engines (m). Let them catch up rather than running back down the column.
  const short = (lx - best.anchor.x) * ux + (lz - best.anchor.z) * uz + GUARD_AHEAD;
  if (short < -GUARD_AHEAD / 2) {
    halt(c.world, c.st, best);
    return;
  }
  // It walks on past that place at the pace of the engines: a goal right there made it run, stop and turn every few seconds.
  const on = Math.min(d, GUARD_AHEAD + LEG / 2);
  moveTo(c.world, c.st, best, lx + ux * on, lz + uz * on, Number.NaN);
  if (best.order.kind === 'move') {
    setSprint(best, false);
    setPace(best, short > GUARD_AHEAD ? Number.NaN : Math.max(PACE_MIN, enginePace * (1 + short / GUARD_AHEAD)));
  }
}

/** Facing of the box at distance s along the route: along the route, or the goal facing at the end. */
function legFacing(c: Ctx, s: number, end: boolean, o: MarchOpts): number {
  if (end && o.facing === o.facing) return o.facing;
  return pointAt(c.b, Math.max(0, s - 1), q);
}

/** The same squads on a straight march keep their files. Re-sorting by
 * live coordinates on each think swapped rows as soon as one man slowed. */
const columns = new WeakMap<Brain, { start: Vec2; facing: number; ids: number[]; x: number[]; z: number[] }>();

function place(c: Ctx, o: MarchOpts, x: number, z: number, f: number, end: boolean): void {
  const b = c.b;
  const column = o.brisk && committed(c);
  const scouting = column && b.phase === 'scout';
  // The scout's waiting point is only a waypoint. Deploy at the real stage.
  if (end && !scouting) {
    if (column && b.phase === 'approach') approachSlots(core, x, z, f, c.squads);
    else lineSlots(core, x, z, f);
    return;
  }
  if (!column) {
    boxSlots(core, x, z, f);
    return;
  }
  const start = b.route[0]!;
  let box = columns.get(b);
  const ids = box?.ids;
  if (!box || box.start !== start || box.facing !== f || ids?.length !== core.length || core.some((sq, i) => sq.id !== ids[i])) {
    boxSlots(core, 0, 0, f);
    box = { start, facing: f, ids: core.map((sq) => sq.id), x: slotX.slice(), z: slotZ.slice() };
    columns.set(b, box);
  }
  slotX.length = slotZ.length = core.length;
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  for (let i = 0; i < core.length; i++) {
    slotX[i] = x + box.x[i]!;
    slotZ[i] = z + box.z[i]!;
    // A long starting column may already extend beyond the first leg.
    // Let the following ranks catch up instead of walking the leaders back.
    if (!end && b.route.length === 2 && b.legS <= LEG) {
      const a = core[i]!.anchor;
      if ((a.x - slotX[i]!) * fx + (a.z - slotZ[i]!) * fz > 0) {
        slotX[i] = a.x;
        slotZ[i] = a.z;
      }
    }
  }
}

/** Stop the march where the army stands (waiting for reinforcements, holding). */
export function haltMarch(c: Ctx): void {
  // Squads away from the main body come on to it (catchup.ts).
  for (let i = 0; i < c.squads.length; i++) if (!away(c.squads[i]!)) halt(c.world, c.st, c.squads[i]!);
  c.b.legAt = c.b.march === 'march' ? c.time : c.b.legAt;
}

/** Remaining route length of the current march (m), 0 when not marching. */
export function marchLeft(c: Ctx): number {
  const b = c.b;
  if (b.march !== 'march' && b.march !== 'gather') return 0;
  return Math.max(0, b.routeLen - progressOf(b, c.cx, c.cz));
}
