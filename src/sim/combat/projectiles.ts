// Projectiles (docs/TECH.md sections 15.3, 15.5 and 23.2). Arrows and sling stones fly real
// ballistic arcs and bullets and bolts nearly flat to a target point fixed at launch. Play-test round
// 13 (Rise of Nations style): the one hit roll is made at launch; a hit takes its damage off the
// target squad's HP pool on arrival (its man, or the man of his squad nearest the point when he died in
// flight), else the projectile ends on the ground. A bolt that strikes its man can go on through a
// second one. Fire pots and siege stones lob high and burst: every structure within `splash` takes the
// hit and every enemy squad with men in it takes pool damage. Round shot flies a flat arc to its aim
// point, then skips and rolls on (play-test round 8); a ball that hit strikes the first enemy man under
// it, its squad loses the men nearest the ball's line, and enemy squads close by take half. No friendly
// fire. Every man a missile strikes gets an `impact` event before his `death` or `wound`. Round shot,
// bolts, stones and fire pots strike the first enemy structure or solid field work on their way (and
// the building they were aimed at), and bursts hurt the works and every building in their splash
// (TECH 24.4, play-test round 2).
// Structures (towers, Town Halls, forts) shoot through the same code. Enemies are hostile owners
// (teams, sides.ts); a man who sheltered in a Town Hall while the shot flew is not hit.

import { clamp } from '../../core/math';
import { INCENDIARY } from '../../data/abilities';
import { BURN } from '../../data/castle';
import { DIST_SCALE } from '../../data/units';
import type { ProjectileKind, RangedWeaponDef } from '../../data/weapons';
import { incendiary, pilumHit } from '../abilities/hooks';
import { naftFire, naftIgnite } from '../nations/egypt';
import { isStructure } from '../structures';
import type { Building, Fieldwork, Projectile, RangedResult, Soldier, Squad, StructureHitCause } from '../types';
import type { World } from '../World';
import { counter } from '../../data/counters';
import {
  BOLT_LANE,
  BOLT_MEN,
  BOLT_ONWARD,
  BOLT_PASS,
  FIREPOT_ANGLE,
  FORCE_ARROW,
  FORCE_BOLT,
  FORCE_BULLET,
  FORCE_FIRE,
  FORCE_SHOT,
  FORCE_SLING,
  FORCE_STONE,
  GRAVITY,
  HIT_DUR,
  SHOT_BOUNCE_MIN_VY,
  SHOT_BOUNCE_VY,
  SHOT_HIT_R,
  SHOT_LOW,
  SHOT_MAN_LOSS,
  SHOT_MAX_SKIPS,
  SHOT_MIN_SPEED,
  SHOT_ROLL_DECEL,
  SHOT_REDIRECT,
  SHOT_ROLL_HURT,
  SHOT_ROLL_LOSS,
  SHOT_ROLL_STOP,
  SHOT_SKIP_KEEP,
  SHOT_SPLASH,
  SHOT_SPLASH_SHARE,
  STONE_ANGLE,
  SUPPRESS_ARROW,
  SUPPRESS_BULLET,
  SUPPRESS_R_SHOT,
  SUPPRESS_R_SMALL,
  SUPPRESS_SHOT,
  TARGET_Y_FOOT,
  TARGET_Y_MOUNTED,
} from './constants';
import { ignite } from './burning';
import { addFire } from './torches';
import { killMen, knockDown, markAttacked, markShotAt, struck, takeHp } from './damage';
import { hitFieldwork, stopsShots, workEntry } from './fieldworkHits';
import { foe } from './sides';
import { shotSplinters } from './siegeShots';
import { siegeStateOf } from './siegeState';
import { isDown, squadCombatOf, type CombatState, type Flight } from './state';
import { len, segDist2 } from './scan';
import { boundRadius, deathCauseOf, footprintDistance, hitCauseOf, hitStructure, segmentEntry, structureTop, weaponStructure } from './structureHits';
import { armorBonus } from './gear';
import { armorDeflect, hitLook, mounted, shooterClass, shotOn, type ShotHit } from './tables';
import { onWall, wallLift, wallPieceOf } from './wallMen';

const TAN_STONE = Math.tan(STONE_ANGLE);
const TAN_FIREPOT = Math.tan(FIREPOT_ANGLE);

/**
 * Flight time in seconds for a shot of `kind` over `dist` map meters. Arrows and sling stones take
 * the time a real shot needs over the real (unscaled) distance on its low arc, so they climb high on
 * the scaled map; fire pots and siege stones lob at a fixed steep angle; bullets, bolts and round
 * shot cross the map at their launch speed (nearly flat).
 */
export function flightTime(kind: ProjectileKind, dist: number, speed: number): number {
  if (kind === 'stone' || kind === 'firepot') {
    const tan = kind === 'stone' ? TAN_STONE : TAN_FIREPOT;
    return Math.max(0.2, Math.sqrt((2 * Math.max(0, dist) * tan) / GRAVITY));
  }
  if (kind !== 'arrow' && kind !== 'sling') return Math.max(1e-3, dist / speed);
  const real = dist / DIST_SCALE;
  const s = clamp((GRAVITY * real) / (speed * speed), 0, 1);
  const theta = 0.5 * Math.asin(s);
  return Math.max(1e-3, real / (speed * Math.cos(theta)));
}

/** Kinds that strike enemy structures in their way (the others arc over walls). */
const hitsStructures = (kind: ProjectileKind): boolean =>
  kind === 'roundshot' || kind === 'bolt' || kind === 'stone' || kind === 'firepot';

