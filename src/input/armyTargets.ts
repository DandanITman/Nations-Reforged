// Target picking for army orders, Dig In and Disarm (docs/TECH.md sections 24.2, 24.4 and 24.7): what each
// order needs (a region, a city, cities in turn, a point, a circle, an area, a line, a route, a squad, or nothing),
// the order built from a pick, and the picking math (cities and relics at a ground point, seen enemy traps,
// Hold Area radius, drag facing, drawn lines). Plain functions over sim data, no DOM.

import type { Vec2 } from '../core/math';
import { ARMY, attackAreaRadius, type ArmyOrderKind } from '../data/armies';
import { hostile } from '../sim/cities';
import { objectiveAt } from '../sim/objectives';
import type { ArmyOrder, City, Relic, Squad, Trap } from '../sim/types';
import type { World } from '../sim/World';
import { trapVisible } from './trapPick';

/** What an order's target is picked as. */
export type TargetMode =
  | 'none'
  | 'region'
  | 'city'
  | 'cities'
  | 'point'
  | 'circle'
  | 'area'
  | 'facing'
  | 'line'
  | 'route'
  | 'squad';

/** Target mode of every army order (TECH 24.7). */
export const TARGET_MODE: Record<ArmyOrderKind, TargetMode> = {
  none: 'none',
  attackRegion: 'area',
  defendRegion: 'region',
  conquer: 'city',
  chainConquest: 'cities',
  captureObjective: 'point',
  siege: 'city',
  holdArea: 'circle',
  defendCity: 'city',
  digIn: 'facing',
  frontLine: 'line',
  patrol: 'route',
  raid: 'region',
  escort: 'squad',
  retreat: 'none',
  autoScout: 'none',
};

/** Cursor hint while picking the target of `kind` (`picked`: cities or route points picked so far). */
export function targetHint(kind: ArmyOrderKind, picked = 0): string {
  switch (TARGET_MODE[kind]) {
    case 'region':
      return 'Click a region on the map or the minimap';
    case 'city':
      return kind === 'defendCity' ? 'Click one of your cities' : 'Click an enemy city';
    case 'cities':
      return picked > 0 ? `${picked} picked: click the next city, Enter or right click to send` : 'Click enemy cities in order';
    case 'point':
      return 'Click an objective or a point';
    case 'circle':
      return `Drag a circle to hold (a click holds ${ARMY.holdRadius} m)`;
    case 'area':
      return 'Click the ground to attack everything in the circle';
    case 'facing':
      return 'Click where to dig in, or drag toward the enemy';
    case 'line':
      return picked > 0 ? 'Click more points, Enter or right click to send' : 'Drag the front line on the ground';
    case 'route':
      return picked > 0 ? 'Click more points, Enter or right click to send' : 'Drag the patrol route, or click its points';
    case 'squad':
      return 'Click the squad to escort';
    case 'none':
      return '';
  }
}

/** A picked target. */
export type OrderTarget =
  | { mode: 'none' }
  | { mode: 'region'; region: number }
  | { mode: 'city'; city: number }
  | { mode: 'cities'; cities: readonly number[] }
  | { mode: 'point'; x: number; z: number }
  | { mode: 'circle'; x: number; z: number; r: number }
  | { mode: 'area'; x: number; z: number; r: number }
  | { mode: 'facing'; x: number; z: number; facing: number }
  | { mode: 'line'; points: readonly Vec2[] }
  | { mode: 'route'; points: readonly Vec2[] }
  | { mode: 'squad'; squad: number };

const pts = (list: readonly Vec2[]): Vec2[] => list.map((p) => ({ x: p.x, z: p.z }));

