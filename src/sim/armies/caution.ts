// Army sense (play-test round 16b, armybrain: "figure out how to make attacks better and follow more
// logic so units don't just suicide ... they walk to their deaths"). What an army under a hands-off order
// (Attack Area, Conquer City, Chain Conquest, Siege, Capture Objective; Raid keeps its own rule and runs from
// a stronger group, orders/raid.ts) does besides its order:
//  - it weighs every fight (strength.ts sideValue: counters, shooters with or without a line in front, the
//    general's aura, men on walls, towers in reach), every think while it fights;
//  - clearly losing (its value under LOSING of the enemy's in the fight with LOST of its starting men gone,
//    ROUTED with LOST_ROUTED gone, the whole army under BREAK_NOW of an enemy that is at it before it lost
//    much, or the general in danger with no guard) it breaks off in order: shooters, engines and the general
//    first, the foot after COVER s, the riders last, to a rally point out of reach (the last safe point on its
//    way, else toward its nearest own city), where it holds in a line ("Fell back: enemy too strong", one
//    armyFellBack event for the player's alert). It goes in again only once its value is back above the
//    enemy's it remembers there, or on a new order. An even fight is fought out;
//  - before it commits it weighs the enemy it knows at the goal (holdBack): too strong, it does not close
//    with him. When he cannot outshoot it, it stands at its shooters' range and shoots ("Enemy too strong to
//    close with: shooting from range"); else it waits out of reach ("Enemy too strong: holding back") and
//    looks again now and then;
//  - it knows the enemy's shooting structures it has seen (towers, forts, Town Halls: shootersOf, reachOf)
//    so an order can keep out of their reach (standOff);
//  - before contact it waits for its stragglers, for a short while and never under fire (gatherBefore);
//  - a squad that runs ahead of the line before the lines meet is called back, a chase after a won fight
//    ends CHASE m from the army, and nobody follows an enemy under towers the order did not clear (reins).
// Under the walls of a siege the siege's own rules hold (orders/assault.ts): the break-off works on the way
// and at the stage only.
// The state lives beside the brain (not saved: a save replays the commands, which give the same brain).

import { hostile } from '../cities/sides';
import { screened } from '../combat/screen';
import { squadCombatOf } from '../combat/state';
import { structureShots, structureWeapon } from '../combat/structureFire';
import { shotRange } from '../combat/targeting';
import { onWall } from '../combat/wallMen';
import type { Army, ArmyOrder, Building, Squad } from '../types';
import type { World } from '../World';
import { setSprint } from '../units/group';
import { buildingSeenSafe } from './cityinfo';
import { committed, dist, roleOf, type Ctx } from './ctx';
import { attackSquad, halt, moveTo, setStance, wasTold } from './drive';
import { keepsShot } from './engage';
import { lineSlots, slotX, slotZ } from './layout';
import { nearestOwnCity } from './retreat';
import { writeLine } from './route';
import { armiesOf, clearMarch, recOf, type Brain, type Contact } from './state';
import { aliveOf, shootsSquads, sideValue, strengthOf, towerValue, type Weighed } from './strength';

/** Enemy squads within this of an own squad are in the fight (m)... */
export const FIGHT_R = 60;
/** ...and own squads within this of one of them count on the army's side (m). */
const OWN_R = 90;
/** A squad hit by an enemy squad, or shot at by a structure, this recently is in a fight (s). */
const HIT_RECENT = 10;
/** Break off: the army's value under LOSING of the enemy's with LOST of its starting men gone... */
export const LOSING = 0.5;
export const LOST = 0.35;
/** ...or under ROUTED of it with LOST_ROUTED gone (a fight that was lost from the start). */
export const ROUTED = 0.35;
export const LOST_ROUTED = 0.2;
/**
 * ...or under BREAK_NOW of it while it has lost less than BREAK_EARLY of its men and the enemy is at it (in a
 * melee, within 20 m, or hitting it) and the whole army is under BREAK_NOW of all the enemy it knows there (a
 * fight it should never have taken: the enemy turned out far stronger than what it saw when it went in; an
 * enemy that only stands there is holdBack's call). Once the fight is on, an
 * even fight is fought out: only LOSING and ROUTED end it. Methodical; bold and raider scale with their
 * engage ratio.
 */
export const BREAK_NOW = 0.55;
export const BREAK_EARLY = 0.15;
/**
 * Round 16b (guard, the lead's play-test: "the break-off came after the melee was gone"): break off on the
 * trend. Since the fight began the army's hand-to-hand squads (foot and riders) have lost TREND_OWN of their
 * men while the enemy in the fight has lost under TREND_FOE times that share of his: the front is being
 * eaten, and it falls back while there is still a line to cover the shooters. A fight not seen for TREND_GAP s
 * is over: the next one starts a new count. Not for a front of fewer than TREND_MEN men. It runs in the field
 * battle of a siege order only (Conquer City at a town with no walls, fieldPhase).
 */
export const TREND_OWN = 0.6;
export const TREND_FOE = 1 / 3;
/**
 * ...and once TREND_HALF of them are gone while TREND_HOLD of the enemy's hand-to-hand men still stand, unless
 * the enemy has lost TREND_AHEAD times the share of his men that the army lost of all of its own since the
 * fight began (then it is winning, and fights on).
 */
