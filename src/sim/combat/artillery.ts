// Artillery and siege engines (docs/TECH.md sections 15.5 and 23.2): a deployed piece lays onto its
// target, the gunner aims, the crew fires, then loads for a reload scaled by full crew / living crew.
// Field guns fire round shot (canister inside canisterRange), bombards round shot, bolt throwers
// bolts, stone throwers and trebuchets stones. With a structure target (an attackBuilding order or an
// idle stone engine's own pick) or a field work target (orderAttackFieldwork, TECH 30) the piece
// shoots that instead of a squad. Limbering and
// setup run in movement (the piece moves with the anchor). Rams and ladders have no ranged weapon and
// live in siege.ts. Play-test round 12: a gun with a structure target lays on what is worth hitting
// (siegeShots.ts gunShot) and turns its canister on enemies that come close.

import { angleDiff } from '../../core/math';
import { GUN_MUZZLE } from '../../data/units';
import { counter } from '../../data/counters';
import { RANGED, type RangedWeaponDef } from '../../data/weapons';
import { incendiaryReload, scatterHit } from '../abilities/hooks';
import { networkReload } from '../nations/network';
import { coverAt } from '../fieldworks/cover';
import { emboldened } from '../generals/buffs';
import { truced } from '../heroes/buffs';
import { terrainAt } from '../map/heightfield';
import { isHeavy } from '../nav/heavy';
import { TerrainKind } from '../map/types';
import type { Building, Fieldwork, RangedResult, Soldier, Squad } from '../types';
import type { World } from '../World';
import {
  AIM_CANNON,
  CANISTER_DAMAGE,
  CANISTER_HALF,
  FIRE_HOLD,
  FORCE_CANISTER,
  GUN_LAY,
  LAUNCH_Y_GUN,
  LOF_RETRY,
  LOF_SHARE,
  MUZZLE,
  SHOT_AIM_SD,
  SHOT_MISS_GAP,
  SUPPRESS_SHOT,
  TARGET_Y_FOOT,
  TARGET_Y_MOUNTED,
} from './constants';
import { killMen, markAttacked, struck, takeHp } from './damage';
import { screened } from './screen';
import { flightTime, launch } from './projectiles';
import { cancelAim, free, lineClear, pickTarget } from './ranged';
import { len } from './scan';
import { liveShot, liveTarget, liveWork, siegeOf, siegeStateOf } from './siegeState';
import { gunShot, shootFieldwork, shootStructure } from './siegeShots';
import { foe } from './sides';
import { startStep } from './targeting';
import { accuracyOf, isDown, squadCombatOf, type CombatState, type SquadCombat } from './state';
import { armorBonus } from './gear';
import { supplyAim } from './supply';
import { nearestOnFootprint } from './structureHits';
import { engineHelp, HELP_RELOAD } from './siegeCover';
import { armorDeflect, gauss, HIT, mounted, rangedHitChance, rollHit, shooterClass } from './tables';
import { wallLift } from './wallMen';

const crewFree = (so: Soldier, time: number): boolean => so.alive && so.foe === -1 && !isDown(so, time);

/** Release height of a squad's piece above the ground (its unit's launchHeight, else GUN_MUZZLE), or the old gun height. */
const muzzleHeight = (sq: Squad): number => sq.type.launchHeight ?? (sq.type.gun !== null ? GUN_MUZZLE[sq.type.gun].height : LAUNCH_Y_GUN);

/** Check the same line for a real shot and a proposed stand. Structures need
 * clearance all the way to the footprint, not just the usual LOF_SHARE. */
function clearLane(world: World, cs: CombatState, sq: Squad, mx: number, mz: number,
  ax: number, az: number, structure: boolean): boolean {
  if (!structure) return lineClear(world, cs, sq, mx, mz, ax, az);
  return lineClear(world, cs, sq, mx, mz, mx + (ax - mx) / LOF_SHARE, mz + (az - mz) / LOF_SHARE);
}

