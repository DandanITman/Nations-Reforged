// The general's pre-battle rally (docs/TECH.md section 33.x, play-test round 2). Before an order's
// first attack (Conquer City's breach, Siege's ring, Front Line's first push, Attack Area's first
// fight, Capture Objective's last approach) an army with a living general that has formed up, with no
// enemy near, holds while the general rides at a canter along a lane a few meters in front of its
// squads. Each squad cheers (SoldierAction 'cheer', staggered per soldier) as he passes. He stops in
// front of the army's middle, faces the target and points his sword ('point'); the whole army cheers
// once more, Inspire is cast when its auto-cast is on and it is ready, and the order goes on.
//
// The order handlers ask through rallyBefore (true: hold this think); the ride itself runs every tick
// (stepRallies). Enemies seen within RALLY.clear, or any squad of the army attacked, end it at once.
// It runs at most once per order (Brain.serial); armies without a general skip it. Morale is gone
// from the game (GDD 9.10), so the rally is a show plus the Inspire cast. A handler may ask with only
// part of the army in c.squads (Conquer City's storm group, while its archers and engines work at the
// walls, play-test round 8): only those squads are passed, and only they (and the general) count as
// threatened or attacked.

import { RALLY } from '../../data/armies';
import { squadCombatOf } from '../combat/state';
import * as generals from '../generals';
import type { Army, Soldier, Squad } from '../types';
import { frontageOf } from '../units/formation';
import type { World } from '../World';
import { away } from './catchup';
import { commandable, dist, roleOf, type Ctx } from './ctx';
import { halt, moveTo } from './drive';
import { armiesOf, type Brain } from './state';

/** Attacks on the army this recently (s) keep a rally from starting. */
const ATTACKED_RECENT = 5;
/** The general is at a ride point within this distance (m)... */
const AT_POINT = 4;
/** ...and is sent on to the next one this far before the lane's end and the wheel (m). */
const CUT = 7;
/** The lane reaches this far past the outer squads, so a cut corner still passes them (m). */
const LANE_OUT = 3;
/** The wheel after the lane: this far out past the lane's end and forward of it (m). */
const WHEEL = 6;
/** The flank point before the lane stands this far behind it (m). */
const FLANK_BACK = 4;
/** Ride legs before the point spot: the flank, the lane's start, its end, the wheel. */
const RIDE_LEGS = 4;
/** Brain.rallyLeg while the general rides one path through every waypoint. */
const PATH_MODE = -1;
/** After a cancelled rally the general goes this far behind the army's centre (m). */
const BACK = 15;

export const RALLY_LABEL = 'Rallying the troops';
export const POINT_LABEL = 'Forward!';

/** True while the general rides or points (the order handlers leave him alone then). */
export const rallyRunning = (b: Brain): boolean => b.rally === 'ride' || b.rally === 'point';

/**
 * Ask for the rally before an order's first attack toward (tx, tz). Returns true while the army
 * should hold this think (forming up, riding, pointing): the caller gives no orders and returns.
 * False when the rally is done for this order, cannot run (no general, enemies near), or was just
 * cancelled: the caller attacks as before.
 */
export function rallyBefore(c: Ctx, tx: number, tz: number): boolean {
  const b = c.b;
  if (b.rallySerial !== b.serial) {
    if (rallyRunning(b)) endRally(c.world, c.army, b, true);
    b.rally = 'none';
    b.rallySerial = b.serial;
  }
  if (b.rally === 'done') return false;
  b.rallyAsked = true;
  if (rallyRunning(b)) {
    if (threatened(c, b.rallyStart)) {
      endRally(c.world, c.army, b, true);
      return false;
    }
    c.army.label = b.rally === 'point' ? POINT_LABEL : RALLY_LABEL;
    c.army.path.length = 0;
    return true;
  }
  const g = riderOf(c);
  if (g === null || c.squads.length < 2 || threatened(c, c.time - ATTACKED_RECENT)) {
    b.rally = 'done';
    return false;
  }
  if (!formed(c, g)) {
    if (b.rally !== 'form') {
      // Stop where they are (a march leg would carry them on for a while), then settle.
      b.rally = 'form';
      b.rallyAt = c.time;
      for (let i = 0; i < c.squads.length; i++) if (!away(c.squads[i]!)) halt(c.world, c.st, c.squads[i]!);
    }
    if (c.time - b.rallyAt < RALLY.formWait) {
      c.army.label = 'Forming up';
      return true;
    }
  }
  begin(c, g, tx, tz);
  return true;
}

