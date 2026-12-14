// Play-test round 14 (surround, "200 men in one tight blob at a corner of the Town Hall"): foot and riders
// sent at a building with torches used to stand as one block on the face nearest them (siege.ts
// contactGoal), so an army made a clump on one side. Now each man of such a squad near its building takes a
// spot of his own in rings round the footprint: the ring RING_IN out from its walls first, then one RING_GAP
// farther out, and so on. Each ring's men spread evenly round all four sides over the ground that is open
// there (blocked stretches are skipped). Every squad on the same building shares the rings, so squads fill
// round it instead of stacking on the same points.
// A man keeps the ring he was given (newcomers go by how near they stand: the nearest men the inner ring);
// his spot on it follows his place round the building (the order round the ring is kept and the spots are
// turned to fit where the middle man stands), so the men neither cross nor swap. A man whose straight way
// to his spot runs through the building walks round the ring the shorter way. Units movement steers him
// to his spot (surroundSpot) instead of his formation slot, and he throws his torches from there
// (torches.ts). Worked out after combat every tick (siege.ts siegeIntents); kept in a WeakMap
// (not saved: saves replay the commands). Squads in a fight, ranged squads with someone to shoot, and wall
// pieces, gates and towers (their far side is the inside of the city) keep the old block.

import { isHeavy } from '../nav/heavy';
import { isPiece } from '../structures';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { segDist2 } from './scan';
import { liveTarget } from './siegeState';
import type { CombatState } from './state';
import { footprintDistance, segmentEntry, type Footprint } from './structureHits';
import { torchesNow } from './torches';

/** A squad's men take their spots once its anchor is within SURROUND_NEAR of the footprint, and keep them out to SURROUND_FAR (m). */
const SURROUND_NEAR = 16;
const SURROUND_FAR = 26;
/** The inner ring stands this far out from the footprint, the next ones this far apart at least (m). */
const RING_IN = 2;
const RING_GAP = 1.6;
/** Each man takes at least this much of a ring's length (m); riders more (spacing). */
const SLOT_GAP = 1.3;
/** Open ground round a ring is checked at about this step (m). */
const SAMPLE = 1;
/** At most this many rings; men beyond them stay in their squad's block. */
const MAX_RINGS = 12;
/**
 * The way to a spot counts as through the building when it passes within GROW plus half a nav cell of its
 * footprint (a cell whose centre lies inside is blocked: the blocked ground reaches up to half a cell out) (m).
 */
const GROW = 0.25;
/**
 * A man walking round heads for the point this far ahead of him along his ring (m): a chord that short
 * clears the grown footprint even round a corner of the inner ring.
 */
const WALK_AHEAD = 2.5;

/** A squad's ring spots, indexed like squad.soldiers. */
interface RingSquad {
  /** Set by the last surroundIntents: the men have spots. */
  on: boolean;
  /** The think (thinks per world) that last set `on`. */
  stamp: number;
  /** Spot (or the point on the way round to it) and facing per man; `has` 1 when the man has one. */
  x: Float32Array;
  z: Float32Array;
  f: Float32Array;
  has: Uint8Array;
  /** The ring each man was given (-1: none yet), and his place round it (ringPoint's t; NaN: none yet). */
  ring: Int8Array;
  at: Float32Array;
}

const rings = new WeakMap<Squad, RingSquad>();

function ringOf(sq: Squad): RingSquad {
  const n = sq.soldiers.length;
  let r = rings.get(sq);
  if (r === undefined || r.x.length < n) {
    const old = r;
    r = { on: false, stamp: -1, x: new Float32Array(n), z: new Float32Array(n), f: new Float32Array(n), has: new Uint8Array(n), ring: new Int8Array(n).fill(-1), at: new Float32Array(n).fill(Number.NaN) };
    if (old !== undefined) {
      r.on = old.on;
      r.stamp = old.stamp;
      r.ring.set(old.ring);
      r.at.set(old.at);
    }
    rings.set(sq, r);
  }
  return r;
}

/** Squads with spots after the last surroundIntents, per world (cleared at the next), and its count of thinks. */
interface Actives {
  list: Squad[];
  think: number;
}
const actives = new WeakMap<World, Actives>();

