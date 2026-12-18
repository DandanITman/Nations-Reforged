// Attack move (docs/TECH.md section 32, play-test round 1): military squads march to a goal and fight
// every enemy they meet on the way. The goal rides on the squad's order as `sweep` (types.ts Sweep):
// a move with a sweep scans on the squad's 0.5 s target schedule; a find turns it into the usual
// attack, structure attack or field work order with the same sweep, so chase, charge, ranged
// approach and siege logic run unchanged. When that fight ends the squad scans again, or paths back
// to its goal as a move with the sweep. Any other order writes a new order object without `sweep`,
// so the attack move ends by itself (player orders, the army brain, the bell, arrival).
//
// Play-test round 9: a sweep's fight is not locked on its first pick. Every scan it takes the nearest
// enemy in reach again (sweepNearer), and it lets a target go once the chase takes the squad
// SWEEP_CHASE from where the fight began (sweepLeft). A plain attack order still follows its target.
//
// Target priority (GDD 10.3): siege engines and field guns take an enemy structure in range first,
// then squads, then field works; stone engines skip squads; rams and ladders only march. Every stance
// but Hold Fire scans at Aggressive reach; under Hold Fire an attack move is only a move.
//
// Play-test round 16b (weigh): an attack move keeps out from under enemy towers unless it is strong enough
// to go in (towerShy.ts): its goal stops short of them, and it leaves alone enemies that stand under them.

import { RANGED } from '../../data/weapons';
import { hostile } from '../cities/sides';
import { isHeavy } from '../nav/heavy';
import type { Building, Command, Squad, Sweep } from '../types';
import { motionOf } from '../units/motion';
import { orderMove, type MoveCommand } from '../units/orders';
import type { World } from '../World';
import { atPeace } from '../peace';
import { ATTACKER_REACH, MELEE_ACQUIRE, SWEEP_ARRIVE, SWEEP_CHASE, SWEEP_LEASH, SWEEP_SKIP } from './constants';
// orderAttack lives in index.ts, which imports targeting.ts, which imports this file. The cycle is
// safe: the function is only called during the combat step, never while modules load.
import { orderAttack } from './index';
import { lineAttackMove } from './groupLine';
import { len, nearestFoe } from './scan';
// shotRange (targeting.ts imports this file too): called during the combat step only, like orderAttack.
import { shotRange } from './targeting';
import { attacksSquads, orderAttackBuilding, siegeRole } from './siege';
import { siegeOf, siegeStateOf } from './siegeState';
import { canAttackWorks, orderAttackFieldwork } from './siegeWorks';
import { squadCombatOf, type CombatState, type SquadCombat } from './state';
import { footprintDistance, nearestOnFootprint, type RectPoint } from './structureHits';
import { shunned, shyGoal } from './towerShy';

const one: Squad[] = [];
const pt: RectPoint = { x: 0, z: 0, nx: 0, nz: 0 };
const goal = { x: 0, z: 0 };
const shy = { x: 0, z: 0 };

/** The 'attackMove' command: military squads move to the target with a sweep on their orders. */
export function orderAttackMove(world: World, squads: readonly Squad[], cmd: Extract<Command, { kind: 'attackMove' }>): void {
  if (atPeace(world)) return;
  const list = squads.filter((sq) => sq.type.role === 'military' && !sq.destroyed && sq.garrison < 0);
  if (list.length === 0) return;
  // Round 16b (weigh): a goal under enemy towers the squads are too weak for stops out of their reach (towerShy.ts).
  let target = cmd.target;
  if (shyGoal(world, list, cmd.target.x, cmd.target.z, shy)) {
    target = { x: shy.x, z: shy.z };
    world.events.push({ kind: 'attackMoveShort', owner: list[0]!.owner, x: shy.x, z: shy.z }, world.tick);
  }
  const move: MoveCommand = { kind: 'move', squadIds: cmd.squadIds, target, facing: cmd.facing, frontage: cmd.frontage };
  orderMove(world.map.nav, list, move);
  for (const sq of list) {
    const o = sq.order;
    // No path: the squad holds, with no sweep.
    if (o.kind !== 'move') continue;
    o.sweep = { x: o.target.x, z: o.target.z, facing: o.facing, frontage: o.frontage, skip: -1, skipUntil: -1, fromX: sq.anchor.x, fromZ: sq.anchor.z };
    // Scan in this tick's combat step.
    squadCombatOf(sq).retargetT = 0;
  }
  // Round 16 (battleline): 3 or more squads meet an enemy force in line (groupLine.ts).
  lineAttackMove(world, list);
}