/** The ArmyOrder for `kind` with a picked target, or null when the target does not fit the order. */
export function makeOrder(kind: ArmyOrderKind, push: boolean, t: OrderTarget): ArmyOrder | null {
  if (t.mode !== TARGET_MODE[kind]) return null;
  switch (t.mode) {
    case 'none':
      if (kind === 'retreat') return { kind: 'retreat' };
      if (kind === 'autoScout') return { kind: 'autoScout' };
      return { kind: 'none' };
    case 'region':
      if (t.region < 0) return null;
      if (kind === 'defendRegion') return { kind: 'defendRegion', region: t.region };
      return { kind: 'raid', region: t.region };
    case 'city':
      if (t.city < 0) return null;
      if (kind === 'conquer') return { kind: 'conquer', city: t.city };
      if (kind === 'siege') return { kind: 'siege', city: t.city };
      return { kind: 'defendCity', city: t.city };
    case 'cities':
      return t.cities.length > 0 ? { kind: 'chainConquest', cities: t.cities.slice() } : null;
    case 'point':
      return { kind: 'captureObjective', x: t.x, z: t.z };
    case 'circle':
      return { kind: 'holdArea', x: t.x, z: t.z, r: t.r };
    case 'area':
      return Number.isFinite(t.x) && Number.isFinite(t.z) && t.r > 0 ? { kind: 'attackRegion', x: t.x, z: t.z, r: t.r } : null;
    case 'facing':
      return { kind: 'digIn', x: t.x, z: t.z, facing: t.facing };
    case 'line':
      return t.points.length >= 2 ? { kind: 'frontLine', points: pts(t.points), push } : null;
    case 'route':
      return t.points.length >= 2 ? { kind: 'patrol', points: pts(t.points) } : null;
    case 'squad':
      return t.squad >= 0 ? { kind: 'escort', squad: t.squad } : null;
  }
}

// ---- Picking math ----

/**
 * The Attack Area circle radius (m) for army `army` of `player`, or for Send All (-1) the widest of the
 * player's armies (each army's order then carries that radius).
 */
export function areaRadiusFor(world: World, player: number, army: number): number {
  let squads = 0;
  for (const a of world.armies) {
    if (a.owner !== player || (army >= 0 && a.id !== army)) continue;
    squads = Math.max(squads, a.squads.length);
  }
  return attackAreaRadius(squads);
}

/** Hold Area radius limits for a drag (m). */
export const HOLD_MIN = 12;
export const HOLD_MAX = 160;
/** A press that moved less than this on the ground (m) is a click, not a drag. */
export const DRAG_MIN_M = 4;

/** Hold Area radius for a press at (cx, cz) released at (x, z): the default for a click, else the drag length. */
export function holdRadius(cx: number, cz: number, x: number, z: number): number {
  const d = Math.hypot(x - cx, z - cz);
  if (d < DRAG_MIN_M) return ARMY.holdRadius;
  return Math.min(HOLD_MAX, Math.max(HOLD_MIN, d));
}

/**
 * Facing along a drag from (ax, az) to (bx, bz): forward(f) = (sin f, cos f), so f = atan2(dx, dz).
 * `fallback` (the camera's yaw: away from the camera) when the drag is shorter than DRAG_MIN_M.
 */
export function dragFacing(ax: number, az: number, bx: number, bz: number, fallback: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  if (dx * dx + dz * dz < DRAG_MIN_M * DRAG_MIN_M) return fallback;
  return Math.atan2(dx, dz);
}

/** A drawn line takes a new point once the cursor is this far from the last one (m). */
export const LINE_STEP = 6;
/** Most points a sent line or route keeps, and the simplify tolerance (m). */
export const LINE_MAX_POINTS = 24;
export const LINE_TOLERANCE = 3;
/** A drawn line shorter than this (m) counts as a click. */
export const LINE_MIN_LENGTH = 12;

/** Add (x, z) to a line being drawn when it is at least `step` from the last point. True when added. */
export function addLinePoint(points: Vec2[], x: number, z: number, step = LINE_STEP): boolean {
  const last = points[points.length - 1];
  if (last !== undefined && Math.hypot(x - last.x, z - last.z) < step) return false;
  points.push({ x, z });
  return true;
}

/** Total length of a polyline (m). */
export function lineLength(points: readonly Vec2[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i++) n += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z);
  return n;
}

/** Distance from p to the segment a-b. */
function segDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

/**
 * A drawn polyline simplified (Douglas-Peucker within `tolerance` m; the tolerance grows until at most
 * `max` points are left). Ends are kept. New point objects.
 */