// Give passing infantry a chance to clear the line first. A stationary screen
// otherwise causes the same aim to be cancelled on every retry, indefinitely.
function blockedShot(world: World, cs: CombatState, sq: Squad, sc: SquadCombat,
  ax: number, az: number, b: Building | null, range: number, ahead: number): void {
  sc.gunReload = LOF_RETRY;
  if (sq.order.kind !== 'attack' && sq.order.kind !== 'attackBuilding') return;
  if (++sc.lofBlocked < 2 || sc.stepping || sq.engaged || sq.path.length > 0) return;

  // Try both sides at increasing offsets. Walk along the arc, a little inside
  // range, so making room never causes another approach straight back again.
  const { x, z } = sq.anchor;
  const d = len(ax - x, az - z);
  if (d < 5) return;
  const radius = Math.min(d, range * .93);
  const base = Math.atan2(x - ax, z - az);
  const dir = sc.stepSide || (sq.id % 2 ? -1 : 1);
  const nav = world.map.nav;
  const pt = siegeStateOf(world).pt;
  for (let off = 5; off <= Math.min(40, radius * 1.2); off += 5) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const side = attempt === 0 ? dir : -dir;
      const angle = base + side * off / radius;
      const gx = ax + Math.sin(angle) * radius, gz = az + Math.cos(angle) * radius;
      let tx = ax, tz = az;
      if (b !== null) {
        nearestOnFootprint(b, gx, gz, pt);
        tx = pt.x;
        tz = pt.z;
      }
      const dist = len(tx - gx, tz - gz);
      if (dist <= ahead) continue;
      const mx = gx + (tx - gx) * ahead / dist, mz = gz + (tz - gz) * ahead / dist;
      if (!clearLane(world, cs, sq, mx, mz, tx, tz, b !== null)) continue;
      nav.mover = sq.owner;
      nav.heavy = isHeavy(sq.type);
      const open = nav.lineWalkableXZ(x, z, gx, gz);
      nav.mover = -1;
      nav.heavy = false;
      if (open && startStep(world, sq, sc, gx, gz)) {
        sc.stepSide = side;
        sc.lofBlocked = 0;
        return;
      }
    }
  }
}

