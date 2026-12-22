// Dig In (docs/TECH.md section 24.4, GDD 10.4): each squad lays FIELDWORKS_PER_SQUAD pieces of its
// age's set (DIG_IN) along its front, facing the given way or its own: anti-cavalry obstacles (stakes,
// abatis, wire, tank traps) out ahead of spears and archers, shields and cover (shield wall, pavises,
// gabions, sandbags) right in front of the rest, a trench where the front rank stands. Each piece is
// paid when it is laid. Soldiers of the squad within BUILD_REACH build its sites at 1 worker-second
// per second each, engineers at 3, with action 'work' while they do (TECH 30); a finished blocking
// work goes on the nav grid. Engineers done with
// their own works help with own sites and repair damaged works nearby. A direct order to the squad
// ends its job (the sites stay; nobody touching them for SITE_ABANDON seconds clears them away).

import { angleDiff } from '../../core/math';
import { DIG_IN, FIELDWORK_LIMIT, FIELDWORKS, FIELDWORKS_PER_SQUAD, type FieldworkKind } from '../../data/fieldworks';
import { releaseCombat } from '../combat';
import { rectsOverlap } from '../cities/geometry';
import { missing, notEnough, pay, refuse } from '../economy/players';
import type { Fieldwork, Soldier, Squad } from '../types';
import { motionOf } from '../units/motion';
import { orderMove, orderStop } from '../units/orders';
import type { World } from '../World';
import { dropFieldwork } from './damage';
import { bandHalfDepth, blockWork, workCells } from './footprint';
import { fieldStateOf, swapRemove, type DigJob, type FieldState } from './state';
import {
  BUILD_REACH,
  ENGINEER_RATE,
  FIELDWORK_GAP,
  HELP_RADIUS,
  PIECE_GAP,
  RAZED_LINGER,
  SITE_ABANDON,
  SITE_INTEGRITY,
  SOLDIER_RATE,
  WALK_RETRY,
  WORK_STANDOFF,
} from './tuning';

/** A squad that turns less than this toward the dig-in facing just digs in where it faces (rad). */
const TURN_SLACK = (8 * Math.PI) / 180;

/** Squads that dig in: military foot soldiers (engineers too), not horse, guns, siege or generals. */
export function canDig(sq: Squad): boolean {
  const t = sq.type;
  return t.role === 'military' && t.mount === 'none' && t.gun === null && t.special !== 'general';
}

/** True for engineer squads (they build and repair 3 x as fast, and disarm traps). */
export const isEngineer = (sq: Squad): boolean => sq.type.special === 'engineer';

/**
 * The kind a squad builds from its age's set: spears and archers take the anti-cavalry obstacle when
 * the set has one; everyone else the cover (the other kind).
 */
export function digKind(sq: Squad, set: readonly FieldworkKind[]): FieldworkKind {
  if (set.length === 1) return set[0]!;
  let anti: FieldworkKind | null = null;
  let cover: FieldworkKind | null = null;
  for (let i = 0; i < set.length; i++) {
    const k = set[i]!;
    if (anti === null && FIELDWORKS[k].antiCav) anti = k;
    else if (cover === null) cover = k;
  }
  const line = sq.type.line;
  const wantsAnti = line === 'spear' || line === 'archers';
  if (wantsAnti) return anti ?? cover ?? set[0]!;
  return cover ?? anti ?? set[0]!;
}

/** The Dig In set of a player's age (empty before the first age or past the table). */
export function digSet(world: World, owner: number): readonly FieldworkKind[] {
  const age = world.playerStates[owner]?.age ?? 0;
  return DIG_IN[Math.max(0, Math.min(DIG_IN.length - 1, age))] ?? [];
}

/** Standing (not razed) field works of `owner`. */
export function worksOf(world: World, owner: number): number {
  let n = 0;
  const list = world.fieldworks;
  for (let i = 0; i < list.length; i++) {
    const f = list[i]!;
    if (f.owner === owner && f.state !== 'razed') n++;
  }
  return n;
}

