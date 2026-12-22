// Siege (docs/TECH.md section 23.2): attack orders on structures, siege engines (rams, ladders, bolt
// throwers, stone throwers, trebuchets, bombards), structure damage by weapon and material, and
// towers, Town Halls and forts that shoot. The parts live beside this file: structureHits (damage
// table and footprint geometry), siegeShots (aiming at structures), ladders, structureFire and
// siegeState. Engines shoot from artillery.ts and fire pot throwers from ranged.ts; projectiles.ts
// strikes structures and bursts.
//
// A squad with a structure target (Squad.targetBuilding) heads for it by role:
// - engines (crewed pieces with a ranged weapon, and field guns) move into range, set up and shoot;
// - rams roll their head into contact with the structure and batter it (Gun.firedAt per blow);
// - ladder crews go to the wall piece and raise their ladder in LADDER_RAISE seconds;
// - foot and cavalry squads go just outside the footprint and throw torches (torches.ts): any enemy
//   building can be a target since play-test round 2 (isTarget), and fire burns it down;
// - foot squads sent at a castle ditch piece fill it instead (fill.ts, play-test round 3): mounted and
//   crewed squads are not sent, and engines never shoot it (it is not an isStructure);
// - ranged squads move into range and shoot enemy squads near the structure; with none left they go
//   in and throw torches too (fire pot throwers lob their pots instead).

import { angleDiff } from '../../core/math';
import { GUN_MUZZLE } from '../../data/units';
import { MELEE, RANGED, TORCH } from '../../data/weapons';
import { hostile } from '../cities/sides';
import { hiddenFrom, truced } from '../heroes/buffs';
import { isHeavy } from '../nav/heavy';
import { isTarget } from '../structures';
import type { Building, Squad, Sweep } from '../types';
import { motionOf } from '../units/motion';
import type { World } from '../World';
import { atPeace } from '../peace';
import {
  ATTACKED_MEMORY,
  FACE_SLACK,
  FIRE_HOLD,
  GUN_LAY,
  LADDER_CONTACT,
  LADDER_GAP,
  LADDER_RAISE,
  LADDER_SEARCH,
  RAM_CONTACT,
  RAM_GAP,
  RAM_LANE,
  RAM_QUEUE,
  RETARGET_INTERVAL,
  SIEGE_APPROACH,
  SIEGE_ARRIVE,
  SIEGE_AIM,
  SIEGE_GUARD,
  SIEGE_IN_RANGE,
} from './constants';
import { ditchTarget, fillsDitch, stepFillSquad } from './fill';
import { checkLadders, dropLadderOf, ladderBlocked, ladderFoot, raiseLadder } from './ladders';
import { len } from './scan';
import { canSearch, searchPath } from './search';
import { clearShot } from './siegeShots';
import { liveShot, liveTarget, prepareSiege, siegeOf, siegeStateOf, type SiegeSquad } from './siegeState';
import { foe } from './sides';
import { combatStateOf, isDown, squadCombatOf, type CombatState, type SquadCombat } from './state';
import { stepStructureFire } from './structureFire';
import { footprintDistance, hitStructure, nearestOnFootprint, type RectPoint } from './structureHits';
import { surroundIntents } from './surround';
import { stepTorches, stepTorchSquad, throwsTorches, torchesNow } from './torches';
import { stepBattery } from './siegeCover';
import { shotGap, shotRange } from './targeting';
import { offGround, onWall, wallCity } from './wallMen';

export { prepareSiege };

/** How a squad attacks a structure. */
export type SiegeRole = 'engine' | 'ram' | 'ladder' | 'ranged' | 'melee';

export function siegeRole(sq: Squad): SiegeRole {
  const gun = sq.type.gun;
  if (gun === 'ram') return 'ram';
  if (gun === 'ladder') return 'ladder';
  if (gun !== null && sq.type.ranged !== null) return 'engine';
  return sq.type.ranged !== null ? 'ranged' : 'melee';
}

/** Moving engines take a small margin. A stationary piece can use its full
 * range, including while setting up. A short step would restart setup. */