export const TREND_HALF = 0.7;
export const TREND_HOLD = 0.4;
export const TREND_AHEAD = 1.5;
/** The second rule is for a fight the army is not clearly winning by its weighing (its value under this many times the enemy's in the fight). */
export const TREND_ODDS = 1.5;
const TREND_GAP = 20;
const TREND_MEN = 12;
/** The general is in danger: no guard screens him (combat/screen.ts) and an enemy squad stands this close (m), or hit him this recently (s). */
const GENERAL_NEAR = 22;
const GENERAL_HIT = 4;
/** ...while the army's value is under this share of the enemy's in the fight (a winning army fights on round him). */
const GENERAL_ODDS = 0.5;
/** Break-off: the shooters, engines and the general go first; the foot follow after this long (s), the riders this much later. */
const COVER = 3;
const SCREEN = 2;
/** The fall-back ends once this share of the squads stands within RALLY_NEAR m of its place, or after FALL_MAX s. */
const RALLY_SHARE = 0.75;
const RALLY_NEAR = 14;
const FALL_MAX = 60;
/** The rally point is this far from the fight (m) at least, and a step toward the own city is this long (m). */
const RALLY_MIN = 110;
const RALLY_STEP = 150;
/** The last safe point: where the army stood with no enemy squad seen within SAFE_R m and nobody shooting at it. */
const SAFE_R = 110;
/** At the rally point the army fights what comes within this of it (m), on this leash (m). */
const HOLD_R = 45;
const HOLD_LEASH = 60;
/** It goes in again once its value is this many times the enemy's it remembers. */
export const REENGAGE = 1.1;
/** Before it commits: an army whose value is under this share of the enemy's it knows at the goal holds back (methodical; bold and raider scale with their engage ratio). */
export const COMMIT = 0.6;
const COMMIT_DOCTRINE = 1.4;
/** A hold-back with no enemy seen or remembered at the place for this long looks again (s). */
const WAIT_FORGET = 120;
/** It leaves a hold-back once its value is this many times the share that held it back. */
const WAIT_SLACK = 1.15;
/** An army that finds the enemy too strong when he is nearer than this breaks off (a fall-back) instead of holding back (m). */
const WAIT_NEAR = 60;
/** Holding back, an army whose shooters the enemy cannot outshoot (his shooters' strength at most SKIRMISH_EDGE times its own) stands at their range and shoots... */
const SKIRMISH_EDGE = 1.1;
/** ...each shooter squad at the nearest enemy within this many times its range (it walks the rest)... */
const SKIRMISH_REACH = 1.6;
/** ...until an enemy squad comes within this of one of its squads (m): then it is a fight, or a fall-back. */
const PRESSED = 20;
/** Holding back, the army stands at least this far from the nearest enemy squad it knows (m). */
const WAIT_GAP = 90;
/** Enemy squads within this of the place of a fight are weighed there (m). */
const PLACE_R = 110;
/** Shooting structures are looked for within this of the army (m). */
const STRUCT_R = 420;
/** A squad's half depth: a structure reaches a point when it is within its range plus this (m). */
export const REACH_PAD = 6;
/** Gather before contact: with an enemy force between GATHER_GAP (just out of bow shot: foot see 45 m) and GATHER_SEE m off, the army waits for squads farther than TOGETHER m from its body... */
const GATHER_GAP = 46;
const GATHER_SEE = 150;
const TOGETHER = 32;
/** ...when fewer than this share of its fighting squads stand together, for GATHER_CAP s at most, once per GATHER_AGAIN s. */
const GATHER_SHARE = 1;
const GATHER_CAP = 25;
const GATHER_AGAIN = 60;
/** With this share of its fighting strength still on the way and able to make it, it waits up to GATHER_LONG s. */
const GATHER_MANY = 0.18;
const GATHER_LONG = 60;
/** Squads farther than this from the body are not waited for (m). */
const GATHER_FAR = 160;
/** The body is the fighting squads within this of its squad nearest the enemy (m); nearer the enemy than GATHER_BACK m it steps back to there while it waits. */
const BODY_R = 50;
/** TOGETHER and BODY_R are for an army of this many fighting squads; a bigger one's grow with the square root of its number. */
const TOGETHER_SQUADS = 9;
const GATHER_BACK = 56;
/** Before the lines meet, a squad more than AHEAD m in front of the army's foot with an enemy within AHEAD_ENEMY m is called back to AHEAD_BACK m. */
const AHEAD = 40;
const AHEAD_ENEMY = 70;
const AHEAD_BACK = 12;
/** After a won fight (the army was in a melee within WON_RECENT s, nobody is now) a squad chases no farther than this from the army's centre (m). */
export const CHASE = 60;
const WON_RECENT = 40;

/** Orders that run hands-off toward an enemy: these weigh their fights and break off (Raid runs from a stronger group by its own rule). */
const HANDS_OFF: ReadonlySet<ArmyOrder['kind']> = new Set(['attackRegion', 'conquer', 'chainConquest', 'siege', 'captureObjective']);
/**
 * Conquer City, Chain Conquest and Siege weigh and break off on the way and at the stage only: under the
 * walls the siege has its own rules (orders/assault.ts: Too weak to storm, the storm's strength checks).
 */
const FIELD_PHASES: ReadonlySet<string> = new Set(['', 'scout', 'approach', 'stage']);

type Why = 'strong' | 'general' | 'wait';

interface Caution {
  /** The brain's order serial the state belongs to (a new order starts afresh). */
  serial: number;
  mode: 'none' | 'fall' | 'held';
  why: Why;
  /** When the mode began (s). */
  at: number;
  /** The rally point and the facing of the line there. */
  rx: number;
  rz: number;
  rf: number;
  /** Where the enemy that beat it stood, its value then, and when one of its squads was last known there. */
  fx: number;
  fz: number;
  foe: number;
  knownAt: number;
  /** The last safe point on the army's way (NaN: none yet). */
  safeX: number;
  safeZ: number;
  /** Fall-backs of this order so far. */
  falls: number;
  /** Gather before contact: when it began (NaN: not gathering) and when the last one ended. */
  gatherAt: number;
  gatheredAt: number;
  /** The order cleared its squads to fight under enemy towers this think (a siege, an Attack Area with the means). */
  towersOk: boolean;
  /** The odds of the fight at the last think (Infinity: no fight). */
  ratio: number;
  /** When a squad of the army was last in a melee (-Infinity: not in this order). */
  meleeAt: number;
  /** Holding back, its shooters shoot from their range (the enemy cannot outshoot them): the shortest shot of its shooter squads (m), 0: it keeps out of reach. */
  skirmish: number;
  /** When a siege order last said its think was a field fight (fieldPhase; -Infinity: never). */
  fieldAt: number;
  /** The trend of the fight: when it was last weighed (-Infinity: no fight yet), the hand-to-hand men and all the men the army had when it began, and the most men seen alive in each enemy squad of it. */
  trendAt: number;
  trendOwn: number;
  trendAll: number;
  trendFoe: Map<number, number>;
}

const cautions = new WeakMap<Brain, Caution>();

/** Tests switch the whole module off to measure an army without it (scenarioArmyBrain). Always on in a game. */
let senseOn = true;
export function setArmySense(on: boolean): void {
  senseOn = on;
}
export const armySense = (): boolean => senseOn;
/** Tests leave single rules out to weigh them (bits: 1 break-off, 2 reins, 4 the rear guard, 8 room to form, 16 hold-back, 32 gather, 64 the reaction on the march). 0 in a game. */
let senseSkip = 0;
export function setSenseSkip(mask: number): void {
  senseSkip = mask;
}
export const senseSkips = (bit: number): boolean => (senseSkip & bit) !== 0;

/** What the army's sense is doing, for tests and the notes: its mode, why, and the odds of its fight at the last think. */
export function senseOf(b: Brain): { mode: string; why: string; ratio: number } | null {
  const s = cautions.get(b);
  return s === undefined || s.serial !== b.serial ? null : { mode: s.mode, why: s.why, ratio: s.ratio };
}

function stateOf(c: Ctx): Caution {
  const b = c.b;
  let s = cautions.get(b);
  if (s === undefined) {
    s = { serial: -1, mode: 'none', why: 'strong', at: 0, rx: 0, rz: 0, rf: 0, fx: 0, fz: 0, foe: 0, knownAt: 0, safeX: Number.NaN, safeZ: Number.NaN, falls: 0, gatherAt: Number.NaN, gatheredAt: -Infinity, towersOk: false, ratio: Infinity, meleeAt: -Infinity, skirmish: 0, fieldAt: -Infinity, trendAt: -Infinity, trendOwn: 0, trendAll: 0, trendFoe: new Map() };
    cautions.set(b, s);
  }
  if (s.serial !== b.serial) {
    s.serial = b.serial;
    s.mode = 'none';
    s.foe = 0;
    s.falls = 0;
    s.gatherAt = Number.NaN;
    s.gatheredAt = -Infinity;
    s.towersOk = false;
    s.meleeAt = -Infinity;
    s.skirmish = 0;
    s.fieldAt = -Infinity;
    s.trendAt = -Infinity;
    s.trendFoe.clear();
  }
  return s;
}

// ---- Shooting structures ----

const structs: Building[] = [];
const NONE: readonly Building[] = [];
let structsBrain: Brain | null = null;
let structsTime = -1;

/** The enemy's finished shooting structures the owner has seen within STRUCT_R of the army (towers, forts, Town Halls). Worked out once per think. */
export function shootersOf(c: Ctx): readonly Building[] {
  if (!senseOn) return NONE;
  if (structsBrain === c.b && structsTime === c.time) return structs;
  structsBrain = c.b;
  structsTime = c.time;
  structs.length = 0;
  const list = c.world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state !== 'done' || !hostile(c.world, c.owner, b.owner)) continue;
    if (Math.abs(b.x - c.cx) > STRUCT_R || Math.abs(b.z - c.cz) > STRUCT_R) continue;
    if (structureShots(c.world, b) <= 0 || !buildingSeenSafe(c.world, c.owner, b)) continue;
    structs.push(b);
  }
  return structs;
}

