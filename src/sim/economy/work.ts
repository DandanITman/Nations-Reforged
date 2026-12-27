import { gatherLimit } from '../../data/buildings';
import { harvest, program } from '../nations/projects';
// Civil units at work (docs/TECH.md section 22.2): jobs and their bookkeeping, work spots around a
// building's footprint, walking there and working (gathering, building, repairing). A worker that
// stands at its spot holds still with action 'none'; render reads squad.job and civilPhase.
// Builders of a wall ring move on to the nearest unfinished piece of the same ring (TECH 31);
// merchants on rare sites live in rares.ts. Woodcutters chop at standing trees near their camp
// (trees.ts) and miners stand round their mine's deposit (play-test round 5), not at the building.

import { DIFFICULTY } from '../../data/ai';
import { forward } from '../../core/math';
import { BUILDINGS, type BuildingDef } from '../../data/buildings';
import { CAPTURE, WALL_WORK_SCALE } from '../../data/forts';
import { GOLD } from '../../data/objectives';
import { GATHER_RATE } from '../../data/resources';
import { WONDER_CREW } from '../../data/wonders';
import { hallRepairLock } from '../capture/hall';
import { mineDepositAt } from '../cities/placement';
import { cityfortSite } from '../cities/urban';
import { buildingFire, douseFire } from '../combat/torches';
import { nileFood } from '../nations/egypt';
import { graze } from '../nations/pasture';
import { isHeavy } from '../nav/heavy';
import { inundationFoodMul, keepRepairMul } from '../signature/state';
import { leadOf } from '../units/formation';
import { motionOf } from '../units/motion';
import { orderStop } from '../units/orders';
import { noteRepair, repairHoldLeft } from '../structures';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { districtSpeed } from './urban';
import { buildTimeOf, finishBuilding, siteDamage, siteIntegrity } from './construction';
import { pushWagon } from './attrition';
import { lineMulOf } from './fx';
import { civOf, peekEcon, PHASE_IDLE, PHASE_WALK, PHASE_WORK, RES_INDEX, type BuildingWork, type CivState, type EconState } from './state';
import { idleMerchant, releaseRare, stepMerchant } from './rares';
import { stepScholar } from './scholars';
import { activeOffice } from './examinations';
import { easternWorkMul } from '../nations/easternRules';
import { stepCaravan, freeRoute } from './trade';
import { chopTree, dropTree, markBare, pickTree, takeTree, TREE, treesOf, TREE_STANDING } from './trees';
import {
  AVOID_TIME,
  BUILDER_SECONDS,
  BUILDERS_MAX,
  BUILDERS_MIN,
  CHAIN_SHARE,
  HOME_NEAR,
  MANUAL_HOLD,
  MIN_SPOTS,
  PATH_RETRY,
  PATH_TRIES,
  REPAIR_RATE,
  SPOT_MARGIN,
  WORK_R,
} from './tuning';

/** Low-discrepancy step around a footprint, so the first spots spread out. */
const GOLDEN = 0.6180339887;
// Farm field (play-test round 11: a farmer stood inside the farm hut). Spots lie between the crop rows,
// in the farm's local frame (x right, z front), clear of the hut corner (render/buildings/kit/works.ts:
// x below FARM_HUT_X, z above FARM_HUT_Z, here with a margin), the fences and Egypt's canal and shaduf.
/** Hut corner kept clear: local x below this and z above FIELD_HUT_Z. */
const FIELD_HUT_X = -1.5;
const FIELD_HUT_Z = 2.0;
/** Row lanes run along local x from FIELD_X0 (FIELD_HUT_X beside the hut) to FIELD_X1. */
const FIELD_X0 = -5.4;
const FIELD_X1 = 3.6;
/** Lanes lie between the crop rows (works.ts ROW_STEP 0.92 from z -6.0) within +-FIELD_Z. */
const FIELD_ROW0 = -5.54;
const FIELD_ROW_STEP = 0.92;
const FIELD_Z = 5.5;
/** Stops along a lane; a farmer hoes at one for TEND_PERIOD seconds, then walks on to the next (up and back). */
export const TEND_STOPS = 4;
export const TEND_PERIOD = 8;
const tmp = { x: 0, z: 0 };
const goal = { x: 0, z: 0 };
const focus = { x: 0, z: 0 };
/** Miners stand this far outside their deposit's outcrop (m). */
const ORE_STAND = 0.7;
/** Woodcutters and miners count as at their spot within this distance of it (m). */
const AIM_NEAR = 0.9;

/** Builders the governor sends to one site of `def`. */
export const builderCap = (def: BuildingDef): number => buildersFor(def.buildTime);

/**
 * Builders the governor sends to the placed building `b` (a wall piece by its own build time; a
 * wonder takes a full WONDER_CREW, GDD 13.2).
 */
export function builderCapFor(b: Building): number {
  if (cityfortSite(b)) return 0;
  if (b.type === 'wonder') return WONDER_CREW;
  // Shorter construction times should not cut the crews on heavy gates and towers.
  const wall = b.fort && b.fort.greatWall === undefined && BUILDINGS[b.type].kind === 'piece';
  return buildersFor(buildTimeOf(b) / (wall ? WALL_WORK_SCALE : 1));
}

const buildersFor = (buildTime: number): number =>
  Math.min(BUILDERS_MAX, Math.max(BUILDERS_MIN, Math.round(buildTime / BUILDER_SECONDS)));