export function engineStandRange(sq: Squad, range: number): number {
  return sq.gun && (sq.gun.deployed || !sq.path.length) ? range : range * SIEGE_IN_RANGE;
}

/** Stone throwers, trebuchets and the Warwolf: they only ever shoot structures (TECH 23.2). */
export const stonesOnly = (sq: Squad): boolean => sq.type.ranged !== null && RANGED[sq.type.ranged].projectile === 'stone';

/**
 * Squads that can fight other squads by order: not rams and ladders (their crews only defend
 * themselves) and not stone engines (walls only).
 */
export const attacksSquads = (sq: Squad): boolean => sq.type.gun !== 'ram' && sq.type.gun !== 'ladder' && !stonesOnly(sq);

const RAM_AHEAD = GUN_MUZZLE.ram.ahead;
const RAM_Y = GUN_MUZZLE.ram.height;
const LADDER_AHEAD = GUN_MUZZLE.ladder.ahead;

const pt: RectPoint = { x: 0, z: 0, nx: 0, nz: 0 };
const foot = { x: 0, z: 0 };
const tmp = { x: 0, z: 0 };
/**
 * Round 13b (siegetune): a gun whose line to its target is blocked by another enemy structure steps
 * sideways around the target, at its stand-off, in steps of SIDE_STEP up to SIDE_MAX each way, to the
 * first walkable spot with a clear line (once per target; with none it shoots what stands in the way).
 */
const SIDE_STEP = Math.PI / 12;
const SIDE_MAX = Math.PI / 3;

// ---- Orders ----

/**
 * Order squads to attack a building (id). Siege engines move into range and shoot or batter it, foot
 * and cavalry throw torches at it, ranged infantry shoot the defenders near it first. Refused for a
 * target that is not a standing, visible enemy building (isTarget). A ladder crew sent at a gate
 * or tower takes the nearest wall piece of that enemy within LADDER_SEARCH of it.
 */
export function orderAttackBuilding(world: World, squads: readonly Squad[], target: number, sweep?: Sweep, keepQueue = false): void {
  if (atPeace(world)) return;
  const b0 = world.getBuilding(target);
  if (b0 === undefined || b0.state === 'razed' || b0.concealed || !isTarget(b0)) return;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.garrison >= 0 || sq.retreating || !hostile(world, sq.owner, b0.owner)) continue;
    // Only foot soldiers fill a ditch: horses, wheels and engines stay off it.
    if (b0.type === 'ditch' && !fillsDitch(sq)) continue;
    let b: Building | null = b0;
    if (siegeRole(sq) === 'ladder' && b0.type !== 'wall') b = nearestWallPiece(world, b0);
    if (b === null) continue;
    if (sq.targetBuilding !== b.id) releaseSiege(world, sq);
    const st = siegeOf(sq);
    st.auto = false;
    st.goalFor = -1;
    const sc = squadCombatOf(sq);
    // A new order drops the Shift queue (units/queue.ts); a queued start and an attack move's fight keep it.
    if (!keepQueue && sweep === undefined) sq.queue.length = 0;
    if (sq.gun !== null && sq.targetBuilding !== b.id) sc.lofBlocked = 0;
    sq.order = sweep === undefined ? { kind: 'attackBuilding', target: b.id } : { kind: 'attackBuilding', target: b.id, sweep };
    sq.targetBuilding = b.id;
    sq.target = -1;
    sq.charging = false;
    sc.chargeArmed = false;
    sc.impacted = false;
    sc.retargetT = Math.min(sc.retargetT, RETARGET_INTERVAL);
    sc.hasHome = false;
    sc.disengageT = 0;
    sc.fleeRun = false;
    sc.creep = false;
    sc.wantFacing = Number.NaN;
    if (sq.path.length > 0) sq.path = [];
    sc.combatPath = false;
    sq.moving = true;
    motionOf(sq).settle = 0;
  }
}

/** The standing wall piece of `near`'s owner closest to `near`, within LADDER_SEARCH, or null. */
function nearestWallPiece(world: World, near: Building): Building | null {
  let best: Building | null = null;
  let bestD = LADDER_SEARCH;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type !== 'wall' || b.state === 'razed' || b.owner !== near.owner) continue;
    const d = len(b.x - near.x, b.z - near.z) - b.w * 0.5;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/**
 * Take a squad off its structure target (a move, stop or squad attack order, a retreat, or the end of the
 * siege order): no target, its ladder falls, no blow in flight.
 */
