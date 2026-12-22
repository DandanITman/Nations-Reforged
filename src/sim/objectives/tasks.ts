// Priest and scout tasks (docs/TECH.md section 26.2): walk to a relic and pick it up, to an enemy
// temple and stand there RELIC_STEAL_TIME to steal one, to an own temple to house the carried relic,
// or to ruins and stand there RUIN_EXPLORE_TIME to explore them. A direct order to the squad
// afterwards (Squad.manualAt) cancels its task. A target the squad cannot reach (TECH 30: TASK_FAILS
// path searches in a row that find no way nearer) ends the task with a refusal, "Cannot reach it".

import { RUIN_EXPLORE_TIME } from '../../data/objectives';
import { RELIC_STEAL_TIME } from '../../data/relics';
import { rectDistance } from '../cities/geometry';
import { hostile } from '../cities/sides';
import { doorOf } from '../economy/work';
import type { Building, Squad } from '../types';
import { leadOf } from '../units/formation';
import type { World } from '../World';
import { carriedBy, houseRelicIn, takeRelic, templeProblem } from './relics';
import { exploreRuins } from './ruins';
import type { ObjState, Task } from './state';
import { RELIC_REACH, RUIN_REACH, TASK_FAILS, TASK_PROGRESS, TASK_REPATH, TEMPLE_REACH } from './tuning';
import { refuse, walkFor } from './util';

/** What a task tells its player when it gives up. */
export const UNREACHABLE = 'Cannot reach it';

const door = { x: 0, z: 0 };

/** Give `sq` a task (replacing any it had). A `quiet` task (Auto Scout's) gives up without a refusal. */
export function setTask(world: World, st: ObjState, sq: Squad, kind: Task['kind'], target: number, quiet = false): void {
  dropTask(st, sq.id);
  st.tasks.push({ kind, squad: sq.id, target, since: world.time, t: 0, repathT: 0, fails: 0, near: Infinity, goalX: 0, goalZ: 0, quiet });
}

/** End the squad's task, if it has one. */
export function dropTask(st: ObjState, squad: number): void {
  const list = st.tasks;
  for (let i = 0; i < list.length; i++) {
    if (list[i]!.squad === squad) {
      list.splice(i, 1);
      return;
    }
  }
}

/** The task of a squad, or undefined (UI). */
export function taskOf(st: ObjState, squad: number): Task | undefined {
  return st.tasks.find((t) => t.squad === squad);
}

/** Distance from the squad's lead soldier to a building's footprint. */
function toBuilding(sq: Squad, b: Building): number {
  const lead = leadOf(sq);
  if (lead === undefined) return Infinity;
  return rectDistance(lead.pos.x, lead.pos.z, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot);
}

/** Distance from the squad's lead soldier to (x, z). */
function toPoint(sq: Squad, x: number, z: number): number {
  const lead = leadOf(sq);
  return lead === undefined ? Infinity : Math.hypot(lead.pos.x - x, lead.pos.z - z);
}

/**
 * Walk on toward (x, z) when the squad has stopped short (paths are budgeted and retried). A search
 * that finds no way, or a path ending less than TASK_PROGRESS nearer the goal than any earlier path of
 * the task (a wall, water, or a goal on blocked ground beside it), is a failure; after TASK_FAILS in a
 * row the task gives up with a refusal. False when it gave up.
 */
function approach(world: World, st: ObjState, sq: Squad, t: Task, x: number, z: number, dt: number): boolean {
  if (sq.path.length > 0) return true;
  t.repathT -= dt;
  if (t.repathT > 0) return true;
  if (Math.hypot(x - t.goalX, z - t.goalZ) > TASK_PROGRESS) {
    // A new goal (or the target moved): start measuring again.
    t.goalX = x;
    t.goalZ = z;
    t.near = Infinity;
    t.fails = 0;
  }
  const r = walkFor(world, st, sq, x, z, Math.atan2(x - sq.anchor.x, z - sq.anchor.z));
  if (r === 'wait') {
    t.repathT = 0.25;
    return true;
  }
  if (r !== 'none' && sq.order.kind === 'move') {
    const end = sq.order.target;
    const d = Math.hypot(end.x - x, end.z - z);
    if (d < t.near - TASK_PROGRESS) {
      // Nearer, if maybe not there: walk on, and look again from closer.
      t.near = d;
      t.fails = 0;
      t.repathT = TASK_REPATH;
      return true;
    }
  }
  t.fails++;
  if (t.fails >= TASK_FAILS) {
    if (!t.quiet) refuse(world, sq.owner, UNREACHABLE);
    return false;
  }
  t.repathT = r === 'none' ? 0.25 : TASK_REPATH;
  return true;
}

/** Walk on toward a building's door (false when the task gave up). */
function approachBuilding(world: World, st: ObjState, sq: Squad, t: Task, b: Building, dt: number): boolean {
  doorOf(world, b, 2, door);
  return approach(world, st, sq, t, door.x, door.z, dt);
}

/** One tick of a task. False when it is over. */
function stepTask(world: World, st: ObjState, t: Task, dt: number): boolean {
  const sq = world.getSquad(t.squad);
  if (sq === undefined || sq.destroyed || sq.manualAt > t.since || leadOf(sq) === undefined) return false;
  if (sq.retreating) return true;
  switch (t.kind) {
    case 'pick': {
      const r = world.getRelic(t.target);
      if (r === undefined || r.carrier >= 0 || carriedBy(world, sq.id) !== undefined) return false;
      if (r.temple < 0) {
        if (toPoint(sq, r.x, r.z) <= RELIC_REACH) {
          takeRelic(world, st, r, sq);
          return false;
        }
        return approach(world, st, sq, t, r.x, r.z, dt);
      }
      const b = world.getBuilding(r.temple);
      if (b === undefined) return false;
      if (toBuilding(sq, b) > TEMPLE_REACH) {
        t.t = 0;
        return approachBuilding(world, st, sq, t, b, dt);
      }
      if (b.owner === sq.owner) {
        takeRelic(world, st, r, sq);
        return false;
      }
      if (!hostile(world, b.owner, sq.owner)) return false;
      // Stealing takes a while at the temple, and not while fighting.
      if (!sq.engaged) t.t += dt;
      if (t.t < RELIC_STEAL_TIME) return true;
      takeRelic(world, st, r, sq);
      return false;
    }
    case 'house': {
      const r = carriedBy(world, sq.id);
      if (r === undefined) return false;
      const b = world.getBuilding(t.target);
      const why = templeProblem(world, b, sq);
      if (why !== null) {
        refuse(world, sq.owner, why);
        return false;
      }
      if (toBuilding(sq, b!) > TEMPLE_REACH) return approachBuilding(world, st, sq, t, b!, dt);
      houseRelicIn(world, r, sq, b!);
      return false;
    }
    case 'explore': {
      const o = world.getObjective(t.target);
      if (o === undefined || o.used) return false;
      if (toPoint(sq, o.x, o.z) > RUIN_REACH) {
        t.t = 0;
        return approach(world, st, sq, t, o.x, o.z, dt);
      }
      if (sq.moving && sq.path.length > 0) return true;
      t.t += dt;
      if (t.t < RUIN_EXPLORE_TIME) return true;
      exploreRuins(world, st, o, sq.owner);
      return false;
    }
  }
}

/** Every tick: each task walks on, waits, or finishes. */
export function stepTasks(world: World, st: ObjState, dt: number): void {
  const list = st.tasks;
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const t = list[i]!;
    if (stepTask(world, st, t, dt)) list[n++] = t;
  }
  list.length = n;
}