/** True when `sq` can gather at the finished building `b` (citizens in the field, scholars study). */
export function canGather(sq: Squad, b: Building): boolean {
  const g = b.service==='in_sun' && b.type==='temple' ? 'knowledge' : BUILDINGS[b.type].gathers;
  if (g === null || b.state !== 'done' || b.resource === null) return false;
  return sq.type.role === 'scholar' ? g === 'knowledge' : sq.type.role === 'citizen' && g !== 'knowledge';
}

/**
 * A building needs builders: an unfinished site, or a damaged finished building (repair). Never a
 * siege camp: its general's men pitch it (sim/camps) and it is not repaired.
 */
export const needsBuilders = (b: Building): boolean =>
  b.type !== 'siege_camp' && !cityfortSite(b) && (b.state === 'site' || (b.state === 'done' && b.integrity < b.maxIntegrity));

/**
 * A finished building still on fire (play-test round 15): its builders stay to beat the fire out even
 * once its integrity is whole, so a repaired building ends whole and not burning.
 */
const stillBurning = (world: World, b: Building): boolean => b.type !== 'siege_camp' && b.state === 'done' && buildingFire(world, b) > 0;

/** Work spot bookkeeping of a building (created on first use). */
export function workOf(st: EconState, b: Building): BuildingWork {
  let w = st.work.get(b.id);
  if (w === undefined) {
    const n = Math.max(gatherLimit(b), MIN_SPOTS, b.type === 'wonder' ? WONDER_CREW : 0);
    w = { holder: new Int32Array(n).fill(-1), popWait: false };
    st.work.set(b.id, w);
  }
  return w;
}

/**
 * World position of spot `k` around `b`: on a ring just outside the footprint (on a farm, a stop on
 * its row lane in the field, fieldRaw), spread with a golden-ratio step, moved onto walkable ground
 * (for the building's owner: own gates are open).
 */
export function spotPosition(world: World, b: Building, k: number, out: { x: number; z: number }): void {
  spotRaw(b, k, out);
  onWalkable(world, b, out);
}

/** Move `out` onto walkable ground near it for `b`'s owner (left as it is when there is none). */
function onWalkable(world: World, b: Building, out: { x: number; z: number }): void {
  const x = out.x;
  const z = out.z;
  if (nearestFor(world, b.owner, x, z, 8, out)) return;
  out.x = x;
  out.z = z;
}

/**
 * Stop `n` of farm spot `k`'s row lane (world, onto walkable ground): where a farmer tends his field.
 * Builders of a farm work at stop k (see spotRaw); gatherers walk the stops in turn (tendStop).
 */
export function fieldStop(world: World, b: Building, k: number, n: number, out: { x: number; z: number }): void {
  fieldRaw(b, k, n, out);
  onWalkable(world, b, out);
}

/**
 * Which stop of his lane the farmer on spot `k` tends at sim time `t`: up the lane and back, a stop
 * every TEND_PERIOD seconds, spot by spot out of step (a pure function of time, nothing stored).
 */
export function tendStop(t: number, k: number): number {
  const loop = 2 * TEND_STOPS - 2;
  const i = (Math.floor(t / TEND_PERIOD) + k * 3) % loop;
  return i < TEND_STOPS ? i : loop - i;
}

/**
 * Stop `n` of farm spot `k` in the 14 m field model. Builders' work rails use the same positions.
 * Lanes spread over the field and snap between rows, clear of the hut.
 */
export function localFieldStop(k: number, n: number, out: { x: number; z: number }): void {
  let z = -FIELD_Z + 2 * FIELD_Z * ((k * GOLDEN + 0.2) % 1);
  z = FIELD_ROW0 + FIELD_ROW_STEP * Math.round((z - FIELD_ROW0) / FIELD_ROW_STEP);
  if (z > FIELD_Z) z -= FIELD_ROW_STEP;
  const x0 = z > FIELD_HUT_Z ? FIELD_HUT_X : FIELD_X0;
  const m = Math.max(0, Math.min(TEND_STOPS - 1, n));
  out.x = x0 + ((FIELD_X1 - x0) * (m + 0.5)) / TEND_STOPS;
  out.z = z;
}

function fieldRaw(b: Building, k: number, n: number, out: { x: number; z: number }): void {
  if (b.gardenSections) {
    // A pair tends two arcs in each planted third. Builders may use more than six spots.
    const section = Math.floor(k / 2) % b.gardenSections;
    const angle = (section + (n + .5) / TEND_STOPS) * 2 * Math.PI / 3;
    const radius = k % 2 ? 4.6 : 2.75;
    out.x = Math.cos(angle) * radius;
    out.z = Math.sin(angle) * radius;
  } else localFieldStop(k, n, out);
  const lx = out.x * (b.w / 14);
  const lz = out.z * (b.d / 14);
  const s = Math.sin(b.rot);
  const c = Math.cos(b.rot);
  out.x = b.x + lx * c + lz * s;
  out.z = b.z - lx * s + lz * c;
}

/** True when (x, z) lies on `b`'s footprint. */
function onFootprint(b: Building, x: number, z: number): boolean {
  const dx = x - b.x;
  const dz = z - b.z;
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  return Math.abs(dx * c - dz * s) <= b.w / 2 && Math.abs(dx * s + dz * c) <= b.d / 2;
}

