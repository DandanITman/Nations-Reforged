// The battle line. An army on its way that sees an enemy army ahead forms its line facing it before contact
// (layout.ts lineSlots: foot side by side in front, archers and the reserve foot behind, engines and the
// general in the third line, cavalry on the wings), walks on in that line, and goes in once the enemy is
// near. Each squad takes the enemy block across from it (engage.ts).
//
// Orders call these and never look at the line's state:
//   lineBattle(c, close, skip)      the whole thing, one call per think on the way: true = think spent.
//   deployBusy(c)                   a line is forming, advancing, fighting or dressing (keep calling lineBattle).
//   formLine(c, x, z, facing)       "form a line here facing there"; true once formed.
//   lineFormed(c, x, z, facing)     the same test, nobody moved.
//   advanceLine(c, toX, toZ)        one step of the walk on in line.
//   releaseLine(c, leash...)        "release to fight": the line goes in at this think's fight candidates.
//   reformLine(c, facing)           dress the line where the army stands; true while it still dresses.
//   endLine(c)                      forget the line.
//   deployLine(c, close, skip)      the state machine alone ('none' | 'forming' | 'go').
//
// The line is laid out once per order, DEPLOY_AHEAD m ahead of the army, and held until most squads stand in
// it or DEPLOY_MAX s pass. Then it walks on, its slots a step ahead of it (so the fast squads wait for
// the slow), until an enemy is within DEPLOY_ENGAGE m. After the fight (no squad in a melee and no
// enemy within REFORM_CLEAR m for REFORM_WAIT s) the army dresses its line where it stands, REFORM_MAX s at
// most, and moves on. An enemy it cannot catch is let go (chase.ts), and a neutral garrison it only passes is
// no enemy (bystander). Foot past what the front needs fights as a reserve behind it (engage.ts). Runtime
// only: saves replay commands, which give the same brain.

import { OBJECTIVES } from '../../data/objectives';
import { ATTACKED_MEMORY } from '../combat/constants';
import { squadCombatOf } from '../combat/state';
import { rideWings } from './cavalry';
import { hunts, letGo } from './chase';
import { dist, roleOf, type Ctx } from './ctx';
import { moveTo, setStance } from './drive';
import { addTarget, fight, firingInPlace, FRONT_EXTRA, handBlock, setLineFight } from './engage';
import { lineSlots, slotX, slotZ } from './layout';
import type { Brain, Contact } from './state';

/** Leaves contacts out of the enemy army a line is formed against (defenders by their walls), or null. */
export type LineSkip = ((e: Contact) => boolean) | null;

/** An enemy army whose squads stand within this of the army centre is met in line (m)... */
export const DEPLOY_R = 100;
/** ...when it has at least this many military squads there, or this share of the army's strength... */
const DEPLOY_SQUADS = 3;
const DEPLOY_STRENGTH = 0.3;
/** ...and the army has at least this many hand-to-hand squads (a front to form)... */
const DEPLOY_HAND = 3;
/** ...and the enemy is still at least this far from its nearest squad when the order meets him (room to form, m). */
const DEPLOY_ROOM = 40;
/** The front line's centre stands at least this far ahead of the army centre toward the enemy (m). */
const DEPLOY_AHEAD = 8;
/** A line given up because the enemy went out of sight is not formed again for AGAIN_WAIT s unless he comes within AGAIN_GAP (m): one squad at the edge of DEPLOY_R made the army step back and forth. */
const AGAIN_WAIT = 30;
const AGAIN_GAP = 65;
/** Forming takes at most this long (s), and ends once this share of the squads stand within DEPLOY_NEAR m of their places. */
const DEPLOY_MAX = 10;
const DEPLOY_SHARE = 0.8;
const DEPLOY_NEAR = 4;
/** The advancing line's slots stand this far ahead of the army's centre (m). */
const DEPLOY_STEP = 10;
/** A line whose foot did not get 1 m on in STUCK s gets its slots DEPLOY_MOVE m ahead of the foot from then on. */
const STUCK = 4;
const DEPLOY_MOVE = 6;
/** The line goes in once an enemy squad is this close to one of its squads (m; above the CLOSE fight-back range). */
const DEPLOY_ENGAGE = 45;
/** A forming or advancing line that lost sight of the enemy walks on toward where it was seen this long (s). */
const DEPLOY_LOST = 5;
/** The fight is over once no squad of the army is in a melee and no seen enemy stands within this of one (m)... */
const REFORM_CLEAR = 50;
/** ...for this long (s). */
const REFORM_WAIT = 3;
/** Dressing the line after a fight takes at most this long (s). */
const REFORM_MAX = 12;

