// The city square and its capture bar (docs/TECH.md section 23.2, GDD 7.3 and 13.1). One pass over
// the squads counts, for every city, the enemy infantry and the defenders in its square and the
// soldiers at its water point. A walled city's square counts only soldiers standing inside its wall
// rings (TECH 30). Then each bar fills at min(1, soldiers / fullCompany) / time per second for one
// enemy player while no defender stands in the square, holds while defenders do, and drains at
// 1 / time per second otherwise (also while the city is shielded, or a capital whose Town Hall still
// stands above its broken floor). A full bar flips the city; a capital is captured the same way and its
// owner is out (play-test round 12: capitals are taken, not destroyed).

import { CAPTURE, WATER } from '../../data/forts';
import { squadCombatOf, type SquadCombat } from '../combat/state';
import { circleSide, cityInside, insideAt, type Inside } from '../forts/inside';
import type { City, Squad } from '../types';
import type { World } from '../World';
import { flipCity } from './flip';
import { hallFloor } from './hall';
import type { CaptureState, CityCap } from './state';

/** Squads whose anchor is farther than this beyond a circle are not looked at more closely (m). */
export const SQUAD_REACH = 30;
const SQUARE_R = CAPTURE.squareRadius;
const SQUARE_REACH2 = (CAPTURE.squareRadius + SQUAD_REACH) ** 2;
const HOLD_R = WATER.holdRadius;
const HOLD_REACH2 = (WATER.holdRadius + SQUAD_REACH) ** 2;

/** Infantry: foot soldiers that are not siege or gun crews (TECH 23.2: only they capture). */
export const isInfantry = (sq: Squad): boolean =>
  sq.type.role === 'military' && sq.type.mount === 'none' && sq.type.gun === null;

/**
 * Living soldiers of `sq` within `r` of (x, z). The living block's circle from this tick's combat
 * snapshot (centroid and radius) settles squads wholly inside or outside without visiting soldiers.
 */
export function countIn(sq: Squad, sc: SquadCombat, x: number, z: number, r: number): number {
  const dx = sc.cx - x;
  const dz = sc.cz - z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d - sc.radius > r) return 0;
  if (d + sc.radius <= r) return sc.alive;
  return countWithin(sq, x, z, r * r);
}

/** Living soldiers of `sq` within sqrt(r2) of (x, z). */
function countWithin(sq: Squad, x: number, z: number, r2: number): number {
  let n = 0;
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) {
    const so = s[i]!;
    if (!so.alive) continue;
    const dx = so.pos.x - x;
    const dz = so.pos.z - z;
    if (dx * dx + dz * dz <= r2) n++;
  }
  return n;
}

/**
 * Living soldiers of `sq` within `r` of (x, z) that stand inside `region` (a walled city's square). A
 * block wholly inside or outside the walls is settled from its circle; only blocks across the wall
 * are tested man by man.
 */
export function countInside(sq: Squad, sc: SquadCombat, x: number, z: number, r: number, region: Inside): number {
  const dx = sc.cx - x;
  const dz = sc.cz - z;
  if (Math.sqrt(dx * dx + dz * dz) - sc.radius > r) return 0;
  const side = circleSide(region, sc.cx, sc.cz, sc.radius);
  if (side < 0) return 0;
  if (side > 0) return countIn(sq, sc, x, z, r);
  const r2 = r * r;
  let n = 0;
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) {
    const so = s[i]!;
    if (!so.alive) continue;
    const ex = so.pos.x - x;
    const ez = so.pos.z - z;
    if (ex * ex + ez * ez <= r2 && insideAt(region, so.pos.x, so.pos.z)) n++;
  }
  return n;
}

/**
 * True when every walkable nav cell the circle of `r` round (x, z) touches lies inside `region`: then
 * nobody can stand in the circle outside the walls, and the plain circle count is exact.
 */
function circleInside(world: World, region: Inside, x: number, z: number, r: number): boolean {
  const nav = world.map.nav;
  const cell = nav.cell;
  const r2 = r * r;
  const cx0 = Math.floor((x - r) / cell);
  const cx1 = Math.floor((x + r) / cell);
  const cz0 = Math.floor((z - r) / cell);
  const cz1 = Math.floor((z + r) / cell);
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      if (!nav.inBounds(cx, cz)) continue;
      const nx = Math.max(cx * cell, Math.min(x, (cx + 1) * cell));
      const nz = Math.max(cz * cell, Math.min(z, (cz + 1) * cell));
      if ((nx - x) * (nx - x) + (nz - z) * (nz - z) > r2) continue;
      if (nav.terrainSpeed(nav.index(cx, cz)) === 0) continue;
      const i = cx - region.cx0;
      const j = cz - region.cz0;
      if (i < 0 || j < 0 || i >= region.w || j >= region.h || region.mask[j * region.w + i] !== 1) return false;
    }
  }
  return true;
}

/**
 * Bring a city's wall region up to date (TECH 30): the ground inside its rings (cached by sim/forts),
 * and whether the square needs testing against it soldier by soldier.
 */
export function refreshRegion(world: World, city: City, cap: CityCap): void {
  const region = cityInside(world, city);
  if (region === cap.region && cap.clipX === cap.sx && cap.clipZ === cap.sz) return;
  cap.region = region;
  cap.clipX = cap.sx;
  cap.clipZ = cap.sz;
  cap.clip = region !== null && !circleInside(world, region, cap.sx, cap.sz, SQUARE_R) ? region : null;
}