export function stepArtillery(world: World, cs: CombatState, dt: number): void {
  const squads = world.squads;
  const time = world.time;
  const ss = siegeStateOf(world);
  const pt = ss.pt;
  // Any squad ordered at a field work this tick (siegeWorks.ts)?
  const works = ss.workSquads.length > 0;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const g = sq.gun;
    if (sq.destroyed || g === null || sq.type.ranged === null || sq.garrison >= 0) continue;
    const sc = cs.scs[q]!;
    const w = RANGED[sq.type.ranged];
    // Reload times are written for the full crew.
    const full = Math.max(1, sq.type.squadSize);

    let crew = 0;
    let gunner: Soldier | null = null;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!crewFree(so, time)) continue;
      crew++;
      if (gunner === null || so.slot < gunner.slot) gunner = so;
    }
    // Reload runs at the speed of the crew still serving the piece.
    // Round 16b (siege3): foot serving the piece (siegeCover.ts battery work) load it in HELP_RELOAD of the time.
    if (sc.gunReload > 0 && crew > 0) sc.gunReload = Math.max(0, sc.gunReload - (dt * crew) / full / (engineHelp(world, sq) ? HELP_RELOAD : 1));
    const left = crew > 0 ? (sc.gunReload * full) / crew : sc.gunReload;
    const broken = sq.retreating;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive) continue;
      so.reload = left;
      if (so.foe !== -1 || isDown(so, time)) {
        if (so.action === 'aim' || so.action === 'fire' || so.action === 'reload') cancelAim(cs, so);
        continue;
      }
      if (so.action === 'fire') {
        if (time >= so.actionStart + FIRE_HOLD - 1e-9) {
          so.action = broken ? 'none' : 'reload';
          so.actionStart = time;
          so.actionDur = broken ? 0 : left;
        }
      } else if (so.action === 'reload') {
        if (sc.gunReload <= 0 || broken) {
          so.action = 'none';
          so.actionDur = 0;
        }
      } else if (!broken && sc.gunReload > LOF_RETRY && free(so, time)) {
        // Back from a duel, a flinch or a knockdown while the piece is still loading: help load it.
        so.action = 'reload';
        so.actionStart = time;
        so.actionDur = left;
      }
    }

    // A structure to batter (siege order, or an idle stone engine's pick), else a field work it was
    // ordered at, else the target squad.
    let bld = w.structure > 0 ? liveTarget(world, sq) : null;
    if (bld !== null && w.projectile === 'roundshot') {
      // Round 12: a loaded gun picks what it lays on (gunShot: its target when the line is clear, else
      // the piece another gun batters or the structure in the way) and keeps it while it loads.
      const st = siegeOf(sq);
      const loaded = sc.gunReload <= 0 && (gunner === null || gunner.action !== 'aim');
      const kept = loaded ? null : liveShot(world, sq);
      const shot = kept ?? gunShot(world, cs, sq, bld, g.pos.x, g.pos.z, w.range);
      st.shoot = shot.id;
      bld = shot;
    }
    const work = bld === null && w.structure > 0 && works ? liveWork(world, sq) : null;
    let fp: Building | Fieldwork | null = bld ?? work;
    let tsq: Squad | null = null;
    if (sq.target !== -1) {
      const t = world.getSquad(sq.target);
      // Not a general his guard screens (round 10b, screen.ts); canister splash may still reach him.
      if (t !== undefined && !t.destroyed && foe(cs, t.owner, sq.owner) && !screened(t)) tsq = t;
    }
    if (fp !== null && tsq !== null) {
      // Under a structure order a field gun turns its canister on enemies that come close (siege.ts
      // siegeAcquire, round 12); anything else stays on the structure.
      const tc = squadCombatOf(tsq);
      if (w.canisterRange > 0 && tc.alive > 0 && len(tc.cx - g.pos.x, tc.cz - g.pos.z) - tc.radius <= w.canisterRange) {
        fp = null;
        bld = null;
      } else tsq = null;
    }
    // Spot a blocked lane while unlimbering. Waiting through setup and two
    // full aims first forced crews behind infantry to prepare twice.
    const checkingLane = !g.deployed && w.projectile === 'roundshot' && !sq.path.length &&
      g.setupLeft > LOF_RETRY && sc.gunReload <= 0 && (sq.order.kind === 'attack' || sq.order.kind === 'attackBuilding');
    if ((fp === null && tsq === null) || broken || sq.stance === 'holdFire' || truced(sq, time) || (!g.deployed && !checkingLane) || gunner === null) {
      if (gunner !== null && gunner.action === 'aim') cancelAim(cs, gunner);
      continue;
    }
    let ax: number;
    let az: number;
    let inRange: boolean;
    if (fp !== null) {
      inRange = nearestOnFootprint(fp, g.pos.x, g.pos.z, pt) <= w.range;
      ax = pt.x;
      az = pt.z;
    } else {
      const tsc = squadCombatOf(tsq!);
      ax = tsc.cx;
      az = tsc.cz;
      inRange = tsc.alive > 0 && len(ax - g.pos.x, az - g.pos.z) - tsc.radius <= w.range;
    }
    const d = len(ax - g.pos.x, az - g.pos.z);
    const want = Math.atan2(ax - g.pos.x, az - g.pos.z);
    const laid = Math.abs(angleDiff(g.facing, want)) <= GUN_LAY;
    const ahead = sq.type.gun !== null ? GUN_MUZZLE[sq.type.gun].ahead : MUZZLE;
    if (checkingLane) {
      if (gunner.action === 'aim') cancelAim(cs, gunner);
      if (inRange && laid && !clearLane(world, cs, sq, g.pos.x + Math.sin(g.facing) * ahead,
          g.pos.z + Math.cos(g.facing) * ahead, ax, az, fp !== null)) {
        blockedShot(world, cs, sq, sc, ax, az, bld, w.range, ahead);
      }
      continue;
    }
    if (!inRange || sc.gunReload > 0 || !laid) {
      if (gunner.action === 'aim' && (!laid || !inRange)) cancelAim(cs, gunner);
      continue;
    }
    if (gunner.action !== 'aim') {
      if (gunner.action === 'none' || time >= gunner.actionStart + gunner.actionDur) {
        gunner.action = 'aim';
        gunner.actionStart = time;
        gunner.actionDur = AIM_CANNON;
        cs.aimX[gunner.id] = ax;
        cs.aimZ[gunner.id] = az;
      }
      continue;
    }
    if (time < gunner.actionStart + gunner.actionDur - 1e-9) continue;

    const mx = g.pos.x + Math.sin(g.facing) * ahead;
    const mz = g.pos.z + Math.cos(g.facing) * ahead;
    // Stones lob over allies. Flat shots must clear the friendly line.
    const flat = fp !== null ? w.projectile !== 'stone' : w.projectile === 'roundshot' || w.projectile === 'bolt';
    if (flat && !clearLane(world, cs, sq, mx, mz, ax, az, fp !== null)) {
      cancelAim(cs, gunner);
      blockedShot(world, cs, sq, sc, ax, az, bld, w.range, ahead);
      continue;
    }
    if (fp !== null) {
      const my = world.groundY(mx, mz) + muzzleHeight(sq);
      if (bld !== null) shootStructure(world, cs, sq, gunner, w, mx, my, mz, bld);
      else shootFieldwork(world, cs, sq, gunner, w, mx, my, mz, work!);
    } else if (w.projectile === 'roundshot' || w.projectile === 'bolt') {
      if (w.projectile === 'bolt') {
        if (!fireBolt(world, cs, sq, gunner, w, mx, mz, tsq!)) {
          cancelAim(cs, gunner);
          sc.gunReload = LOF_RETRY;
          continue;
        }
      } else if (d <= w.canisterRange) fireCanister(world, cs, sq, gunner, w, mx, mz, want);
      else fireRoundShot(world, cs, sq, gunner, w, mx, mz, tsq!, d);
    } else {
      // Stones are for walls only.
      cancelAim(cs, gunner);
      continue;
    }
    sc.lofBlocked = 0;
    g.firedAt = time;
    // Incendiary Shot (abilities/hooks.ts, round 10b) loads slower.
    // England's Network of Castles (round 10b, sim/nations/network.ts): guns near a castle in a fight load faster.
    sc.gunReload = world.rng.range(w.reloadMin, w.reloadMax) * incendiaryReload(sq) * networkReload(sq);
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!crewFree(so, time)) continue;
      so.action = 'fire';
      so.actionStart = time;
      so.actionDur = 0;
    }
  }
}