/**
 * Put a projectile in flight from (sx, sy, sz) to reach (tx, ty, tz) after `T` seconds under gravity.
 * `shooter` is the soldier id (-1 for a structure), `building` the shooting structure (-1 for a
 * squad). Pushes no event (see launch and launchFromStructure).
 */
export function launchFrom(
  world: World,
  cs: CombatState,
  kind: ProjectileKind,
  weapon: RangedWeaponDef,
  owner: number,
  shooter: number,
  shooterSquad: Squad | null,
  building: number,
  sx: number,
  sy: number,
  sz: number,
  tx: number,
  ty: number,
  tz: number,
  T: number,
  target: Soldier | null,
  targetSquad: Squad | null,
  result: RangedResult,
): Flight {
  const vx = (tx - sx) / T;
  const vz = (tz - sz) / T;
  const vy = (ty - sy + 0.5 * GRAVITY * T * T) / T;
  const proj: Projectile = {
    id: world.newProjectileId(),
    kind,
    owner,
    building,
    shooter,
    x: sx,
    y: sy,
    z: sz,
    px: sx,
    py: sy,
    pz: sz,
    vx,
    vy,
    vz,
  };
  const flight: Flight = {
    proj,
    weapon,
    shooterSquad,
    t: 0,
    T,
    x0: sx,
    y0: sy,
    z0: sz,
    vx0: vx,
    vy0: vy,
    vz0: vz,
    target,
    targetSquad,
    result,
    skips: 0,
    rolling: false,
    hit: [],
    suppressed: kind === 'roundshot' ? [] : null,
    structures: hitsStructures(kind),
    work: null,
    aimB: null,
  };
  world.projectiles.push(proj);
  cs.flights.push(flight);
  // The men it is aimed at see it come (a Roman squad closes its shields, testudo.ts).
  if (targetSquad !== null) squadCombatOf(targetSquad).missileAt = world.time;
  return flight;
}

/**
 * Launch a squad's projectile (see launchFrom) and push its `shot` event. `work` is the field work the
 * shot is aimed at (it strikes that work even when the work gives no cover).
 */
export function launch(
  world: World,
  cs: CombatState,
  kind: ProjectileKind,
  weapon: RangedWeaponDef,
  shooter: Soldier,
  shooterSquad: Squad,
  sx: number,
  sy: number,
  sz: number,
  tx: number,
  ty: number,
  tz: number,
  T: number,
  target: Soldier | null,
  targetSquad: Squad | null,
  result: RangedResult,
  work: Fieldwork | null = null,
  aimB: Building | null = null,
): Projectile {
  const f = launchFrom(world, cs, kind, weapon, shooterSquad.owner, shooter.id, shooterSquad, -1, sx, sy, sz, tx, ty, tz, T, target, targetSquad, result);
  f.work = work;
  f.aimB = aimB;
  // Incendiary Shot (abilities/hooks.ts, round 10b): the engine's stone burns (render draws its flames).
  if (kind === 'stone' && incendiary(shooterSquad)) f.proj.fire = true;
  // Velites' javelins and Rome's pila (round 10b): render draws a javelin.
  if (weapon.id === 'javelin') f.proj.javelin = true;
  world.events.push(
    { kind: 'shot', shooter: shooter.id, squad: shooterSquad.id, projectile: f.proj.id, weapon: weapon.id, x: sx, y: sy, z: sz },
    world.tick,
  );
  return f.proj;
}

/** Launch a structure's projectile (see launchFrom) and push its `structureShot` event. */
export function launchFromStructure(
  world: World,
  cs: CombatState,
  b: Building,
  kind: ProjectileKind,
  weapon: RangedWeaponDef,
  sx: number,
  sy: number,
  sz: number,
  tx: number,
  ty: number,
  tz: number,
  T: number,
  target: Soldier | null,
  targetSquad: Squad | null,
  result: RangedResult,
): Projectile {
  const f = launchFrom(world, cs, kind, weapon, b.owner, -1, null, b.id, sx, sy, sz, tx, ty, tz, T, target, targetSquad, result);
  world.events.push({ kind: 'structureShot', building: b.id, projectile: f.proj.id, weapon: weapon.id, x: sx, y: sy, z: sz }, world.tick);
  return f.proj;
}

/** Move every projectile one tick; resolve arrivals and drop finished ones (order kept). */
export function stepProjectiles(world: World, cs: CombatState, dt: number): void {
  const flights = cs.flights;
  const projs = world.projectiles;
  // Keep the two lists aligned even if something outside the sim emptied world.projectiles.
  if (projs.length !== flights.length) {
    flights.length = 0;
    projs.length = 0;
    return;
  }
  let w = 0;
  for (let i = 0; i < flights.length; i++) {
    const f = flights[i]!;
    const done = f.proj.kind === 'roundshot' ? stepRoundShot(world, cs, f, dt) : stepShot(world, cs, f, dt);
    if (done) continue;
    flights[w] = f;
    projs[w] = f.proj;
    w++;
  }
  flights.length = w;
  projs.length = w;
}