/** Why a piece of `kind` cannot go at (x, z) facing `rot` for `owner`, or null when it can. */
export function pieceProblem(world: World, owner: number, kind: FieldworkKind, x: number, z: number, rot: number): string | null {
  const def = FIELDWORKS[kind];
  const map = world.map;
  const m = Math.max(def.w, def.d);
  if (!(x > m && z > m && x < map.width - m && z < map.depth - m)) return 'Outside the map';
  const nav = map.nav;
  const hw = def.w * 0.5;
  const rx = Math.cos(rot);
  const rz = -Math.sin(rot);
  nav.mover = owner;
  const open = nav.isWalkable(x, z) && nav.isWalkable(x + rx * hw, z + rz * hw) && nav.isWalkable(x - rx * hw, z - rz * hw);
  nav.mover = -1;
  if (!open) return 'Needs open ground';
  const hd = def.d * 0.5;
  const works = world.fieldworks;
  for (let i = 0; i < works.length; i++) {
    const f = works[i]!;
    if (f.state === 'razed') continue;
    // Works may touch (a squad's pieces stand side by side) but not overlap.
    if (rectsOverlap(x, z, hw - 0.01, hd - 0.01, rot, f.x, f.z, f.w * 0.5, f.d * 0.5, f.rot, 0)) return 'Too close to another field work';
  }
  const buildings = world.buildings;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if (b.state === 'razed') continue;
    if (rectsOverlap(x, z, hw, hd, rot, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, 0.5)) return 'Not on a building';
  }
  if (def.blocks) {
    // A blocking work needs every cell it would take free of obstacles and walkable.
    const probe: Fieldwork = { id: -1, kind, owner, x, z, rot, w: def.w, d: def.d, state: 'site', progress: 0, integrity: 0, maxIntegrity: 0 };
    const cells = workCells(world, probe);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i]!;
      if (nav.hasObstacle(c) || nav.terrainSpeed(c) === 0) return 'Needs open ground';
    }
  }
  return null;
}

/**
 * Dig in (the `digIn` command and the army's Dig In order): every squad that can lays its pieces along
 * its front, facing `facing` (or its own facing), and starts building them; own unfinished sites within
 * its reach are taken up again. Pays each piece. Pushes one `refused` when money, the limit or the unit
 * stopped it, or when nothing could be laid at all. Returns the number of pieces laid.
 */
export function orderDigIn(world: World, squads: readonly Squad[], facing: number | null): number {
  const st = fieldStateOf(world);
  let placed = 0;
  let resumed = 0;
  // The first reason anything was not laid; `hard` when it was not about the ground (money, limit, unit).
  const why0: { reason: string | null; owner: number; hard: boolean } = { reason: null, owner: -1, hard: false };
  const note = (owner: number, why: string, hard: boolean): void => {
    if (why0.reason !== null && (why0.hard || !hard)) return;
    why0.reason = why;
    why0.owner = owner;
    why0.hard = hard;
  };
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.garrison >= 0) continue;
    if (!canDig(sq)) {
      note(sq.owner, 'Only foot soldiers dig in', true);
      continue;
    }
    if (sq.retreating) continue;
    const ps = world.playerStates[sq.owner];
    if (ps === undefined) continue;
    const set = digSet(world, sq.owner);
    if (set.length === 0) {
      note(sq.owner, 'No field works in this age', true);
      continue;
    }
    const kind = digKind(sq, set);
    const def = FIELDWORKS[kind];
    const f = facing !== null && Number.isFinite(facing) ? facing : sq.facing;
    holdAndFace(world, sq, f);
    const fx = Math.sin(f);
    const fz = Math.cos(f);
    const rx = Math.cos(f);
    const rz = -Math.sin(f);
    const depth = FIELDWORK_GAP[kind] + def.d * 0.5;
    const n = FIELDWORKS_PER_SQUAD;
    const ids: number[] = [];
    let count = worksOf(world, sq.owner);
    for (let i = 0; i < n; i++) {
      if (count >= FIELDWORK_LIMIT) {
        note(sq.owner, 'Field work limit reached', true);
        break;
      }
      const lat = (i - (n - 1) * 0.5) * (def.w + PIECE_GAP);
      const x = sq.anchor.x + fx * depth + rx * lat;
      const z = sq.anchor.z + fz * depth + rz * lat;
      const why = pieceProblem(world, sq.owner, kind, x, z, f);
      if (why !== null) {
        note(sq.owner, why, false);
        continue;
      }
      const miss = missing(ps, def.cost);
      if (miss !== null) {
        note(sq.owner, notEnough(miss), true);
        break;
      }
      pay(ps, def.cost);
      const id = world.newFieldworkId();
      world.addFieldwork({
        id,
        kind,
        owner: sq.owner,
        x,
        z,
        rot: f,
        w: def.w,
        d: def.d,
        state: 'site',
        progress: 0,
        integrity: Math.max(1, def.integrity * SITE_INTEGRITY),
        maxIntegrity: def.integrity,
      });
      st.workedAt.set(id, world.time);
      ids.push(id);
      count++;
      placed++;
    }
    resumed += ownSitesNear(world, sq, ids);
    if (ids.length > 0) addJob(st, sq, ids);
  }
  if (why0.reason !== null && why0.owner >= 0 && (why0.hard || placed + resumed === 0)) refuse(world, why0.owner, why0.reason);
  return placed;
}

