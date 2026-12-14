// Pila (Rome, active; data/abilities.ts PILA and PILUM). A cast arms the squad's pila for the ability's
// duration. While armed and out of melee, once the nearest enemy man in front is PILA.minRange to
// PILA.maxRange m from the squad's front rank, every man free to throw (alive, not in a duel, not
// knocked down) throws one pilum at that man's squad, each at his own moment within PILA.spread s.
// He plays the right-arm overhand throw (sim action 'fire'; render's CombatLayer picks the throw for
// sword and spear men) and the pilum leaves his hand PILA.release s into it. Pila are javelin
// projectiles (combat/projectiles.ts), so they kill and wound by the ranged hit table; one stopped by a
// shield may stick in it and strip it (hooks.ts pilumHit, shieldOf). The ability is spent when the last
// throw clip is over. A window that runs out with no throw just ends (the cooldown still runs).
// Free fields: `n` is 0 while armed and 1 while the men throw; `target` is the enemy squad thrown at.
// The per-man throw times live in a WeakMap beside the squad (allocated once per squad, reused).

import { PILA, PILUM } from '../../../data/abilities';
import { hostile } from '../../cities/sides';
import { coverAt } from '../../fieldworks/cover';
import { emboldened } from '../../generals/buffs';
import { terrainAt } from '../../map/heightfield';
import { TerrainKind } from '../../map/types';
import type { Soldier, Squad } from '../../types';
import type { World } from '../../World';
import { LAUNCH_Y_FOOT, LAUNCH_Y_MOUNTED, MISS_MAX, MISS_MIN, TARGET_Y_FOOT, TARGET_Y_MOUNTED } from '../../combat/constants';
import { flightTime, launch } from '../../combat/projectiles';
import { pickTarget } from '../../combat/ranged';
import { screened } from '../../combat/screen';
import { combatStateOf, isDown, squadCombatOf } from '../../combat/state';
import { supplyAim } from '../../combat/supply';
import { HIT, mounted, rangedHitChance, rollHit } from '../../combat/tables';
import type { AbilityEffect } from '../effect';
import { scatterHit } from '../hooks';
import type { AbilitySlot } from '../state';

/** A man's throw: none, waiting for his moment, in the clip before the release, pilum away. */
const IDLE = 0;
const WAIT = 1;
const WIND = 2;
const AWAY = 3;

/** Each man's throw (by index in sq.soldiers): the sim time his clip starts and how far he is. */
interface Throws {
  at: Float64Array;
  stage: Uint8Array;
}

const throwsOf = new WeakMap<Squad, Throws>();

/** The squad's throw record, made (or grown) for its soldiers. Allocates only on a squad's first throw. */
function throwsFor(sq: Squad): Throws {
  let t = throwsOf.get(sq);
  if (t === undefined || t.at.length < sq.soldiers.length) {
    t = { at: new Float64Array(sq.soldiers.length), stage: new Uint8Array(sq.soldiers.length) };
    throwsOf.set(sq, t);
  }
  return t;
}

/** A man who can throw now: alive, not in a duel, on his feet. */
const able = (so: Soldier, time: number): boolean => so.alive && so.foe === -1 && !isDown(so, time);

/** cos of the front arc each side of the squad's facing in which an enemy man counts as in front. */
const FRONT_COS = Math.cos((75 * Math.PI) / 180);

/** Scratch result of nearestInFront: the distance (m) of the nearest enemy man in front. */
let nearestGap = Infinity;

/**
 * The enemy squad of the nearest enemy man (foot or horse) in front of `sq`, measured from its front
 * rank, or null. Sets nearestGap. Scans the squads near the anchor; allocation free.
 */
