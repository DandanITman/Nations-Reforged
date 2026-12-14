// Shots at structures and field works (docs/TECH.md sections 23.2 and 30): siege engines, field guns
// and fire pot throwers aim at the nearest face of their target, a little inside it, with a scatter
// that grows with distance and shrinks with the weapon's accuracy. Round shot keeps its own, tighter
// error on a standing target. Play-test round 12 ("cannons were not doing much" at a city): a gun lays
// on an enemy tower that shoots at it, else on the piece that stands in the way of its target (the
// ball would strike that anyway), and a ball that strikes a structure sends splinters into the enemy
// men on and behind the face it hits (wall walk defenders too). Play-test round 13 (conquer): a shot at a
// building is a hit or a miss rolled at launch by range (siegeHitChance), a miss sailing over or falling
// short where it shows; the gun stays on its piece (no turning on towers).

import { baseHp } from '../../data/counters';
import type { RangedWeaponDef } from '../../data/weapons';
import { fieldworkTop } from '../fieldworks/damage';
import type { Building, Fieldwork, Soldier, Squad } from '../types';
import type { World } from '../World';
import { FORCE_SHOT, SCATTER_K } from './constants';
import { killMen, markAttacked, markShotAt, struck, takeHp } from './damage';
import { flightTime, launch } from './projectiles';
import { len, segDist2 } from './scan';
import { liveShot, siegeStateOf } from './siegeState';
import { foe } from './sides';
import { combatStateOf, type CombatState } from './state';
import { boundRadius, footprintDistance, nearestOnFootprint, segmentEntry, structureTop, type Footprint, type RectPoint } from './structureHits';
import { gauss } from './tables';

/** How far inside the nearest face shots aim (m), at most half the footprint's smaller side. */
const AIM_INSET = 1.5;
/** Bolts strike the face at this height at most (m), or half the target's height. */
const BOLT_FACE_Y = 1.5;
/**
 * Round shot at a structure (play-test round 12): a laid gun on a target that does not move walks its
 * shots onto it, so the error is SHOT_WALL_K x distance + SHOT_WALL_SD m (1.6 m at 73 m; was the field
 * error 0.03 x distance + 1, 3.2 m, which sent half the shots at a 6 m gate into its neighbours).
 */
const SHOT_WALL_K = 0.015;
const SHOT_WALL_SD = 0.5;
/**
 * Splinters (play-test round 12): an enemy man within SPLINTER_R (m, in plan) of the point where a ball
 * strikes a structure is hit with SPLINTER_P x (1 - d / SPLINTER_R) of a man's worth (round 13b: as
 * HP off his squad's pool, shotSplinters). Men on the wall walk stand 1 to 3 m inside the face.
 */
const SPLINTER_R = 4;
const SPLINTER_P = 0.6;
/**
 * Play-test round 13 (conquer): an engine's shot at a building is a hit or a miss rolled at launch,
 * not a scatter. The hit chance is HIT_NEAR - HIT_FALL x (distance / range), within [HIT_MIN, HIT_MAX]:
 * 0.85 at 0.85 of the range (where engines stand, constants SIEGE_APPROACH), 0.92 at half range.
 */
const HIT_NEAR = 1.02;
const HIT_FALL = 0.2;
const HIT_MIN = 0.6;
const HIT_MAX = 0.95;
/** A hit lands within about this much of the aim point (m, standard deviation). */
const HIT_SD = 0.2;
/**
 * A visible miss: round shot sails over the piece and comes down MISS_OVER m beyond its far side,
 * MISS_HIGH m over its top there; stones, fire pots and bolts fall short of its face or long behind it
 * by their splash plus MISS_GAP to MISS_GAP + MISS_SPREAD m, up to MISS_SIDE m to either side.
 */
const MISS_OVER = 14;
const MISS_HIGH = 4;
const MISS_GAP = 4;
const MISS_SPREAD = 4;
const MISS_SIDE = 2;

/** Hit chance of an engine shot at a building from `dist` m with a weapon of `range` m (see HIT_NEAR). */
export function siegeHitChance(dist: number, range: number): number {
  const k = range > 0 ? dist / range : 1;
  return Math.min(HIT_MAX, Math.max(HIT_MIN, HIT_NEAR - HIT_FALL * k));
}

const face: RectPoint = { x: 0, z: 0, nx: 0, nz: 0 };
const aim = { x: 0, z: 0 };

/**
 * The point a shot from (sx, sz) aims at on `b` before scatter: its nearest face, a little inside.
 * Written into `out`; returns the distance from the shooter to it.
 */
export function structureAimPoint(b: Footprint, sx: number, sz: number, out: { x: number; z: number }): number {
  nearestOnFootprint(b, sx, sz, face);
  const inset = Math.min(AIM_INSET, 0.5 * Math.min(b.w, b.d));
  out.x = face.x - face.nx * inset;
  out.z = face.z - face.nz * inset;
  return len(out.x - sx, out.z - sz);
}

