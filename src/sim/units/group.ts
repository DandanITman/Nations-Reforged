// Group marches (play-test round 4, Age of Empires and Rise of Nations style). A move of 2 or more
// military squads walks as one formation: melee in front, ranged behind, engines and the general at
// the rear, cavalry on the wings (formation.ts planFormation). One leader path is planned for the
// whole group; each squad's slot is the leader's spot plus its formation offset, turned with the
// group's facing. The leader starts so far along the way that no squad has to walk back to its slot, goes
// slowly while the squads form up (round 18), walks at the pace of the slowest squad,
// slows down when squads fall behind or while it wheels, and turns toward the ordered facing near
// the end. Squads near their slots keep the leader's pace; squads far from them catch up at full
// speed. Play-test round 10: only squads in formation set the pace. A member more than STRAY_FAR from its
// slot (a squad that just joined or was just trained, a straggler) sprints (SPRINT times its run speed) and
// holds neither the leader nor the form-up back until it is within STRAY_NEAR of its slot; one too slow to
// catch up even sprinting (an engine behind foot) still sets the pace. Priests never set it. A squad whose straight line to its slot is blocked follows a short path round the obstacle
// (budgeted per tick), and a slot on blocked ground moves to walkable ground nearby.
//
// The formation breaks per squad when it engages: any new order (an attack, a stop, an attack move
// that meets an enemy, the army brain), a melee (Squad.engaged), a retreat or the bell takes the
// squad out of the group, and it fights or walks on by itself. At the end each squad walks the last
// meters to its own slot of the plan and turns to the ordered facing.
//
// State lives on the squads' motion records (motion.ts), so a world's groups go with its squads.
// The leader is stepped once per tick, by the first member stepMovement meets (world.squads order).

import { angleDiff, smoothstep, turnToward, type Vec2 } from '../../core/math';
import { squadCombatOf } from '../combat/state';
import { offGround } from '../combat/wallMen';
import { isHeavy } from '../nav/heavy';
import type { NavGrid } from '../nav/NavGrid';
import type { Squad, SquadOrder } from '../types';
import { foldSlot, type GroupSlot } from './formation';
import { ABOUT_FACE, aboutFace, blockDepth, motionOf, syncLayout, type SquadMotion } from './motion';
import { assignSlots } from './slots';

const DEG = Math.PI / 180;
/** Squads farther than this from the group centre do not join it: they walk to their slots alone (m). */
const JOIN_FAR = 90;
/** Squads farther than this from the middle of the others do not pull the start of the march toward them (m). */
const FIT_FAR = 55;
/** A squad this much nearer the end than the rest walks there alone (m). */
const AHEAD_FAR = 36;
/** Shorter leader paths skip the form-up wait (m). */
const FORM_PATH = 30;
/** Formed up when the mean squad is this close to its slot and the worst this close (m). */
const FORM_MEAN = 3;
const FORM_WORST = 10;
/** Most time the squads take to form up (s), and the leader's share of its pace meanwhile. */
const FORM_MAX = 8;
const FORM_PACE = 0.4;
/** While forming up a squad this far behind its slot sprints to it (m). */
const FORM_SPRINT = 3;
/** The leader starts at most this far along its path (m, looked for in steps of LEAD_STEP), and a march shorter than HOP from there is no march: each squad goes straight to its own end spot. */
const LEAD_MAX = 40;
const LEAD_STEP = 2;
const HOP = 12;
/** Squads this far behind their slots catch up on their own and do not hold the leader back (m). */
const LAG_FAR = 30;
/** The leader slows from full pace at LAG_START of the worst lag (squads walking straight to their slots) to LAG_MIN of it at LAG_FULL (m). */
const LAG_START = 6;
const LAG_FULL = 25;
const LAG_MIN = 0.35;
/** Formation turn rate: at most MAX_TURN, and slow enough that the outer squads keep up. */
const MAX_TURN = 40 * DEG;
const TURN_SWING = 1.2;
/** The leader slows to WHEEL_MIN of its pace while it has a lot of turn left. */
const WHEEL_START = 20 * DEG;
const WHEEL_FULL = 75 * DEG;
const WHEEL_MIN = 0.25;
/** On the last leg, the formation turns to the ordered facing this far out (at least, m), if that is no more than END_TURN_MAX away from the way it walks. */
const END_TURN = 20;
const END_TURN_MAX = 100 * DEG;
/** A squad matches the leader's speed plus this much per meter it is off its slot (1/s). */
const CATCH_GAIN = 1.2;
/** Squads further than this from their slot face the way they walk; nearer ones face the group front (m). */
const FACE_WALK = 2.5;
/** A slot behind the squad (more than BEHIND off the front): wait for it, facing front. */
const BEHIND = 100 * DEG;
/** The squad turns to walk: it slows from full speed at 15 degrees of turn left to SQUAD_WHEEL_MIN at 60. */
const SQUAD_WHEEL_MIN = 0.15;
/** Snap radius for a slot on blocked ground (m). */
const SNAP = 8;
/** Path nodes group members may expand per tick round obstacles, and the least worth starting. */
const PATH_BUDGET = 6000;
const PATH_MIN = 800;
/** Replan a member's way round an obstacle when it gets this old (s). It ends where the slot will be this much further along the leader's path (m). */
const PATH_AGE = 2;
const LOOK = 14;
const WAYPOINT_R = 1;
/** A member sprints to its slot at SPRINT times its run speed once farther than STRAY_FAR from it, until within STRAY_NEAR (m). */
export const SPRINT = 1.35;
const STRAY_FAR = 12;
const STRAY_NEAR = 1.5;
/** A straggler still sets the pace unless its sprint beats the pace of the squads in formation by this factor. */
const CATCH_MIN = 1.1;