/** Add the owner's unfinished sites within the squad's reach (not yet in `ids`). Returns how many. */
function ownSitesNear(world: World, sq: Squad, ids: number[]): number {
  const list = world.fieldworks;
  const r = BUILD_REACH + 4;
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const f = list[i]!;
    if (f.owner !== sq.owner || f.state !== 'site' || ids.includes(f.id)) continue;
    if (rectDist2(sq.anchor.x, sq.anchor.z, f) > r * r) continue;
    ids.push(f.id);
    n++;
  }
  return n;
}

/** Stop the squad where it stands and turn it toward `facing` on the spot (it holds there). */
function holdAndFace(world: World, sq: Squad, facing: number): void {
  if (sq.path.length > 0 || sq.order.kind !== 'hold') {
    releaseCombat(world, [sq]);
    orderStop(sq);
  }
  if (Math.abs(angleDiff(sq.facing, facing)) <= TURN_SLACK) return;
  sq.order = { kind: 'move', target: { x: sq.anchor.x, z: sq.anchor.z }, facing, frontage: null };
  sq.path = [];
  sq.moving = true;
  motionOf(sq).settle = 0;
}

/** Give a squad its works (added to a job it already has). */
function addJob(st: FieldState, sq: Squad, ids: number[]): void {
  const digs = st.digs;
  for (let i = 0; i < digs.length; i++) {
    const job = digs[i]!;
    if (job.squad !== sq) continue;
    for (let k = 0; k < ids.length; k++) if (!job.works.includes(ids[k]!)) job.works.push(ids[k]!);
    job.stamp = sq.manualAt;
    return;
  }
  digs.push({ squad: sq, works: ids, stamp: sq.manualAt, walkT: 0 });
}

/**
 * True while the squad has field works of its own to build or repair (render plays digging and
 * hammering for its men, the UI shows the job).
 */
export function isDigging(world: World, sq: Squad): boolean {
  const digs = fieldStateOf(world).digs;
  for (let i = 0; i < digs.length; i++) {
    const job = digs[i]!;
    if (job.squad === sq) return job.works.length > 0 && !sq.engaged && !sq.retreating && sq.path.length === 0;
  }
  return false;
}

/** Scratch: worker-seconds per work of the job being stepped, and the works themselves. */
let pending = new Float64Array(8);
const jobWorks: Fieldwork[] = [];

/** True when a work still needs hands from this job: a site, or (engineers) a damaged finished work. */
function needsWork(f: Fieldwork | undefined, engineer: boolean): boolean {
  if (f === undefined) return false;
  if (f.state === 'site') return true;
  return engineer && f.state === 'done' && f.integrity < f.maxIntegrity;
}