/** Scratch: squads per building this think, in world order. */
const groupOf = new Map<number, number>();
const groupB: Building[] = [];
const groupSq: Squad[][] = [];
let groupN = 0;

/** Scratch per man of one building: his squad, soldier index, local position, distance, ring key, perimeter place. */
let cap = 0;
let manSq: Squad[] = [];
let manI = new Int32Array(0);
let manId = new Int32Array(0);
let manLx = new Float64Array(0);
let manLz = new Float64Array(0);
let manKey = new Float64Array(0);
let manU = new Float64Array(0);
let manSp = new Float64Array(0);
let manWas = new Int8Array(0);
const byKey: number[] = [];
const inRing: number[] = [];
/** Men by ring key, and by place round the ring (soldier id on a tie: the same order on every replay). */
const keyOrder = (a: number, z: number): number => manKey[a]! - manKey[z]! || manId[a]! - manId[z]!;
const placeOrder = (a: number, z: number): number => manU[a]! - manU[z]! || manId[a]! - manId[z]!;

function ensure(n: number): void {
  if (n <= cap) return;
  cap = Math.max(n, cap * 2, 64);
  manSq = new Array<Squad>(cap);
  manI = new Int32Array(cap);
  manId = new Int32Array(cap);
  manLx = new Float64Array(cap);
  manLz = new Float64Array(cap);
  manKey = new Float64Array(cap);
  manU = new Float64Array(cap);
  manSp = new Float64Array(cap);
  manWas = new Int8Array(cap);
}

/** Scratch per ring: open samples (their index round the ring) and how many open ones lie before each sample. */
let openIdx = new Int32Array(0);
let openBefore = new Int32Array(0);
let openAt = new Uint8Array(0);

function ensureSamples(n: number): void {
  if (openIdx.length >= n) return;
  const m = Math.max(n, openIdx.length * 2, 128);
  openIdx = new Int32Array(m);
  openBefore = new Int32Array(m);
  openAt = new Uint8Array(m);
}

/**
 * True when squad `sq` should spread round its building `b` now (`was`: it did last think): a torch squad
 * (torchesNow) under an attackBuilding order, not fighting, not running, its anchor near the building.
 */
function surrounds(sq: Squad, b: Building, was: boolean): boolean {
  if (sq.order.kind !== 'attackBuilding' || sq.engaged || sq.gun !== null || !torchesNow(sq)) return false;
  if (b.type === 'ditch' || isPiece(b)) return false;
  return footprintDistance(b, sq.anchor.x, sq.anchor.z) <= (was ? SURROUND_FAR : SURROUND_NEAR);
}

/** After siegeIntents: give the men of every surrounding squad a spot round its building (see the head). */
export function surroundIntents(world: World, cs: CombatState): void {
  let act = actives.get(world);
  if (act === undefined) {
    act = { list: [], think: 0 };
    actives.set(world, act);
  }
  const think = ++act.think;
  // Drop last think's spots; squads that keep theirs are set again below.
  for (let i = 0; i < act.list.length; i++) rings.get(act.list[i]!)!.on = false;
  act.list.length = 0;
  groupOf.clear();
  groupN = 0;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const r = rings.get(sq);
    const was = r !== undefined && r.stamp === think - 1;
    const b = sq.destroyed || sq.garrison >= 0 || sq.retreating || cs.scs[q]!.fleeRun ? null : liveTarget(world, sq);
    if (b === null || !surrounds(sq, b, was)) {
      if (r !== undefined && r.stamp >= 0) {
        r.stamp = -1;
        r.ring.fill(-1);
        r.at.fill(Number.NaN);
      }
      continue;
    }
    let g = groupOf.get(b.id);
    if (g === undefined) {
      g = groupN++;
      groupOf.set(b.id, g);
      groupB[g] = b;
      if (groupSq[g] === undefined) groupSq[g] = [];
      groupSq[g]!.length = 0;
    }
    groupSq[g]!.push(sq);
  }
  for (let g = 0; g < groupN; g++) {
    const list = groupSq[g]!;
    place(world, groupB[g]!, list);
    for (let i = 0; i < list.length; i++) {
      const r = ringOf(list[i]!);
      r.on = true;
      r.stamp = think;
      act.list.push(list[i]!);
    }
  }
}