/** The army's general when it can ride (alive, under the brain's command), else null. */
function riderOf(c: Ctx): Squad | null {
  const id = c.army.general;
  if (id < 0) return null;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sq.id === id) return roleOf(sq) === 'general' && !sq.engaged ? sq : null;
  }
  return null;
}

/**
 * True when a seen enemy squad stands within RALLY.clear of any squad the rally is for (c.squads), or
 * one of them is in melee or was hit at or after `since` (sim time).
 */
function threatened(c: Ctx, since: number): boolean {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sq.engaged || squadCombatOf(sq).attackedAt >= since) return true;
  }
  const r = RALLY.clear;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible) continue;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (Math.abs(sq.anchor.x - e.x) < r && Math.abs(sq.anchor.z - e.z) < r && dist(sq.anchor.x, sq.anchor.z, e.x, e.z) < r) return true;
    }
  }
  return false;
}

/** True when every squad but the general stands in its place (no move order, no path left). */
function formed(c: Ctx, g: Squad): boolean {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sq === g) continue;
    if (sq.order.kind === 'move' || sq.path.length > 0) return false;
  }
  return true;
}

/** Plan the ride (lane in front of the squads, pass points, point spot), speed the general up and start. */
function begin(c: Ctx, g: Squad, tx: number, tz: number): void {
  const b = c.b;
  const f = Math.atan2(tx - c.cx, tz - c.cz);
  const sf = Math.sin(f);
  const cf = Math.cos(f);
  // Army frame: lateral (right of the facing) is (cos f, -sin f), forward is (sin f, cos f).
  let latMin = Infinity;
  let latMax = -Infinity;
  let fwdMax = -Infinity;
  const ids = b.rallySquads;
  const pass = b.rallyPass;
  const cheer = b.rallyCheer;
  ids.length = 0;
  pass.length = 0;
  cheer.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sq === g) continue;
    const dx = sq.anchor.x - c.cx;
    const dz = sq.anchor.z - c.cz;
    const lat = dx * cf - dz * sf;
    const fwd = dx * sf + dz * cf;
    const half = frontageOf(sq.files, sq.formation, sq.type.spacing) * 0.5;
    latMin = Math.min(latMin, lat - half);
    latMax = Math.max(latMax, lat + half);
    fwdMax = Math.max(fwdMax, fwd);
    ids.push(sq.id);
    pass.push(lat, 0, half + RALLY.pass);
    cheer.push(Number.NaN);
  }
  const lane = fwdMax + RALLY.ahead;
  const toX = (lat: number, fwd: number): number => c.cx + lat * cf + fwd * sf;
  const toZ = (lat: number, fwd: number): number => c.cz - lat * sf + fwd * cf;
  for (let k = 0; k < ids.length; k++) {
    const lat = pass[k * 3]!;
    pass[k * 3] = toX(lat, lane);
    pass[k * 3 + 1] = toZ(lat, lane);
  }
  // Start at the end of the lane nearer the general, ride to the other end, wheel out and forward,
  // then come back in to the middle: wide turns, so the horse never doubles back on itself.
  const gLat = (g.anchor.x - c.cx) * cf - (g.anchor.z - c.cz) * sf;
  const mid = (latMin + latMax) * 0.5;
  const side = gLat <= mid ? 1 : -1;
  const a = side > 0 ? latMin - LANE_OUT : latMax + LANE_OUT;
  const e = side > 0 ? latMax + LANE_OUT : latMin - LANE_OUT;
  const p = b.rallyPts;
  p.length = 10;
  // Toward the flank first: a little behind the lane's start, so the turn onto it is not a U-turn.
  p[0] = toX(a, lane - FLANK_BACK);
  p[1] = toZ(a, lane - FLANK_BACK);
  p[2] = toX(a, lane);
  p[3] = toZ(a, lane);
  p[4] = toX(e, lane);
  p[5] = toZ(e, lane);
  p[6] = toX(e + side * WHEEL, lane + WHEEL);
  p[7] = toZ(e + side * WHEEL, lane + WHEEL);
  p[8] = toX(mid, fwdMax + RALLY.pointAhead);
  p[9] = toZ(mid, fwdMax + RALLY.pointAhead);
  // A canter paced so the whole ride takes about RALLY.ride.
  let len = dist(g.anchor.x, g.anchor.z, p[0]!, p[1]!);
  for (let k = 2; k < 10; k += 2) len += dist(p[k - 2]!, p[k - 1]!, p[k]!, p[k + 1]!);
  const pace = len / (Math.max(0.5, g.type.runSpeed * g.speedMult) * RALLY.ride);
  b.rallyMult = g.speedMult;
  b.rallyRide = g.speedMult * Math.min(RALLY.maxSpeed, Math.max(1, pace));
  g.speedMult = b.rallyRide;
  b.rally = 'ride';
  b.rallyAt = c.time;
  b.rallyStart = c.time;
  b.rallyLeg = 0;
  b.rallyGen = g.id;
  b.rallyF = f;
  // The rest of this think leaves the general alone.
  const at = c.squads.indexOf(g);
  if (at >= 0) c.squads.splice(at, 1);
  // One move to the point spot along a path through every waypoint, so the horse never stops on
  // the way (stopping at full canter overshoots); leg by leg when the ground between them is not open.
  moveTo(c.world, c.st, g, p[8]!, p[9]!, f, true);
  if (g.order.kind === 'move' && ridePath(c.world, g, p)) b.rallyLeg = PATH_MODE;
  else moveTo(c.world, c.st, g, p[0]!, p[1]!, Number.NaN, true);
  c.army.label = RALLY_LABEL;
  c.army.path.length = 0;
}

