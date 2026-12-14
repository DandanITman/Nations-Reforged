// Front Line (docs/TECH.md section 24.2, GDD 10.3): the squads spread evenly along a drawn polyline,
// facing out. Hold guards each station. Push advances in steps and closes with enemy forces ahead.

import type { Vec2 } from '../../../core/math';
import { hostile } from '../../cities/sides';
import type { ArmyOrder } from '../../types';
import { committed, dist, roleOf, type Ctx } from '../ctx';
import { arrived, moveTo } from '../drive';
import { addTarget, beginFight, fight, isTarget, keepsShot, placesSupport, setHomes, targetCount } from '../engage';
import { slotX, slotZ } from '../layout';
import { marchTo } from '../march';
import { rallyBefore } from '../rally';
import { memoryOf, recOf } from '../state';
import { addClose, addThreats, stanceFor, stances } from './common';
import { marchOpts } from './field';

/** Each push moves the line this far (m). */
export const PUSH_STEP = 20;
/** A push waits this long after the last one, so the line settles (s). */
const PUSH_WAIT = 12;
/** A slow support squad or a single blocked station must not stall a player's push. */
const PUSH_SHARE = 2 / 3;
const PUSH_CONTACT = 55;
/** Enemies within this distance in front of the line are what it fights (m). */
const FRONT_FIGHT = 35;
/** The strength in front is counted this far ahead (m). */
const FRONT_LOOK = 90;
/** Squads chasing farther than this from their place come back (m). */
const LEASH = 45;
/** Supports (general, engines, carts) stand this far behind the line (m). */
const BEHIND = 15;
/** The army marches to the line first when its centre is farther than this from it (m). */
const FAR = 80;

const order: number[] = [];
const keys: number[] = [];
const slotF: number[] = [];
const q: Vec2 = { x: 0, z: 0 };
const snap: Vec2 = { x: 0, z: 0 };
/** Places are moved onto walkable ground within this distance (m). */
const SNAP = 25;

/** Total length of a polyline. */
function lengthOf(pts: readonly Vec2[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z);
  return s;
}

/** Point at distance s along the polyline into q; returns the segment's direction angle. */
function along(pts: readonly Vec2[], s: number): number {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    if (acc + l >= s || i === pts.length - 1) {
      const t = l > 1e-6 ? Math.min(1, Math.max(0, (s - acc) / l)) : 0;
      q.x = a.x + (b.x - a.x) * t;
      q.z = a.z + (b.z - a.z) * t;
      return Math.atan2(b.x - a.x, b.z - a.z);
    }
    acc += l;
  }
  q.x = pts[0]!.x;
  q.z = pts[0]!.z;
  return 0;
}

/** Distance from (x, z) to the polyline. */
function lineDist(pts: readonly Vec2[], x: number, z: number): number {
  rel(pts, 1, x, z);
  return relDist;
}

let relDist = 0;
let relOff = 0;
let relGap = 0;

/**
 * Where (x, z) is from the polyline: relDist (to the nearest point), relOff (signed distance along the
 * nearest segment's outward normal, side `sign`) and relGap (how far beyond the line's ends, 0 beside it).
 */
function rel(pts: readonly Vec2[], sign: number, x: number, z: number): void {
  relDist = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const raw = l2 > 1e-9 ? ((x - a.x) * dx + (z - a.z) * dz) / l2 : 0;
    const t = Math.min(1, Math.max(0, raw));
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d >= relDist) continue;
    relDist = d;
    const l = Math.sqrt(l2);
    // Outward normal: right of the segment direction for sign +1, that is (dz, -dx) / l.
    relOff = l > 1e-6 ? (((x - a.x) * dz - (z - a.z) * dx) / l) * sign : 0;
    relGap = (i === 1 && raw < 0 ? -raw : 0) * l + (i === pts.length - 1 && raw > 1 ? raw - 1 : 0) * l;
  }
}

/**
 * Which side of the line is "out": +1 for the right-hand side of its direction (first to last point),
 * -1 for the left. Toward the nearest hostile city or known enemy; else away from the army.
 */