/** A soldier stops his work clip (TECH 30: action 'work' only while he builds). */
function idle(so: Soldier): void {
  if (so.action !== 'work') return;
  so.action = 'none';
  so.actionDur = 0;
}

/** Every man of the squad stops his work clip. */
function stopWork(sq: Squad): void {
  const s = sq.soldiers;
  for (let j = 0; j < s.length; j++) idle(s[j]!);
}

/** One tick of every dig job: soldiers near their squad's sites build them (action 'work' while they do). */
export function stepDig(world: World, st: FieldState, dt: number): void {
  const digs = st.digs;
  for (let i = digs.length - 1; i >= 0; i--) {
    const job = digs[i]!;
    const sq = job.squad;
    if (sq.destroyed || world.getSquad(sq.id) !== sq || sq.manualAt > job.stamp) {
      stopWork(sq);
      swapRemove(digs, i);
      continue;
    }
    const engineer = isEngineer(sq);
    const works = job.works;
    const far2 = HELP_RADIUS * HELP_RADIUS;
    for (let k = works.length - 1; k >= 0; k--) {
      const f = world.getFieldwork(works[k]!);
      // Work that no longer needs hands, or that the squad left behind (its army marched it off).
      if (!needsWork(f, engineer) || rectDist2(sq.anchor.x, sq.anchor.z, f!) > far2) swapRemove(works, k);
    }
    if (works.length === 0 && !(engineer && help(world, sq, works))) {
      stopWork(sq);
      swapRemove(digs, i);
      continue;
    }
    // A squad on the march (its army walking it on, or engineers heading for a work) does not dig on the
    // way (isDigging says the same), so nobody plays the work clip while walking.
    if (sq.engaged || sq.retreating || sq.garrison >= 0 || sq.path.length > 0) {
      stopWork(sq);
      continue;
    }
    const worked = build(world, st, sq, works, engineer ? ENGINEER_RATE : SOLDIER_RATE, dt);
    if (!worked && engineer) walkToWork(world, job, dt);
  }
}

/**
 * Engineers whose men cannot reach any of their works (help found them up to HELP_RADIUS away) walk
 * over and stand behind the nearest one, facing its way. Only a squad standing idle sets out, at most
 * every WALK_RETRY seconds.
 */
function walkToWork(world: World, job: DigJob, dt: number): void {
  const sq = job.squad;
  job.walkT -= dt;
  if (job.walkT > 0 || sq.path.length > 0 || sq.order.kind !== 'hold') return;
  job.walkT = WALK_RETRY;
  let best: Fieldwork | undefined;
  let bestD = Infinity;
  const works = job.works;
  for (let k = 0; k < works.length; k++) {
    const f = world.getFieldwork(works[k]!);
    if (f === undefined) continue;
    const d = rectDist2(sq.anchor.x, sq.anchor.z, f);
    if (d < bestD) {
      bestD = d;
      best = f;
    }
  }
  if (best === undefined) return;
  const back = bandHalfDepth(world.map.nav, best) + WORK_STANDOFF;
  const x = best.x - Math.sin(best.rot) * back;
  const z = best.z - Math.cos(best.rot) * back;
  orderMove(world.map.nav, [sq], { kind: 'move', squadIds: [sq.id], target: { x, z }, facing: best.rot, frontage: null });
}

/** An engineer squad looks for own sites and damaged works within HELP_RADIUS. True when it found some. */
function help(world: World, sq: Squad, works: number[]): boolean {
  const list = world.fieldworks;
  const r2 = HELP_RADIUS * HELP_RADIUS;
  for (let i = 0; i < list.length; i++) {
    const f = list[i]!;
    if (f.owner !== sq.owner || !needsWork(f, true)) continue;
    const dx = f.x - sq.anchor.x;
    const dz = f.z - sq.anchor.z;
    if (dx * dx + dz * dz <= r2) works.push(f.id);
  }
  return works.length > 0;
}

/**
 * Each free soldier works on the nearest of the job's works within BUILD_REACH, playing the work clip
 * (action 'work') unless another clip runs; the others drop it. True when anyone worked.
 */