export function releaseSiege(world: World, sq: Squad): void {
  const st = siegeOf(sq);
  dropLadderOf(world, sq);
  st.auto = false;
  st.goalFor = -1;
  st.ramT = -1;
  // A field work target ends too (siegeWorks.ts drops the squad from its list lazily).
  st.work = -1;
  st.workGoal = -1;
  st.shoot = -1;
  if (sq.targetBuilding === -1) return;
  sq.targetBuilding = -1;
  const cs = combatStateOf(world);
  for (let i = 0; i < sq.soldiers.length; i++) {
    const id = sq.soldiers[i]!.id;
    cs.hackHit[id] = 0;
    cs.hackT[id] = Number.NaN;
  }
}

// ---- Targets (called from targeting's 0.5 s schedule) ----

/**
 * A squad with a structure target, during target updates. Returns false when the target ended (razed,
 * captured, an auto target out of range or no longer wanted): the squad then holds where it is and
 * targets squads as usual. Otherwise picks the squad it shoots (ranged squads only) and returns true.
 */
export function siegeTargets(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, due: boolean): boolean {
  const st = siegeOf(sq);
  const ordered = sq.order.kind === 'attackBuilding';
  const b = liveTarget(world, sq);
  let keep = b !== null && (ordered || (st.auto && sq.order.kind === 'hold' && sq.stance === 'aggressive'));
  if (keep && !ordered) {
    // An idle engine's own pick lasts while it stays in range.
    const g = sq.gun;
    const w = sq.type.ranged !== null ? RANGED[sq.type.ranged] : null;
    keep = g !== null && w !== null && footprintDistance(b!, g.pos.x, g.pos.z) <= w.range;
  }
  if (!keep) {
    endSiege(world, sq, sc);
    return false;
  }
  if (due) sq.target = siegeAcquire(world, cs, sq, sc, b!);
  else if (sq.target !== -1) {
    // A defender can take shelter between scans. Resume the structure order immediately.
    const enemy = world.getSquad(sq.target);
    if (enemy === undefined || enemy.destroyed || enemy.garrison >= 0) sq.target = -1;
  }
  return true;
}

/**
 * The structure target is gone: release it. Under the siege order the squad holds where it is; any
 * other order (an economy job, say) keeps its own path.
 */
export function endSiege(world: World, sq: Squad, sc: SquadCombat): void {
  releaseSiege(world, sq);
  sq.target = -1;
  if (sq.order.kind !== 'attackBuilding') return;
  // An attack move keeps its sweep on the hold: targeting.ts then fights on or marches on.
  const sw = sq.order.sweep;
  sq.order = sw === undefined ? { kind: 'hold' } : { kind: 'hold', sweep: sw };
  stopPath(sq, sc);
}

/**
 * Ranged squads answer attackers, then shoot exposed wall defenders of the besieged city,
 * then nearby defenders within SIEGE_GUARD of the structure. Field guns (round 12)
 * take the nearest enemy squad on the ground within canister range (artillery.ts fires canister at it,
 * else keeps on the structure). Everything else (engines shoot the structure; rams, ladders and melee
 * squads fight only what reaches them) gets -1.
 */
