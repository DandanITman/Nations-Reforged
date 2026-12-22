// Ranged fire (docs/TECH.md sections 15.2, 15.3 and 23.2): bows and slings shoot one by one on
// staggered reloads, volley weapons fire rank by rank,
// bullets need a clear line past friends, and each shot makes one percentage hit roll at launch
// (play-test round 13; a hit takes HP off the target squad's pool on arrival); cover (field defenses
// and walls, GDD 9.11) turns its share of the hits into misses. Fire pot throwers with a structure order and no defenders to hit lob their pots onto the
// structure. Men on a wall (wallMen.ts, play-test round 3) shoot farther and a little better, from
// the wall top. A squad walking away from its target, or in a melee, does not shoot (no kiting,
// play-test round 4).
// Play-test round 16b (guns, "gunmen in gunpowder age are too weak"): gun squads fire past friends who
// are not right at their muzzles (at a loss of aim), loaded men who missed their rank's volley join the
// next one, a charge that comes within CLOSE_VOLLEY m gets a closing volley from every loaded man (enough
// hits stop the charge, charge.ts), and guns volley at a tower on the brain's word as bows do.

import { RANGED, type RangedWeaponDef } from '../../data/weapons';
import { heldVolley, scatterHit, squareLive, VOLLEY_GO, volleyAim, wallsReload } from '../abilities/hooks';
import { coverAt } from '../fieldworks/cover';
import { emboldened } from '../generals/buffs';
import { terrainAt } from '../map/heightfield';
import { TerrainKind } from '../map/types';
import type { Building, RangedResult, Soldier, Squad } from '../types';
import type { World } from '../World';
import {
  AIM_BOW,
  AIM_GUN,
  FIRE_HOLD,
  FIRST_SHOT_SPREAD,
  LAUNCH_Y_FOOT,
  LAUNCH_Y_MOUNTED,
  LOF_CLEARANCE,
  LOF_RETRY,
  LOF_SHARE,
  MISS_MAX,
  MISS_MIN,
  VOLLEY_WAIT,
  TARGET_Y_FOOT,
  TARGET_Y_MOUNTED,
  VOLLEY_JITTER,
  VOLLEY_RANK_GAP,
} from './constants';
import { flightTime, launch } from './projectiles';
import { inReach, len, nearestSoldier, segDist2 } from './scan';
import { mantletCover, volleyTower } from './siegeCover';
import { liveTarget } from './siegeState';
import { shootStructure, structureAimPoint } from './siegeShots';
import { squareTarget, squareTargets, squareVolley } from './squareFire';
import { gearWeapon } from './gear';
import { foe } from './sides';
import { screened } from './screen';
import { accuracyOf, combatStateOf, isDown, isStanding, squadCombatOf, type CombatState, type SquadCombat } from './state';
import { supplyAim } from './supply';
import { footprintDistance } from './structureHits';
import { HIT, mounted, rangedHitChance, rollHit } from './tables';
import { onWall, wallAim, wallLift, wallRangeMult } from './wallMen';
import { networkReload } from '../nations/network';
import { stormRate } from '../nations/egypt';
import { signalAim, signalHold, signalReload, SIGNAL_GO } from '../nations/nagashino';
import { moveShot, trotOnly } from '../nations/onTheMove';
import { warAim } from '../nations/warEdges';
import { truced } from '../heroes/buffs';
import { smokeAim } from '../nations/smoke';

/** cs.fired value from a shot until its reload is done (0 fresh, 1 fired before and loaded). */
const RELOADING = 2;

/** True when the soldier holds no running clip that a new aim should wait for. */
export function free(so: Soldier, time: number): boolean {
  if (so.action === 'none') return true;
  if (so.action === 'aim' || so.action === 'fire' || so.action === 'reload') return false;
  return time >= so.actionStart + so.actionDur;
}

export function cancelAim(cs: CombatState, so: Soldier): void {
  so.action = 'none';
  so.actionDur = 0;
  cs.aimX[so.id] = Number.NaN;
  cs.aimZ[so.id] = Number.NaN;
}

/** Scratch aim point on a structure. */
const bldAim = { x: 0, z: 0 };