export interface MarchGroup {
  owner: number;
  /** Any member barred from ditches: the leader path is planned as heavy. */
  heavy: boolean;
  members: Squad[];
  /** Each member's anchor offset in the group frame (lx right, lz forward of the leader). */
  lx: number[];
  lz: number[];
  /** The move order each member was given. A different order object means the squad left. */
  orders: SquadOrder[];
  /** Leader waypoints, next first. */
  path: Vec2[];
  x: number;
  z: number;
  facing: number;
  /** Ordered facing at the end. */
  endFacing: number;
  /** Leader speed this tick (m/s) and the pace of the slowest member. */
  speed: number;
  pace: number;
  /** Farthest member offset from the leader (m). */
  radius: number;
  state: 'form' | 'march';
  /** Seconds in the current state. */
  t: number;
  /** Movement step count of the last leader step. */
  stamp: number;
}

const tmp: Vec2 = { x: 0, z: 0 };
const snap: Vec2 = { x: 0, z: 0 };
const from: Vec2 = { x: 0, z: 0 };
let budget = PATH_BUDGET;

/** Called at the start of each movement step. */
export function resetGroupBudget(): void {
  budget = PATH_BUDGET;
}

/** True when the squad sets the pace of a march it walks in (priests keep up on their own and never do). */
export function setsPace(sq: Squad): boolean {
  return sq.type.role !== 'priest';
}

/** True while the squad sprints to catch up with its march (setSprint). */
export function sprinting(sq: Squad): boolean {
  return motionOf(sq).sprintOrder === sq.order;
}

/** Sprint (SPRINT times the run speed) while the current order lasts, or stop. Group and army marches use it. */
export function setSprint(sq: Squad, on: boolean): void {
  motionOf(sq).sprintOrder = on ? sq.order : null;
}

/** Run speed as the squad is now: tired men and men behind Walking Walls are slower. */
const runOf = (sq: Squad): number => sq.type.runSpeed * sq.speedMult * squadCombatOf(sq).speedScale;

/**
 * Pace of a march (m/s): the slowest run speed among the pace setters in formation (among every pace
 * setter when none is in formation). A sprinting straggler whose sprint does not beat that pace by
 * CATCH_MIN still sets it, at its run speed, so it catches up in the end.
 */