/** True while the squad marches on an attack move (a move order with a sweep). */
export const sweepMarching = (sq: Squad): boolean => sq.order.kind === 'move' && sq.order.sweep !== undefined;

/** While a sweep lives, an army's brain keeps off the squad (it takes it back ARMY.overrideHold after). */
export function keepHand(world: World, sq: Squad): void {
  if (sq.army >= 0) sq.manualAt = world.time;
}

/**
 * Look for something to fight. Returns true only when the order changed to a fight (an attack,
 * a structure attack or a field work target, each carrying `sw`).
 */
export function sweepScan(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, sw: Sweep): boolean {
  if (sq.stance === 'holdFire') return false;
  const role = siegeRole(sq);
  if (role === 'ram' || role === 'ladder') return false;
  one.length = 0;
  one.push(sq);
  sw.fromX = sq.anchor.x;
  sw.fromZ = sq.anchor.z;
  let fight = false;
  const works = canAttackWorks(sq);
  if (works) {
    const b = sweepStructure(world, sq);
    if (b !== null) {
      orderAttackBuilding(world, one, b.id, sw);
      fight = sq.order.kind === 'attackBuilding';
    }
  }
  if (!fight && attacksSquads(sq)) {
    const ranged = sq.type.ranged !== null;
    // The range it shoots at, Forge gear and a wall included (play-test round 13: one range everywhere).
    const range = ranged ? shotRange(sq, sc) : 0;
    const skip = sw.skipUntil > world.time ? sw.skip : -1;
    const id = nearestFoe(world, cs, sq, sc, ranged ? range : MELEE_ACQUIRE, ranged ? range : ATTACKER_REACH, skip);
    const t = id !== -1 ? world.getSquad(id) : undefined;
    if (t !== undefined && shunned(world, sq, t, sw.x, sw.z, sc.attackedBy, range)) {
      // Round 16b (weigh): it stands under enemy towers the order did not go in under: leave it for a while.
      sw.skip = id;
      sw.skipUntil = world.time + SWEEP_SKIP;
    } else if (id !== -1) {
      orderAttack(world, one, id, sw);
      fight = sq.order.kind === 'attack';
      // A path search of an earlier fight may have left its "unreachable" mark.
      if (fight) sc.lostVersion = -1;
    }
  }
  if (!fight && works) {
    const f = sweepWork(world, sq);
    if (f !== -1) {
      orderAttackFieldwork(world, one, f, sw);
      fight = siegeOf(sq).work === f;
    }
  }
  one.length = 0;
  return fight;
}

