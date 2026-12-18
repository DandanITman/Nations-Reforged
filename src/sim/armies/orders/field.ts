// Field orders (docs/TECH.md section 24.2): Attack Area, Defend Region, Hold Area, Capture
// Objective, Patrol and Dig In. Each think a handler looks at what the owner sees, then marches,
// fights or holds, and writes the army's label and planned path.

import { wrapAngle } from '../../../core/math';
import { ARMY, ATTACK_AREA } from '../../../data/armies';
import { OBJECTIVES } from '../../../data/objectives';
import { RANGED } from '../../../data/weapons';
import { hallFloor } from '../../capture/hall';
import { allied, hostile } from '../../cities/sides';
import { regionAt } from '../../cities';
import { fillsDitch } from '../../combat/fill';
import { canDig } from '../../fieldworks/dig';
import { isTarget } from '../../structures';
import type { ArmyOrder, Building, Objective, Squad } from '../../types';
import { buildingSeenSafe } from '../cityinfo';
import { allowTowers, armyAggressive, armySense, senseSkips, gatherBefore, holdBack, reachOf, REACH_PAD, shootersOf, standOff, weighPlace } from '../caution';
import { committed, dist, regionName, roleOf, squadsShort, waitLabel, type Ctx } from '../ctx';
import { arrived, attackSquad, attackStructure, moveTo, setStance, wasTold } from '../drive';
import { addTarget, beginFight, fight, keepsShot, placesSupport, targetCount, targetNear, wasSent } from '../engage';
import { deployBusy, formLine, lineBattle, releaseLine } from '../deploy';
import { boxSlots, lineSlots, slotX, slotZ } from '../layout';
import { haltMarch, marchTo, type MarchOpts } from '../march';
import { rallyBefore } from '../rally';
import { writeLine } from '../route';
import { strengthNear } from '../sense';
import { clearMarch, recOf, regionById, regionRadius, setPhase, type Contact } from '../state';
import { addClose, addThreats, addWithin, CLOSE, fightBack, holdFight, holdZone, keepTargets, stanceFor, stances, threatFacing } from './common';
import { attacksSquads } from '../../combat/siege';
import { squadCombatOf } from '../../combat/state';
import { structureWeapon } from '../../combat/structureFire';
import { shotRange } from '../../combat/targeting';
/** Capture Objective and Attack Area: the rally runs when the army comes this close to a held point (m). */
const RALLY_NEAR = 160;
/** A stand turns to face a threat that lies more than this off its facing (rad). */
const TURN_TO_THREAT = Math.PI / 4;

const opts: MarchOpts = { gather: true, facing: Number.NaN, force: false, brisk: false };

/** March options for a march to (x, z); `brisk` leaves engines and carts out of the pace (march.ts). */
export function marchOpts(c: Ctx, x: number, z: number, gather = true, facing = Number.NaN, brisk = false): MarchOpts {
  opts.gather = gather;
  opts.facing = facing;
  opts.force = false;
  opts.brisk = brisk;
  return opts;
}

/** Label for a march in progress, or the march's own label (gathering, planning). */
function marchLabel(c: Ctx, state: string, to: string): void {
  if (state === 'wait') c.army.label = 'Planning route';
  else if (state === 'march') c.army.label = `Marching to ${to}`;
}

/**
 * The facing the army keeps at a stand: set on arrival (toward the threat, else along its way in),
 * turned later only when the threat lies well off it (so the line is not laid out again each think).
 */
function standFacing(c: Ctx, x: number, z: number): number {
  const b = c.b;
  // Round 16 pass 2: an army that stands on the point already (no way in) keeps the way its squads face.
  const from = b.goalFacing === b.goalFacing ? b.goalFacing : dist(x, z, c.cx, c.cz) < STAND_ON ? squadsFacing(c) : Math.atan2(x - c.cx, z - c.cz);
  const f = threatFacing(c, x, z, from);
  if (b.goalFacing !== b.goalFacing || Math.abs(wrapAngle(f - b.goalFacing)) > TURN_TO_THREAT) b.goalFacing = f;
  return b.goalFacing;
}

/** An army within this of its stand's point has no way in to face along (m). */
const STAND_ON = 8;

/** The mean facing of the army's squads (0 when they cancel out). */
function squadsFacing(c: Ctx): number {
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < c.squads.length; i++) {
    sx += Math.sin(c.squads[i]!.facing);
    sz += Math.cos(c.squads[i]!.facing);
  }
  return sx * sx + sz * sz > 1e-6 ? Math.atan2(sx, sz) : 0;
}

/**
 * Round 16 (battleline): an enemy army near the army on its way (deploy.ts): while the line forms and
 * walks on, or dresses again after a fight, hold this think; once the enemy is near it, send every squad
 * at the enemy squads near (each at the block across from it, engage.ts), on top of the fight already
 * gathered (the caller ran beginFight). Pass 2: foot past the front's need stands in reserve and the
 * riders ride the wings (engage.ts setLineFight, cavalry.ts). `close`: enemies on top of the army now.
 * `skip` leaves contacts out (defenders by their walls). True when the think was spent here. Every order
 * that marches through open ground calls it (field orders, Conquer City, Defend City, Raid).
 */
export function meetInLine(c: Ctx, close: boolean, skip: ((e: Contact) => boolean) | null = null): boolean {
  // Round 16b: the battle line's own call (deploy.ts lineBattle); this name stays for the orders that use it.
  return lineBattle(c, close, skip);
}

/**
 * Round 16 pass 2: the fight of a battle line, with this think's candidates gathered: foot past the front's
 * need in reserve, riders on the wings (engage.ts setLineFight, cavalry.ts rideWings). The leash as fight().
 * Returns the squads sent or ridden.
 */
export function lineFight(c: Ctx, leashX = Number.NaN, leashZ = Number.NaN, leashR = Infinity): number {
  return releaseLine(c, leashX, leashZ, leashR);
}

/** Round 16b (armybrain): an enemy force this close to any squad of a marching army stops the march (m)... */
export const WATCH_R = 80;
/** ...when it has this share of the army's strength (a weaker one is answered on a short leash, fightBack), or when it is at the army's engines or carts with no fighting squad within ORPHAN m of it. */
const FORCE_SHARE = 0.3;
const ORPHAN = 45;
/** An enemy squad that hit a squad of the army this recently is part of the force (s). */
const FORCE_HIT = 12;
/** Engines that do not fight squads stand this far behind the fighting squads, away from the enemy (m). */
const TRAIN_BACK = 28;