/**
 * Round shot's aim point on `b` from (sx, sz) (play-test round 12): where the line to its centre enters
 * the footprint, a little inside, so a ball laid on a piece whose nearest corner touches a neighbour
 * still strikes the piece itself. Written into `out`; returns the distance from the shooter to it.
 */
function shotAimPoint(b: Footprint, sx: number, sz: number, out: { x: number; z: number }): number {
  const t = segmentEntry(b, 1, sx, 0, sz, b.x, 0, b.z);
  const dx = b.x - sx;
  const dz = b.z - sz;
  const l = len(dx, dz);
  if (t <= 0 || l < 1e-6) {
    out.x = b.x;
    out.z = b.z;
    return l;
  }
  const inset = Math.min(AIM_INSET, 0.5 * Math.min(b.w, b.d));
  out.x = sx + dx * t + (dx / l) * inset;
  out.z = sz + dz * t + (dz / l) * inset;
  return len(out.x - sx, out.z - sz);
}

/**
 * Shoot `w` from (sx, sy, sz) at footprint `fp` of height `top` (squad `sq`, soldier `shooter`): stones
 * and fire pots lob onto it, bolts fly flat into its face, round shot skims into its foot. The
 * projectile strikes the target (or bursts near it) when it gets there; `work` marks a field work it is
 * aimed at.
 */
function shootAt(
  world: World,
  cs: CombatState,
  sq: Squad,
  shooter: Soldier,
  w: RangedWeaponDef,
  sx: number,
  sy: number,
  sz: number,
  fp: Footprint,
  top: number,
  work: Fieldwork | null,
  aimB: Building | null = null,
): void {
  const kind = w.projectile;
  const dist = kind === 'roundshot' ? shotAimPoint(fp, sx, sz, aim) : structureAimPoint(fp, sx, sz, aim);
  let tx: number;
  let tz: number;
  let lift = 0;
  if (work === null && aimB !== null) {
    // Round 13: a building is hit or missed by a roll (siegeHitChance); a miss lands where it shows.
    const rng = world.rng;
    if (rng.chance(siegeHitChance(dist, w.range))) {
      tx = aim.x + gauss(rng) * HIT_SD;
      tz = aim.z + gauss(rng) * HIT_SD;
    } else {
      const l = Math.max(1e-6, dist);
      const ux = (aim.x - sx) / l;
      const uz = (aim.z - sz) / l;
      const side = rng.range(-MISS_SIDE, MISS_SIDE);
      let along: number;
      if (kind === 'roundshot') {
        along = Math.max(fp.w, fp.d) + MISS_OVER;
        lift = top + MISS_HIGH;
      } else {
        const off = w.splash + MISS_GAP + rng.range(0, MISS_SPREAD);
        // A flat bolt sent long strikes the face anyway (a hit after all): bolts only fall short.
        along = kind === 'bolt' || rng.chance(0.5) ? -(AIM_INSET + off) : Math.max(fp.w, fp.d) + off;
      }
      tx = aim.x + ux * along + uz * side;
      tz = aim.z + uz * along - ux * side;
    }
  } else {
    const sd = kind === 'roundshot' ? SHOT_WALL_K * dist + SHOT_WALL_SD : (1 - w.accuracy) * (SCATTER_K * dist + 1);
    tx = aim.x + gauss(world.rng) * sd;
    tz = aim.z + gauss(world.rng) * sd;
  }
  const ground = world.groundY(tx, tz);
  const ty = lift > 0 ? ground + lift : kind === 'bolt' ? ground + Math.min(BOLT_FACE_Y, top * 0.5) : ground;
  const T = flightTime(kind, len(tx - sx, tz - sz), w.speed);
  launch(world, cs, kind, w, shooter, sq, sx, sy, sz, tx, ty, tz, T, null, null, 'miss', work, aimB);
}

/** Shoot at structure `b` (see shootAt). */
export function shootStructure(
  world: World,
  cs: CombatState,
  sq: Squad,
  shooter: Soldier,
  w: RangedWeaponDef,
  sx: number,
  sy: number,
  sz: number,
  b: Building,
): void {
  shootAt(world, cs, sq, shooter, w, sx, sy, sz, b, structureTop(b), null, b);
}

/** Shoot at field work `f` (see shootAt): the shot strikes it even when it gives no cover. */
export function shootFieldwork(
  world: World,
  cs: CombatState,
  sq: Squad,
  shooter: Soldier,
  w: RangedWeaponDef,
  sx: number,
  sy: number,
  sz: number,
  f: Fieldwork,
): void {
  shootAt(world, cs, sq, shooter, w, sx, sy, sz, f, fieldworkTop(f), f);
}

