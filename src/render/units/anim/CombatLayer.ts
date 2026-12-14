// Combat animation layer per soldier (docs/TECH.md section 15.8). Picks the clip for the sim action
// (Soldier.action, actionStart, actionDur), cross-fades between actions, keeps a fighting stance up
// while engaged, layers the charge carry and the flee, and blends all of it over locomotion:
// arms take absolute poses, the body takes offsets, the legs take offsets only while standing
// (or are replaced by crouches), so a walking archer still walks with the bow. Rome's shield lock
// (a squad in a testudo) is a held layer over the stance. Allocation free.

import { hash32 } from '../../../core/rng';
import { KIRIKOMI } from '../../../data/japan';
import { COHORT_DRILL } from '../../../data/nationTechs';
import { testudoFiles } from '../../../data/rome';
import { chargeKnocks, kirikomiOn, spearsSet, squareLive } from '../../../sim/abilities/hooks';
import { isDrilled } from '../../../sim/nations/cohortDrill';
import { squareSlot } from '../../../sim/units/motion';
import { outerRow } from '../../../sim/units/square';
import type { Soldier, Squad } from '../../../sim/types';
import { Bone, BONE_MIRROR, OFFSET, POSE_SIZE } from '../rig';
import { ARM_L, ARM_R, KEYS, keysAt, LEG_FROM, LEG_TO, loopTime, playLength, type ActClip } from './act';
import { CHARGE_LEAN } from './clipsAbility';
import { SLING_LOADED, SLING_RELEASE } from './clipsSling';
import { THROW_RELEASE, THROW_TAKE } from './clipsThrow';
import { lockPlace } from './clipsTestudo';
import type { CombatSet } from './combatSet';
import { updateEngine } from './EngineLayer';
import { React, type ActLayer, type SoldierAnim } from './SoldierAnim';

/**
 * Rome's shield lock: seconds to lock in or open up (linear, eased where applied), and to move the
 * shield to a new place in the block when slots are repacked.
 */
const LOCK_TIME = 0.3;
const PLACE_TIME = 0.4;
/** Smoothing rates (1/s) of the stance, charge and flee layers. */
const READY_RATE = 5;
const CHARGE_RATE = 4;
const FLEE_RATE = 2.5;
/** Seconds the stance stays up after the last action. */
const STANCE_HOLD = 1.6;
/** Seconds a held clip may outlast its action's time before it lets go (a stuck action). */
const STUCK = 3;
/** Ground speed (m/s) above which a charging soldier carries his weapon into the charge. */
const CHARGE_SPEED = 2;
/** Reaction length (s). */
const REACT_TIME = 0.45;
/** Reload stretch: loop repeats cap, and the slowest and fastest playback. */
const MAX_LOOPS = 6;
const RATE_MIN = 0.55;
const RATE_MAX = 1.6;
/** First rank drops after recoil. Let it settle below the second salvo before standing up. */
const DUCK_HOLD = 1.85;
const DUCK_OUT = 0.42;
/**
 * Swings: the blow lands this share into the swing time (the sim reports the landing then), so a
 * swing plays at the rate that puts its strike key there, within these limits.
 */
const STRIKE_SHARE = 0.56;
const SWING_RATE_MIN = 0.6;
const SWING_RATE_MAX = 1.8;
/** A landing blow snaps a swing still winding up forward to its strike if it is this close (s). */
const SNAP_WINDOW = 0.25;
const EPS = 0.002;
/** Both arms. */
const FULL = 3;

const UPPER_L = Bone.UpperArmL * 3;
const UPPER_R = Bone.UpperArmR * 3;
/** Charge! lean channels: pelvis, torso and head. */
const LEAN_TO = Bone.Head * 3 + 3;

/** The rally's cheer and point are not fighting: they raise no fighting stance before or after. */
const rallyAct = (a: Soldier['action']): boolean => a === 'cheer' || a === 'point';