/** Spot `k` around `b` before it is moved onto walkable ground (see spotPosition). */
function spotRaw(b: Building, k: number, out: { x: number; z: number }): void {
  if (b.type === 'farm') {
    fieldRaw(b, k, k % TEND_STOPS, out);
    return;
  }
  const m = SPOT_MARGIN;
  const hx = Math.max(0.5, b.w / 2 + m);
  const hz = Math.max(0.5, b.d / 2 + m);
  let t = ((k * GOLDEN + 0.125) % 1) * 4 * (hx + hz);
  let lx: number;
  let lz: number;
  if (t < 2 * hx) {
    lx = -hx + t;
    lz = -hz;
  } else if ((t -= 2 * hx) < 2 * hz) {
    lx = hx;
    lz = -hz + t;
  } else if ((t -= 2 * hz) < 2 * hx) {
    lx = hx - t;
    lz = hz;
  } else {
    t -= 2 * hx;
    lx = -hx;
    lz = hz - t;
  }
  const s = Math.sin(b.rot);
  const c = Math.cos(b.rot);
  out.x = b.x + lx * c + lz * s;
  out.z = b.z - lx * s + lz * c;
}

/** nearestWalkableInto for `owner`'s units (gates open to their owner only). */
export function nearestFor(world: World, owner: number, x: number, z: number, r: number, out: { x: number; z: number }): boolean {
  const nav = world.map.nav;
  const prev = nav.mover;
  nav.mover = owner;
  const ok = nav.nearestWalkableInto(x, z, r, out);
  nav.mover = prev;
  return ok;
}

/** Point just outside a building's front door (spawns, caravans, homecomings), walkable for its owner. */
export function doorOf(world: World, b: Building, extra: number, out: { x: number; z: number }): void {
  const f = forward(b.rot);
  const x = b.x + f.x * (b.d / 2 + extra);
  const z = b.z + f.z * (b.d / 2 + extra);
  if (!nearestFor(world, b.owner, x, z, 12, out)) {
    out.x = x;
    out.z = z;
  }
}

/**
 * Path the squad's anchor to (x, z), arriving facing `facing`. False when no path was found. Plans
 * as the squad's owner, so only own gates are open.
 */
export function walkTo(world: World, sq: Squad, x: number, z: number, facing: number): boolean {
  goal.x = x;
  goal.z = z;
  const nav = world.map.nav;
  const prev = nav.mover;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const path = nav.findPath(sq.anchor, goal);
  nav.mover = prev;
  nav.heavy = false;
  if (path === null || path.length === 0) return false;
  const end = path[path.length - 1]!;
  sq.path = path;
  sq.order = { kind: 'move', target: { x: end.x, z: end.z }, facing, frontage: null };
  sq.moving = true;
  motionOf(sq).settle = 0;
  return true;
}

function removeWorker(b: Building, id: number): void {
  const i = b.workers.indexOf(id);
  if (i >= 0) b.workers.splice(i, 1);
}

/** Last time each worker or caravan was seen on its way to where the player sent it. */
const walked = new WeakMap<Squad, number>();

/**
 * True while the governor leaves a civil unit the player moved alone: the whole way there, and MANUAL_HOLD s
 * after. (Counted from the order, one sent across the map was called back half way, play-test round 18.)
 */
export function handHeld(sq: Squad, time: number): boolean {
  if (time - Math.max(sq.manualAt, walked.get(sq) ?? -Infinity) >= MANUAL_HOLD) return false;
  if (sq.job === null && sq.order.kind === 'move') walked.set(sq, time);
  return true;
}

/** Drop what the economy holds for this unit (spot, worker entry, route) without touching sq.job. */
export function clearWork(world: World, st: EconState, sq: Squad, c: CivState): void {
  c.manualGather = false;
  if (c.building !== -1) {
    const w = st.work.get(c.building);
    if (w !== undefined && c.spot >= 0 && w.holder[c.spot] === sq.id) w.holder[c.spot] = -1;
    const b = world.getBuilding(c.building);
    if (b !== undefined) removeWorker(b, sq.id);
    else st.work.delete(c.building);
    c.building = -1;
    c.spot = -1;
  }
  const job = sq.job;
  if (job !== null && job.kind !== 'trade' && job.kind !== 'rare') {
    const b = world.getBuilding(job.building);
    if (b !== undefined) removeWorker(b, sq.id);
  }
  if (c.route !== -1) {
    freeRoute(world, c.route, sq.id);
    c.route = -1;
  }
  releaseRare(st, sq, c);
  releaseTree(world, c);
  c.deposit = -1;
  c.phase = PHASE_IDLE;
  c.tries = 0;
  c.repathT = 0;
}

/** A woodcutter lets go of his tree. */
function releaseTree(world: World, c: CivState): void {
  if (c.tree < 0) return;
  dropTree(treesOf(world), c.tree);
  c.tree = -1;
}

/**
 * Where gatherer `c` works at `b` from spot `k`, into c.sx and c.sz: round the outcrop of a mine's
 * deposit (spread with the golden-ratio step, the first spots on the mine's side), else the spot at
 * the building. Woodcutters start at the camp spot; stepWorker sends them to a tree. A farmer goes to
 * the stop of his lane he tends now (tendStop).
 */