/**
 * Where man `i` of `sq` stands round the building his squad attacks, into `out` (x, z and the facing f):
 * false when he has no spot (his formation slot holds). Read by units movement.
 */
export function surroundSpot(sq: Squad, i: number, out: { x: number; z: number; f: number }): boolean {
  const r = rings.get(sq);
  if (r === undefined || !r.on || i >= r.x.length || r.has[i] !== 1) return false;
  // An order given since the last think (a move, a stop) ends it at once.
  if (sq.order.kind !== 'attackBuilding' || sq.targetBuilding === -1 || sq.engaged) return false;
  out.x = r.x[i]!;
  out.z = r.z[i]!;
  out.f = r.f[i]!;
  return true;
}

/** True when the men of `sq` stand round its building (they throw their torches while the anchor still walks). */
export function surrounding(sq: Squad): boolean {
  const r = rings.get(sq);
  return r !== undefined && r.on && sq.order.kind === 'attackBuilding' && !sq.engaged;
}

/** Length round the ring `off` out from a footprint of `w` by `d` (two sides of each, four quarter circles). */
const ringLength = (w: number, d: number, off: number): number => 2 * (w + d) + Math.PI * 2 * off;

/** ringPoint's result: a footprint-local point round the ring and the outward direction there. */
const pt = { lx: 0, lz: 0, nx: 0, nz: 0 };
/** ringPoint's result, for tests. */
export const ringOut: { readonly lx: number; readonly lz: number; readonly nx: number; readonly nz: number } = pt;

/**
 * The point `t` round the ring `off` out from a footprint (half sizes hw, hd), in footprint-local terms, into
 * `pt` with the outward direction. t runs from the left end of the +z side toward +x (clockwise seen from
 * above: +z side, +x side, -z side, -x side, a quarter circle at each corner).
 */
export function ringPoint(hw: number, hd: number, off: number, t: number): void {
  const w = hw * 2;
  const d = hd * 2;
  const q = (Math.PI * off) / 2;
  const L = 2 * (w + d) + 4 * q;
  t -= L * Math.floor(t / L);
  let cx = 0;
  let cz = 0;
  let a = 0;
  if (t < w) {
    pt.lx = -hw + t;
    pt.lz = hd + off;
    pt.nx = 0;
    pt.nz = 1;
    return;
  } else if ((t -= w) < q) {
    cx = hw;
    cz = hd;
    a = Math.PI / 2 - t / off;
  } else if ((t -= q) < d) {
    pt.lx = hw + off;
    pt.lz = hd - t;
    pt.nx = 1;
    pt.nz = 0;
    return;
  } else if ((t -= d) < q) {
    cx = hw;
    cz = -hd;
    a = -t / off;
  } else if ((t -= q) < w) {
    pt.lx = hw - t;
    pt.lz = -hd - off;
    pt.nx = 0;
    pt.nz = -1;
    return;
  } else if ((t -= w) < q) {
    cx = -hw;
    cz = -hd;
    a = -Math.PI / 2 - t / off;
  } else if ((t -= q) < d) {
    pt.lx = -hw - off;
    pt.lz = -hd + t;
    pt.nx = -1;
    pt.nz = 0;
    return;
  } else {
    t -= d;
    cx = -hw;
    cz = hd;
    a = Math.PI - t / off;
  }
  pt.nx = Math.cos(a);
  pt.nz = Math.sin(a);
  pt.lx = cx + pt.nx * off;
  pt.lz = cz + pt.nz * off;
}

/** The place round the ring `off` (ringPoint's t) of the footprint-local point (lx, lz): where he stands round the building. */
export function ringPlace(hw: number, hd: number, off: number, lx: number, lz: number): number {
  const w = hw * 2;
  const d = hd * 2;
  const q = (Math.PI * off) / 2;
  if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) {
    // Inside: out through the nearest side.
    if (hw - Math.abs(lx) < hd - Math.abs(lz)) lx = lx < 0 ? -hw - 1e-6 : hw + 1e-6;
    else lz = lz < 0 ? -hd - 1e-6 : hd + 1e-6;
  }
  if (lx > hw) {
    if (lz > hd) return w + (Math.PI / 2 - Math.atan2(lz - hd, lx - hw)) * (q / (Math.PI / 2));
    if (lz >= -hd) return w + q + (hd - lz);
    return w + q + d + -Math.atan2(lz + hd, lx - hw) * (q / (Math.PI / 2));
  }
  if (lx < -hw) {
    if (lz < -hd) return 2 * w + 2 * q + d + (-Math.PI / 2 - Math.atan2(lz + hd, lx + hw)) * (q / (Math.PI / 2));
    if (lz <= hd) return 2 * w + 3 * q + d + (lz + hd);
    return 2 * w + 3 * q + 2 * d + (Math.PI - Math.atan2(lz - hd, lx + hw)) * (q / (Math.PI / 2));
  }
  if (lz > hd) return lx + hw;
  return w + d + 2 * q + (hw - lx);
}