/** Bows, slings, fire pots and guns of infantry and cavalry (crewed pieces live in artillery.ts). */
export function stepRanged(world: World, cs: CombatState, dt: number): void {
  const squads = world.squads;
  const time = world.time;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.type.ranged === null || sq.gun !== null || sq.garrison >= 0) continue;
    const sc = cs.scs[q]!;
    // The weapon as the owner's Forge gear makes it (play-test round 10b: bow range and pierce, gun reload and aim).
    const w = gearWeapon(sc.gear, RANGED[sq.type.ranged]);
    const range = w.range * wallRangeMult(sq);
    let t = sq.target !== -1 ? world.getSquad(sq.target) : undefined;
    // Round 16 (siege pass 2, siegeCover.ts): bows and slings of a Conquer City army shoot at a tower on the brain's word.
    // Round 16b (guns): gun squads too, by rank (structureVolley); a bullet suppresses a tower twice as much as an arrow.
    // A reachable wall defender takes priority over suppressing a tower during a building attack.
    const vt = sq.order.kind === 'attackBuilding' && t && onWall(t) ? null : volleyTower(world, sq);
    // Round 16b (guns): a charge about to hit home gets the closing volley, whatever the squad shot at.
    if (w.volley && vt === null && sc.enemyGap <= CLOSE_VOLLEY) {
      const c = closingVolley(world, cs, sq, sc, range);
      if (c !== null) t = c;
    }
    // A general his guard screens (round 10b, screen.ts) is not shot at as a target.
    const tsq = vt === null && t !== undefined && !t.destroyed && foe(cs, t.owner, sq.owner) && squadCombatOf(t).alive > 0 && !screened(t) ? t : null;
    const tsc = tsq !== null ? squadCombatOf(tsq) : null;
    // No squad to shoot, but a structure order and a weapon that hurts walls: shoot the structure.
    const bld: Building | null = vt ?? (tsq === null && w.structure > 0 && !w.volley ? liveTarget(world, sq) : null);
    if (bld !== null) structureAimPoint(bld, sc.cx, sc.cz, bldAim);
    // No shooting on the way back (play-test round 4): a retreat, a skirmish back-off, or any walk
    // that takes the squad away from what it shoots at. Nor in a melee: a squad in contact fights
    // hand to hand, its free men do not shoot point blank past their friends.
    // Yabusame and Furusiyya (round 10b, sim/nations/onTheMove.ts) lift the way-back rule for their riders.
    const away = tsc !== null ? movingAway(sq, tsc.cx, tsc.cz) : bld !== null && movingAway(sq, bldAim.x, bldAim.z);
    const onMove = tsc !== null ? moveShot(world, sq) : 0;
    const plainShot =
      (tsq !== null || bld !== null) &&
      !sq.retreating &&
      !sc.fleeRun &&
      !sq.engaged &&
      sq.stance !== 'holdFire' &&
      (!w.volley || isStanding(sq, sc)) &&
      (!away || onMove > 0);
    // England's hollow square (round 10b, squareFire.ts): each face shoots at the foes on its own side,
    // in a melee too (men in a duel excepted), instead of the squad's one target.
    const inSquare = squareLive(sq);
    const square = inSquare && squareTargets(world, cs, sq, sc, range);
    // Nobody shoots in Jigonhsasee's truce (round 17, heroes/cries.ts).
    const canShoot = !truced(sq, time) && (inSquare ? square : plainShot);
    const aimTime = w.volley ? AIM_GUN : AIM_BOW;
    const broken = sq.retreating;

    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive) continue;
      // A gunner cannot load while fighting with his bayonet.
      if (so.reload > 0 && (!w.volley || so.foe === -1)) so.reload = Math.max(0, so.reload - dt);
      const busy = so.foe !== -1 || isDown(so, time);
      if (busy) {
        if (so.action === 'aim' || so.action === 'fire' || so.action === 'reload') cancelAim(cs, so);
        continue;
      }
      if (so.action === 'aim') {
        if (!canShoot) cancelAim(cs, so);
        else if (time >= so.actionStart + so.actionDur - 1e-9) {
          if (inSquare) {
            const ft = squareTarget(sq, so);
            if (ft !== null) fire(world, cs, sq, so, w, range, ft, aimTime, dt);
            else cancelAim(cs, so);
          } else if (tsq !== null) fire(world, cs, sq, so, w, range, tsq, aimTime, dt);
          else throwAt(world, cs, sq, so, w, bld!, aimTime);
        }
        continue;
      }
      if (so.action === 'fire') {
        if (time >= so.actionStart + FIRE_HOLD - 1e-9) {
          // A retreating man does not stop to reload; he picks it up again when the retreat ends.
          so.action = broken ? 'none' : 'reload';
          so.actionStart = time;
          so.actionDur = broken ? 0 : so.reload;
          cs.aimX[so.id] = Number.NaN;
          cs.aimZ[so.id] = Number.NaN;
        }
        continue;
      }
      if (so.action === 'reload') {
        if (so.reload > 0) continue;
        so.action = 'none';
        so.actionDur = 0;
        cs.fired[so.id] = 1;
      } else if (cs.fired[so.id] === RELOADING && free(so, time)) {
        if (so.reload <= 0) cs.fired[so.id] = 1;
        else if (!broken) {
          // A flinch, a shield block, a duel or a knockdown cut the reload clip short: go on.
          so.action = 'reload';
          so.actionStart = time;
          so.actionDur = so.reload;
          continue;
        }
      }
      // Bows pick their own moment; volley weapons wait for their rank's turn below.
      if (w.volley || inSquare || !canShoot || so.reload > 0 || !free(so, time)) continue;
      if (cs.fired[so.id] === 0) {
        // A fresh squad's first arrows go out one by one, not all at once.
        cs.fired[so.id] = 1;
        so.reload = world.rng.range(0, FIRST_SHOT_SPREAD);
        continue;
      }
      if (tsc !== null) {
        // The one range measure (play-test round 13): a man of the target within range of this man.
        if (!inReach(tsq!, tsc, so.pos.x, so.pos.z, range)) continue;
        // Yabusame riders loose on the way back at a trot only, not at a gallop.
        if (away && so.gait === 'run' && trotOnly(sq)) continue;
        startAim(cs, so, time, aimTime, tsc.cx, tsc.cz);
      } else {
        if (footprintDistance(bld!, so.pos.x, so.pos.z) > range) continue;
        startAim(cs, so, time, aimTime, bldAim.x, bldAim.z);
      }
    }
    if (inSquare) {
      if (canShoot) squareVolley(world, cs, sq, range);
    } else if (w.volley) stepVolley(world, cs, sq, sc, w, range, canShoot ? tsq : null, canShoot ? tsc : null, canShoot ? bld : null, dt);
  }
}