function nearestInFront(world: World, sq: Squad): Squad | null {
  nearestGap = Infinity;
  const sc = squadCombatOf(sq);
  const fx = Math.sin(sq.facing);
  const fz = Math.cos(sq.facing);
  const files = Math.max(1, sq.files);
  const own = sq.soldiers;
  const prune = PILA.maxRange + sc.radius + 30;
  let best: Squad | null = null;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    // Not a general his guard screens (round 10b, combat/screen.ts).
    if (e.destroyed || e.garrison >= 0 || e.type.role !== 'military' || !hostile(world, sq.owner, e.owner) || screened(e)) continue;
    if (Math.abs(e.anchor.x - sq.anchor.x) > prune || Math.abs(e.anchor.z - sq.anchor.z) > prune) continue;
    const men = e.soldiers;
    for (let i = 0; i < men.length; i++) {
      const m = men[i]!;
      if (!m.alive) continue;
      const rx = m.pos.x - sc.cx;
      const rz = m.pos.z - sc.cz;
      const rl = Math.sqrt(rx * rx + rz * rz);
      if (rl > 1e-6 && (rx * fx + rz * fz) / rl < FRONT_COS) continue;
      // From the nearest man of the front rank (slots are packed over the living).
      for (let k = 0; k < own.length; k++) {
        const so = own[k]!;
        if (!so.alive || so.slot >= files) continue;
        const dx = m.pos.x - so.pos.x;
        const dz = m.pos.z - so.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < nearestGap * nearestGap) {
          nearestGap = Math.sqrt(d2);
          best = e;
        }
      }
    }
  }
  return best;
}

/** The window opened: every man able to throw gets his moment within PILA.spread s. */
function startThrows(world: World, sq: Squad, slot: AbilitySlot, tsq: Squad): void {
  const time = world.time;
  const t = throwsFor(sq);
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    t.stage[i] = IDLE;
    if (!able(so, time)) continue;
    t.at[i] = time + world.rng.range(0, PILA.spread);
    t.stage[i] = WAIT;
  }
  slot.n = 1;
  slot.target = tsq.id;
  // The throws are not cut short by the end of the armed window.
  slot.until = Math.max(slot.until, time + PILA.spread + PILA.clip + 0.1);
}

/** Put a man back to no action when the throw clip is still his (a duel or a knock may have taken over). */
function endClip(world: World, so: Soldier, at: number): void {
  if (so.action !== 'fire' || so.actionStart !== at) return;
  so.action = 'none';
  so.actionDur = 0;
  const cs = combatStateOf(world);
  cs.aimX[so.id] = Number.NaN;
  cs.aimZ[so.id] = Number.NaN;
}

/**
 * The pilum leaves the hand: pick a man of `tsq` (the nearer of two random picks within PILA.reach),
 * roll the hit as ranged.ts fire does (no streak smoothing: one throw each), and launch it.
 */
function throwPilum(world: World, sq: Squad, so: Soldier, tsq: Squad, dt: number): void {
  const tgt = pickTarget(world, tsq, so.pos.x, so.pos.z, PILA.reach);
  if (tgt === null) return;
  const rng = world.rng;
  const w = PILUM;
  const kind = w.projectile;
  const onMount = mounted(sq.type);
  const tMounted = mounted(tsq.type);
  const sg = world.surfaceY(so.pos.x, so.pos.z);
  const tg = world.surfaceY(tgt.pos.x, tgt.pos.z);
  const sx = so.pos.x;
  const sz = so.pos.z;
  const dist = Math.hypot(tgt.pos.x - sx, tgt.pos.z - sz);
  const p = Math.min(
    0.95,
    rangedHitChance({
      weapon: w,
      dist,
      cavalry: tMounted,
      forest: terrainAt(world.map, tgt.pos.x, tgt.pos.z) === TerrainKind.Forest,
      dh: sg - tg,
      gait: so.gait,
      suppression: sq.suppression,
      rank: sq.rank,
      led: emboldened(sq, world.tick, world.time),
    }) *
      squadCombatOf(sq).accuracy *
      supplyAim(sq) *
      scatterHit(tsq),
  );
  // One hit roll (play-test round 13); the hit's damage comes off the squad's pool on arrival.
  const result = rollHit(rng, p, coverAt(world, tgt, sx, sz)) ? HIT : 'miss';
  const sy = sg + (onMount ? LAUNCH_Y_MOUNTED : LAUNCH_Y_FOOT);
  // Lead the target by its velocity over the flight time.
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
    ty = world.surfaceY(tx, tz) + (tMounted ? TARGET_Y_MOUNTED : TARGET_Y_FOOT);
  }
  const T = flightTime(kind, Math.hypot(tx - sx, tz - sz), w.speed);
  launch(world, combatStateOf(world), kind, w, so, sq, sx, sy, sz, tx, ty, tz, T, result === 'miss' ? null : tgt, tsq, result);
}