export function marchPace(squads: readonly Squad[]): number {
  let v = Infinity;
  for (let i = 0; i < squads.length; i++) if (setsPace(squads[i]!) && !sprinting(squads[i]!)) v = Math.min(v, runOf(squads[i]!));
  if (v === Infinity) for (let i = 0; i < squads.length; i++) if (setsPace(squads[i]!)) v = Math.min(v, runOf(squads[i]!));
  if (v === Infinity) for (let i = 0; i < squads.length; i++) v = Math.min(v, runOf(squads[i]!));
  if (v === Infinity) return 1;
  const formed = v;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (setsPace(sq) && sprinting(sq) && runOf(sq) * SPRINT < formed * CATCH_MIN) v = Math.min(v, runOf(sq));
  }
  return Math.max(0.3, v);
}

/**
 * Start a group march for a planned formation move (orders.ts orderMove). Returns the squads that do
 * not march with the group and need plain moves to their slots: those too far from the rest, or every
 * squad when the leader finds no path. Empty when all marched off as one group.
 */
export function startGroup(
  nav: NavGrid,
  squads: readonly Squad[],
  plan: readonly GroupSlot[],
  target: Vec2,
  frontage: (sq: Squad, files: number) => number | null,
): Squad[] {
  const n = plan.length;
  const bySlot: Squad[] = [];
  for (const slot of plan) {
    const sq = squads.find((s) => s.id === slot.squadId);
    if (sq !== undefined) bySlot.push(sq);
  }
  if (bySlot.length !== n) return bySlot;
  // Drop the squad farthest from the centre while it is more than JOIN_FAR away (orders only, small n).
  const near: number[] = [];
  for (let i = 0; i < n; i++) near.push(i);
  const far: Squad[] = [];
  let cx = 0;
  let cz = 0;
  for (;;) {
    cx = 0;
    cz = 0;
    for (const i of near) {
      cx += bySlot[i]!.anchor.x;
      cz += bySlot[i]!.anchor.z;
    }
    cx /= near.length;
    cz /= near.length;
    let worst = -1;
    let worstD = JOIN_FAR;
    for (let k = 0; k < near.length; k++) {
      const a = bySlot[near[k]!]!.anchor;
      const d = Math.hypot(a.x - cx, a.z - cz);
      if (d > worstD) {
        worstD = d;
        worst = k;
      }
    }
    if (worst < 0 || near.length <= 2) break;
    far.push(bySlot[near[worst]!]!);
    near.splice(worst, 1);
  }
  if (worstSpread(bySlot, near, cx, cz) > JOIN_FAR) return bySlot;
  const endFacing = plan[0]!.facing;
  const owner = bySlot[near[0]!]!.owner;
  const heavy = near.some((i) => isHeavy(bySlot[i]!.type));
  let radius = 0;
  for (const i of near) radius = Math.max(radius, Math.hypot(plan[i]!.lx, plan[i]!.lz));
  // The way: from the middle of most of the squads (a squad that just joined does not pull it over).
  const xs = near.map((i) => bySlot[i]!.anchor.x);
  const zs = near.map((i) => bySlot[i]!.anchor.z);
  const mx = lowerMedian(xs.slice());
  const mz = lowerMedian(zs.slice());
  from.x = 0;
  from.z = 0;
  let mid = 0;
  for (let k = 0; k < xs.length; k++) {
    if (near.length > 2 && Math.hypot(xs[k]! - mx, zs[k]! - mz) > FIT_FAR) continue;
    from.x += xs[k]!;
    from.z += zs[k]!;
    mid++;
  }
  from.x = mid > 0 ? from.x / mid : cx;
  from.z = mid > 0 ? from.z / mid : cz;
  nav.mover = owner;
  nav.heavy = heavy;
  if (!nav.isWalkable(from.x, from.z) && nav.nearestWalkableInto(from.x, from.z, 20, tmp)) {
    from.x = tmp.x;
    from.z = tmp.z;
  }
  const path = nav.findPath(from, target);
  if (path === null || path.length === 0) {
    nav.mover = -1;
    nav.heavy = false;
    return bySlot;
  }
  turnAbout(nav, bySlot, near, path);
  const lead = leadStart(bySlot, near, plan, path, from);
  const ox = lead.x;
  const oz = lead.z;
  const f0 = lead.f;
  // Squads much nearer the end than the march is do not wait for it or walk back to it, they go to their end spots
  // alone: those AHEAD_FAR m ahead of the rest, or past the wall it has to go round (FORM_MAX s of its walk or more).
  if (near.length > 2) {
    const rest = lengthOf(ox, oz, path);
    const much = Math.min(LAG_FAR, FORM_MAX * marchPace(near.map((i) => bySlot[i]!)));
    for (let k = near.length - 1; k >= 0 && near.length > 2; k--) {
      const sq = bySlot[near[k]!]!;
      const a = sq.anchor;
      const straight = Math.hypot(target.x - a.x, target.z - a.z);
      // Ahead of the leader in the open it saves no more than it stands ahead.
      const need = Math.max(much, Math.min(AHEAD_FAR, Math.hypot(a.x - ox, a.z - oz) + 2));
      if (straight > rest - need) continue;
      nav.heavy = isHeavy(sq.type);
      if (!nav.lineWalkableXZ(a.x, a.z, target.x, target.z)) {
        const own = nav.findPath(a, target);
        if (own === null || own.length === 0 || lengthOf(a.x, a.z, own) > rest - need) continue;
      }
      far.push(sq);
      near.splice(k, 1);
    }
  }
  const c0 = Math.cos(f0);
  const s0 = Math.sin(f0);
  const end = path[path.length - 1]!;
  const pathLen = lengthOf(ox, oz, path);
  if (pathLen < HOP) {
    nav.mover = -1;
    nav.heavy = false;
    return bySlot;
  }
  const members: Squad[] = [];
  const g: MarchGroup = {
    owner,
    heavy,
    members,
    lx: [],
    lz: [],
    orders: [],
    path,
    x: ox,
    z: oz,
    facing: f0,
    endFacing,
    speed: 0,
    pace: 1,
    radius,
    state: 'march',
    t: 0,
    stamp: Number.NaN,
  };
  const ce = Math.cos(endFacing);
  const se = Math.sin(endFacing);
  let lag = 0;
  let lagN = 0;
  for (const i of near) {
    const sq = bySlot[i]!;
    const p = plan[i]!;
    const m = motionOf(sq);
    if (p.files !== sq.files) {
      sq.files = p.files;
      assignSlots(sq, sq.anchor.x, sq.anchor.z, sq.facing);
      syncLayout(sq, m);
    }
    // The squad's own end spot: its slot around where the leader path ends, on walkable ground.
    nav.mover = sq.owner;
    nav.heavy = isHeavy(sq.type);
    let tx = end.x + p.lx * ce + p.lz * se;
    let tz = end.z - p.lx * se + p.lz * ce;
    if (foldSlot(nav, end.x, end.z, tx, tz, tmp)) {
      tx = tmp.x;
      tz = tmp.z;
    }
    m.settle = 0;
    m.group = g;
    m.groupIndex = members.length;
    m.groupPath = null;
    m.groupPathAge = 0;
    sq.moving = true;
    sq.path = [{ x: tx, z: tz }];
    sq.order = { kind: 'move', target: { x: tx, z: tz }, facing: endFacing, frontage: frontage(sq, p.files) };
    members.push(sq);
    g.lx.push(p.lx);
    g.lz.push(p.lz);
    g.orders.push(sq.order);
    if (!setsPace(sq)) continue;
    const off = behind(sq, ox + p.lx * c0 + p.lz * s0, oz - p.lx * s0 + p.lz * c0, f0);
    lag += off;
    lagN++;
  }
  nav.mover = -1;
  nav.heavy = false;
  g.pace = marchPace(members);
  // Spread out at the start of a long march: form up first.
  if (pathLen > FORM_PATH && lagN > 0 && lag / lagN > FORM_MEAN) g.state = 'form';
  return far;
}