/** True when the squad walks a path whose next leg points away from (x, z) (more than 90 degrees off). */
export function movingAway(sq: Squad, x: number, z: number): boolean {
  if (sq.path.length === 0) return false;
  const a = sq.anchor;
  const wp = sq.path[0]!;
  return (wp.x - a.x) * (x - a.x) + (wp.z - a.z) * (z - a.z) < 0;
}

function startAim(cs: CombatState, so: Soldier, time: number, dur: number, x: number, z: number): void {
  so.action = 'aim';
  so.actionStart = time;
  so.actionDur = dur;
  cs.aimX[so.id] = x;
  cs.aimZ[so.id] = z;
}

/** Keep the files in place. After the first rank fires it kneels to clear the rear rank's view. */
function stepVolley(
  world: World,
  cs: CombatState,
  sq: Squad,
  sc: SquadCombat,
  w: RangedWeaponDef,
  range: number,
  tsq: Squad | null,
  tsc: SquadCombat | null,
  bld: Building | null,
  dt: number,
): void {
  const time = world.time;
  const files = Math.max(1, sq.files);
  if (sc.volleyT > 0) sc.volleyT = Math.max(0, sc.volleyT - dt);
  if (sc.volleyT > 1e-9 || sc.alive === 0) return;
  if (tsq === null || tsc === null) {
    if (bld !== null) structureVolley(world, cs, sq, sc, w, range, bld, files);
    return;
  }
  // Hold Volley (abilities/hooks.ts, round 10b): hold fire until the enemy is close, then every man fires at once.
  if (heldVolley(cs, sq, sc, world.getSquad(sq.target), tsc, range, AIM_GUN, time) !== VOLLEY_GO) return;
  // Nagashino Volley (round 10b, sim/nations/nagashino.ts): wait for the general's arm to drop, then all fire.
  if (signalHold(cs, sq, tsc, range, AIM_GUN, time) !== SIGNAL_GO) return;
  const ranks = Math.max(1, Math.ceil(sc.alive / files));
  const k = sc.volleyRank % ranks;
  const lo = k * files;
  const hi = lo + files;
  const cadence = volleyCadence(w, ranks);
  let eligible = 0;
  let loaded = 0;
  let ready = 0;
  let soon = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive || so.slot < lo || so.slot >= hi) continue;
    if (so.foe !== -1 || isDown(so, time) || so.action === 'aim' || so.action === 'fire') continue;
    eligible++;
    if (so.reload <= 0) loaded++;
    else {
      if (so.reload <= VOLLEY_WAIT) soon++;
      continue;
    }
    if (inReach(tsq, tsc, so.pos.x, so.pos.z, range)) ready++;
  }
  // A rank still loading must keep its turn. Skip an empty or out-of-range rank,
  // e.g. when the front can just reach the target but the rear cannot.
  if (eligible === 0 || (loaded > 0 && ready === 0 && soon === 0)) {
    sc.volleyRank = (k + 1) % ranks;
    return;
  }
  if (ready === 0 || soon > 0 || loaded * 2 < eligible) return;
  // Line of fire (play-test round 13): each ready man's line to the nearest man of the target.
  if (lofMark.length < sq.soldiers.length) lofMark = new Uint8Array(sq.soldiers.length * 2);
  let clear = 0;
  let blocked = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    lofMark[i] = 0;
    if (!so.alive || so.slot < lo || so.slot >= hi) continue;
    if (so.foe !== -1 || isDown(so, time) || so.action === 'aim' || so.action === 'fire') continue;
    if (so.reload > 0 || !inReach(tsq, tsc, so.pos.x, so.pos.z, range)) continue;
    const n = w.projectile === 'bullet' ? nearestSoldier(tsq, so.pos.x, so.pos.z) : null;
    // Round 16b (guns): only a friend right at the muzzle holds the shot (muzzleClear).
    if (n !== null && !muzzleClear(world, cs, sq, so.pos.x, so.pos.z, n.pos.x, n.pos.z)) {
      blocked++;
      continue;
    }
    lofMark[i] = 1;
    clear++;
  }
  // Round 16b (guns): a loaded man of another rank who missed his own rank's volley (a flinch, a duel, a
  // knockdown, a gap he filled) fires with this one, so no loaded piece waits a whole round. Fresh men
  // (fired 0) wait for their rank: the first volleys still go rank by rank.
  if (k > 0 && blocked <= clear) {
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive || so.slot >= lo || so.reload > 0 || cs.fired[so.id] !== 1) continue;
      if (so.foe !== -1 || isDown(so, time) || so.action === 'aim' || so.action === 'fire') continue;
      if (!inReach(tsq, tsc, so.pos.x, so.pos.z, range)) continue;
      const n = w.projectile === 'bullet' ? nearestSoldier(tsq, so.pos.x, so.pos.z) : null;
      if (n !== null && !muzzleClear(world, cs, sq, so.pos.x, so.pos.z, n.pos.x, n.pos.z)) continue;
      lofMark[i] = 1;
    }
  }
  if (blocked > clear) {
    sc.lofBlocked++;
    if (sc.lofBlocked >= 2) sc.lofStep = true;
    if (clear === 0 || sc.lofBlocked < LOF_HOLDS) {
      sc.volleyT = LOF_RETRY;
      return;
    }
  } else sc.lofBlocked = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (lofMark[i] === 1) startAim(cs, so, time, AIM_GUN + world.rng.range(0, VOLLEY_JITTER), tsc.cx, tsc.cz);
  }
  sc.volleyT = cadence;
  sc.volleyRank = (k + 1) % ranks;
}

