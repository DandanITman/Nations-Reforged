// Targets and engagement (docs/TECH.md section 15.2): stance-based target choice every 0.5 s, and
// what each squad's anchor should do about its target (approach, creep, face it, back away).
// Movement reads the requests in SquadCombat on the next tick. Squads with a structure target are
// handled by siege.ts (TECH 23.2), squads with a field work target by siegeWorks.ts (TECH 30). Every
// path search here plans as the squad's owner, so enemy gates stay shut (TECH 23.3). Enemies are
// hostile owners (teams, sides.ts); squads sheltered in a Town Hall neither pick nor make targets.

import { angleDiff } from '../../core/math';
import { MELEE, RANGED } from '../../data/weapons';
import { isHeavy } from '../nav/heavy';
import { hiddenFrom } from '../heroes/buffs';
import type { Squad } from '../types';
import { motionOf } from '../units/motion';
import type { World } from '../World';
import {
  ARRIVE_GOAL,
  ATTACKED_MEMORY,
  ATTACKER_REACH,
  DEFENSIVE_ACQUIRE,
  DUEL_SPACING,
  FACE_SLACK,
  GUN_LAY,
  LOST_SLACK,
  HELP_REACH,
  MELEE_ACQUIRE,
  PAIR_SLACK,
  RANGED_APPROACH,
  RANGED_SETTLE,
  RANGED_SLIP,
  RANGED_STOP,
  REPATH_INTERVAL,
  REPATH_MOVE,
  RETARGET_INTERVAL,
  SKIRMISH_CLOSE,
  SKIRMISH_COOLDOWN,
  SKIRMISH_HOLD,
  SKIRMISH_RANGE,
  SKIRMISH_RETREAT,
  SWARM_MEN,
} from './constants';
import { len, nearestFoe, nearestSoldier, segDist2 } from './scan';
import { screened, unscreened } from './screen';
import { canSearch, searchPath } from './search';
import { gearWeapon } from './gear';
import { lineClear } from './ranged';
import { foe } from './sides';
import { aimOf, countShares, moveShare, shareCost } from './share';
import { reformStep } from './reform';
import { autoStructure, siegeTargets, stonesOnly } from './siege';
import { siegeOf, siegeStateOf } from './siegeState';
import { workTargets } from './siegeWorks';
import { combatStateOf, goingFor, squadCombatOf, type CombatState, type SquadCombat } from './state';
import { endSweepFight, keepHand, sweepLeft, sweepMarching, sweepNearer, sweepScan } from './sweep';
import { shunned } from './towerShy';
import { offGround, wallRangeMult } from './wallMen';
import { frontageOf, rankCount } from '../units/formation';

const tmp = { x: 0, z: 0 };

// ---- Play-test round 13 (engage): steady gun lines, clear lines of fire, flanks ----
/**
 * A volley squad under an attack order whose rank held its fire twice for friends in the line (ranged.ts
 * stepVolley) steps aside or forward, up to STEP_MAX m, at most once every STEP_WAIT s.
 */
const STEP_MAX = 8;
const STEP_WAIT = 6;
/** Steps a blocked gun line tries, as (right, ahead) pairs in meters along the way to its target. */
const STEPS = [4, 0, STEP_MAX, 0, 4, 4, 0, 5, STEP_MAX, 4];
/**
 * Pike and shot: a volley squad under an attack order steps back behind its own melee (a friend within
 * SCREEN_FRIEND m) once enemy foot or riders not yet in a melee come within SCREEN_NEAR m of it, at most
 * once per SCREEN_COOLDOWN s. It walks in again only after SCREEN_HOLD s and once that enemy is SCREEN_FAR
 * m off or in a melee (hysteresis: no to and fro).
 */
const SCREEN_NEAR = 20;
const SCREEN_FAR = 30;
const SCREEN_FRIEND = 30;
const SCREEN_COOLDOWN = 45;
const SCREEN_HOLD = 8;
/**
 * Flanks: riders with an attack order more than FLANK_MIN m from a target that is in a melee with
 * other squads ride round to a point FLANK_OFF m off its side or rear when the way there is clear and
 * at most FLANK_LONGER times the straight way, and charge from there; they give up the ride after
 * FLANK_MAX s. A target that is free to turn and brace is charged straight on (spears still beat horse).
 */
const FLANK_MIN = 25;
const FLANK_OFF = 10;
const FLANK_LONGER = 1.4;
const FLANK_ARRIVE = 5;
const FLANK_MAX = 20;
/** Attackers on foot head for points spread over this share of the target's frontage. */
const SPREAD_SHARE = 0.8;
/** Round 16 (battleline): a squad lapping round a target its friends already fight leaves this much room past the target's flank (m). */
const LAP_GAP = 1.5;
/**
 * Scenario field check: a gun squad walking in keeps this many meters (past both blocks' radii) from
 * enemy foot and riders, and tries spots this far round its target (rad, each side) when the straight
 * way passes too close.
 */
const WALK_GUARD = 8;
const WALK_TURNS = [0.45, 0.45, 0.9, 0.9];

/** The range a ranged squad shoots at: its weapon as its Forge gear makes it, grown on a wall (ranged.ts fires with the same). */
export const shotRange = (sq: Squad, sc: SquadCombat): number => gearWeapon(sc.gear, RANGED[sq.type.ranged!]).range * wallRangeMult(sq);

/**
 * Gap from (x, z) to the nearest living man of `t` (Infinity with none): the one range measure of ranged
 * fire (play-test round 13), man to man, the same as the volley gate and the target pick (ranged.ts).
 */
export function rangedGap(t: Squad, x: number, z: number): number {
  const n = nearestSoldier(t, x, z);
  return n !== null ? len(n.pos.x - x, n.pos.z - z) : Infinity;
}

/** Measure from the piece, not its trailing crew. Round shot uses the target block's
 * edge (artillery.ts), while a bolt still needs an individual soldier in reach. */
export function shotGap(sq: Squad, sc: SquadCombat, t: Squad): number {
  const g = sq.gun;
  if (g === null) return rangedGap(t, sc.cx, sc.cz);
  if (sq.type.ranged !== null && RANGED[sq.type.ranged].projectile === 'roundshot') {
    const tc = squadCombatOf(t);
    return tc.alive > 0 ? len(tc.cx - g.pos.x, tc.cz - g.pos.z) - tc.radius : Infinity;
  }
  return rangedGap(t, g.pos.x, g.pos.z);
}

/** True for a squad that fires volleys (gunpowder foot). */
const volleys = (sq: Squad): boolean => sq.type.ranged !== null && RANGED[sq.type.ranged].volley;