function siegeAcquire(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, b: Building): number {
  if (sq.stance === 'holdFire') return -1;
  const role = siegeRole(sq);
  if (role === 'engine') return closeFoe(world, cs, sq);
  if (role !== 'ranged') return -1;
  const range = shotRange(sq, sc);
  const squads = world.squads;
  let best = -1;
  let bestScore = Infinity;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    if (e.destroyed || e.garrison >= 0 || !foe(cs, e.owner, sq.owner)) continue;
    const ec = cs.scs[q]!;
    if (ec.alive === 0 || ec.screened || hiddenFrom(e, sq.owner)) continue;
    let gap = len(ec.cx - sc.cx, ec.cz - sc.cz) - ec.radius;
    if (gap > range) continue;
    const wall = onWall(e);
    if (wall) {
      if (!world.vision.visible(sq.owner, ec.cx, ec.cz)) continue;
      // A line of men spread along the wall can have a much larger radius than the actual targets.
      gap = shotGap(sq, sc, e);
      if (gap > range) continue;
    }
    const attacker = e.target === sq.id || (sc.attackedBy === e.id && world.time - sc.attackedAt < ATTACKED_MEMORY);
    const postedHere = wall && b.city >= 0 && wallCity(e) === b.city;
    if (!attacker && !postedHere && footprintDistance(b, ec.cx, ec.cz) - ec.radius > SIEGE_GUARD) continue;
    const score = (attacker ? 0 : wall ? 1e6 : 2e6) + gap - (e.id === sq.target ? 3 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = e.id;
    }
  }
  return best;
}

/** A field gun's nearest enemy squad on the ground (not on a wall) within canister range of its piece, or -1. */
function closeFoe(world: World, cs: CombatState, sq: Squad): number {
  const g = sq.gun;
  const range = sq.type.ranged !== null ? RANGED[sq.type.ranged].canisterRange : 0;
  if (g === null || !(range > 0)) return -1;
  const squads = world.squads;
  let best = -1;
  let bestGap = range;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    if (e.destroyed || e.garrison >= 0 || !foe(cs, e.owner, sq.owner) || offGround(e)) continue;
    const ec = cs.scs[q]!;
    if (ec.alive === 0) continue;
    const gap = len(ec.cx - g.pos.x, ec.cz - g.pos.z) - ec.radius - (e.id === sq.target ? 3 : 0);
    if (gap <= bestGap) {
      bestGap = gap;
      best = e.id;
    }
  }
  return best;
}

/**
 * Idle stone engines with an aggressive stance pick the nearest enemy structure in range (TECH 23.2).
 * Called on the squad's target schedule.
 */
export function autoStructure(world: World, sq: Squad): void {
  const g = sq.gun;
  if (g === null || sq.type.ranged === null || sq.stance !== 'aggressive' || sq.order.kind !== 'hold') return;
  if (sq.targetBuilding !== -1 || sq.retreating) return;
  const range = RANGED[sq.type.ranged].range;
  const list = siegeStateOf(world).structures;
  let best: Building | null = null;
  let bestD = range;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.concealed || b.state === 'razed' || !hostile(world, b.owner, sq.owner)) continue;
    const d = footprintDistance(b, g.pos.x, g.pos.z);
    if (d <= bestD) {
      bestD = d;
      best = b;
    }
  }
  if (best === null) return;
  sq.targetBuilding = best.id;
  const st = siegeOf(sq);
  st.auto = true;
  st.goalFor = -1;
}

// ---- The siege step: rams, ladders, torches, structures that shoot ----

/** After artillery: ram blows, ladders, torches and building fires, and structure fire. */
export function stepSiege(world: World, cs: CombatState, dt: number): void {
  const ss = siegeStateOf(world);
  checkLadders(world);
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || truced(sq, world.time)) continue;
    const gun = sq.type.gun;
    if (gun === 'ram') stepRam(world, sq, dt);
    else if (gun === 'ladder') stepLadder(world, sq, dt);
    else if (ditchTarget(world, sq)) stepFillSquad(world, sq, dt);
    else if (sq.targetBuilding !== -1 && throwsTorches(sq)) stepTorchSquad(world, cs, sq, dt);
  }
  stepTorches(world, dt);
  // Round 16b (siege3): foot serving the engines (siegeCover.ts battery work).
  stepBattery(world, dt);
  stepStructureFire(world, cs, ss, dt);
}

/** Crew men able to work their engine. */
function crewCount(sq: Squad, time: number): number {
  let n = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (so.alive && !isDown(so, time)) n++;
  }
  return n;
}

