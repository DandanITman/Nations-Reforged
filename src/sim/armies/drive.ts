// Driving squads (docs/TECH.md section 24.2): the brain gives its squads the same internal orders the
// player's commands use (orderMove, orderStop, orderAttack, orderAttackBuilding, orderStance),
// remembers what it told each one so it does not repeat itself, and never moves a soldier itself.
// Orders come out of a per-tick budget; an order that does not fit is given on a later think.
// A new goal near the end of the path the squad already walks reuses that path (no
// search), and a goal its region cannot reach is remembered with where the search ended, until the grid
// changes in a way that matters, so the next order to it goes there without looking again.

import type { Vec2 } from '../../core/math';
import { orderAttack, orderAttackBuilding, orderStance, releaseCombat } from '../combat';
import { hostile } from '../cities';
import { squadCombatOf } from '../combat/state';
import { isHeavy } from '../nav/heavy';
import type { NavGrid } from '../nav/NavGrid';
import type { Squad, Stance } from '../types';
import { standsBeside } from '../units/avoid';
import { groupOf } from '../units/group';
import { motionOf } from '../units/motion';
import { orderMove, orderStop, type MoveCommand } from '../units/orders';
import type { World } from '../World';
import { roleOf } from './ctx';
import { recOf, type ArmiesState } from './state';

/** A new goal within this distance of the one given is the same goal (m). */
const SAME_GOAL = 2.5;
/** A squad walking to a goal is not sent again to one that moved less than this (m). */
const GOING_GOAL = 5;
/** A squad standing this far from where its last move ended was pulled away (a chase) (m). */
const DIVERTED = 7;
/** Goals are snapped onto walkable ground within this distance (m). */
const SNAP = 14;
/**
 * A goal this close to the end of the squad's current path reuses that path (m). Goals under GOING_GOAL
 * from the last one never reach here; this covers the goals that drift a little further.
 */
const REUSE = 8;
/** A path ending this far short of its goal did not reach it (m). */
const LOST_SLACK = 4;
/** Most unreachable goals remembered per world. */
const LOST_MAX = 512;

const one: Squad[] = [];
const goal: Vec2 = { x: 0, z: 0 };
const cmd: MoveCommand = { kind: 'move', squadIds: [], target: goal, facing: null, frontage: null };

/**
 * The general covering a Roman testudo this think (brain.ts, generals/cover.ts), or -1: every move the
 * order gives him goes to the cover point instead, so he stays close behind the heavy foot.
 */
let coverId = -1;
let coverX = 0;
let coverZ = 0;
let coverF = 0;

/** Send squad `id` to (x, z) facing `f` whenever this think moves it (until clearCover). */
export function setCover(id: number, x: number, z: number, f: number): void {
  coverId = id;
  coverX = x;
  coverZ = z;
  coverF = f;
}

export function clearCover(): void {
  coverId = -1;
}

/** The path a moveTo planned for each squad, and the nav version it was planned on. */
interface Planned {
  path: Vec2[] | null;
  version: number;
}
const planned = new WeakMap<Squad, Planned>();

/**
 * A goal cell some region cannot reach: one cell of that region (`from`), where the search ended
 * instead (x, z, cell `end`) and the nav version it was last checked on. Keyed by goal cell and mover.
 */
interface Lost {
  from: number;
  end: number;
  x: number;
  z: number;
  version: number;
}
const losts = new WeakMap<World, Map<number, Lost>>();

/** Key of a goal cell for the current nav.mover and nav.heavy. */
const lostKey = (nav: NavGrid, cell: number): number => cell * 512 + (nav.mover + 1) * 2 + (nav.heavy ? 1 : 0);

/**
 * A goal the squad's region is known not to reach: move `goal` to where the search to it ended. An
 * entry stands until the grid changes so that the goal becomes reachable, the end point does not, or
 * another cell nearer the goal joins the region (checked once per nav version, without a search).
 * Uses nav.mover and nav.heavy as set.
 */