function outSide(c: Ctx, pts: readonly Vec2[]): number {
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  const mx = (a.x + b.x) * 0.5;
  const mz = (a.z + b.z) * 0.5;
  const f = Math.atan2(b.x - a.x, b.z - a.z);
  // Right of facing f is (cos f, -sin f).
  const rx = Math.cos(f);
  const rz = -Math.sin(f);
  let tx = Number.NaN;
  let tz = Number.NaN;
  let best = Infinity;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.military) continue;
    const d = dist(e.x, e.z, mx, mz);
    if (d < best) {
      best = d;
      tx = e.x;
      tz = e.z;
    }
  }
  if (tx !== tx) {
    for (let k = 0; k < c.world.cities.length; k++) {
      const city = c.world.cities[k]!;
      if (city.ruined || !hostile(c.world, c.owner, city.owner)) continue;
      const d = dist(city.x, city.z, mx, mz);
      if (d < best) {
        best = d;
        tx = city.x;
        tz = city.z;
      }
    }
  }
  if (tx !== tx) {
    // Away from where the army comes from.
    tx = mx * 2 - c.cx;
    tz = mz * 2 - c.cz;
  }
  return (tx - mx) * rx + (tz - mz) * rz >= 0 ? 1 : -1;
}

/** Current targets of the line's squads that are still within reach in front of it (plus a margin). */
function keepLineTargets(c: Ctx, pts: readonly Vec2[], sign: number, push: number): void {
  const seen = memoryOf(c.st, c.owner).seen;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    if (rec.kind !== 'attack') continue;
    const e = seen.get(rec.target);
    if (e === undefined || !e.visible) continue;
    rel(pts, sign, e.x, e.z);
    if (relGap < 35 && relOff - push < FRONT_FIGHT + 20 && relOff - push > -30) addTarget(e);
  }
}