/** A battle line is formed only by an army whose fighting squads all stand within this of its centre (m)... */
const FORM_SPREAD = 70;
/** ...and once a seen enemy squad is within this of one of its squads (m), or comes on. */
const LINE_NEAR = 52;
/** A force nearer than this to a squad of the army, or one that has hit it, is fought at once; one coming on from farther off is awaited in line (m). */
const MEET_NOW = 48;

/**
 * True when a battle line may form now: one is forming, advancing or fighting already, or the army stands
 * together and the enemy is near (LINE_NEAR) or coming on. A strung-out army forms no line: the line is laid out round the army's centre, which then lies
 * far behind its body (the body walked back to it, armyJoinAttack); it gathers first (caution.ts gatherBefore)
 * or goes in. Whether the enemy leaves room to form is the line's own call (deploy.ts).
 */
export function roomToForm(c: Ctx): boolean {
  if (deployBusy(c) || !armySense() || senseSkips(8)) return true;
  for (let i = 0; i < c.squads.length; i++) {
    const role = roleOf(c.squads[i]!);
    if (role === 'general' || role === 'support' || role === 'siege' || role === 'gun') continue;
    if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, c.cx, c.cz) > FORM_SPREAD) return false;
  }
  // Not yet against an enemy that stands farther off than LINE_NEAR: the line walks on slowly once formed (it
  // took over a minute to close 25 m, armyJoinAttack), so the army marches up in its box first. One that comes
  // on is met in line at once.
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military || e.sq.retreating) continue;
    for (let i = 0; i < c.squads.length; i++) {
      const d = dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, e.x, e.z);
      if (d <= LINE_NEAR || (d <= WATCH_R + 20 && e.sq.moving)) return true;
    }
  }
  return false;
}

/** The line toward a threat starts afresh when no force was near for this long (s). */
const MEET_LOST = 10;

interface Meet {
  serial: number;
  /** When the line toward the threat began to form, its centre, and when the force was last seen near. */
  at: number;
  x: number;
  z: number;
  seenAt: number;
}
const meets = new WeakMap<object, Meet>();

const force: Contact[] = [];

/**
 * Round 16b (armybrain: "they get attacked by other units and get suicided"): react on the march. A seen
 * enemy force (FORCE_SQUADS squads or FORCE_SHARE of the army's strength) within WATCH_R of any squad of the
 * army, engines and stragglers too, or that hit one lately: the whole army stops marching and turns on it, in
 * line when there is room (meetInLine), else as one where it stands (no short leash: the column is not left
 * to be eaten squad by squad). The general and carts keep behind the fighting squads (engage.ts) and so do
 * the engines that cannot fight. Enemies under their own towers are no field force (`skip` leaves more out:
 * defenders by their walls, the enemy at the order's own goal: that one is the attack, not a threat to the
 * march). True when the think was spent here (the label is `label`, or the line's); false leaves the fight's
 * candidates alone.
 */
export function meetThreat(c: Ctx, skip: ((e: Contact) => boolean) | null = null, label = 'Fighting on the way'): boolean {
  if (!armySense() || senseSkips(64)) return false;
  force.length = 0;
  let s = 0;
  let ex = 0;
  let ez = 0;
  let close = false;
  let hit = false;
  let gunThreat = false;
  let gap = Infinity;
  const list = c.contacts;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (!e.visible || !e.military || e.sq.retreating || (skip !== null && skip(e))) continue;
    if (reachOf(c, e.x, e.z, 0) > 0) continue;
    let near = false;
    for (let i = 0; i < c.members.length; i++) {
      const sq = c.members[i]!;
      const d = dist(sq.anchor.x, sq.anchor.z, e.x, e.z);
      if (d <= WATCH_R) near = true;
      if (d < gap) gap = d;
      // Protect a trailing gun on a committed advance before the charge
      // hits. An uncommitted army must still be free to break off.
      if (sq.gun && sq.type.ranged && e.sq.moving && e.sq.target === sq.id &&
          d <= RANGED[sq.type.ranged].range && committed(c)) {
        gunThreat = true;
        close = true;
      }
      const sc = squadCombatOf(sq);
      if (sc.attackedBy === e.id && c.time - sc.attackedAt <= FORCE_HIT) {
        near = true;
        hit = true;
      }
    }
    if (!near) continue;
    force.push(e);
    s += e.strength;
    ex += e.x;
    ez += e.z;
    for (let i = 0; i < c.squads.length && !close; i++) if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, e.x, e.z) < CLOSE) close = true;
  }
  if (force.length === 0) return false;
  if (!gunThreat && s < c.strength * FORCE_SHARE && !orphaned(c)) return false;
  ex /= force.length;
  ez /= force.length;
  beginFight();
  const outside = (e: Contact): boolean => (skip !== null && skip(e)) || reachOf(c, e.x, e.z, 0) > 0;
  if (roomToForm(c) && meetInLine(c, close, outside)) return true;
  // Not at the army yet: form the line toward it where the army stands, then walk on at it in line.
  let m = meets.get(c.b);
  if (m === undefined) {
    m = { serial: -1, at: 0, x: 0, z: 0, seenAt: -Infinity };
    meets.set(c.b, m);
  }
  if (m.serial !== c.b.serial || c.time - m.seenAt > MEET_LOST) {
    const d = Math.max(1e-6, dist(ex, ez, c.cx, c.cz));
    m.serial = c.b.serial;
    m.at = c.time;
    m.x = c.cx + ((ex - c.cx) / d) * 8;
    m.z = c.cz + ((ez - c.cz) / d) * 8;
  }
  m.seenAt = c.time;
  if (!close && !hit && gap > MEET_NOW && (!committed(c) || c.time - m.at < 8)) {
    // A force that stands off is no threat yet (the order's own attack deals with one at its goal); one that
    // comes on is awaited in line where the army stands.
    let coming = false;
    for (let k = 0; k < force.length && !coming; k++) coming = force[k]!.sq.moving;
    if (!coming) return false;
    if (formLine(c, m.x, m.z, Math.atan2(ex - m.x, ez - m.z))) c.army.label = 'Holding the line';
    return true;
  }
  beginFight();
  for (let k = 0; k < force.length; k++) addTarget(force[k]!);
  if (lineFight(c) === 0) return false;
  // Engines that cannot fight come behind the fighting squads.
  const l = Math.max(1e-6, dist(ex, ez, c.cx, c.cz));
  const bx = c.cx - ((ex - c.cx) / l) * TRAIN_BACK;
  const bz = c.cz - ((ez - c.cz) / l) * TRAIN_BACK;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if ((role !== 'siege' && role !== 'gun') || wasSent(sq) || sq.order.kind === 'attackBuilding') continue;
    if (dist(sq.anchor.x, sq.anchor.z, bx, bz) > 12) moveTo(c.world, c.st, sq, bx, bz, Math.atan2(ex - bx, ez - bz));
  }
  c.army.label = label;
  c.army.path.length = 0;
  return true;
}