/** Length of the way from (x, z) along `path` (m). */
function lengthOf(x: number, z: number, path: readonly Vec2[]): number {
  let l = 0;
  for (const w of path) {
    l += Math.hypot(w.x - x, w.z - z);
    x = w.x;
    z = w.z;
  }
  return l;
}

/** The squads that face away from the march turn about at once, as a squad alone does, instead of wheeling on the spot first. */
function turnAbout(nav: NavGrid, squads: readonly Squad[], near: readonly number[], path: readonly Vec2[]): void {
  let to = path[0]!;
  for (let i = 1; i < path.length && Math.hypot(to.x - from.x, to.z - from.z) < LOOK; i++) to = path[i]!;
  const f = Math.atan2(to.x - from.x, to.z - from.z);
  for (const i of near) {
    const sq = squads[i]!;
    if (sq.gun !== null || Math.abs(angleDiff(sq.facing, f)) <= ABOUT_FACE) continue;
    const m = motionOf(sq);
    syncLayout(sq, m);
    const depth = blockDepth(sq, m);
    // The rear rank must stand on open ground, seen from the front.
    const a = sq.anchor;
    if (nav.lineWalkableXZ(a.x, a.z, a.x - Math.sin(sq.facing) * depth, a.z - Math.cos(sq.facing) * depth)) aboutFace(sq, m, depth);
  }
}

