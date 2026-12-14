// Trade roads (docs/TECH.md 33, trade roads; GDD 6.4): each trade route wears a dirt road along the path
// its caravan walks. Like Rise of Nations, the first caravan lays the trail behind it as it goes (laidA
// from the Market end, laidB from the far end when it sets off from there); the trail then wears in with
// each completed trip (full after ROAD.fullTrips). A route that loses its caravan keeps its road; a route
// that is removed (city lost, Market gone) leaves its road to fade over ROAD.fadeS.
//
// The road lies on the line the caravan last walked in full: when the route's path is planned again
// (buildings changed the nav grid), the road stays on the old line until the caravan has walked the new
// one end to end, then the road (with all its wear) moves to it. Render reads the roads through
// tradeRoads / routeRoad and rebuilds a road's mesh when its version changes. No allocation per tick.

import type { Vec2 } from '../../core/math';
import { ROAD } from '../../data/roads';
import type { World } from '../World';
import { econOf, type EconState } from './state';

/** One trade road. Render reads it; only this module writes it. */
export interface TradeRoad {
  /** Id of the route that wore it (kept while the road fades after the route is gone). */
  route: number;
  owner: number;
  /** The route's cities: from has the Market. */
  from: number;
  to: number;
  /** Points the road runs through, Market end first (the path the caravan last walked in full). Read only. */
  points: readonly Vec2[];
  /** Completed trips (one leg each, paid arrivals). */
  trips: number;
  /** A caravan has set off on the route: the trail shows. */
  started: boolean;
  /** The route was removed: the road fades. */
  removed: boolean;
  /** 1 while the route stands; falls to 0 over ROAD.fadeS once it is removed. */
  fade: number;
  /** Meters of the line laid so far by the first caravan: from the Market end, and from the far end. */
  laidA: number;
  laidB: number;
  /** Bumped when the points or the wear step change (render rebuilds the road mesh then). */
  version: number;
}

/** A caravan lays the road it walks on while it is this close to the line (m). */
const LAY_REACH = 6;
/** Segments ahead of the laid head searched for the caravan each tick. */
const LAY_LOOK = 8;

/** Cumulative length at each point of a road line, cached per points array. */
const ARCS = new WeakMap<readonly Vec2[], Float64Array>();

/** Distance along `points` from the first point to each point (cached; the arrays are never mutated). */
export function lineArcs(points: readonly Vec2[]): Float64Array {
  let arcs = ARCS.get(points);
  if (arcs === undefined) {
    arcs = new Float64Array(points.length);
    for (let i = 1; i < points.length; i++) {
      arcs[i] = arcs[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z);
    }
    ARCS.set(points, arcs);
  }
  return arcs;
}

/** Length of the road's line (m). */
export function roadLength(road: TradeRoad): number {
  const n = road.points.length;
  return n < 2 ? 0 : lineArcs(road.points)[n - 1]!;
}

/** The point `arc` meters along the road's line is laid (minimap). */
export function roadLaidAt(road: TradeRoad, arc: number): boolean {
  return roadLaid(road) || arc <= road.laidA || arc >= roadLength(road) - road.laidB;
}

/** The whole line is laid: a trip is done, or the two laid ends have met. */
export function roadLaid(road: TradeRoad): boolean {
  return road.trips > 0 || road.laidA + road.laidB >= roadLength(road);
}

/** Wear of a road, 0 (fresh trail) to 1 (full road). */
export function roadWear(road: TradeRoad): number {
  return Math.min(1, road.trips / ROAD.fullTrips);
}

/** A road shows: a caravan started it (or it has trips) and it has not faded out. */
export function roadShown(road: TradeRoad): boolean {
  return (road.started || road.trips > 0) && road.fade > 0 && road.points.length >= 2;
}

/** Every trade road, live and fading, in creation order. Read only (render, minimap, tests). */
export function tradeRoads(world: World): readonly TradeRoad[] {
  return econOf(world).roads;
}

/** The road of a route (also while it fades after the route is gone), or undefined. */
export function routeRoad(world: World, routeId: number): TradeRoad | undefined {
  const roads = econOf(world).roads;
  for (let i = 0; i < roads.length; i++) if (roads[i]!.route === routeId) return roads[i];
  return undefined;
}

