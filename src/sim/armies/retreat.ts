// Retreat (GDD 10.3, docs/TECH.md section 32): the player's Retreat button for an army or for selected
// squads. Each squad runs to the nearest own city at its own run speed. While it runs, Squad.retreating
// is true: it takes no orders, does not fight back and takes RETREAT.damage of the damage (combat's
// takenShare()). Several squads gather in a block of slots around the city square, all inside the
// city core (economy/cityHeal.ts cityCoreAt), so they can rest and heal there. A squad is there once
// it is inside the core and near the end of its run or stopped.
// A city lost on the way sends it to the next nearest own city; with none left, or a city it cannot
// reach, it stops and holds. The run state lives beside the squad in a WeakMap and rebuilds itself.

import { RETREAT } from '../../data/armies';
import { releaseCombat } from '../combat';
import { cityCoreAt } from '../economy/cityHeal';
import { mustStand } from '../heroes/buffs';
import { CITY_HEAL_RADIUS } from '../economy/tuning';
import type { Vec2 } from '../../core/math';
import type { Army, City, Squad } from '../types';
import { aliveCount, frontageOf, GROUP_GAP, rankCount, SPACING } from '../units/formation';
import { moveSquadTo, orderStop } from '../units/orders';
import type { World } from '../World';
import { cityInfo } from './cityinfo';
import { joinsArmies } from './members';
import { armiesOf, clearRec, recOf } from './state';

/** Progress smaller than this does not count (m). */
const PROGRESS = 3;

interface Run {
  /** City the squad runs to. */
  city: number;
  /** Where its current run ends. */
  gx: number;
  gz: number;
  /** Nearest it came to (gx, gz) and when. */
  best: number;
  bestAt: number;
  /** Runs planned again so far. */
  replans: number;
  /** Plan a run on the next tick that has search budget left. */
  pending: boolean;
}

const runs = new WeakMap<Squad, Run>();

/**
 * True when the squad may start a retreat: a living military, supply or priest squad
 * (priests march in armies and run with them), not sheltered, not already retreating, and not standing
 * with Theodora (heroes/cries.ts).
 */
export function canRetreat(sq: Squad): boolean {
  if (sq.destroyed || sq.retreating || sq.garrison >= 0 || mustStand(sq)) return false;
  if (!joinsArmies(sq)) return false;
  for (let i = 0; i < sq.soldiers.length; i++) if (sq.soldiers[i]!.alive) return true;
  return false;
}

/** The own city that still stands nearest to (x, z) in a straight line, or null. */
export function nearestOwnCity(world: World, owner: number, x: number, z: number): City | null {
  let best: City | null = null;
  let bestD = Infinity;
  const list = world.cities;
  for (let i = 0; i < list.length; i++) {
    const city = list[i]!;
    if (city.owner !== owner || city.ruined) continue;
    const d = Math.hypot(city.x - x, city.z - z);
    if (d < bestD) {
      bestD = d;
      best = city;
    }
  }
  return best;
}

/** City id the squad is retreating to, or -1. */
export function retreatCity(sq: Squad): number {
  if (!sq.retreating) return -1;
  const r = runs.get(sq);
  return r !== undefined ? r.city : -1;
}

const one: Squad[] = [];
const snap: Vec2 = { x: 0, z: 0 };

/** Files for a gathering squad: about square, never wider than it stands now. */
function gatherFiles(sq: Squad): number {
  return Math.min(sq.files, Math.max(2, Math.ceil(Math.sqrt(aliveCount(sq)))));
}

/**
 * Slots for `n` squads of block size `cell` around the city square (sx, sz): a grid turned to facing
 * `f`, nearest the square first, on walkable ground inside the city core. Fewer than `n` when the core is full.
 */