/** Analytic arc to the target point. Returns true when it ended. */
function stepShot(world: World, cs: CombatState, f: Flight, dt: number): boolean {
  const p = f.proj;
  const ox = p.x;
  const oy = p.y;
  const oz = p.z;
  f.t += dt;
  const t = Math.min(f.t, f.T);
  p.x = f.x0 + f.vx0 * t;
  p.y = f.y0 + f.vy0 * t - 0.5 * GRAVITY * t * t;
  p.z = f.z0 + f.vz0 * t;
  p.vx = f.vx0;
  p.vy = f.vy0 - GRAVITY * t;
  p.vz = f.vz0;
  if (f.structures && strikeStructure(world, cs, f, ox, oy, oz)) return true;
  if (f.t < f.T) return false;
  arrive(world, cs, f);
  return true;
}

/**
 * Did this tick's path (ox, oy, oz) to the projectile's position enter an enemy structure? If so the
 * projectile stops there and hits it. Returns true when it did.
 */
function strikeStructure(world: World, cs: CombatState, f: Flight, ox: number, oy: number, oz: number): boolean {
  const p = f.proj;
  const list = siegeStateOf(world).structures;
  let best: Building | null = null;
  let bestWork: Fieldwork | null = null;
  let bestT = 2;
  // The structures in the way, then the building aimed at when it is not one (an ordered house).
  const aimed = f.aimB !== null && !isStructure(f.aimB) ? f.aimB : null;
  for (let i = aimed !== null ? -1 : 0; i < list.length; i++) {
    const b = i < 0 ? aimed! : list[i]!;
    if (b.id === p.building || b.state === 'razed' || !foe(cs, b.owner, p.owner)) continue;
    const r = boundRadius(b) + 0.5;
    if (segDist2(b.x, b.z, ox, oz, p.x, p.z) > r * r) continue;
    // The wall is a solid box up to the battlements. A bolt aimed at a soldier on its
    // exposed walk can reach him, but a different wall in front still blocks the shot.
    if (p.kind === 'bolt' && f.target && f.targetSquad && onWall(f.targetSquad) &&
        wallPieceOf(f.targetSquad, f.targetSquad.soldiers.indexOf(f.target)) === b) continue;
    const top = world.groundY(b.x, b.z) + structureTop(b);
    const t = segmentEntry(b, top, ox, oy, oz, p.x, p.y, p.z);
    if (t >= 0 && t < bestT) {
      bestT = t;
      best = b;
    }
  }
  const works = world.fieldworks;
  for (let i = 0; i < works.length; i++) {
    const fw = works[i]!;
    // Flat shots strike works that give cover; a shot aimed at a work strikes that one whatever it is.
    if (fw.state === 'razed' || !(stopsShots(fw) || fw === f.work) || !foe(cs, fw.owner, p.owner)) continue;
    const r = boundRadius(fw) + 0.5;
    if (segDist2(fw.x, fw.z, ox, oz, p.x, p.z) > r * r) continue;
    const t = workEntry(world, fw, ox, oy, oz, p.x, p.y, p.z);
    if (t >= 0 && t < bestT) {
      bestT = t;
      best = null;
      bestWork = fw;
    }
  }
  if (best === null && bestWork === null) return false;
  const hx = ox + (p.x - ox) * bestT;
  const hy = oy + (p.y - oy) * bestT;
  const hz = oz + (p.z - oz) * bestT;
  if (p.kind === 'roundshot' && (oy - world.groundY(ox, oz) < SHOT_LOW || hy - world.groundY(hx, hz) < SHOT_LOW)) {
    // Men in front of the wall are ploughed down before the ball strikes it.
    plough(world, cs, f, ox, oz, hx, hz);
  }
  p.x = hx;
  p.y = hy;
  p.z = hz;
  world.events.push(
    { kind: 'impact', projectile: p.id, projectileKind: p.kind, target: -1, result: 'miss', x: hx, y: hy, z: hz },
    world.tick,
  );
  const w = f.weapon;
  if (w.splash > 0) burst(world, cs, f, hx, hy, hz);
  else if (best !== null) strikeBuilding(world, f, best, hitCauseOf(p.kind), hx, hy, hz);
  else hitFieldwork(world, bestWork!, w.structure, hitCauseOf(p.kind), hx, hy, hz);
  suppressAfter(cs, p, hx, hz);
  return true;
}

/**
 * A projectile strikes building `b`. A burning stone (Incendiary Shot, abilities round 10b) does
 * INCENDIARY.structure of the damage and sets the building on fire (torches.ts addFire).
 */
function strikeBuilding(world: World, f: Flight, b: Building, cause: StructureHitCause, x: number, y: number, z: number): void {
  const p = f.proj;
  const burning = p.fire === true && p.kind === 'stone';
  // Round shot sends splinters into the men on and behind the face it strikes (siegeShots.ts, round 12).
  if (p.kind === 'roundshot') shotSplinters(world, f.shooterSquad, p.owner, f.weapon, x, z);
  hitStructure(world, b, weaponStructure(f.weapon, b) * (burning ? INCENDIARY.structure : 1), cause, p.owner, x, y, z);
  if (burning) addFire(world, b, INCENDIARY.fire, p.owner);
}

/**
 * The shot reached its target point: a hit (rolled at launch) strikes its man, or the living man of his
 * squad nearest the point when he died in flight; else it lands on the ground. Fire pots and stones burst.
 */