/**
 * True when the force (the last meetThreat scan) is at a squad of the army that cannot fight it (an engine, a
 * gun, a cart, the general) with no fighting squad of the army within ORPHAN m of it: the short leash would
 * send nobody.
 */
function orphaned(c: Ctx): boolean {
  for (let k = 0; k < force.length; k++) {
    const e = force[k]!;
    let prey = false;
    let help = false;
    for (let i = 0; i < c.members.length && !help; i++) {
      const sq = c.members[i]!;
      const d = dist(sq.anchor.x, sq.anchor.z, e.x, e.z);
      const role = roleOf(sq);
      const fights = role === 'melee' || role === 'spear' || role === 'cavalry' || role === 'ranged';
      if (fights && d <= ORPHAN) help = true;
      else if (!fights && d <= CLOSE) prey = true;
    }
    if (prey && !help) return true;
  }
  return false;
}

// ---- Towers over the goal (round 16b, armybrain) ----

/** An army whose value is this many times the enemy's at a goal under towers (the towers counted) goes in anyway; once it stood off, GO_IN_AGAIN times. */
const GO_IN = 2.5;
const GO_IN_AGAIN = 3;
/** The stand-off line stands this far beyond the reach of the towers (m)... */
const STAND_MARGIN = 14;
/** ...and, with engines shooting the towers, this far behind the engines' range (m). */
const BEHIND_ENGINES = 18;
/** At the stand-off the army fights what comes within this of its line (m), on this leash (m). */
const STAND_R = 55;
const STAND_LEASH = 75;
/** Label of an army that holds off an area it has no means against. */
export const COVERED_LABEL = 'Area is covered by towers: use Conquer City or bring siege engines';

/** The stand-off point kept per order (the towers seen change it). */
interface Stand {
  serial: number;
  n: number;
  x: number;
  z: number;
  f: number;
  /** The strongest enemy known at the goal while these towers stood (defenders come and go out of sight). */
  foe: number;
  foeN: number;
  /** Towers an engine was shot at or attacked while it worked on them: not safe after all, left alone for this order. */
  bad: Set<number>;
}
const stands = new WeakMap<object, Stand>();
const spot = { x: 0, z: 0 };

/** True when the squad is an engine or gun that breaks towers from afar (not a ram or a ladder). */
const breaksTowers = (sq: Squad): boolean => sq.type.gun !== null && sq.type.gun !== 'ram' && sq.type.gun !== 'ladder' && sq.type.ranged !== null;

/** The seen enemy shooting structures whose shots reach into the circle (x, z, r), into `out`. */
function towersOver(c: Ctx, x: number, z: number, r: number, out: Building[]): number {
  out.length = 0;
  const list = shootersOf(c);
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (dist(b.x, b.z, x, z) <= structureWeapon(b).range + r * 0.6) out.push(b);
  }
  return out.length;
}

const over: Building[] = [];

/**
 * Round 16b (armybrain: "i click attack zone and i feel like they walk to their deaths"): respect towers.
 * The goal circle lies under seen enemy towers (forts, Town Halls): the army goes in only with the means.
 * 'in': no towers over it, or the army's value is GO_IN times the enemy's there with the towers counted (it
 * wins anyway). 'engines': it has engines that break towers: they shoot the towers down from their range
 * while the rest stand off, then it goes in. 'hold': no means: it stands off out of reach, kills what comes
 * out, shoots what it can reach from outside, and says so (COVERED_LABEL).
 */
function towerBlock(c: Ctx, x: number, z: number, r: number): 'in' | 'engines' | 'hold' {
  if (towersOver(c, x, z, r, over) === 0) return 'in';
  let st = stands.get(c.b);
  if (st === undefined) {
    st = { serial: -1, n: -1, x: 0, z: 0, f: 0, foe: 0, foeN: -1, bad: new Set() };
    stands.set(c.b, st);
  }
  const stood = st.serial === c.b.serial;
  const o = weighPlace(c, x, z, r + 20);
  if (!stood || st.foeN !== over.length) st.foe = 0;
  st.foeN = over.length;
  st.foe = Math.max(st.foe, o.foe);
  if (o.own >= st.foe * (armyAggressive(c) ? 1 : stood ? GO_IN_AGAIN : GO_IN)) return 'in';
  for (let i = 0; i < c.squads.length; i++) if (breaksTowers(c.squads[i]!)) return 'engines';
  return 'hold';
}

/**
 * Stand off a goal under towers (towerBlock 'engines' or 'hold', its towers in `over`): march to a line
 * STAND_MARGIN beyond their reach on the army's side, hold it, fight what comes out from under the towers,
 * let the shooters shoot what they reach from outside, and send the tower-breaking engines at the towers.
 */