/** Swing variant for a soldier's swing (stable for the swing, varies from swing to swing). */
function swingOf(set: CombatSet, so: Soldier): ActClip {
  if (set.rush && so.actionDur === KIRIKOMI.swingDur) return set.rush[0];
  const n = set.swings.length;
  return set.swings[hash32(so.id * 7919 + Math.round(so.actionStart * 20)) % n]!;
}

/**
 * The clip a sim action plays, or null (no clip: the stance covers it). `mounted`: a rider or a
 * chariot fighter (a knockdown rocks him where he is). `side`: a siege crewman's side of his engine
 * (-1 plays the mirrored work clips). `rank`: a brace under Set Spears (play-test round 10b), 1 the
 * front rank's kneel, 2 the second rank's levelled spears, 0 the plain brace; an aim or a shot in the
 * outer row of England's hollow square, 3 (kneeling).
 */
export function clipFor(set: CombatSet, so: Soldier, mounted: boolean, side = 1, rank = 0): ActClip | null {
  const crew = set.crew !== null ? set.crew.sides[side < 0 ? 1 : 0] : null;
  switch (so.action) {
    case 'swing':
      // A crew's blow at a structure (a ram battering a gate) is the engine's heave, not a duel swing.
      if (set.crew !== null && so.foe < 0) return null;
      return swingOf(set, so);
    case 'block':
      return set.block;
    case 'aim':
      return crew !== null ? crew.aim : rank === 3 && set.kneelAim !== null ? set.kneelAim : set.aim;
    case 'fire':
      // Rome's pila (round 10b): a sword or spear man's 'fire' is the right-arm overhand throw (set.hurl).
      return crew !== null ? crew.fire : rank === 3 && set.kneelFire !== null ? set.kneelFire : (set.fire ?? set.hurl);
    case 'reload': {
      const list = crew !== null ? crew.reload : set.reload;
      return list.length > 0 ? list[so.slot % list.length]! : null;
    }
    case 'brace':
      return rank === 1 ? set.kneel : rank === 2 ? set.level : set.brace;
    case 'knockdown':
      // Foot soldiers fall through the knockdown state (ragdoll or canned fall); riders rock in the saddle.
      return mounted ? set.rock : null;
    case 'hit':
      return set.hit;
    // A torch thrown at a building (play-test round 2): the free arm's overhand throw.
    case 'torch':
      return set.torch;
    // The general's rally (TECH 33.x): soldiers cheer as he passes, he points his sword.
    case 'cheer':
      return set.cheer;
    case 'point':
      return set.point;
    // Digging at a field work: the work layer plays it (render polish), no combat clip.
    case 'work':
    case 'none':
      return null;
  }
}

/** The stance a soldier takes in action out of a duel: by his gun or engine (his side of it). */
function standbyOf(set: CombatSet, st: SoldierAnim): ActClip | null {
  if (set.crew !== null) return set.crew.sides[st.crewSide < 0 ? 1 : 0].standby;
  return set.standby;
}

/**
 * Item group to show in the right hand (CombatSet.itemGroup) for a thrown item: gone from the release
 * of a throw until the reload has put a new one in the hand (a pot from the satchel, a stone in the
 * pouch). Returns 0 while the hand is empty.
 */
export function heldItem(st: SoldierAnim, so: Soldier, now: number): number {
  const set = st.set;
  if (set === null || set.itemGroup === 0) return 0;
  const sling = set.kind === 'sling';
  const t = now - so.actionStart;
  if (so.action === 'fire') {
    if (t >= (sling ? SLING_RELEASE : THROW_RELEASE)) st.thrown = true;
  } else if (so.action === 'reload') {
    if (t >= (sling ? SLING_LOADED : THROW_TAKE)) st.thrown = false;
  } else if (so.action === 'aim') st.thrown = false;
  else if (so.action === 'none' && now - st.lastAct > REFILL) st.thrown = false;
  return st.thrown ? 0 : set.itemGroup;
}