const leadAt = { x: 0, z: 0, f: 0 };

/**
 * Where the leader starts: the first point along `path` (from `at`, LEAD_MAX m at most) where no squad stands
 * ahead of its slot, so nobody walks back to form up. Drops the waypoints behind it.
 */
function leadStart(squads: readonly Squad[], near: readonly number[], plan: readonly GroupSlot[], path: Vec2[], at: Vec2): typeof leadAt {
  let x = at.x;
  let z = at.z;
  let gone = 0;
  for (;;) {
    while (path.length > 1 && Math.hypot(path[0]!.x - x, path[0]!.z - z) < 1e-3) path.shift();
    const w = path[0]!;
    const d = Math.hypot(w.x - x, w.z - z);
    const f = d > 1e-3 ? Math.atan2(w.x - x, w.z - z) : leadAt.f;
    leadAt.x = x;
    leadAt.z = z;
    leadAt.f = f;
    if (d <= 1e-3 || gone >= LEAD_MAX) return leadAt;
    const c = Math.cos(f);
    const s = Math.sin(f);
    let ahead = 0;
    for (const i of near) {
      const p = plan[i]!;
      const a = squads[i]!.anchor;
      const e = (a.x - x) * s + (a.z - z) * c - p.lz;
      if (e <= LAG_FAR) ahead = Math.max(ahead, e);
    }
    if (ahead < 1) return leadAt;
    const step = Math.min(LEAD_STEP, d);
    x += (step / d) * (w.x - x);
    z += (step / d) * (w.z - z);
    gone += step;
  }
}

/** How far the squad has to go to a slot at (x, z) of a group facing `f` (m): a slot behind it comes to it, so only the way to the side counts. */
function behind(sq: Squad, x: number, z: number, f: number): number {
  const dx = x - sq.anchor.x;
  const dz = z - sq.anchor.z;
  const fwd = Math.max(0, dx * Math.sin(f) + dz * Math.cos(f));
  return Math.hypot(fwd, dx * Math.cos(f) - dz * Math.sin(f));
}

/** The lower median of `v` (sorts it in place). */
function lowerMedian(v: number[]): number {
  v.sort((a, b) => a - b);
  return v.length === 0 ? 0 : v[(v.length - 1) >> 1]!;
}

/** Farthest of the `near` squads from (cx, cz) (m). */
function worstSpread(squads: readonly Squad[], near: readonly number[], cx: number, cz: number): number {
  let d = 0;
  for (const i of near) d = Math.max(d, Math.hypot(squads[i]!.anchor.x - cx, squads[i]!.anchor.z - cz));
  return d;
}

/** Take the squad out of its group. A squad still on the group's order walks on alone to its own end spot. */
function leave(nav: NavGrid, g: MarchGroup, sq: Squad): void {
  const m = motionOf(sq);
  if (m.group === g) {
    m.group = null;
    m.groupIndex = -1;
    m.groupPath = null;
  }
  const o = sq.order;
  if (sq.destroyed || o.kind !== 'move' || !g.orders.includes(o)) return;
  const a = sq.anchor;
  const t = o.target;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  if (Math.hypot(t.x - a.x, t.z - a.z) < 0.3) sq.path = [];
  else if (nav.lineWalkableXZ(a.x, a.z, t.x, t.z)) sq.path = [{ x: t.x, z: t.z }];
  else sq.path = nav.findPath(a, t) ?? [];
  nav.mover = -1;
  nav.heavy = false;
}