function standOffGoal(c: Ctx, x: number, z: number, block: 'engines' | 'hold'): void {
  const b = c.b;
  const st = stands.get(b)!;
  if (st.serial !== b.serial) st.bad.clear();
  if (st.serial !== b.serial || st.n !== over.length || reachOf(c, st.x, st.z, REACH_PAD) > 0) {
    // From the goal toward the army (toward the old line when the army stands on the goal), out of every tower's reach.
    const again = st.serial === b.serial && dist(c.cx, c.cz, x, z) < 20;
    // With engines at work the line waits behind them, out of their lines of fire (flat shots wait for a clear line past friends).
    let margin = STAND_MARGIN;
    if (block === 'engines') {
      let reach = Infinity;
      for (let k = 0; k < over.length; k++) reach = Math.min(reach, structureWeapon(over[k]!).range);
      for (let i = 0; i < c.squads.length; i++) {
        const sq = c.squads[i]!;
        if (breaksTowers(sq)) margin = Math.max(margin, RANGED[sq.type.ranged!].range - reach + BEHIND_ENGINES);
      }
    }
    if (!standOff(c, x, z, again ? st.x : c.cx, again ? st.z : c.cz, margin, spot)) {
      spot.x = c.cx;
      spot.z = c.cz;
    }
    st.serial = b.serial;
    st.n = over.length;
    st.x = spot.x;
    st.z = spot.z;
    st.f = Math.atan2(x - spot.x, z - spot.z);
    clearMarch(b);
  }
  // The engines go for the towers over the goal, nearest first; they walk into their own range.
  let engines = 0;
  if (block === 'engines') {
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (!breaksTowers(sq)) continue;
      let best: Building | null = null;
      let bestD = Infinity;
      const rec = recOf(c.st, sq);
      // Shot at or attacked at its work: that stand was not safe after all.
      const sc = squadCombatOf(sq);
      if (rec.kind === 'building' && (c.time - sc.shotAt <= ENGINE_HIT || c.time - sc.attackedAt <= ENGINE_HIT)) st.bad.add(rec.target);
      for (let k = 0; k < over.length; k++) {
        const t = over[k]!;
        // Only a tower it can shoot from a safe stand (the far side of a ring waits until the near side is down).
        if (st.bad.has(t.id) || !safeShot(c, sq, t)) continue;
        const d = dist(t.x, t.z, sq.anchor.x, sq.anchor.z) - (rec.kind === 'building' && rec.target === t.id ? 30 : 0) + (t.type === 'tower' ? 0 : 60);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      if (best !== null && attackStructure(c.world, c.st, sq, best.id)) engines++;
    }
    // No tower left that an engine can shoot in safety: no means after all.
    if (engines === 0) block = 'hold';
  }
  // Enemies out from under the towers, near the line or on top of the army, are fought.
  beginFight();
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || reachOf(c, e.x, e.z, 0) > 0) continue;
    let near = dist(e.x, e.z, st.x, st.z) <= STAND_R;
    for (let i = 0; i < c.squads.length && !near; i++) if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, e.x, e.z) < CLOSE) near = true;
    if (near) addTarget(e);
  }
  const marching = dist(c.cx, c.cz, st.x, st.z) > 40 && (b.march !== 'arrived' || dist(b.goalX, b.goalZ, st.x, st.z) > 8);
  if (marching && targetCount() === 0) {
    // Still on the way to the line (or back out to it: no gathering under the towers).
    stances(c, 'march');
    withoutEngines(c, block === 'engines');
    const ms = marchTo(c, st.x, st.z, marchOpts(c, st.x, st.z, reachOf(c, c.cx, c.cz, 20) === 0, st.f));
    restoreSquads(c);
    marchLabel(c, ms, 'the area');
    if (ms !== 'arrived') return;
  }
  // Hold the line; shooters shoot in from outside.
  lineSlots(c.squads, st.x, st.z, st.f);
  placesSupport();
  const fighting = targetCount() > 0 && lineFight(c, st.x, st.z, marching ? Infinity : STAND_LEASH) > 0;
  let shooting = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (wasSent(sq) || (fighting && wasTold(sq))) continue;
    const role = roleOf(sq);
    if (block === 'engines' && breaksTowers(sq) && sq.order.kind === 'attackBuilding' && wasTold(sq)) continue;
    // A shooter takes the nearest enemy it can shoot from outside the towers' reach, and keeps a live shot
    // while it stands out of their reach itself (play-test round 13: steady orders).
    if ((role === 'ranged' || (role === 'gun' && attacksSquads(sq))) && sq.type.ranged !== null) {
      if (keepsShot(c, sq) && reachOf(c, sq.anchor.x, sq.anchor.z) === 0) {
        shooting++;
        continue;
      }
      const e = outsideMark(c, sq);
      if (e !== null) {
        setStance(sq, 'aggressive');
        if (attackSquad(c.world, c.st, sq, e.id)) {
          shooting++;
          continue;
        }
      }
    }
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, st.f, dist(sq.anchor.x, sq.anchor.z, st.x, st.z) > STAND_LEASH);
  }
  c.b.attacking += shooting;
  c.army.label = fighting ? 'Fighting near the area' : block === 'hold' ? COVERED_LABEL : 'Breaking the towers over the area';
  if (block === 'engines' && engines > 0) writeLine(c.army, b, c.cx, c.cz, x, z);
  else c.army.path.length = 0;
}

/** An engine shoots a tower from this share of its range. */
const ENGINE_STAND = 0.92;
/** An engine shot at or attacked this recently at its work leaves that tower (s). */
const ENGINE_HIT = 4;

/**
 * True when engine `sq` can shoot structure `t` from a safe stand: the point ENGINE_STAND of its range from
 * `t` on its own side (where it stands now when that is nearer) lies outside the reach of every other seen
 * shooting structure and of the enemy shooters it knows.
 */
function safeShot(c: Ctx, sq: Squad, t: Building): boolean {
  if (sq.type.ranged === null) return false;
  const range = RANGED[sq.type.ranged].range * ENGINE_STAND;
  const d = dist(sq.anchor.x, sq.anchor.z, t.x, t.z);
  if (d < 1e-6) return false;
  const k = d <= range ? 1 : range / d;
  const px = t.x + (sq.anchor.x - t.x) * k;
  const pz = t.z + (sq.anchor.z - t.z) * k;
  if (reachOf(c, px, pz, 4) > 0) return false;
  for (let i = 0; i < c.contacts.length; i++) {
    const e = c.contacts[i]!;
    if (!e.military || e.sq.type.ranged === null) continue;
    if (dist(e.x, e.z, px, pz) <= RANGED[e.sq.type.ranged].range * 1.15 + 8) return false;
  }
  return true;
}