type Phase = 'idle' | 'forming' | 'advance' | 'go' | 'reform';

interface Deploy {
  /** The brain's order serial the state belongs to (a new order starts afresh). */
  serial: number;
  phase: Phase;
  /** The line's centre and facing (forming, re-forming). */
  x: number;
  z: number;
  f: number;
  /** When the phase began (s). */
  at: number;
  /** Where the enemy was last seen (its strength-weighted centre), and when. */
  ex: number;
  ez: number;
  seenAt: number;
  /** A squad of the army fought (in a melee, or the line went in) since the last re-form. */
  fought: boolean;
  /** When the fight first looked over (NaN: not over). */
  calmAt: number;
  /** The most foot squads the front takes (layout.ts lineSlots frontMax), from the enemy last seen. */
  need: number;
  /** The army fought hand to hand since its line last formed. */
  met: boolean;
  /** The way the foot has left on this walk (m), since when it got no shorter, and that the line got stuck. */
  left: number;
  leftAt: number;
  stuck: boolean;
  /** When a line was last given up with the enemy out of sight. */
  lostAt: number;
  /** True once a re-form ended with the line (x, z, f) dressed (reformLine does not start it again). */
  dressed: boolean;
}

const deploys = new WeakMap<Brain, Deploy>();

const isHand = (role: string): boolean => role === 'melee' || role === 'spear' || role === 'cavalry';

/** Enemy riders count for the gap between the two forces only once they are this near the army's body (m). */
const RIDERS_ON_TOP = 35;

/**
 * Visible enemy military squads within DEPLOY_R of the army centre (not those `skip` leaves out): their
 * strength-weighted centre, the gap between the two forces and their hand-to-hand blocks into `out`, and
 * how many. The gap is measured from the army's body (its foot, shooters and engines; riders
 * scout ahead of a march and skirmish there, march.ts) to the enemy's, and enemy riders count only once
 * they are on top of the body, so two scouts meeting between the armies do not stop the lines from forming.
 */
function enemyNear(c: Ctx, out: { x: number; z: number; s: number; gap: number; hands: number; gone: boolean }, skip: LineSkip): number {
  let n = 0;
  let gone = false;
  let x = 0;
  let z = 0;
  let s = 0;
  let gap = Infinity;
  let hands = 0;
  const body = hasBody(c);
  const list: readonly Contact[] = c.contacts;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (e.sq.type.special === 'general' || !inForce(c, e, skip)) continue;
    if (letGo(e)) {
      gone = true;
      continue;
    }
    if (handBlock(e)) hands++;
    const w = Math.max(1, e.strength);
    x += e.x * w;
    z += e.z * w;
    s += w;
    n++;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (body && roleOf(sq) === 'cavalry') continue;
      const d = dist(e.x, e.z, sq.anchor.x, sq.anchor.z);
      if (e.cavalry && body && d >= RIDERS_ON_TOP) continue;
      gap = Math.min(gap, d);
    }
  }
  if (n > 0) {
    out.x = x / s;
    out.z = z / s;
  }
  out.s = s;
  out.gap = gap;
  out.hands = hands;
  out.gone = gone;
  return n;
}

const foe = { x: 0, z: 0, s: 0, gap: Infinity, hands: 0, gone: false };

/** A neutral garrison stands within this of its town's or fort's own circle (m). */
const GARRISON_OUT = 20;