/** A new, unstarted road for a route (no points yet; the caller sets them and lists it in EconState.roads). */
export function newRoad(route: number, owner: number, from: number, to: number): TradeRoad {
  return { route, owner, from, to, points: [], trips: 0, started: false, removed: false, fade: 1, laidA: 0, laidB: 0, version: 0 };
}

/** Same points within a centimeter. */
function samePath(p: readonly Vec2[], q: readonly Vec2[]): boolean {
  if (p === q) return true;
  if (p.length !== q.length) return false;
  for (let i = 0; i < p.length; i++) {
    if (Math.abs(p[i]!.x - q[i]!.x) > 0.01 || Math.abs(p[i]!.z - q[i]!.z) > 0.01) return false;
  }
  return true;
}

/**
 * A caravan sets off along `path`: the first one starts the trail on the line it is about to walk. Until a
 * trip is done the road follows a path planned again, so the first caravan keeps laying it.
 */
export function roadSetOff(road: TradeRoad, path: readonly Vec2[]): void {
  if (road.started) {
    if (road.trips === 0 && road.points !== path) {
      road.points = path;
      road.version++;
    }
    return;
  }
  road.started = true;
  if (road.trips === 0) road.points = path;
  road.version++;
}

/**
 * A caravan walking `path` from its start (Market end, or the far end when `fromEnd`) stands at (x, z):
 * the road is laid up to the point of the line it has reached. Only the first trip lays; later caravans
 * walk a laid road. Cheap: a few segments past the laid head are searched.
 */
export function roadLay(road: TradeRoad, path: readonly Vec2[], fromEnd: boolean, x: number, z: number): void {
  if (road.trips > 0 || road.points !== path) return;
  const pts = road.points;
  const n = pts.length;
  if (n < 2) return;
  const arcs = lineArcs(pts);
  const total = arcs[n - 1]!;
  const laid = fromEnd ? road.laidB : road.laidA;
  if (laid >= total || road.laidA + road.laidB >= total) return;
  // The segment holding the laid head, by its distance from the Market end.
  const head = fromEnd ? total - laid : laid;
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arcs[mid]! <= head) lo = mid;
    else hi = mid - 1;
  }
  let best = laid;
  for (let k = -1; k <= LAY_LOOK; k++) {
    const j = fromEnd ? lo - k : lo + k;
    if (j < 0 || j > n - 2) continue;
    const a = pts[j]!;
    const b = pts[j + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
    const ex = a.x + dx * t - x;
    const ez = a.z + dz * t - z;
    if (ex * ex + ez * ez > LAY_REACH * LAY_REACH) continue;
    const at = arcs[j]! + (arcs[j + 1]! - arcs[j]!) * t;
    const along = fromEnd ? total - at : at;
    if (along > best) best = along;
  }
  if (best <= laid) return;
  if (fromEnd) road.laidB = best;
  else road.laidA = best;
}

/**
 * A caravan finished a trip along `walked` (the route path it followed this leg). The wear grows one
 * step; a new line the caravan has now walked in full takes the road over.
 */
export function roadTrip(road: TradeRoad, walked: readonly Vec2[]): void {
  road.started = true;
  const wearUp = road.trips < ROAD.fullTrips;
  road.trips++;
  let moved = false;
  if (road.points !== walked) {
    moved = !samePath(road.points, walked);
    road.points = walked;
  }
  if (wearUp || moved) road.version++;
}

/** The route is gone: a worn road fades out, an unstarted one goes at once. */
export function retireRoad(st: EconState, road: TradeRoad): void {
  if (!road.started && road.trips === 0) {
    const i = st.roads.indexOf(road);
    if (i >= 0) st.roads.splice(i, 1);
    return;
  }
  road.removed = true;
}

/** Fade removed roads and drop the faded ones (each tick, after the routes). */
export function stepRoads(st: EconState, dt: number): void {
  const roads = st.roads;
  for (let i = roads.length - 1; i >= 0; i--) {
    const r = roads[i]!;
    if (!r.removed) continue;
    r.fade -= dt / ROAD.fadeS;
    if (r.fade <= 0) roads.splice(i, 1);
  }
}