/** Seconds idle after which a thrower has a new item in hand without a reload (rallied, re-armed). */
const REFILL = 4;

/** Fit a layer's playback to the action time: reloads stretch to fill it, short swings speed up. */
function fit(layer: ActLayer, clip: ActClip, dur: number): void {
  layer.loops = 1;
  layer.rate = 1;
  if (clip.fill && dur > 0) {
    const span = clip.loopB - clip.loopA;
    if (span > 0) {
      const extra = Math.round((dur * 0.75 - clip.dur) / span);
      layer.loops = extra < 0 ? 1 : extra + 1 > MAX_LOOPS ? MAX_LOOPS : extra + 1;
    }
    const r = playLength(clip, layer.loops) / dur;
    layer.rate = r < RATE_MIN ? RATE_MIN : r > RATE_MAX ? RATE_MAX : r;
  } else if (clip.hit >= 0) layer.rate = swingRate(clip, dur);
}

/** Playback rate that lands a swing's strike STRIKE_SHARE into the swing time. */
function swingRate(clip: ActClip, dur: number): number {
  if (dur === KIRIKOMI.swingDur && clip.hit === KIRIKOMI.swingHit) return 1;
  if (!(dur > 0.25)) return 1;
  const r = clip.hit / (STRIKE_SHARE * dur);
  return r < SWING_RATE_MIN ? SWING_RATE_MIN : r > SWING_RATE_MAX ? SWING_RATE_MAX : r;
}

/** Sim time a swing's blow lands (its strike key), or -1 when the soldier is not swinging. */
export function strikeTime(set: CombatSet, so: Soldier): number {
  if (so.action !== 'swing' || set.swings.length === 0) return -1;
  const clip = swingOf(set, so);
  return so.actionStart + clip.hit / swingRate(clip, so.actionDur);
}

/**
 * The sim reports a blow landing: a swing still winding up for it jumps ahead to its strike key, so
 * the blade arrives with the hit (a strike already past stays as it is).
 */
export function landSwing(st: SoldierAnim, so: Soldier, now: number): void {
  const c = st.cur;
  const clip = c.clip;
  if (clip === null || clip.hit < 0 || c.out || st.act !== 'swing' || st.actStart !== so.actionStart) return;
  const u = c.time(now);
  if (u >= clip.hit || (clip.hit - u) / c.rate > SNAP_WINDOW) return;
  c.start = now - c.stall - clip.hit / c.rate;
}

/** Start the clip for the soldier's current sim action, cross-fading from the one playing. */
function start(st: SoldierAnim, so: Soldier, sq: Squad, set: CombatSet, now: number): void {
  // A reload resumed after a duel should not start another kneel. The hollow square has
  // its own kneeling volley. A single remaining rank has no one firing over its heads.
  const fresh = st.act === 'fire' || st.actStart < 0;
  st.duck = so.action === 'reload' && set.duck !== null && fresh && !squareLive(sq) &&
    so.slot < sq.files && livingOf(sq, now) > sq.files && so.foe < 0 && st.move < 0.5
    ? Math.min(DUCK_HOLD, so.actionDur * 0.45) : 0;
  st.act = so.action;
  st.actStart = so.actionStart;
  if (!rallyAct(so.action)) st.lastAct = now;
  const a = so.action;
  let clip = clipFor(set, so, st.mounted || st.chariot, st.crewSide, a === 'brace' || a === 'aim' || a === 'fire' ? st.spearRank : 0);
  const c = st.cur;
  // Both cuts have the same hit key, even if we came into view halfway through the rush.
  if (set.rush && clip === set.rush[0] && c.clip === set.rush[0]) clip = set.rush[1];
  if (clip === null) {
    if (c.clip !== null) c.out = true;
    return;
  }
  if (c.clip !== null && c.w > EPS) {
    st.prev.copy(c);
    st.prev.out = true;
  }
  c.clip = clip;
  c.start = so.actionStart + st.duck;
  c.stall = 0;
  c.w = 0;
  c.out = false;
  fit(c, clip, so.actionDur - st.duck);
}