export const pila: AbilityEffect = {
  problem(world, sq) {
    void world;
    return sq.engaged ? 'Not in a melee' : '';
  },
  start(world, sq, slot) {
    void world;
    void sq;
    slot.live = true;
    slot.n = 0;
    slot.target = -1;
  },
  stop(world, sq, slot) {
    const t = throwsOf.get(sq);
    if (t !== undefined) {
      const soldiers = sq.soldiers;
      for (let i = 0; i < soldiers.length && i < t.stage.length; i++) {
        if (t.stage[i]! >= WIND) endClip(world, soldiers[i]!, t.at[i]!);
        t.stage[i] = IDLE;
      }
    }
    slot.n = 0;
  },
  step(world, sq, slot, dt) {
    const time = world.time;
    if (slot.n === 0) {
      // Armed: wait for the nearest enemy man in front to come into the window, out of melee.
      if (sq.engaged || sq.retreating) return;
      const tsq = nearestInFront(world, sq);
      if (tsq === null || nearestGap < PILA.minRange || nearestGap > PILA.maxRange) return;
      startThrows(world, sq, slot, tsq);
    }
    const t = throwsOf.get(sq)!;
    const tsq = world.getSquad(slot.target);
    const target = tsq !== undefined && !tsq.destroyed ? tsq : null;
    const cs = combatStateOf(world);
    const soldiers = sq.soldiers;
    let left = 0;
    for (let i = 0; i < soldiers.length && i < t.stage.length; i++) {
      const stage = t.stage[i]!;
      if (stage === IDLE) continue;
      const so = soldiers[i]!;
      const at = t.at[i]!;
      if (!so.alive) {
        t.stage[i] = IDLE;
        continue;
      }
      if (stage === WAIT) {
        if (time < at) {
          left++;
          continue;
        }
        if (target === null || !able(so, time)) {
          t.stage[i] = IDLE;
          continue;
        }
        // The throw clip starts; he faces the enemy squad while he throws.
        t.at[i] = time;
        so.action = 'fire';
        so.actionStart = time;
        so.actionDur = PILA.clip;
        const tsc = squadCombatOf(target);
        cs.aimX[so.id] = tsc.cx;
        cs.aimZ[so.id] = tsc.cz;
        t.stage[i] = WIND;
        left++;
        continue;
      }
      if (stage === WIND) {
        if (time >= at + PILA.release - 1e-9) {
          // The pilum leaves the hand, unless a duel or a knock took him meanwhile.
          if (target !== null && able(so, time)) throwPilum(world, sq, so, target, dt);
          t.stage[i] = AWAY;
        }
        left++;
        continue;
      }
      if (time >= at + PILA.clip - 1e-9) {
        endClip(world, so, at);
        t.stage[i] = IDLE;
        continue;
      }
      left++;
    }
    if (left === 0) {
      // Every pilum is away and every clip over: Pila is spent.
      slot.n = 0;
      slot.on = false;
      slot.live = false;
    }
  },
  auto(world, sq) {
    // Closing on an enemy, or about to be charged, with an enemy squad near in front.
    if (sq.engaged || sq.retreating) return false;
    const closing = sq.charging || sq.target !== -1 || sq.order.kind === 'attack';
    const fx = Math.sin(sq.facing);
    const fz = Math.cos(sq.facing);
    const cosArc = Math.cos(PILA.autoArc);
    const r2 = PILA.autoRange * PILA.autoRange;
    const squads = world.squads;
    for (let q = 0; q < squads.length; q++) {
      const e = squads[q]!;
      if (e.destroyed || e.retreating || e.garrison >= 0 || e.type.role !== 'military' || !hostile(world, sq.owner, e.owner)) continue;
      const dx = e.anchor.x - sq.anchor.x;
      const dz = e.anchor.z - sq.anchor.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      const d = Math.sqrt(d2);
      if (d > 1e-6 && (dx * fx + dz * fz) / d < cosArc) continue;
      if (closing || e.charging || (e.order.kind === 'attack' && e.order.target === sq.id)) return true;
    }
    return false;
  },
};