/** Squads taken out of c.squads for a call (the engines at their towers), put back by restoreSquads. */
const taken: Squad[] = [];
const kept: Squad[] = [];

function withoutEngines(c: Ctx, on: boolean): void {
  taken.length = 0;
  if (!on) return;
  kept.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    taken.push(sq);
    if (!(breaksTowers(sq) && sq.order.kind === 'attackBuilding')) kept.push(sq);
  }
  c.squads.length = 0;
  for (let i = 0; i < kept.length; i++) c.squads.push(kept[i]!);
}

function restoreSquads(c: Ctx): void {
  if (taken.length === 0) return;
  c.squads.length = 0;
  for (let i = 0; i < taken.length; i++) c.squads.push(taken[i]!);
  taken.length = 0;
}

/** The nearest seen enemy squad shooter `sq` can shoot from a spot outside every seen tower's reach, or null. */
function outsideMark(c: Ctx, sq: Squad): Contact | null {
  const sc = squadCombatOf(sq);
  const range = shotRange(sq, sc);
  if (reachOf(c, sq.anchor.x, sq.anchor.z) > 0) return null;
  let best: Contact | null = null;
  let bestD = range * 1.6;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military) continue;
    const d = dist(e.x, e.z, sq.anchor.x, sq.anchor.z);
    if (d >= bestD) continue;
    // Where it would stand to shoot: 0.9 of its range short of the enemy, on its own line to him.
    const k2 = Math.min(1, (range * 0.9) / Math.max(1e-6, d));
    if (reachOf(c, e.x + (sq.anchor.x - e.x) * k2, e.z + (sq.anchor.z - e.z) * k2) > 0) continue;
    bestD = d;
    best = e;
  }
  return best;
}

// ---- Idle ----

export function orderNone(c: Ctx): void {
  // No order: the army stops where it stands (once), then leaves its squads be.
  if (c.b.phase === '') {
    haltMarch(c);
    setPhase(c.b, 'idle', c.time);
  }
  if (c.b.joining.size) rallyRecruits(c);
  c.army.label = 'Idle';
  c.army.path.length = 0;
}

/** New recruits walk to the standing army. Other recruits still on the way must not pull the rally point home. */
function rallyRecruits(c: Ctx): void {
  const { joining } = c.b;
  let x = 0;
  let z = 0;
  let n = 0;
  for (const sq of c.members) {
    if (joining.has(sq.id)) continue;
    x += sq.anchor.x;
    z += sq.anchor.z;
    n++;
  }
  if (n === 0) {
    joining.clear();
    return;
  }
  x /= n;
  z /= n;
  for (const sq of c.squads) {
    if (!joining.has(sq.id)) continue;
    if (moveTo(c.world, c.st, sq, x, z, Number.NaN) && dist(sq.anchor.x, sq.anchor.z, x, z) <= STAND_ON) joining.delete(sq.id);
  }
}

// ---- Attack Area ----

/** Score penalty (m) per own squad already sent at an Attack Area building (spreads them out). */
const AREA_SPREAD = 14;
/** Enemy buildings in the Attack Area circle, and the squads sent at each this think. */
const areaBuildings: Building[] = [];
const areaSent: number[] = [];

/**
 * The enemy buildings the owner has seen whose footprint reaches into the circle (x, z, r): houses,
 * farms, walls, gates, towers, forts, the Town Hall (not one already broken: it holds at its floor).
 */
function buildingsIn(c: Ctx, x: number, z: number, r: number, out: Building[]): void {
  out.length = 0;
  const list = c.world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state === 'razed' || b.concealed || !isTarget(b) || !hostile(c.world, c.owner, b.owner)) continue;
    if (dist(b.x, b.z, x, z) - Math.max(b.w, b.d) * 0.5 > r) continue;
    if (b.type === 'town_hall' && b.state === 'done' && b.integrity <= hallFloor(b) + 1e-6) continue;
    if (!buildingSeenSafe(c.world, c.owner, b)) continue;
    out.push(b);
  }
}

/**
 * Send the squads the fight left free (not the general and carts) at the buildings in `areaBuildings`:
 * a squad already at one keeps it, the others take the nearest, spread over them. Returns the number sent.
 */
function attackBuildings(c: Ctx): number {
  const list = areaBuildings;
  if (list.length === 0) return 0;
  areaSent.length = list.length;
  areaSent.fill(0);
  let n = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'general' || role === 'support' || wasSent(sq) || keepsShot(c, sq, 1)) continue;
    const rec = recOf(c.st, sq);
    let best = -1;
    let bestS = Infinity;
    for (let k = 0; k < list.length; k++) {
      const b = list[k]!;
      // Ladders only go up walls; only foot fill a castle ditch.
      if ((sq.type.gun === 'ladder' && b.type !== 'wall') || (b.type === 'ditch' && !fillsDitch(sq))) continue;
      if (rec.kind === 'building' && rec.target === b.id && sq.order.kind === 'attackBuilding') {
        best = k;
        break;
      }
      const s = dist(b.x, b.z, sq.anchor.x, sq.anchor.z) - Math.max(b.w, b.d) * 0.5 + areaSent[k]! * AREA_SPREAD;
      if (s < bestS) {
        bestS = s;
        best = k;
      }
    }
    if (best < 0) continue;
    setStance(sq, 'aggressive');
    if (attackStructure(c.world, c.st, sq, list[best]!.id)) {
      areaSent[best]!++;
      n++;
    }
  }
  c.b.attacking += n;
  return n;
}

/**
 * Attack Area (play-test round 11; the order kind keeps its old id 'attackRegion'): march to (o.x, o.z),
 * fighting back on the way when hit. Inside the circle of radius o.r the army is aggressive: it fights
 * every enemy squad it sees there (troops, workers, siege) and any on top of it, sends the squads that
 * fight left free (and rams, ladders and engines) at every enemy building it has seen in the circle,
 * goes where enemies were last seen in it, and once nothing hostile is left holds the spot.
 */
