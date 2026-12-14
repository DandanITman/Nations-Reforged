// Command handling for squads: move, stop and formation (docs/TECH.md section 9). Every squad runs.

import { isHeavy } from '../nav/heavy';
import type { NavGrid } from '../nav/NavGrid';
import type { Vec2 } from '../../core/math';
import type { Command, FormationKind, Squad } from '../types';
import { frontageOf, planGroupMove, usesFormation } from './formation';
import { startGroup } from './group';
import { motionOf, syncLayout } from './motion';
import { assignSlots } from './slots';

export type MoveCommand = Extract<Command, { kind: 'move' }>;

/**
 * Plan a group move, then give each squad its slot, layout and path. Two or more military squads
 * march as one formation (units/group.ts). Squads sheltered in a Town Hall (the town bell) stay
 * inside until the bell stops. Clears each squad's order queue.
 */
export function orderMove(nav: NavGrid, squads: readonly Squad[], cmd: MoveCommand): void {
  // A NaN or infinite value would spread into anchors and soldiers for good: drop or default it.
  if (!Number.isFinite(cmd.target.x) || !Number.isFinite(cmd.target.z)) return;
  if (squads.some((s) => s.garrison >= 0)) squads = squads.filter((s) => s.garrison < 0);
  if (squads.length === 0) return;
  const facing = cmd.facing !== null && Number.isFinite(cmd.facing) ? cmd.facing : null;
  const frontage = cmd.frontage !== null && Number.isFinite(cmd.frontage) ? cmd.frontage : null;
  const plan = planGroupMove(squads, cmd.target, facing, frontage);
  for (const sq of squads) sq.queue.length = 0;
  const frontOf = (sq: Squad, files: number): number | null => (frontage === null ? null : frontageOf(files, sq.formation, sq.type.spacing));
  // Two or more military squads march as one formation (group.ts); squads too far off walk alone.
  const alone = usesFormation(squads) ? startGroup(nav, squads, plan, cmd.target, frontOf) : squads;
  if (alone.length === 0) return;
  for (const slot of plan) {
    const sq = alone.find((s) => s.id === slot.squadId);
    if (sq === undefined) continue;
    moveSquadTo(nav, sq, slot.target, slot.facing, slot.files, frontOf(sq, slot.files));
  }
}

/**
 * One squad's part of a move: take `files`, path to `target` and set the move order (facing and
 * frontage as given). No path: the squad holds. Leaves the order queue alone (units/queue.ts runs
 * queued moves through here). Returns true when the squad got a move order.
 */
export function moveSquadTo(nav: NavGrid, sq: Squad, target: Vec2, facing: number, files: number, frontage: number | null): boolean {
  const m = motionOf(sq);
  if (files !== sq.files) {
    sq.files = files;
    assignSlots(sq, sq.anchor.x, sq.anchor.z, sq.facing);
    syncLayout(sq, m);
  }
  m.settle = 0;
  sq.moving = true;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const path = nav.findPath(sq.anchor, target);
  nav.mover = -1;
  nav.heavy = false;
  if (path === null || path.length === 0) {
    // No walkable ground near the squad: stay put.
    sq.path = [];
    sq.order = { kind: 'hold' };
    return false;
  }
  const end = path[path.length - 1]!;
  sq.path = path;
  sq.order = { kind: 'move', target: { x: end.x, z: end.z }, facing, frontage };
  return true;
}

/** Halt where the soldiers stand: the anchor moves to the best fit of the living soldiers. Clears the order queue. */
export function orderStop(sq: Squad): void {
  if (sq.garrison >= 0) return;
  sq.queue.length = 0;
  const m = motionOf(sq);
  syncLayout(sq, m);
  const c = Math.cos(sq.facing);
  const s = Math.sin(sq.facing);
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    const lx = m.ox[so.slot] ?? 0;
    const lz = m.oz[so.slot] ?? 0;
    sx += so.pos.x - (lx * c + lz * s);
    sz += so.pos.z - (-lx * s + lz * c);
    n++;
  }
  if (n > 0) {
    sq.anchor.x = sx / n;
    sq.anchor.z = sz / n;
  }
  sq.path = [];
  sq.order = { kind: 'hold' };
  sq.moving = true;
  m.settle = 0;
  m.jumped = true;
}

/** Switch tight or loose in place. Files stay; spacing changes. */
export function orderFormation(sq: Squad, formation: FormationKind): void {
  if (sq.formation === formation) return;
  sq.formation = formation;
  if (sq.order.kind === 'move' && sq.order.frontage !== null) {
    sq.order.frontage = frontageOf(sq.files, formation, sq.type.spacing);
  }
  sq.moving = true;
  motionOf(sq).settle = 0;
}