function lostGoal(world: World, nav: NavGrid, sq: Squad): void {
  const map = losts.get(world);
  if (map === undefined) return;
  const gi = nav.cellAt(goal.x, goal.z);
  const key = lostKey(nav, gi);
  const e = map.get(key);
  if (e === undefined) return;
  if (e.version !== nav.version) {
    // Dropped when the goal became reachable, the end point did not stay reachable, or a nearer cell opened.
    if (nav.connected(e.from, gi) || !nav.connected(e.from, e.end) || nav.nearestConnected(e.from, gi) !== e.end) {
      map.delete(key);
      return;
    }
    e.version = nav.version;
  }
  if (!nav.connected(nav.cellAt(sq.anchor.x, sq.anchor.z), e.from)) return;
  goal.x = e.x;
  goal.z = e.z;
}

/** After a search from cell `from` to `goal`: remember the goal when the squad's region cannot reach it. */
function noteLost(world: World, nav: NavGrid, sq: Squad, from: number): void {
  if (sq.order.kind !== 'move') return;
  const end = sq.order.target;
  if (Math.hypot(end.x - goal.x, end.z - goal.z) < LOST_SLACK) return;
  const gi = nav.cellAt(goal.x, goal.z);
  // Only an open goal cell in another region: then where the search ends depends on the region alone.
  if (gi < 0 || !nav.isWalkable(goal.x, goal.z) || !nav.connected(from, from) || nav.connected(from, gi)) return;
  const ei = nav.cellAt(end.x, end.z);
  if (!nav.connected(from, ei)) return;
  let map = losts.get(world);
  if (map === undefined) {
    map = new Map();
    losts.set(world, map);
  }
  if (map.size >= LOST_MAX) map.delete(map.keys().next().value!);
  map.set(lostKey(nav, gi), { from, end: ei, x: end.x, z: end.z, version: nav.version });
}

/**
 * True when the squad walks a path moveTo planned on this nav version, ending within REUSE of `goal`,
 * with a straight walkable last leg to it. Uses nav.mover and nav.heavy as set.
 */
function reusable(nav: NavGrid, sq: Squad): boolean {
  const p = planned.get(sq);
  const path = sq.path;
  if (p === undefined || p.path !== path || p.version !== nav.version || path.length === 0) return false;
  if (sq.garrison >= 0 || sq.order.kind !== 'move' || groupOf(sq) !== null) return false;
  const end = path[path.length - 1]!;
  if (Math.hypot(end.x - goal.x, end.z - goal.z) > REUSE) return false;
  const from = path.length > 1 ? path[path.length - 2]! : sq.anchor;
  return nav.lineWalkableXZ(from.x, from.z, goal.x, goal.z);
}

/** Squads the brain addressed this think (an order given, or left on the one it gave): catchup.ts leaves them alone. */
const told = new Set<Squad>();

/** A new think: no squad addressed yet. */
export function beginTold(): void {
  told.clear();
}

/** True when the brain addressed `sq` this think (moveTo, attackSquad, attackStructure, halt). */
export const wasTold = (sq: Squad): boolean => told.has(sq);

/** The squad is right as it is this think: nothing else gives it an order. */
export function letBe(sq: Squad): void {
  told.add(sq);
}

/** A general never turns back this soon after he set out (s), unless he was hit this recently (s) or an enemy is this near (m). */
const GENERAL_TURN = 5;
const GENERAL_DANGER = 20;

/** The way a general last set out (unit vector) and when. */
interface Way {
  x: number;
  z: number;
  at: number;
}
const ways = new WeakMap<Squad, Way>();

function inDanger(world: World, sq: Squad): boolean {
  if (world.time - squadCombatOf(sq).attackedAt < GENERAL_TURN) return true;
  for (const e of world.squads) {
    if (e.destroyed || e.garrison >= 0 || e.type.role !== 'military' || Math.hypot(e.anchor.x - sq.anchor.x, e.anchor.z - sq.anchor.z) > GENERAL_DANGER) continue;
    if (hostile(world, sq.owner, e.owner)) return true;
  }
  return false;
}

/**
 * True when a general may not turn back yet: his place follows the army, whose centre jumps as squads fight
 * and fall. Forced moves (his rally ride, a run out of a fight) do not ask.
 */
