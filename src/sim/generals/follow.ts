// Generals in hand-ordered attacks (docs/TECH.md section 33.x, play-test round 2): a general never
// charges. When the player orders a group that includes a general to attack a squad, a structure or a
// field work, or to attack move, the general is taken out of the order and follows the group about
// GENERAL_FOLLOW.behind meters behind its centre, on the side away from its targets. A general ordered
// to attack alone is refused. The follow ends when the group has nothing left to do (every squad gone or
// idle), the general gets another order (its manualAt moves on), or it dies, retreats or shelters.
// A group with Roman testudo foot in a fight is followed closer (cover.ts): the testudo forms only
// near the general.

import { GENERAL_FOLLOW } from '../../data/armies';
import { releaseCombat } from '../combat';
import type { Command, Squad } from '../types';
import { orderMove, type MoveCommand } from '../units/orders';
import type { World } from '../World';
import { coverPoint, type CoverPoint } from './cover';

/** One general following a group. */
interface Follow {
  general: number;
  squads: number[];
  /** Target squad (attack) or -1, and the order's target point (attack move goal, structure, work). */
  target: number;
  tx: number;
  tz: number;
  /** manualAt this module last wrote (a later one is the player's new order). */
  mark: number;
  /** Sim time of the next follow update. */
  next: number;
}

const states = new WeakMap<World, Follow[]>();

function followsOf(world: World): Follow[] {
  let list = states.get(world);
  if (list === undefined) {
    list = [];
    states.set(world, list);
  }
  return list;
}

/** Attack commands a general does not take part in (it follows instead). */
type AttackCommand = Extract<Command, { kind: 'attack' | 'attackMove' | 'attackBuilding' | 'attackFieldwork' }>;

const isGeneral = (sq: Squad): boolean => sq.type.special === 'general';

/**
 * Take the generals out of an attack command's squads (the list is changed in place). With other
 * squads in the order each general follows them from behind; a general ordered to attack alone is
 * refused with a short reason.
 */
export function takeGenerals(world: World, squads: Squad[], cmd: AttackCommand): void {
  let gens = 0;
  for (let i = 0; i < squads.length; i++) if (isGeneral(squads[i]!)) gens++;
  if (gens === 0) return;
  const generals: Squad[] = [];
  let w = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (isGeneral(sq)) generals.push(sq);
    else squads[w++] = sq;
  }
  squads.length = w;
  if (w === 0) {
    world.events.push({ kind: 'refused', owner: generals[0]!.owner, reason: 'Generals lead from behind: they do not charge' }, world.tick);
    return;
  }
  let tx = Number.NaN;
  let tz = Number.NaN;
  let target = -1;
  if (cmd.kind === 'attack') {
    target = cmd.target;
    const t = world.getSquad(cmd.target);
    if (t !== undefined) {
      tx = t.anchor.x;
      tz = t.anchor.z;
    }
  } else if (cmd.kind === 'attackMove') {
    tx = cmd.target.x;
    tz = cmd.target.z;
  } else if (cmd.kind === 'attackBuilding') {
    const b = world.getBuilding(cmd.target);
    if (b !== undefined) {
      tx = b.x;
      tz = b.z;
    }
  } else {
    const f = world.getFieldwork(cmd.fieldwork);
    if (f !== undefined) {
      tx = f.x;
      tz = f.z;
    }
  }
  const ids = squads.map((s) => s.id);
  const list = followsOf(world);
  const queued = 'queue' in cmd && cmd.queue === true;
  for (const g of generals) {
    if (g.retreating || g.garrison >= 0) continue;
    for (let i = list.length - 1; i >= 0; i--) if (list[i]!.general === g.id) list.splice(i, 1);
    if (!queued) g.queue.length = 0;
    g.manualAt = world.time;
    list.push({ general: g.id, squads: ids, target, tx, tz, mark: world.time, next: world.time });
  }
}

/** True while a squad of the group is still doing something (an order, a target or a queue). */
const busy = (sq: Squad): boolean => sq.order.kind !== 'hold' || sq.target !== -1 || sq.targetBuilding !== -1 || sq.queue.length > 0;

const one: Squad[] = [];
const group: Squad[] = [];
const cover: CoverPoint = { x: 0, z: 0, facing: 0 };
const goal = { x: 0, z: 0 };
const move: MoveCommand = { kind: 'move', squadIds: [], target: goal, facing: null, frontage: null };

/** Each tick (from stepGenerals): keep each following general behind its group. */
export function stepFollow(world: World): void {
  const list = states.get(world);
  if (list === undefined || list.length === 0) return;
  const t = world.time;
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i]!;
    const g = world.getSquad(f.general);
    if (g === undefined || g.destroyed || g.retreating || g.garrison >= 0 || g.manualAt > f.mark) {
      list.splice(i, 1);
      continue;
    }
    // The group's centre, and the centre of what it attacks.
    let gx = 0;
    let gz = 0;
    let n = 0;
    let ex = 0;
    let ez = 0;
    let m = 0;
    group.length = 0;
    for (let k = 0; k < f.squads.length; k++) {
      const sq = world.getSquad(f.squads[k]!);
      if (sq === undefined || sq.destroyed || sq.retreating || !busy(sq)) continue;
      group.push(sq);
      gx += sq.anchor.x;
      gz += sq.anchor.z;
      n++;
      const e = sq.target !== -1 ? world.getSquad(sq.target) : undefined;
      if (e !== undefined && !e.destroyed) {
        ex += e.anchor.x;
        ez += e.anchor.z;
        m++;
      }
    }
    if (n === 0) {
      list.splice(i, 1);
      continue;
    }
    // Keep the army brain off the general while the follow lasts (like an attack move).
    g.manualAt = t;
    f.mark = t;
    if (t < f.next) continue;
    f.next = t + GENERAL_FOLLOW.every;
    gx /= n;
    gz /= n;
    const ft = f.target !== -1 ? world.getSquad(f.target) : undefined;
    let tx = f.tx;
    let tz = f.tz;
    if (ft !== undefined && !ft.destroyed) {
      tx = ft.anchor.x;
      tz = ft.anchor.z;
    } else if (m > 0) {
      tx = ex / m;
      tz = ez / m;
    }
    let dx = tx - gx;
    let dz = tz - gz;
    let d = Math.hypot(dx, dz);
    if (!(d > 1)) {
      // No clear front: stay on the side of the group where the general already is.
      dx = gx - g.anchor.x;
      dz = gz - g.anchor.z;
      d = Math.hypot(dx, dz);
      if (!(d > 1)) continue;
    }
    dx /= d;
    dz /= d;
    let px = gx - dx * GENERAL_FOLLOW.behind;
    let pz = gz - dz * GENERAL_FOLLOW.behind;
    let facing = Math.atan2(dx, dz);
    // Roman testudo foot in the fight: stand close behind the heavy blocks (cover.ts).
    if (coverPoint(world, group, cover)) {
      px = cover.x;
      pz = cover.z;
      facing = cover.facing;
    }
    group.length = 0;
    const o = g.order;
    if (o.kind === 'move' ? Math.hypot(o.target.x - px, o.target.z - pz) < GENERAL_FOLLOW.slack : Math.hypot(g.anchor.x - px, g.anchor.z - pz) < GENERAL_FOLLOW.slack) continue;
    if (g.engaged) continue;
    goal.x = px;
    goal.z = pz;
    move.facing = facing;
    one[0] = g;
    one.length = 1;
    releaseCombat(world, one);
    orderMove(world.map.nav, one, move);
    one.length = 0;
  }
}