/** The nearest standing, seen, hostile structure within weapon range of the piece (like autoStructure). */
function sweepStructure(world: World, sq: Squad): Building | null {
  const g = sq.gun;
  if (g === null || sq.type.ranged === null) return null;
  const list = siegeStateOf(world).structures;
  let best: Building | null = null;
  let bestD = RANGED[sq.type.ranged].range;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.concealed || b.state === 'razed' || !hostile(world, b.owner, sq.owner)) continue;
    const d = footprintDistance(b, g.pos.x, g.pos.z);
    if (d <= bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/** The nearest hostile field work (not razed) within weapon range of the piece, or -1. */
function sweepWork(world: World, sq: Squad): number {
  const g = sq.gun;
  if (g === null || sq.type.ranged === null) return -1;
  const list = world.fieldworks;
  let best = -1;
  let bestD = RANGED[sq.type.ranged].range;
  for (let i = 0; i < list.length; i++) {
    const f = list[i]!;
    if (f.state === 'razed' || !hostile(world, f.owner, sq.owner)) continue;
    const d = nearestOnFootprint(f, g.pos.x, g.pos.z, pt);
    if (d <= bestD) {
      bestD = d;
      best = f.id;
    }
  }
  return best;
}

/** No fight in reach: march on to the goal as a move with the sweep, or hold when no path is left. */
export function resumeSweep(world: World, sq: Squad, sc: SquadCombat, sw: Sweep): void {
  sq.target = -1;
  sq.charging = false;
  sc.chargeArmed = false;
  if (sc.combatPath) {
    sq.path = [];
    sc.combatPath = false;
  }
  const a = sq.anchor;
  if (len(sw.x - a.x, sw.z - a.z) <= SWEEP_ARRIVE) {
    // At the goal: movement turns the squad to the ordered facing, then the order ends (hold).
    sq.path = [];
    sq.order = { kind: 'move', target: { x: a.x, z: a.z }, facing: sw.facing, frontage: sw.frontage, sweep: sw };
    sq.moving = true;
    motionOf(sq).settle = 0;
    return;
  }
  const nav = world.map.nav;
  goal.x = sw.x;
  goal.z = sw.z;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const path = nav.findPath(a, goal);
  nav.mover = -1;
  nav.heavy = false;
  if (path === null || path.length === 0) {
    sq.path = [];
    sq.order = { kind: 'hold' };
    return;
  }
  const end = path[path.length - 1]!;
  sq.path = path;
  sq.order = { kind: 'move', target: { x: end.x, z: end.z }, facing: sw.facing, frontage: sw.frontage, sweep: sw };
  sq.moving = true;
  motionOf(sq).settle = 0;
}

/**
 * During a sweep's fight against squad `t`: when another enemy is now the nearest in scan reach (an
 * attacker first, the current target wins small differences, nearestFoe), fight it instead. Returns
 * true when the target changed. A squad in melee contact keeps its fight. The leave point (fromX,
 * fromZ) stays, so switching targets never stretches the chase leash.
 */
export function sweepNearer(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, t: Squad, sw: Sweep): boolean {
  if (sq.engaged || sq.stance === 'holdFire' || !attacksSquads(sq)) return false;
  const ranged = sq.type.ranged !== null;
  const range = ranged ? shotRange(sq, sc) : 0;
  const skip = sw.skipUntil > world.time ? sw.skip : -1;
  const id = nearestFoe(world, cs, sq, sc, ranged ? range : MELEE_ACQUIRE, ranged ? range : ATTACKER_REACH, skip);
  if (id === -1 || id === t.id) return false;
  const n = world.getSquad(id);
  if (n === undefined || shunned(world, sq, n, sw.x, sw.z, sc.attackedBy, range)) return false;
  one.length = 0;
  one.push(sq);
  orderAttack(world, one, id, sw);
  one.length = 0;
  if (sq.order.kind !== 'attack' || sq.order.target !== id) return false;
  sc.lostVersion = -1;
  return true;
}

/** A fight of the sweep ended: fight the next enemy in reach, else march on. Never leaves a hold with a sweep. */
export function endSweepFight(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, sw: Sweep): void {
  if (!sweepScan(world, cs, sq, sc, sw)) resumeSweep(world, sq, sc, sw);
}

/**
 * True when the sweep should drop its squad target `t`: it ran past the scan reach times SWEEP_LEASH,
 * the chase took the squad SWEEP_CHASE from where the fight began (out of contact), or the squad cannot
 * reach it (a search found no way, the squad stands at the end of its path, out of contact and out of
 * range). A target chased too far or out of reach is ignored for SWEEP_SKIP seconds.
 */
export function sweepLeft(world: World, sq: Squad, sc: SquadCombat, t: Squad, sw: Sweep): boolean {
  const tc = squadCombatOf(t);
  const ranged = sq.type.ranged !== null;
  const range = ranged ? shotRange(sq, sc) : 0;
  const reach = ranged ? range : Math.max(MELEE_ACQUIRE, ATTACKER_REACH);
  const gap = Math.max(0, len(tc.cx - sc.cx, tc.cz - sc.cz) - tc.radius);
  if (gap > reach * SWEEP_LEASH) return true;
  const far = !sq.engaged && len(sq.anchor.x - sw.fromX, sq.anchor.z - sw.fromZ) > SWEEP_CHASE;
  // Round 16b (weigh): out of contact, a target that went in under enemy towers the order did not clear is let go.
  const covered = !sq.engaged && shunned(world, sq, t, sw.x, sw.z, sc.attackedBy, ranged ? range : 0);
  if (far || covered || (sc.lostVersion !== -1 && sq.path.length === 0 && !sq.engaged && (!ranged || gap > range))) {
    sw.skip = t.id;
    sw.skipUntil = world.time + SWEEP_SKIP;
    return true;
  }
  return false;
}
