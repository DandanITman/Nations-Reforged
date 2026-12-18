// Field works as siege targets (docs/TECH.md section 30): siege engines and field guns ordered at an
// enemy field work move into range, set up and shoot it until it is razed, then hold where they are.
// Field works are not Buildings, so the target lives in the squad's siege state (SiegeSquad.work),
// never in Squad.targetBuilding; any move, stop or attack order (releaseSiege) ends it. Shots aimed at
// a work strike it even when it gives no cover (stakes, wire), which other flat shots fly over.

import { RANGED } from '../../data/weapons';
import { hostile } from '../cities/sides';
import { isHeavy } from '../nav/heavy';
import type { Fieldwork, Squad, Sweep } from '../types';
import { motionOf } from '../units/motion';
import type { World } from '../World';
import { atPeace } from '../peace';
import { RETARGET_INTERVAL, SIEGE_APPROACH } from './constants';
import { len } from './scan';
import { engineStandRange, face, releaseSiege, siegeMove, siegeRole, stopPath } from './siege';
import { liveWork, siegeOf, siegeStateOf, type SiegeSquad } from './siegeState';
import { squadCombatOf, type CombatState, type SquadCombat } from './state';
import { nearestOnFootprint, type RectPoint } from './structureHits';

const pt: RectPoint = { x: 0, z: 0, nx: 0, nz: 0 };
const tmp = { x: 0, z: 0 };

/** Siege engines and field guns: crewed pieces whose weapon hurts structures (rams and ladders do not shoot). */
export function canAttackWorks(sq: Squad): boolean {
  return siegeRole(sq) === 'engine' && RANGED[sq.type.ranged!].structure > 0;
}

/** The field work a squad was ordered to shoot, or -1 (UI, render, the AI). */
export function fieldworkTarget(sq: Squad): number {
  return siegeOf(sq).work;
}

/**
 * Order siege engines and field guns to shoot an enemy field work (field work id): they move into
 * range, set up and fire at it until it is razed. Other squads, and a work that is missing, razed or
 * not hostile, are left alone. Like orderAttackBuilding it drops any other target; the squads hold
 * (Squad.order 'hold') while the work target lasts. World routes the 'attackFieldwork' command here;
 * an attack move (sweep.ts) passes its `sweep`, which stays on the hold.
 */
export function orderAttackFieldwork(world: World, squads: readonly Squad[], id: number, sweep?: Sweep): void {
  if (atPeace(world)) return;
  const f = world.getFieldwork(id);
  if (f === undefined || f.state === 'razed') return;
  const list = siegeStateOf(world).workSquads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.garrison >= 0 || sq.retreating || !canAttackWorks(sq)) continue;
    if (!hostile(world, sq.owner, f.owner)) continue;
    releaseSiege(world, sq);
    const st = siegeOf(sq);
    st.work = id;
    st.workGoal = -1;
    if (!list.includes(sq)) list.push(sq);
    const sc = squadCombatOf(sq);
    sq.order = sweep === undefined ? { kind: 'hold' } : { kind: 'hold', sweep };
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

/** Let go of the squad's field work target: no target, and a path combat set for it is dropped. */
function endWork(sq: Squad, sc: SquadCombat, st: SiegeSquad): void {
  st.work = -1;
  st.workGoal = -1;
  sq.target = -1;
  stopPath(sq, sc);
}

/**
 * A squad with a field work target, during target updates: true while the work target rules it (it
 * shoots the work, no squad). False when it ended (razed, gone, no longer hostile, or the squad was
 * given another order): the squad then targets squads as usual.
 */
export function workTargets(world: World, sq: Squad, sc: SquadCombat): boolean {
  const st = siegeOf(sq);
  if (st.work === -1) return false;
  if (liveWork(world, sq) === null || sq.order.kind !== 'hold') {
    endWork(sq, sc, st);
    return false;
  }
  sq.target = -1;
  return true;
}

/** Fix the stand-off goal at `dist` from the work's face point (fx, fz), toward the piece at (px, pz). */
function standOff(world: World, sq: Squad, st: SiegeSquad, f: Fieldwork, fx: number, fz: number, px: number, pz: number, dist: number): void {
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
  const nav = world.map.nav;
  const gx = fx + dx * dist;
  const gz = fz + dz * dist;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const ok = nav.nearestWalkableInto(gx, gz, 12, tmp);
  nav.mover = -1;
  nav.heavy = false;
  st.goalFor = -1;
  st.workGoal = f.id;
  st.goalX = ok ? tmp.x : gx;
  st.goalZ = ok ? tmp.z : gz;
  st.goalVersion = -1;
}

/**
 * Movement requests of squads with a field work target (after siegeIntents): out of range they head
 * for a stand-off point at SIEGE_APPROACH of their range; in range they stop and lay onto the work.
 * Engaged pieces fight first. Squads that let go of their work leave the list here.
 */
export function workIntents(world: World, cs: CombatState): void {
  const list = siegeStateOf(world).workSquads;
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const sq = list[i]!;
    const st = siegeOf(sq);
    if (sq.destroyed || st.work === -1 || world.getSquad(sq.id) !== sq) continue;
    list[n++] = sq;
    if (sq.retreating || sq.order.kind !== 'hold') continue;
    const sc = squadCombatOf(sq);
    if (sc.fleeRun) continue;
    const f = liveWork(world, sq);
    if (f === null) continue;
    if (sq.engaged) {
      stopPath(sq, sc);
      st.goalVersion = -1;
      continue;
    }
    const g = sq.gun;
    const px = g !== null ? g.pos.x : sq.anchor.x;
    const pz = g !== null ? g.pos.z : sq.anchor.z;
    const range = RANGED[sq.type.ranged!].range;
    const d = nearestOnFootprint(f, px, pz, pt);
    if (d > engineStandRange(sq, range)) {
      if (st.workGoal !== f.id) standOff(world, sq, st, f, pt.x, pt.z, px, pz, range * SIEGE_APPROACH);
      siegeMove(world, cs, sq, sc, st);
      continue;
    }
    stopPath(sq, sc);
    face(sq, sc, pt.x, pt.z);
  }
  list.length = n;
}