/** Volleys a rank holds while most of its men have a friend in the line, before the clear men fire alone. */
const LOF_HOLDS = 4;
/** Scratch for stepVolley: 1 for the men of the firing rank who fire, indexed like squad.soldiers. */
let lofMark = new Uint8Array(32);

/**
 * Play-test round 16b (guns): a gun squad's bullets are stopped only by a friend within LOF_CLEARANCE of
 * the first LOF_NEAR m of the line (a man right at the muzzle). Past that the gunners fire through the
 * gaps of the line ahead (round 13 held the volley for any friend in the first LOF_SHARE of the line, so
 * guns behind or beside their own melee stood silent through most of a fight), but a shot whose whole
 * line is not clear (lineClear) aims worse: x PAST_FRIENDS.
 */
export const LOF_NEAR = 6;
// 115 damage × 0.75 keeps a screened volley just under its previous 130 × 0.7.
export const PAST_FRIENDS = 0.75;

/** True when no friendly soldier of another squad stands within LOF_CLEARANCE of the first LOF_NEAR m of the line. */
export function muzzleClear(world: World, cs: CombatState, sq: Squad, sx: number, sz: number, tx: number, tz: number): boolean {
  const d = len(tx - sx, tz - sz);
  // lineClear checks the first LOF_SHARE of the line it is given.
  const k = d > 1e-6 ? Math.min(1, LOF_NEAR / (LOF_SHARE * d)) : 1;
  return lineClear(world, cs, sq, sx, sz, sx + (tx - sx) * k, sz + (tz - sz) * k);
}

/**
 * The closing volley (play-test round 16b, guns: "a volley at close range stops a charge"). When enemy
 * foot or horse that comes at a standing gun squad (charging, or with the squad as its target, and not
 * yet in a melee) is within CLOSE_VOLLEY m (edge to edge), every loaded man of every rank presents and
 * fires within CLOSE_AIM + CLOSE_JITTER s, at that enemy, whatever the squad was shooting at. Unloaded
 * men do not fire (the reload stays honest). Once per CLOSE_AGAIN s. Each hit of it counts against the
 * chargers: CLOSE_STOP of their living men hit (at least CLOSE_STOP_MIN) within CLOSE_SHAKE s stops the
 * charge (volleyStops, read by charge.ts): they close without the impact.
 */