function arrive(world: World, cs: CombatState, f: Flight): void {
  const p = f.proj;
  const kind = p.kind;
  if (kind === 'firepot' || kind === 'stone') {
    p.y = world.groundY(p.x, p.z);
    world.events.push(
      { kind: 'impact', projectile: p.id, projectileKind: kind, target: -1, result: 'miss', x: p.x, y: p.y, z: p.z },
      world.tick,
    );
    burst(world, cs, f, p.x, p.y, p.z);
    suppressAfter(cs, p, p.x, p.z);
    return;
  }
  const tsq = f.targetSquad;
  const target = f.target;
  if (f.result !== 'miss' && tsq !== null && !tsq.destroyed && tsq.garrison < 0) {
    const man = target !== null && target.alive ? target : nearestMan(tsq, p.x, p.z, SHOT_REDIRECT);
    if (man !== null) {
      const fx = p.x - p.vx;
      const fz = p.z - p.vz;
      const at = man === target;
      const y = at ? p.y : world.surfaceY(man.pos.x, man.pos.z) + wallLift(tsq) + (mounted(tsq.type) ? TARGET_Y_MOUNTED : TARGET_Y_FOOT);
      const result = applyHit(world, cs, f, man, tsq, 1, fx, fz, at ? p.x : man.pos.x, y, at ? p.z : man.pos.z);
      // Pila (abilities/hooks.ts, round 10b): a pilum stopped by a shield may stick in it and strip it.
      pilumHit(world, f.weapon, tsq, man, result);
      // A fire arrow (a Watch Fort's, play-test round 10) may set the man it struck alight.
      if (p.fire === true && result !== 'kill' && man.alive && world.rng.chance(BURN.ignite)) ignite(world, man, tsq);
      // A bolt that went into its man goes on through to the next (TECH 23.2).
      if (kind === 'bolt' && (result === 'kill' || result === 'wound')) passOn(world, cs, f, man);
      suppressAfter(cs, p, p.x, p.z);
      return;
    }
  }
  p.y = world.groundY(p.x, p.z);
  world.events.push(
    { kind: 'impact', projectile: p.id, projectileKind: kind, target: -1, result: 'miss', x: p.x, y: p.y, z: p.z },
    world.tick,
  );
  if (tsq !== null) noteShot(world, tsq, f.shooterSquad);
  // Round 16b (guns): an arrow, sling stone or bullet shot at a building (a tower the brain called,
  // ranged.ts) that comes down on it strikes it. It does no damage (its `structure` is 0), but a tower is
  // suppressed (structureHits.ts hitStructure, siegeCover.ts): before, these kinds never struck a
  // structure, so the archers' volleys at a tower suppressed nothing.
  else if (f.aimB !== null && !f.structures && f.aimB.state !== 'razed' && footprintDistance(f.aimB, p.x, p.z) <= 0.5) {
    hitStructure(world, f.aimB, weaponStructure(f.weapon, f.aimB), hitCauseOf(kind), p.owner, p.x, p.y, p.z);
  }
  suppressAfter(cs, p, p.x, p.z);
}

/** The living man of `sq` nearest (x, z) within `r`, or null. */
function nearestMan(sq: Squad, x: number, z: number, r: number): Soldier | null {
  let best: Soldier | null = null;
  let bestD = r * r;
  const men = sq.soldiers;
  for (let i = 0; i < men.length; i++) {
    const so = men[i]!;
    if (!so.alive) continue;
    const d = (so.pos.x - x) ** 2 + (so.pos.z - z) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = so;
    }
  }
  return best;
}

/** Remember who shot at a squad (a structure's shot counts as being under fire, with no attacker). */
function noteShot(world: World, victim: Squad, shooter: Squad | null): void {
  if (shooter !== null) markAttacked(world, victim, shooter);
  else markShotAt(world, victim);
}

/** Push force of a hit by a projectile of `kind`. */
function forceOf(kind: ProjectileKind): number {
  switch (kind) {
    case 'arrow':
      return FORCE_ARROW;
    case 'sling':
      return FORCE_SLING;
    case 'bolt':
      return FORCE_BOLT;
    case 'firepot':
      return FORCE_FIRE;
    case 'stone':
      return FORCE_STONE;
    case 'roundshot':
      return FORCE_SHOT;
    default:
      return FORCE_BULLET;
  }
}

const shot: ShotHit = { damage: 0, shield: 0, armor: 0 };

/**
 * A missile hit on soldier `target` of `tsq` (round 13): `share` of its shotOn damage comes off the
 * squad's pool. It reports an `impact` on him ('kill' when the pool broke a chunk, else the look its
 * shield and armour shares draw), then the deaths (he dies first), a flinch on a wound, or a block.
 */
function applyHit(
  world: World,
  cs: CombatState,
  f: Flight,
  target: Soldier,
  tsq: Squad,
  share: number,
  fromX: number,
  fromZ: number,
  x: number,
  y: number,
  z: number,
): RangedResult {
  const p = f.proj;
  const kind = p.kind;
  shotOn(world.time, kind, f.weapon, shooterClass(f.shooterSquad, kind), fromX, fromZ, target, tsq, shot);
  const n = takeHp(world, tsq, shot.damage * share);
  const result: RangedResult = n > 0 ? 'kill' : hitLook(world.rng.next(), shot.shield, shot.armor);
  world.events.push({ kind: 'impact', projectile: p.id, projectileKind: kind, target: target.id, result, x, y, z }, world.tick);
  noteShot(world, tsq, f.shooterSquad);
  const cause = deathCauseOf(kind);
  if (n > 0) killMen(world, cs, tsq, n, target, target.pos.x, target.pos.z, f.shooterSquad, cause, fromX, fromZ, forceOf(kind));
  else if (result === 'wound') struck(world, cs, target, tsq, cause);
  else if (result === 'shield' && cs.strike[target.id] === 0 && !isDown(target, world.time) && target.action !== 'aim') {
    target.action = 'block';
    target.actionStart = world.time;
    target.actionDur = HIT_DUR;
  }
  return result;
}