/**
 * Give the general (already ordered to the point spot) a path through the flank, the lane's ends and
 * the wheel, when every leg runs over open ground. False when one does not (the ride goes leg by leg).
 */
function ridePath(world: World, g: Squad, p: readonly number[]): boolean {
  if (g.order.kind !== 'move') return false;
  const end = g.order.target;
  const nav = world.map.nav;
  nav.mover = g.owner;
  let ok = nav.lineWalkableXZ(g.anchor.x, g.anchor.z, p[0]!, p[1]!);
  for (let k = 2; k < 8 && ok; k += 2) ok = nav.lineWalkableXZ(p[k - 2]!, p[k - 1]!, p[k]!, p[k + 1]!);
  if (ok) ok = nav.lineWalkableXZ(p[6]!, p[7]!, end.x, end.z);
  nav.mover = -1;
  if (!ok) return false;
  g.path = [
    { x: p[0]!, z: p[1]! },
    { x: p[2]!, z: p[3]! },
    { x: p[4]!, z: p[5]! },
    { x: p[6]!, z: p[7]! },
    { x: end.x, z: end.z },
  ];
  return true;
}

/** Take the riding general out of the squads a think may order (call after fillCtx while it runs). */
export function keepRider(c: Ctx): void {
  const id = c.b.rallyGen;
  for (let i = 0; i < c.squads.length; i++) {
    if (c.squads[i]!.id !== id) continue;
    c.squads.splice(i, 1);
    return;
  }
}