function gatherSpot(world: World, sq: Squad, c: CivState, b: Building, k: number): void {
  c.deposit = -1;
  if (b.type === 'farm' && sq.job?.kind === 'gather') {
    fieldStop(world, b, k, tendStop(world.time, k), tmp);
    c.sx = tmp.x;
    c.sz = tmp.z;
    return;
  }
  if (b.type === 'mine' && sq.job?.kind === 'gather') {
    const d = mineDepositAt(world.map, b.x, b.z);
    if (d !== null) {
      c.deposit = world.map.deposits.indexOf(d);
      const a = Math.atan2(b.x - d.x, b.z - d.z) + (((k * GOLDEN + 0.5) % 1) - 0.5) * 2 * Math.PI;
      const r = d.radius + ORE_STAND;
      const x = d.x + Math.sin(a) * r;
      const z = d.z + Math.cos(a) * r;
      if (!nearestFor(world, sq.owner, x, z, 4, tmp)) {
        tmp.x = x;
        tmp.z = z;
      }
      c.sx = tmp.x;
      c.sz = tmp.z;
      return;
    }
  }
  spotPosition(world, b, k, tmp);
  c.sx = tmp.x;
  c.sz = tmp.z;
}

/** The point a worker faces at work, into `focus`: his tree, his mine's deposit, else the building. */
function focusOf(world: World, c: CivState, b: Building): void {
  if (c.tree >= 0) {
    const t = world.map.trees[c.tree]!;
    focus.x = t.x;
    focus.z = t.z;
    return;
  }
  const d = c.deposit >= 0 ? world.map.deposits[c.deposit] : undefined;
  focus.x = d !== undefined ? d.x : b.x;
  focus.z = d !== undefined ? d.z : b.z;
}

/**
 * A woodcutter's tree (play-test round 5): keep a standing one, else take the best free one in reach
 * of camp `b` and stand beside its trunk on the side he comes from. False while none is in reach: he
 * waits at his camp spot and looks again every TREE.retry seconds.
 */
function woodTree(world: World, sq: Squad, c: CivState, b: Building, x: number, z: number): boolean {
  const ts = treesOf(world);
  if (c.tree >= 0 && c.tree < ts.n && ts.stage[c.tree] === TREE_STANDING) return true;
  if (c.tree >= 0) {
    // Felled (by him or a mate): on to the next one at once.
    releaseTree(world, c);
    c.treeAt = -Infinity;
  }
  if (world.time < c.treeAt) return false;
  const i = pickTree(ts, b, x, z, c.treeSkip);
  c.treeSkip = -1;
  markBare(ts, b, i < 0);
  if (i < 0) {
    c.treeAt = world.time + TREE.retry;
    if (c.bareSince < 0) c.bareSince = world.time;
    // Back to the camp spot to wait.
    spotPosition(world, b, c.spot, tmp);
    if (Math.abs(tmp.x - c.sx) + Math.abs(tmp.z - c.sz) > 0.01) {
      c.sx = tmp.x;
      c.sz = tmp.z;
      c.fresh = true;
      c.tries = 0;
    }
    return false;
  }
  takeTree(ts, i);
  c.tree = i;
  c.bareSince = -1;
  treeStand(world, sq, i, x, z);
  c.sx = tmp.x;
  c.sz = tmp.z;
  c.fresh = true;
  c.tries = 0;
  c.repathT = 0;
  c.phase = PHASE_WALK;
  return true;
}

/** Where a woodcutter coming from (x, z) stands to chop tree `i`, into `tmp`. */
function treeStand(world: World, sq: Squad, i: number, x: number, z: number): void {
  const t = world.map.trees[i]!;
  let dx = x - t.x;
  let dz = z - t.z;
  const l = Math.hypot(dx, dz);
  if (l < 1e-3) {
    dx = 0;
    dz = 1;
  } else {
    dx /= l;
    dz /= l;
  }
  const px = t.x + dx * TREE.stand;
  const pz = t.z + dz * TREE.stand;
  if (!nearestFor(world, sq.owner, px, pz, 4, tmp)) {
    tmp.x = px;
    tmp.z = pz;
  }
}

/**
 * Take a work spot at `b` and work out where it is: the first free spot, or for a wall piece the
 * free spot nearest the unit (a builder moving along its ring stays on its side of the wall).
 */
function claim(world: World, st: EconState, sq: Squad, c: CivState, b: Building): void {
  const w = workOf(st, b);
  const h = w.holder;
  let k = -1;
  for (let i = 0; i < h.length; i++) {
    if (h[i] === sq.id) {
      k = i;
      break;
    }
  }
  if (k < 0) {
    const lead = b.fort !== null ? leadOf(sq) : undefined;
    let bestD = Infinity;
    for (let i = 0; i < h.length; i++) {
      if (h[i] !== -1) continue;
      if (lead === undefined) {
        k = i;
        break;
      }
      spotRaw(b, i, tmp);
      const d = (tmp.x - lead.pos.x) ** 2 + (tmp.z - lead.pos.z) ** 2;
      if (d < bestD) {
        bestD = d;
        k = i;
      }
    }
    if (k >= 0) h[k] = sq.id;
  }
  // More workers than spots (a big manual crew): share one.
  if (k < 0) k = sq.id % h.length;
  c.building = b.id;
  c.spot = k;
  gatherSpot(world, sq, c, b, k);
  c.phase = PHASE_WALK;
  c.tries = 0;
  c.repathT = 0;
  c.fresh = true;
}

/** Give a civil unit a job at `b` (any old job is released first). Ends the squad's order queue. */
export function assignJob(world: World, st: EconState, sq: Squad, b: Building, kind: 'gather' | 'build'): void {
  if (cityfortSite(b)) return;
  const c = civOf(st, sq);
  clearWork(world, st, sq, c);
  sq.queue.length = 0;
  sq.job = { kind, building: b.id };
  b.workers.push(sq.id);
  claim(world, st, sq, c, b);
}