export const CLOSE_VOLLEY = 15;
export const CLOSE_AIM = 0.9;
export const CLOSE_JITTER = 0.15;
export const CLOSE_AGAIN = 6;
export const CLOSE_STOP = 0.25;
export const CLOSE_STOP_MIN = 2;
export const CLOSE_SHAKE = 1.5;

/** A squad's closing volley: its target while the shots are being presented, and when it was called. */
interface Closing {
  target: Squad | null;
  until: number;
  at: number;
}

/** Closing volley hits a squad took: the count, and the time of the first of them. */
interface Shaken {
  at: number;
  hits: number;
}

// In memory only (not saved or hashed: saves replay the commands, and both follow from the sim).
const closings = new WeakMap<Squad, Closing>();
const shakes = new WeakMap<Squad, Shaken>();

/** True while squad `sq` (the shooter) has a closing volley at the shoulder. */
function closingNow(sq: Squad, time: number): boolean {
  const c = closings.get(sq);
  return c !== undefined && c.target !== null && time < c.until;
}

/** A closing volley ball hit a man of `tsq`. */
function shake(tsq: Squad, time: number): void {
  const s = shakes.get(tsq);
  if (s === undefined) shakes.set(tsq, { at: time, hits: 1 });
  else if (time - s.at > CLOSE_SHAKE) {
    s.at = time;
    s.hits = 1;
  } else s.hits++;
}

/** True when a closing volley just hit enough of charging squad `sq` to stop its charge (charge.ts). */
export function volleyStops(sq: Squad, time: number): boolean {
  const s = shakes.get(sq);
  if (s === undefined || time - s.at > CLOSE_SHAKE) return false;
  return s.hits >= Math.max(CLOSE_STOP_MIN, Math.ceil(squadCombatOf(sq).alive * CLOSE_STOP));
}

/**
 * Squad `sq`'s closing volley (see CLOSE_VOLLEY): the enemy squad it is fired at while it lasts, else
 * null. Calls the volley when a charger is close enough and a loaded man has a clear muzzle.
 */
function closingVolley(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, range: number): Squad | null {
  const time = world.time;
  const c = closings.get(sq);
  if (c !== undefined && c.target !== null) {
    if (time < c.until && !c.target.destroyed && squadCombatOf(c.target).alive > 0) return c.target;
    c.target = null;
  }
  if (c !== undefined && time - c.at < CLOSE_AGAIN) return null;
  if (sq.retreating || sc.fleeRun || sq.engaged || sq.stance === 'holdFire' || sc.alive === 0 || !isStanding(sq, sc) || squareLive(sq)) return null;
  // The charger: the nearest enemy foot or horse coming at this squad.
  const squads = world.squads;
  let e: Squad | null = null;
  let ec: SquadCombat | null = null;
  let best = CLOSE_VOLLEY;
  for (let q = 0; q < squads.length; q++) {
    const o = squads[q]!;
    if (o.destroyed || o.type.ranged !== null || o.garrison >= 0 || o.engaged || o.retreating || !foe(cs, o.owner, sq.owner)) continue;
    // Horse and chariots close too fast for it: gunners alone are ridden down, that is what their pikes are for.
    if (mounted(o.type)) continue;
    if (!o.charging && o.target !== sq.id && !(o.order.kind === 'attack' && o.order.target === sq.id)) continue;
    const oc = cs.scs[q]!;
    if (oc.alive === 0 || screened(o)) continue;
    const gap = len(oc.cx - sc.cx, oc.cz - sc.cz) - oc.radius - sc.radius;
    if (gap > best) continue;
    best = gap;
    e = o;
    ec = oc;
  }
  if (e === null || ec === null) return null;
  let n = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive || so.reload > 0 || so.foe !== -1 || isDown(so, time) || so.action === 'fire') continue;
    if (so.action === 'aim') {
      // Already at the shoulder: his ball goes at the charger with the rest.
      n++;
      continue;
    }
    const m = nearestSoldier(e, so.pos.x, so.pos.z);
    if (m === null || !inReach(e, ec, so.pos.x, so.pos.z, range) || !muzzleClear(world, cs, sq, so.pos.x, so.pos.z, m.pos.x, m.pos.z)) continue;
    startAim(cs, so, time, CLOSE_AIM + world.rng.range(0, CLOSE_JITTER), ec.cx, ec.cz);
    n++;
  }
  if (n === 0) return null;
  // Long enough for a man who was already aiming with his rank (AIM_GUN) to fire at the charger too.
  const until = time + AIM_GUN + VOLLEY_JITTER + 0.1;
  if (c === undefined) closings.set(sq, { target: e, until, at: time });
  else {
    c.target = e;
    c.until = until;
    c.at = time;
  }
  // The rank volleys go on after it.
  sc.volleyT = Math.max(sc.volleyT, CLOSE_AIM + CLOSE_JITTER + 0.3);
  return e;
}