/**
 * True when (x, z) lies in the city's square: within CAPTURE.squareRadius of the Town Hall and, for a
 * walled city, inside its wall rings (TECH 30). For the army brain, the AI and the UI.
 */
export function inSquare(world: World, city: City, x: number, z: number): boolean {
  const th = world.getBuilding(city.townHall);
  const sx = th !== undefined ? th.x : city.x;
  const sz = th !== undefined ? th.z : city.z;
  if ((x - sx) * (x - sx) + (z - sz) * (z - sz) > SQUARE_R * SQUARE_R) return false;
  const region = cityInside(world, city);
  return region === null || insideAt(region, x, z);
}

/**
 * Tally this tick's squares and water points. Civil units and routed squads count for nobody;
 * defeated players do not capture; the neutral side (raiders) neither captures nor cuts water, but
 * neutral garrisons defend their city-states.
 */
export function tally(world: World, st: CaptureState): void {
  const caps = st.caps;
  const n = caps.length;
  for (let k = 0; k < n; k++) {
    const cap = caps[k]!;
    cap.attackers.fill(0);
    cap.defenders = 0;
    cap.waterEnemies = 0;
    cap.waterDefenders = 0;
  }
  if (n === 0) return;
  const squads = world.squads;
  const states = world.playerStates;
  const players = world.players;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.type.role !== 'military' || sq.retreating) continue;
    const owner = sq.owner;
    const ps = states[owner];
    if (ps === undefined) continue;
    const neutral = players[owner]?.neutral === true;
    const capture = !ps.defeated && sq.type.mount === 'none' && sq.type.gun === null && !neutral;
    const ax = sq.anchor.x;
    const az = sq.anchor.z;
    let sc: SquadCombat | null = null;
    for (let k = 0; k < n; k++) {
      const cap = caps[k]!;
      const ally = cap.allied[owner] === 1;
      let dx = ax - cap.sx;
      let dz = az - cap.sz;
      if (dx * dx + dz * dz < SQUARE_REACH2 && (ally || capture)) {
        sc ??= squadCombatOf(sq);
        const clip = cap.clip;
        const c = clip === null ? countIn(sq, sc, cap.sx, cap.sz, SQUARE_R) : countInside(sq, sc, cap.sx, cap.sz, SQUARE_R, clip);
        if (ally) cap.defenders += c;
        else cap.attackers[owner] = cap.attackers[owner]! + c;
      }
      if (cap.wx === cap.wx) {
        dx = ax - cap.wx;
        dz = az - cap.wz;
        if (dx * dx + dz * dz < HOLD_REACH2) {
          sc ??= squadCombatOf(sq);
          const c = countIn(sq, sc, cap.wx, cap.wz, HOLD_R);
          if (ally) cap.waterDefenders += c;
          else if (!neutral) cap.waterEnemies += c;
        }
      }
    }
  }
}

/** True while the bar cannot fill for anyone: shielded, or a capital whose Town Hall is not yet breached. */
export function captureBlocked(world: World, city: City): boolean {
  if (world.time < city.shieldUntil) return true;
  return city.capital && !hallBreached(world, city);
}

/**
 * A capital's Town Hall is burnt down to its broken floor, CAPTURE.hallBreakShare of its integrity (or
 * gone). Play-test round 12: an army burns a capital's hall to that floor (damage never takes it lower,
 * sim/capture/hall.ts), then takes the city like any other.
 */
export function hallBreached(world: World, city: City): boolean {
  const th = world.getBuilding(city.townHall);
  if (th === undefined || th.state === 'razed' || !(th.maxIntegrity > 0)) return true;
  return th.integrity <= hallFloor(th) + 1e-6;
}

/** The enemy player filling (or about to fill) the bar: the current capturer while present, else the strongest. */
function leadAttacker(city: City, cap: CityCap): number {
  const att = cap.attackers;
  if (city.capturer >= 0 && city.capturer < att.length && att[city.capturer]! > 0) return city.capturer;
  let best = -1;
  let most = 0;
  for (let p = 0; p < att.length; p++) {
    if (att[p]! > most) {
      most = att[p]!;
      best = p;
    }
  }
  return best;
}

/** Drain the bar at the full rate; it lets go of its capturer when empty. */
function drain(city: City, dt: number): void {
  if (city.capture <= 0) {
    city.capture = 0;
    city.capturer = -1;
    return;
  }
  city.capture = Math.max(0, city.capture - dt / CAPTURE.time);
  if (city.capture === 0) city.capturer = -1;
}

/** One tick of a city's capture bar. Returns true when the city fell (flipped; a capital's owner is out). */
export function stepBar(world: World, city: City, cap: CityCap, dt: number): boolean {
  const p = leadAttacker(city, cap);
  if (p < 0 || captureBlocked(world, city)) {
    drain(city, dt);
    return false;
  }
  if (cap.defenders > 0) return false;
  if (city.capturer !== p) {
    // Another player's bar empties before this one starts its own.
    if (city.capturer >= 0 && city.capture > 0) {
      drain(city, dt);
      return false;
    }
    city.capturer = p;
    city.capture = 0;
    world.events.push({ kind: 'captureStart', city: city.id, owner: city.owner, by: p, x: city.x, z: city.z }, world.tick);
  }
  const share = Math.min(1, cap.attackers[p]! / CAPTURE.fullCompany);
  city.capture = Math.min(1, city.capture + (share / CAPTURE.time) * dt);
  if (city.capture < 1) return false;
  flipCity(world, city, p);
  cap.holdT = 0;
  return true;
}