/** First living soldier of a squad, or undefined. */
function leadOf(sq: Squad): Soldier | undefined {
  for (let i = 0; i < sq.soldiers.length; i++) if (sq.soldiers[i]!.alive) return sq.soldiers[i];
  return undefined;
}

/** True when the squad stands (no move order, no path). */
const standing = (sq: Squad): boolean => sq.order.kind !== 'move' && sq.path.length === 0;

/** True when a squad the rally passes, or the general, is in melee or was hit at or after `since`. */
function attacked(world: World, b: Brain, g: Squad, since: number): boolean {
  if (g.engaged || squadCombatOf(g).attackedAt >= since) return true;
  for (let i = 0; i < b.rallySquads.length; i++) {
    const sq = world.getSquad(b.rallySquads[i]!);
    if (sq === undefined || sq.destroyed) continue;
    if (sq.engaged || squadCombatOf(sq).attackedAt >= since) return true;
  }
  return false;
}

/** Every tick: drive the riding generals, start the cheers, point, and end each rally. */
export function stepRallies(world: World): void {
  const st = armiesOf(world);
  const armies = world.armies;
  for (let i = 0; i < armies.length; i++) {
    const a = armies[i]!;
    const b = st.brains.get(a.id);
    if (b === undefined || !rallyRunning(b)) continue;
    const g = world.getSquad(b.rallyGen);
    if (b.rallySerial !== b.serial || g === undefined || g.army !== a.id || !commandable(world, g) || attacked(world, b, g, b.rallyStart)) {
      endRally(world, a, b, true);
      continue;
    }
    rideStep(world, a, b, g);
    cheers(world, b);
  }
}

/** One tick of the ride and the point. */
function rideStep(world: World, a: Army, b: Brain, g: Squad): void {
  const t = world.time;
  const st = armiesOf(world);
  const p = b.rallyPts;
  if (b.rally === 'ride') {
    // Where the rider is (his squad's anchor runs ahead of him on the turns).
    const lead = leadOf(g);
    const rx = lead !== undefined ? lead.pos.x : g.anchor.x;
    const rz = lead !== undefined ? lead.pos.z : g.anchor.z;
    // Squads cheer as the general passes in front of them.
    const pass = b.rallyPass;
    for (let k = 0; k < b.rallySquads.length; k++) {
      if (b.rallyCheer[k] === b.rallyCheer[k]) continue;
      if (dist(rx, rz, pass[k * 3]!, pass[k * 3 + 1]!) < pass[k * 3 + 2]!) b.rallyCheer[k] = t;
    }
    const leg = b.rallyLeg;
    if (leg === PATH_MODE) {
      // One path: past the time, the rest of the lane is dropped and he goes straight to the point spot.
      if (t - b.rallyStart > RALLY.rideMax && g.path.length > 1) g.path.splice(0, g.path.length - 1);
      if (g.order.kind !== 'move' || t - b.rallyStart > RALLY.rideMax + RALLY.toPointMax) startPoint(world, a, b, g, t);
      return;
    }
    if (leg < RIDE_LEGS) {
      // The flank, the lane's start and end, the wheel: the next one is given a little before each,
      // so the horse turns wide instead of overshooting.
      const k = leg * 2;
      if (dist(rx, rz, p[k]!, p[k + 1]!) < CUT || (t > b.rallyAt + 0.5 && standing(g))) {
        b.rallyLeg = leg + 1;
        b.rallyAt = t;
        if (leg + 1 < RIDE_LEGS) moveTo(world, st, g, p[k + 2]!, p[k + 3]!, Number.NaN, true);
        else toPoint(world, b, g, t);
      } else if (t - b.rallyStart > RALLY.rideMax) toPoint(world, b, g, t);
      return;
    }
    if ((t > b.rallyAt + 0.5 && standing(g) && dist(rx, rz, p[8]!, p[9]!) < AT_POINT * 2) || t - b.rallyAt > RALLY.toPointMax) {
      startPoint(world, a, b, g, t);
    }
    return;
  }
  // The point: the army cheers together and Inspire goes out at the cheer, then the order goes on.
  if (b.rallyLeg === RIDE_LEGS + 2 && t >= b.rallyAt + RALLY.pointCheer) {
    b.rallyLeg = RIDE_LEGS + 3;
    if (a.autoSkills.inspire && generals.skillCooldown(world, g.id, 'inspire') === 0) {
      b.castAt.inspire = t;
      generals.castSkill(world, g, 'inspire');
    }
  }
  if (t >= b.rallyAt + RALLY.point) endRally(world, a, b, false);
}