/** Count down timers and re-pick targets on each squad's 0.5 s schedule. */
export function updateTargets(world: World, cs: CombatState, dt: number): void {
  const squads = world.squads;
  const works = siegeStateOf(world).workSquads.length > 0;
  // Round 16 (battleline, share.ts): how many melee squads go for each enemy squad, kept up to date as
  // squads pick below, so squads picking in the same tick spread over the enemy's front.
  countShares(world);
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed) continue;
    const before = aimOf(sq);
    updateTarget(world, cs, q, sq, works, dt);
    moveShare(world, sq, before, aimOf(sq));
  }
}

/** One squad's timers and target (updateTargets). */
function updateTarget(world: World, cs: CombatState, q: number, sq: Squad, works: boolean, dt: number): void {
  const sc = cs.scs[q]!;
  sc.repathT -= dt;
  if (sc.disengageT > 0) sc.disengageT = Math.max(0, sc.disengageT - dt);
  if (sc.dashT > 0) sc.dashT = Math.max(0, sc.dashT - dt);
  if (sc.goForT > 0) sc.goForT = sq.order.kind === 'attack' && sq.order.target === sc.goFor ? Math.max(0, sc.goForT - dt) : 0;
  if (sq.retreating || sq.garrison >= 0) {
    sq.target = -1;
    return;
  }
  sc.retargetT -= dt;
  const due = sc.retargetT <= 0;
  if (due) sc.retargetT = Math.max(0, sc.retargetT + RETARGET_INTERVAL);
  // An attack move (sweep.ts) keeps an army's brain off the squad while it lasts.
  const sw = sq.order.sweep;
  if (sw !== undefined) keepHand(world, sq);
  // A field work or structure target (siege orders, or an idle stone engine's pick) rules the squad
  // while it lasts.
  if (works && workTargets(world, sq, sc)) return;
  if (sq.targetBuilding !== -1 && siegeTargets(world, cs, sq, sc, due)) return;
  // A structure or field work fight of an attack move ended (a hold with the sweep): fight on or march on.
  if (sq.order.kind === 'hold' && sq.order.sweep !== undefined && siegeOf(sq).work === -1) {
    endSweepFight(world, cs, sq, sc, sq.order.sweep);
    return;
  }
  if (stonesOnly(sq)) {
    // Stone engines never shoot squads; idle and aggressive, they pick a structure in range.
    sq.target = -1;
    if (due) {
      if (sw !== undefined && sq.order.kind === 'move') sweepScan(world, cs, sq, sc, sw);
      else autoStructure(world, sq);
    }
    return;
  }
  if (sq.order.kind === 'attack') {
    // Attack orders follow their target every tick: it may die at any time. A general whose guard
    // came back round him (round 10b, screen.ts) hands the order on to his nearest guard.
    let t = world.getSquad(sq.order.target);
    if (t !== undefined && t.type.special === 'general' && !t.destroyed && screened(t)) {
      t = unscreened(world, t);
      sq.order.target = t.id;
    }
    if (t === undefined || t.destroyed || t.garrison >= 0 || !foe(cs, t.owner, sq.owner)) {
      endAttack(sq, sc);
      if (sw !== undefined) endSweepFight(world, cs, sq, sc, sw);
    } else if (sw !== undefined && due && sweepLeft(world, sq, sc, t, sw)) endSweepFight(world, cs, sq, sc, sw);
    // An attack move takes the nearest enemy again on each scan; a plain attack order keeps its target.
    else if (sw === undefined || !due || !sweepNearer(world, cs, sq, sc, t, sw)) sq.target = t.id;
    if (due && sq.stance === 'skirmish' && !sweepMarching(sq)) skirmish(world, sq, sc, cs);
    return;
  }
  // Marching on an attack move: scan on the schedule. Under Hold Fire it is only a move (stance rules below).
  if (sw !== undefined && sq.order.kind === 'move' && sq.stance !== 'holdFire') {
    sq.target = -1;
    if (due) sweepScan(world, cs, sq, sc, sw);
    return;
  }
  if (sq.target !== -1) {
    const t = world.getSquad(sq.target);
    if (t === undefined || t.destroyed || t.garrison >= 0) {
      // Away from its place, it looks for the next enemy of this fight before it walks back.
      sq.target = sc.hasHome ? acquire(world, sq, sc, cs) : -1;
      if (sq.target === -1) targetLost(world, sq, sc);
    }
  }
  if (!due) return;
  const prev = sq.target;
  sq.target = acquire(world, sq, sc, cs);
  if (prev !== -1 && sq.target === -1) targetLost(world, sq, sc);
  if (sq.stance === 'skirmish') skirmish(world, sq, sc, cs);
}

/** True when the squad can shoot (has a ranged weapon and is not holding fire). */
export const shoots = (sq: Squad): boolean => sq.type.ranged !== null && sq.stance !== 'holdFire';

/** Contact distance for a melee weapon: reach plus pairing slack plus a little. */
const contact = (sq: Squad): number => MELEE[sq.type.melee].reach + PAIR_SLACK + 0.5;

/**
 * The stance's pick (TECH 15.2): the nearest enemy squad in acquisition range, preferring one
 * that attacks this squad. The current target is kept a little past the range.
 */
function acquire(world: World, sq: Squad, sc: SquadCombat, cs: CombatState): number {
  // Great Wall melee infantry hold their posts. The melee step pairs them with enemies
  // that climb up to them, without targeting unreachable ground troops or leaving the wall.
  if (sq.type.ranged === null && offGround(sq)) return -1;
  // Engine crews without a ranged weapon (rams, ladders) never go after squads: they only defend.
  if (sq.type.gun !== null && sq.type.ranged === null) return -1;
  // A general never charges (TECH 33.x): whatever his stance he fights only an enemy that reaches him.
  if (sq.type.special === 'general') {
    // Screened by his guard (round 10b, screen.ts), he stays out of the fight as no one may pick him.
    if (sc.screened) return -1;
    const r = contact(sq);
    return nearestFoe(world, cs, sq, sc, r, r);
  }
  const ranged = shoots(sq);
  // From a wall (wallMen.ts) the range grows with the wall's height.
  // Forge gear (play-test round 10b): Fletching adds to bow range.
  const range = ranged ? shotRange(sq, sc) : 0;
  let reach: number;
  let attackerReach: number;
  switch (sq.stance) {
    case 'aggressive':
    case 'skirmish':
      reach = ranged ? range : MELEE_ACQUIRE;
      attackerReach = ranged ? range : ATTACKER_REACH;
      break;
    case 'defensive':
      reach = DEFENSIVE_ACQUIRE;
      attackerReach = ranged ? range : ATTACKER_REACH;
      break;
    case 'standGround':
      reach = ranged ? range : contact(sq);
      attackerReach = reach;
      break;
    case 'holdFire':
      reach = 0;
      attackerReach = contact(sq);
      break;
  }
  const id = nearestFoe(world, cs, sq, sc, reach, attackerReach);
  if (id === -1) return helpFriend(world, sq, sc, cs);
  // An enemy who goes for a friend is his fight: the squad walks back after it (helpFriend).
  if (sq.target === -1 && !sc.hasHome && mayHelp(world, sq) && world.getSquad(world.getSquad(id)?.target ?? -1)?.owner === sq.owner && world.getSquad(id)!.target !== sq.id) setHome(sq, sc);
  // Round 16b (weigh, towerShy.ts): a hand-to-hand squad out of an army, out of reach of seen enemy towers, does
  // not run in under them after a new mark that stands there (one at it is still fought); it takes the next
  // nearest instead. An army's squads are its brain's (caution.ts reins, the siege's own rules).
  if (ranged || sq.engaged || id === sq.target || sq.army >= 0) return id;
  const t = world.getSquad(id);
  if (t === undefined || !shunned(world, sq, t, sq.anchor.x, sq.anchor.z, sc.attackedBy, 0)) return id;
  const next = nearestFoe(world, cs, sq, sc, reach, attackerReach, id);
  const n = next !== -1 ? world.getSquad(next) : undefined;
  return n !== undefined && !shunned(world, sq, n, sq.anchor.x, sq.anchor.z, sc.attackedBy, 0) ? next : -1;
}