/** Per-frame smoothing factors of the stance, charge and flee weights (set by combatFrame). */
let kReady = 0;
let kCharge = 0;
let kFlee = 0;
let frameDt = -1;

/** Call once per render frame before updateCombat. */
export function combatFrame(dt: number): void {
  if (dt === frameDt) return;
  frameDt = dt;
  kReady = 1 - Math.exp(-dt * READY_RATE);
  kCharge = 1 - Math.exp(-dt * CHARGE_RATE);
  kFlee = 1 - Math.exp(-dt * FLEE_RATE);
}

/**
 * Per-frame combat state: follow the sim action, fade layers, and steer the stance, charge and flee
 * weights from the soldier and his squad. `now` is the interpolated sim time. During hit-stop call
 * it with dt = 0 (then stallCombat): a new action's clip starts on time and waits for the freeze.
 */
export function updateCombat(st: SoldierAnim, so: Soldier, sq: Squad, now: number, dt: number): void {
  const set = st.set;
  if (set === null) return;
  // Engine work first: it finds the crewman's side of his engine, which picks the side of the action
  // clip started below (a state made mid-action must not start it on the wrong side).
  if (set.crew !== null) updateEngine(st, so, sq, now, dt);

  // Digging at a field work is not a combat action: no clip, no fighting stance (the work layer plays it).
  const a = so.action === 'work' ? 'none' : so.action;
  if (a !== 'none' && (a !== st.act || so.actionStart !== st.actStart)) {
    const c = st.cur;
    // A strike or a shot plays at least to its follow-through before the next action takes over.
    const busy = c.clip !== null && !c.out && c.clip.minPlay > 0 && c.time(now) < c.clip.minPlay;
    // Set Spears (play-test round 10b): the front rank kneels, the second levels its spears over them.
    if (a === 'brace') st.spearRank = spearsSet(sq) ? (so.slot < sq.files ? 1 : 2) : 0;
    // England's Hollow Square (round 10b): the outer row of a formed square kneels to aim and fire.
    else if (a === 'aim' || a === 'fire') st.spearRank = squareLive(sq) && outerRow(squareSlot(sq, so.slot)) ? 3 : 0;
    if (!busy) start(st, so, sq, set, now);
  } else if (a === 'none' && st.act !== 'none') {
    if (!rallyAct(st.act)) st.lastAct = now;
    st.act = 'none';
    st.duck = 0;
    const c = st.cur;
    if (c.clip !== null && (c.clip.hold || c.clip.fill)) c.out = true;
  }

  const c = st.cur;
  const clip = c.clip;
  if (clip !== null) {
    if (!c.out) {
      if (!clip.hold && !clip.fill) {
        if (c.time(now) >= playLength(clip, c.loops)) c.out = true;
      } else if (st.act === so.action && so.actionDur > 0 && now > st.actStart + so.actionDur + STUCK) {
        c.out = true;
      }
    }
    if (c.out) {
      c.w -= dt / clip.fadeOut;
      if (c.w <= 0) c.clear();
    } else {
      c.w += dt / clip.fadeIn;
      if (c.w > 1) c.w = 1;
    }
  }
  const p = st.prev;
  if (p.clip !== null) {
    p.w -= dt / p.clip.fadeOut;
    if (p.w <= 0) p.clear();
  }

  if (st.react !== React.None && now - st.reactStart > REACT_TIME) st.react = React.None;
  if (st.duck > 0 && now >= c.start + c.stall + DUCK_OUT) st.duck = 0;
  // Hit-stop calls with dt = 0: actions are followed, but no weight moves.
  if (!(dt > 0)) return;

  // Stance: in a duel, just after an action, shooting at a target, or serving a gun or an engine in
  // action (a siege engine at a structure too).
  const broken = sq.retreating;
  const kind = set.kind;
  const ranged = (kind === 'bow' || kind === 'gun' || kind === 'sling' || kind === 'throw') && sq.type.ranged !== null;
  let ready = so.foe >= 0 || (a !== 'none' && !rallyAct(a)) || now - st.lastAct < STANCE_HOLD;
  if (!ready && ranged) ready = sq.target >= 0 && st.move < 0.5;
  if (!ready && kind === 'rammer') ready = sq.target >= 0 && (sq.gun === null || sq.gun.deployed);
  if (!ready && kind === 'crew') ready = (sq.target >= 0 || sq.targetBuilding >= 0) && (sq.gun === null || sq.gun.deployed);
  if (!ready && sq.engaged) ready = st.move < 0.5;
  if (broken) ready = false;
  if (dt !== frameDt) combatFrame(dt);
  st.ready += ((ready ? 1 : 0) - st.ready) * kReady;
  const charging = sq.charging && so.speed > CHARGE_SPEED && !broken;
  st.charge += ((charging ? 1 : 0) - st.charge) * kCharge;
  // Charge! (play-test round 10b): the boosted charge leans further in (kept while the carry fades).
  if (charging) st.lean = chargeKnocks(sq);
  // Japan's Kirikomi (round 16): men cutting in run with the blade raised (also kept while the carry fades).
  if (charging) st.raised = kirikomiOn(sq);
  st.flee += ((broken ? 1 : 0) - st.flee) * kFlee;
  // Shield lock: the squad stands in a testudo and this man is not in a duel (a fleeing squad has
  // already broken it in the sim; `broken` covers the frames before).
  if (set.lock !== null) {
    const locked = sq.testudo && so.foe < 0 && !broken;
    if (locked) {
      const living = livingOf(sq, now);
      const place = lockPlace(so.slot, testudoFiles(sq.files, living), living);
      if (place !== st.lockPlace) {
        if (st.lock <= 0) st.lockMix = 1;
        else {
          // Already moving: blend on from whichever place shows more.
          if (st.lockMix >= 0.5) st.lockFrom = st.lockPlace;
          st.lockMix = 0;
        }
        st.lockPlace = place;
      }
    }
    // Rome's Cohort Drill (round 10b): drilled shields lock faster.
    st.lock += ((locked ? dt : -dt) / LOCK_TIME) * (isDrilled(sq) ? COHORT_DRILL.lockSpeed : 1);
    st.lock = st.lock < 0 ? 0 : st.lock > 1 ? 1 : st.lock;
    if (st.lockMix < 1) st.lockMix = Math.min(1, st.lockMix + dt / PLACE_TIME);
  }
  if (st.ready < EPS && !ready) st.ready = 0;
  if (st.charge < EPS && !charging) st.charge = 0;
  if (st.flee < EPS && !broken) st.flee = 0;
}