/**
 * A bolt thrower's shot at a squad (TECH 23.2): one hit roll like a bow's (round 13), flying nearly
 * flat; a bolt that strikes can go through a second man. False when no man is in range.
 */
function fireBolt(world: World, cs: CombatState, sq: Squad, gunner: Soldier, w: RangedWeaponDef, mx: number, mz: number, tsq: Squad): boolean {
  const rng = world.rng;
  const tgt = pickTarget(world, tsq, mx, mz, w.range);
  if (tgt === null) return false;
  const big = mounted(tsq.type);
  const sg = world.groundY(mx, mz);
  const tg = world.surfaceY(tgt.pos.x, tgt.pos.z);
  const dist = len(tgt.pos.x - mx, tgt.pos.z - mz);
  const base =
    rangedHitChance({
      weapon: w,
      dist,
      cavalry: big,
      forest: terrainAt(world.map, tgt.pos.x, tgt.pos.z) === TerrainKind.Forest,
      dh: sg - tg,
      gait: 'idle',
      suppression: sq.suppression,
      rank: sq.rank,
      led: emboldened(sq, world.tick, world.time),
    }) *
    accuracyOf(sq) *
    supplyAim(sq) *
    // Scattered riders are hit less (abilities, round 10b).
    scatterHit(tsq);
  const result: RangedResult = rollHit(rng, base, coverAt(world, tgt, mx, mz)) ? HIT : 'miss';
  const sy = sg + muzzleHeight(sq);
  let tx = tgt.pos.x;
  let tz = tgt.pos.z;
  let ty: number;
  if (result === 'miss') {
    const ang = rng.range(-Math.PI, Math.PI);
    const r = rng.range(1, 3.5);
    tx += Math.sin(ang) * r;
    tz += Math.cos(ang) * r;
    ty = world.groundY(tx, tz);
  } else {
    ty = tg + wallLift(tsq) + (big ? TARGET_Y_MOUNTED : TARGET_Y_FOOT);
  }
  const T = flightTime('bolt', len(tx - mx, tz - mz), w.speed);
  launch(world, cs, 'bolt', w, gunner, sq, mx, sy, mz, tx, ty, tz, T, result === 'miss' ? null : tgt, tsq, result);
  cs.aimX[gunner.id] = tgt.pos.x;
  cs.aimZ[gunner.id] = tgt.pos.z;
  return true;
}