/** An idle fighting squad on Aggressive or Defensive, under no army order. */
function mayHelp(world: World, sq: Squad): boolean {
  if (sq.order.kind !== 'hold' || (sq.stance !== 'aggressive' && sq.stance !== 'defensive')) return false;
  if (sq.type.role !== 'military' || sq.type.gun !== null || (sq.type.special !== null && sq.type.special !== 'hero') || offGround(sq)) return false;
  return sq.army < 0 || (world.getArmy(sq.army)?.order.kind ?? 'none') === 'none';
}

/**
 * The enemy of a friend who fights, or was hit in the last ATTACKED_MEMORY s, within HELP_REACH: an idle
 * squad on Aggressive or Defensive goes to help him, and walks back to its place after it (targetLost). An
 * enemy who shoots at the squad itself from out of its reach is answered the same way. Distances count from
 * the place it left, so one fight cannot lead it on to the next. -1 when nobody needs help. Squads of an
 * army under an order are left to its brain; engines stay where they were put.
 */
function helpFriend(world: World, sq: Squad, sc: SquadCombat, cs: CombatState): number {
  if (!mayHelp(world, sq)) return -1;
  const x = sc.hasHome ? sc.homeX : sc.cx;
  const z = sc.hasHome ? sc.homeZ : sc.cz;
  const squads = world.squads;
  let best = -1;
  let bestScore = Infinity;
  for (let q = 0; q < squads.length; q++) {
    const f = squads[q]!;
    const fc = cs.scs[q]!;
    if (f.owner !== sq.owner || f.destroyed || f.garrison >= 0) continue;
    const hit = world.time - fc.attackedAt < ATTACKED_MEMORY;
    if (!hit && !f.engaged) continue;
    if (f !== sq && len(fc.cx - x, fc.cz - z) - fc.radius - sc.radius > HELP_REACH) continue;
    const e = world.getSquad(f.engaged && f.target !== -1 ? f.target : hit ? fc.attackedBy : -1);
    if (e === undefined || e.destroyed || e.garrison >= 0 || !foe(cs, e.owner, sq.owner) || hiddenFrom(e, sq.owner)) continue;
    const ec = squadCombatOf(e);
    if (ec.alive === 0 || ec.screened || (sq.type.ranged === null && offGround(e))) continue;
    const gap = len(ec.cx - x, ec.cz - z) - ec.radius;
    if (gap > ATTACKER_REACH || shunned(world, sq, e, sq.anchor.x, sq.anchor.z, sc.attackedBy, 0)) continue;
    const score = gap + shareCost(world, sq, e);
    if (score < bestScore) {
      bestScore = score;
      best = e.id;
    }
  }
  if (best !== -1 && !sc.hasHome) setHome(sq, sc);
  return best;
}

/** The place the squad walks back to when its fight is over. */
function setHome(sq: Squad, sc: SquadCombat): void {
  sc.hasHome = true;
  sc.homeX = sq.anchor.x;
  sc.homeZ = sq.anchor.z;
  sc.homeFacing = sq.facing;
}

/** The squad's auto target is gone: stop a chase, and a squad that left its place walks back to it. */
function targetLost(world: World, sq: Squad, sc: SquadCombat): void {
  sq.charging = false;
  if (sq.order.kind !== 'hold') return;
  if (sc.combatPath) {
    sq.path = [];
    sc.combatPath = false;
    sc.fleeRun = false;
  }
  if (sc.hasHome) {
    sc.hasHome = false;
    const nav = world.map.nav;
    nav.mover = sq.owner;
    const path = nav.findPath(sq.anchor, { x: sc.homeX, z: sc.homeZ });
    nav.mover = -1;
    if (path !== null && path.length > 0) {
      const end = path[path.length - 1]!;
      sq.path = path;
      sq.order = { kind: 'move', target: { x: end.x, z: end.z }, facing: sc.homeFacing, frontage: null };
      sq.moving = true;
      motionOf(sq).settle = 0;
    }
  }
}

/** End a forced pursuit and resume stance-based targeting at the current position. */
export function endAttack(sq: Squad, sc: SquadCombat): void {
  sq.order = { kind: 'hold' };
  sq.target = -1;
  sq.charging = false;
  sc.chargeArmed = false;
  if (sc.combatPath) {
    sq.path = [];
    sc.combatPath = false;
  }
}

/**
 * Skirmish stance: ranged squads back away from a melee enemy coming at them inside SKIRMISH_RANGE,
 * once per SKIRMISH_COOLDOWN and never from one already inside SKIRMISH_CLOSE (no kiting, play-test
 * round 4): a squad that backed off stands and shoots, and fights the melee that reaches it.
 * Play-test round 12: only an enemy that has this squad as its target and is not in a melee already
 * counts (archers no longer run from a fight their own spears hold), and only one that runs no faster
 * (a step back from riders gains nothing). Volley lines never back off: they stand and fire.
 */