/** Set the crew's work clip: `reload` (working the engine) for `dur` seconds, after any `fire`. */
function crewWork(sq: Squad, time: number, working: boolean, dur: number): void {
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive || so.foe !== -1 || isDown(so, time)) continue;
    if (!working) {
      if (so.action === 'reload' || so.action === 'fire') {
        so.action = 'none';
        so.actionDur = 0;
      }
      continue;
    }
    if (so.action === 'fire' && time < so.actionStart + FIRE_HOLD - 1e-9) continue;
    if (so.action === 'fire' || so.action === 'none' || (so.action !== 'reload' && time >= so.actionStart + so.actionDur)) {
      so.action = 'reload';
      so.actionStart = time;
    }
    if (so.action === 'reload') so.actionDur = time - so.actionStart + dur;
  }
}

/** True when the piece (at `g`) points at `b` within SIEGE_AIM. */
function aimedAt(b: Building, gx: number, gz: number, facing: number): boolean {
  nearestOnFootprint(b, gx, gz, pt);
  return Math.abs(angleDiff(facing, Math.atan2(pt.x - gx, pt.z - gz))) <= SIEGE_AIM;
}

/**
 * A ram in contact with its structure (head within RAM_CONTACT, pointing at it, standing) batters
 * it: a blow every ram swing interval (slower with fewer men), full rate on gates and half on
 * anything else, times the material. Rams never fight soldiers.
 */
function stepRam(world: World, sq: Squad, dt: number): void {
  const g = sq.gun!;
  const st = siegeOf(sq);
  const time = world.time;
  const crew = crewCount(sq, time);
  const b = !sq.retreating ? liveTarget(world, sq) : null;
  let batter = false;
  let hx = 0;
  let hz = 0;
  if (b !== null && crew > 0 && sq.path.length === 0) {
    hx = g.pos.x + Math.sin(g.facing) * RAM_AHEAD;
    hz = g.pos.z + Math.cos(g.facing) * RAM_AHEAD;
    batter = footprintDistance(b, hx, hz) <= RAM_CONTACT && aimedAt(b, g.pos.x, g.pos.z, g.facing);
  }
  if (!batter) {
    st.ramT = -1;
    crewWork(sq, time, false, 0);
    return;
  }
  const w = MELEE[sq.type.melee];
  const full = Math.max(1, sq.type.squadSize);
  if (st.ramT < 0) st.ramT = world.rng.range(1, 2);
  st.ramT -= (dt * crew) / full;
  if (st.ramT <= 0) {
    nearestOnFootprint(b!, hx, hz, pt);
    g.firedAt = time;
    st.ramT = world.rng.range(w.swingMin, w.swingMax);
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive || isDown(so, time)) continue;
      so.action = 'fire';
      so.actionStart = time;
      so.actionDur = 0;
    }
    hitStructure(world, b!, w.structure, 'ram', sq.owner, pt.x, world.groundY(pt.x, pt.z) + RAM_Y, pt.z);
    return;
  }
  crewWork(sq, time, true, (st.ramT * full) / crew);
}

/**
 * A ladder crew in contact with its wall piece (foot within LADDER_CONTACT, pointing at it, standing)
 * raises the ladder over LADDER_RAISE seconds; then it stands (Gun.deployed, facing the wall) until
 * it falls (ladders.ts). Contact lost while raising starts over.
 */
function stepLadder(world: World, sq: Squad, dt: number): void {
  const g = sq.gun!;
  const st = siegeOf(sq);
  const time = world.time;
  let raising = false;
  if (st.ladder === null) {
    const b = !sq.retreating ? liveTarget(world, sq) : null;
    if (b !== null && b.type === 'wall' && sq.path.length === 0 && crewCount(sq, time) > 0) {
      ladderFoot(g, foot);
      if (
        footprintDistance(b, foot.x, foot.z) <= LADDER_CONTACT &&
        aimedAt(b, g.pos.x, g.pos.z, g.facing) &&
        !ladderBlocked(world, b, sq.owner)
      ) {
        raising = true;
        st.raise += dt;
        if (st.raise >= LADDER_RAISE - 1e-9) {
          raiseLadder(world, sq, b);
          raising = false;
        }
      }
    }
    if (!raising && st.ladder === null) st.raise = 0;
  }
  const lad = st.ladder;
  g.deployed = lad !== null;
  if (lad !== null) {
    nearestOnFootprint(lad.building, g.pos.x, g.pos.z, pt);
    g.facing = Math.atan2(pt.x - g.pos.x, pt.z - g.pos.z);
  }
  crewWork(sq, time, raising, LADDER_RAISE - st.raise);
}