function gatherSlots(world: World, city: City, sx: number, sz: number, f: number, cell: number, n: number): Vec2[] {
  const th = world.getBuilding(city.townHall);
  const hx = th?.x ?? city.x;
  const hz = th?.z ?? city.z;
  const rx = Math.cos(f);
  const rz = -Math.sin(f);
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  const k = Math.ceil((CITY_HEAL_RADIUS * 2) / cell);
  const reach = CITY_HEAL_RADIUS + Math.hypot(sx - hx, sz - hz);
  const cand: { x: number; z: number; d: number; i: number }[] = [];
  for (let a = -k; a <= k; a++) {
    for (let b = -k; b <= k; b++) {
      const d = Math.hypot(a, b) * cell;
      if (d > reach) continue;
      cand.push({ x: sx + rx * a * cell + fx * b * cell, z: sz + rz * a * cell + fz * b * cell, d, i: cand.length });
    }
  }
  cand.sort((p, q) => p.d - q.d || p.i - q.i);
  const nav = world.map.nav;
  const out: Vec2[] = [];
  const inner = CITY_HEAL_RADIUS - cell / 2;
  nav.mover = city.owner;
  for (let c = 0; c < cand.length && out.length < n; c++) {
    const p = cand[c]!;
    // The whole block in the circle, or the point inside the walls.
    if (Math.hypot(p.x - hx, p.z - hz) > inner && cityCoreAt(world, city.owner, p.x, p.z) !== city) continue;
    if (!nav.nearestWalkableInto(p.x, p.z, cell / 2, snap)) continue;
    if (cityCoreAt(world, city.owner, snap.x, snap.z) !== city) continue;
    let clash = false;
    for (let j = 0; j < out.length && !clash; j++) clash = Math.hypot(out[j]!.x - snap.x, out[j]!.z - snap.z) < cell * 0.75;
    if (!clash) out.push({ x: snap.x, z: snap.z });
  }
  nav.mover = -1;
  return out;
}

/** Give squads one move into the city core: nearest squad to the slot nearest the square. */
function runTo(world: World, squads: readonly Squad[], city: City): void {
  const o = cityInfo(world, squads[0]!.owner, city);
  const n = squads.length;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += squads[i]!.anchor.x;
    cz += squads[i]!.anchor.z;
  }
  cx /= n;
  cz /= n;
  const f = Math.hypot(o.sqX - cx, o.sqZ - cz) > 0.5 ? Math.atan2(o.sqX - cx, o.sqZ - cz) : squads[0]!.facing;
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  // A narrow, deep block per squad, so many fit in the core.
  const files: number[] = [];
  const depth: number[] = [];
  let cell = 0;
  for (let i = 0; i < n; i++) {
    const sq = squads[i]!;
    const fl = gatherFiles(sq);
    const dp = (rankCount(aliveCount(sq), fl) - 1) * SPACING[sq.formation].rank * sq.type.spacing;
    files.push(fl);
    depth.push(dp);
    cell = Math.max(cell, frontageOf(fl, sq.formation, sq.type.spacing), dp);
  }
  cell += GROUP_GAP;
  const slots = gatherSlots(world, city, o.sqX, o.sqZ, f, cell, n);
  const order = squads
    .map((sq, i) => ({ i, d: Math.hypot(sq.anchor.x - o.sqX, sq.anchor.z - o.sqZ) }))
    .sort((p, q) => p.d - q.d || squads[p.i]!.id - squads[q.i]!.id);
  const nav = world.map.nav;
  for (let k = 0; k < n; k++) {
    const i = order[k]!.i;
    const sq = squads[i]!;
    const slot = slots[k];
    // The anchor is the front rank: put the block's centre on the slot. Core full: the square.
    const tx = slot !== undefined ? slot.x + (fx * depth[i]!) / 2 : o.sqX;
    const tz = slot !== undefined ? slot.z + (fz * depth[i]!) / 2 : o.sqZ;
    sq.queue.length = 0;
    moveSquadTo(nav, sq, { x: tx, z: tz }, f, files[i]!, null);
  }
  const time = world.time;
  for (let i = 0; i < n; i++) {
    const sq = squads[i]!;
    let r = runs.get(sq);
    if (r === undefined) {
      r = { city: city.id, gx: 0, gz: 0, best: Infinity, bestAt: time, replans: 0, pending: false };
      runs.set(sq, r);
    }
    r.city = city.id;
    const ord = sq.order;
    r.gx = ord.kind === 'move' ? ord.target.x : o.sqX;
    r.gz = ord.kind === 'move' ? ord.target.z : o.sqZ;
    r.best = Infinity;
    r.bestAt = time;
    r.pending = false;
  }
}

