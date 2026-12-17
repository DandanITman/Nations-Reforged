// Catching up with the army (play-test round 12): "I had an army set to conquer a city and 3 units stayed
// in base". While an attack order runs (Conquer City, Chain Conquest, Siege, Attack Area, Capture
// Objective), the army's squads are split into groups: squads within LINK of each other are one group
// (a march stray, sprinting after the box, links nobody). The main body is the group with the most
// squads in a fight (engaged, or on an attack order), else the group with the most squads, a tie going to
// the group nearer the army's goal. A squad of another group farther than LINK from every squad of the
// body is away. Away squads are never halted with the body (a fight on the march, a rally, a wait for more:
// fightBack, haltMarch, rallyBefore), and an away squad the order left idle this think (no order from the
// brain, standing still) sprints to the body. A squad the player ordered out of the army's order is not
// commandable (ctx.ts) and is left alone, as before.
// The groups are worked out once per think, before the order runs (findBody); the marks live here for
// that think only.

import type { Vec2 } from '../../core/math';
import type { ArmyOrder, Squad } from '../types';
import { setSprint } from '../units/group';
import { committed, dist, type Ctx } from './ctx';
import { moveTo, wasTold } from './drive';
import { recOf } from './state';

/** Squads within this distance of each other are one group (m). */
export const LINK = 40;
/** An away squad runs to this far short of the body's centre, on its own side (m). */
const SHORT = 20;
/** A catch-up move that ended this close to where the last one was sent (the body could not be reached) is not given again (m). */
const SAME_SPOT = 30;
/** ...counting a squad that stands this close to where that move ended. */
const ENDED = 8;

/** Orders whose squads all go to the fight. */
const ATTACK_ORDERS: ReadonlySet<ArmyOrder['kind']> = new Set(['conquer', 'chainConquest', 'siege', 'attackRegion', 'captureObjective']);

/** Group index per commandable squad (indexed like c.squads), and the main body's group. */
const group: number[] = [];
const fighting: number[] = [];
const count: number[] = [];
const near: number[] = [];
const stray: boolean[] = [];
let body = -1;
/** Squads marked away this think. */
const awaySet = new Set<Squad>();
/** Centre of the main body (valid while awaySet is not empty). */
let bodyX = 0;
let bodyZ = 0;
const goal: Vec2 = { x: 0, z: 0 };
const incoming: Squad[] = [];

/**
 * Reinforcements travel to the current formation on their own. Until they
 * arrive they don't move its centre, claim slots, or become its scouts.
 * Even a reinforcement wave larger than the original army follows this rule.
 */
export function separateReinforcements(c: Ctx): void {
  const { joining } = c.b;
  incoming.length = 0;
  if (joining.size === 0 || (!committed(c) && !catchesUp(c.army.order))) return;
  let x = 0;
  let z = 0;
  let n = 0;
  for (const sq of c.squads) {
    if (joining.has(sq.id)) continue;
    x += sq.anchor.x;
    z += sq.anchor.z;
    n++;
  }
  if (n === 0) {
    // The old formation fell or is now entirely under manual control.
    joining.clear();
    return;
  }
  const cx = x / n;
  const cz = z / n;
  n = 0;
  for (const sq of c.squads) {
    if (joining.has(sq.id)) {
      if (dist(sq.anchor.x, sq.anchor.z, cx, cz) > LINK) {
        incoming.push(sq);
        continue;
      }
      joining.delete(sq.id);
      x += sq.anchor.x;
      z += sq.anchor.z;
    }
    c.squads[n++] = sq;
  }
  c.squads.length = n;
  c.cx = x / n;
  c.cz = z / n;
}

/** True when the order sends the whole army into a fight (away squads catch up). */
export const catchesUp = (o: ArmyOrder): boolean => ATTACK_ORDERS.has(o.kind);

/** True when `sq` is away from the army's main body this think (always false outside attack orders). */
export const away = (sq: Squad): boolean => awaySet.size > 0 && awaySet.has(sq);

/** In a fight: in melee, or on an attack order. */
const inFight = (sq: Squad): boolean => sq.engaged || sq.order.kind === 'attack' || sq.order.kind === 'attackBuilding';

/** True when two squads stand within LINK of each other. */
function linked(a: Squad, b: Squad): boolean {
  if (Math.abs(a.anchor.x - b.anchor.x) > LINK || Math.abs(a.anchor.z - b.anchor.z) > LINK) return false;
  return dist(a.anchor.x, a.anchor.z, b.anchor.x, b.anchor.z) <= LINK;
}

/** True when the squad has a move order (read after an order call, so not narrowed away). */
const moving = (sq: Squad): boolean => sq.order.kind === 'move';

/** Root of group k (union-find over `group`). */
function root(k: number): number {
  while (group[k]! !== k) {
    group[k] = group[group[k]!]!;
    k = group[k]!;
  }
  return k;
}

/** Where the order takes the army (the city or the point), into goal; false when unknown. */
function goalOf(c: Ctx, o: ArmyOrder): boolean {
  let id = -1;
  if (o.kind === 'conquer' || o.kind === 'siege') id = o.city;
  else if (o.kind === 'chainConquest') id = c.b.city;
  else if (o.kind === 'attackRegion' || o.kind === 'captureObjective') {
    goal.x = o.x;
    goal.z = o.z;
    return Number.isFinite(o.x) && Number.isFinite(o.z);
  }
  const city = id >= 0 ? c.world.getCity(id) : undefined;
  if (city === undefined) return false;
  goal.x = city.x;
  goal.z = city.z;
  return true;
}

