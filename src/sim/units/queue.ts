// Shift queue for squad orders (docs/TECH.md section 32, play-test round 1). A command sent with
// `queue` (Shift held) adds a move, attack move, attack or structure attack to the end of each
// squad's queue; an idle squad starts it now. When the running order ends (the squad holds), the
// next entry starts. Every order that is not queued clears the queue: the order primitives
// (orderMove, orderStop, orderAttack, orderAttackBuilding) do it, so the army brain, the bell,
// field works and the player's own plain orders all end a queue. A retreating squad drops its queue.

import type { Vec2 } from '../../core/math';
import { hostile } from '../cities/sides';
import { orderAttack, orderAttackBuilding, releaseCombat } from '../combat';
import { attacksSquads } from '../combat/siege';
import { siegeOf } from '../combat/siegeState';
import { squadCombatOf } from '../combat/state';
import type { Command, QueuedOrder, Squad } from '../types';
import type { World } from '../World';
import { frontageOf, planGroupMove, type GroupSlot } from './formation';
import { moveSquadTo } from './orders';

/** Most orders a squad keeps waiting. Later ones are dropped. */
export const QUEUE_MAX = 8;

type QueueMove = Extract<Command, { kind: 'move' }> | Extract<Command, { kind: 'attackMove' }>;

const one: Squad[] = [];

/** Where the squad will stand when its current order and queue are done (x, z, facing written to `out`). */
export function queueEnd(world: World, sq: Squad, out: { x: number; z: number; facing: number }): void {
  out.facing = sq.facing;
  for (let i = sq.queue.length - 1; i >= 0; i--) {
    const e = sq.queue[i]!;
    if (e.kind === 'move') {
      out.x = e.x;
      out.z = e.z;
      out.facing = e.facing;
      return;
    }
    if (pointOf(world, e.kind, e.target, out)) return;
  }
  const o = sq.order;
  if (o.kind === 'move') {
    const sw = o.sweep;
    out.x = sw !== undefined ? sw.x : o.target.x;
    out.z = sw !== undefined ? sw.z : o.target.z;
    out.facing = o.facing;
    return;
  }
  if (o.kind === 'attack' || o.kind === 'attackBuilding') {
    if (o.sweep !== undefined) {
      out.x = o.sweep.x;
      out.z = o.sweep.z;
      out.facing = o.sweep.facing;
      return;
    }
    if (pointOf(world, o.kind, o.target, out)) return;
  }
  out.x = sq.anchor.x;
  out.z = sq.anchor.z;
}

/** Position of an attack target (squad anchor or building centre). False when it is gone. */
function pointOf(world: World, kind: 'attack' | 'attackBuilding', id: number, out: { x: number; z: number }): boolean {
  if (kind === 'attack') {
    const t = world.getSquad(id);
    if (t === undefined || t.destroyed) return false;
    out.x = t.anchor.x;
    out.z = t.anchor.z;
    return true;
  }
  const b = world.getBuilding(id);
  if (b === undefined || b.state === 'razed') return false;
  out.x = b.x;
  out.z = b.z;
  return true;
}

/** True when nothing runs and nothing waits: a queued order would start now. */
export function isIdle(sq: Squad): boolean {
  return sq.queue.length === 0 && readyForNext(sq);
}

/** The running order is done: a plain hold, no path, no field work target. */
function readyForNext(sq: Squad): boolean {
  return sq.order.kind === 'hold' && sq.order.sweep === undefined && sq.path.length === 0 && siegeOf(sq).work === -1;
}

/**
 * Group slots for a queued move: planGroupMove from where each squad's chain ends (input uses it for
 * the markers too). Squads that start now plan from their anchors: the `idle` ids, or without them
 * idle squads and civil units with a job (they drop it).
 */
export function planQueuedMove(
  world: World,
  squads: readonly Squad[],
  target: Vec2,
  facing: number | null,
  frontage: number | null,
  idle?: ReadonlySet<number>,
): GroupSlot[] {
  const from = new Map<number, Vec2>();
  for (const sq of squads) {
    if (idle !== undefined ? idle.has(sq.id) : sq.job !== null || isIdle(sq)) continue;
    const p = { x: 0, z: 0, facing: 0 };
    queueEnd(world, sq, p);
    from.set(sq.id, p);
  }
  return planGroupMove(squads, target, facing, frontage, from);
}

/**
 * Drop a civil unit's job for a queued order (a citizen with a job moves now, like a plain move).
 * Returns true when the squad should start now: it had a job or is idle.
 */
function startsNow(sq: Squad): boolean {
  if (sq.job !== null) {
    sq.job = null;
    sq.jobQueue.length = 0;
    sq.queue.length = 0;
    return true;
  }
  return isIdle(sq);
}

/** Add `e` to the end of the queue (dropped past QUEUE_MAX). */
function push(sq: Squad, e: QueuedOrder): void {
  if (sq.queue.length < QUEUE_MAX) sq.queue.push(e);
}

