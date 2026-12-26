// Combat state the Squad and Soldier contracts do not carry: per-squad bookkeeping (in a WeakMap
// beside the squad) and per-soldier timers in typed arrays indexed by soldier id (per world).
// Movement reads a few of these (creep, facing requests, aim points) to steer the troops.

import type { RangedWeaponDef } from '../../data/weapons';
import type { Building, Fieldwork, Projectile, RangedResult, Soldier, Squad } from '../types';
import { SpatialHash } from '../units/spatialHash';
import { NO_GEAR, type Gear } from './gear';
import type { World } from '../World';

/** Infantry body radius: the smallest radius the hash queries plan for. */
const MIN_RADIUS = 0.3;

export interface SquadCombat {
  /** Living soldiers, centroid and radius of the living block (refreshed each combat tick). */
  alive: number;
  cx: number;
  cz: number;
  radius: number;
  /** Gap from this squad's edge to the nearest enemy squad's edge (m), and that squad's id. */
  enemyGap: number;
  nearestEnemy: number;
  /** Mean speed multiplier from fatigue (the anchor moves at this share of its speed; round 13: hurt men do not limp). */
  speedScale: number;
  /** Ranged hit chance multiplier from the owner's research (Military 4), set by the economy. */
  accuracy: number;
  /** The owner's Forge gear (play-test round 10b, gear.ts), set by the economy with `accuracy`. */
  gear: Gear;

  retargetT: number;
  repathT: number;
  goalX: number;
  goalZ: number;
  /** Reused one-point path when the straight line to the goal is clear. */
  goalPoint: { x: number; z: number };
  /** True while the current path was set by combat (approach, chase, retreat), not by an order. */
  combatPath: boolean;
  /** Nav version at which the last approach search ended short of its goal (-1: it got there). */
  lostVersion: number;
  /** Last enemy squad that hit or swung at this one, and when (sim time). */
  attackedBy: number;
  attackedAt: number;
  /** Sim time a structure (tower, Town Hall, fort) last shot at this squad. */
  shotAt: number;
  /** Sim time this squad last struck or shot at an enemy squad (city healing waits for quiet, play-test round 10). */
  struckAt: number;
  /** Sim time a missile (any shooter) was last launched at a man of this squad (testudo.ts). */
  missileAt: number;
  /** Rome: the testudo stays formed until this sim time unless something breaks it (testudo.ts). */
  testudoUntil: number;
  /**
   * A general screened by his own troops (play-test round 10b, screen.ts): no enemy picks him as a
   * target. Refreshed each combat tick; always false for other squads.
   */
  screened: boolean;

  // ---- Movement requests (read by sim/units/movement.ts) ----
  /** Creep the anchor toward (creepX, creepZ) at CREEP_SPEED, facing it. */
  creep: boolean;
  creepX: number;
  creepZ: number;
  /** Turn the standing anchor to this facing, NaN for none. */
  wantFacing: number;
  /** Run on the current path regardless of move mode (skirmish retreat). */
  fleeRun: boolean;
  /** Sim time the skirmish stance last backed the squad away (one back-off per SKIRMISH_COOLDOWN). */
  skirmishAt: number;
  /** Charge burst: the anchor runs at chargeSpeed. */
  burst: boolean;

  // ---- Charges ----
  /** The current attack order may still turn into a charge. */
  chargeArmed: boolean;
  /** Sim time the current charge started. */
  chargeAt: number;
  /** A charger of this squad hit home, and when. */
  impacted: boolean;
  impactAt: number;
  /** Hold still: a charge is coming at this bracing squad's front. */
  braceHold: boolean;