/** How many seen enemy shooting structures reach (x, z) with `pad` m to spare. */
export function reachOf(c: Ctx, x: number, z: number, pad = REACH_PAD): number {
  if (!senseOn) return 0;
  const list = shootersOf(c);
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (Math.hypot(b.x - x, b.z - z) <= structureWeapon(b).range + pad) n++;
  }
  return n;
}

/** The weighing value of the seen enemy shooting structures that reach within `r` of (x, z). */
export function towersValue(c: Ctx, x: number, z: number, r: number): number {
  const list = shootersOf(c);
  let v = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (Math.hypot(b.x - x, b.z - z) <= structureWeapon(b).range + r) v += towerValue(b, structureShots(c.world, b));
  }
  return v;
}

/**
 * A point out of reach of every seen enemy shooting structure, on the way from (x, z) toward (fx, fz)
 * (stepping out 6 m at a time, `margin` m beyond their reach), into `out`. False when (x, z) is under none.
 */
export function standOff(c: Ctx, x: number, z: number, fx: number, fz: number, margin: number, out: { x: number; z: number }): boolean {
  if (reachOf(c, x, z, margin) === 0) return false;
  let ux = fx - x;
  let uz = fz - z;
  const l = Math.hypot(ux, uz);
  if (l < 1e-6) {
    ux = 0;
    uz = -1;
  } else {
    ux /= l;
    uz /= l;
  }
  for (let d = 6; d <= 240; d += 6) {
    const px = x + ux * d;
    const pz = z + uz * d;
    if (reachOf(c, px, pz, margin) > 0) continue;
    out.x = px;
    out.z = pz;
    return true;
  }
  out.x = x + ux * 240;
  out.z = z + uz * 240;
  return true;
}

// ---- Weighing ----

const ownSide: Weighed[] = [];
const foeSide: Weighed[] = [];
const pool: Weighed[] = [];
let used = 0;
/** Enemy contacts of the last weighing, and their strength-weighted centre. */
const inFight: Contact[] = [];

/**
 * A squad in a weighing. `stand`: it stands and the other side must close on it (strength.ts GUN_CLOSE for a gun
 * squad): an enemy squad or an own one in a fight that is not on the move; never an own squad of an army that
 * weighs whether to close (weighPlace).
 */
function item(sq: Squad, strength: number, x: number, z: number, stand: boolean): Weighed {
  let w = pool[used];
  if (w === undefined) {
    w = { type: sq.type, strength: 0, x: 0, z: 0, wall: false, stand: false };
    pool[used] = w;
  }
  used++;
  w.type = sq.type;
  w.strength = strength;
  w.x = x;
  w.z = z;
  w.wall = false;
  w.stand = stand;
  return w;
}

export interface Odds {
  own: number;
  foe: number;
  /** own / foe (Infinity with no enemy). */
  ratio: number;
  /** Centre of the enemy squads weighed (NaN with none). */
  ex: number;
  ez: number;
}

const odds: Odds = { own: 0, foe: 0, ratio: Infinity, ex: Number.NaN, ez: Number.NaN };

function settle(c: Ctx, towers: number): Odds {
  let ex = 0;
  let ez = 0;
  let w = 0;
  foeSide.length = 0;
  // Round 16b (siege3): at a siege (Conquer City, Chain Conquest, Siege) the towers and the men on the walls
  // are the order's own business (orders/assault.ts: the storm rule, the work and hold losses). Only squads on
  // the ground are weighed there, or an army taking fire at the walls fell back for good ("enemy too strong").
  const kind = c.army.order.kind;
  const siege = kind === 'conquer' || kind === 'chainConquest' || kind === 'siege';
  for (let k = 0; k < inFight.length; k++) {
    const e = inFight[k]!;
    if (siege && e.visible && onWall(e.sq)) continue;
    const it = item(e.sq, e.strength, e.x, e.z, !e.visible || !e.sq.moving);
    it.wall = e.visible && onWall(e.sq);
    foeSide.push(it);
    ex += e.x * Math.max(1, e.strength);
    ez += e.z * Math.max(1, e.strength);
    w += Math.max(1, e.strength);
  }
  odds.own = sideValue(ownSide, foeSide);
  odds.foe = sideValue(foeSide, ownSide) + (siege ? 0 : towers);
  odds.ratio = odds.foe > 0 ? odds.own / odds.foe : Infinity;
  odds.ex = w > 0 ? ex / w : Number.NaN;
  odds.ez = w > 0 ? ez / w : Number.NaN;
  return odds;
}

/**
 * The fight the army is in now: the seen enemy military squads within FIGHT_R of a squad of the army (or
 * that hit one lately), the towers shooting at it, against its squads within OWN_R of one of those enemies.
 * `foe` is 0 when it is in no fight. The result object is reused.
 */
export function weighFight(c: Ctx): Odds {
  used = 0;
  inFight.length = 0;
  ownSide.length = 0;
  const list = c.contacts;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (!e.visible || !e.military || e.sq.retreating) continue;
    let near = false;
    for (let i = 0; i < c.members.length && !near; i++) {
      const sq = c.members[i]!;
      if (dist(sq.anchor.x, sq.anchor.z, e.x, e.z) <= FIGHT_R) near = true;
      else {
        const sc = squadCombatOf(sq);
        if (sc.attackedBy === e.id && c.time - sc.attackedAt <= HIT_RECENT) near = true;
      }
    }
    if (near) inFight.push(e);
  }
  // Towers that reach a squad shot at lately.
  let towers = 0;
  const sts = shootersOf(c);
  for (let j = 0; j < sts.length; j++) {
    const t = sts[j]!;
    const reach = structureWeapon(t).range + REACH_PAD;
    let hits = false;
    for (let i = 0; i < c.members.length && !hits; i++) {
      const sq = c.members[i]!;
      if (c.time - squadCombatOf(sq).shotAt <= HIT_RECENT && dist(sq.anchor.x, sq.anchor.z, t.x, t.z) <= reach) hits = true;
    }
    if (hits) towers += towerValue(t, structureShots(c.world, t));
  }
  if (inFight.length === 0 && towers <= 0) {
    odds.own = c.strength;
    odds.foe = 0;
    odds.ratio = Infinity;
    odds.ex = Number.NaN;
    odds.ez = Number.NaN;
    return odds;
  }
  for (let i = 0; i < c.members.length; i++) {
    const sq = c.members[i]!;
    let near = inFight.length === 0;
    for (let k = 0; k < inFight.length && !near; k++) if (dist(sq.anchor.x, sq.anchor.z, inFight[k]!.x, inFight[k]!.z) <= OWN_R) near = true;
    if (near) ownSide.push(item(sq, strengthOf(sq, aliveOf(sq)), sq.anchor.x, sq.anchor.z, !sq.moving));
  }
  return settle(c, towers);
}

/**
 * The whole army against the enemy it knows within `r` of (x, z): military squads seen now or remembered
 * (seen ones only when `seenOnly`), and the seen shooting structures that reach into that circle. The result
 * object is reused.
 */