/**
 * Work out the main body and any stragglers for this think, before the attack order runs.
 */
export function findBody(c: Ctx): void {
  awaySet.clear();
  body = -1;
  const list = c.squads;
  const n = list.length;
  if (n < 2 || !catchesUp(c.army.order)) return;
  const known = goalOf(c, c.army.order);
  // March strays (march.ts: sprinting after the box, out of it) link nobody: a line of stragglers
  // does not make the box reach back to them. Unless every squad is one.
  let strays = 0;
  stray.length = n;
  for (let i = 0; i < n; i++) {
    stray[i] = recOf(c.st, list[i]!).stray;
    if (stray[i]) strays++;
  }
  if (strays === n) stray.fill(false);
  group.length = n;
  for (let i = 0; i < n; i++) group[i] = i;
  for (let i = 0; i < n; i++) {
    if (stray[i]) continue;
    const a = list[i]!;
    for (let j = i + 1; j < n; j++) {
      if (stray[j]) continue;
      if (!linked(a, list[j]!)) continue;
      const ra = root(i);
      const rb = root(j);
      if (ra !== rb) group[ra] = rb;
    }
  }
  fighting.length = n;
  count.length = n;
  near.length = n;
  fighting.fill(0);
  count.fill(0);
  near.fill(Infinity);
  let groups = 0;
  for (let i = 0; i < n; i++) {
    const r = root(i);
    if (count[r] === 0) groups++;
    count[r]!++;
    if (inFight(list[i]!)) fighting[r]!++;
    if (known) near[r] = Math.min(near[r]!, dist(list[i]!.anchor.x, list[i]!.anchor.z, goal.x, goal.z));
  }
  if (groups < 2 && (!known || !fighting[root(0)])) return;
  for (let r = 0; r < n; r++) {
    if (count[r] === 0) continue;
    if (body < 0) {
      body = r;
      continue;
    }
    const f = fighting[r]! - fighting[body]!;
    const k = count[r]! - count[body]!;
    if (f > 0 || (f === 0 && (k > 0 || (k === 0 && near[r]! < near[body]!)))) body = r;
  }
  bodyX = 0;
  bodyZ = 0;
  for (let i = 0; i < n; i++) {
    if (root(i) !== body) continue;
    bodyX += list[i]!.anchor.x;
    bodyZ += list[i]!.anchor.z;
  }
  bodyX /= count[body]!;
  bodyZ /= count[body]!;
  // A chain of reinforcements can be linked to a fight long before its tail arrives.
  // Keep those at the back coming forward without pulling shooters off live targets.
  const rear = known && fighting[body]! > 0 ? dist(bodyX, bodyZ, goal.x, goal.z) + 2 * LINK : Infinity;
  for (let i = 0; i < n; i++) {
    if (root(i) === body) {
      const sq = list[i]!;
      if (rear !== Infinity && !inFight(sq) && sq.target < 0 && dist(sq.anchor.x, sq.anchor.z, goal.x, goal.z) > rear) awaySet.add(sq);
      continue;
    }
    let out = true;
    for (let j = 0; j < n && out; j++) if (root(j) === body && linked(list[i]!, list[j]!)) out = false;
    if (out) awaySet.add(list[i]!);
  }
}

/**
 * After the order ran: every away squad it left idle (no order from the brain this think, standing
 * still, out of any fight) sprints to the main body, stopping SHORT of its centre on its own side; the
 * order takes it on from there. `skip`: a squad to leave alone (the general on his rally ride).
 */
export function catchUp(c: Ctx, skip: number): void {
  for (const sq of incoming) {
    if (sq.engaged || sq.id === skip) continue;
    const dx = sq.anchor.x - c.cx;
    const dz = sq.anchor.z - c.cz;
    const f = SHORT / Math.max(SHORT, Math.hypot(dx, dz));
    if (moveTo(c.world, c.st, sq, c.cx + dx * f, c.cz + dz * f, Number.NaN) && moving(sq)) setSprint(sq, true);
  }
  incoming.length = 0;
  if (awaySet.size === 0) return;
  catchUpAll(c, skip);
  // The marks hold for this think only.
  awaySet.clear();
}

function catchUpAll(c: Ctx, skip: number): void {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!awaySet.has(sq) || sq.id === skip || wasTold(sq)) continue;
    if (inFight(sq) || sq.order.kind === 'move' || sq.path.length > 0) continue;
    const d = dist(sq.anchor.x, sq.anchor.z, bodyX, bodyZ);
    if (d <= SHORT) continue;
    const x = bodyX + ((sq.anchor.x - bodyX) / d) * SHORT;
    const z = bodyZ + ((sq.anchor.z - bodyZ) / d) * SHORT;
    // The last catch-up move ended short of the body (it cannot be reached from here): not again.
    const r = recOf(c.st, sq);
    if (r.kind === 'move' && r.at >= sq.manualAt && dist(r.gx, r.gz, x, z) < SAME_SPOT && dist(sq.anchor.x, sq.anchor.z, r.ex, r.ez) < ENDED && dist(r.gx, r.gz, r.ex, r.ez) > ENDED) continue;
    if (moveTo(c.world, c.st, sq, x, z, Number.NaN) && moving(sq)) setSprint(sq, true);
  }
}