function skirmish(world: World, sq: Squad, sc: SquadCombat, cs: CombatState): void {
  // Men on a wall hold their spots.
  if (sq.type.ranged === null || sq.engaged || sc.fleeRun || sq.type.gun !== null || offGround(sq)) return;
  if (RANGED[sq.type.ranged].volley) return;
  if (world.time - sc.skirmishAt < SKIRMISH_COOLDOWN) return;
  const squads = world.squads;
  let threat = -1;
  let threatGap = SKIRMISH_RANGE;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    if (e.destroyed || e.type.ranged !== null || e.retreating || e.engaged || e.target !== sq.id || !foe(cs, e.owner, sq.owner)) continue;
    if (e.type.runSpeed > sq.type.runSpeed) continue;
    const ec = cs.scs[q]!;
    if (ec.alive === 0) continue;
    const gap = len(ec.cx - sc.cx, ec.cz - sc.cz) - ec.radius - sc.radius;
    if (gap < threatGap) {
      threatGap = gap;
      threat = q;
    }
  }
  if (threat === -1 || threatGap < SKIRMISH_CLOSE) return;
  const ec = cs.scs[threat]!;
  let ax = sc.cx - ec.cx;
  let az = sc.cz - ec.cz;
  const l = len(ax, az);
  if (l < 1e-6) {
    ax = -Math.sin(sq.facing);
    az = -Math.cos(sq.facing);
  } else {
    ax /= l;
    az /= l;
  }
  const nav = world.map.nav;
  nav.mover = sq.owner;
  const found = nav.nearestWalkableInto(sq.anchor.x + ax * SKIRMISH_RETREAT, sq.anchor.z + az * SKIRMISH_RETREAT, 20, tmp);
  const path = found ? nav.findPath(sq.anchor, tmp) : null;
  nav.mover = -1;
  if (path === null || path.length === 0) return;
  sq.path = path;
  sc.combatPath = true;
  sc.fleeRun = true;
  sc.skirmishAt = world.time;
  sq.moving = true;
  motionOf(sq).settle = 0;
}

/**
 * Set this tick's movement requests from each squad's target: melee squads path to it and creep
 * once engaged; ranged squads move into range under an attack order, else stand and face it.
 */
export function updateIntents(world: World, cs: CombatState): void {
  const squads = world.squads;
  listAttackers(world, cs);
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const sc = cs.scs[q]!;
    sc.creep = false;
    sc.wantFacing = Number.NaN;
    if (sc.lapFor !== sq.target || sq.order.kind === 'move' || sq.targetBuilding !== -1) sc.lapFor = -1;
    if (sq.destroyed || sq.retreating || sq.garrison >= 0) continue;
    if (sc.fleeRun && sq.path.length === 0) {
      sc.fleeRun = false;
      sc.combatPath = false;
    }
    if (sc.fleeRun) continue;
    if (sc.combatPath && sq.path.length === 0) sc.combatPath = false;
    // A step (play-test round 13) ends with its path, or when an order took the path away.
    if (sc.stepping && !sc.combatPath) sc.stepping = false;
    // Squads at a structure take their requests from siege.ts.
    if (sq.targetBuilding !== -1) continue;
    // Round 16 pass 2 (battleline, reform.ts): a squad out of its fight faces the threat and closes its files.
    reformStep(world, cs, q, sq, sc);
    if (sq.target === -1 || sq.order.kind === 'move') continue;
    const t = world.getSquad(sq.target);
    if (t === undefined || t.destroyed) continue;
    const tc = squadCombatOf(t);
    if (tc.alive === 0) continue;
    if (sq.type.ranged === null) meleeIntent(world, sq, sc, t, tc);
    else rangedIntent(world, sq, sc, t, tc);
  }
}

/**
 * Melee attackers of each target this tick, not in contact yet (play-test round 13): each heads for its
 * own point across the target's frontage (spreadPoint). Lists are reused from tick to tick.
 */
const attackers = new Map<number, Squad[]>();
/** Round 16 (battleline): melee squads already in contact with each target this tick (lapPoint). */
const holders = new Map<number, Squad[]>();
const listPool: Squad[][] = [];

function listAttackers(world: World, cs: CombatState): void {
  for (const list of attackers.values()) {
    list.length = 0;
    listPool.push(list);
  }
  attackers.clear();
  for (const list of holders.values()) {
    list.length = 0;
    listPool.push(list);
  }
  holders.clear();
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.retreating || sq.garrison >= 0 || sq.type.ranged !== null) continue;
    if (sq.target === -1 || sq.targetBuilding !== -1 || sq.order.kind === 'move' || cs.scs[q]!.fleeRun) continue;
    const map = sq.engaged ? holders : attackers;
    let list = map.get(sq.target);
    if (list === undefined) {
      list = listPool.pop() ?? [];
      map.set(sq.target, list);
    }
    list.push(sq);
  }
}

/** Scratch approach point. */
const goalPt = { x: 0, z: 0 };

function meleeIntent(world: World, sq: Squad, sc: SquadCombat, t: Squad, tc: SquadCombat): void {
  const ordered = sq.order.kind === 'attack';
  // Stand ground and hold fire never move on their own; they fight what reaches them. A chase
  // that was under way when the stance changed stops here. Nor does a general (TECH 33.x).
  if (!ordered && (sq.stance === 'standGround' || sq.stance === 'holdFire' || sq.type.special === 'general')) {
    stopCombatPath(sq, sc);
    return;
  }
  if (!ordered && sc.braceHold) {
    stopCombatPath(sq, sc);
    return;
  }
  if (sq.engaged && goingFor(sc) === -1) {
    // In contact: hold the line and creep toward the enemy to keep it touching.
    stopCombatPath(sq, sc);
    const n = nearestSoldier(t, sq.anchor.x, sq.anchor.z);
    if (n === null) return;
    const stop = DUEL_SPACING * MELEE[sq.type.melee].reach + 0.5;
    if (len(n.pos.x - sq.anchor.x, n.pos.z - sq.anchor.z) > stop) {
      sc.creep = true;
      sc.creepX = n.pos.x;
      sc.creepZ = n.pos.z;
    }
    return;
  }
  if (!ordered && sq.stance === 'defensive' && !sc.hasHome) setHome(sq, sc);
  // Play-test round 13: riders ride round to a flank first; every attacker heads for its own point
  // across the target's frontage, so a few squads on one target do not bunch on its centre.
  if (!(ordered && flankPoint(world, sq, sc, t, tc, goalPt))) spreadPoint(sq, sc, t, tc, goalPt);
  approach(world, sq, sc, goalPt.x, goalPt.z);
}

/** Half the frontage of a squad's block (m). */
const halfFront = (t: Squad): number => frontageOf(t.files, t.formation, t.type.spacing) * 0.5 + t.type.radius;

/** Half the depth of a squad's block (m). */
const halfDepth = (t: Squad, tc: SquadCombat): number => Math.max(1, rankCount(tc.alive, t.files) * t.type.spacing * 0.5);

/**
 * The point `sq` heads for on target `t`: on its line through the centre, across the face the attackers
 * come at. One attacker heads for the centre, as before; several share that face out, left to right as
 * they come. Review fix: the axis is square to the way the attackers come from (their mean), not the
 * target's own front, so attackers on its flank or rear are not sent round to its far side.
 */