/** World position of member i's slot for the leader's current pose, written to `out`. */
function slotOf(g: MarchGroup, i: number, out: Vec2): void {
  const c = Math.cos(g.facing);
  const s = Math.sin(g.facing);
  const lx = g.lx[i]!;
  const lz = g.lz[i]!;
  out.x = g.x + lx * c + lz * s;
  out.z = g.z - lx * s + lz * c;
}

/**
 * Where member i should stand now. If construction has covered the leader's
 * own spot, fall back to the nearest walkable ground until it moves on.
 */
function slotTarget(g: MarchGroup, i: number, nav: NavGrid, out: Vec2): void {
  slotOf(g, i, out);
  onGround(nav, g.x, g.z, out);
}

/** Move a slot on closed ground, or behind a wall seen from the leader at (x, z), to open ground. */
function onGround(nav: NavGrid, x: number, z: number, out: Vec2): void {
  if (foldSlot(nav, x, z, out.x, out.z, out)) return;
  if (nav.isWalkable(out.x, out.z)) return;
  if (nav.nearestWalkableInto(out.x, out.z, SNAP, snap)) {
    out.x = snap.x;
    out.z = snap.z;
  } else {
    out.x = x;
    out.z = z;
  }
}

/**
 * Where member i's slot will be LOOK m further along the leader's path. A way round a house planned to the
 * slot as it is now would run into the lee of the next one, or back.
 */
function slotAhead(g: MarchGroup, i: number, nav: NavGrid, out: Vec2): void {
  let left = LOOK;
  let x = g.x;
  let z = g.z;
  let f = g.facing;
  for (const w of g.path) {
    const d = Math.hypot(w.x - x, w.z - z);
    if (d > 1e-3) f = Math.atan2(w.x - x, w.z - z);
    const step = Math.min(1, left / Math.max(d, 1e-6));
    x += (w.x - x) * step;
    z += (w.z - z) * step;
    left -= d;
    if (left <= 0) break;
  }
  const c = Math.cos(f);
  const s = Math.sin(f);
  out.x = x + g.lx[i]! * c + g.lz[i]! * s;
  out.z = z - g.lx[i]! * s + g.lz[i]! * c;
  onGround(nav, x, z, out);
}

/** True while the squad still marches with `g` (its order unchanged, not fighting, retreating or sheltering). */
function stillIn(g: MarchGroup, i: number, sq: Squad): boolean {
  return (
    !sq.destroyed &&
    sq.garrison < 0 &&
    !sq.retreating &&
    !sq.engaged &&
    sq.order === g.orders[i] &&
    motionOf(sq).group === g &&
    !offGround(sq)
  );
}