/**
 * On the way to a city: a neutral squad that stands in its own town or fort and lets the army pass (it goes for
 * no squad of the army and hit none of late). It is no enemy, unless that town is the target.
 */
export function bystander(c: Ctx, e: Contact): boolean {
  const o = c.army.order;
  if (c.world.players[e.sq.owner]?.neutral !== true || (o.kind !== 'conquer' && o.kind !== 'chainConquest' && o.kind !== 'siege')) return false;
  if (c.army.squads.includes(e.sq.target)) return false;
  for (const sq of c.members) {
    const sc = squadCombatOf(sq);
    if (sc.attackedBy === e.id && c.time - sc.attackedAt < ATTACKED_MEMORY) return false;
  }
  const target = o.kind === 'chainConquest' ? c.b.city : o.city;
  return c.world.objectives.some(
    (p) => p.owner === e.sq.owner && (p.city < 0 || p.city !== target) && dist(p.x, p.z, e.x, e.z) <= OBJECTIVES[p.kind].holdRadius + GARRISON_OUT,
  );
}

/** True for an enemy squad of the force near the army that a line is formed against. */
const inForce = (c: Ctx, e: Contact, skip: LineSkip): boolean =>
  e.visible && e.military && !e.sq.retreating && dist(e.x, e.z, c.cx, c.cz) <= DEPLOY_R && (skip === null || !skip(e)) && !bystander(c, e);

/** True when the army has a body: a commandable squad that is no rider (and no general or cart). */
function hasBody(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) {
    const role = roleOf(c.squads[i]!);
    if (role !== 'cavalry' && role !== 'general' && role !== 'support') return true;
  }
  return false;
}

/** The most foot squads the front takes against `hands` enemy hand-to-hand blocks (no enemy seen: all of them). */
const frontNeed = (n: number, hands: number): number => (n > 0 ? Math.max(DEPLOY_HAND, hands + FRONT_EXTRA) : Infinity);

/** Squads whose slot widths differ by less than this may trade slots (m). */
const SAME_WIDTH = 0.5;

/**
 * The line's slots (layout.ts lineSlots, at most `need` foot squads in front), with squads of one row and
 * one width trading slots where that shortens their walks: lineSlots orders a row by the squad list, so two
 * blocks would cross each other's path to swap sides.
 */
function deploySlots(c: Ctx, x: number, z: number, f: number, need: number): void {
  const sq = c.squads;
  lineSlots(sq, x, z, f, need);
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < sq.length; i++) {
      for (let j = i + 1; j < sq.length; j++) {
        const a = sq[i]!;
        const b = sq[j]!;
        if (Math.abs((slotX[i]! - slotX[j]!) * fx + (slotZ[i]! - slotZ[j]!) * fz) > 1) continue;
        if (Math.abs(a.files * a.type.spacing - b.files * b.type.spacing) > SAME_WIDTH || roleOf(a) !== roleOf(b)) continue;
        const now = dist(a.anchor.x, a.anchor.z, slotX[i]!, slotZ[i]!) + dist(b.anchor.x, b.anchor.z, slotX[j]!, slotZ[j]!);
        const swapped = dist(a.anchor.x, a.anchor.z, slotX[j]!, slotZ[j]!) + dist(b.anchor.x, b.anchor.z, slotX[i]!, slotZ[i]!);
        if (swapped >= now - 0.5) continue;
        const tx = slotX[i]!;
        const tz = slotZ[i]!;
        slotX[i] = slotX[j]!;
        slotZ[i] = slotZ[j]!;
        slotX[j] = tx;
        slotZ[j] = tz;
      }
    }
  }
}

/**
 * Stances of a line that forms, walks or dresses: foot and riders keep their places, shooters and engines
 * shoot what comes into range (the player's own stance wins where he chose one, drive.ts setStance).
 */
function lineStances(c: Ctx): void {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    setStance(sq, role === 'ranged' || role === 'gun' || role === 'siege' ? 'aggressive' : 'defensive');
  }
}

/** Form around shooters that can keep firing from where they are. */
function lineUp(c: Ctx, x: number, z: number, f: number, need: number): void {
  deploySlots(c, x, z, f, need);
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!firingInPlace(c, sq)) moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f);
  }
}