function spreadPoint(sq: Squad, sc: SquadCombat, t: Squad, tc: SquadCombat, out: { x: number; z: number }): void {
  if (lapPoint(sq, sc, t, tc, out)) return;
  const list = attackers.get(t.id);
  let rx = Math.cos(t.facing);
  let rz = -Math.sin(t.facing);
  let w = halfFront(t) * SPREAD_SHARE;
  if (list !== undefined && list.length >= 2) {
    let mx = 0;
    let mz = 0;
    for (let i = 0; i < list.length; i++) {
      const oc = squadCombatOf(list[i]!);
      mx += oc.cx - tc.cx;
      mz += oc.cz - tc.cz;
    }
    const l = len(mx, mz);
    if (l > 1e-6) {
      const ax = mz / l;
      const az = -mx / l;
      // The block's half extent along that axis: its half frontage, its half depth, or between.
      const along = Math.abs(ax * rx + az * rz);
      w = (halfFront(t) * along + halfDepth(t, tc) * (1 - along)) * SPREAD_SHARE;
      rx = ax;
      rz = az;
    }
  }
  const u = (sc.cx - tc.cx) * rx + (sc.cz - tc.cz) * rz;
  let lat: number;
  if (list === undefined || list.length < 2) lat = 0;
  else {
    // Rank among the attackers by where they stand across the target's front (ties by id).
    let k = 0;
    for (let i = 0; i < list.length; i++) {
      const o = list[i]!;
      if (o === sq) continue;
      const oc = squadCombatOf(o);
      const v = (oc.cx - tc.cx) * rx + (oc.cz - tc.cz) * rz;
      if (v < u || (v === u && o.id < sq.id)) k++;
    }
    lat = -w + (2 * w * k) / (list.length - 1);
  }
  out.x = tc.cx + rx * lat;
  out.z = tc.cz + rz * lat;
}

/**
 * Round 16 (battleline: blocks pushed into the backs of friends that already fought their target): when
 * own melee blocks already hold target `t` in contact, a squad coming at it goes round to the target's
 * flank on the side those blocks leave free (seen from where the squad comes), beside them, not behind
 * them. Two coming squads take the two flanks. Writes the point to `out`; false when nobody holds `t`.
 */
function lapPoint(sq: Squad, sc: SquadCombat, t: Squad, tc: SquadCombat, out: { x: number; z: number }): boolean {
  const held = holders.get(t.id);
  // A remnant of a few men has no flank to lap: everyone goes straight in (the swarm, round 15).
  if (held === undefined || held.length === 0 || tc.alive <= SWARM_MEN) return false;
  if (sc.lapFor === t.id) {
    // The target may move, but turning our offset with each step makes the
    // destination orbit it. Keep the chosen flank even when another squad
    // makes contact, then turn in once instead of circling the opponent.
    if (len(sq.anchor.x - tc.cx - sc.lapX, sq.anchor.z - tc.cz - sc.lapZ) < 2.5) {
      sc.lapX = 0;
      sc.lapZ = 0;
    }
    out.x = tc.cx + sc.lapX;
    out.z = tc.cz + sc.lapZ;
    return true;
  }
  let ux = sc.cx - tc.cx;
  let uz = sc.cz - tc.cz;
  const l = len(ux, uz);
  if (l < 1e-6) return false;
  ux /= l;
  uz /= l;
  // Right of the way the squad comes in, seen from the target.
  const rx = uz;
  const rz = -ux;
  let left = 0;
  let right = 0;
  for (let i = 0; i < held.length; i++) {
    const hc = squadCombatOf(held[i]!);
    const v = (hc.cx - tc.cx) * rx + (hc.cz - tc.cz) * rz;
    if (v < 0) left++;
    else right++;
  }
  let side = left < right ? -1 : left > right ? 1 : sq.id % 2 === 0 ? 1 : -1;
  // A second squad coming at the same time takes the other flank.
  const list = attackers.get(t.id);
  if (list !== undefined && list.length >= 2) {
    let k = 0;
    for (let i = 0; i < list.length; i++) if (list[i] !== sq && list[i]!.id < sq.id) k++;
    if (k % 2 === 1) side = -side;
  }
  // The target block's half extent across that way: its half frontage, its half depth, or between.
  const along = Math.abs(rx * Math.cos(t.facing) - rz * Math.sin(t.facing));
  const half = halfFront(t) * along + halfDepth(t, tc) * (1 - along);
  const lat = side * (half + halfFront(sq) * 0.5 + LAP_GAP);
  // In a crowded approach each new arrival can otherwise flip the next
  // file to the opposite side. Keep close-range responses flexible.
  if (sq.type.mount === 'none' && list !== undefined && list.length >= 3 && l > Math.abs(lat) * 1.5) {
    sc.lapFor = t.id;
    sc.lapX = rx * lat;
    sc.lapZ = rz * lat;
  }
  out.x = tc.cx + rx * lat;
  out.z = tc.cz + rz * lat;
  return true;
}

/**
 * Riders on an attack order: the point off the target's side or rear they ride round to before they
 * charge, into `out`; false when they go straight in (close already, on its flank already, or no
 * clear and short way round). The charge waits until they get there (flankArmed holds it).
 */
function flankPoint(world: World, sq: Squad, sc: SquadCombat, t: Squad, tc: SquadCombat, out: { x: number; z: number }): boolean {
  if (sq.type.mount !== 'horse' && sq.type.mount !== 'chariot') return false;
  const time = world.time;
  // The ride is chosen once per target, and only while the target is held in a melee.
  if (sc.flankFor !== t.id) {
    if (t.engaged) {
      sc.flankFor = t.id;
      sc.flankAt = time;
      sc.flankSide = chooseFlank(world, sq, sc, t, tc);
    } else sc.flankSide = 0;
  }
  if (sc.flankSide !== 0 && (time - sc.flankAt > FLANK_MAX || onFlank(sq, t, tc, sc.flankSide))) sc.flankSide = 0;
  if (sc.flankSide !== 0) sidePoint(t, tc, sc.flankSide, out);
  if (sc.flankSide !== 0 && len(out.x - sq.anchor.x, out.z - sq.anchor.z) < FLANK_ARRIVE) sc.flankSide = 0;
  if (sc.flankSide === 0) {
    // There (or straight in): the charge is armed again.
    if (sc.flankArmed) {
      sc.chargeArmed = true;
      sc.flankArmed = false;
    }
    return false;
  }
  if (sc.chargeArmed) {
    sc.flankArmed = true;
    sc.chargeArmed = false;
  }
  return true;
}

/** The point FLANK_OFF m off target `t`'s right (1), left (-1) or rear (2), into `out`. */
function sidePoint(t: Squad, tc: SquadCombat, side: number, out: { x: number; z: number }): void {
  const fx = Math.sin(t.facing);
  const fz = Math.cos(t.facing);
  if (side === 2) {
    const back = halfDepth(t, tc) + FLANK_OFF;
    out.x = tc.cx - fx * back;
    out.z = tc.cz - fz * back;
    return;
  }
  const off = (halfFront(t) + FLANK_OFF) * side;
  out.x = tc.cx + fz * off;
  out.z = tc.cz - fx * off;
}