export function weighPlace(c: Ctx, x: number, z: number, r: number, seenOnly = false): Odds {
  used = 0;
  inFight.length = 0;
  ownSide.length = 0;
  const list = c.contacts;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (!e.military || e.sq.retreating || (seenOnly && !e.visible)) continue;
    if (dist(e.x, e.z, x, z) <= r) inFight.push(e);
  }
  for (let i = 0; i < c.members.length; i++) {
    const sq = c.members[i]!;
    // The army weighs whether to close: the closing volley is the enemy's (strength.ts GUN_CLOSE), not its own.
    ownSide.push(item(sq, strengthOf(sq, aliveOf(sq)), sq.anchor.x, sq.anchor.z, false));
  }
  return settle(c, towersValue(c, x, z, r * 0.5));
}

// ---- Breaking off ----

/** The army's general, when one leads it and lives. */
function generalOf(c: Ctx): Squad | null {
  const g = c.army.general >= 0 ? c.world.getSquad(c.army.general) : undefined;
  return g !== undefined && !g.destroyed && aliveOf(g) > 0 ? g : null;
}

/** True when the general has no guard and an enemy squad is at him. */
function generalInDanger(c: Ctx): boolean {
  const g = generalOf(c);
  if (g === null || g.type.special !== 'general' || g.garrison >= 0 || screened(g)) return false;
  // Alone by choice (an army of one general) is no reason to run.
  if (c.members.length < 2) return false;
  const sc = squadCombatOf(g);
  if (sc.attackedBy >= 0 && c.time - sc.attackedAt <= GENERAL_HIT) return true;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (e.visible && e.military && dist(e.x, e.z, g.anchor.x, g.anchor.z) <= GENERAL_NEAR) return true;
  }
  return false;
}

/** Share of the men the army had when the order was given that are gone. */
function lostShare(c: Ctx): number {
  const s0 = c.army.strength0;
  return s0 > 0 ? Math.max(0, 1 - c.soldiers / s0) : 0;
}

const pt = { x: 0, z: 0 };

/**
 * The rally point for a fall-back from an enemy centred on (ex, ez): the last safe point on the army's
 * way when it lies away from the enemy, else RALLY_STEP m toward the nearest own city (its centre when
 * that is nearer), else straight away from the enemy. Out of reach of every seen shooting structure.
 */
function rallyPoint(c: Ctx, s: Caution, ex: number, ez: number): void {
  const here = dist(c.cx, c.cz, ex, ez);
  let x = Number.NaN;
  let z = Number.NaN;
  const away = (px: number, pz: number): boolean => dist(px, pz, ex, ez) >= RALLY_MIN && dist(px, pz, ex, ez) > here + 20;
  if (s.safeX === s.safeX && away(s.safeX, s.safeZ) && dist(s.safeX, s.safeZ, c.cx, c.cz) <= RALLY_STEP * 2) {
    x = s.safeX;
    z = s.safeZ;
  }
  if (x !== x) {
    const city = nearestOwnCity(c.world, c.owner, c.cx, c.cz);
    if (city !== null) {
      const d = dist(city.x, city.z, c.cx, c.cz);
      const k = d > RALLY_STEP ? RALLY_STEP / d : 1;
      const px = c.cx + (city.x - c.cx) * k;
      const pz = c.cz + (city.z - c.cz) * k;
      if (away(px, pz) || d <= RALLY_STEP) {
        x = px;
        z = pz;
      }
    }
  }
  if (x !== x) {
    const l = Math.max(1e-6, here);
    x = c.cx + ((c.cx - ex) / l) * RALLY_STEP;
    z = c.cz + ((c.cz - ez) / l) * RALLY_STEP;
  }
  // Keep inside the map and out of tower reach.
  const map = c.world.map;
  x = Math.max(12, Math.min(map.width - 12, x));
  z = Math.max(12, Math.min(map.depth - 12, z));
  if (standOff(c, x, z, c.cx + (c.cx - ex), c.cz + (c.cz - ez), 12, pt)) {
    x = pt.x;
    z = pt.z;
  }
  s.rx = x;
  s.rz = z;
  s.rf = Math.atan2(ex - x, ez - z);
}

/** Start the fall-back from the enemy weighed in `o` (its centre, its value). */
function startFall(c: Ctx, s: Caution, why: Why, o: Odds): void {
  let ex = o.ex;
  let ez = o.ez;
  if (ex !== ex) {
    // No squad in the fight (towers only): fall back from where the army was heading.
    ex = c.cx + Math.sin(c.b.goalFacing === c.b.goalFacing ? c.b.goalFacing : 0) * 30;
    ez = c.cz + Math.cos(c.b.goalFacing === c.b.goalFacing ? c.b.goalFacing : 0) * 30;
    const list = shootersOf(c);
    let best = Infinity;
    for (let i = 0; i < list.length; i++) {
      const d = dist(list[i]!.x, list[i]!.z, c.cx, c.cz);
      if (d < best) {
        best = d;
        ex = list[i]!.x;
        ez = list[i]!.z;
      }
    }
  }
  rallyPoint(c, s, ex, ez);
  s.mode = 'fall';
  s.why = why;
  s.at = c.time;
  s.fx = ex;
  s.fz = ez;
  s.foe = Math.max(s.foe, o.foe);
  s.knownAt = c.time;
  s.falls++;
  s.gatherAt = Number.NaN;
  clearMarch(c.b);
  if (c.army.id >= 0) c.world.events.push({ kind: 'armyFellBack', army: c.army.id, owner: c.owner, why: why === 'general' ? 'general' : 'strong', x: c.cx, z: c.cz }, c.world.tick);
}

const fallLabel = (why: Why, done: boolean): string =>
  why === 'general' ? (done ? 'Fell back: the general was in danger' : 'Falling back: the general is in danger') : done ? 'Fell back: enemy too strong' : 'Falling back: enemy too strong';

/** One think of the fall-back: who goes when, and whether the army has rallied. */
function fall(c: Ctx, s: Caution): void {
  const t = c.time - s.at;
  lineSlots(c.squads, s.rx, s.rz, s.rf);
  let first = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const role = roleOf(c.squads[i]!);
    if (role === 'ranged' || role === 'gun' || role === 'siege') first++;
  }
  // With nobody to cover, everybody goes at once.
  const cover = first > 0 ? COVER : 0;
  let there = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    const hand = role === 'melee' || role === 'spear';
    const goes = role === 'cavalry' ? t >= cover + SCREEN || !sq.engaged : hand ? t >= cover || !covering(c, sq) : true;
    if (dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!) <= RALLY_NEAR) there++;
    if (!goes) continue;
    setFallStance(sq);
    if (moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, s.rf, true) && sq.order.kind === 'move') setSprint(sq, dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!) > RALLY_NEAR * 2);
  }
  if (there >= c.squads.length * RALLY_SHARE || t > FALL_MAX) {
    s.mode = 'held';
    s.at = c.time;
  }
  c.army.label = fallLabel(s.why, false);
  writeLine(c.army, c.b, c.cx, c.cz, s.rx, s.rz);
}

/** A foot squad covers the shooters' way out while it is in a melee or has a seen enemy within 25 m. */
function covering(c: Ctx, sq: Squad): boolean {
  if (sq.engaged) return true;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (e.visible && e.military && dist(e.x, e.z, sq.anchor.x, sq.anchor.z) <= 25) return true;
  }
  return false;
}

/** The stance of a squad falling back or holding back: it does not chase (set by the caller's module to avoid a cycle). */
let setFallStance: (sq: Squad) => void = () => undefined;
/** Hold the rally point in line and fight what comes at it (orders/common.ts holdZone, set by brain.ts to avoid an import cycle). */
let holdAt: (c: Ctx, x: number, z: number, r: number, leash: number, facing: number) => void = () => undefined;