function build(world: World, st: FieldState, sq: Squad, works: number[], rate: number, dt: number): boolean {
  const n = works.length;
  if (pending.length < n) pending = new Float64Array(n * 2);
  pending.fill(0, 0, n);
  jobWorks.length = n;
  for (let k = 0; k < n; k++) jobWorks[k] = world.getFieldwork(works[k]!)!;
  const time = world.time;
  const reach2 = BUILD_REACH * BUILD_REACH;
  let any = false;
  for (let j = 0; j < sq.soldiers.length; j++) {
    const so = sq.soldiers[j]!;
    if (!so.alive) continue;
    let best = -1;
    if (so.foe === -1 && !(so.action === 'knockdown' && time < so.actionStart + so.actionDur)) {
      let bestD = reach2;
      for (let k = 0; k < n; k++) {
        const d2 = rectDist2(so.pos.x, so.pos.z, jobWorks[k]!);
        if (d2 <= bestD) {
          bestD = d2;
          best = k;
        }
      }
    }
    if (best < 0) {
      idle(so);
      continue;
    }
    pending[best]! += rate * dt;
    any = true;
    if (so.action === 'none') {
      so.action = 'work';
      so.actionStart = time;
      so.actionDur = 0;
    }
  }
  if (!any) return false;
  for (let k = 0; k < n; k++) {
    const ws = pending[k]!;
    if (ws <= 0) continue;
    const f = jobWorks[k]!;
    const def = FIELDWORKS[f.kind];
    const t = Math.max(1e-6, def.buildTime);
    if (f.state === 'site') {
      const step = Math.min(ws, t - f.progress);
      f.progress += step;
      f.integrity = Math.min(f.maxIntegrity, f.integrity + (f.maxIntegrity * (1 - SITE_INTEGRITY) * step) / t);
      st.workedAt.set(f.id, time);
      if (f.progress >= t - 1e-9) finish(world, st, f);
    } else {
      // Repair: the build rate in integrity (a full work's integrity per build time).
      f.integrity = Math.min(f.maxIntegrity, f.integrity + (f.maxIntegrity * ws) / t);
    }
  }
  return true;
}

/** Squared distance from (px, pz) to a work's footprint. */
export function rectDist2(px: number, pz: number, f: Fieldwork): number {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const dx = px - f.x;
  const dz = pz - f.z;
  const ox = Math.abs(dx * c - dz * s) - f.w * 0.5;
  const oz = Math.abs(dx * s + dz * c) - f.d * 0.5;
  const ax = ox > 0 ? ox : 0;
  const az = oz > 0 ? oz : 0;
  return ax * ax + az * az;
}

/** A site is finished: it covers and blocks from now on (`fieldworkDone`). */
function finish(world: World, st: FieldState, f: Fieldwork): void {
  f.state = 'done';
  f.progress = FIELDWORKS[f.kind].buildTime;
  // An undamaged site ends at full integrity (no rounding left over from the steps).
  if (f.maxIntegrity - f.integrity < 1e-6 * f.maxIntegrity) f.integrity = f.maxIntegrity;
  st.workedAt.delete(f.id);
  blockWork(world, f);
  world.events.push({ kind: 'fieldworkDone', fieldwork: f.id, owner: f.owner }, world.tick);
}

/** Once a second: clear away abandoned sites and old debris. */
export function sweepWorks(world: World, st: FieldState): void {
  const list = world.fieldworks;
  const time = world.time;
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i]!;
    if (f.state === 'site') {
      const at = st.workedAt.get(f.id);
      if (at === undefined) st.workedAt.set(f.id, time);
      else if (time - at > SITE_ABANDON) dropFieldwork(world, f.id);
    } else if (f.state === 'razed') {
      const at = st.razedAt.get(f.id);
      if (at === undefined) st.razedAt.set(f.id, time);
      else if (time - at > RAZED_LINGER) dropFieldwork(world, f.id);
    }
  }
}

export type { DigJob };

