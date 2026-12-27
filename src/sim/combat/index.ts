// Combat step and combat orders (docs/TECH.md sections 15 and 23.2). The parts live beside this
// file: targeting (15.2), melee (15.2, 15.3), ranged and projectiles (15.2, 15.3, 15.5), charge
// (15.4), artillery (15.5), suppression and fatigue (15.6), damage (15.7) and siege (23.2: attacks on structures,
// rams, ladders, structure damage and structures that shoot). Milestone 5 (24.4): teams decide who
// fights whom (sides.ts), cover from sim/fieldworks turns hits into misses, anti-cavalry works stop
// charges and siege fire hurts field works (fieldworkHits.ts), and squads sheltered in a Town Hall
// (the town bell) are out of every fight. Last round (TECH 30): siege engines and field guns can be
// ordered at an enemy field work (siegeWorks.ts). Play-test round 3: archers, crossbows and gunners
// man city walls (wallMen.ts), placed at their spots first each tick. Play-test round 8: Roman heavy foot
// form the testudo (testudo.ts) after charges start and before blows and shots are rolled.
// Play-test round 10b: generals are screened by their guard (screen.ts) and tough (damage.ts).

import { RANGED } from '../../data/weapons';
import { hostile } from '../cities/sides';
import { squadCover } from '../fieldworks/cover';
import { emboldened } from '../generals/buffs';
import { terrainAt } from '../map/heightfield';
import { TerrainKind } from '../map/types';
import type { Gait, Squad, Stance, Sweep } from '../types';
import { motionOf } from '../units/motion';
import type { World } from '../World';
import { atPeace } from '../peace';
import { stepArtillery } from './artillery';
import { stepBurning } from './burning';
import { stepBracing, stepCharges } from './charge';
import { stepFatigue, stepSuppression } from './condition';
import { lineAttack, stepGroupLines } from './groupLine';
import { CANISTER_P, DISENGAGE_TIME, GO_FOR_CHARGE, GO_FOR_TIME, RETARGET_INTERVAL, SEARCH_BUDGET } from './constants';
import { stepMelee } from './melee';
import { stepPins } from './pin';
import { stepTestudo } from './testudo';
import { stepProjectiles } from './projectiles';
import { cancelAim, stepRanged } from './ranged';
import { len, prepare } from './scan';
import { prepareScreens, unscreened } from './screen';
import { attacksSquads, prepareSiege, releaseSiege, siegeIntents, stepSiege } from './siege';
import { workIntents } from './siegeWorks';
import { gearWeapon } from './gear';
import { accuracyOf, combatStateOf, squadCombatOf, type CombatState } from './state';
import { supplyAim } from './supply';
import { canisterChance, chanceLabel, mounted, rangedHitChance, shieldBlockOn } from './tables';
import { updateIntents, updateTargets } from './targeting';
import { stepWallMen, wallAim, wallRangeMult } from './wallMen';

export { orderAttackBuilding } from './siege';
export { canAttackWorks, fieldworkTarget, orderAttackFieldwork } from './siegeWorks';
export { orderAttackMove } from './sweep';

/**
 * One combat tick, after movement: target selection, melee duels, ranged fire, artillery and siege
 * engines, structures that shoot, projectiles, charges, suppression, fatigue, deaths and
 * veterancy. Pushes SimEvents.
 */
export function stepCombat(world: World, dt: number): void {
  if (!(dt > 0)) return;
  const cs = combatStateOf(world);
  cs.searchLeft = SEARCH_BUDGET;
  // Men on the walls (TECH 33.x, play-test round 3) stand at their spots before anyone looks for them.
  stepWallMen(world, dt);
  prepare(world, cs);
  // Keep movement, wall posts and recovery live. Nothing can fire, charge or
  // choose targets during an opening treaty, including neutral garrisons.
  if (atPeace(world)) {
    stepFatigue(world, dt);
    stepSuppression(world, dt);
    expireActions(world, cs);
    return;
  }
  // Guarded generals (round 10b): who may not be picked as a target this tick.
  prepareScreens(world, cs);
  prepareSiege(world, cs);
  // Round 16 (battleline): plain squad groups form, walk and release their battle line (groupLine.ts).
  stepGroupLines(world, cs);
  updateTargets(world, cs, dt);
  stepPins(world, cs);
  stepCharges(world, cs);
  stepBracing(world, cs);
  stepTestudo(world, cs);
  stepMelee(world, cs, dt);
  stepRanged(world, cs, dt);
  stepArtillery(world, cs, dt);
  stepSiege(world, cs, dt);
  stepProjectiles(world, cs, dt);
  // Men set on fire by a Watch Fort's fire arrows (play-test round 10).
  stepBurning(world, cs, dt);
  updateIntents(world, cs);
  siegeIntents(world, cs);
  workIntents(world, cs);
  stepFatigue(world, dt);
  stepSuppression(world, dt);
  expireActions(world, cs);
}