/** Wire the two steps this module borrows from orders/common.ts (which imports this module's helpers). */
export function wireCaution(stance: (sq: Squad) => void, hold: (c: Ctx, x: number, z: number, r: number, leash: number, facing: number) => void): void {
  setFallStance = stance;
  holdAt = hold;
}

/**
 * One think at the rally point, or holding back before a fight: stand in line and fight what comes. False
 * when the army goes in again (its value is back above the enemy's it remembers there, or the place was
 * seen with fewer enemies): the order runs this think.
 */
function held(c: Ctx, s: Caution): boolean {
  // What it knows of the enemy at the place now.
  const seen = c.world.vision.visible(c.owner, s.fx, s.fz);
  const o = weighPlace(c, s.fx, s.fz, PLACE_R);
  if (inFight.length > 0) s.knownAt = c.time;
  if (seen || (s.why === 'wait' && c.time - s.knownAt > WAIT_FORGET)) s.foe = o.foe;
  else s.foe = Math.max(s.foe, o.foe);
  const own = o.own > 0 ? o.own : c.strength;
  // A little more than what held it back, so it does not step in and out.
  const need = s.why === 'wait' ? commitRatio(c) * WAIT_SLACK : REENGAGE;
  if (s.foe <= 0 || own >= s.foe * need) {
    s.mode = 'none';
    return false;
  }
  // Pressed at the rally point and losing there too: fall back again, toward home. A skirmish line that the
  // enemy closes with (a squad in a melee, or an enemy squad at its throat) does not stay for that fight.
  const f = weighFight(c);
  if (s.why === 'wait' && s.skirmish > 0 && f.foe > 0 && f.ratio < commitRatio(c) && pressed(c)) {
    s.skirmish = 0;
    startFall(c, s, 'strong', f);
    fall(c, s);
    return true;
  }
  if (f.foe > 0 && s.falls < 4 && c.time - s.at > 5 && (f.ratio < ROUTED || (f.ratio < LOSING && lostShare(c) >= LOST))) {
    const city = nearestOwnCity(c.world, c.owner, c.cx, c.cz);
    if (city !== null && dist(city.x, city.z, c.cx, c.cz) > 40) {
      s.safeX = Number.NaN;
      startFall(c, s, s.why === 'wait' ? 'strong' : s.why, f);
      fall(c, s);
      return true;
    }
  }
  lineSlots(c.squads, s.rx, s.rz, s.rf);
  if (s.why === 'wait' && s.skirmish > 0 && !pressed(c)) {
    skirmishLine(c, s);
    return true;
  }
  holdAt(c, s.rx, s.rz, HOLD_R, HOLD_LEASH, s.rf);
  c.army.label = c.b.attacking > 0 ? 'Fighting at the rally point' : s.why === 'wait' ? 'Enemy too strong: holding back' : fallLabel(s.why, true);
  c.army.path.length = 0;
  return true;
}

/**
 * True when the whole army is under BREAK_NOW of the enemy it knows round the fight weighed in `o` (not only
 * the squads in the fight now: the head of an even fight is often outnumbered for a moment). Leaves `o` as it was.
 */
function outmatched(c: Ctx, o: Odds): boolean {
  if (o.ex !== o.ex) return true;
  const own = o.own;
  const foe = o.foe;
  const ratio = o.ratio;
  const ex = o.ex;
  const ez = o.ez;
  const all = weighPlace(c, ex, ez, PLACE_R).ratio;
  o.own = own;
  o.foe = foe;
  o.ratio = ratio;
  o.ex = ex;
  o.ez = ez;
  return all < breakRatio(c);
}

/** True when the enemy is at the army: a squad in a melee or with an enemy squad within PRESSED m, or one hit by an enemy squad in the last UNDER_FIRE s. */
function underAttack(c: Ctx): boolean {
  if (pressed(c)) return true;
  for (let i = 0; i < c.members.length; i++) {
    const sc = squadCombatOf(c.members[i]!);
    if (sc.attackedBy >= 0 && c.time - sc.attackedAt <= UNDER_FIRE) return true;
  }
  return false;
}
const UNDER_FIRE = 5;

/** True when a squad of the army is in a melee, or a seen enemy military squad stands within PRESSED m of one. */
function pressed(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) if (c.squads[i]!.engaged) return true;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military) continue;
    for (let i = 0; i < c.squads.length; i++) if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, e.x, e.z) < PRESSED) return true;
  }
  return false;
}

/** True for a squad that shoots enemy squads from the line (bows, guns, field guns). */
function shooter(sq: Squad): boolean {
  const role = roleOf(sq);
  return (role === 'ranged' || role === 'gun') && shootsSquads(sq.type);
}

/**
 * Holding back from an enemy too strong to close with, but one that cannot outshoot the army: the line stands
 * at its shooters' range (slots already laid out), the foot and riders hold, and every shooter squad plants
 * and fires at the nearest enemy squad it reaches (a live shot is never called off: engage.ts keepsShot).
 */
function skirmishLine(c: Ctx, s: Caution): void {
  let shooting = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (shooter(sq)) {
      if (keepsShot(c, sq)) {
        shooting++;
        continue;
      }
      const reach = shotRange(sq, squadCombatOf(sq)) * SKIRMISH_REACH;
      let best: Contact | null = null;
      let bestD = reach;
      for (let k = 0; k < c.contacts.length; k++) {
        const e = c.contacts[k]!;
        if (!e.visible || !e.military || e.sq.retreating || reachOf(c, e.x, e.z, 0) > 0) continue;
        const d = dist(e.x, e.z, sq.anchor.x, sq.anchor.z);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      if (best !== null) {
        setStance(sq, roleOf(sq) === 'ranged' ? 'skirmish' : 'aggressive', true);
        if (attackSquad(c.world, c.st, sq, best.id)) {
          shooting++;
          continue;
        }
      }
    }
    setFallStance(sq);
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, s.rf);
  }
  c.b.attacking += shooting;
  c.army.label = shooting > 0 ? 'Enemy too strong to close with: shooting from range' : 'Enemy too strong: holding back';
  c.army.path.length = 0;
}

/**
 * The shot the army can skirmish at against the enemy of the last weighing (inFight): the shortest range of
 * its bow and gun squads, when it has some and the enemy's shooters do not outweigh its own by more than
 * SKIRMISH_EDGE; else 0 (it keeps out of reach).
 */
function skirmishShot(c: Ctx): number {
  let mine = 0;
  let range = Infinity;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!shooter(sq)) continue;
    mine += strengthOf(sq, aliveOf(sq));
    if (roleOf(sq) === 'ranged') range = Math.min(range, shotRange(sq, squadCombatOf(sq)));
  }
  if (mine <= 0 || range === Infinity) return 0;
  let theirs = 0;
  for (let k = 0; k < inFight.length; k++) {
    const e = inFight[k]!;
    if (shootsSquads(e.sq.type)) theirs += e.strength * (e.visible && onWall(e.sq) ? 1.5 : 1);
  }
  return theirs <= mine * SKIRMISH_EDGE ? range : 0;
}

/**
 * Round 16c (the user: "i select all my army to be aggressive"): true when half or more of the army's squads
 * carry the player's Aggressive stance. Such an army commits to every fight, does not hold back before a
 * stronger enemy, and breaks off only when routed.
 */