/** True when the rider already stands off the target's given side (or behind it, for the rear). */
function onFlank(sq: Squad, t: Squad, tc: SquadCombat, side: number): boolean {
  const ax = sq.anchor.x - tc.cx;
  const az = sq.anchor.z - tc.cz;
  const fwd = ax * Math.sin(t.facing) + az * Math.cos(t.facing);
  if (side === 2) return fwd < -halfDepth(t, tc);
  const right = ax * Math.cos(t.facing) - az * Math.sin(t.facing);
  return right * side > halfFront(t) + 1;
}

/** Sides a rider may ride round to: right, left, rear. */
const SIDES = [1, -1, 2];

/** The flank to ride round to (1 right, -1 left, 2 rear), or 0 to go straight in. */
function chooseFlank(world: World, sq: Squad, sc: SquadCombat, t: Squad, tc: SquadCombat): number {
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  const direct = len(tc.cx - ax, tc.cz - az);
  if (direct - tc.radius < FLANK_MIN) return 0;
  // Already off its side or behind it: that is a flank charge as it is.
  for (let i = 0; i < SIDES.length; i++) if (onFlank(sq, t, tc, SIDES[i]!)) return 0;
  const nav = world.map.nav;
  let best = 0;
  let bestL = direct * FLANK_LONGER;
  const keep = (tc.radius + 3) * (tc.radius + 3);
  for (let i = 0; i < SIDES.length; i++) {
    const side = SIDES[i]!;
    sidePoint(t, tc, side, tmp);
    const l = len(tmp.x - ax, tmp.z - az) + len(tc.cx - tmp.x, tc.cz - tmp.z);
    if (l >= bestL) continue;
    // Round the block, not through it, on open ground.
    if (segDist2(tc.cx, tc.cz, ax, az, tmp.x, tmp.z) < keep) continue;
    nav.mover = sq.owner;
    const clear = nav.lineWalkableXZ(ax, az, tmp.x, tmp.z);
    nav.mover = -1;
    if (!clear) continue;
    best = side;
    bestL = l;
  }
  if (best !== 0) sc.flankAt = world.time;
  return best;
}

/** Leave a small margin for movement of the target during setup. */
const GUN_STOP = 0.96;

function rangedIntent(world: World, sq: Squad, sc: SquadCombat, t: Squad, tc: SquadCombat): void {
  // The range the squad shoots at (Forge gear, a wall), the same one ranged.ts fires with.
  const range = shotRange(sq, sc);
  const dx = tc.cx - (sq.gun?.pos.x ?? sc.cx);
  const dz = tc.cz - (sq.gun?.pos.z ?? sc.cz);
  const d = len(dx, dz);
  const gap = shotGap(sq, sc, t);
  // A shooter away from its place helps a friend (helpFriend): it walks into range as under an attack order.
  if ((sq.order.kind === 'attack' || sc.hasHome) && !sq.engaged) {
    // Walk in, stop, shoot (play-test round 12, constants RANGED_*): a walk in goes on until the gap is
    // RANGED_STOP of the range; a standing squad walks in again only when the target slipped past
    // RANGED_SLIP and it has stood RANGED_SETTLE s, or at once when the target is out of range. After
    // a skirmish back-off it stands SKIRMISH_HOLD s first.
    const time = world.time;
    // A step aside or back (play-test round 13) runs to its end first.
    if (sc.stepping) {
      if (sq.path.length > 0) {
        approach(world, sq, sc, sc.stepX, sc.stepZ);
        return;
      }
      sc.stepping = false;
      sc.rangedStandAt = time;
    }
    // A player squad with a clear shot stays put. Skirmish explicitly allows backing off.
    const stay = world.players[sq.owner]?.isHuman && sq.stance !== 'skirmish' && gap <= range;
    if (!stay && volleys(sq) && screenStep(world, sq, sc, time)) return;
    const walking = sc.combatPath && sq.path.length > 0;
    const held = time - sc.skirmishAt < SKIRMISH_HOLD || screenHeld(world, sq, sc, time);
    let go: boolean;
    if (walking) go = gap > (sq.gun ? GUN_STOP : RANGED_STOP) * range;
    else if (gap > range) go = !held;
    // Even a short step resets the entire setup timer. A stopped piece keeps its
    // firing position until the target actually leaves range, including mid-setup.
    else go = !stay && sq.gun === null && gap > RANGED_SLIP * range && time - sc.rangedStandAt >= RANGED_SETTLE && !held;
    if (go) {
      sc.lofStep = false;
      // Keep an approach that will still bring the piece into range.
      // Chasing other crews' shifting spacing goals can reverse it every tick.
      if (sq.gun && walking) {
        const end = sq.path[sq.path.length - 1]!;
        if (len(end.x - tc.cx, end.z - tc.cz) <= range * GUN_STOP + tc.radius) return;
      }
      // Toward the target, to where the gap will be RANGED_APPROACH of the range.
      const k = d > 1e-6 ? (gap - RANGED_APPROACH * range) / d : 0;
      let ox = dx * k;
      let oz = dz * k;
      // Scenario field check: gunmen sent at archers behind the enemy's melee walked straight into that
      // melee and died in it, silent. A gun squad walks round enemy foot and riders (walkRound), or stands.
      if (volleys(sq) && !walkClear(world, sq, sc, sc.cx + ox, sc.cz + oz)) {
        if (!walkRound(world, sq, sc, tc, Math.max(0, d * (1 - k)), tmp)) {
          if (walking) stopCombatPath(sq, sc);
          go = false;
        } else {
          ox = tmp.x - sc.cx;
          oz = tmp.z - sc.cz;
        }
      }
      if (go) {
        if (volleys(sq)) approach(world, sq, sc, sq.anchor.x + ox, sq.anchor.z + oz);
        else {
          const x = sq.anchor.x + ox;
          const z = sq.anchor.z + oz;
          spaceOut(world, sq, sc, x, z, dx, dz, tmp);
          if (sq.gun) {
            const nav = world.map.nav;
            nav.mover = sq.owner;
            nav.heavy = isHeavy(sq.type);
            // Avoid a sideways detour. If the stand itself falls in water,
            // path toward the enemy and stop as soon as the shot is in range.
            if ((x !== tmp.x || z !== tmp.z) && !nav.lineWalkableXZ(sq.anchor.x, sq.anchor.z, tmp.x, tmp.z) &&
                nav.lineWalkableXZ(sq.anchor.x, sq.anchor.z, x, z)) {
              tmp.x = x;
              tmp.z = z;
            } else if (!nav.isWalkable(tmp.x, tmp.z)) {
              tmp.x = tc.cx;
              tmp.z = tc.cz;
            }
            nav.mover = -1;
            nav.heavy = false;
          }
          approach(world, sq, sc, tmp.x, tmp.z);
        }
        return;
      }
    }
    if (walking) {
      stopCombatPath(sq, sc);
      sc.rangedStandAt = time;
    }
    // Friends in the line of fire (ranged.ts stepVolley): step aside.
    if (sc.lofStep) {
      sc.lofStep = false;
      if (time - sc.stepAt >= STEP_WAIT && stepAside(world, sq, sc, t, tc, range, time)) return;
    }
  }
  if (sq.engaged || sq.path.length > 0) return;
  // Standing: face the target (guns lay onto it, infantry only for bigger turns).
  const want = Math.atan2(tc.cx - sq.anchor.x, tc.cz - sq.anchor.z);
  const slack = sq.gun !== null ? GUN_LAY * 0.5 : FACE_SLACK;
  if (Math.abs(angleDiff(sq.facing, want)) > slack) sc.wantFacing = want;
}