/** The building placed now, how far a way round it keeps from it (GROW) and its corners (clearOf). */
let foot: Footprint | null = null;
let grow = 0;
const cornerX = [0, 0, 0, 0];
const cornerZ = [0, 0, 0, 0];

/** Give every man of `list` (squads on `b`) a ring and a spot on it (see the head). */
function place(world: World, b: Building, list: readonly Squad[]): void {
  let n = 0;
  for (let k = 0; k < list.length; k++) n += list[k]!.soldiers.length;
  ensure(n);
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const hw = b.w * 0.5;
  const hd = b.d * 0.5;
  // Riders need wider rings and more room each.
  let gap = RING_GAP;
  for (let k = 0; k < list.length; k++) gap = Math.max(gap, list[k]!.type.radius * 2.4);
  n = 0;
  for (let k = 0; k < list.length; k++) {
    const sq = list[k]!;
    const r = ringOf(sq);
    const sp = Math.max(SLOT_GAP, sq.type.radius * 2.3 + 0.2);
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      r.has[i] = 0;
      if (!so.alive) continue;
      const dx = so.pos.x - b.x;
      const dz = so.pos.z - b.z;
      manSq[n] = sq;
      manI[n] = i;
      manId[n] = so.id;
      manLx[n] = dx * c - dz * s;
      manLz[n] = dx * s + dz * c;
      manSp[n] = sp;
      // A man keeps his ring: he ranks as standing on it; a newcomer by how near he stands.
      const was = r.ring[i]!;
      manWas[n] = was;
      manKey[n] = was >= 0 ? RING_IN + was * gap : footprintDistance(b, so.pos.x, so.pos.z);
      n++;
    }
  }
  if (n === 0) return;
  byKey.length = n;
  for (let j = 0; j < n; j++) byKey[j] = j;
  byKey.sort(keyOrder);
  const nav = world.map.nav;
  nav.mover = list[0]!.owner;
  nav.heavy = isHeavy(list[0]!.type);
  foot = b;
  grow = nav.cell * 0.5 + GROW;
  for (let k = 0; k < 4; k++) {
    const lx = k === 0 || k === 3 ? -hw : hw;
    const lz = k < 2 ? hd : -hd;
    cornerX[k] = b.x + lx * c + lz * s;
    cornerZ[k] = b.z - lx * s + lz * c;
  }
  let next = 0;
  for (let k = 0; k < MAX_RINGS && next < n; k++) {
    const off = RING_IN + k * gap;
    const L = ringLength(b.w, b.d, off);
    const samples = Math.max(4, Math.round(L / SAMPLE));
    const step = L / samples;
    ensureSamples(samples);
    let open = 0;
    for (let j = 0; j < samples; j++) {
      ringPoint(hw, hd, off, (j + 0.5) * step);
      const x = b.x + pt.lx * c + pt.lz * s;
      const z = b.z - pt.lx * s + pt.lz * c;
      openBefore[j] = open;
      const ok = nav.isWalkable(x, z);
      openAt[j] = ok ? 1 : 0;
      if (ok) openIdx[open++] = j;
    }
    if (open === 0) continue;
    const P = open * step;
    // The men of this ring: the next by key while their room fits (at least one).
    inRing.length = 0;
    let need = 0;
    while (next < n) {
      const m = byKey[next]!;
      if (inRing.length > 0 && need + manSp[m]! > P + 1e-9) break;
      need += manSp[m]!;
      inRing.push(m);
      ringOf(manSq[m]!).ring[manI[m]!] = k;
      next++;
    }
    // Each man's place round the open part of the ring: the spot he was given, else where he stands.
    for (let j = 0; j < inRing.length; j++) {
      const m = inRing[j]!;
      const at = ringOf(manSq[m]!).at[manI[m]!]!;
      const t = manWas[m] === k && at === at ? at : ringPlace(hw, hd, off, manLx[m]!, manLz[m]!);
      const f = t / step;
      let si = Math.floor(f);
      if (si >= samples) si = samples - 1;
      manU[m] = (openBefore[si]! + (openAt[si] === 1 ? f - si : 0)) * step;
    }
    inRing.sort(placeOrder);
    // Spots spread evenly over the open length in that order, turned so the middle man keeps his place
    // (men that came up as a block fan out both ways from it; men at their spots stay there).
    const scale = need < P ? P / need : 1;
    let cum = 0;
    for (let j = 0; j < inRing.length; j++) {
      const m = inRing[j]!;
      manKey[m] = (cum + manSp[m]! * 0.5) * scale;
      cum += manSp[m]!;
    }
    const mid = inRing[inRing.length >> 1]!;
    const phase = manU[mid]! - manKey[mid]!;
    for (let j = 0; j < inRing.length; j++) {
      const m = inRing[j]!;
      let u = manKey[m]! + phase;
      u -= P * Math.floor(u / P);
      const o = Math.min(open - 1, Math.floor(u / step));
      const t = (openIdx[o]! + (u / step - o)) * step;
      spot(b, manSq[m]!, manI[m]!, hw, hd, off, t, L, manLx[m]!, manLz[m]!, c, s);
    }
  }
  nav.mover = -1;
  nav.heavy = false;
  foot = null;
}