export function orderFrontLine(c: Ctx, o: Extract<ArmyOrder, { kind: 'frontLine' }>): void {
  const pts = o.points;
  const b = c.b;
  const world = c.world;
  if (pts.length < 2) {
    c.army.label = 'Draw a line';
    return;
  }
  const L = lengthOf(pts);
  if (b.phase === '') {
    // The side is fixed once, when the order starts.
    b.side = outSide(c, pts);
    b.phase = 'march';
  }
  const sign = b.side >= 0 ? 1 : -1;
  const press = committed(c);
  if (b.phase === 'march') {
    beginFight();
    if (addClose(c) + (press ? addThreats(c) : 0) > 0) {
      fight(c);
      c.army.label = 'Fighting';
      return;
    }
    if (lineDist(pts, c.cx, c.cz) > FAR) {
      along(pts, L * 0.5);
      stances(c, 'march');
      const ms = marchTo(c, q.x, q.z, marchOpts(c, q.x, q.z));
      c.army.label = ms === 'wait' ? 'Planning route' : ms === 'gather' ? 'Gathering' : 'Marching to the line';
      return;
    }
    b.phase = 'line';
  }
  // Places along the line, in the order the squads stand across it (so they do not cross over).
  const n = c.squads.length;
  const f0 = along(pts, 0);
  const ax = Math.sin(f0);
  const az = Math.cos(f0);
  order.length = 0;
  keys.length = 0;
  let line = 0;
  for (let i = 0; i < n; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    // Where it was last sent along the line (its place), else where it stands: places stay stable.
    const rec = recOf(c.st, sq);
    const px = rec.kind === 'move' ? rec.gx : sq.anchor.x;
    const pz = rec.kind === 'move' ? rec.gz : sq.anchor.z;
    keys.push((px - pts[0]!.x) * ax + (pz - pts[0]!.z) * az);
    order.push(i);
    if (role !== 'general' && role !== 'siege' && role !== 'gun' && role !== 'support') line++;
  }
  order.sort((i, j) => keys[i]! - keys[j]! || c.squads[i]!.id - c.squads[j]!.id);
  slotX.length = n;
  slotZ.length = n;
  slotF.length = n;
  let k = 0;
  let back = 0;
  const backs = n - line;
  let open = 0;
  let ready = 0;
  const nav = world.map.nav;
  nav.mover = c.owner;
  for (let r = 0; r < n; r++) {
    const i = order[r]!;
    const role = roleOf(c.squads[i]!);
    const support = role === 'general' || role === 'siege' || role === 'gun' || role === 'support';
    const s = support ? ((back++ + 0.5) / Math.max(1, backs)) * L : ((k++ + 0.5) / Math.max(1, line)) * L;
    const f = along(pts, s);
    // Outward normal: right of the line direction when sign is +1.
    const nx = Math.cos(f) * sign;
    const nz = -Math.sin(f) * sign;
    const off = b.push - (support ? BEHIND : 0);
    slotX[i] = q.x + nx * off;
    slotZ[i] = q.z + nz * off;
    slotF[i] = Math.atan2(nx, nz);
    // A place in water or on a cliff moves to the nearest ground a squad can stand on.
    if (nav.nearestWalkableInto(slotX[i]!, slotZ[i]!, SNAP, snap)) {
      slotX[i] = snap.x;
      slotZ[i] = snap.z;
    }
    if (!support) {
      if (nav.isWalkable(q.x + nx * (b.push + PUSH_STEP), q.z + nz * (b.push + PUSH_STEP))) open++;
      // Count a fighter already beyond the line as ready. After winning a fight,
      // carry the line forward instead of first ordering everyone back to it.
      const pos = c.squads[i]!.anchor;
      if ((pos.x - slotX[i]!) * nx + (pos.z - slotZ[i]!) * nz >= -8) ready++;
    }
  }
  nav.mover = -1;
  const walkable = line > 0 && (press ? open >= line * PUSH_SHARE : open === line);
  // Fight what comes within reach in front of the line; strength in front for the push.
  beginFight();
  let front = 0;
  for (let e = 0; e < c.contacts.length; e++) {
    const ct = c.contacts[e]!;
    rel(pts, sign, ct.x, ct.z);
    const ahead = relOff - b.push;
    if (relGap > 25 || ahead < -15) continue;
    if (ct.visible && ahead < (press ? PUSH_CONTACT : FRONT_FIGHT)) addTarget(ct);
    if (ct.military && ahead < FRONT_LOOK) front += ct.strength;
  }
  addClose(c, 25);
  if (press) addThreats(c);
  // Squads fighting an enemy that steps a little beyond reach keep after it (no flip-flop).
  if (press || targetCount() > 0) keepLineTargets(c, pts, sign, b.push);
  // The line itself limits targets on a push. A second leash on each station
  // would cancel a fight each time a casualty changed the spacing of the line.
  if (press) placesSupport();
  else setHomes(slotX, slotZ, LEASH - 5);
  const sent = targetCount() > 0 ? fight(c) : 0;
  if (press && sent === 0 && walkable && ready >= line * PUSH_SHARE && c.time - b.pushAt >= PUSH_WAIT) {
    const f = along(pts, L * 0.5);
    if (rallyBefore(c, q.x + Math.cos(f) * sign * (b.push + 60), q.z - Math.sin(f) * sign * (b.push + 60))) return;
    b.push += PUSH_STEP;
    b.pushAt = c.time;
    // Recompute snapped stations on the next think. Do not move to the old ones.
    c.army.path.length = 0;
    c.army.label = 'Pushing the line';
    return;
  }
  let settled = true;
  for (let i = 0; i < n; i++) {
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    const out = !press && dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!) > LEASH;
    if (press && sq.engaged) continue;
    if (!out && sent > 0 && rec.kind === 'attack' && isTarget(rec.target)) {
      settled = false;
      continue;
    }
    if (!out && sent > 0 && rec.kind === 'building') continue;
    // A shooter with a live attack keeps it (play-test round 13: steady orders).
    if (!out && keepsShot(c, sq)) {
      settled = false;
      continue;
    }
    stanceFor(sq, 'hold');
    moveTo(world, c.st, sq, slotX[i]!, slotZ[i]!, slotF[i]!, out);
    if (!arrived(c.st, sq, 8)) settled = false;
  }
  if (!press && o.push && settled && sent === 0 && walkable && c.time - b.pushAt >= PUSH_WAIT && front < c.strength) {
    // The general's rally before the first push, toward the middle of the line's front (rally.ts).
    const f = along(pts, L * 0.5);
    if (rallyBefore(c, q.x + Math.cos(f) * sign * (b.push + 60), q.z - Math.sin(f) * sign * (b.push + 60))) return;
    b.push += PUSH_STEP;
    b.pushAt = c.time;
  }
  c.army.path.length = 0;
  if (sent > 0) c.army.label = 'Fighting on the line';
  else c.army.label = o.push && walkable ? 'Pushing the line' : 'Holding the line';
}