/**
 * A bolt that went into its man flies on along its flight (TECH 23.2): the next enemy soldier within
 * BOLT_PASS behind him, within BOLT_LANE of the line beyond his body radius, takes BOLT_ONWARD of its
 * damage. BOLT_MEN men in all, the first included; it goes on only through a man it wounded or killed.
 */
function passOn(world: World, cs: CombatState, f: Flight, first: Soldier): void {
  const p = f.proj;
  let dx = p.vx;
  let dz = p.vz;
  const hl = len(dx, dz);
  if (hl < 1e-6) return;
  dx /= hl;
  dz /= hl;
  let ax = first.pos.x;
  let az = first.pos.z;
  let prev = first.id;
  for (let man = 1; man < BOLT_MEN; man++) {
    const bx = ax + dx * BOLT_PASS;
    const bz = az + dz * BOLT_PASS;
    const hash = cs.hash;
    const n = hash.query((ax + bx) * 0.5, (az + bz) * 0.5, BOLT_PASS * 0.5 + BOLT_LANE + cs.maxRadius, cs.nbuf);
    let best = -1;
    let bestT = Infinity;
    for (let k = 0; k < n; k++) {
      const j = cs.nbuf[k]!;
      const so = cs.items[j]!;
      const sq = cs.itemSquad[j]!;
      if (!so.alive || so.id === prev || so.id === first.id || sq.garrison >= 0 || !foe(cs, sq.owner, p.owner)) continue;
      const rx = hash.xs[j]! - ax;
      const rz = hash.zs[j]! - az;
      const t = rx * dx + rz * dz;
      if (t <= 0 || t > BOLT_PASS) continue;
      const ex = rx - dx * t;
      const ez = rz - dz * t;
      const reach = BOLT_LANE + sq.type.radius;
      if (ex * ex + ez * ez > reach * reach || t >= bestT) continue;
      bestT = t;
      best = j;
    }
    if (best === -1) return;
    const so = cs.items[best]!;
    const sq = cs.itemSquad[best]!;
    prev = so.id;
    const y = world.surfaceY(so.pos.x, so.pos.z) + wallLift(sq) + 1.2;
    const res = applyHit(world, cs, f, so, sq, BOLT_ONWARD, so.pos.x - dx, so.pos.z - dz, so.pos.x, y, so.pos.z);
    if (res !== 'kill' && res !== 'wound') return;
    ax = so.pos.x;
    az = so.pos.z;
  }
}

/** Scratch for burst: the squads in the splash, their summed weight and the man nearest the burst. */
const burstSq: Squad[] = [];
const burstSum: number[] = [];
const burstNear: Soldier[] = [];
const burstNearD: number[] = [];

/**
 * A fire pot or siege stone bursts at (x, y, z): every enemy structure and field work within `splash`
 * takes the hit. Round 13: every enemy squad with men in the splash takes damage x the sum over those men
 * of (1 - d / splash)^2 off its pool (a packed block takes more) x counter x armour; its men nearest the
 * burst die. No friendly fire.
 */
function burst(world: World, cs: CombatState, f: Flight, x: number, y: number, z: number): void {
  const p = f.proj;
  const w = f.weapon;
  const splash = w.splash;
  if (!(splash > 0)) return;
  const cause = hitCauseOf(p.kind);
  if (w.structure > 0) {
    // Every building in the splash: houses and farms too (play-test round 2).
    const list = siegeStateOf(world).targets;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.id === p.building || b.state === 'razed' || !foe(cs, b.owner, p.owner)) continue;
      const r = boundRadius(b) + splash;
      if ((b.x - x) * (b.x - x) + (b.z - z) * (b.z - z) > r * r) continue;
      if (footprintDistance(b, x, z) > splash) continue;
      strikeBuilding(world, f, b, cause, x, y, z);
    }
    const works = world.fieldworks;
    for (let i = works.length - 1; i >= 0; i--) {
      const fw = works[i]!;
      if (fw.state === 'razed' || !foe(cs, fw.owner, p.owner)) continue;
      const r = boundRadius(fw) + splash;
      if ((fw.x - x) * (fw.x - x) + (fw.z - z) * (fw.z - z) > r * r) continue;
      if (footprintDistance(fw, x, z) > splash) continue;
      hitFieldwork(world, fw, w.structure, cause, x, y, z);
    }
  }
  const death = deathCauseOf(p.kind);
  const force = forceOf(p.kind);
  const hash = cs.hash;
  const n = hash.query(x, z, splash + cs.maxRadius, cs.nbuf);
  burstSq.length = 0;
  burstSum.length = 0;
  burstNear.length = 0;
  burstNearD.length = 0;
  for (let k = 0; k < n; k++) {
    const j = cs.nbuf[k]!;
    const so = cs.items[j]!;
    const sq = cs.itemSquad[j]!;
    if (!so.alive || sq.garrison >= 0 || !foe(cs, sq.owner, p.owner)) continue;
    const d = len(hash.xs[j]! - x, hash.zs[j]! - z);
    if (d > splash) continue;
    const u = 1 - d / splash;
    let s = burstSq.indexOf(sq);
    if (s < 0) {
      s = burstSq.length;
      burstSq.push(sq);
      burstSum.push(0);
      burstNear.push(so);
      burstNearD.push(d);
    }
    burstSum[s] = burstSum[s]! + u * u;
    if (d < burstNearD[s]!) {
      burstNearD[s] = d;
      burstNear[s] = so;
    }
  }
  const atk = shooterClass(f.shooterSquad, p.kind);
  for (let s = 0; s < burstSq.length; s++) {
    const sq = burstSq[s]!;
    const t = sq.type;
    noteShot(world, sq, f.shooterSquad);
    const dmg = w.damage * burstSum[s]! * counter(atk, t, false) * (1 - armorDeflect(w, t.armor, armorBonus(squadCombatOf(sq).gear, t)));
    const killed = takeHp(world, sq, dmg);
    if (killed > 0) killMen(world, cs, sq, killed, burstNear[s]!, x, z, f.shooterSquad, death, x, z, force);
    else struck(world, cs, burstNear[s]!, sq, death);
  }
  // Egypt's Naft Fire (round 10b, sim/nations/egypt.ts): enemy men left alive in the splash may catch fire.
  if (p.kind === 'firepot' && burstSq.length > 0 && naftFire(world, p.owner)) {
    const rng = world.rng;
    for (let k = 0; k < n; k++) {
      const j = cs.nbuf[k]!;
      const so = cs.items[j]!;
      const sq = cs.itemSquad[j]!;
      if (!so.alive || sq.garrison >= 0 || !foe(cs, sq.owner, p.owner)) continue;
      const d = len(hash.xs[j]! - x, hash.zs[j]! - z);
      if (d > splash) continue;
      if (rng.chance(naftIgnite(1 - d / splash))) ignite(world, so, sq);
    }
  }
  burstSq.length = 0;
  burstNear.length = 0;
}