export function armyAggressive(c: Ctx): boolean {
  let n = 0;
  for (let i = 0; i < c.squads.length; i++) if (c.squads[i]!.stanceWish === 'aggressive') n++;
  return n > 0 && n * 2 >= c.squads.length;
}

/** The odds under which the army breaks off at once, by doctrine. */
function breakRatio(c: Ctx): number {
  return (BREAK_NOW * c.doc.engageRatio) / COMMIT_DOCTRINE;
}

/** The share of the known enemy's value the army needs before it commits, by doctrine. */
function commitRatio(c: Ctx): number {
  return (COMMIT * c.doc.engageRatio) / COMMIT_DOCTRINE;
}

/**
 * Before the order runs (brain.ts): true when the army is falling back or holding at its rally point this
 * think, and the order must not run. Also notes the last safe point on the army's way.
 */
export function cautious(c: Ctx): boolean {
  const s = stateOf(c);
  const kind = c.army.order.kind;
  // A siege (Conquer City, Siege) runs its own rules under the walls (orders/assault.ts).
  s.towersOk = kind === 'conquer' || kind === 'chainConquest' || kind === 'siege';
  s.ratio = Infinity;
  if (!senseOn || !HANDS_OFF.has(kind) || c.squads.length === 0 || committed(c)) {
    s.mode = 'none';
    return false;
  }
  if (s.mode === 'none') {
    if (s.towersOk && !FIELD_PHASES.has(c.b.phase) && c.time - s.fieldAt > FIELD_SAID) return false;
    const o = weighFight(c);
    s.ratio = o.ratio;
    if (o.foe <= 0) {
      noteSafe(c, s);
      return false;
    }
    const lost = lostShare(c);
    if (senseSkips(1)) return false;
    // An Attack Area that is only shot at from under the enemy's towers (nobody in a melee) keeps out of
    // their reach by its own rule (orders/field.ts standOffGoal): no fall-back for that.
    if (kind === 'attackRegion' && onlyTowers(c)) return false;
    // The trend rule runs for a siege order's field battle only (fieldPhase). On Attack Area it broke off even
    // fights in their first clash that the army went on to win (scenarioField, scenarioArmyFire): there an even
    // fight is fought out, as before.
    const eaten = c.time - s.fieldAt <= FIELD_SAID && trend(c, s, o.ratio);
    // Round 16c: an army the player set to Aggressive fights it out; it breaks off only when routed.
    if (armyAggressive(c)) {
      if (o.ratio < ROUTED && lost >= LOST) startFall(c, s, 'strong', o);
      else return false;
    } else if (eaten || (o.ratio < LOSING && lost >= LOST) || (o.ratio < ROUTED && lost >= LOST_ROUTED) || (o.ratio < breakRatio(c) && lost < BREAK_EARLY && underAttack(c) && outmatched(c, o))) startFall(c, s, 'strong', o);
    else if (generalInDanger(c) && o.ratio < GENERAL_ODDS) startFall(c, s, 'general', o);
    else return false;
  }
  if (s.mode === 'fall') {
    fall(c, s);
    return true;
  }
  return held(c, s);
}

/** A siege order's word that its think is a field fight (fieldPhase) holds this long (s: the brain thinks about once a second). */
const FIELD_SAID = 2.5;

/**
 * Round 16b (guard): a siege order (Conquer City, Chain Conquest, Siege) says this think is a field fight (a
 * town with no walls and its field force, orders/assault.ts openField): the army weighs it and may break off
 * as on the way, whatever the order's phase.
 */
export function fieldPhase(c: Ctx): void {
  stateOf(c).fieldAt = c.time;
}

/** Men alive in the army's hand-to-hand squads (foot and riders). */
function handMen(c: Ctx): number {
  let n = 0;
  for (let i = 0; i < c.members.length; i++) {
    const role = roleOf(c.members[i]!);
    if (role === 'melee' || role === 'spear' || role === 'cavalry') n += aliveOf(c.members[i]!);
  }
  return n;
}

/**
 * Round 16b (guard): the trend of the fight just weighed (weighFight: inFight). True when the army's
 * hand-to-hand squads have lost TREND_OWN of the men they had when the fight began while the enemy squads of
 * the fight have lost under TREND_FOE times that share of theirs.
 */
function trend(c: Ctx, s: Caution, ratio: number): boolean {
  if (c.time - s.trendAt > TREND_GAP) {
    s.trendOwn = handMen(c);
    s.trendAll = c.soldiers;
    s.trendFoe.clear();
  }
  s.trendAt = c.time;
  for (let k = 0; k < inFight.length; k++) {
    const e = inFight[k]!;
    const n = aliveOf(e.sq);
    if (n > (s.trendFoe.get(e.id) ?? 0)) s.trendFoe.set(e.id, n);
  }
  if (s.trendOwn < TREND_MEN) return false;
  const own = 1 - handMen(c) / s.trendOwn;
  if (own < TREND_OWN) return false;
  let had = 0;
  let left = 0;
  let hadHand = 0;
  let leftHand = 0;
  for (const [id, n] of s.trendFoe) {
    had += n;
    const sq = c.world.getSquad(id);
    const now = sq !== undefined && !sq.destroyed ? Math.min(n, aliveOf(sq)) : 0;
    left += now;
    if (sq !== undefined && sq.type.ranged === null && sq.type.gun === null) {
      hadHand += n;
      leftHand += now;
    }
  }
  if (had <= 0) return false;
  if (1 - left / had < own * TREND_FOE) return true;
  const all = s.trendAll > 0 ? 1 - c.soldiers / s.trendAll : 0;
  return ratio < TREND_ODDS && own >= TREND_HALF && hadHand > 0 && leftHand >= hadHand * TREND_HOLD && 1 - left / had < all * TREND_AHEAD;
}

/** True when nobody of the army is in a melee and every enemy squad of the last weighing stands under seen enemy towers (or it was towers alone). */
function onlyTowers(c: Ctx): boolean {
  for (let i = 0; i < c.members.length; i++) if (c.members[i]!.engaged) return false;
  for (let k = 0; k < inFight.length; k++) if (reachOf(c, inFight[k]!.x, inFight[k]!.z, 0) === 0) return false;
  return true;
}

/** Note where the army stands as its last safe point: no enemy squad known within SAFE_R, no structure reaching it. */
function noteSafe(c: Ctx, s: Caution): void {
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (e.military && dist(e.x, e.z, c.cx, c.cz) <= SAFE_R) return;
  }
  if (reachOf(c, c.cx, c.cz, 20) > 0) return;
  s.safeX = c.cx;
  s.safeZ = c.cz;
}

/** True while the army has broken off (falling back, or holding at its rally point after a lost fight). */
export function brokeOff(b: Brain): boolean {
  const s = cautions.get(b);
  return s !== undefined && s.serial === b.serial && s.mode !== 'none' && s.why !== 'wait';
}

/** An army that has held back from an enemy too strong for it for this long has given up its attack (s). */
const GAVE_UP = 45;

/**
 * For the AI General (ai/military): true when the army's own sense ended its attack: it broke off a lost
 * fight, or it has held back from an enemy too strong for it for GAVE_UP s. The AI then calls it home and
 * regroups, as when its doctrine's loss share is reached.
 */
export function armyGaveUp(world: World, army: Army): boolean {
  const b = armiesOf(world).brains.get(army.id);
  if (b === undefined) return false;
  const s = cautions.get(b);
  if (s === undefined || s.serial !== b.serial || s.mode === 'none') return false;
  return s.why !== 'wait' || world.time - s.at >= GAVE_UP;
}