  // ---- Ranged ----
  /** Sim time a ranged squad under an attack order last stopped to shoot (targeting.ts, play-test round 12). */
  rangedStandAt: number;
  volleyRank: number;
  volleyT: number;
  /**
   * Line of fire (play-test round 13): volleys in a row the firing rank held because most of its men had
   * a friend in the way, and the request to step aside that two such holds make (targeting.ts).
   */
  lofBlocked: number;
  lofStep: boolean;
  /** A step under an attack order (aside to clear the line, or back behind own melee) is under way to (stepX, stepZ). */
  stepping: boolean;
  stepX: number;
  stepZ: number;
  /** Sim time of the last step aside, and the side it went (1 right, -1 left, 0 none yet). */
  stepAt: number;
  stepSide: number;
  /** Sim time the squad last stepped back behind its own melee, and the enemy squad it stepped back from. */
  screenAt: number;
  screenFrom: number;
  /**
   * Flanking riders (play-test round 13): the side of the target they ride round to (1 right, -1 left,
   * 2 rear, 0 none: straight in), for the target `flankFor`; the charge waits in `flankArmed` until they get there.
   */
  flankSide: number;
  flankFor: number;
  flankArmed: boolean;
  /** Sim time the ride round the flank started (it gives up after a while). */
  flankAt: number;
  /** Foot approach offset from this opponent's centre. Zero once the squad turns in to fight. */
  lapFor: number;
  lapX: number;
  lapZ: number;
  /** Gun reload left in crew-seconds of a full crew of 4. */
  gunReload: number;

  // ---- Disengage and suppression ----
  /** Seconds left in which the squad pulls out of melee instead of answering it. */
  disengageT: number;
  /** Round 18: seconds left in which the men run although an enemy still holds them (hand orders, rides out; movement.ts). */
  dashT: number;
  /** Round 18: the squad an attack order given in a melee is on, and the seconds left to get to it (goingFor). */
  goFor: number;
  goForT: number;

  // ---- Retreat pin (play-test round 10, pin.ts) ----
  /** A retreating squad caught by pursuers stands and fights until this sim time. */
  caughtUntil: number;
  /** ... and cannot be caught again before this sim time. */
  pinFree: number;
  /** A pursuer: the retreating squad it last tried to catch, and when. */
  pinTried: number;
  pinTriedAt: number;
  /** Projectile id that last added suppression, so one projectile counts once per squad. */
  suppressedBy: number;

  // ---- Defensive stance: where to return after a fight ----
  hasHome: boolean;
  homeX: number;
  homeZ: number;
  homeFacing: number;
}

const squadStates = new WeakMap<Squad, SquadCombat>();

/** Read the current unit so a line upgrade changes aim immediately, even on an existing squad. */
export const accuracyOf = (sq: Squad): number => (sq.type.aim ?? 1) * squadCombatOf(sq).accuracy;

export function squadCombatOf(sq: Squad): SquadCombat {
  let s = squadStates.get(sq);
  if (s === undefined) {
    s = {
      alive: sq.soldiers.length,
      cx: sq.anchor.x,
      cz: sq.anchor.z,
      radius: 0,
      enemyGap: Infinity,
      nearestEnemy: -1,
      speedScale: 1,
      accuracy: 1,
      gear: NO_GEAR,
      // Stagger target checks across squads.
      retargetT: (sq.id % 10) * 0.05,
      repathT: 0,
      goalX: Number.NaN,
      goalZ: Number.NaN,
      goalPoint: { x: 0, z: 0 },
      combatPath: false,
      lostVersion: -1,
      attackedBy: -1,
      attackedAt: -Infinity,
      shotAt: -Infinity,
      struckAt: -Infinity,
      missileAt: -Infinity,
      testudoUntil: -Infinity,
      screened: false,
      creep: false,
      creepX: 0,
      creepZ: 0,
      wantFacing: Number.NaN,
      fleeRun: false,
      skirmishAt: -Infinity,
      burst: false,
      chargeArmed: false,
      chargeAt: -Infinity,
      impacted: false,
      impactAt: -Infinity,
      braceHold: false,
      rangedStandAt: -Infinity,
      volleyRank: 0,
      volleyT: 0,
      lofBlocked: 0,
      lofStep: false,
      stepping: false,
      stepX: 0,
      stepZ: 0,
      stepAt: -Infinity,
      stepSide: 0,
      screenAt: -Infinity,
      screenFrom: -1,
      flankSide: 0,
      flankFor: -1,
      flankArmed: false,
      flankAt: -Infinity,
      lapFor: -1,
      lapX: 0,
      lapZ: 0,
      gunReload: 0,
      disengageT: 0,
      dashT: 0,
      goFor: -1,
      goForT: 0,
      caughtUntil: -Infinity,
      pinFree: -Infinity,
      pinTried: -1,
      pinTriedAt: -Infinity,
      suppressedBy: -1,
      hasHome: false,
      homeX: 0,
      homeZ: 0,
      homeFacing: 0,
    };
    squadStates.set(sq, s);
  }
  return s;
}