/** True when DEPLOY_SHARE of the fighting squads stand within DEPLOY_NEAR of their slots of the line (x, z, f). */
function inLine(c: Ctx, x: number, z: number, f: number, need: number): boolean {
  deploySlots(c, x, z, f, need);
  let placed = 0;
  let count = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'general' || role === 'support') continue;
    count++;
    if (dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!) < DEPLOY_NEAR || firingInPlace(c, sq)) placed++;
  }
  return placed >= count * DEPLOY_SHARE;
}

/** True when a squad of the army's body fights hand to hand now (riders too when it has no body: a scout's skirmish ahead of the march is not the army's fight). */
function inMelee(c: Ctx): boolean {
  const body = hasBody(c);
  for (let i = 0; i < c.squads.length; i++) if (c.squads[i]!.engaged && !(body && roleOf(c.squads[i]!) === 'cavalry')) return true;
  return false;
}

/** The mean facing of the army's squads (0 when they cancel out). */
export function squadsFacing(c: Ctx): number {
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < c.squads.length; i++) {
    sx += Math.sin(c.squads[i]!.facing);
    sz += Math.cos(c.squads[i]!.facing);
  }
  return sx * sx + sz * sz > 1e-6 ? Math.atan2(sx, sz) : 0;
}

/**
 * Start dressing the line where the army stands (its front on the centre of its foot), facing `facing`,
 * else the enemy still seen, else where he was last seen, else the way the squads face.
 */
function startReform(c: Ctx, d: Deploy, seen: boolean, facing = Number.NaN): void {
  d.phase = 'reform';
  d.at = c.time;
  d.dressed = false;
  let x = 0;
  let z = 0;
  let n = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role !== 'melee' && role !== 'spear') continue;
    x += sq.anchor.x;
    z += sq.anchor.z;
    n++;
  }
  d.x = n > 0 ? x / n : c.cx;
  d.z = n > 0 ? z / n : c.cz;
  if (facing === facing) d.f = facing;
  else if (seen) d.f = Math.atan2(foe.x - c.cx, foe.z - c.cz);
  else if (d.seenAt > -Infinity && dist(d.ex, d.ez, c.cx, c.cz) > 1) d.f = Math.atan2(d.ex - c.cx, d.ez - c.cz);
  else d.f = squadsFacing(c);
  d.calmAt = Number.NaN;
}

/** One think of the re-form: true while squads still walk to their places (REFORM_MAX s at most). */
function dress(c: Ctx, d: Deploy): boolean {
  if (c.time - d.at <= REFORM_MAX && !inLine(c, d.x, d.z, d.f, d.need)) {
    lineUp(c, d.x, d.z, d.f, d.need);
    lineStances(c);
    c.army.label = 'Re-forming the line';
    return true;
  }
  d.phase = 'idle';
  d.fought = false;
  d.dressed = true;
  return false;
}

/**
 * How far the foot stands ahead of its slots in a line facing `f` with its front on the army's centre (m, the mean;
 * 0 with no foot). Archers, carts and riders behind pull that centre back.
 */
function footAhead(c: Ctx, f: number, need: number): number {
  deploySlots(c, c.cx, c.cz, f, need);
  let ahead = 0;
  let n = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const role = roleOf(c.squads[i]!);
    if (role !== 'melee' && role !== 'spear') continue;
    const a = c.squads[i]!.anchor;
    ahead += (a.x - slotX[i]!) * Math.sin(f) + (a.z - slotZ[i]!) * Math.cos(f);
    n++;
  }
  return n > 0 ? ahead / n : 0;
}

/** Where a line facing `f` forms, written to `out`: where the foot stands, so it does not walk back to meet an enemy ahead. */
export function linePoint(c: Ctx, f: number, need: number, out: { x: number; z: number }): void {
  const d = Math.max(DEPLOY_AHEAD, footAhead(c, f, need));
  out.x = c.cx + Math.sin(f) * d;
  out.z = c.cz + Math.cos(f) * d;
}