function tooSoon(world: World, sq: Squad, x: number, z: number): boolean {
  const a = sq.anchor;
  const d = Math.max(1e-6, Math.hypot(x - a.x, z - a.z));
  const hx = (x - a.x) / d;
  const hz = (z - a.z) / d;
  const w = ways.get(sq);
  const back = w === undefined || hx * w.x + hz * w.z < 0;
  if (w !== undefined && back && world.time - w.at < GENERAL_TURN && !inDanger(world, sq)) return true;
  ways.set(sq, { x: hx, z: hz, at: back || sq.order.kind !== 'move' ? world.time : w.at });
  return false;
}

/**
 * Send a squad to (x, z), facing `facing` at the end (NaN: along its way). A squad already going there, or standing where that order ended, is
 * left alone. A squad in melee is not pulled out unless `force`. Returns false when the order was
 * not given (order or path budget spent, or in melee).
 */
export function moveTo(world: World, st: ArmiesState, sq: Squad, x: number, z: number, facing: number, force = false): boolean {
  if (sq.id === coverId) {
    x = coverX;
    z = coverZ;
    facing = coverF;
  }
  told.add(sq);
  const r = recOf(st, sq);
  if (r.kind === 'move' && r.at >= sq.manualAt && Math.abs(r.gx - x) < SAME_GOAL && Math.abs(r.gz - z) < SAME_GOAL) {
    if (sq.order.kind === 'move') return true;
    // Standing where the order ended, or beside it when another block stood there (units/avoid.ts).
    if (sq.order.kind === 'hold' && sq.targetBuilding === -1) {
      if (Math.hypot(sq.anchor.x - r.ex, sq.anchor.z - r.ez) < DIVERTED || standsBeside(sq, r.ex, r.ez, DIVERTED)) return true;
    }
  }
  // A squad already on its way to a goal less than GOING_GOAL m off is left on its way (no path spam).
  if (r.kind === 'move' && r.at >= sq.manualAt && sq.order.kind === 'move' && Math.hypot(r.gx - x, r.gz - z) < GOING_GOAL) return true;
  if (sq.engaged && !force) return false;
  if (st.ordersLeft <= 0) return false;
  if (!force && roleOf(sq) === 'general' && tooSoon(world, sq, x, z)) return true;
  const nav = world.map.nav;
  nav.mover = sq.owner;
  if (!nav.nearestWalkableInto(x, z, SNAP, goal)) {
    goal.x = x;
    goal.z = z;
  }
  nav.heavy = isHeavy(sq.type);
  lostGoal(world, nav, sq);
  const reuse = reusable(nav, sq);
  const from = nav.cellAt(sq.anchor.x, sq.anchor.z);
  nav.mover = -1;
  nav.heavy = false;
  // A reused path costs no search, so it does not wait for the path budget.
  if (!reuse && st.pathLeft <= 0) return false;
  st.ordersLeft--;
  cmd.facing = facing === facing ? facing : null;
  one[0] = sq;
  one.length = 1;
  releaseCombat(world, one);
  if (reuse) {
    reusePath(sq, facing);
    st.pathLeft -= 1;
  } else {
    nav.lastExpanded = 0;
    orderMove(nav, one, cmd);
    st.pathLeft -= 1 + nav.lastExpanded;
    let p = planned.get(sq);
    if (p === undefined) {
      p = { path: null, version: 0 };
      planned.set(sq, p);
    }
    p.path = sq.order.kind === 'move' ? sq.path : null;
    p.version = nav.version;
    nav.mover = sq.owner;
    nav.heavy = isHeavy(sq.type);
    noteLost(world, nav, sq, from);
    nav.mover = -1;
    nav.heavy = false;
  }
  one.length = 0;
  r.kind = 'move';
  r.gx = x;
  r.gz = z;
  r.facing = facing;
  r.target = -1;
  r.at = world.time;
  if (sq.order.kind === 'move') {
    r.ex = sq.order.target.x;
    r.ez = sq.order.target.z;
  } else {
    r.ex = sq.anchor.x;
    r.ez = sq.anchor.z;
  }
  return true;
}

/**
 * The squad takes `goal` at the end of the path it walks (reusable said yes): the same order orderMove
 * would give one squad with no frontage (facing as given, else along its way), without a search.
 */