/**
 * The building a gun of squad `sq` at (gx, gz) with `range` lays on for its structure target `b`
 * (play-test round 12): `b` when the line to it is clear; else the piece another own gun on the same
 * target is battering, when the line to that is clear (one breach opens sooner than three); else the
 * enemy structure nearest the gun on the line to `b` (a flat ball strikes it first). Play-test round 13
 * (conquer): a gun no longer turns on a tower that shoots at it; it keeps on its breach piece and only
 * leaves it for a structure that blocks the shot.
 */
export function gunShot(world: World, cs: CombatState, sq: Squad, b: Building, gx: number, gz: number, range: number): Building {
  const way = inTheWay(world, cs, sq, b, gx, gz);
  if (way === null) return b;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const o = squads[q]!;
    if (o === sq || o.destroyed || o.owner !== sq.owner || o.targetBuilding !== sq.targetBuilding || o.gun === null) continue;
    const p = liveShot(world, o);
    if (p === null || p === b || footprintDistance(p, gx, gz) > range || inTheWay(world, cs, sq, p, gx, gz) !== null) continue;
    return p;
  }
  return way;
}

/**
 * Round 13b (siegetune): true when a gun of squad `sq` at (gx, gz) has a clear line in plan to `b`: no
 * other enemy structure stands between (the assault order and the gun's stand pick targets by it).
 */
export function clearShot(world: World, sq: Squad, b: Building, gx: number, gz: number): boolean {
  return inTheWay(world, combatStateOf(world), sq, b, gx, gz) === null;
}

/** The enemy structure (not `b`) nearest (gx, gz) on the line to `b`'s aim point, in plan, or null. */
function inTheWay(world: World, cs: CombatState, sq: Squad, b: Building, gx: number, gz: number): Building | null {
  const list = siegeStateOf(world).structures;
  shotAimPoint(b, gx, gz, aim);
  let best: Building | null = null;
  let bestT = 2;
  for (let i = 0; i < list.length; i++) {
    const s = list[i]!;
    if (s === b || s.state === 'razed' || s.concealed || !foe(cs, s.owner, sq.owner)) continue;
    const r = boundRadius(s) + 0.5;
    if (segDist2(s.x, s.z, gx, gz, aim.x, aim.z) > r * r) continue;
    // In plan only: the ball flies lower than any wall.
    const t = segmentEntry(s, 1, gx, 0, gz, aim.x, 0, aim.z);
    if (t >= 0 && t < bestT) {
      bestT = t;
      best = s;
    }
  }
  return best;
}

/** Splinter damage per squad (scratch): the squads struck, their summed share of a man, and the man nearest the strike. */
const splSq: Squad[] = [];
const splSum: number[] = [];
const splNear: Soldier[] = [];
const splNearD: number[] = [];

/**
 * Splinters of a ball (weapon `w`, owner `owner`, fired by `shooter` or null for a structure) striking
 * a structure at (x, z): every enemy man within SPLINTER_R, on the wall walk or on the ground, is struck.
 * Round 13b (siegetune): no kill roll; each squad's HP pool takes, for each of its men there, SPLINTER_P
 * x (1 - d / SPLINTER_R) of what the old roll took on average (a man's HP x killShare, half a man's HP
 * on a wound), through takeHp, and the men nearest the strike die when it breaks a chunk.
 */
export function shotSplinters(world: World, shooter: Squad | null, owner: number, w: RangedWeaponDef, x: number, z: number): void {
  const cs = combatStateOf(world);
  const hash = cs.hash;
  const n = hash.query(x, z, SPLINTER_R + cs.maxRadius, cs.nbuf);
  splSq.length = 0;
  splSum.length = 0;
  splNear.length = 0;
  splNearD.length = 0;
  for (let k = 0; k < n; k++) {
    const j = cs.nbuf[k]!;
    const so = cs.items[j]!;
    const sq = cs.itemSquad[j]!;
    if (!so.alive || !foe(cs, sq.owner, owner)) continue;
    const d = len(hash.xs[j]! - x, hash.zs[j]! - z);
    if (d > SPLINTER_R) continue;
    let s = splSq.indexOf(sq);
    if (s < 0) {
      s = splSq.length;
      splSq.push(sq);
      splSum.push(0);
      splNear.push(so);
      splNearD.push(d);
    }
    splSum[s] = splSum[s]! + SPLINTER_P * (1 - d / SPLINTER_R);
    if (d < splNearD[s]!) {
      splNearD[s] = d;
      splNear[s] = so;
    }
  }
  const man = w.killShare + (1 - w.killShare) * 0.5;
  for (let s = 0; s < splSq.length; s++) {
    const sq = splSq[s]!;
    if (shooter !== null) markAttacked(world, sq, shooter);
    else markShotAt(world, sq);
    const killed = takeHp(world, sq, splSum[s]! * man * baseHp(sq.type));
    if (killed > 0) killMen(world, cs, sq, killed, splNear[s]!, x, z, shooter, 'roundshot', x, z, FORCE_SHOT);
    else struck(world, cs, splNear[s]!, sq, 'roundshot');
  }
  splSq.length = 0;
  splNear.length = 0;
}