/**
 * One step of the walk in line toward (tx, tz): the slots stand DEPLOY_STEP ahead of the army's centre.
 * False when the army stands on the point.
 */
function stepLine(c: Ctx, d: Deploy, tx: number, tz: number): boolean {
  const l = dist(tx, tz, c.cx, c.cz);
  if (l < 1) return false;
  const ux = (tx - c.cx) / l;
  const uz = (tz - c.cz) / l;
  d.f = Math.atan2(ux, uz);
  // With many archers, carts, riders or spare foot the centre lies so far behind the front that the front's slots are
  // where it stands: such a line stopped for good. Then the foot's own slots count.
  deploySlots(c, c.cx, c.cz, d.f, d.need);
  let ahead = 0;
  let left = 0;
  let n = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!isHand(roleOf(sq)) || roleOf(sq) === 'cavalry') continue;
    ahead += (sq.anchor.x - slotX[i]!) * ux + (sq.anchor.z - slotZ[i]!) * uz;
    left += dist(tx, tz, sq.anchor.x, sq.anchor.z);
    n++;
  }
  if (n > 0 && left / n < d.left - 1) {
    d.left = left / n;
    d.leftAt = c.time;
  }
  if (c.time - d.leftAt >= STUCK) d.stuck = true;
  const step = d.stuck && n > 0 ? Math.max(DEPLOY_STEP, ahead / n + DEPLOY_MOVE) : DEPLOY_STEP;
  lineUp(c, c.cx + ux * step, c.cz + uz * step, d.f, d.need);
  c.army.label = 'Advancing in line';
  return true;
}

/** The army's line state (a new order serial starts it afresh). */
function stateOf(c: Ctx): Deploy {
  const b = c.b;
  let d = deploys.get(b);
  if (d === undefined) {
    d = { serial: -1, phase: 'idle', x: 0, z: 0, f: 0, at: 0, ex: 0, ez: 0, seenAt: -Infinity, fought: false, calmAt: Number.NaN, need: Infinity, met: false, left: Infinity, leftAt: 0, lostAt: -Infinity, stuck: false, dressed: false };
    deploys.set(b, d);
  }
  if (d.serial !== b.serial) {
    d.serial = b.serial;
    d.phase = 'idle';
    d.fought = false;
    d.calmAt = Number.NaN;
    d.seenAt = -Infinity;
    d.need = Infinity;
    d.met = false;
    d.left = Infinity;
    d.stuck = false;
    d.lostAt = -Infinity;
    d.dressed = false;
  }
  return d;
}

/** True while the army's line is forming, advancing, fighting or dressing again, or a fight wants a re-form. */
export function deployBusy(c: Ctx): boolean {
  const d = deploys.get(c.b);
  return d !== undefined && d.serial === c.b.serial && (d.phase !== 'idle' || d.fought);
}

/**
 * On the way: 'none' when no enemy army is near (march on, or fight back as before); 'forming' while the
 * army forms its line, walks on in it, or dresses it again after a fight (this think is spent); 'go' once
 * the enemy is near the line (the caller sends the squads at the enemies near, releaseLine, which keeps
 * each on the block across from it). `close`: enemies already on top of the army (common.ts addClose),
 * which ends the advance at once and stops a line from forming under their noses. `skip` leaves contacts
 * out of the enemy army (defenders by their walls: they are not met in the field).
 */