/**
 * The basic works a squad guarding a city digs on its own (user, 2026-10-24): line infantry an
 * entrenchment, spears an entrenchment with stakes out ahead, archers and gunners pavises with stakes
 * out ahead. The same in every age.
 */
function guardKinds(sq: Squad): readonly FieldworkKind[] {
  if (sq.type.ranged !== null) return GUARD_RANGED;
  return sq.type.line === 'spear' ? GUARD_SPEAR : GUARD_MELEE;
}
const GUARD_MELEE: readonly FieldworkKind[] = ['trench'];
const GUARD_SPEAR: readonly FieldworkKind[] = ['trench', 'stakes'];
const GUARD_RANGED: readonly FieldworkKind[] = ['pavise', 'stakes'];
/** Own works a player keeps free of the guards' digging, so the Dig In order still has room. */
const GUARD_ROOM = 30;

/** Conquer City archers at their support line set up pavises only (armies/orders/assault.ts, play-test round 8). */
export const SIEGE_PAVISES: readonly FieldworkKind[] = ['pavise'];

/**
 * A squad standing guard at its post digs in on its own: guardKinds laid along its front facing
 * `facing`, free and finished at once (no site, no cost). Pieces that do not fit the ground are left
 * out. Returns the number laid; one `fieldworkDone` event marks the squad's line. `kinds` overrides
 * the set (SIEGE_PAVISES for a storming army's archers).
 */
export function layGuardWorks(world: World, sq: Squad, facing: number, kinds: readonly FieldworkKind[] = guardKinds(sq)): number {
  if (sq.destroyed || sq.garrison >= 0 || !canDig(sq)) return 0;
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  const rx = Math.cos(facing);
  const rz = -Math.sin(facing);
  const n = FIELDWORKS_PER_SQUAD;
  let count = worksOf(world, sq.owner);
  let laid = 0;
  let mark = -1;
  for (let k = 0; k < kinds.length; k++) {
    const kind = kinds[k]!;
    const def = FIELDWORKS[kind];
    const depth = FIELDWORK_GAP[kind] + def.d * 0.5;
    for (let i = 0; i < n; i++) {
      if (count >= FIELDWORK_LIMIT - GUARD_ROOM) break;
      const lat = (i - (n - 1) * 0.5) * (def.w + PIECE_GAP);
      const x = sq.anchor.x + fx * depth + rx * lat;
      const z = sq.anchor.z + fz * depth + rz * lat;
      if (pieceProblem(world, sq.owner, kind, x, z, facing) !== null) continue;
      const id = world.newFieldworkId();
      const f: Fieldwork = {
        id,
        kind,
        owner: sq.owner,
        x,
        z,
        rot: facing,
        w: def.w,
        d: def.d,
        state: 'done',
        progress: def.buildTime,
        integrity: def.integrity,
        maxIntegrity: def.integrity,
      };
      world.addFieldwork(f);
      blockWork(world, f);
      if (mark < 0 || i === (n - 1) >> 1) mark = id;
      count++;
      laid++;
    }
  }
  if (mark >= 0) world.events.push({ kind: 'fieldworkDone', fieldwork: mark, owner: sq.owner }, world.tick);
  return laid;
}

/** True when own works stand within `r` of (x, z) (a guard post already dug in). */
export function ownWorksNear(world: World, owner: number, x: number, z: number, r: number): boolean {
  const list = world.fieldworks;
  for (let i = 0; i < list.length; i++) {
    const f = list[i]!;
    if (f.owner === owner && f.state !== 'razed' && rectDist2(x, z, f) <= r * r) return true;
  }
  return false;
}

/** A building placed over own field works clears them away (the guards' works never block a build). */
export function clearWorksUnder(world: World, owner: number, x: number, z: number, hw: number, hd: number, rot: number): void {
  const list = world.fieldworks;
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i]!;
    if (f.owner !== owner || f.state === 'razed') continue;
    if (rectsOverlap(x, z, hw, hd, rot, f.x, f.z, f.w * 0.5, f.d * 0.5, f.rot, 0)) dropFieldwork(world, f.id);
  }
}