/**
 * A rank's volley at structure `b` (a tower the brain called, siegeCover.ts): the loaded men of the rank
 * whose turn it is, within `range` of its footprint, aim together once half of them are loaded; the
 * next rank follows a cadence later.
 */
function structureVolley(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, w: RangedWeaponDef, range: number, b: Building, files: number): void {
  const time = world.time;
  const ranks = Math.max(1, Math.ceil(sc.alive / files));
  const k = sc.volleyRank % ranks;
  const lo = k * files;
  const hi = lo + files;
  let inRange = 0;
  let ready = 0;
  let soon = false;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive || so.slot < lo || so.slot >= hi) continue;
    if (so.foe !== -1 || isDown(so, time) || so.action === 'aim' || so.action === 'fire') continue;
    if (footprintDistance(b, so.pos.x, so.pos.z) > range) continue;
    inRange++;
    if (so.reload <= 0) ready++;
    else if (so.reload <= VOLLEY_WAIT) soon = true;
  }
  if (inRange === 0) {
    sc.volleyRank = (k + 1) % ranks;
    return;
  }
  if (ready === 0 || soon || ready * 2 < inRange) return;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive || so.slot < lo || so.slot >= hi || so.reload > 0) continue;
    if (so.foe !== -1 || isDown(so, time) || so.action === 'aim' || so.action === 'fire') continue;
    if (footprintDistance(b, so.pos.x, so.pos.z) > range) continue;
    startAim(cs, so, time, AIM_GUN + world.rng.range(0, VOLLEY_JITTER), bldAim.x, bldAim.z);
  }
  sc.volleyT = volleyCadence(w, ranks);
  sc.volleyRank = (k + 1) % ranks;
}

/** The gap between ranks is short even with slow weapons. Reloads govern the next cycle. */
export function volleyCadence(w: RangedWeaponDef, ranks: number): number {
  return Math.min(VOLLEY_RANK_GAP, w.reloadMin / Math.max(1, ranks));
}

/**
 * A living soldier of `tsq` within `range` of (x, z), biased to the nearest rank: the nearer of two
 * random picks. Null when none is in range. With `lof` (a squad shooting bullets, play-test round 13) a
 * pick with a friend in the line gives way to the other pick, then to the nearest man in range, so a
 * gunner aims at a man he can hit past his friends (fire() still checks the line it gets).
 */
export function pickTarget(world: World, tsq: Squad, x: number, z: number, range: number, lof: Squad | null = null): Soldier | null {
  const r2 = range * range;
  let n = 0;
  for (let i = 0; i < tsq.soldiers.length; i++) {
    const so = tsq.soldiers[i]!;
    if (!so.alive) continue;
    const dx = so.pos.x - x;
    const dz = so.pos.z - z;
    if (dx * dx + dz * dz <= r2) n++;
  }
  if (n === 0) return null;
  const ia = world.rng.int(0, n - 1);
  const ib = world.rng.int(0, n - 1);
  let a: Soldier | null = null;
  let b: Soldier | null = null;
  let k = 0;
  for (let i = 0; i < tsq.soldiers.length; i++) {
    const so = tsq.soldiers[i]!;
    if (!so.alive) continue;
    const dx = so.pos.x - x;
    const dz = so.pos.z - z;
    if (dx * dx + dz * dz > r2) continue;
    if (k === ia) a = so;
    if (k === ib) b = so;
    k++;
  }
  if (a === null || b === null) return a ?? b;
  const da = (a.pos.x - x) ** 2 + (a.pos.z - z) ** 2;
  const db = (b.pos.x - x) ** 2 + (b.pos.z - z) ** 2;
  const first = db < da ? b : a;
  if (lof === null) return first;
  const cs = combatStateOf(world);
  if (lineClear(world, cs, lof, x, z, first.pos.x, first.pos.z)) return first;
  const second = first === a ? b : a;
  if (second !== first && lineClear(world, cs, lof, x, z, second.pos.x, second.pos.z)) return second;
  const near = nearestSoldier(tsq, x, z);
  if (near !== null && near !== first && near !== second && lineClear(world, cs, lof, x, z, near.pos.x, near.pos.z)) return near;
  return first;
}

/**
 * Line of fire (TECH 15.2): false when a friendly soldier (own or allied) of another squad stands
 * within LOF_CLEARANCE of the first LOF_SHARE of the line from (sx, sz) to (tx, tz).
 */