/** Timed clips that ran out go back to `none` (aim, fire, reload and brace are run elsewhere). */
function expireActions(world: World, cs: CombatState): void {
  const time = world.time;
  for (let i = 0; i < world.squads.length; i++) {
    const sq = world.squads[i]!;
    for (let j = 0; j < sq.soldiers.length; j++) {
      const so = sq.soldiers[j]!;
      if (!so.alive) continue;
      const a = so.action;
      if (a === 'swing' || a === 'block' || a === 'hit' || a === 'knockdown' || a === 'brace' || a === 'cheer' || a === 'point') {
        if (cs.strike[so.id] === 0 && time >= so.actionStart + so.actionDur) {
          so.action = 'none';
          so.actionDur = 0;
        }
      }
    }
  }
}

/**
 * Attack order: close with `target` (melee charges in the last meters; ranged moves into range).
 * Rams, ladders and stone engines do not take it (they never fight squads, TECH 23.2). It ends any
 * structure attack.
 */
export function orderAttack(world: World, squads: readonly Squad[], target: number, sweep?: Sweep, keepQueue = false): void {
  if (atPeace(world)) return;
  let t = world.getSquad(target);
  if (t === undefined || t.destroyed || t.garrison >= 0) return;
  // A general his guard screens (round 10b, screen.ts): the order goes at his nearest guard instead.
  t = unscreened(world, t);
  target = t.id;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.garrison >= 0 || sq.retreating || !attacksSquads(sq)) continue;
    if (!hostile(world, sq.owner, t.owner)) continue;
    releaseSiege(world, sq);
    const sc = squadCombatOf(sq);
    // A new order drops the Shift queue (units/queue.ts); a queued start and an attack move's fight keep it.
    if (!keepQueue && sweep === undefined) sq.queue.length = 0;
    if (sq.gun !== null && sq.target !== target) sc.lofBlocked = 0;
    // An attack move's fight keeps the sweep on the order (sweep.ts).
    sq.order = sweep === undefined ? { kind: 'attack', target } : { kind: 'attack', target, sweep };
    sq.target = target;
    sq.charging = false;
    sc.chargeArmed = sq.type.ranged === null;
    sc.impacted = false;
    sc.repathT = 0;
    sc.goalX = Number.NaN;
    sc.goalZ = Number.NaN;
    sc.retargetT = Math.min(sc.retargetT, RETARGET_INTERVAL);
    sc.hasHome = false;
    sc.disengageT = 0;
    sc.goForT = 0;
    sc.dashT = 0;
    sc.fleeRun = false;
    sc.creep = false;
    sc.wantFacing = Number.NaN;
    // A move order's path is dropped, and so is any path of a ranged squad (in range it stops and
    // shoots). A melee squad keeps its approach path as a combat path: approach() replans it
    // for the new target at the end of this tick, so the block does not stall.
    if (sq.path.length > 0 && (!sc.combatPath || sq.type.ranged !== null)) {
      sq.path = [];
      sc.combatPath = false;
    }
    sq.moving = true;
    motionOf(sq).settle = 0;
  }
  // Round 16 (battleline): a player's attack order on 3 or more squads meets the enemy in line (groupLine.ts).
  if (sweep === undefined && !keepQueue) lineAttack(world, squads, target);
}

/**
 * The squad turns its back on the men it fought (round 18): each of them who is free to swing strikes at once.
 * The runners are out of reach in about a second, so this is the price of breaking off.
 */
function partingBlows(world: World, cs: CombatState, sq: Squad): void {
  for (const e of world.squads) {
    if (e === sq || e.destroyed || !e.engaged || !hostile(world, sq.owner, e.owner)) continue;
    for (const so of e.soldiers) {
      if (so.alive && so.foe !== -1 && cs.strike[so.id] === 0 && world.squadOfSoldier(so.foe) === sq) cs.swingT[so.id] = 0;
    }
  }
}

/**
 * A player's attack order (round 18): as orderAttack, and a melee squad that fights somebody else lets go of
 * him and breaks through to the new target (state.ts goingFor), instead of finishing the fight it is in.
 */
export function orderAttackNow(world: World, squads: readonly Squad[], target: number): void {
  orderAttack(world, squads, target);
  const cs = combatStateOf(world);
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (!sq.engaged || sq.type.ranged !== null || sq.order.kind !== 'attack' || sq.destroyed || sq.retreating) continue;
    const id = sq.order.target;
    const t = world.getSquad(id)!;
    let there = false;
    let other = false;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive || so.foe === -1) continue;
      if (world.squadOfSoldier(so.foe)?.id === id) there = true;
      else {
        other = true;
        so.foe = -1;
        cs.strike[so.id] = 0;
      }
    }
    // Already at that squad and at nobody else: nothing to break off.
    if (there && !other) continue;
    const sc = squadCombatOf(sq);
    sc.goFor = id;
    partingBlows(world, cs, sq);
    const tc = squadCombatOf(t);
    const gap = Math.max(0, len(tc.cx - sc.cx, tc.cz - sc.cz) - tc.radius - sc.radius);
    sc.goForT = sc.dashT = GO_FOR_TIME + gap / sq.type.runSpeed;
    if (gap < GO_FOR_CHARGE) sc.chargeArmed = false;
  }
}