/**
 * Round shot at squad `tsq` (TECH 15.5; play-test round 13): one hit roll by range (accuracy x
 * falloff, the usual modifiers, cover). A hit aims at the target's centre with SHOT_AIM_SD of error, so
 * the ball strikes the first enemy man in its way and its squad takes the damage (projectiles.ts
 * shotStrike); a miss lands wide of the block, beside it, and hurts no one. Either way the ball flies a
 * flat arc to its point, then skips on.
 */
export function fireRoundShot(
  world: World,
  cs: CombatState,
  sq: Squad,
  gunner: Soldier,
  w: RangedWeaponDef,
  mx: number,
  mz: number,
  tsq: Squad,
  dist: number,
): void {
  const rng = world.rng;
  const tc = squadCombatOf(tsq);
  const man = nearestTo(tsq, tc.cx, tc.cz);
  const p =
    rangedHitChance({
      weapon: w,
      dist,
      cavalry: mounted(tsq.type),
      forest: terrainAt(world.map, tc.cx, tc.cz) === TerrainKind.Forest,
      dh: 0,
      gait: 'idle',
      suppression: sq.suppression,
      rank: sq.rank,
      led: emboldened(sq, world.tick, world.time),
    }) *
    accuracyOf(sq) *
    supplyAim(sq) *
    scatterHit(tsq);
  const hit = rollHit(rng, p, man !== null ? coverAt(world, man, mx, mz) : 0);
  const d = Math.max(1e-6, len(tc.cx - mx, tc.cz - mz));
  const ux = (tc.cx - mx) / d;
  const uz = (tc.cz - mz) / d;
  let tx: number;
  let tz: number;
  if (hit) {
    tx = tc.cx + gauss(rng) * SHOT_AIM_SD;
    tz = tc.cz + gauss(rng) * SHOT_AIM_SD;
  } else {
    // Wide to one side, a little long or short.
    const side = rng.chance(0.5) ? 1 : -1;
    const off = tc.radius + SHOT_MISS_GAP + rng.range(0, 3);
    const along = gauss(rng) * 2;
    tx = tc.cx + uz * side * off + ux * along;
    tz = tc.cz - ux * side * off + uz * along;
  }
  aimRoundShot(world, cs, sq, gunner, w, mx, mz, tx, tz, tsq, hit ? HIT : 'miss');
}

/**
 * Launch a ball from the muzzle at (mx, mz) to land exactly at (tx, tz). `result` HIT: it strikes the
 * first enemy man in its way (`tsq` is the squad it was laid on); 'miss': it only flies.
 */