// ---- Movement requests (after targeting's intents) ----

/**
 * Where each squad with a structure target should go, and which way to face once there. Movement
 * reads the requests on the next tick. Engaged squads hold and fight first.
 */
export function siegeIntents(world: World, cs: CombatState): void {
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.targetBuilding === -1 || sq.destroyed || sq.retreating || sq.order.kind === 'move') continue;
    const sc = cs.scs[q]!;
    if (sc.fleeRun) continue;
    const b = liveTarget(world, sq);
    if (b === null) continue;
    const st = siegeOf(sq);
    const role = siegeRole(sq);
    if (st.ladder !== null && role === 'ladder') {
      // Never path through the crossing we just opened or swing the cart away from the wall.
      stopPath(sq, sc);
      continue;
    }
    if (sq.engaged && role !== 'ram') {
      // Fight first; plan the way to the structure again after. (Ram crews never fight: they roll on.)
      stopPath(sq, sc);
      st.goalVersion = -1;
      continue;
    }
    // A clear lane was found after repeated friendly obstructions. Let the
    // piece finish that short move before applying the normal in-range stop.
    if (role === 'engine' && sc.stepping && sq.path.length > 0) continue;
    const ordered = sq.order.kind === 'attackBuilding';
    const g = sq.gun;
    const px = g !== null ? g.pos.x : sq.anchor.x;
    const pz = g !== null ? g.pos.z : sq.anchor.z;
    // Torch throwers (and ranged squads with nobody to shoot) go in to throwing distance.
    const torch = torchesNow(sq);
    if (role === 'engine' || (role === 'ranged' && !torch && b.type !== 'ditch')) {
      const range = RANGED[sq.type.ranged!].range;
      const d = nearestOnFootprint(b, px, pz, pt);
      const fx = pt.x;
      const fz = pt.z;
      // Stop to shoot the wall even when the ordered structure is much farther into the city.
      const t = sq.target !== -1 ? world.getSquad(sq.target) : undefined;
      const shootingWall = role === 'ranged' && t !== undefined && onWall(t);
      if (!shootingWall && d > (role === 'engine' ? engineStandRange(sq, range) : range * SIEGE_APPROACH)) {
        if (!ordered) continue;
        if (st.goalFor !== b.id || st.goalTorch) standOffGoal(world, sq, st, b, fx, fz, px, pz, range * (role === 'engine' ? SIEGE_APPROACH : SIEGE_APPROACH * 0.9));
        siegeMove(world, cs, sq, sc, st);
        continue;
      }
      // Round 13b (siegetune): a gun with no clear line steps sideways for one (sideStand), once per target.
      if (role === 'engine' && ordered && g !== null && RANGED[sq.type.ranged!].projectile === 'roundshot') {
        if (st.side !== b.id) {
          st.side = b.id;
          st.sideGo = false;
          if (!clearShot(world, sq, b, px, pz) && sideStand(world, sq, b, fx, fz, px, pz, range * SIEGE_APPROACH, side)) {
            setGoal(world, sq, st, b, side.x, side.z);
            st.sideGo = true;
          }
        }
        if (st.sideGo && st.goalFor === b.id) {
          if (!siegeMove(world, cs, sq, sc, st)) continue;
          st.sideGo = false;
        }
      }
      // Shooting a defender interrupts a route to torch range. A cancelled route needs a
      // fresh search when shooting ends, even if the walls and navigation grid never change.
      if (role === 'ranged' && st.goalTorch && sc.combatPath) st.goalVersion = -1;
      stopPath(sq, sc);
      // Face the squad being shot at, else what a gun lays on (round 12, artillery.ts), else the structure.
      const shot = role === 'engine' ? liveShot(world, sq) : null;
      if (t !== undefined && !t.destroyed) {
        const tc = squadCombatOf(t);
        face(sq, sc, tc.cx, tc.cz);
      } else if (shot !== null && shot !== b) {
        nearestOnFootprint(shot, px, pz, pt);
        face(sq, sc, pt.x, pt.z);
      } else face(sq, sc, fx, fz);
      continue;
    }
    if (!ordered) continue;
    if (st.goalFor !== b.id || st.goalTorch !== torch || (role === 'ram' && b.type === 'gate' && st.lane !== ramLane(world, sq, b))) contactGoal(world, sq, st, b, role, torch);
    if (!siegeMove(world, cs, sq, sc, st)) continue;
    nearestOnFootprint(b, px, pz, pt);
    face(sq, sc, pt.x, pt.z);
  }
  // Play-test round 14 (surround): torch squads at a building spread round it, man by man.
  surroundIntents(world, cs);
}