/** A projectile's flight plan and pending outcome (parallel to world.projectiles). */
export interface Flight {
  proj: Projectile;
  weapon: RangedWeaponDef;
  /** Squad that shot it, or null for a structure's shot (kills credit no squad). */
  shooterSquad: Squad | null;
  /** Seconds flown, and the arrival time for arrows and bullets. */
  t: number;
  T: number;
  x0: number;
  y0: number;
  z0: number;
  vx0: number;
  vy0: number;
  vz0: number;
  /**
   * Arrows and bullets: the soldier the outcome applies to, and the outcome rolled at launch. A bullet
   * that misses keeps the man it was aimed at (it may fly on into the man behind him).
   */
  target: Soldier | null;
  targetSquad: Squad | null;
  result: RangedResult;
  /** Round shot: skips so far, soldiers already hit, squads it already suppressed (once each). */
  skips: number;
  /** Round shot past its last skip, rolling along the ground (play-test round 8). */
  rolling: boolean;
  hit: number[];
  suppressed: number[] | null;
  /** Round shot, bolts, stones and fire pots strike enemy structures on their way (TECH 23.2). */
  structures: boolean;
  /**
   * The field work an engine aimed this shot at (orderAttackFieldwork), or null. It strikes that work
   * even when the work gives no cover (stakes, wire), which other flat shots fly over.
   */
  work: Fieldwork | null;
  /**
   * The building the shot is aimed at (an ordered engine's target): it strikes that building in its
   * way even when it is not a structure (a house, play-test round 2). Null for other shots.
   */
  aimB: Building | null;
}

export interface CombatState {
  /** Living soldiers this tick (after movement): item index to soldier and squad. */
  hash: SpatialHash;
  items: Soldier[];
  itemSquad: Squad[];
  nbuf: Int32Array;
  /** Combat state of world.squads[i], refreshed each tick. */
  scs: SquadCombat[];
  /** Largest body radius among living soldiers this tick. */
  maxRadius: number;
  flights: Flight[];
  /** Path search nodes combat may still expand this tick (see searchPath). */
  searchLeft: number;
  /** Players this tick, and who is hostile to whom (np x np, 1 = hostile; see sides.ts). */
  np: number;
  foes: Uint8Array;

  // ---- Per soldier, indexed by soldier id ----
  cap: number;
  /** Seconds until the next swing may start. */
  swingT: Float32Array;
  /** 1 while a started swing's blow has not landed yet. */
  strike: Uint8Array;
  /** Enemies holding this soldier as their foe. */
  foeCount: Uint8Array;
  /**
   * Gang-up (play-test round 10): the enemy soldier id a free man walks to (-1: none), and how many
   * free men walk to this soldier this tick (melee.ts). Movement steers seekers to their pick.
   */
  seek: Int32Array;
  seekCount: Uint8Array;
  /** Round 18: 1 for a man whose foe just fell. He looks for the next one at once, off the seek stagger. */
  freed: Uint8Array;
  /**
   * Play-test round 15 review (Set Spears): sim time a front-rank man of a set squad last had a swarm pick,
   * or a duel after one (NaN: none). He walks back to his slot before he braces again (abilities/hooks.ts holdSpears).
   */
  homeAt: Float32Array;
  /** 1 once this charger's impact resolved in the current charge. */
  chargeHit: Uint8Array;
  /** Sim time this soldier last took a charge impact (one per charge). */
  impactAt: Float32Array;
  /** Where a shooter aims (for facing), NaN for none. */
  aimX: Float32Array;
  aimZ: Float32Array;
  /**
   * 0 for a fresh shooter (fresh shooters spread their first shots), 2 from a shot until its
   * reload is done (an interrupted reload clip is taken up again), 1 after that.
   */
  fired: Uint8Array;

  /** Seconds until a melee soldier's next blow at a structure (NaN: not hacking), and 1 while that blow is on its way. */
  hackT: Float32Array;
  hackHit: Uint8Array;

  /** Scratch for round shot hits along a segment. */
  hitIdx: Int32Array;
  hitT: Float64Array;
}