/**
 * Before it commits to the enemy it knows within `r` of (x, z): true when that enemy is too strong for
 * it (its value under the doctrine's commit share of theirs, towers in reach counted). The army then holds
 * back out of reach, WAIT_GAP m from the nearest of them, and looks again later. Enemies already on top of
 * the army are a fight, not a choice: the caller checks that first.
 */
export function holdBack(c: Ctx, x: number, z: number, r: number): boolean {
  const s = stateOf(c);
  if (!senseOn || senseSkips(16) || !HANDS_OFF.has(c.army.order.kind) || committed(c) || armyAggressive(c)) return false;
  const o = weighPlace(c, x, z, r);
  if (o.foe <= 0 || inFight.length === 0 || o.ratio >= commitRatio(c)) return false;
  // Where to wait: where it stands, or back along its way until WAIT_GAP from the nearest of them.
  let gap = Infinity;
  let nx = o.ex;
  let nz = o.ez;
  for (let k = 0; k < inFight.length; k++) {
    const e = inFight[k]!;
    const d = dist(e.x, e.z, c.cx, c.cz);
    if (d < gap) {
      gap = d;
      nx = e.x;
      nz = e.z;
    }
  }
  // An enemy that cannot outshoot it: it stands at its shooters' range and shoots (the attacker with the
  // order does not stand off for ever).
  const shot = skirmishShot(c);
  s.skirmish = shot;
  // Too near them to stand and wait (within their shot or their charge): fall back to a rally point instead.
  if (shot <= 0 && gap < WAIT_NEAR) {
    startFall(c, s, 'strong', o);
    fall(c, s);
    return true;
  }
  const want = shot > 0 ? Math.max(PRESSED + 8, shot - 3) : WAIT_GAP;
  let wx = c.cx;
  let wz = c.cz;
  if (shot > 0 ? Math.abs(gap - want) > 6 : gap < want) {
    const l = Math.max(1e-6, gap);
    wx = nx + ((c.cx - nx) / l) * want;
    wz = nz + ((c.cz - nz) / l) * want;
  }
  if (standOff(c, wx, wz, wx + (wx - o.ex), wz + (wz - o.ez), 12, pt)) {
    wx = pt.x;
    wz = pt.z;
  }
  s.mode = 'held';
  s.why = 'wait';
  s.at = c.time;
  s.rx = wx;
  s.rz = wz;
  s.rf = Math.atan2(o.ex - wx, o.ez - wz);
  s.fx = o.ex;
  s.fz = o.ez;
  s.foe = o.foe;
  s.knownAt = c.time;
  clearMarch(c.b);
  held(c, s);
  return true;
}

// ---- Gather before contact ----

/** True for the squads that fight in the line or shoot from behind it (not the general, carts, rams or ladders). */
function fighter(sq: Squad): boolean {
  const role = roleOf(sq);
  return role === 'melee' || role === 'spear' || role === 'ranged' || role === 'cavalry' || role === 'gun';
}

/**
 * Arrive together: with an enemy force known ahead (its nearest squad between GATHER_GAP and GATHER_SEE m from
 * the army's body) and the army strung out, the body halts (or steps back to GATHER_BACK m from the enemy)
 * and the stragglers sprint to it, for GATHER_CAP s at most (GATHER_LONG when GATHER_MANY of its fighting
 * strength is still on the way). Never under fire, and not for a squad too slow or too far to make it in
 * time. The body is the fighting squads round the foot squad nearest the enemy. True while the army gathers
 * (the think is spent). `skip` leaves contacts out (defenders by their walls).
 */
export function gatherBefore(c: Ctx, skip: ((e: Contact) => boolean) | null = null): boolean {
  const s = stateOf(c);
  if (!senseOn || senseSkips(32)) return false;
  if (s.gatherAt !== s.gatherAt && c.time - s.gatheredAt < GATHER_AGAIN) return false;
  const end = (): boolean => {
    if (s.gatherAt === s.gatherAt) s.gatheredAt = c.time;
    s.gatherAt = Number.NaN;
    return false;
  };
  // The enemy force known near the army (seen now or lately), and the fighting squad nearest it.
  let force = 0;
  let count = 0;
  let lead: Squad | null = null;
  let leadD = Infinity;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.military || e.sq.type.special === 'general' || e.sq.retreating || (skip !== null && skip(e))) continue;
    let near = false;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      const d = dist(e.x, e.z, sq.anchor.x, sq.anchor.z);
      if (d <= GATHER_SEE) near = true;
      const role = roleOf(sq);
      if (d < leadD && (role === 'melee' || role === 'spear' || role === 'ranged')) {
        leadD = d;
        lead = sq;
      }
    }
    if (!near) continue;
    force += e.strength;
    count++;
  }
  if (count === 0 || lead === null || (count < 2 && force < c.strength * 0.2)) return end();
  // A big army's box is wider: its squads stand together within a radius that grows with their number.
  let fighters = 0;
  for (let i = 0; i < c.squads.length; i++) if (fighter(c.squads[i]!)) fighters++;
  const wide = Math.max(1, Math.sqrt(fighters / TOGETHER_SQUADS));
  const together_r = TOGETHER * wide;
  const body_r = BODY_R * wide;
  // The body: the fighting squads within BODY_R of the lead squad.
  let n = 0;
  let bx = 0;
  let bz = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!fighter(sq) || dist(sq.anchor.x, sq.anchor.z, lead.anchor.x, lead.anchor.z) > body_r) continue;
    bx += sq.anchor.x;
    bz += sq.anchor.z;
    n++;
  }
  bx /= n;
  bz /= n;
  // The gap from the body to the nearest of them.
  let gap = Infinity;
  let ex = 0;
  let ez = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.military || e.sq.retreating || (skip !== null && skip(e))) continue;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (dist(sq.anchor.x, sq.anchor.z, bx, bz) > together_r) continue;
      const d = dist(e.x, e.z, sq.anchor.x, sq.anchor.z);
      if (d < gap) {
        gap = d;
        ex = e.x;
        ez = e.z;
      }
    }
  }
  if (gap < GATHER_GAP || gap > GATHER_SEE) return end();
  // Under fire: no waiting.
  for (let i = 0; i < c.members.length; i++) {
    const sc = squadCombatOf(c.members[i]!);
    if (c.time - sc.attackedAt <= 3 || c.time - sc.shotAt <= 3 || c.members[i]!.engaged) return end();
  }
  if (reachOf(c, bx, bz) > 0) return end();
  // Who is with the body, and who can still make it in the time left.
  const waited = s.gatherAt === s.gatherAt ? c.time - s.gatherAt : 0;
  let together = 0;
  let total = 0;
  let coming = 0;
  for (let pass = 0; pass < 2; pass++) {
    // The long wait is for a big share of the army's fighting strength on its way.
    const left = (pass === 0 ? GATHER_LONG : GATHER_CAP) - waited;
    together = 0;
    total = 0;
    coming = 0;
    let all = 0;
    let behind = 0;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (!fighter(sq)) continue;
      const w = strengthOf(sq, aliveOf(sq));
      all += w;
      const d = dist(sq.anchor.x, sq.anchor.z, bx, bz);
      if (d <= together_r) {
        together++;
        total++;
        continue;
      }
      // A squad left far behind (at home, joining late) is not waited for: it catches up on its own (catchup.ts).
      if (d > GATHER_FAR) continue;
      const v = Math.max(0.3, sq.type.runSpeed * sq.speedMult) * 1.2;
      if (left <= 0 || (d - together_r * 0.6) / v > left) continue;
      total++;
      coming++;
      behind += w;
    }
    if (pass === 0 && behind >= all * GATHER_MANY) break;
  }
  if (coming === 0 || together >= total * GATHER_SHARE) return end();
  if (s.gatherAt !== s.gatherAt) s.gatherAt = c.time;
  const f = Math.atan2(ex - bx, ez - bz);
  // Too near them to stand and wait: the body steps back out of their shot.
  const back = gap < GATHER_BACK ? GATHER_BACK + 4 - gap : 0;
  const l = Math.max(1e-6, dist(ex, ez, bx, bz));
  const ux = (bx - ex) / l;
  const uz = (bz - ez) / l;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    // A shooter with a live shot keeps it (play-test round 13: steady orders).
    if (keepsShot(c, sq)) continue;
    const d = dist(sq.anchor.x, sq.anchor.z, bx, bz);
    if (d <= together_r) {
      if (back > 0) moveTo(c.world, c.st, sq, sq.anchor.x + ux * back, sq.anchor.z + uz * back, f);
      else halt(c.world, c.st, sq);
      continue;
    }
    if (d > GATHER_FAR) continue;
    // Stragglers come to the near side of the body, behind it.
    const k = (together_r * 0.5) / d;
    if (moveTo(c.world, c.st, sq, bx + ux * back + (sq.anchor.x - bx) * k, bz + uz * back + (sq.anchor.z - bz) * k, f) && sq.order.kind === 'move') setSprint(sq, true);
  }
  c.army.label = 'Gathering the army';
  c.army.path.length = 0;
  return true;
}