/** Step the leader of `g` once this tick (stepMovement calls it before the anchors move). */
export function stepGroup(g: MarchGroup, nav: NavGrid, dt: number, stamp: number): void {
  if (g.stamp === stamp) return;
  g.stamp = stamp;
  // Members that engaged or took another order leave; keep the rest packed.
  const ms = g.members;
  let k = 0;
  for (let i = 0; i < ms.length; i++) {
    const sq = ms[i]!;
    if (!stillIn(g, i, sq)) {
      leave(nav, g, sq);
      continue;
    }
    ms[k] = sq;
    g.lx[k] = g.lx[i]!;
    g.lz[k] = g.lz[i]!;
    g.orders[k] = g.orders[i]!;
    motionOf(sq).groupIndex = k;
    k++;
  }
  ms.length = k;
  g.lx.length = k;
  g.lz.length = k;
  g.orders.length = k;
  if (k === 0) return;
  if (k === 1) {
    // One squad is no formation: it walks on alone.
    finish(g, nav);
    return;
  }
  g.t += dt;

  // How far the squads are from their slots. Squads far off, sprinting stragglers, priests, or squads on
  // their way round an obstacle catch up on their own and do not hold the leader back.
  let worst = 0;
  let sum = 0;
  let counted = 0;
  // The same over every member within LAG_FAR: the form-up waits on them while none is in formation.
  let worstAll = 0;
  let sumAll = 0;
  let countedAll = 0;
  nav.mover = g.owner;
  nav.heavy = g.heavy;
  for (let i = 0; i < k; i++) {
    const sq = ms[i]!;
    slotTarget(g, i, nav, tmp);
    const d = behind(sq, tmp.x, tmp.z, g.facing);
    let sprint = sprinting(sq);
    if (!sprint && d > (g.state === 'form' ? FORM_SPRINT : STRAY_FAR)) sprint = true;
    else if (sprint && d < STRAY_NEAR) sprint = false;
    setSprint(sq, sprint);
    if (d > LAG_FAR) continue;
    const det = motionOf(sq).groupPath;
    const open = det === null || det.length === 0;
    sumAll += d;
    countedAll++;
    if (d > worstAll && open) worstAll = d;
    if (sprint || !setsPace(sq)) continue;
    sum += d;
    counted++;
    if (d > worst && open) worst = d;
  }
  nav.mover = -1;
  nav.heavy = false;
  g.pace = marchPace(ms);
  const mean = counted > 0 ? sum / counted : 0;

  let form = 1;
  if (g.state === 'form') {
    form = FORM_PACE;
    // The squads in formation decide while they are most of the group; a spread group forms up as a whole.
    const most = counted * 2 >= k;
    const formMean = most ? mean : countedAll > 0 ? sumAll / countedAll : 0;
    const formWorst = most ? worst : worstAll;
    // Two squads at their slots with the rest far off are not formed up.
    const here = countedAll * 2 > k;
    if ((here && formMean < FORM_MEAN && formWorst < FORM_WORST) || g.t > FORM_MAX || countedAll === 0) {
      g.state = 'march';
      g.t = 0;
      form = 1;
    }
  }

  const path = g.path;
  if (path.length === 0) {
    finish(g, nav);
    return;
  }
  nav.mover = g.owner;
  nav.heavy = g.heavy;
  const wp = path[0]!;
  let dx = wp.x - g.x;
  let dz = wp.z - g.z;
  let d = Math.hypot(dx, dz);
  const leg = d > 1e-6 ? Math.atan2(dx, dz) : g.facing;
  let want = leg;
  if (path.length === 1 && d < Math.max(END_TURN, g.radius) && Math.abs(angleDiff(leg, g.endFacing)) <= END_TURN_MAX) want = g.endFacing;
  const turnRate = Math.min(MAX_TURN, (TURN_SWING * g.pace) / Math.max(5, g.radius));
  g.facing = turnToward(g.facing, want, turnRate * dt);
  const left = Math.abs(angleDiff(g.facing, want));
  const wheel = 1 - (1 - WHEEL_MIN) * smoothstep(WHEEL_START, WHEEL_FULL, left);
  const cohesion = 1 - (1 - LAG_MIN) * smoothstep(LAG_START, LAG_FULL, worst);
  let terrain = nav.speedFactorAt(g.x, g.z);
  if (terrain <= 0) terrain = 0.5;
  g.speed = g.pace * wheel * cohesion * terrain * form;
  let step = g.speed * dt;
  while (step > 0 && path.length > 0) {
    const w = path[0]!;
    dx = w.x - g.x;
    dz = w.z - g.z;
    d = Math.hypot(dx, dz);
    if (step >= d) {
      g.x = w.x;
      g.z = w.z;
      step -= d;
      path.shift();
    } else {
      g.x += (dx / d) * step;
      g.z += (dz / d) * step;
      step = 0;
    }
  }
  nav.mover = -1;
  nav.heavy = false;
  if (path.length === 0) finish(g, nav);
}

/** The leader is at the end: every member walks the last meters to its own end spot alone. */
function finish(g: MarchGroup, nav: NavGrid): void {
  g.speed = 0;
  const ms = g.members.slice();
  for (const sq of ms) leave(nav, g, sq);
  g.members.length = 0;
  g.lx.length = 0;
  g.lz.length = 0;
  g.orders.length = 0;
}