const worldStates = new WeakMap<World, CombatState>();

export function combatStateOf(world: World): CombatState {
  let cs = worldStates.get(world);
  if (cs === undefined) {
    cs = {
      hash: new SpatialHash(world.map.width, world.map.depth, 2, 2048),
      items: [],
      itemSquad: [],
      nbuf: new Int32Array(512),
      scs: [],
      maxRadius: MIN_RADIUS,
      flights: [],
      searchLeft: 0,
      np: 0,
      foes: new Uint8Array(0),
      cap: 0,
      swingT: new Float32Array(0),
      strike: new Uint8Array(0),
      foeCount: new Uint8Array(0),
      seek: new Int32Array(0),
      seekCount: new Uint8Array(0),
      freed: new Uint8Array(0),
      homeAt: new Float32Array(0),
      chargeHit: new Uint8Array(0),
      impactAt: new Float32Array(0),
      aimX: new Float32Array(0),
      aimZ: new Float32Array(0),
      fired: new Uint8Array(0),
      hackT: new Float32Array(0),
      hackHit: new Uint8Array(0),
      hitIdx: new Int32Array(64),
      hitT: new Float64Array(64),
    };
    worldStates.set(world, cs);
  }
  ensureSoldierCapacity(cs, world.soldierIdLimit);
  return cs;
}

function growF32(a: Float32Array, n: number, fill: number): Float32Array {
  const b = new Float32Array(n);
  b.set(a);
  if (fill !== 0) b.fill(fill, a.length);
  return b;
}

function growU8(a: Uint8Array, n: number): Uint8Array {
  const b = new Uint8Array(n);
  b.set(a);
  return b;
}

/** Make the per-soldier arrays cover ids below `limit`. */
export function ensureSoldierCapacity(cs: CombatState, limit: number): void {
  if (limit <= cs.cap) return;
  const n = Math.max(limit, cs.cap * 2, 256);
  cs.swingT = growF32(cs.swingT, n, 0);
  cs.strike = growU8(cs.strike, n);
  cs.foeCount = growU8(cs.foeCount, n);
  const seek = new Int32Array(n);
  seek.set(cs.seek);
  seek.fill(-1, cs.seek.length);
  cs.seek = seek;
  cs.seekCount = growU8(cs.seekCount, n);
  cs.freed = growU8(cs.freed, n);
  cs.homeAt = growF32(cs.homeAt, n, Number.NaN);
  cs.chargeHit = growU8(cs.chargeHit, n);
  cs.impactAt = growF32(cs.impactAt, n, -1e9);
  cs.aimX = growF32(cs.aimX, n, Number.NaN);
  cs.aimZ = growF32(cs.aimZ, n, Number.NaN);
  cs.fired = growU8(cs.fired, n);
  cs.hackT = growF32(cs.hackT, n, Number.NaN);
  cs.hackHit = growU8(cs.hackHit, n);
  cs.cap = n;
}

/** Knocked flat by a charge and not up yet. */
export const isDown = (so: Soldier, time: number): boolean =>
  so.action === 'knockdown' && time < so.actionStart + so.actionDur;

/** A retreating squad that pursuers caught (pin.ts): it stands and fights back for a moment. */
export const caught = (sq: Squad, sc: SquadCombat, time: number): boolean => sq.retreating && time < sc.caughtUntil;

/** True while the squad runs from a fight (a retreat not caught now, or a disengage after an order). */
export const leaving = (sq: Squad, sc: SquadCombat, time: number): boolean =>
  (sq.retreating && !(time < sc.caughtUntil)) || sc.disengageT > 0;

/** The squad this one breaks through to on a new attack order (round 18), or -1: it takes foes of that squad only. */
export const goingFor = (sc: SquadCombat): number => (sc.goForT > 0 ? sc.goFor : -1);

/** Spear set against a charge. */
export const isBracing = (so: Soldier, time: number): boolean =>
  so.action === 'brace' && time < so.actionStart + so.actionDur;

/** True while the squad's anchor is not travelling (no path, no move order, no creep). */
export const isStanding = (sq: Squad, sc: SquadCombat): boolean =>
  sq.path.length === 0 && sq.order.kind !== 'move' && !sc.creep;