/**
 * End a civil unit's job. `home`: walk back to the nearest own Town Hall (its building is gone).
 * A Shift-queued job (Squad.jobQueue) starts instead when one is still valid.
 */
export function endJob(world: World, st: EconState, sq: Squad, home: boolean): void {
  const c = civOf(st, sq);
  clearWork(world, st, sq, c);
  sq.job = null;
  if (sq.jobQueue.length > 0 && nextQueuedJob(world, st, sq)) return;
  if (home) walkHome(world, sq);
}

/**
 * Start the next Shift-queued job (play-test round 1): drop queued buildings that are gone, not the
 * unit's own, or have no work or no room for it, then build there (a site or a repair) or gather
 * there. False when the queue ran out.
 */
export function nextQueuedJob(world: World, st: EconState, sq: Squad): boolean {
  const q = sq.jobQueue;
  while (q.length > 0) {
    const b = world.getBuilding(q.shift()!);
    if (b === undefined || b.owner !== sq.owner || b.state === 'razed' || sq.retreating) continue;
    if (sq.type.role === 'citizen' && needsBuilders(b)) {
      if (countJobs(world, b, 'build') >= workOf(st, b).holder.length || hallRepairLock(world, b) > 0) continue;
      assignJob(world, st, sq, b, 'build');
      return true;
    }
    if (canGather(sq, b) && countJobs(world, b, 'gather') < gatherLimit(b)) {
      assignJob(world, st, sq, b, 'gather');
      civOf(st, sq).manualGather = true;
      return true;
    }
  }
  return false;
}

/** Walk to the door of the owner's nearest Town Hall, if it is not close already. */
export function walkHome(world: World, sq: Squad): void {
  const lead = leadOf(sq);
  if (lead === undefined || sq.retreating) return;
  let best: Building | undefined;
  let bestD = Infinity;
  for (const city of world.cities) {
    if (city.owner !== sq.owner || city.ruined) continue;
    const th = world.getBuilding(city.townHall);
    if (th === undefined || th.state !== 'done') continue;
    const d = (th.x - lead.pos.x) ** 2 + (th.z - lead.pos.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = th;
    }
  }
  if (best === undefined) return;
  doorOf(world, best, 3, tmp);
  if ((tmp.x - lead.pos.x) ** 2 + (tmp.z - lead.pos.z) ** 2 < HOME_NEAR * HOME_NEAR) return;
  walkTo(world, sq, tmp.x, tmp.z, best.rot);
}

/** Workers at `b` with a job of `kind`. */
export function countJobs(world: World, b: Building, kind: 'gather' | 'build'): number {
  let n = 0;
  for (const id of b.workers) {
    const sq = world.getSquad(id);
    if (sq !== undefined && !sq.destroyed && sq.job !== null && sq.job.kind === kind) n++;
  }
  return n;
}

/**
 * A builder's building is finished or repaired: on a gather building it stays as a gatherer while
 * there is room; on a wall piece it moves on to the nearest unfinished piece of the same ring
 * (TECH 31); otherwise it goes idle (the governor finds it new work). A Shift-queued job comes first.
 */
export function builderDone(world: World, st: EconState, sq: Squad, b: Building): void {
  // A Shift-queued job wins over staying on (TECH 32).
  if (sq.jobQueue.length > 0 && nextQueuedJob(world, st, sq)) return;
  if (canGather(sq, b) && countJobs(world, b, 'gather') < gatherLimit(b)) {
    sq.job = { kind: 'gather', building: b.id };
    return;
  }
  const next = b.fort !== null && sq.type.role === 'citizen' ? nextPiece(world, st, sq, b) : undefined;
  if (next !== undefined) {
    assignJob(world, st, sq, next, 'build');
    return;
  }
  endJob(world, st, sq, false);
}

/**
 * The unfinished piece of `done`'s ring (same owner) nearest the builder that still has room for
 * one more builder; each builder already there counts CHAIN_SHARE meters farther, and a piece its
 * builders would finish before this one could walk there is skipped. Undefined when none is left.
 */
function nextPiece(world: World, st: EconState, sq: Squad, done: Building): Building | undefined {
  const ring = done.fort!.ring;
  const lead = leadOf(sq);
  const x = lead?.pos.x ?? done.x;
  const z = lead?.pos.z ?? done.z;
  const c = st.civ.get(sq);
  const avoid = c !== undefined && world.time < c.avoidUntil ? c.avoid : -1;
  const speed = Math.max(0.1, sq.type.runSpeed);
  let best: Building | undefined;
  let bestScore = Infinity;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state !== 'site' || b.fort === null || b.fort.ring !== ring || b.owner !== sq.owner || b.id === done.id || b.id === avoid) continue;
    const jobs = countJobs(world, b, 'build');
    if (jobs >= builderCapFor(b)) continue;
    const d = Math.sqrt((b.x - x) ** 2 + (b.z - z) ** 2);
    if (jobs > 0 && d / speed >= (buildTimeOf(b) - b.progress) / jobs) continue;
    const score = d + jobs * CHAIN_SHARE;
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

/** A destroyed civil unit lets go of its spot, worker entry and route. */
export function dropDead(world: World, st: EconState, sq: Squad): void {
  if (sq.type.role === 'military') return;
  const c = st.civ.get(sq);
  if (c !== undefined) clearWork(world, st, sq, c);
  else if (sq.job !== null && sq.job.kind !== 'trade' && sq.job.kind !== 'rare') {
    const b = world.getBuilding(sq.job.building);
    if (b !== undefined) removeWorker(b, sq.id);
  }
  sq.job = null;
}