/** Living men of the last squad asked about, at the sim time asked (soldiers of a squad come in a row). */
let countSq: Squad | null = null;
let countAt = Number.NaN;
let countN = 0;

/** Living men of `sq` (cached for the frame: slots are packed 0..count-1 over them). */
function livingOf(sq: Squad, now: number): number {
  if (sq === countSq && now === countAt) return countN;
  let n = 0;
  const list = sq.soldiers;
  for (let i = 0; i < list.length; i++) if (list[i]!.alive) n++;
  countSq = sq;
  countAt = now;
  countN = n;
  return n;
}

/** Freeze the soldier's clips for one frame of hit-stop: their clocks lose `dt`. */
export function stallCombat(st: SoldierAnim, dt: number): void {
  if (st.cur.clip !== null) st.cur.stall += dt;
  if (st.prev.clip !== null) st.prev.stall += dt;
  if (st.eng.clip !== null) st.eng.stall += dt;
  if (st.engPrev.clip !== null) st.engPrev.stall += dt;
  if (st.react !== React.None) st.reactStart += dt;
}

/** Start an additive reaction (a flinch from a wound, a jolt from a blocked blow or a glance). */
export function startReaction(st: SoldierAnim, kind: React, now: number, source?: { x: number; z: number }): void {
  // A flinch is not cut short by a jolt.
  if (st.react === React.Flinch && kind === React.Jolt && now - st.reactStart < 0.2) return;
  // Recoil away from a lateral impact in the target's own frame.
  // A square-on hit alternates shoulders without touching simulation RNG.
  const p = st.so?.pos;
  const side = source && p ? (source.x - p.x) * st.rc - (source.z - p.z) * st.rs : 0;
  st.reactSide = Math.abs(side) > 0.055 ? Math.sign(side) : (hash32(st.id * 31 + Math.floor(now * 20)) & 1) ? 1 : -1;
  st.react = kind;
  st.reactStart = now;
}