export function orderAttackRegion(c: Ctx, o: Extract<ArmyOrder, { kind: 'attackRegion' }>): void {
  const x = o.x;
  const z = o.z;
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    c.army.label = 'Unknown target';
    return;
  }
  const r = o.r > 0 && Number.isFinite(o.r) ? o.r : ATTACK_AREA.radius;
  const b = c.b;
  // Round 16b (armybrain: "i click attack zone and i feel like they walk to their deaths"): an area under
  // towers the army has no means against: it keeps out from under them (towerBlock, standOffGoal), on the way
  // and when the towers are seen only once it is there. An army fighting hand to hand finishes that first.
  const block = committed(c) ? 'in' : towerBlock(c, x, z, r);
  if (block !== 'in' && !anyEngaged(c)) {
    setPhase(b, '', c.time);
    // A field force near the column (out from under the towers, not the area's own) is fought by all first.
    if (dist(c.cx, c.cz, x, z) > r + 150 && meetThreat(c)) return;
    standOffGoal(c, x, z, block);
    return;
  }
  if (b.phase !== 'there' && dist(c.cx, c.cz, x, z) > r) {
    // On the way: squads that are hit, or have an enemy on top of them, fight back on a short leash.
    beginFight();
    const s = addClose(c) + addThreats(c);
    // Play-test round 13: a fight with enemies in the circle or near it is the attack itself, and the whole
    // army goes in (it used to stand and fight back on a short leash, half of it idle under their arrows).
    const atArea = s > 0 && targetNear(x, z, r + ATTACK_AREA.leash);
    // Round 16b (armybrain): weigh the enemy known at the area before it commits (caution.ts holdBack); an
    // enemy already at its throat is a fight, not a choice.
    if (!inContact(c) && holdBack(c, x, z, r + AREA_KNOWN)) return;
    // Round 16 (battleline): a battle line formed on the way goes in whole (deploy.ts), not on a short leash,
    // and (pass 2) keeps fighting as a line once it went in, also at the area.
    // Round 16b (battleline2): also when the fight is "at the area" (a scout that met an enemy scout 60 m
    // ahead made it so): the line says no by itself when the enemy is too near the army's body to form.
    if (s > 0 && meetInLine(c, true)) return;
    // Round 16b: strung out with the enemy in sight: wait for the stragglers out of reach first.
    if (s === 0 && gatherBefore(c)) return;
    // Enemy troops seen in the circle: the general's rally before the last approach (rally.ts).
    if (!atArea && dist(c.cx, c.cz, x, z) < RALLY_NEAR && strengthNear(c.contacts, x, z, r, true) > 0 && rallyBefore(c, x, z)) {
      haltMarch(c);
      return;
    }
    // Round 16 (battleline, deploy.ts): an enemy army ahead, not yet on top of the army: form the battle
    // line facing it, walk on in it, then go in from that line.
    if (!atArea && s === 0 && roomToForm(c) && meetInLine(c, false)) return;
    // Round 16b (armybrain): an enemy force near any squad of the column (or the enemy at the area, seen with
    // no line to form): the whole army turns on it and goes in together.
    if (!atArea && meetThreat(c)) return;
    if (!atArea && s > 0 && fightBack(c) > 0) {
      c.army.label = 'Fighting on the way';
      return;
    }
    // Scenario field check: enemies that came out to meet the army short of the circle. The 'there' fight
    // leashes squads to the circle, so out here no squad was sent and the army marched into them in
    // column. It fights them where they are, with no leash, and goes on to the circle after.
    // Round 16b (armybrain): the whole enemy force seen near joins the candidates (not only the squads within
    // CLOSE: with two or three candidates half the army stood in reserve while the enemy's whole line came on),
    // and this holds until the army's centre is in the circle (not only beyond the circle's leash).
    if (atArea && armySense()) addWithin(c, c.cx, c.cz, WATCH_R + 20, true);
    if (atArea && (armySense() || dist(c.cx, c.cz, x, z) > r + ATTACK_AREA.leash) && lineFight(c) > 0) {
      c.army.label = 'Attacking the area';
      writeLine(c.army, b, c.cx, c.cz, x, z);
      return;
    }
    if (!atArea) {
      stances(c, 'march');
      const ms = marchTo(c, x, z, marchOpts(c, x, z));
      marchLabel(c, ms, 'the area');
      if (ms !== 'arrived') return;
    }
  }
  // Towers over the area, and the army goes in (it has the means, or wins anyway): its squads may fight under them.
  allowTowers(c);
  setPhase(b, 'there', c.time);
  const leash = r + ATTACK_AREA.leash;
  // Enemy squads in the circle seen now, any on top of the army, and those already fought near it.
  beginFight();
  addClose(c);
  addWithin(c, x, z, r);
  keepTargets(c, x, z, leash);
  buildingsIn(c, x, z, r, areaBuildings);
  // Round 16b (weigh): an enemy too strong for it, first seen in the circle (the army sees 45 to 60 m, a circle
  // can be wider) and not yet at its throat, is weighed as on the way (caution.ts holdBack): it does not go in.
  if (targetCount() > 0 && !inContact(c) && holdBack(c, x, z, r + AREA_KNOWN)) return;
  if (targetCount() > 0 || areaBuildings.length > 0) {
    // The general's rally before the first attack (rally.ts).
    if (rallyBefore(c, x, z)) return;
    const fought = targetCount() > 0 ? lineFight(c, x, z, leash) : 0;
    const burnt = attackBuildings(c);
    if (fought + burnt > 0) {
      // Squads with nothing to do that strayed beyond the leash come back to the circle (not riders on a
      // ride round, cavalry.ts, nor reserves, engage.ts: the brain told them this think).
      const f = standFacing(c, x, z);
      lineSlots(c.squads, x, z, f);
      for (let i = 0; i < c.squads.length; i++) {
        const sq = c.squads[i]!;
        if (wasSent(sq) || wasTold(sq) || sq.order.kind === 'attackBuilding' || dist(sq.anchor.x, sq.anchor.z, x, z) <= leash) continue;
        const role = roleOf(sq);
        if (role === 'general' || role === 'support') continue;
        moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f, true);
      }
      c.army.label = fought > 0 ? 'Attacking the area' : 'Burning the area';
      writeLine(c.army, b, c.cx, c.cz, x, z);
      return;
    }
  }
  // Enemies last seen in the circle: go and look.
  let near = Infinity;
  let nx = 0;
  let nz = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (e.visible || dist(e.x, e.z, x, z) > r) continue;
    const d = dist(e.x, e.z, c.cx, c.cz);
    if (d < near) {
      near = d;
      nx = e.x;
      nz = e.z;
    }
  }
  if (near < Infinity) {
    stances(c, 'march');
    const ms = marchTo(c, nx, nz, marchOpts(c, nx, nz, false));
    c.army.label = ms === 'arrived' ? 'Holding the area' : 'Searching the area';
    return;
  }
  // Nothing hostile left: hold the spot, fighting whatever comes into the circle.
  standAt(c, x, z, 'Area clear, holding', 'the area', r);
}