export function orderStance(squads: readonly Squad[], stance: Stance): void {
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.stance === stance) continue;
    sq.stance = stance;
    const sc = squadCombatOf(sq);
    sc.retargetT = 0;
    // Hold Fire lowers the weapons at once.
    if (stance === 'holdFire') {
      for (let i = 0; i < sq.soldiers.length; i++) {
        const so = sq.soldiers[i]!;
        if (so.alive && so.action === 'aim') so.action = 'none';
      }
    }
  }
}

/**
 * A move or stop order takes the squad out of combat: no target and no structure target (a raised
 * ladder falls), no charge, and its soldiers drop their duels and pull out (they do not answer melee
 * for DISENGAGE_TIME; enemies may strike their backs). Called by World before the move or stop is
 * applied. With `dash` (round 18: a move, stop or retreat given by hand, a ride out) the men run while they
 * pull out, and pay for it with a parting blow; an army's own shuffles stay slow, as its sieges rely on it.
 */
export function releaseCombat(world: World, squads: readonly Squad[], dash = false): void {
  const cs = combatStateOf(world);
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const sc = squadCombatOf(sq);
    releaseSiege(world, sq);
    sq.target = -1;
    sq.charging = false;
    sc.creep = false;
    sc.burst = false;
    sc.wantFacing = Number.NaN;
    sc.chargeArmed = false;
    sc.hasHome = false;
    sc.combatPath = false;
    sc.fleeRun = false;
    sc.goForT = 0;
    sc.dashT = 0;
    let dueling = false;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive) continue;
      if (so.foe !== -1) {
        dueling = true;
        so.foe = -1;
        cs.strike[so.id] = 0;
      }
      if (so.action === 'brace') so.action = 'none';
      if (so.action === 'aim' && sq.type.gun !== null) cancelAim(cs, so);
    }
    if (!dueling) continue;
    sc.disengageT = DISENGAGE_TIME;
    if (!dash) continue;
    sc.dashT = DISENGAGE_TIME;
    partingBlows(world, cs, sq);
  }
}

export type HitChanceLabel = 'Low' | 'Medium' | 'High';

/**
 * Hit chance label for `shooter` firing at `target` right now (GDD 9.11: labels, not percentages),
 * or null when the shooter has no ranged weapon, the target is no enemy, sheltered or out of range.
 * Used by the UI tooltip. Same formula as a real shot, for the squad as a whole: its centre to the
 * nearest target soldier, its suppression, rank and its general's aura (round 13: no wounded factor), the
 * target's mean cover (field works and walls) and the mean share its shields block from the shooter's side
 * (play-test round 8: large shields and shield walls read Low to arrows, bullets mostly ignore them).
 */
export function hitChanceLabel(world: World, shooter: Squad, target: Squad): HitChanceLabel | null {
  if (shooter.type.ranged === null || target.destroyed || target.garrison >= 0 || !attacksSquads(shooter)) return null;
  if (!hostile(world, shooter.owner, target.owner)) return null;
  const w = gearWeapon(squadCombatOf(shooter).gear, RANGED[shooter.type.ranged]);
  let n = 0;
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < shooter.soldiers.length; i++) {
    const so = shooter.soldiers[i]!;
    if (!so.alive) continue;
    n++;
    sx += so.pos.x;
    sz += so.pos.z;
  }
  if (n === 0) return null;
  sx /= n;
  sz /= n;
  let tn = 0;
  let tx = 0;
  let tz = 0;
  let dist = Infinity;
  let block = 0;
  for (let i = 0; i < target.soldiers.length; i++) {
    const so = target.soldiers[i]!;
    if (!so.alive) continue;
    tn++;
    tx += so.pos.x;
    tz += so.pos.z;
    dist = Math.min(dist, len(so.pos.x - sx, so.pos.z - sz));
    block += shieldBlockOn(w.projectile, w, sx, sz, so, target, world.time);
  }
  // From a wall the range grows and the aim is a little better (wallMen.ts).
  const mult = wallRangeMult(shooter);
  if (tn === 0 || dist > w.range * mult) return null;
  tx /= tn;
  tz /= tn;
  block /= tn;
  const cover = squadCover(world, target, sx, sz);
  if (w.projectile === 'roundshot' && dist <= w.canisterRange) {
    return chanceLabel(canisterChance(dist, w.canisterRange, CANISTER_P) * (1 - cover));
  }
  const gait: Gait = shooter.path.length > 0 ? 'run' : 'idle';
  const p = rangedHitChance({
    weapon: w,
    dist: dist / mult,
    cavalry: mounted(target.type),
    forest: terrainAt(world.map, tx, tz) === TerrainKind.Forest,
    dh: world.surfaceY(sx, sz) - world.surfaceY(tx, tz),
    gait,
    suppression: shooter.suppression,
    rank: shooter.rank,
    led: emboldened(shooter, world.tick, world.time),
  });
  return chanceLabel(Math.min(0.95, p * accuracyOf(shooter) * supplyAim(shooter) * wallAim(shooter)) * (1 - cover) * (1 - block));
}