// Mirror offsets only: the held item stays in its original hand.
const MIRROR_CHANNEL = Uint8Array.from({ length: POSE_SIZE }, (_, i) =>
  i < OFFSET ? BONE_MIRROR[Math.floor(i / 3)]! * 3 + i % 3 : i);
const MIRROR_SIGN = Int8Array.from({ length: POSE_SIZE }, (_, i) =>
  (i < OFFSET ? i % 3 !== 0 : i === OFFSET) ? -1 : 1);

const acc = new Float32Array(POSE_SIZE);
let kill = 0;
let armL = 0;
let armR = 0;

/** Lerp one clip sample into the pose (arms) and the offset accumulator (body and legs). */
function layer(pose: Float32Array, clip: ActClip, t: number, w: number, stand: number): void {
  if (w <= EPS) return;
  keysAt(clip, t);
  const ka = KEYS.a;
  const kb = KEYS.b;
  const e = KEYS.e;
  const mask = clip.mask;
  if (mask & ARM_L) {
    for (let c = UPPER_L; c < UPPER_L + 6; c++) {
      const v = ka[c]! + (kb[c]! - ka[c]!) * e;
      pose[c] = pose[c]! + (v - pose[c]!) * w;
    }
    armL += (1 - armL) * w;
  }
  if (mask & ARM_R) {
    for (let c = UPPER_R; c < UPPER_R + 6; c++) {
      const v = ka[c]! + (kb[c]! - ka[c]!) * e;
      pose[c] = pose[c]! + (v - pose[c]!) * w;
    }
    armR += (1 - armR) * w;
  }
  for (let c = 0; c < UPPER_L; c++) {
    const v = ka[c]! + (kb[c]! - ka[c]!) * e;
    acc[c] = acc[c]! + (v - acc[c]!) * w;
  }
  for (let c = OFFSET; c < POSE_SIZE; c++) {
    const v = ka[c]! + (kb[c]! - ka[c]!) * e;
    acc[c] = acc[c]! + (v - acc[c]!) * w;
  }
  const lw = clip.legsReplace ? w : w * stand;
  if (lw > EPS) {
    for (let c = LEG_FROM; c < LEG_TO; c++) {
      const v = ka[c]! + (kb[c]! - ka[c]!) * e;
      acc[c] = acc[c]! + (v - acc[c]!) * lw;
    }
    kill += ((clip.legsReplace ? 1 : 0) - kill) * lw;
  }
}

/** Smoothstep of a linear blend (0 to 1), so a lock starts and settles softly. */
const ease = (x: number): number => x * x * (3 - 2 * x);

const playTime = (l: ActLayer, now: number): number => loopTime(l.clip!, l.time(now), l.loops);

/** Arm override weights of the last applyCombat call (for the carry's lean counter). */
export const COMBAT_ARMS = { left: 0, right: 0 };