/** Round 16b: enemy squads known within this beyond the Attack Area circle are weighed before the army commits (m). */
const AREA_KNOWN = 40;

/** True when a squad of the army fights hand to hand now. */
function anyEngaged(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) if (c.squads[i]!.engaged) return true;
  return false;
}

/** An enemy squad this close to a squad of the army is at its throat (m). */
const AT_THROAT = 22;

/** True when the army is in contact: a squad in a melee, or a seen enemy military squad within AT_THROAT of one. */
function inContact(c: Ctx): boolean {
  if (anyEngaged(c)) return true;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military) continue;
    for (let i = 0; i < c.squads.length; i++) if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, e.x, e.z) < AT_THROAT) return true;
  }
  return false;
}

/** March to (x, z) and stand there in line, holding the ground around it. */
function standAt(c: Ctx, x: number, z: number, label: string, to: string, r = 45): void {
  if (c.b.march !== 'arrived' || Math.abs(c.b.goalX - x) > 8 || Math.abs(c.b.goalZ - z) > 8) {
    if (dist(c.cx, c.cz, x, z) > r) {
      // Round 16 pass 2 (battleline): an enemy army in the way is met in line.
      beginFight();
      if (meetInLine(c, false)) return;
      stances(c, 'march');
      const ms = marchTo(c, x, z, marchOpts(c, x, z));
      marchLabel(c, ms, to);
      if (ms !== 'arrived') return;
    } else {
      clearMarch(c.b);
      c.b.march = 'arrived';
      c.b.goalX = x;
      c.b.goalZ = z;
    }
  }
  const f = standFacing(c, x, z);
  lineSlots(c.squads, x, z, f);
  holdZone(c, x, z, r, r + 30, f, 0);
  if (c.b.attacking === 0) c.army.label = label;
  else c.army.label = `Fighting near ${to}`;
  c.army.path.length = 0;
}

// ---- Defend Region ----

export function orderDefendRegion(c: Ctx, o: Extract<ArmyOrder, { kind: 'defendRegion' }>): void {
  const reg = regionById(c.world, c.st, o.region);
  const name = regionName(c, o.region);
  if (reg === undefined) {
    c.army.label = 'Unknown region';
    return;
  }
  const map = c.world.map;
  const rr = regionRadius(c.world, c.st, o.region);
  // Intruders: visible enemies inside the region (not too far from its centre), and any on top of the army.
  beginFight();
  const close = addClose(c);
  let enemy = close;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || regionAt(map, e.x, e.z) !== o.region || dist(e.x, e.z, reg.x, reg.z) > rr * 1.6) continue;
    addTarget(e);
    if (e.military) enemy += e.strength;
  }
  if (targetCount() > 0 && (close > 0 || c.strength >= enemy * c.doc.engageRatio * 0.6)) {
    const f = standFacing(c, reg.x, reg.z);
    lineSlots(c.squads, reg.x, reg.z, f);
    keepTargets(c, reg.x, reg.z, rr * 1.4 + 30);
    holdFight(c, reg.x, reg.z, rr * 1.4 + 30, f, 0, close, enemy);
    c.army.label = `Defending ${name}`;
    writeLine(c.army, c.b, c.cx, c.cz, reg.x, reg.z);
    return;
  }
  const strong = targetCount() > 0;
  standAt(c, reg.x, reg.z, strong ? `Holding ${name}, enemy too strong` : `Holding ${name}`, name, Math.min(60, rr));
}

// ---- Hold Area ----

/** Round 16 pass 2: an enemy seen within this of the hold circle's edge (m) makes the hold a battle line... */
const HOLD_SEEN = 120;
/** ...up to this many times the hold radius wide. */
const HOLD_LINE = 3;

export function orderHoldArea(c: Ctx, o: Extract<ArmyOrder, { kind: 'holdArea' }>): void {
  const r = o.r > 0 && Number.isFinite(o.r) ? o.r : ARMY.holdRadius;
  const d = dist(c.cx, c.cz, o.x, o.z);
  if (c.b.phase !== 'there' && d > r) {
    beginFight();
    if (addClose(c) > 0) {
      fight(c);
      c.army.label = 'Fighting';
      return;
    }
    // Round 16 (battleline, deploy.ts): an enemy army in the way is met in line.
    if (meetInLine(c, false)) return;
    stances(c, 'march');
    const ms = marchTo(c, o.x, o.z, marchOpts(c, o.x, o.z));
    marchLabel(c, ms, 'the area');
    if (ms !== 'arrived') return;
  }
  setPhase(c.b, 'there', c.time);
  const f = standFacing(c, o.x, o.z);
  const width = lineSlots(c.squads, o.x, o.z, f);
  // Round 16 pass 2 (battleline): with an enemy army in sight the hold stands as a battle line up to
  // HOLD_LINE x the radius wide (a box only past that), and fights as one (reserves, riders on the wings).
  const seen = strengthNear(c.contacts, o.x, o.z, r + HOLD_SEEN, true) > 0;
  if (width > r * (seen ? HOLD_LINE : 1.6)) boxSlots(c.squads, o.x, o.z, f, r * 0.8);
  holdZone(c, o.x, o.z, r, r + 6, f, 0, true);
  c.army.label = c.b.attacking > 0 ? 'Fighting in the area' : 'Holding';
  c.army.path.length = 0;
}

// ---- Capture Objective ----

/** The objective at (x, z), if milestone 7 placed one there. */
function objectiveAt(c: Ctx, x: number, z: number): Objective | null {
  let best: Objective | null = null;
  let bestD = 25;
  const list = c.world.objectives;
  for (let i = 0; i < list.length; i++) {
    const ob = list[i]!;
    const d = dist(ob.x, ob.z, x, z);
    if (d < bestD) {
      bestD = d;
      best = ob;
    }
  }
  return best;
}