/**
 * Start a retreat to `city` for the squads that can retreat. They drop their fight, job and army
 * brain record and run there side by side. Returns how many started.
 */
export function startRetreat(world: World, squads: readonly Squad[], city: City): number {
  const go = squads.filter(canRetreat);
  if (go.length === 0) return 0;
  releaseCombat(world, go, true);
  const st = armiesOf(world);
  for (let i = 0; i < go.length; i++) {
    const sq = go[i]!;
    sq.retreating = true;
    sq.job = null;
    sq.target = -1;
    clearRec(recOf(st, sq));
    runs.delete(sq);
  }
  runTo(world, go, city);
  for (let i = 0; i < go.length; i++) runs.get(go[i]!)!.replans = 0;
  return go.length;
}

/** Retreat a whole army: its living members run to the own city nearest their centre. Returns how many started. */
export function retreatArmy(world: World, army: Army): number {
  const go: Squad[] = [];
  let x = 0;
  let z = 0;
  for (let i = 0; i < army.squads.length; i++) {
    const sq = world.getSquad(army.squads[i]!);
    if (sq === undefined || !canRetreat(sq)) continue;
    go.push(sq);
    x += sq.anchor.x;
    z += sq.anchor.z;
  }
  if (go.length === 0) return 0;
  const city = nearestOwnCity(world, army.owner, x / go.length, z / go.length);
  return city !== null ? startRetreat(world, go, city) : 0;
}

/** End a squad's retreat. Arrived: it finishes its last steps. Not arrived: it stops and holds where it stands. */
export function endRetreat(world: World, sq: Squad, arrived: boolean): void {
  sq.retreating = false;
  runs.delete(sq);
  if (!arrived && !sq.destroyed) orderStop(sq);
}

/** One tick of retreats: re-target lost cities, end arrived runs, plan stuck runs again (RETREAT.searches per tick). */
export function stepRetreats(world: World): void {
  let budget: number = RETREAT.searches;
  const time = world.time;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (!sq.retreating || sq.destroyed) continue;
    if (sq.garrison >= 0) {
      // Sheltered in a Town Hall: safe.
      endRetreat(world, sq, true);
      continue;
    }
    let r = runs.get(sq);
    let city = r !== undefined ? world.getCity(r.city) : undefined;
    if (r === undefined || city === undefined || city.ruined || city.owner !== sq.owner) {
      // The city fell on the way (or the squad came here without a run): the next nearest own city.
      const next = nearestOwnCity(world, sq.owner, sq.anchor.x, sq.anchor.z);
      if (next === null) {
        endRetreat(world, sq, false);
        continue;
      }
      if (r === undefined) {
        r = { city: next.id, gx: next.x, gz: next.z, best: Infinity, bestAt: time, replans: 0, pending: true };
        runs.set(sq, r);
      }
      r.city = next.id;
      r.replans = 0;
      r.pending = true;
      city = next;
    }
    if (!r.pending) {
      const d = Math.hypot(sq.anchor.x - r.gx, sq.anchor.z - r.gz);
      const still = sq.path.length === 0 && sq.order.kind !== 'move';
      // There only inside the core, where it can rest (economy/cityHeal.ts); outside it, the stuck checks replan.
      if ((d <= RETREAT.arrive || still) && cityCoreAt(world, sq.owner, sq.anchor.x, sq.anchor.z) === city) {
        endRetreat(world, sq, true);
        continue;
      }
      if (d < r.best - PROGRESS) {
        r.best = d;
        r.bestAt = time;
      } else if ((still && time - r.bestAt > RETREAT.repath) || time - r.bestAt > RETREAT.stuck) {
        if (r.replans >= RETREAT.replans) {
          endRetreat(world, sq, false);
          continue;
        }
        r.pending = true;
      }
    }
    if (r.pending && budget > 0) {
      budget--;
      const replans = r.replans + 1;
      one[0] = sq;
      one.length = 1;
      runTo(world, one, city);
      one.length = 0;
      r.replans = replans;
    }
  }
}