/** Suppression a projectile leaves where it ended (by kind). */
function suppressAfter(cs: CombatState, p: Projectile, x: number, z: number): void {
  switch (p.kind) {
    case 'arrow':
    case 'sling':
      suppressNear(cs, p, x, z, SUPPRESS_R_SMALL, SUPPRESS_ARROW, null);
      return;
    case 'stone':
      suppressNear(cs, p, x, z, SUPPRESS_R_SHOT, SUPPRESS_SHOT, null);
      return;
    case 'roundshot':
      return;
    default:
      suppressNear(cs, p, x, z, SUPPRESS_R_SMALL, SUPPRESS_BULLET, null);
  }
}

/**
 * Add suppression once to every enemy squad of the shooter with a soldier within r of (x, z).
 * `done` (round shot, which calls this every tick of its low flight) lists the squads it already
 * suppressed, so other fire landing in between cannot make it count twice.
 */
function suppressNear(
  cs: CombatState,
  p: Projectile,
  x: number,
  z: number,
  r: number,
  amount: number,
  done: number[] | null,
): void {
  const hash = cs.hash;
  const n = hash.query(x, z, r, cs.nbuf);
  const r2 = r * r;
  for (let k = 0; k < n; k++) {
    const j = cs.nbuf[k]!;
    const sq = cs.itemSquad[j]!;
    if (sq.destroyed || !foe(cs, sq.owner, p.owner)) continue;
    const sc = squadCombatOf(sq);
    if (sc.suppressedBy === p.id) continue;
    const dx = hash.xs[j]! - x;
    const dz = hash.zs[j]! - z;
    if (dx * dx + dz * dz > r2) continue;
    sc.suppressedBy = p.id;
    if (done !== null) {
      if (done.includes(sq.id)) continue;
      done.push(sq.id);
    }
    sq.suppression = Math.min(1, sq.suppression + amount);
  }
}

/**
 * Round shot: integrate, plough through men while low, skip on the ground, then roll on a short way
 * (play-test round 8). True when it ended.
 */
function stepRoundShot(world: World, cs: CombatState, f: Flight, dt: number): boolean {
  if (f.rolling) return rollShot(world, cs, f, dt);
  const p = f.proj;
  const ox = p.x;
  const oy = p.y;
  const oz = p.z;
  p.vy -= GRAVITY * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  f.t += dt;
  const map = world.map;
  if (p.x < 0 || p.z < 0 || p.x > map.width || p.z > map.depth) {
    endShot(world, f);
    return true;
  }
  if (f.structures && strikeStructure(world, cs, f, ox, oy, oz)) return true;
  const ground = world.groundY(p.x, p.z);
  if (oy - world.groundY(ox, oz) < SHOT_LOW || p.y - ground < SHOT_LOW) plough(world, cs, f, ox, oz, p.x, p.z);
  if (p.y - ground < SUPPRESS_R_SHOT) suppressNear(cs, p, p.x, p.z, SUPPRESS_R_SHOT, SUPPRESS_SHOT, f.suppressed);
  let hs = len(p.vx, p.vz);
  if (hs < SHOT_MIN_SPEED) return startRoll(world, f);
  if (p.y > ground) return false;
  // A hit that slipped between the men still lands in its squad (round 13).
  landIn(world, cs, f);
  // The steep shot from a bastion buries itself. Letting it skip with its full downward
  // speed used to throw the ball back up and across the battlefield behind the assault.
  if (p.building >= 0) {
    endShot(world, f);
    return true;
  }
  // Ground contact: skip on, keeping 70 percent of the speed and little height.
  p.y = ground;
  f.skips++;
  hs *= SHOT_SKIP_KEEP;
  p.vx *= SHOT_SKIP_KEEP;
  p.vz *= SHOT_SKIP_KEEP;
  if (f.skips > SHOT_MAX_SKIPS || hs < SHOT_MIN_SPEED) return startRoll(world, f);
  p.vy = Math.max(SHOT_BOUNCE_MIN_VY, Math.abs(p.vy) * SHOT_BOUNCE_VY);
  world.events.push({ kind: 'bounce', projectile: p.id, x: p.x, y: p.y, z: p.z }, world.tick);
  return false;
}