export function deployLine(c: Ctx, close: boolean, skip: LineSkip = null): 'none' | 'forming' | 'go' {
  const d = stateOf(c);
  const n = enemyNear(c, foe, skip);
  const melee = inMelee(c);
  if (n > 0) {
    d.ex = foe.x;
    d.ez = foe.z;
    d.seenAt = c.time;
    d.need = frontNeed(n, foe.hands);
  }
  // "On top of the army" counts when the enemy is near its body, not when a scout of its own met one ahead.
  close = close && foe.gap < DEPLOY_ROOM;
  if (melee) d.fought = d.met = true;
  if (melee || d.phase !== 'idle') d.dressed = false;
  // The line is after an enemy: he is watched (chase.ts), and once all of them are let go the order goes on, with
  // no line to dress when it never came to blows.
  if (d.phase !== 'idle' && d.phase !== 'reform') {
    for (let k = 0; k < c.contacts.length; k++) if (inForce(c, c.contacts[k]!, skip)) hunts(c.contacts[k]!);
    if (n === 0 && foe.gone && !d.met) {
      d.phase = 'idle';
      d.fought = false;
      d.calmAt = Number.NaN;
      return 'none';
    }
  }
  // The fight is over: dress the line before the order goes on.
  if (d.phase === 'go' || (d.phase === 'idle' && d.fought)) {
    const calm = !melee && !close && (n === 0 || foe.gap > REFORM_CLEAR);
    if (!calm) {
      d.calmAt = Number.NaN;
      return d.phase === 'go' ? 'go' : 'none';
    }
    if (d.calmAt !== d.calmAt) d.calmAt = c.time;
    if (c.time - d.calmAt < REFORM_WAIT) return d.phase === 'go' ? 'go' : 'none';
    startReform(c, d, n > 0);
  }
  if (d.phase === 'reform') {
    if (close || (n > 0 && foe.gap < DEPLOY_ENGAGE)) {
      d.phase = 'go';
      d.fought = true;
      return 'go';
    }
    if (dress(c, d)) return 'forming';
  }
  if (d.phase === 'idle') {
    if (n === 0 || (n < DEPLOY_SQUADS && foe.s < c.strength * DEPLOY_STRENGTH)) return 'none';
    let hands = 0;
    for (let i = 0; i < c.squads.length; i++) if (isHand(roleOf(c.squads[i]!))) hands++;
    if (hands < DEPLOY_HAND) return 'none';
    // An enemy already on top of the army when it meets him: no time to form; fight as before.
    if (close || foe.gap < DEPLOY_ROOM) return 'none';
    if (c.time - d.lostAt < AGAIN_WAIT && foe.gap > AGAIN_GAP) return 'none';
    if (dist(foe.x, foe.z, c.cx, c.cz) < 1e-6) return 'none';
    d.phase = 'forming';
    d.met = false;
    d.f = Math.atan2(foe.x - c.cx, foe.z - c.cz);
    linePoint(c, d.f, d.need, d);
    d.at = c.time;
  }
  // Forming or advancing: the enemy out of sight too long, march on as before.
  if (n === 0 && c.time - d.seenAt > DEPLOY_LOST) {
    d.phase = 'idle';
    d.lostAt = c.time;
    return 'none';
  }
  if (close || (n > 0 && foe.gap < DEPLOY_ENGAGE && d.phase === 'advance')) {
    d.phase = 'go';
    d.fought = true;
    return 'go';
  }
  if (d.phase === 'forming') {
    if (!inLine(c, d.x, d.z, d.f, d.need) && c.time - d.at <= DEPLOY_MAX) {
      lineUp(c, d.x, d.z, d.f, d.need);
      c.army.label = 'Forming the battle line';
      return 'forming';
    }
    d.phase = 'advance';
    d.left = Infinity;
    d.leftAt = c.time;
    d.stuck = false;
    if (n > 0 && foe.gap < DEPLOY_ENGAGE) {
      d.phase = 'go';
      d.fought = true;
      return 'go';
    }
  }
  // Formed, the enemy not near yet: walk on in line toward him (or where he was last seen).
  if (!stepLine(c, d, d.ex, d.ez)) {
    d.phase = 'go';
    d.fought = true;
    return 'go';
  }
  return 'forming';
}

/**
 * The battle line in one call per think, for an order on its way (after beginFight, and addClose or
 * addThreats where the order uses them). True when the think is spent: the army forms its line facing the
 * enemy army near it, walks on in it, fights from it (every visible enemy military squad within DEPLOY_R
 * joins this think's candidates and the line goes in, releaseLine), or dresses it again after the fight;
 * stances and the label are set. False: no enemy force worth a line, too few hand-to-hand squads, or the
 * enemy already too close to form; the order goes on as it likes. `close` and `skip` as deployLine.
 */
