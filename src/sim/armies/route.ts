// Army routes (docs/TECH.md section 24.2): one planned path per march, searched within the brains'
// per-tick node budget (a search that would not fit waits for the next think), positions along it,
// and the remaining route written to Army.path for the dotted line.

import type { Vec2 } from '../../core/math';
import type { Army } from '../types';
import type { World } from '../World';
import { ROUTE_NODES, type ArmiesState, type Brain } from './state';

/** A route search is only started with at least this many nodes left in the tick's budget. */
const MIN_SEARCH = 3000;

const tmp: Vec2 = { x: 0, z: 0 };

/**
 * Plan the brain's route from (fx, fz) to (gx, gz) as player `owner` (enemy gates shut). A clear
 * straight line needs no search. Returns false when the tick's search budget is spent (try again
 * next think); the brain's current route is then left as it was.
 */
export function planRoute(world: World, st: ArmiesState, b: Brain, owner: number, fx: number, fz: number, gx: number, gz: number): boolean {
  const nav = world.map.nav;
  const route = b.route;
  nav.mover = owner;
  let sx = fx;
  let sz = fz;
  if (nav.nearestWalkableInto(fx, fz, 20, tmp)) {
    sx = tmp.x;
    sz = tmp.z;
  }
  const straight = nav.lineWalkableXZ(sx, sz, gx, gz);
  if (!straight && st.searchLeft < MIN_SEARCH) {
    nav.mover = -1;
    return false;
  }
  route.length = 0;
  b.cum.length = 0;
  b.routeLen = 0;
  if (straight) {
    route.push({ x: sx, z: sz }, { x: gx, z: gz });
  } else {
    const path = nav.findPathLimited({ x: sx, z: sz }, { x: gx, z: gz }, Math.min(ROUTE_NODES, st.searchLeft));
    st.searchLeft -= Math.max(1, nav.lastExpanded);
    route.push({ x: sx, z: sz });
    if (path !== null) for (let i = 0; i < path.length; i++) route.push(path[i]!);
  }
  nav.mover = -1;
  measure(b);
  b.routeVersion = nav.version;
  return true;
}

/** Cumulative lengths and the total. */
function measure(b: Brain): void {
  const r = b.route;
  const cum = b.cum;
  cum.length = 0;
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    if (i > 0) s += Math.hypot(r[i]!.x - r[i - 1]!.x, r[i]!.z - r[i - 1]!.z);
    cum.push(s);
  }
  b.routeLen = s;
}

/** Point at distance `s` along the route into `out`; returns the facing of the route there. */
export function pointAt(b: Brain, s: number, out: Vec2): number {
  const r = b.route;
  const cum = b.cum;
  if (r.length === 0) return 0;
  if (r.length === 1 || s <= 0) {
    out.x = r[0]!.x;
    out.z = r[0]!.z;
    return r.length > 1 ? Math.atan2(r[1]!.x - r[0]!.x, r[1]!.z - r[0]!.z) : 0;
  }
  let i = 1;
  while (i < r.length - 1 && cum[i]! < s) i++;
  const a = r[i - 1]!;
  const c = r[i]!;
  const seg = cum[i]! - cum[i - 1]!;
  const t = seg > 1e-6 ? Math.min(1, Math.max(0, (s - cum[i - 1]!) / seg)) : 1;
  out.x = a.x + (c.x - a.x) * t;
  out.z = a.z + (c.z - a.z) * t;
  return Math.atan2(c.x - a.x, c.z - a.z);
}

/** Distance along the route of the route point nearest (x, z). */
export function progressOf(b: Brain, x: number, z: number): number {
  const r = b.route;
  if (r.length < 2) return 0;
  let best = Infinity;
  let bestS = 0;
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1]!;
    const c = r[i]!;
    const dx = c.x - a.x;
    const dz = c.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
    const px = a.x + dx * t - x;
    const pz = a.z + dz * t - z;
    const d = px * px + pz * pz;
    if (d < best) {
      best = d;
      bestS = b.cum[i - 1]! + Math.sqrt(l2) * t;
    }
  }
  return bestS;
}

/** True when the route segment ahead of distance `s` is blocked now (a new wall, a closed gate). */
export function routeBlocked(world: World, b: Brain, owner: number, s: number): boolean {
  const r = b.route;
  if (r.length < 2) return false;
  const nav = world.map.nav;
  if (nav.version === b.routeVersion) return false;
  let i = 1;
  while (i < r.length - 1 && b.cum[i]! < s) i++;
  nav.mover = owner;
  pointAt(b, s, tmp);
  const blocked = !nav.lineWalkableXZ(tmp.x, tmp.z, r[i]!.x, r[i]!.z) || (i + 1 < r.length && !nav.lineWalkableXZ(r[i]!.x, r[i]!.z, r[i + 1]!.x, r[i + 1]!.z));
  nav.mover = -1;
  if (!blocked) b.routeVersion = nav.version;
  return blocked;
}

/** Army.path: from the army centre along what is left of the route (reused points). */
export function writePath(army: Army, b: Brain, cx: number, cz: number, s: number): void {
  const out = army.path;
  out.length = 0;
  const r = b.route;
  if (r.length < 2) return;
  let n = put(out, b.pathPool, 0, cx, cz);
  for (let i = 1; i < r.length; i++) if (b.cum[i]! > s + 1) n = put(out, b.pathPool, n, r[i]!.x, r[i]!.z);
}

/** Army.path straight from the army centre to one point. */
export function writeLine(army: Army, b: Brain, cx: number, cz: number, x: number, z: number): void {
  const out = army.path;
  out.length = 0;
  put(out, b.pathPool, put(out, b.pathPool, 0, cx, cz), x, z);
}

/** Append pool point `n` set to (x, z) to `out`; returns n + 1. */
function put(out: Vec2[], pool: Vec2[], n: number, x: number, z: number): number {
  let p = pool[n];
  if (p === undefined) {
    p = { x: 0, z: 0 };
    pool.push(p);
  }
  p.x = x;
  p.z = z;
  out.push(p);
  return n + 1;
}