/**
 * The ball comes down to roll: a last `bounce` where it touches, then it runs along the ground (it no
 * longer strikes structures). True when it is already too slow to roll.
 */
function startRoll(world: World, f: Flight): boolean {
  const p = f.proj;
  if (len(p.vx, p.vz) < SHOT_ROLL_STOP) {
    endShot(world, f);
    return true;
  }
  f.rolling = true;
  f.structures = false;
  p.y = world.groundY(p.x, p.z);
  p.vy = 0;
  world.events.push({ kind: 'bounce', projectile: p.id, x: p.x, y: p.y, z: p.z }, world.tick);
  return false;
}

/** A rolling ball: slows at SHOT_ROLL_DECEL along the ground and still strikes the men in its way. True when it stopped. */
function rollShot(world: World, cs: CombatState, f: Flight, dt: number): boolean {
  const p = f.proj;
  const ox = p.x;
  const oz = p.z;
  f.t += dt;
  const hs = len(p.vx, p.vz);
  // A boulder gains speed downhill and loses it uphill.
  const drag = f.proj.roll === undefined ? SHOT_ROLL_DECEL
    : f.proj.roll - (GRAVITY * (world.groundY(ox, oz) - world.groundY(ox + p.vx * dt, oz + p.vz * dt))) / Math.max(1e-6, hs * dt);
  const slow = Math.max(0, hs - drag * dt);
  if (slow < SHOT_ROLL_STOP) {
    endShot(world, f);
    return true;
  }
  const k = slow / hs;
  p.vx *= k;
  p.vz *= k;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const map = world.map;
  if (p.x < 0 || p.z < 0 || p.x > map.width || p.z > map.depth) {
    endShot(world, f);
    return true;
  }
  p.y = world.groundY(p.x, p.z);
  p.vy = 0;
  if (slow >= SHOT_ROLL_HURT) plough(world, cs, f, ox, oz, p.x, p.z);
  return false;
}

function endShot(world: World, f: Flight): void {
  const p = f.proj;
  const x = clamp(p.x, 0, world.map.width);
  const z = clamp(p.z, 0, world.map.depth);
  world.events.push(
    { kind: 'impact', projectile: p.id, projectileKind: 'roundshot', target: -1, result: 'miss', x, y: world.groundY(x, z), z },
    world.tick,
  );
}

/**
 * The ball's path this tick, (ax, az) to (bx, bz), while it flies low or rolls (round 13): a ball that
 * hit (Flight.result, rolled at launch; a structure's ball always) strikes the first ENEMY man within
 * SHOT_HIT_R + his body radius of it (shotStrike), once. Friends are never hit. A ball that missed, or
 * already struck, flies on through.
 */
function plough(world: World, cs: CombatState, f: Flight, ax: number, az: number, bx: number, bz: number): void {
  if (f.result === 'miss') return;
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-10) return;
  const segLen = Math.sqrt(len2);
  const hash = cs.hash;
  const reach = SHOT_HIT_R + cs.maxRadius;
  const n = hash.query((ax + bx) * 0.5, (az + bz) * 0.5, segLen * 0.5 + reach, cs.nbuf);
  const p = f.proj;
  let best = -1;
  let bestT = Infinity;
  for (let k = 0; k < n; k++) {
    const j = cs.nbuf[k]!;
    const so = cs.items[j]!;
    const sq = cs.itemSquad[j]!;
    if (!so.alive || sq.garrison >= 0 || !foe(cs, sq.owner, p.owner)) continue;
    const r = SHOT_HIT_R + sq.type.radius;
    const px = hash.xs[j]! - ax;
    const pz = hash.zs[j]! - az;
    const t = clamp((px * dx + pz * dz) / len2, 0, 1);
    const ex = px - dx * t;
    const ez = pz - dz * t;
    if (ex * ex + ez * ez > r * r || t >= bestT) continue;
    bestT = t;
    best = j;
  }
  if (best === -1) return;
  shotStrike(world, cs, f, cs.itemSquad[best]!, cs.items[best]!, dx / segLen, dz / segLen);
}

/** A ball that hit came down without touching a man: it still lands in its target squad when it comes down inside it. */
function landIn(world: World, cs: CombatState, f: Flight): void {
  const tsq = f.targetSquad;
  if (f.result === 'miss' || tsq === null || tsq.destroyed || tsq.garrison >= 0) return;
  const p = f.proj;
  const tc = squadCombatOf(tsq);
  if (len(p.x - tc.cx, p.z - tc.cz) > tc.radius + 1) return;
  const man = nearestMan(tsq, p.x, p.z, tc.radius + 2);
  if (man === null) return;
  const hl = len(p.vx, p.vz);
  if (hl < 1e-6) return;
  shotStrike(world, cs, f, tsq, man, p.vx / hl, p.vz / hl);
}

/** Scratch for shotStrike: the men to die, by their order along the ball's line. */
const lineMen: Soldier[] = [];
const lineKey: number[] = [];