export function lineClear(world: World, cs: CombatState, sq: Squad, sx: number, sz: number, tx: number, tz: number): boolean {
  const ex = sx + (tx - sx) * LOF_SHARE;
  const ez = sz + (tz - sz) * LOF_SHARE;
  const c2 = LOF_CLEARANCE * LOF_CLEARANCE;
  const squads = world.squads;
  // Reuse the combat grid on large maps. A short line needs a handful of nearby
  // cells even if there are hundreds of squads elsewhere. For dense cells that
  // fill the scratch buffer, or a long diagonal, use the full squad scan below.
  if (squads.length >= 32) {
    const h = cs.hash;
    const minX = Math.floor((Math.min(sx, ex) - LOF_CLEARANCE) * h.invCell);
    const minZ = Math.floor((Math.min(sz, ez) - LOF_CLEARANCE) * h.invCell);
    const maxX = Math.floor((Math.max(sx, ex) + LOF_CLEARANCE) * h.invCell);
    const maxZ = Math.floor((Math.max(sz, ez) + LOF_CLEARANCE) * h.invCell);
    if ((maxX - minX + 1) * (maxZ - minZ + 1) <= squads.length * 2) {
      const n = h.queryCells(minX, minZ, maxX, maxZ, cs.nbuf);
      if (n < cs.nbuf.length) {
        for (let i = 0; i < n; i++) {
          const j = cs.nbuf[i]!;
          const f = cs.itemSquad[j]!;
          if (f === sq || f.destroyed || foe(cs, f.owner, sq.owner)) continue;
          const so = cs.items[j]!;
          if (so.alive && segDist2(so.pos.x, so.pos.z, sx, sz, ex, ez) < c2) return false;
        }
        return true;
      }
    }
  }
  for (let q = 0; q < squads.length; q++) {
    const f = squads[q]!;
    if (f === sq || f.destroyed || foe(cs, f.owner, sq.owner)) continue;
    const fc = cs.scs[q]!;
    if (fc.alive === 0) continue;
    const lim = fc.radius + LOF_CLEARANCE;
    if (segDist2(fc.cx, fc.cz, sx, sz, ex, ez) > lim * lim) continue;
    for (let i = 0; i < f.soldiers.length; i++) {
      const so = f.soldiers[i]!;
      if (so.alive && segDist2(so.pos.x, so.pos.z, sx, sz, ex, ez) < c2) return false;
    }
  }
  return true;
}