/**
 * True when the straight way from (ax, az) to (bx, bz) keeps more than `grow` from the footprint `foot`:
 * it does not cross it, its ends stand clear and no corner of it (cornerX, cornerZ) lies that near.
 */
function clearOf(ax: number, az: number, bx: number, bz: number): boolean {
  const b = foot!;
  if (segmentEntry(b, Infinity, ax, 0, az, bx, 0, bz) >= 0) return false;
  if (footprintDistance(b, ax, az) <= grow || footprintDistance(b, bx, bz) <= grow) return false;
  const g2 = grow * grow;
  for (let k = 0; k < 4; k++) if (segDist2(cornerX[k]!, cornerZ[k]!, ax, az, bx, bz) <= g2) return false;
  return true;
}

/**
 * Man `i` of `sq`, at footprint-local (lx, lz), stands at place `t` round the ring `off` (length L): his spot,
 * facing the building. When the straight way there runs through the building he walks round the ring: to a
 * point WALK_AHEAD along it on the shorter way, or, when even that way runs through it (he stands by its
 * walls), first straight out to his own place on the ring.
 */
function spot(b: Building, sq: Squad, i: number, hw: number, hd: number, off: number, t: number, L: number, lx: number, lz: number, c: number, s: number): void {
  const r = ringOf(sq);
  r.at[i] = t;
  ringPoint(hw, hd, off, t);
  r.f[i] = Math.atan2(-(pt.nx * c + pt.nz * s), -(-pt.nx * s + pt.nz * c));
  let wx = b.x + pt.lx * c + pt.lz * s;
  let wz = b.z - pt.lx * s + pt.lz * c;
  const ax = b.x + lx * c + lz * s;
  const az = b.z - lx * s + lz * c;
  if (!clearOf(ax, az, wx, wz)) {
    // Walk round: a point WALK_AHEAD along the ring from his own place, on the shorter way to the spot.
    const here = ringPlace(hw, hd, off, lx, lz);
    let diff = t - here;
    diff -= L * Math.floor(diff / L + 0.5);
    ringPoint(hw, hd, off, here + Math.sign(diff) * Math.min(Math.abs(diff), WALK_AHEAD));
    wx = b.x + pt.lx * c + pt.lz * s;
    wz = b.z - pt.lx * s + pt.lz * c;
    if (!clearOf(ax, az, wx, wz)) {
      ringPoint(hw, hd, off, here);
      wx = b.x + pt.lx * c + pt.lz * s;
      wz = b.z - pt.lx * s + pt.lz * c;
    }
  }
  r.x[i] = wx;
  r.z[i] = wz;
  r.has[i] = 1;
}