/**
 * Every squad, once per tick: count population, note supply wagons, and run civil units' jobs.
 * Destroyed civil units let go of their spots and routes here (they leave world.squads after
 * this tick).
 */
export function stepSquads(world: World, st: EconState, dt: number): void {
  const players = st.players;
  for (let p = 0; p < players.length; p++) {
    players[p]!.pop = 0;
    players[p]!.wagonCount = 0;
    players[p]!.rareHeld = 0;
  }
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const pe = players[sq.owner];
    if (pe === undefined) continue;
    const role = sq.type.role;
    if (sq.destroyed) {
      dropDead(world, st, sq);
      continue;
    }
    pe.pop += sq.levyPop ?? sq.type.pop;
    if (role === 'military') continue;
    if (role === 'supply') pushWagon(pe, sq);
    const job = sq.job;
    if (job === null) {
      // No job: nothing to queue behind (a move or the bell took it off its job).
      if (sq.jobQueue.length > 0) sq.jobQueue.length = 0;
      const c = st.civ.get(sq);
      if (c !== undefined && (c.building !== -1 || c.route !== -1 || c.rare !== -1 || c.phase !== PHASE_IDLE)) clearWork(world, st, sq, c);
      if (role === 'merchant') idleMerchant(world, st, sq);
      continue;
    }
    const c = civOf(st, sq);
    if (job.kind === 'trade') stepCaravan(world, st, sq, c, job.route, dt);
    else if (job.kind === 'rare') stepMerchant(world, st, sq, c, job.site, dt);
    else stepWorker(world, st, sq, c, dt);
  }
  for (let p = 0; p < players.length; p++) world.playerStates[p]!.pop = players[p]!.pop;
}

function stepWorker(world: World, st: EconState, sq: Squad, c: CivState, dt: number): void {
  const job = sq.job as { kind: 'gather' | 'build'; building: number };
  const b = world.getBuilding(job.building);
  if (b === undefined || b.owner !== sq.owner || b.state === 'razed') {
    // The building is gone (razed or captured): flee home.
    endJob(world, st, sq, true);
    return;
  }
  if (cityfortSite(b)) {
    endJob(world, st, sq, false);
    return;
  }
  if (c.building !== b.id) {
    // The job was set elsewhere: take a spot and register as a worker.
    clearWork(world, st, sq, c);
    if (!b.workers.includes(sq.id)) b.workers.push(sq.id);
    claim(world, st, sq, c, b);
  }
  if (job.kind === 'gather') {
    if (b.state === 'site' && sq.type.role === 'citizen') {
      sq.job = { kind: 'build', building: b.id };
    } else if (!canGather(sq, b)) {
      endJob(world, st, sq, false);
      return;
    }
  } else if (!(needsBuilders(b) || stillBurning(world, b)) || sq.type.role !== 'citizen' || hallRepairLock(world, b) > 0) {
    // Done here: it gathers at this building, moves on to the next piece of a ring, or goes idle.
    builderDone(world, st, sq, b);
    const next = sq.job as Squad['job'];
    if (next === null || next.kind !== 'gather' || next.building !== b.id) return;
  }
  // Scholars walk round their city and shelter at home in trouble (scholars.ts, play-test round 6).
  if (sq.type.role === 'scholar' && job.kind === 'gather') {
    stepScholar(world, st, sq, c, b, dt);
    return;
  }

  const lead = leadOf(sq);
  if (lead === undefined) return;
  // Retreating and fighting units belong to combat for now.
  if (sq.retreating || sq.engaged) {
    c.phase = PHASE_WALK;
    return;
  }
  // Woodcutters work at a tree, not at the camp; with none in reach they wait at the camp.
  const wood = job.kind === 'gather' && b.type === 'woodcutter';
  const waiting = wood && !woodTree(world, sq, c, b, lead.pos.x, lead.pos.z);
  if (waiting && c.bareSince >= 0 && world.time - c.bareSince >= TREE.giveUp && world.player(sq.owner).governor !== 'off') {
    // No tree for a while: the governor finds him other work (and leaves this camp alone a while).
    c.bareSince = -1;
    c.avoid = b.id;
    c.avoidUntil = world.time + AVOID_TIME;
    endJob(world, st, sq, false);
    return;
  }
  if (job.kind === 'gather' && b.type === 'mine' && c.deposit < 0 && mineDepositAt(world.map, b.x, b.z) !== null) {
    // Became a miner here (a builder staying on): to the deposit.
    gatherSpot(world, sq, c, b, c.spot);
    c.fresh = true;
  }
  focusOf(world, c, b);
  if (job.kind === 'gather' && b.type === 'farm' && c.phase === PHASE_WORK && !c.fresh && onFootprint(b, lead.pos.x, lead.pos.z)) {
    // At work in his field (play-test round 11): he tends it stop by stop along his row lane, and the
    // field yields all the while (walking his own rows is farm work, so food is as when he stood still).
    tendField(world, st, sq, c, b, lead.pos.x, lead.pos.z, dt);
    doWork(world, st, sq, c, b, dt);
    return;
  }
  const dx = lead.pos.x - c.sx;
  const dz = lead.pos.z - c.sz;
  // At a tree or a deposit a worker must stand close to his spot (he works it from there).
  const nearR = c.tree >= 0 || c.deposit >= 0 ? AIM_NEAR : WORK_R;
  const near = dx * dx + dz * dz <= nearR * nearR;
  if (c.fresh) {
    // A new job: drop whatever the unit was walking to (a rally point, an old job).
    if (near) {
      c.fresh = false;
      if (sq.path.length > 0 || sq.order.kind === 'move') orderStop(sq);
    } else {
      if (st.pathBudget <= 0) return;
      st.pathBudget--;
      c.fresh = false;
      c.tries = 1;
      c.repathT = PATH_RETRY;
      walkTo(world, sq, c.sx, c.sz, Math.atan2(focus.x - c.sx, focus.z - c.sz));
      return;
    }
  }
  const travelling = sq.path.length > 0 || sq.order.kind === 'move';
  if (!travelling && near && waiting) {
    // No tree in reach: stand at the camp, not working.
    c.phase = PHASE_IDLE;
    c.tries = 0;
    return;
  }
  if (!travelling && near) {
    if (c.phase !== PHASE_WORK) {
      // At work: face the building (a woodcutter his tree, a miner the deposit) and stand still;
      // render plays the work clip from squad.job.
      c.phase = PHASE_WORK;
      c.tries = 0;
      sq.facing = Math.atan2(focus.x - c.sx, focus.z - c.sz);
      if (lead.action !== 'knockdown' && lead.action !== 'hit') {
        lead.action = 'none';
        lead.actionDur = 0;
      }
    }
    doWork(world, st, sq, c, b, dt);
    return;
  }
  c.phase = PHASE_WALK;
  if (travelling || sq.moving) return;
  c.repathT -= dt;
  if (c.repathT > 0 || st.pathBudget <= 0) return;
  if (c.tries >= PATH_TRIES && c.tree >= 0) {
    // Cannot reach this tree: try another.
    c.treeSkip = c.tree;
    releaseTree(world, c);
    c.treeAt = -Infinity;
    c.tries = 0;
    return;
  }
  if (c.tries >= PATH_TRIES) {
    // Cannot reach the spot: leave this building alone for a while.
    c.avoid = b.id;
    c.avoidUntil = world.time + AVOID_TIME;
    endJob(world, st, sq, false);
    return;
  }
  st.pathBudget--;
  c.tries++;
  c.repathT = PATH_RETRY;
  // The ground may have changed since the spot was worked out (a new building next to it).
  if (c.tree >= 0) {
    treeStand(world, sq, c.tree, lead.pos.x, lead.pos.z);
    c.sx = tmp.x;
    c.sz = tmp.z;
  } else if (!waiting) {
    gatherSpot(world, sq, c, b, c.spot);
  } else {
    spotPosition(world, b, c.spot, tmp);
    c.sx = tmp.x;
    c.sz = tmp.z;
  }
  focusOf(world, c, b);
  walkTo(world, sq, c.sx, c.sz, Math.atan2(focus.x - c.sx, focus.z - c.sz));
}