export function lineBattle(c: Ctx, close: boolean, skip: LineSkip = null): boolean {
  const dl = deployLine(c, close, skip);
  // The fight looks over (deployLine waits REFORM_WAIT s to be sure, then dresses the line): the army
  // stands until then, it does not march off and get called back.
  const d = stateOf(c);
  const ending = d.fought && d.calmAt === d.calmAt;
  if (dl === 'none' && !ending) return false;
  if (dl === 'none') {
    c.army.label = 'Re-forming the line';
    return true;
  }
  if (dl === 'forming') {
    lineStances(c);
    return true;
  }
  const list = c.contacts;
  for (let k = 0; k < list.length; k++) if (inForce(c, list[k]!, skip)) addTarget(list[k]!);
  if (releaseLine(c) === 0) {
    if (!ending) return false;
    c.army.label = 'Re-forming the line';
    return true;
  }
  c.army.label = 'Fighting the enemy line';
  return true;
}

/**
 * "Form a line here facing there": every squad walks to its slot of a battle line whose front row's
 * centre is (x, z), facing `facing` (foot in front, at most what the enemy seen near needs; archers and
 * the reserve foot 13 m behind; engines, carts and the general 26 m behind; cavalry on both wings). True
 * once the line is formed (lineFormed). Call it each think until then.
 */
export function formLine(c: Ctx, x: number, z: number, facing: number): boolean {
  const d = stateOf(c);
  const n = enemyNear(c, foe, null);
  if (n > 0) d.need = frontNeed(n, foe.hands);
  d.f = facing;
  d.dressed = false;
  lineUp(c, x, z, facing, d.need);
  lineStances(c);
  if (inLine(c, x, z, facing, d.need)) return true;
  c.army.label = 'Forming the battle line';
  return false;
}

/**
 * True when the army stands in the line formLine(c, x, z, facing) lays out (DEPLOY_SHARE of its fighting
 * squads within DEPLOY_NEAR m of their slots). Moves nobody.
 */
export function lineFormed(c: Ctx, x: number, z: number, facing: number): boolean {
  return inLine(c, x, z, facing, stateOf(c).need);
}

/**
 * "Advance in line": one step of the walk toward (toX, toZ), the line facing that way, its slots
 * DEPLOY_STEP m ahead of the army centre (the fast squads wait for the slow). Call it each think.
 */
export function advanceLine(c: Ctx, toX: number, toZ: number): void {
  const d = stateOf(c);
  d.dressed = false;
  if (stepLine(c, d, toX, toZ)) lineStances(c);
}

/**
 * "Release to fight": the line goes in at this think's fight candidates (engage.ts beginFight, addTarget;
 * common.ts addClose, addWithin). Each front squad takes the enemy block across from it, foot past the
 * front's need waits in reserve behind it and relieves worn squads, riders ride round the wings
 * (cavalry.ts). The leash as engage.ts fight(). Returns the squads sent or riding.
 */
export function releaseLine(c: Ctx, leashX = Number.NaN, leashZ = Number.NaN, leashR = Infinity): number {
  setLineFight();
  const n = fight(c, leashX, leashZ, leashR) + rideWings(c);
  if (n > 0) stateOf(c).dressed = false;
  return n;
}

/**
 * Dress the line where the army stands, facing `facing` (NaN: the enemy it last saw, else the way its
 * squads face). True while squads still walk to their places (REFORM_MAX s at most); false once dressed,
 * and on every later call while the army still stands in that line.
 */
export function reformLine(c: Ctx, facing = Number.NaN): boolean {
  const d = stateOf(c);
  if (d.phase !== 'reform') {
    if (d.dressed && inLine(c, d.x, d.z, d.f, d.need)) return false;
    startReform(c, d, false, facing);
  }
  return dress(c, d);
}

/** Forget the army's line (a new order does this by itself). */
export function endLine(c: Ctx): void {
  deploys.delete(c.b);
}