// ---- Reins: no lone heroes, short chases, no walking under towers ----

/** The order clears its squads to fight under enemy towers this think (a siege at the walls, an Attack Area with the means). */
export function allowTowers(c: Ctx): void {
  stateOf(c).towersOk = true;
}

/** True when squad `sq`'s player chose a stance for it that the reins respect: Aggressive chases farther, Stand Ground less. */
function chaseOf(sq: Squad): number {
  return sq.stanceWish === 'aggressive' ? CHASE * 1.5 : sq.stanceWish === 'standGround' ? CHASE * 0.5 : CHASE;
}

/**
 * After the order ran (brain.ts): squads the brain sent at an enemy squad this think are reined in when
 * (1) their target stands under seen enemy towers the order did not clear (allowTowers), (2) the fight is
 * won (the army was in a melee within WON_RECENT s and nobody is now) and the target is more than CHASE m from the army's centre, or (3) the
 * lines have not met yet (fewer than 2 foot squads in a melee) and the squad is more than AHEAD m in front of
 * the army's foot with an enemy near. A reined squad goes back toward the army and holds.
 */
export function reins(c: Ctx): void {
  if (!senseOn || senseSkips(2) || !HANDS_OFF.has(c.army.order.kind) || c.squads.length < 2) return;
  // Keep the scout with the column until the army forms up. Once it commits,
  // leave the actual fights to the order's own pursuit bounds.
  if (committed(c) && c.b.phase !== 'scout' && c.b.phase !== 'approach') return;
  const s = stateOf(c);
  if (s.mode !== 'none') return;
  let melee = 0;
  let footMelee = 0;
  let fx = 0;
  let fz = 0;
  let foot = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (sq.engaged) melee++;
    if (role !== 'melee' && role !== 'spear') continue;
    if (sq.engaged) footMelee++;
    fx += sq.anchor.x;
    fz += sq.anchor.z;
    foot++;
  }
  if (melee > 0) s.meleeAt = c.time;
  const won = melee === 0 && c.time - s.meleeAt <= WON_RECENT;
  const seen = c.st.memory[c.owner]?.seen;
  if (seen === undefined) return;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    if (rec.kind !== 'attack' || sq.order.kind !== 'attack' || rec.at < sq.manualAt || !wasTold(sq)) continue;
    const e = seen.get(rec.target);
    if (e === undefined || !e.visible) continue;
    const role = roleOf(sq);
    if (role === 'general' || role === 'support') continue;
    let back = false;
    // (1) Under towers the order did not clear. A shooter may shoot in from outside their reach; a squad
    // already in the melee there finishes it.
    if (!s.towersOk && !sq.engaged && reachOf(c, e.x, e.z, 0) > 0) {
      const range = sq.type.ranged !== null && (role === 'ranged' || role === 'gun') ? structureRangeOf(sq) : 0;
      if (range <= 0 || !outsideShot(c, sq, e, range)) back = true;
    }
    // (2) The fight is won: the chase is short.
    if (!back && won && !sq.engaged && dist(e.x, e.z, c.cx, c.cz) > chaseOf(sq) && dist(sq.anchor.x, sq.anchor.z, c.cx, c.cz) > chaseOf(sq) * 0.6 && role !== 'ranged' && role !== 'gun' && role !== 'siege') back = true;
    // (3) Alone ahead of the foot before the lines meet (not a shooter with a live shot).
    if (!back && footMelee < 2 && foot >= 2 && !sq.engaged && role !== 'gun' && role !== 'siege' && !keepsShot(c, sq)) {
      const mx = fx / foot;
      const mz = fz / foot;
      const l = dist(e.x, e.z, mx, mz);
      if (l > AHEAD + 10 && dist(sq.anchor.x, sq.anchor.z, e.x, e.z) < AHEAD_ENEMY) {
        const ahead = ((sq.anchor.x - mx) * (e.x - mx) + (sq.anchor.z - mz) * (e.z - mz)) / l;
        if (ahead > AHEAD * (sq.stanceWish === 'aggressive' ? 1.5 : 1)) {
          // Back to AHEAD_BACK m in front of the foot, on its own side of the line.
          const ux = (e.x - mx) / l;
          const uz = (e.z - mz) / l;
          setFallStance(sq);
          moveTo(c.world, c.st, sq, sq.anchor.x - ux * (ahead - AHEAD_BACK), sq.anchor.z - uz * (ahead - AHEAD_BACK), Math.atan2(ux, uz), true);
          continue;
        }
      }
    }
    if (!back) continue;
    // Back toward the army: 15 m from where it stands, on the way to the centre (out of tower reach when it can).
    const d = Math.max(1e-6, dist(sq.anchor.x, sq.anchor.z, c.cx, c.cz));
    let bx = sq.anchor.x + ((c.cx - sq.anchor.x) / d) * Math.min(d, 15);
    let bz = sq.anchor.z + ((c.cz - sq.anchor.z) / d) * Math.min(d, 15);
    if (standOff(c, bx, bz, c.cx, c.cz, REACH_PAD + 4, pt)) {
      bx = pt.x;
      bz = pt.z;
    }
    setFallStance(sq);
    moveTo(c.world, c.st, sq, bx, bz, Number.NaN, true);
  }
}

/** A shooter's range at squads (m). */
function structureRangeOf(sq: Squad): number {
  return shotRange(sq, squadCombatOf(sq));
}

/**
 * True when shooter `sq` can shoot `e` from a spot outside every seen tower's reach: the point `range` x 0.9
 * short of the enemy on the line from the squad is out of reach, and so is the squad now.
 */
function outsideShot(c: Ctx, sq: Squad, e: Contact, range: number): boolean {
  const d = dist(sq.anchor.x, sq.anchor.z, e.x, e.z);
  if (d < 1e-6) return false;
  const k = Math.min(1, (range * 0.9) / d);
  return reachOf(c, e.x + (sq.anchor.x - e.x) * k, e.z + (sq.anchor.z - e.z) * k) === 0;
}