/** Ranged blocks walking in stand at least their two radii plus this apart (m). */
const RANGED_ROOM = 1;

/**
 * Round 16 (battleline: two archer blocks sent at one target walked in on converging lines and ended in
 * one heap): the anchor goal (x, z) of a ranged squad walking in, moved sideways (square to its way in,
 * (wx, wz)) off the goal or stand of each friendly ranged block it would overlap. Written to `out`.
 */
function spaceOut(world: World, sq: Squad, sc: SquadCombat, x: number, z: number, wx: number, wz: number, out: { x: number; z: number }): void {
  out.x = x;
  out.z = z;
  const wl = len(wx, wz);
  if (wl < 1e-6) return;
  const lx = wz / wl;
  const lz = -wx / wl;
  const cs = combatStateOf(world);
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const o = squads[q]!;
    const oc = cs.scs[q];
    if (o === sq || oc === undefined || oc.alive === 0 || o.destroyed || o.owner !== sq.owner || o.type.ranged === null || o.garrison >= 0) continue;
    const g = o.path.length > 0 ? o.path[o.path.length - 1]! : o.anchor;
    const need = sc.radius + oc.radius + RANGED_ROOM;
    const ex = out.x - g.x;
    const ez = out.z - g.z;
    if (ex * ex + ez * ez >= need * need) continue;
    const v = ex * lx + ez * lz;
    const side = v > 1e-3 ? 1 : v < -1e-3 ? -1 : sq.id > o.id ? 1 : -1;
    // Sideways until the gap is `need` (the part along the way in stays).
    const u = ex * wx / wl + ez * wz / wl;
    const across = Math.sqrt(Math.max(0, need * need - u * u));
    const shift = across - Math.abs(v);
    out.x += lx * side * shift;
    out.z += lz * side * shift;
  }
}

/**
 * True when a gun squad's centre can walk from where it stands to (x, z) without passing within
 * WALK_GUARD m of an enemy melee squad (foot or riders, the men of both blocks counted by their radii).
 */
function walkClear(world: World, sq: Squad, sc: SquadCombat, x: number, z: number): boolean {
  const cs = combatStateOf(world);
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    const ec = cs.scs[q];
    if (ec === undefined || ec.alive === 0 || e.destroyed || e.retreating || e.garrison >= 0) continue;
    if (e.type.ranged !== null || e.type.role !== 'military' || e.type.special === 'general' || !foe(cs, e.owner, sq.owner)) continue;
    const r = ec.radius + sc.radius + WALK_GUARD;
    if (segDist2(ec.cx, ec.cz, sc.cx, sc.cz, x, z) < r * r) return false;
  }
  return true;
}

/**
 * A spot for a gun squad's centre at `dist` m from its target's centre, round the target from where the
 * squad stands (WALK_TURNS), that walkClear allows and the anchor can walk to in a straight line. Written
 * to `out`; false when none.
 */
function walkRound(world: World, sq: Squad, sc: SquadCombat, tc: SquadCombat, dist: number, out: { x: number; z: number }): boolean {
  let ux = sc.cx - tc.cx;
  let uz = sc.cz - tc.cz;
  const l = len(ux, uz);
  if (l < 1e-6) return false;
  ux /= l;
  uz /= l;
  const nav = world.map.nav;
  const first = sc.stepSide !== 0 ? sc.stepSide : 1;
  for (let k = 0; k < WALK_TURNS.length; k++) {
    const a = WALK_TURNS[k]! * (k % 2 === 0 ? first : -first);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x = tc.cx + (ux * c - uz * s) * dist;
    const z = tc.cz + (ux * s + uz * c) * dist;
    if (!walkClear(world, sq, sc, x, z)) continue;
    nav.mover = sq.owner;
    const open = nav.lineWalkableXZ(sq.anchor.x, sq.anchor.z, sq.anchor.x + x - sc.cx, sq.anchor.z + z - sc.cz);
    nav.mover = -1;
    if (!open) continue;
    sc.stepSide = a > 0 ? 1 : -1;
    out.x = x;
    out.z = z;
    return true;
  }
  return false;
}

/** Start a step of the squad's anchor to (x, z). False when no way there was found. */
export function startStep(world: World, sq: Squad, sc: SquadCombat, x: number, z: number): boolean {
  approach(world, sq, sc, x, z);
  if (!sc.combatPath) return false;
  sc.stepping = true;
  sc.stepX = x;
  sc.stepZ = z;
  return true;
}

/**
 * A gun line whose rank held its fire for friends in the way: the first spot of STEPS (the side it
 * stepped to last time first) with the target still in range and a clear line from the middle and at
 * least one end of its front. True when the squad steps.
 */
function stepAside(world: World, sq: Squad, sc: SquadCombat, t: Squad, tc: SquadCombat, range: number, time: number): boolean {
  sc.stepAt = time;
  const cs = combatStateOf(world);
  let fx = tc.cx - sc.cx;
  let fz = tc.cz - sc.cz;
  const l = len(fx, fz);
  if (l < 1e-6) return false;
  fx /= l;
  fz /= l;
  // Right of the way to the target, and most of half the squad's own front.
  const rx = fz;
  const rz = -fx;
  const half = halfFront(sq) * 0.8;
  const first = sc.stepSide !== 0 ? sc.stepSide : 1;
  const nav = world.map.nav;
  for (let k = 0; k < STEPS.length; k += 2) {
    for (let s = 0; s < 2; s++) {
      if (STEPS[k] === 0 && s === 1) continue;
      const lat = STEPS[k]! * (s === 0 ? first : -first);
      const ox = rx * lat + fx * STEPS[k + 1]!;
      const oz = rz * lat + fz * STEPS[k + 1]!;
      const cx = sc.cx + ox;
      const cz = sc.cz + oz;
      const n = nearestSoldier(t, cx, cz);
      if (n === null) return false;
      if (len(n.pos.x - cx, n.pos.z - cz) > range * RANGED_STOP) continue;
      // The middle counts twice: the middle and one end, or both ends, must see the target.
      let clear = 0;
      for (let e = -1; e <= 1; e++) if (lineClear(world, cs, sq, cx + rx * half * e, cz + rz * half * e, n.pos.x, n.pos.z)) clear += e === 0 ? 2 : 1;
      if (clear < 3) continue;
      nav.mover = sq.owner;
      const open = nav.lineWalkableXZ(sq.anchor.x, sq.anchor.z, sq.anchor.x + ox, sq.anchor.z + oz);
      nav.mover = -1;
      if (!open) continue;
      if (lat !== 0) sc.stepSide = lat > 0 ? 1 : -1;
      return startStep(world, sq, sc, sq.anchor.x + ox, sq.anchor.z + oz);
    }
  }
  return false;
}