export function simplifyLine(points: readonly Vec2[], tolerance = LINE_TOLERANCE, max = LINE_MAX_POINTS): Vec2[] {
  if (points.length <= 2) return pts(points);
  let tol = tolerance;
  for (let pass = 0; pass < 12; pass++) {
    const keep = new Uint8Array(points.length);
    keep[0] = 1;
    keep[points.length - 1] = 1;
    const stack: number[] = [0, points.length - 1];
    while (stack.length > 0) {
      const b = stack.pop()!;
      const a = stack.pop()!;
      let best = -1;
      let bestD = tol;
      for (let i = a + 1; i < b; i++) {
        const d = segDist(points[i]!, points[a]!, points[b]!);
        if (d > bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best >= 0) {
        keep[best] = 1;
        stack.push(a, best, best, b);
      }
    }
    const out: Vec2[] = [];
    for (let i = 0; i < points.length; i++) if (keep[i]) out.push({ x: points[i]!.x, z: points[i]!.z });
    if (out.length <= max) return out;
    tol *= 1.6;
  }
  // Still too many: keep evenly spaced points.
  const out: Vec2[] = [];
  for (let k = 0; k < max; k++) {
    const p = points[Math.round((k * (points.length - 1)) / (max - 1))]!;
    out.push({ x: p.x, z: p.z });
  }
  return out;
}

/** A city counts as clicked within its Town Hall's footprint grown by this (m) when no territory says so. */
export const CITY_PICK_PAD = 14;

/**
 * The city at a ground point: the one whose territory holds it, else the one whose Town Hall stands within
 * its footprint plus CITY_PICK_PAD (ruined capitals have no land). Null when none.
 */
export function cityAtPoint(world: World, x: number, z: number): City | null {
  const id = world.territory.cityAt(x, z);
  if (id >= 0) {
    const c = world.getCity(id);
    if (c) return c;
  }
  let best: City | null = null;
  let bestD = Infinity;
  for (const c of world.cities) {
    const hall = world.getBuilding(c.townHall);
    const hx = hall ? hall.x : c.x;
    const hz = hall ? hall.z : c.z;
    const reach = (hall ? Math.max(hall.w, hall.d) * 0.5 : 0) + CITY_PICK_PAD;
    const d = Math.hypot(x - hx, z - hz);
    if (d <= reach && d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/**
 * The city at a ground point as `viewer` may know it: a hostile city it has never seen counts only where
 * the viewer has explored the ground, so the cursor never finds a city hidden under the fog. Null when none.
 */
export function cityAtPointFor(world: World, viewer: number, x: number, z: number): City | null {
  const c = cityAtPoint(world, x, z);
  if (c && hostile(world, viewer, c.owner) && !cityKnown(world, viewer, c) && !world.vision.explored(viewer, x, z)) return null;
  return c;
}

/** True when `viewer` knows of the city: its own, an ally's, or one whose Town Hall it has seen. */
export function cityKnown(world: World, viewer: number, c: City): boolean {
  if (!hostile(world, viewer, c.owner)) return true;
  const hall = world.getBuilding(c.townHall);
  return hall !== undefined && world.vision.buildingSeen(viewer, hall);
}

/** Why `c` cannot be the target of `kind` for `player` ('' when it can). */
export function cityTargetProblem(world: World, player: number, kind: ArmyOrderKind, c: City): string {
  if (kind === 'defendCity') {
    if (c.ruined) return 'That city is in ruins';
    return hostile(world, player, c.owner) ? 'Pick one of your cities' : '';
  }
  if (!hostile(world, player, c.owner)) return 'Pick an enemy city';
  if (c.ruined) return 'That city is in ruins';
  if (!cityKnown(world, player, c)) return 'Scout that city first';
  return '';
}

/** Capture Objective snaps to an objective whose site is within this of the click (m). */
export const OBJECTIVE_SNAP = 12;

/** The point Capture Objective marches to for a click at (x, z): the objective there, else the point itself. */
export function objectivePoint(world: World, x: number, z: number): { x: number; z: number; objective: number } {
  const o = objectiveAt(world, x, z, OBJECTIVE_SNAP);
  return o ? { x: o.x, z: o.z, objective: o.id } : { x, z, objective: -1 };
}

/** Click radius around a relic on the ground (m). */
export const RELIC_PICK = 3.5;

/** The relic lying on the ground nearest (x, z) within `r`, that `viewer` has explored the ground of. */
export function relicAt(world: World, viewer: number, x: number, z: number, r = RELIC_PICK): Relic | null {
  let best: Relic | null = null;
  let bestD = r * r;
  for (const rel of world.relics) {
    if (rel.carrier >= 0 || rel.temple >= 0) continue;
    const d = (rel.x - x) ** 2 + (rel.z - z) ** 2;
    if (d > bestD || !world.vision.explored(viewer, rel.x, rel.z)) continue;
    bestD = d;
    best = rel;
  }
  return best;
}

/** The relic housed in temple `building`, or null. */
export function relicInTemple(world: World, building: number): Relic | null {
  for (const rel of world.relics) if (rel.temple === building) return rel;
  return null;
}

/** Click radius around a trap marker (m) when disarming. */
export const TRAP_DISARM_PICK = 4;

/** The enemy trap `viewer` has seen nearest (x, z) within TRAP_DISARM_PICK, or null. */
export function enemyTrapAt(world: World, viewer: number, x: number, z: number): Trap | null {
  let best: Trap | null = null;
  let bestD = TRAP_DISARM_PICK * TRAP_DISARM_PICK;
  for (const t of world.traps) {
    if (!hostile(world, viewer, t.owner) || !trapVisible(t, viewer)) continue;
    const d = (t.x - x) ** 2 + (t.z - z) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

/** True when the viewer has seen any enemy trap (Disarm has something to do). */
export function anyEnemyTrapSeen(world: World, viewer: number): boolean {
  for (const t of world.traps) if (hostile(world, viewer, t.owner) && trapVisible(t, viewer)) return true;
  return false;
}

/** True for squads that can disarm traps: engineers, and scouts (3 times slower, TECH 24.4). */
export function canDisarm(sq: Squad): boolean {
  return sq.type.special === 'engineer' || sq.type.role === 'scout';
}

/** True for a squad that carries a relic (a priest with one). */
export function carriesRelic(world: World, sq: Squad): boolean {
  for (const rel of world.relics) if (rel.carrier === sq.id) return true;
  return false;
}

/** A military squad standing idle outside any army: not moving, not fighting, not retreating, not sheltered. */
export function isIdleMilitary(sq: Squad): boolean {
  if ((sq.type.role !== 'military' && sq.type.role !== 'supply') || sq.destroyed || sq.army >= 0 || sq.garrison >= 0) return false;
  if (sq.moving || sq.engaged || sq.target >= 0 || sq.targetBuilding >= 0 || sq.retreating) return false;
  if (sq.order.kind !== 'hold') return false;
  for (const so of sq.soldiers) if (so.alive) return true;
  return false;
}

/** Ids of `player`'s idle military squads, in id order, into `out` (cleared first). */
export function idleMilitaryIds(world: World, player: number, out: number[]): number[] {
  out.length = 0;
  for (const sq of world.squads) if (sq.owner === player && isIdleMilitary(sq)) out.push(sq.id);
  out.sort((a, b) => a - b);
  return out;
}

/** Ids of `player`'s living military squads (Ctrl + A), not sheltered, into `out` (cleared first). */
export function militaryIds(world: World, player: number, out: number[]): number[] {
  out.length = 0;
  for (const sq of world.squads) {
    if (sq.owner !== player || (sq.type.role !== 'military' && sq.type.role !== 'supply') || sq.destroyed || sq.garrison >= 0) continue;
    for (const so of sq.soldiers) {
      if (so.alive) {
        out.push(sq.id);
        break;
      }
    }
  }
  return out;
}

/**
 * Home: the next own city after `last` (by id, the capital first), for cycling. -1 when the player has none.
 */
export function nextCity(world: World, player: number, last: number): number {
  const ids: number[] = [];
  let capital = -1;
  for (const c of world.cities) {
    if (c.owner !== player || c.ruined) continue;
    if (c.capital) capital = c.id;
    else ids.push(c.id);
  }
  ids.sort((a, b) => a - b);
  if (capital >= 0) ids.unshift(capital);
  if (ids.length === 0) return -1;
  const i = ids.indexOf(last);
  return i < 0 ? ids[0]! : ids[(i + 1) % ids.length]!;
}