/**
 * A farmer at work in his field, standing at (x, z): when his stop moves on (tendStop) he walks along
 * the row to it, arriving faced the way he walked; at his stop he hoes. A stop he cannot reach in
 * PATH_TRIES tries he works from where he stands until the next one.
 */
function tendField(world: World, st: EconState, sq: Squad, c: CivState, b: Building, x: number, z: number, dt: number): void {
  fieldStop(world, b, c.spot, tendStop(world.time, c.spot), tmp);
  if (Math.abs(tmp.x - c.sx) + Math.abs(tmp.z - c.sz) > 0.01) {
    c.sx = tmp.x;
    c.sz = tmp.z;
    c.tries = 0;
    c.repathT = 0;
  }
  if (sq.path.length > 0 || sq.order.kind === 'move' || sq.moving) return;
  const dx = c.sx - x;
  const dz = c.sz - z;
  if (dx * dx + dz * dz <= AIM_NEAR * AIM_NEAR || c.tries >= PATH_TRIES) return;
  c.repathT -= dt;
  if (c.repathT > 0 || st.pathBudget <= 0) return;
  st.pathBudget--;
  c.tries++;
  c.repathT = PATH_RETRY;
  walkTo(world, sq, c.sx, c.sz, Math.atan2(dx, dz));
}

/**
 * One tick of work at the spot: gather into the owner's pending income (x CAPTURE.unrestOutput
 * while the building's city is in unrest after a capture; a mine on gold gives wealth at
 * GOLD.wealthMul; relics raise food and timber, Spices food; the gather upgrade lines raise all a
 * camp, mine or farm gives), or build and repair.
 */