/**
 * Move a member's anchor for this tick (movement.ts stepAnchor, with nav.mover and nav.heavy set for
 * the squad). `speed` is the squad's full speed, `turn` its turn step this tick.
 */
export function followGroup(sq: Squad, m: SquadMotion, nav: NavGrid, dt: number, speed: number, turn: number): void {
  const g = m.group!;
  slotTarget(g, m.groupIndex, nav, tmp);
  const sx = tmp.x;
  const sz = tmp.z;
  const a = sq.anchor;
  const ex = sx - a.x;
  const ez = sz - a.z;
  const d = Math.sqrt(ex * ex + ez * ez);
  // Straight to the slot when the way is open, else round the obstacle on a short path.
  let tx = sx;
  let tz = sz;
  if (!nav.lineWalkableXZ(a.x, a.z, sx, sz)) {
    let det = m.groupPath;
    if (det !== null) {
      m.groupPathAge += dt;
      if (det.length === 0 || m.groupPathAge > PATH_AGE) det = null;
    }
    if (det === null && budget >= PATH_MIN) {
      slotAhead(g, m.groupIndex, nav, tmp);
      det = nav.findPathLimited(a, tmp, budget) ?? [];
      budget -= 1 + nav.lastExpanded;
      m.groupPathAge = 0;
    }
    while (det !== null && det.length > 0 && Math.hypot(det[0]!.x - a.x, det[0]!.z - a.z) < WAYPOINT_R) {
      // A short leg can still be the only way around a tower corner.
      if (det[1] && !nav.lineWalkable(a, det[1])) break;
      det.shift();
    }
    m.groupPath = det;
    if (det !== null && det.length > 0) {
      tx = det[0]!.x;
      tz = det[0]!.z;
    } else {
      // No way found yet: wait where it stands.
      tx = a.x;
      tz = a.z;
    }
  } else {
    m.groupPath = null;
  }
  const dx = tx - a.x;
  const dz = tz - a.z;
  const dd = Math.sqrt(dx * dx + dz * dz);
  let v = Math.min(speed, g.speed + d * CATCH_GAIN);
  let want = g.facing;
  if (dd > 1e-6) {
    const walk = Math.atan2(dx, dz);
    if (m.groupPath === null && Math.abs(angleDiff(g.facing, walk)) > BEHIND) {
      // The slot is behind: stand facing the front and let it come.
      v = 0;
    } else if (dd > FACE_WALK) {
      want = walk;
    }
  }
  sq.facing = turnToward(sq.facing, want, turn);
  if (want !== g.facing) v *= 1 - (1 - SQUAD_WHEEL_MIN) * smoothstep(15 * DEG, 60 * DEG, Math.abs(angleDiff(sq.facing, want)));
  let terrain = nav.speedFactorAt(a.x, a.z);
  if (terrain <= 0) terrain = 0.5;
  // Wait for soldiers that fall far behind (forests, bridges, crowding), as on a plain move.
  const cohesion = m.lag > 3 ? Math.max(0.3, 1 - (m.lag - 3) / 6) : 1;
  const step = v * terrain * cohesion * dt;
  if (dd <= 1e-6) return;
  if (step >= dd) {
    a.x = tx;
    a.z = tz;
  } else {
    a.x += (dx / dd) * step;
    a.z += (dz / dd) * step;
  }
}

/** Cap the squad's speed at `pace` (m/s) while its current order lasts (NaN: no cap). Army march legs use it. */
export function setPace(sq: Squad, pace: number): void {
  const m = motionOf(sq);
  m.pace = pace;
  m.paceOrder = pace === pace ? sq.order : null;
}

/** Where the squad's slot in its group march is now (null when it walks in none). Tests and render. */
export function groupSlotOf(sq: Squad): Vec2 | null {
  const m = motionOf(sq);
  if (m.group === null || groupOf(sq) === null) return null;
  const out = { x: 0, z: 0 };
  slotOf(m.group, m.groupIndex, out);
  return out;
}

/** The group march the squad walks in, or null (render and tests). */
export function groupOf(sq: Squad): MarchGroup | null {
  const m = motionOf(sq);
  return m.group !== null && m.group.orders[m.groupIndex] === sq.order ? m.group : null;
}