export function aimRoundShot(
  world: World,
  cs: CombatState,
  sq: Squad,
  gunner: Soldier,
  w: RangedWeaponDef,
  mx: number,
  mz: number,
  tx: number,
  tz: number,
  tsq: Squad | null = null,
  result: RangedResult = 'miss',
): void {
  const sy = world.groundY(mx, mz) + muzzleHeight(sq);
  const ty = world.groundY(tx, tz);
  const T = flightTime('roundshot', len(tx - mx, tz - mz), w.speed);
  launch(world, cs, 'roundshot', w, gunner, sq, mx, sy, mz, tx, ty, tz, T, null, tsq, result);
}

/** Canister (TECH 15.3): a cone of balls up close (canisterCone). */
export function fireCanister(
  world: World,
  cs: CombatState,
  sq: Squad,
  gunner: Soldier,
  w: RangedWeaponDef,
  mx: number,
  mz: number,
  dir: number,
): void {
  world.events.push({ kind: 'canister', shooter: gunner.id, squad: sq.id, x: mx, z: mz, dir }, world.tick);
  canisterCone(world, cs, sq, sq.owner, w, mx, mz, dir);
}

/**
 * The canister cone from (mx, mz) along `dir` (TECH 15.3; play-test round 13), fired by squad `sq` or
 * (null) by a structure of `owner`. Each ENEMY squad with men in the cone takes CANISTER_DAMAGE x the
 * sum over those men of (1 - d / canisterRange) x their cover's share left, x counter x armour, off its
 * pool; its men nearest the muzzle die. No friendly fire.
 */
export function canisterCone(
  world: World,
  cs: CombatState,
  sq: Squad | null,
  owner: number,
  w: RangedWeaponDef,
  mx: number,
  mz: number,
  dir: number,
): void {
  const range = w.canisterRange;
  const squads = world.squads;
  const atk = shooterClass(sq, 'roundshot');
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    if (e === sq || e.destroyed || e.garrison >= 0 || !foe(cs, e.owner, owner)) continue;
    const ec = cs.scs[q]!;
    if (ec.alive === 0 || len(ec.cx - mx, ec.cz - mz) - ec.radius > range) continue;
    let sum = 0;
    let near: Soldier | null = null;
    let nd = Infinity;
    for (let i = 0; i < e.soldiers.length; i++) {
      const so = e.soldiers[i]!;
      if (!so.alive) continue;
      const dx = so.pos.x - mx;
      const dz = so.pos.z - mz;
      const d = len(dx, dz);
      if (d > range || d < 1e-3) continue;
      if (Math.abs(angleDiff(dir, Math.atan2(dx, dz))) > CANISTER_HALF) continue;
      sum += (1 - d / range) * (1 - coverAt(world, so, mx, mz));
      if (d < nd) {
        nd = d;
        near = so;
      }
    }
    if (near === null) continue;
    e.suppression = Math.min(1, e.suppression + SUPPRESS_SHOT);
    if (sq !== null) markAttacked(world, e, sq);
    else squadCombatOf(e).shotAt = world.time;
    const t = e.type;
    const dmg = CANISTER_DAMAGE * sum * counter(atk, t, false) * (1 - armorDeflect(w, t.armor, armorBonus(squadCombatOf(e).gear, t)));
    const n = takeHp(world, e, dmg);
    if (n > 0) killMen(world, cs, e, n, near, mx, mz, sq, 'canister', mx, mz, FORCE_CANISTER);
    else struck(world, cs, near, e, 'canister');
  }
}

/** The living man of `sq` nearest (x, z), or null. */
function nearestTo(sq: Squad, x: number, z: number): Soldier | null {
  let best: Soldier | null = null;
  let bestD = Infinity;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive) continue;
    const d = (so.pos.x - x) ** 2 + (so.pos.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = so;
    }
  }
  return best;
}