const side = { x: 0, z: 0 };

/**
 * Round 13b (siegetune): a walkable spot `dist` from face point (fx, fz) of `b`, turned around it from the
 * gun at (px, pz) by SIDE_STEP at a time (nearer turns first, either way) up to SIDE_MAX, from which a gun
 * of `sq` has a clear line to `b` (siegeShots clearShot). Written into `out`; false when none.
 */
function sideStand(world: World, sq: Squad, b: Building, fx: number, fz: number, px: number, pz: number, dist: number, out: { x: number; z: number }): boolean {
  const base = Math.atan2(px - fx, pz - fz);
  const nav = world.map.nav;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  let found = false;
  for (let k = 1; !found && k * SIDE_STEP <= SIDE_MAX + 1e-9; k++) {
    for (let s = -1; s <= 1 && !found; s += 2) {
      const a = base + s * k * SIDE_STEP;
      const x = fx + Math.sin(a) * dist;
      const z = fz + Math.cos(a) * dist;
      if (!nav.nearestWalkableInto(x, z, 4, tmp) || !clearShot(world, sq, b, tmp.x, tmp.z)) continue;
      out.x = tmp.x;
      out.z = tmp.z;
      found = true;
    }
  }
  nav.mover = -1;
  nav.heavy = false;
  return found;
}

/** Turn the standing squad (or its piece) toward (x, z). */
export function face(sq: Squad, sc: SquadCombat, x: number, z: number): void {
  const want = Math.atan2(x - sq.anchor.x, z - sq.anchor.z);
  const slack = sq.gun !== null ? GUN_LAY * 0.5 : FACE_SLACK;
  if (Math.abs(angleDiff(sq.facing, want)) > slack) sc.wantFacing = want;
}

/** Drop a path set by combat. */
export function stopPath(sq: Squad, sc: SquadCombat): void {
  if (sc.combatPath) {
    if (sq.path.length > 0) sq.path = [];
    sc.combatPath = false;
  }
}

/** Fix the goal at `dist` from the structure's face point (fx, fz), toward the squad at (px, pz). */
function standOffGoal(world: World, sq: Squad, st: SiegeSquad, b: Building, fx: number, fz: number, px: number, pz: number, dist: number): void {
  let dx = px - fx;
  let dz = pz - fz;
  const l = len(dx, dz);
  if (l < 1e-6) {
    dx = pt.nx;
    dz = pt.nz;
  } else {
    dx /= l;
    dz /= l;
  }
  const open = setGoal(world, sq, st, b, fx + dx * dist, fz + dz * dist);
  // A stand in water can snap back to the near shore outside firing
  // range. Route toward the face instead. siegeIntents still stops in range.
  if (sq.gun && sq.type.ranged !== null && (!open || footprintDistance(b, st.goalX, st.goalZ) > RANGED[sq.type.ranged].range)) {
    setGoal(world, sq, st, b, fx, fz);
  }
}

/**
 * The place of ram `sq` among its owner's rams ordered at gate `b`: 0 the middle (it is alone), 1 and -1 side by
 * side at the doors, 2 and -2 behind those, and so on (lower squad ids first).
 */