/** A queued move (`sweep`: an attack move, military squads only). Plans once from the chain ends. */
export function queueMove(world: World, squads: readonly Squad[], cmd: QueueMove, sweep: boolean): void {
  if (!Number.isFinite(cmd.target.x) || !Number.isFinite(cmd.target.z)) return;
  const list = squads.filter((sq) => !sq.destroyed && sq.garrison < 0 && (!sweep || sq.type.role === 'military'));
  if (list.length === 0) return;
  const facing = cmd.facing !== null && Number.isFinite(cmd.facing) ? cmd.facing : null;
  const frontage = cmd.frontage !== null && Number.isFinite(cmd.frontage) ? cmd.frontage : null;
  const now = new Set<number>();
  for (const sq of list) {
    sq.manualAt = world.time;
    if (startsNow(sq)) now.add(sq.id);
  }
  const plan = planQueuedMove(world, list, cmd.target, facing, frontage, now);
  for (const slot of plan) {
    const sq = list.find((s) => s.id === slot.squadId);
    if (sq === undefined) continue;
    const e: QueuedOrder = {
      kind: 'move',
      x: slot.target.x,
      z: slot.target.z,
      facing: slot.facing,
      files: slot.files,
      frontage: frontage === null ? null : frontageOf(slot.files, sq.formation, sq.type.spacing),
    };
    if (sweep) e.sweep = true;
    if (now.has(sq.id)) startEntry(world, sq, e);
    else push(sq, e);
  }
}

/** A queued attack on an enemy squad. Squads that cannot fight it skip it. */
export function queueAttack(world: World, squads: readonly Squad[], target: number): void {
  const t = world.getSquad(target);
  if (t === undefined || t.destroyed) return;
  for (const sq of squads) {
    if (sq.destroyed || sq.garrison >= 0 || !attacksSquads(sq) || !hostile(world, sq.owner, t.owner)) continue;
    sq.manualAt = world.time;
    const e: QueuedOrder = { kind: 'attack', target };
    if (startsNow(sq)) startEntry(world, sq, e);
    else push(sq, e);
  }
}

/** A queued attack on an enemy structure. */
export function queueAttackBuilding(world: World, squads: readonly Squad[], target: number): void {
  const b = world.getBuilding(target);
  if (b === undefined || b.state === 'razed') return;
  for (const sq of squads) {
    if (sq.destroyed || sq.garrison >= 0 || !hostile(world, sq.owner, b.owner)) continue;
    sq.manualAt = world.time;
    const e: QueuedOrder = { kind: 'attackBuilding', target };
    if (startsNow(sq)) startEntry(world, sq, e);
    else push(sq, e);
  }
}

/** Start one entry. True when the squad took it (a move with a path, an attack on a valid target). */
function startEntry(world: World, sq: Squad, e: QueuedOrder): boolean {
  one.length = 0;
  one.push(sq);
  let ok = false;
  if (e.kind === 'move') {
    releaseCombat(world, one);
    ok = moveSquadTo(world.map.nav, sq, { x: e.x, z: e.z }, e.facing, e.files, e.frontage);
    const o = sq.order;
    if (ok && e.sweep === true && o.kind === 'move') {
      // An attack move leg (combat/sweep.ts): scan in this tick's combat step.
      o.sweep = { x: o.target.x, z: o.target.z, facing: o.facing, frontage: o.frontage, skip: -1, skipUntil: -1, fromX: sq.anchor.x, fromZ: sq.anchor.z };
      squadCombatOf(sq).retargetT = 0;
    }
  } else if (e.kind === 'attack') {
    orderAttack(world, one, e.target, undefined, true);
    ok = sq.order.kind === 'attack';
  } else {
    orderAttackBuilding(world, one, e.target, undefined, true);
    ok = sq.order.kind === 'attackBuilding';
  }
  one.length = 0;
  return ok;
}

/**
 * Each tick after movement: a squad whose order is done starts its next queued order (entries that
 * cannot start are dropped). An army keeps off a squad while its queue waits. Retreating squads drop
 * their queue. Loops world.squads in order; nothing allocates unless an order starts.
 */
export function stepOrderQueues(world: World): void {
  const list = world.squads;
  for (let i = 0; i < list.length; i++) {
    const sq = list[i]!;
    if (sq.queue.length === 0) continue;
    if (sq.destroyed || sq.retreating) {
      sq.queue.length = 0;
      continue;
    }
    if (sq.garrison >= 0) continue;
    if (sq.army >= 0) sq.manualAt = world.time;
    if (!readyForNext(sq)) continue;
    while (sq.queue.length > 0) {
      const e = sq.queue.shift()!;
      if (startEntry(world, sq, e)) {
        sq.manualAt = world.time;
        break;
      }
    }
  }
}