/** Leave the lane for the point spot, facing the target. */
function toPoint(world: World, b: Brain, g: Squad, t: number): void {
  const p = b.rallyPts;
  b.rallyLeg = RIDE_LEGS;
  b.rallyAt = t;
  moveTo(world, armiesOf(world), g, p[8]!, p[9]!, b.rallyF, true);
}

/** The general points his sword at the target; every squad cheers RALLY.pointCheer later. */
function startPoint(world: World, a: Army, b: Brain, g: Squad, t: number): void {
  b.rally = 'point';
  b.rallyAt = t;
  b.rallyLeg = RIDE_LEGS + 2;
  a.label = POINT_LABEL;
  const lead = leadOf(g);
  if (lead !== undefined && (lead.action === 'none' || lead.action === 'cheer')) {
    lead.action = 'point';
    lead.actionStart = t;
    lead.actionDur = RALLY.point;
  }
  for (let k = 0; k < b.rallyCheer.length; k++) b.rallyCheer[k] = t + RALLY.pointCheer;
}

/** A soldier's delay after his squad starts cheering (s): fixed per soldier, up to RALLY.stagger. */
const staggerOf = (so: Soldier): number => RALLY.stagger * ((so.id * 0.618034) % 1);

/** Start the cheer of each soldier of a cheering squad once his stagger has passed. */
function cheers(world: World, b: Brain): void {
  const t = world.time;
  for (let k = 0; k < b.rallySquads.length; k++) {
    const c0 = b.rallyCheer[k]!;
    if (!(t >= c0) || t > c0 + RALLY.stagger + 0.2) continue;
    const sq = world.getSquad(b.rallySquads[k]!);
    if (sq === undefined || sq.destroyed || sq.engaged) continue;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive || t < c0 + staggerOf(so)) continue;
      if (so.action !== 'none' && !(so.action === 'cheer' && so.actionStart < c0)) continue;
      so.action = 'cheer';
      so.actionStart = t;
      so.actionDur = RALLY.cheer;
    }
  }
}

/**
 * End the rally: the general's pace goes back, he rides back behind the army, and the army thinks next
 * tick (and advances). A cancelled rally (enemies, an attack) also lowers his sword at once.
 */
export function endRally(world: World, a: Army, b: Brain, cancelled: boolean): void {
  b.rally = 'done';
  b.now = true;
  const g = world.getSquad(b.rallyGen);
  if (g === undefined || g.destroyed) return;
  if (g.speedMult === b.rallyRide) g.speedMult = b.rallyMult;
  if (b.rallySerial !== b.serial || g.retreating || !commandable(world, g)) return;
  const lead = leadOf(g);
  if (cancelled && lead !== undefined && lead.action === 'point') lead.action = 'none';
  // Back behind the army's centre, away from the target, as the army goes forward.
  let x = 0;
  let z = 0;
  let n = 0;
  for (let i = 0; i < a.squads.length; i++) {
    const sq = world.getSquad(a.squads[i]!);
    if (sq === undefined || sq.destroyed || sq === g) continue;
    x += sq.anchor.x;
    z += sq.anchor.z;
    n++;
  }
  if (n === 0) return;
  x = x / n - Math.sin(b.rallyF) * BACK;
  z = z / n - Math.cos(b.rallyF) * BACK;
  moveTo(world, armiesOf(world), g, x, z, b.rallyF, true);
}