/**
 * Pike and shot: enemy foot or riders not in a melee within SCREEN_NEAR of this volley squad, and an own
 * or allied melee squad within SCREEN_FRIEND: step back to just behind that friend, away from the
 * enemy. Once per SCREEN_COOLDOWN. True when the squad steps.
 */
function screenStep(world: World, sq: Squad, sc: SquadCombat, time: number): boolean {
  if (sc.enemyGap >= SCREEN_NEAR || time - sc.screenAt < SCREEN_COOLDOWN) return false;
  const cs = combatStateOf(world);
  const squads = world.squads;
  let threat = -1;
  let threatGap = SCREEN_NEAR;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    const ec = cs.scs[q];
    if (ec === undefined || ec.alive === 0 || e.destroyed || e.type.ranged !== null || e.type.gun !== null || e.retreating || e.engaged) continue;
    if (e.type.role !== 'military' || !foe(cs, e.owner, sq.owner)) continue;
    const g = len(ec.cx - sc.cx, ec.cz - sc.cz) - ec.radius - sc.radius;
    if (g < threatGap) {
      threatGap = g;
      threat = q;
    }
  }
  if (threat === -1) return false;
  const ec = cs.scs[threat]!;
  let friend = -1;
  let friendD = SCREEN_FRIEND;
  for (let q = 0; q < squads.length; q++) {
    const f = squads[q]!;
    const fc = cs.scs[q];
    if (f === sq || fc === undefined || fc.alive === 0 || f.destroyed || f.retreating || f.garrison >= 0) continue;
    if (f.type.ranged !== null || f.type.gun !== null || f.type.role !== 'military' || f.type.special === 'general') continue;
    // Scenario field check: a friend in a melee is no screen; behind it the guns walked into that fight.
    if (f.engaged) continue;
    if (f.owner < 0 || foe(cs, f.owner, sq.owner)) continue;
    const fd = len(fc.cx - sc.cx, fc.cz - sc.cz);
    if (fd < friendD) {
      friendD = fd;
      friend = q;
    }
  }
  if (friend === -1) return false;
  const fc = cs.scs[friend]!;
  let ux = fc.cx - ec.cx;
  let uz = fc.cz - ec.cz;
  const l = len(ux, uz);
  if (l < 1e-6) return false;
  ux /= l;
  uz /= l;
  const back = fc.radius + sc.radius + 3;
  const x = fc.cx + ux * back;
  const z = fc.cz + uz * back;
  // Only a real step back: the spot is farther from the enemy than the squad stands now.
  if (len(x - ec.cx, z - ec.cz) < len(sc.cx - ec.cx, sc.cz - ec.cz) + 4) return false;
  sc.screenAt = time;
  sc.screenFrom = squads[threat]!.id;
  return startStep(world, sq, sc, x + sq.anchor.x - sc.cx, z + sq.anchor.z - sc.cz);
}

/** True while a squad that stepped back behind its melee waits there (SCREEN_HOLD s, then until that enemy is off or in a melee). */
function screenHeld(world: World, sq: Squad, sc: SquadCombat, time: number): boolean {
  if (sc.screenFrom === -1) return false;
  // Review fix: a player's order given since the step back ends the wait (he sent the squad on).
  if (sq.manualAt > sc.screenAt) {
    sc.screenFrom = -1;
    return false;
  }
  if (time - sc.screenAt < SCREEN_HOLD) return true;
  const e = world.getSquad(sc.screenFrom);
  const ec = e !== undefined && !e.destroyed && !e.retreating && !e.engaged ? squadCombatOf(e) : null;
  if (ec === null || ec.alive === 0 || len(ec.cx - sc.cx, ec.cz - sc.cz) - ec.radius - sc.radius > SCREEN_FAR) {
    sc.screenFrom = -1;
    return false;
  }
  return true;
}

function stopCombatPath(sq: Squad, sc: SquadCombat): void {
  if (sc.combatPath) {
    if (sq.path.length > 0) sq.path = [];
    sc.combatPath = false;
  }
}

/**
 * Path the anchor toward (gx, gz). On clear ground it steers straight at the goal, updated every
 * tick at no search cost. Around obstacles it searches at most every REPATH_INTERVAL (staggered
 * per squad), only when the goal moved more than REPATH_MOVE or there is no path yet, and only
 * while this tick's search budget lasts (search.ts).
 */
export function approach(world: World, sq: Squad, sc: SquadCombat, gx: number, gz: number): void {
  if (sq.path.length > 0 && !sc.combatPath) return;
  const a = sq.anchor;
  if (len(gx - a.x, gz - a.z) < ARRIVE_GOAL) {
    stopCombatPath(sq, sc);
    return;
  }
  const nav = world.map.nav;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const clear = nav.lineWalkableXZ(a.x, a.z, gx, gz);
  nav.heavy = false;
  nav.mover = -1;
  if (clear) {
    const p = sc.goalPoint;
    p.x = gx;
    p.z = gz;
    if (sq.path.length !== 1 || sq.path[0] !== p) sq.path = [p];
    sc.goalX = gx;
    sc.goalZ = gz;
    sc.lostVersion = -1;
  } else {
    const moved = !(len(gx - sc.goalX, gz - sc.goalZ) < REPATH_MOVE);
    // A goal the last search could not reach (behind enemy walls) waits for the nav grid to change
    // or the goal to move: searching again would expand every reachable cell for nothing.
    if (sc.repathT > 0 || (!moved && (sc.combatPath || sc.lostVersion === nav.version))) return;
    const cs = combatStateOf(world);
    if (!canSearch(cs)) return;
    sc.repathT = REPATH_INTERVAL * (1 + (sq.id % 8) * 0.0625);
    sc.goalX = gx;
    sc.goalZ = gz;
    tmp.x = gx;
    tmp.z = gz;
    sq.path = searchPath(world, cs, sq, a, tmp) ?? [];
    const n = sq.path.length;
    const end = n > 0 ? sq.path[n - 1]! : a;
    sc.lostVersion = len(end.x - gx, end.z - gz) > LOST_SLACK ? nav.version : -1;
  }
  const had = sc.combatPath;
  sc.combatPath = sq.path.length > 0;
  if (sc.combatPath && (!had || !sq.moving)) {
    sq.moving = true;
    motionOf(sq).settle = 0;
  }
}