/** The aim ran out: pick a target soldier, check the line, roll the shot and launch it. `range`: the weapon's, grown on a wall. */
function fire(
  world: World,
  cs: CombatState,
  sq: Squad,
  so: Soldier,
  w: RangedWeaponDef,
  range: number,
  tsq: Squad,
  aimTime: number,
  dt: number,
): void {
  const rng = world.rng;
  const tgt = pickTarget(world, tsq, so.pos.x, so.pos.z, range, w.projectile === 'bullet' ? sq : null);
  if (tgt === null) {
    cancelAim(cs, so);
    so.reload = LOF_RETRY;
    return;
  }
  // Round 16b (guns): only a friend right at the muzzle stops the shot (muzzleClear); friends further
  // down the line cost aim (PAST_FRIENDS below).
  if (w.projectile === 'bullet' && !muzzleClear(world, cs, sq, so.pos.x, so.pos.z, tgt.pos.x, tgt.pos.z)) {
    cancelAim(cs, so);
    so.reload = LOF_RETRY;
    return;
  }
  const past = w.projectile === 'bullet' && !lineClear(world, cs, sq, so.pos.x, so.pos.z, tgt.pos.x, tgt.pos.z) ? PAST_FRIENDS : 1;
  const onMount = mounted(sq.type);
  const tMounted = mounted(tsq.type);
  const sg = world.surfaceY(so.pos.x, so.pos.z);
  const tg = world.surfaceY(tgt.pos.x, tgt.pos.z);
  // Men on a wall shoot down from its walk, and are shot at up there.
  const sLift = wallLift(sq);
  const tLift = wallLift(tsq);
  const dist = len(tgt.pos.x - so.pos.x, tgt.pos.z - so.pos.z);
  // Shooting on the way back (Yabusame, Furusiyya): a fixed accuracy in place of the gait's.
  const onMove = so.gait !== 'idle' ? moveShot(world, sq) : 0;
  const kiting = onMove > 0 && movingAway(sq, tsq.anchor.x, tsq.anchor.z);
  const base = Math.min(
    0.95,
    rangedHitChance({
      weapon: w,
      // Falloff over the grown range of a wall.
      dist: (dist * w.range) / range,
      cavalry: tMounted,
      forest: terrainAt(world.map, tgt.pos.x, tgt.pos.z) === TerrainKind.Forest,
      // Shooting down from a wall helps. The walk itself grants no second defense against incoming shots.
      dh: sg - tg + Math.max(0, sLift - tLift),
      gait: kiting ? 'idle' : so.gait,
      suppression: sq.suppression,
      rank: sq.rank,
      led: emboldened(sq, world.tick, world.time),
    }) *
      accuracyOf(sq) *
      supplyAim(sq) *
      wallAim(sq) *
      // Round 10b abilities (abilities/hooks.ts): the held volley aims better, scattered riders are hit less.
      volleyAim(sq, world.time) *
      scatterHit(tsq) *
      // Round 10b Japan: Metsubushi smoke at either end, the Nagashino signal volley, shooting on the move.
      smokeAim(world, so.pos.x, so.pos.z, tgt.pos.x, tgt.pos.z) *
      signalAim(sq, world.time) *
      // Round 17: an ambush from the trees, and men out of order after a feint (sim/nations/warEdges.ts).
      warAim(world, sq, tsq) *
      (kiting ? onMove : 1) *
      past,
  );
  const kind = w.projectile;
  // Play-test round 13: one percentage roll, cover taking its share (the shot strikes the work or the
  // wall instead). The damage of a hit comes off the squad's pool when it arrives (projectiles.ts).
  // Round 16 (siege pass 2): mantlets cover men at the walls from the front (siegeCover.ts).
  const result: RangedResult = rollHit(rng, base, Math.max(coverAt(world, tgt, so.pos.x, so.pos.z), mantletCover(world, tsq, so.pos.x, so.pos.z, kind))) ? HIT : 'miss';
  // Round 16b (guns): the hits of a closing volley count toward stopping the charge (volleyStops).
  if (result !== 'miss' && w.volley && closingNow(sq, world.time)) shake(tsq, world.time);

  // Lead the target by its current velocity over the flight time.
  const sx = so.pos.x;
  const sz = so.pos.z;
  // From a wall the shot leaves the wall top; a man on a wall is hit up there.
  const sy = sg + sLift + (onMount ? LAUNCH_Y_MOUNTED : LAUNCH_Y_FOOT);
  const lead = flightTime(kind, dist, w.speed);
  let tx = tgt.pos.x + ((tgt.pos.x - tgt.prevPos.x) / dt) * lead;
  let tz = tgt.pos.z + ((tgt.pos.z - tgt.prevPos.z) / dt) * lead;
  let ty: number;
  if (result === 'miss') {
    const ang = rng.range(-Math.PI, Math.PI);
    const r = rng.range(MISS_MIN, MISS_MAX);
    tx += Math.sin(ang) * r;
    tz += Math.cos(ang) * r;
    ty = world.groundY(tx, tz);
  } else {
    ty = world.surfaceY(tx, tz) + tLift + (tMounted ? TARGET_Y_MOUNTED : TARGET_Y_FOOT);
  }
  const T = flightTime(kind, len(tx - sx, tz - sz), w.speed);
  launch(world, cs, kind, w, so, sq, sx, sy, sz, tx, ty, tz, T, result === 'miss' ? null : tgt, tsq, result);
  shotTaken(world, cs, so, w, aimTime, tgt.pos.x, tgt.pos.z);
  // England's Network of Castles (round 10b, sim/nations/network.ts): men near a castle in a fight reload faster.
  so.reload *= networkReload(sq);
  // Egypt's Arrow Storm and Japan's Nagashino reload (round 10b): faster reloads while they last.
  so.reload *= stormRate(sq) * signalReload(sq, world.time) * wallsReload(sq);
}

/** The shot is away: the `fire` clip, then the reload (the aim time counts toward it). */
function shotTaken(world: World, cs: CombatState, so: Soldier, w: RangedWeaponDef, aimTime: number, ax: number, az: number): void {
  so.action = 'fire';
  so.actionStart = world.time;
  so.actionDur = 0;
  cs.aimX[so.id] = ax;
  cs.aimZ[so.id] = az;
  cs.fired[so.id] = RELOADING;
  so.reload = Math.max(0.5, world.rng.range(w.reloadMin, w.reloadMax) - aimTime);
}

/** A fire pot (or any wall-hurting hand weapon) lobbed at structure `b` (TECH 23.2). */
function throwAt(world: World, cs: CombatState, sq: Squad, so: Soldier, w: RangedWeaponDef, b: Building, aimTime: number): void {
  if (footprintDistance(b, so.pos.x, so.pos.z) > w.range * wallRangeMult(sq)) {
    cancelAim(cs, so);
    so.reload = LOF_RETRY;
    return;
  }
  const sy = world.surfaceY(so.pos.x, so.pos.z) + wallLift(sq) + (mounted(sq.type) ? LAUNCH_Y_MOUNTED : LAUNCH_Y_FOOT);
  shootStructure(world, cs, sq, so, w, so.pos.x, sy, so.pos.z, b);
  shotTaken(world, cs, so, w, aimTime, bldAim.x, bldAim.z);
}