export function orderCaptureObjective(c: Ctx, o: Extract<ArmyOrder, { kind: 'captureObjective' }>): void {
  const ob = objectiveAt(c, o.x, o.z);
  const def = ob !== null ? OBJECTIVES[ob.kind] : null;
  const name = def !== null ? def.name : 'the objective';
  const holdR = def !== null && def.holdRadius > 0 ? def.holdRadius : 12;
  const x = ob !== null ? ob.x : o.x;
  const z = ob !== null ? ob.z : o.z;
  if (c.b.phase !== 'there' && dist(c.cx, c.cz, x, z) > holdR + 20) {
    beginFight();
    if (addClose(c) > 0) {
      fight(c);
      c.army.label = `Fighting near ${name}`;
      return;
    }
    // The enemy known to hold the point outweighs the doctrine's engage ratio: wait for more.
    const known = strengthNear(c.contacts, x, z, holdR + 40);
    if (known > 0 && c.strength < known * c.doc.engageRatio) {
      haltMarch(c);
      stances(c, 'hold');
      c.army.label = waitLabel(squadsShort(c, known, c.doc.engageRatio));
      return;
    }
    // Enemies hold the point: the general's rally before the last approach (rally.ts).
    if (known > 0 && dist(c.cx, c.cz, x, z) < RALLY_NEAR) {
      if (rallyBefore(c, x, z)) {
        haltMarch(c);
        return;
      }
    }
    // Round 16b (armybrain): gather the stragglers before contact; a force near the column is fought by all.
    if (gatherBefore(c)) return;
    // Round 16 pass 2 (battleline): an enemy army in the way is met in line.
    if (roomToForm(c) && meetInLine(c, false)) return;
    if (meetThreat(c)) return;
    stances(c, 'march');
    const ms = marchTo(c, x, z, marchOpts(c, x, z));
    marchLabel(c, ms, name);
    if (ms !== 'arrived') return;
  }
  setPhase(c.b, 'there', c.time);
  const f = standFacing(c, x, z);
  // Everyone stands on the point: the hold counts soldiers inside its circle.
  boxSlots(c.squads, x, z, f, holdR * 0.75);
  holdZone(c, x, z, holdR + 25, holdR + 40, f, 0);
  c.army.path.length = 0;
  if (c.b.attacking > 0) c.army.label = `Clearing ${name}`;
  else if (ob !== null && ob.owner >= 0 && allied(c.world, c.owner, ob.owner)) c.army.label = `Holding ${name}`;
  else if (ob !== null && ob.capturer === c.owner && ob.capture > 0) c.army.label = `Capturing ${Math.round(ob.capture * 100)}%`;
  else c.army.label = ob !== null ? `Taking ${name}` : 'Holding';
}

// ---- Patrol ----

export function orderPatrol(c: Ctx, o: Extract<ArmyOrder, { kind: 'patrol' }>): void {
  const n = o.points.length;
  if (n === 0) {
    orderNone(c);
    return;
  }
  // Fight what it meets, unless it is hopeless.
  beginFight();
  const close = addClose(c, 50);
  if (close > 0 && c.strength >= close * 0.5) {
    fight(c);
    c.army.label = 'Fighting';
    return;
  }
  const i = c.b.idx % n;
  const p = o.points[i]!;
  if (n === 1) {
    standAt(c, p.x, p.z, 'Holding', 'the point');
    return;
  }
  // Round 16 pass 2 (battleline): an enemy army in the way is met in line.
  if (meetInLine(c, false)) return;
  stances(c, 'march');
  const ms = marchTo(c, p.x, p.z, marchOpts(c, p.x, p.z, false));
  if (ms === 'arrived') {
    c.b.idx = (i + 1) % n;
    clearMarch(c.b);
  }
  c.army.label = ms === 'wait' ? 'Planning route' : `Patrolling (${i + 1} of ${n})`;
}

// ---- Dig In ----

export function orderDigIn(c: Ctx, o: Extract<ArmyOrder, { kind: 'digIn' }>): void {
  if (c.b.phase !== 'there' && dist(c.cx, c.cz, o.x, o.z) > 25) {
    beginFight();
    if (addClose(c) > 0) {
      fight(c);
      c.army.label = 'Fighting';
      return;
    }
    // Round 16 pass 2 (battleline): an enemy army in the way is met in line.
    if (meetInLine(c, false)) return;
    stances(c, 'march');
    const ms = marchTo(c, o.x, o.z, marchOpts(c, o.x, o.z, true, o.facing));
    marchLabel(c, ms, 'dig in');
    if (ms !== 'arrived') return;
  }
  setPhase(c.b, 'there', c.time);
  const width = lineSlots(c.squads, o.x, o.z, o.facing);
  const r = width * 0.5 + 25;
  holdZone(c, o.x, o.z, r, r + 15, o.facing, 0);
  c.army.path.length = 0;
  // Squads standing in their place build the age's field defenses in front of them (one command).
  // Only foot soldiers dig: riders, guns and the general just hold (the command would refuse them
  // and hold them off the army as a direct order).
  let ids: number[] | null = null;
  let waiting = false;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    if (rec.dug === c.b.serial) continue;
    if (!canDig(sq)) {
      rec.dug = c.b.serial;
      continue;
    }
    if (sq.engaged || !arrived(c.st, sq, 6) || dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!) > 8) {
      waiting = true;
      continue;
    }
    rec.dug = c.b.serial;
    (ids ??= []).push(sq.id);
  }
  if (ids !== null) c.world.issue({ kind: 'digIn', squadIds: ids, facing: o.facing });
  let building = false;
  const fw = c.world.fieldworks;
  for (let i = 0; i < fw.length && !building; i++) {
    const w = fw[i]!;
    if (w.owner === c.owner && w.state === 'site' && dist(w.x, w.z, o.x, o.z) < r) building = true;
  }
  if (c.b.attacking > 0) c.army.label = 'Fighting';
  else c.army.label = waiting || ids !== null || building ? 'Digging in' : 'Holding';
}