export function doWork(world: World, st: EconState, sq: Squad, c: CivState, b: Building, dt: number): void {
  if (sq.job!.kind === 'gather') {
    // Farmers already on the field can put out the crop fire without a new order.
    if (b.type === 'farm' && douseFire(world, b, dt, true)) return;
    const r = b.resource!;
    const pe = st.players[sq.owner]!;
    let rate = GATHER_RATE[r] * (sq.type.role === 'scholar' ? pe.fx.scholarMul : 1);
    if (r === 'wealth' && b.type === 'mine') rate *= GOLD.wealthMul;
    // Play-test round 10b: Egypt's Nile Inundation doubles farms near water (sim/signature).
    else if (r === 'food') rate *= pe.bonus.gather * pe.rare.foodGather * pe.fx.gatherMul * inundationFoodMul(world, sq.owner, b) * nileFood(world, sq.owner, b);
    else if (r === 'timber') rate *= pe.bonus.gather * pe.fx.gatherMul;
    else if (r === 'stone' || r === 'metal') rate *= pe.fx.mineMul;
    if (r === 'food' && b.type === 'farm') {
      if (sq.type.nation === 'mongols') rate *= graze(world,b,dt);
      if (sq.type.nation === 'inca') rate *= 1.12;
      if (sq.type.nation === 'chinese' && activeOffice(world, b) === 'agriculture') rate *= 1.2;
    }
    if (r === 'timber' && sq.type.nation === 'haudenosaunee') rate *= 1.15;
    rate *= lineMulOf(pe.fx, b.type) * easternWorkMul(world, b, false);
    // AIs gather by difficulty: Expert a little faster (GDD 14; the lobby says so), Easy and Normal slower (play-test round 11).
    const info = world.players[sq.owner];
    if (info !== undefined && !info.isHuman && info.difficulty !== undefined) rate *= DIFFICULTY[info.difficulty].gatherMul;
    const city = world.getCity(b.city);
    if (city !== undefined && world.time < city.unrestUntil) rate *= CAPTURE.unrestOutput;
    // A woodcutter's timber comes out of his tree (the last cut fells it).
    if (b.type === 'woodcutter' && (b.practice === 'maple' || b.practice === 'basket')) {
      if (c.tree < 0) return;
      // Both outputs come from the same living tree. Prorate the last cut when it runs out.
      const cut = chopTree(world, treesOf(world), c.tree, rate * dt * .2);
      pe.pending[RES_INDEX.timber] += cut;
      const maple = b.practice === 'maple';
      pe.pending[maple ? RES_INDEX.food : RES_INDEX.wealth] += cut * (maple ? .82 : .47) / .2;
      return;
    }
    const got = c.tree >= 0 ? chopTree(world, treesOf(world), c.tree, rate * dt)
      : b.type === 'farm' ? harvest(world, b, rate * dt) : rate * dt;
    pe.pending[RES_INDEX[r]] += got;
    if (r === 'knowledge' && activeOffice(world, b) === 'treasury') pe.pending[RES_INDEX.wealth] += got * 0.5;
    return;
  }
  // Builders beat out a fire first, even while repairs must wait (torches, play-test round 2).
  douseFire(world, b, dt);
  if (b.state === 'site') {
    // Integrity rises with progress; hits the site took (siege) stay off it.
    const lost = siteDamage(b);
    const engineering = sq.type.nation === 'chinese' && activeOffice(world, b) === 'works' ? 1.25 : 1;
    const labor = sq.type.nation === 'inca' && program(world, sq.owner, 'mita', b.city) ? 1.7
      : sq.type.nation === 'kievan_rus' && b.type === 'farm' ? 2 : 1;
    b.progress += dt * buildMulOf(st, sq.owner) * districtSpeed(world, b, 'build') * labor * engineering * easternWorkMul(world, b, true);
    const fresh = siteIntegrity(b);
    b.integrity = lost > 0 ? Math.max(1, fresh - lost) : fresh;
    if (b.progress >= buildTimeOf(b)) finishBuilding(world, st, b);
    return;
  }
  // Under fire, repairers wait (TECH 23.2): a siege must be able to bring a structure down. Round 15:
  // a torch holds them off only a short while and the fire's own burn not at all (structures.ts).
  // A broken Town Hall is not repaired until its lock is over (play-test round 2).
  if (repairHoldLeft(world, b) > 0 || hallRepairLock(world, b) > 0) return;
  // Play-test round 10b: England's Royal Keep repairs its city's defences faster (sim/signature).
  b.integrity = Math.min(b.maxIntegrity, b.integrity + REPAIR_RATE * dt * buildMulOf(st, sq.owner) * keepRepairMul(world, b));
  noteRepair(world, b);
}

/** Build and repair speed of a player's citizens (Architecture). */
const buildMulOf = (st: EconState, owner: number): number => st.players[owner]?.fx.buildMul ?? 1;

/** What a civil unit is doing about its job: idle, walking to work, or working (for render and UI). */
export function phaseOf(st: EconState, sq: Squad): 'idle' | 'walking' | 'working' {
  if (sq.job === null) return 'idle';
  const c = st.civ.get(sq);
  return c === undefined || c.phase === PHASE_WALK ? 'walking' : c.phase === PHASE_WORK ? 'working' : 'idle';
}

/** A woodcutter works within this distance (m) of his tree's trunk, a miner within this of his deposit's outcrop. */
export const AIM_REACH = 3.5;

/**
 * Where a gatherer aims his blows (render and audio, play-test round 5): 1 with the point in `out`
 * (his tree's trunk, or the centre of his mine's deposit) and out.r the distance from it he works
 * within; 0 for a woodcutter with no tree (he waits, not working); -1 when the economy has nothing
 * to say (the rule at the building applies). Reads the economy state without creating it.
 */
export function workAimOf(world: World, sq: Squad, out: { x: number; z: number; r: number }): number {
  const job = sq.job;
  if (job === null || job.kind !== 'gather') return -1;
  const c = peekEcon(world)?.civ.get(sq);
  if (c === undefined || c.building !== job.building) return -1;
  if (c.tree >= 0) {
    const t = world.map.trees[c.tree];
    if (t === undefined) return -1;
    out.x = t.x;
    out.z = t.z;
    out.r = AIM_REACH;
    return 1;
  }
  const d = c.deposit >= 0 ? world.map.deposits[c.deposit] : undefined;
  if (d !== undefined) {
    out.x = d.x;
    out.z = d.z;
    out.r = d.radius + AIM_REACH;
    return 1;
  }
  return world.getBuilding(job.building)?.type === 'woodcutter' ? 0 : -1;
}