function ramLane(world: World, sq: Squad, b: Building): number {
  let before = 0;
  let all = 0;
  for (const o of world.squads) {
    if (o.owner !== sq.owner || o.type.gun !== 'ram' || o.destroyed || o.retreating || o.order.kind !== 'attackBuilding' || o.order.target !== b.id) continue;
    all++;
    if (o.id < sq.id) before++;
  }
  return all < 2 ? 0 : (before % 2 === 0 ? 1 : -1) * (1 + Math.floor(before / 2));
}

/**
 * Fix the goal just outside the footprint where the squad's anchor (front rank, ram or ladder) stands:
 * torch throwers TORCH.standoff out.
 */
function contactGoal(world: World, sq: Squad, st: SiegeSquad, b: Building, role: SiegeRole, torch: boolean): void {
  const a = sq.gun !== null ? sq.gun.pos : sq.anchor;
  if (role === 'ladder' || (role === 'ram' && b.type === 'gate')) {
    // Set ladders on the wall face and line rams up with the gate doors.
    // A corner approach can snap the cart around an adjacent tower, forcing
    // a last-second reversal or leaving its head out of reach.
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    const reach = role === 'ram' ? 0 : Math.max(0, b.w * 0.5 - 2);
    let along = Math.max(-reach, Math.min(reach, dx * c - dz * s));
    let gap = LADDER_AHEAD + LADDER_GAP;
    if (role === 'ram') {
      st.lane = ramLane(world, sq, b);
      gap = RAM_AHEAD + RAM_GAP + RAM_QUEUE * Math.max(0, Math.abs(st.lane) - 1);
      along = st.lane === 0 ? 0 : (st.lane > 0 ? 1 : -1) * RAM_LANE;
    }
    const off = (dx * s + dz * c >= 0 ? 1 : -1) * (b.d * 0.5 + gap);
    setGoal(world, sq, st, b, b.x + c * along + s * off, b.z - s * along + c * off);
    st.goalTorch = torch;
    return;
  }
  nearestOnFootprint(b, a.x, a.z, pt);
  // A ditch is filled by hand. At torch range even the first rank can
  // end up short of the bank when its approach is diagonal.
  const off = role === 'ram' ? RAM_AHEAD + RAM_GAP : b.type === 'ditch' ? sq.type.radius : TORCH.standoff + sq.type.radius;
  setGoal(world, sq, st, b, pt.x + pt.nx * off, pt.z + pt.nz * off);
  st.goalTorch = torch;
}

/** Store the goal for `b`, pulled onto ground the squad's owner can walk. */
function setGoal(world: World, sq: Squad, st: SiegeSquad, b: Building, gx: number, gz: number): boolean {
  const nav = world.map.nav;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const ok = nav.nearestWalkableInto(gx, gz, 12, tmp);
  nav.mover = -1;
  nav.heavy = false;
  st.goalFor = b.id;
  st.goalTorch = false;
  st.goalX = ok ? tmp.x : gx;
  st.goalZ = ok ? tmp.z : gz;
  st.goalVersion = -1;
  return ok;
}

/**
 * Head for the squad's siege goal: straight whenever the line is clear, else one path search per goal
 * and nav grid version, from this tick's search budget (an unreachable goal leaves the squad at the
 * closest point, not searching again every second). Returns true once the anchor is there.
 */
export function siegeMove(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, st: SiegeSquad): boolean {
  const a = sq.anchor;
  const gx = st.goalX;
  const gz = st.goalZ;
  if (len(gx - a.x, gz - a.z) < SIEGE_ARRIVE) {
    stopPath(sq, sc);
    return true;
  }
  if (sq.path.length > 0) return false;
  const nav = world.map.nav;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const clear = nav.lineWalkableXZ(a.x, a.z, gx, gz);
  nav.mover = -1;
  nav.heavy = false;
  if (clear) {
    const p = sc.goalPoint;
    p.x = gx;
    p.z = gz;
    sq.path = [p];
  } else if (st.goalVersion !== nav.version && canSearch(cs)) {
    st.goalVersion = nav.version;
    tmp.x = gx;
    tmp.z = gz;
    sq.path = searchPath(world, cs, sq, a, tmp) ?? [];
  }
  sc.combatPath = sq.path.length > 0;
  if (sc.combatPath) {
    sq.moving = true;
    motionOf(sq).settle = 0;
  }
  return false;
}