function reusePath(sq: Squad, facing: number): void {
  const path = sq.path;
  path[path.length - 1] = { x: goal.x, z: goal.z };
  const a = sq.anchor;
  const f = facing === facing ? facing : Math.hypot(goal.x - a.x, goal.z - a.z) > 0.5 ? Math.atan2(goal.x - a.x, goal.z - a.z) : sq.facing;
  sq.queue.length = 0;
  motionOf(sq).settle = 0;
  sq.moving = true;
  sq.order = { kind: 'move', target: { x: goal.x, z: goal.z }, facing: f, frontage: null };
}

/** True when the squad's last move from the brain has ended (it stands at or near the goal, or beside it when another block stood there). */
export function arrived(st: ArmiesState, sq: Squad, near = 8): boolean {
  const r = recOf(st, sq);
  if (r.kind !== 'move') return false;
  const going = sq.order.kind === 'move' || sq.path.length > 0;
  const within = going ? 1.5 : near;
  return Math.hypot(sq.anchor.x - r.ex, sq.anchor.z - r.ez) < within || standsBeside(sq, r.ex, r.ez, within);
}

/** A forced attack would make reactive squads chase regardless of their chosen stance.
 * They still move to the army's positions and acquire enemies by their own combat rules. */
export function usesOwnTargets(sq: Squad): boolean {
  return sq.stanceWish === 'standGround' || sq.stanceWish === 'defensive' || sq.stanceWish === 'holdFire';
}

/** Attack an enemy squad (the player's attack order). Returns false when not given or refused. */
export function attackSquad(world: World, st: ArmiesState, sq: Squad, target: number): boolean {
  if (usesOwnTargets(sq)) return false;
  told.add(sq);
  const r = recOf(st, sq);
  if (r.kind === 'attack' && r.target === target && r.at >= sq.manualAt && sq.order.kind === 'attack' && sq.order.target === target) return true;
  if (st.ordersLeft <= 0) return false;
  st.ordersLeft--;
  one[0] = sq;
  one.length = 1;
  orderAttack(world, one, target);
  one.length = 0;
  if (sq.order.kind !== 'attack' || sq.order.target !== target) return false;
  r.kind = 'attack';
  r.target = target;
  r.at = world.time;
  return true;
}

/** Attack a structure (wall piece, gate, tower, fort, Town Hall). Returns false when not given or refused. */
export function attackStructure(world: World, st: ArmiesState, sq: Squad, building: number): boolean {
  if (sq.stanceWish === 'holdFire') return false;
  told.add(sq);
  const r = recOf(st, sq);
  if (r.kind === 'building' && r.target === building && r.at >= sq.manualAt && sq.order.kind === 'attackBuilding') return true;
  if (st.ordersLeft <= 0) return false;
  st.ordersLeft--;
  one[0] = sq;
  one.length = 1;
  orderAttackBuilding(world, one, building);
  one.length = 0;
  if (sq.order.kind !== 'attackBuilding') return false;
  r.kind = 'building';
  r.target = building;
  r.at = world.time;
  return true;
}

/** Stop a march where it stands. A raid may also end a torch attack here. */
export function halt(world: World, st: ArmiesState, sq: Squad, order: 'move' | 'attackBuilding' = 'move'): void {
  told.add(sq);
  if (sq.order.kind !== order || sq.engaged) return;
  const r = recOf(st, sq);
  if (st.ordersLeft <= 0) return;
  st.ordersLeft--;
  one[0] = sq;
  one.length = 1;
  releaseCombat(world, one);
  one.length = 0;
  orderStop(sq);
  r.kind = 'move';
  r.gx = sq.anchor.x;
  r.gz = sq.anchor.z;
  r.ex = sq.anchor.x;
  r.ez = sq.anchor.z;
  r.facing = Number.NaN;
  r.target = -1;
  r.at = world.time;
}

/** Role and task defaults only apply until the player chooses a stance. */
export function setStance(sq: Squad, stance: Stance): void {
  stance = sq.stanceWish ?? stance;
  if (sq.stance === stance) return;
  one[0] = sq;
  one.length = 1;
  orderStance(one, stance);
  one.length = 0;
}