/**
 * Blend the soldier's combat layers into `pose` (carry plus locomotion). `stand` is the standing
 * share (1 - move): stance and lunge leg offsets apply only while standing.
 */
export function applyCombat(pose: Float32Array, st: SoldierAnim, now: number, stand: number): void {
  const set = st.set!;
  for (let i = 0; i < POSE_SIZE; i++) acc[i] = 0;
  kill = 0;
  armL = 0;
  armR = 0;
  const p = st.prev;
  const c = st.cur;
  // A clip at full weight on both arms and the legs hides every layer under it.
  const top = c.clip !== null && c.w >= 1 && c.clip.mask === FULL && (c.clip.legsReplace || stand >= 1);
  if (!top) {
    if (st.ready > EPS) {
      const by = st.so !== null && st.so.foe < 0 ? standbyOf(set, st) : null;
      layer(pose, by ?? set.ready, now + st.stanceOffset, st.ready, stand);
    }
    // Rome's shield lock over the stance: the place it moves from, then its place in the block,
    // weighted so the two share the lock's weight.
    const lk = set.lock;
    if (lk !== null && st.lock > 0) {
      const w = ease(st.lock);
      const t = now + st.stanceOffset;
      const m = ease(st.lockMix);
      const wm = w * m;
      if (m < 1 && wm < 1) layer(pose, lk[st.lockFrom], t, (w * (1 - m)) / (1 - wm), stand);
      layer(pose, lk[st.lockPlace], t, wm, stand);
    }
    // Engine work (siege crews) over the stance, under the actions.
    const ep = st.engPrev;
    if (ep.clip !== null) layer(pose, ep.clip, ep.time(now), ep.w, stand);
    const ec = st.eng;
    if (ec.clip !== null) layer(pose, ec.clip, ec.time(now), ec.w, stand);
    if (st.charge > EPS) {
      layer(pose, st.raised ? set.raised : set.charge, 0.5, st.charge, stand);
      if (st.lean) for (let i = 0; i < LEAN_TO; i++) pose[i] = pose[i]! + CHARGE_LEAN[i]! * st.charge;
    }
    if (st.flee > EPS) layer(pose, set.flee, now + st.stanceOffset, st.flee, stand);
    if (p.clip !== null) layer(pose, p.clip, playTime(p, now), p.w, stand);
  }
  if (c.clip !== null) layer(pose, c.clip, playTime(c, now), c.w, stand);
  if (st.duck > 0 && set.duck !== null) {
    const t = now - st.actStart - c.stall;
    const w = Math.min(1, 1 + (st.duck - t) / DUCK_OUT);
    if (w > 0) layer(pose, set.duck, t, ease(w) * stand, stand);
  }
  for (let i = 0; i < UPPER_L; i++) pose[i] = pose[i]! + acc[i]!;
  for (let i = OFFSET; i < POSE_SIZE; i++) pose[i] = pose[i]! + acc[i]!;
  for (let i = LEG_FROM; i < LEG_TO; i++) pose[i] = pose[i]! * (1 - kill) + acc[i]!;
  if (st.react !== React.None) {
    keysAt(st.react === React.Flinch ? set.flinch : st.react === React.Evade ? set.evade : set.jolt, now - st.reactStart);
    const ka = KEYS.a;
    const kb = KEYS.b;
    const e = KEYS.e;
    const mirror = st.reactSide < 0;
    for (let i = 0; i < POSE_SIZE; i++) {
      const j = mirror ? MIRROR_CHANNEL[i]! : i;
      let v = ka[j]! + (kb[j]! - ka[j]!) * e;
      if (i >= LEG_FROM && i < LEG_TO) v *= stand;
      pose[i] = pose[i]! + (mirror ? v * MIRROR_SIGN[i]! : v);
    }
  }
  COMBAT_ARMS.left = armL;
  COMBAT_ARMS.right = armR;
}