/**
 * A ball that hit strikes man `first` of enemy squad `tsq`, flying along (ux, uz) (round 13): weapon
 * damage x counter x armour comes off his squad's pool (half of it for a rolling ball); the men killed
 * are those nearest the ball's line from him on, so it still looks as if it cut through the block. Every
 * other enemy squad with a man within SHOT_SPLASH takes SHOT_SPLASH_SHARE of it, its men nearest the
 * point dying. Each man killed gets an `impact` (kill) at his chest, in order along the line, before his
 * `death`; a strike that kills no one flinches the man it touched. Each man killed costs the ball
 * SHOT_MAN_LOSS of its speed. The ball strikes once: it flies on through.
 */
function shotStrike(world: World, cs: CombatState, f: Flight, tsq: Squad, first: Soldier, ux: number, uz: number): void {
  f.result = 'miss';
  const p = f.proj;
  const cx = first.pos.x;
  const cz = first.pos.z;
  const share = f.rolling ? 0.5 : 1;
  let killed = ballHit(world, cs, f, tsq, first, share, cx, cz, ux, uz, true);
  if (f.proj.roll !== undefined && first.alive && tsq.type.mass < 1000) knockDown(world, cs, first, tsq, cx - ux, cz - uz, 0.8);
  const squads = world.squads;
  const r2 = SHOT_SPLASH * SHOT_SPLASH;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    if (e === tsq || e.destroyed || e.garrison >= 0 || !foe(cs, e.owner, p.owner)) continue;
    const ec = cs.scs[q]!;
    if (ec.alive === 0 || len(ec.cx - cx, ec.cz - cz) - ec.radius > SHOT_SPLASH) continue;
    let near: Soldier | null = null;
    let nd = r2;
    for (let i = 0; i < e.soldiers.length; i++) {
      const so = e.soldiers[i]!;
      if (!so.alive) continue;
      const d = (so.pos.x - cx) ** 2 + (so.pos.z - cz) ** 2;
      if (d <= nd) {
        nd = d;
        near = so;
      }
    }
    if (near !== null) killed += ballHit(world, cs, f, e, near, share * SHOT_SPLASH_SHARE, cx, cz, ux, uz, false);
  }
  const keep = Math.pow(1 - (f.rolling ? SHOT_ROLL_LOSS : SHOT_MAN_LOSS), killed);
  p.vx *= keep;
  p.vy *= keep;
  p.vz *= keep;
}

/**
 * `share` of a ball's damage on squad `sq`, struck at man `first` at (cx, cz): the men killed are those
 * nearest the line through (cx, cz) along (ux, uz) from a little before him on (`line`), else those
 * nearest the point. Returns the men killed.
 */
function ballHit(world: World, cs: CombatState, f: Flight, sq: Squad, first: Soldier, share: number, cx: number, cz: number, ux: number, uz: number, line: boolean): number {
  const p = f.proj;
  const w = f.weapon;
  const t = sq.type;
  noteShot(world, sq, f.shooterSquad);
  const dmg = w.damage * share * counter(shooterClass(f.shooterSquad, 'roundshot'), t, false) * (1 - armorDeflect(w, t.armor, armorBonus(squadCombatOf(sq).gear, t)));
  const n = takeHp(world, sq, dmg);
  const rolling = f.rolling;
  if (n === 0) {
    const hy = world.surfaceY(first.pos.x, first.pos.z) + (rolling ? 0.3 : 1.2);
    world.events.push({ kind: 'impact', projectile: p.id, projectileKind: 'roundshot', target: first.id, result: 'wound', x: first.pos.x, y: hy, z: first.pos.z }, world.tick);
    struck(world, cs, first, sq, 'roundshot');
    return 0;
  }
  // Pick the n men: keyed by distance off the line (or from the point), the struck man first.
  lineMen.length = 0;
  lineKey.length = 0;
  const men = sq.soldiers;
  for (let i = 0; i < men.length; i++) {
    const so = men[i]!;
    if (!so.alive) continue;
    const rx = so.pos.x - cx;
    const rz = so.pos.z - cz;
    const along = rx * ux + rz * uz;
    let key: number;
    if (so === first) key = -1;
    else if (line) key = along < -1 ? 1e6 + rx * rx + rz * rz : Math.abs(rx * uz - rz * ux) + 0.02 * along;
    else key = rx * rx + rz * rz;
    let m = lineMen.length;
    lineMen.push(so);
    lineKey.push(key);
    while (m > 0 && lineKey[m - 1]! > key) {
      lineMen[m] = lineMen[m - 1]!;
      lineKey[m] = lineKey[m - 1]!;
      m--;
    }
    lineMen[m] = so;
    lineKey[m] = key;
  }
  const count = Math.min(n, lineMen.length);
  // Report them in order along the line, as the ball reaches them.
  const dead = lineMen.slice(0, count).sort((a, b) => (a.pos.x - cx) * ux + (a.pos.z - cz) * uz - ((b.pos.x - cx) * ux + (b.pos.z - cz) * uz));
  lineMen.length = 0;
  for (let k = 0; k < dead.length; k++) {
    const so = dead[k]!;
    const hy = world.surfaceY(so.pos.x, so.pos.z) + (rolling ? 0.3 : 1.2);
    world.events.push({ kind: 'impact', projectile: p.id, projectileKind: 'roundshot', target: so.id, result: 'kill', x: so.pos.x, y: hy, z: so.pos.z }, world.tick);
    killMen(world, cs, sq, 1, so, so.pos.x, so.pos.z, f.shooterSquad, 'roundshot', so.pos.x - ux, so.pos.z - uz, FORCE_SHOT);
  }
  return count;
}
