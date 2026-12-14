// Per-soldier animation: clip weights from speed, stride-driven gait phase, upper-body carry layer,
// turn lead, forward kinematics, ground following (hip tilt on side slopes, each leg bending to
// its own ground), foot planting and the foot lock. Allocation free.

import { angleDiff, clamp, smoothstep } from '../../../core/math';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { MapData } from '../../../sim/map/types';
import type { Soldier } from '../../../sim/types';
import { SIM_DT } from '../../../sim/World';
import type { Stand } from '../chariot/chariotPose';
import type { Seat } from '../mount/MountRenderer';
import { Bone, BONE_OFFSET, BONES_SIZE, HEEL, liftBones, MAT_SIZE, OFFSET, POSE_SIZE, solvePose, TOE } from '../rig';
import type { ActClip } from './act';
import { blendBones, poseBody } from './bodyPose';
import type { Carry } from './carry';
import { sampleAdd } from './clip';
import { applyCombat, COMBAT_ARMS } from './CombatLayer';
import { IDLE_STYLES, IDLE_PERIOD_S } from './clips';
import { HEEL_ANGLE, HEEL_REACH, LEG_IK, solveLeg, THIGH, TOE_ANGLE, TOE_REACH } from './legIk';
import { addSidestep, cycleAt, locoWeights, MIN_WEIGHT, plantShare, sampleLocomotion, sideCycle, squareLegs } from './loco';
import { FOOT_STATE, type SoldierAnim } from './SoldierAnim';
import { applyWork } from './WorkLayer';

/** Smoothing rates (1/s) for speed, the move share, turn rate and the body's ground level on slopes. */
const SPEED_RATE = 7;
const MOVE_RATE = 9;
const TURN_RATE = 9;
const FLOOR_RATE = 25;
/** Most frames between two pose updates that still smooth the ground level (else it snaps). */
const FLOOR_GAP = 12;
/** Ground speed (m/s) above which a soldier counts as moving (no idle layer). */
const MOVE_FROM = 0.03;
/** Below this move share the gait is parked at the soldier's lead foot, ready for a clean first step. */
const PARK = 0.01;
/** Share of the distance moved that must point backward before the gait plays in reverse. */
const BACKWARD = 0.25;
/** Torso lead: seconds of turn rate, and its cap in radians. */
const LEAD_GAIN = 0.16;
const LEAD_MAX = 0.35;
/** Largest stride step (m) accepted between two frames; bigger jumps are teleports, not walking. */
const MAX_STEP = 2;

/**
 * Foot lock. A foot whose lowest sole point is on the ground (within PLANT_H) holds its place: any
 * slide of the blended pose (gait changes, starts, stops, backing up) goes into a per-foot world
 * offset that the leg IK applies. A lifted foot lets its offset go at RELEASE_RATE (1/s).
 * When a held foot falls too far behind the pose (a halt, turning on the spot) it takes a step:
 * it lifts on an arc and lands where the pose wants it, over STEP_TIME seconds.
 */
const PLANT_H = 0.012;
/**
 * To touch down, a foot must also be barely moving over the ground (PLANT_SPEED, m/s), so a low or
 * landing swing never counts. Once down it stays down until it rises past PLANT_H.
 */
const PLANT_SPEED = 0.35;
const RELEASE_RATE = 12;
/** Offset (m) along the step and sideways that starts a step, and the hard caps. */
const STEP_FWD = 0.14;
const STEP_SIDE = 0.05;
const LOCK_FWD = 0.25;
const LOCK_SIDE = 0.08;
const STEP_TIME = 0.28;
/** Step arc height: a share of the step length, capped (m). */
const STEP_ARC = 0.35;
const STEP_ARC_MAX = 0.07;
/** While moving, a planted foot whose offset grows past this (m) is let go. */
const LET_GO = 0.06;
/** Clearance (m) a fast swinging foot keeps over the ground. */
const SKIM_H = 0.03;
/** Offsets below this (m) need no IK. A low, unplanted foot further off than STEP_MIN steps. */
const LOCK_MIN = 0.002;
const STEP_MIN = 0.03;
/** Floor of the squared "barely moving" distance, so a zero-length frame never divides by zero. */
const SLOW2_MIN = 1e-12;
/**
 * Most a leg bends up to reach higher ground than the other foot's (m): about a full stride on the
 * steepest walkable slope (35 degrees). A bigger step is a drop, and the lower foot floats over it.
 */
const MAX_FOOT_UP = 0.45;
/**
 * Support weight of a foot from its heights over flat ground (m): it supports fully while its
 * lowest point is under TOUCH_FROM (none past TOUCH_TO), or by its heel, fully under HEEL_FROM
 * and not at all past HEEL_TO.
 */
const TOUCH_FROM = 0.002;
const TOUCH_TO = 0.01;
const HEEL_FROM = 0.01;
const HEEL_TO = 0.1;
/**
 * Side slopes: the hips tilt so each leg reaches its own ground while the legs stay vertical and
 * the upper body upright. HIP_HALF is half the hip width (m); the tilt is capped at HIP_TILT_MAX.
 */
const HIP_HALF = BONE_OFFSET[Bone.ThighL]![0];
const HIP_TILT_MAX = (12 * Math.PI) / 180;

/** Leg IK correction passes for a raised foot, and the error (m) that ends them early. */
const IK_PASSES = 4;
const IK_TOL = 1e-4;
/** Knee bend past the toe line (rad) from which a raised toe is solved on the toe itself. */
const TOE_SOLVE_MIN = 0.3;

const PELVIS_X = Bone.Pelvis * 3;
const PELVIS_Y = Bone.Pelvis * 3 + 1;
const PELVIS_Z = Bone.Pelvis * 3 + 2;
const HEAD_X = Bone.Head * 3;
const THIGH_L = Bone.ThighL * 3;
const SHIN_L = Bone.ShinL * 3;
const THIGH_R = Bone.ThighR * 3;
const SHIN_R = Bone.ShinR * 3;
const DEG = Math.PI / 180;
/** Rider: forward lean at the gallop, rock with the stride (rad), and the bob (m). */
const RIDER_LEAN = 13 * DEG;
const RIDER_ROCK = 3 * DEG;
const RIDER_BOB = 0.014;
/** Pelvis joint height of the rest pose (m): a rider's root sits this far below the saddle. */
export const HIP_HEIGHT = BONE_OFFSET[Bone.Pelvis]![1];

/**
 * Chariot fighter: knee bend standing (rad, shin), more at speed, the give per meter of the car's
 * bounce, the feet spread (thigh roll) and the forward lean at full speed.
 */
const CAR_KNEE = 12 * DEG;
const CAR_KNEE_SPEED = 14 * DEG;
const CAR_GIVE = 6;
const CAR_SPREAD = 7 * DEG;
const CAR_LEAN = 10 * DEG;

/** Rotate every bone of `m` about the root origin by a pitch `ax` (x) after a roll `az` (z). */
function tiltBones(m: Float32Array, ax: number, az: number): void {
  const ca = Math.cos(ax);
  const sa = Math.sin(ax);
  const cz = Math.cos(az);
  const sz = Math.sin(az);
  // R = Rx(ax) * Rz(az), row major.
  const r00 = cz;
  const r01 = -sz;
  const r10 = ca * sz;
  const r11 = ca * cz;
  const r12 = -sa;
  const r20 = sa * sz;
  const r21 = sa * cz;
  const r22 = ca;
  for (let o = 0; o < BONES_SIZE; o += MAT_SIZE) {
    for (let c = 0; c < 4; c++) {
      const a = m[o + c]!;
      const b = m[o + 4 + c]!;
      const d = m[o + 8 + c]!;
      m[o + c] = r00 * a + r01 * b;
      m[o + 4 + c] = r10 * a + r11 * b + r12 * d;
      m[o + 8 + c] = r20 * a + r21 * b + r22 * d;
    }
  }
}

/** Seated legs (cart drivers): thighs level and a little apart, shins down to the footboard. */
function sit(pose: Float32Array): void {
  pose[THIGH_L] = -84 * DEG;
  pose[THIGH_L + 1] = 0;
  pose[THIGH_L + 2] = 7 * DEG;
  pose[SHIN_L] = 78 * DEG;
  pose[SHIN_L + 1] = 0;
  pose[SHIN_L + 2] = -5 * DEG;
  pose[THIGH_R] = -84 * DEG;
  pose[THIGH_R + 1] = 0;
  pose[THIGH_R + 2] = -7 * DEG;
  pose[SHIN_R] = 74 * DEG;
  pose[SHIN_R + 1] = 0;
  pose[SHIN_R + 2] = 5 * DEG;
}

/** Straddle legs: thighs forward and out round the barrel, shins down, feet in the stirrups. */
function straddle(pose: Float32Array, gallop: number): void {
  const thigh = (-58 - 10 * gallop) * DEG;
  const shin = (64 + 18 * gallop) * DEG;
  pose[THIGH_L] = thigh;
  pose[THIGH_L + 1] = 0;
  pose[THIGH_L + 2] = 20 * DEG;
  pose[SHIN_L] = shin;
  pose[SHIN_L + 1] = 0;
  pose[SHIN_L + 2] = -12 * DEG;
  pose[THIGH_R] = thigh;
  pose[THIGH_R + 1] = 0;
  pose[THIGH_R + 2] = -20 * DEG;
  pose[SHIN_R] = shin;
  pose[SHIN_R + 1] = 0;
  pose[SHIN_R + 2] = 12 * DEG;
}
const TORSO_X = Bone.Torso * 3;
const TORSO_Y = Bone.Torso * 3 + 1;
const TORSO_Z = Bone.Torso * 3 + 2;
const HEAD_Y = Bone.Head * 3 + 1;
const UPPER_L_X = Bone.UpperArmL * 3;
const UPPER_R_X = Bone.UpperArmR * 3;

/** Sole points: (shin bone, y, z in shin space) for left heel, left toe, right heel, right toe. */
const SOLES = new Float64Array([
  Bone.ShinL, HEEL[1], HEEL[2],
  Bone.ShinL, TOE[1], TOE[2],
  Bone.ShinR, HEEL[1], HEEL[2],
  Bone.ShinR, TOE[1], TOE[2],
]);

/** Root transform of a soldier this frame. */
export interface Root {
  x: number;
  y: number;
  z: number;
  cos: number;
  sin: number;
  scale: number;
}

/** How evaluate treats the foot lock: off (far, flat planting), hold planted feet, or only let go. */
export const FootLock = { Off: 0, Hold: 1, Release: 2 } as const;
export type FootLock = (typeof FootLock)[keyof typeof FootLock];

export class Animator {
  private readonly loco = new Float32Array(POSE_SIZE);
  private readonly pose = new Float32Array(POSE_SIZE);
  /** Sole points of the current pose: model y, world x and z, ground height (model units). */
  private readonly soleY = new Float64Array(4);
  private readonly soleX = new Float64Array(4);
  private readonly soleZ = new Float64Array(4);
  private readonly soleG = new Float64Array(4);
  /** Per foot: how far its leg bends up to reach its own ground (model units). */
  private readonly footUp = new Float64Array(2);
  /** How far the hip tilt raises the left foot and lowers the right one (model units). */
  private tiltRise = 0;

  /** Interpolated sim time of this frame (s): combat clips play against it. */
  private now = 0;
  /** Frame counter and per-frame smoothing factors (set by beginFrame). */
  private frame = 0;
  private dt = 0;
  private kSpeed = 0;
  private kMove = 0;
  private kTurn = 0;
  private kFloor = 0;
  private keep = 1;
  /** Squared distance per frame below which a low foot counts as not moving. */
  private slow2 = SLOW2_MIN;

  /**
   * Call once per render frame before advancing or evaluating soldiers. A repeated or out of order
   * frame time (dt <= 0) holds every smoother and step still for that frame.
   */
  /** Frames begun so far (poses record the frame they were made in). */
  get frameNo(): number {
    return this.frame;
  }

  /** Look around at rest. Eyes return forward as soon as a job or a fight takes over. */
  private idle(st: SoldierAnim, weight: number, moving = 0): void {
    const p = this.loco;
    sampleAdd(IDLE_STYLES[st.id & 3]!, st.idlePhase, weight, p);
    const focus = Math.max(moving, st.work, st.ready, st.cur.w, st.charge, st.eng.w, st.lock);
    if (focus > MIN_WEIGHT) {
      const rest = 1 - focus;
      p[HEAD_Y] = p[HEAD_Y]! * rest;
      p[HEAD_X] = p[HEAD_X]! * rest;
      p[TORSO_Y] = p[TORSO_Y]! * rest;
      p[TORSO_Z] = p[TORSO_Z]! * rest;
    }
  }

  /** Climbing follows height, so pausing or descending on the same ladder keeps the
   * hands on their rungs. Drive each reaching arm against the opposite rising knee. */
  private climb(weight: number, y: number, phase: number): void {
    const p = this.pose;
    const keep = 1 - weight;
    const beat = Math.sin(y * 5.3 + phase * Math.PI * 2);
    p[TORSO_X] = p[TORSO_X]! * keep + 16 * DEG * weight;
    p[TORSO_Y] = p[TORSO_Y]! * keep + beat * 8 * DEG * weight;
    p[HEAD_X] = p[HEAD_X]! * keep - 25 * DEG * weight;
    for (let side = 0; side < 2; side++) {
      const arm = side ? UPPER_L_X : UPPER_R_X;
      const leg = side ? THIGH_L : THIGH_R;
      const reach = side ? beat : -beat;
      p[arm] = p[arm]! * keep - (87 + reach * 33) * DEG * weight;
      p[arm + 3] = p[arm + 3]! * keep - (50 - reach * 14) * DEG * weight;
      p[leg] = p[leg]! * keep - (45 - reach * 29) * DEG * weight;
      p[leg + 3] = p[leg + 3]! * keep + (47 - reach * 36) * DEG * weight;
      p[arm + 1] = p[arm + 1]! * keep;
      p[arm + 2] = p[arm + 2]! * keep;
      p[arm + 4] = p[arm + 4]! * keep;
    }
  }

  beginFrame(dt: number, now = 0): void {
    this.frame++;
    this.now = now;
    if (!(dt > 0)) dt = 0;
    if (dt === this.dt) return;
    this.dt = dt;
    this.kSpeed = 1 - Math.exp(-dt * SPEED_RATE);
    this.kMove = 1 - Math.exp(-dt * MOVE_RATE);
    this.kTurn = 1 - Math.exp(-dt * TURN_RATE);
    this.kFloor = 1 - Math.exp(-dt * FLOOR_RATE);
    this.keep = Math.exp(-dt * RELEASE_RATE);
    this.slow2 = Math.max(SLOW2_MIN, PLANT_SPEED * dt * (PLANT_SPEED * dt));
  }

  /**
   * Cheap per-frame state update for every soldier, visible or not: stride interpolation,
   * speed, move share and turn smoothing, and gait phase.
   */
  advance(st: SoldierAnim, so: Soldier, alpha: number, tick: number): void {
    if (st.tick !== tick) {
      const dx = so.pos.x - so.prevPos.x;
      const dz = so.pos.z - so.prevPos.z;
      const moved = Math.sqrt(dx * dx + dz * dz);
      st.s0 = st.tick === tick - 1 ? st.s1 : so.stride - moved;
      st.s1 = so.stride;
      // A reset or a jump in stride: fall back to the distance moved this tick.
      if (st.s0 > st.s1 || st.s1 - st.s0 > MAX_STEP) st.s0 = st.s1 - Math.min(moved, MAX_STEP);
      st.dFacing = so.prevFacing === so.facing ? 0 : angleDiff(so.prevFacing, so.facing);
      // Backing into a slot plays the gait in reverse, so the planted foot still holds the ground.
      if (moved > 1e-4 && moved < MAX_STEP) {
        const sin = Math.sin(so.facing);
        const cos = Math.cos(so.facing);
        const along = dx * sin + dz * cos;
        // Hysteresis prevents tiny steering corrections from reversing the
        // gait every tick as an engaged soldier shuffles across the line.
        if (Math.abs(along) > BACKWARD * moved) st.dir = along < 0 ? -1 : 1;
        const cross = dx * cos - dz * sin;
        const side = smoothstep(0.24, 0.98, Math.abs(cross) / moved);
        st.sideTarget = cross < 0 ? -side : side;
      } else st.sideTarget = 0;
      st.still = so.speed <= MOVE_FROM;
      st.tick = tick;
    }
    const stride = st.s0 + (st.s1 - st.s0) * alpha;
    let ds = stride - st.stride;
    if (!(ds > 0 && ds < MAX_STEP)) ds = 0;
    st.stride = stride;

    // The gait shape follows speed only while moving: a halt keeps its last stride for the idle fade.
    if (so.speed > MOVE_FROM) st.speed += (so.speed - st.speed) * this.kSpeed;
    // Idle fades in only once the soldier stands still: a slow creep keeps full steps, so its feet hold.
    st.move += ((so.speed > MOVE_FROM ? 1 : 0) - st.move) * this.kMove;
    st.turn += (st.dFacing / SIM_DT - st.turn) * this.kTurn;

    // Land the tails of the smoothers. Tiny nonzero angles otherwise
    // make idle poses pay for a turn indefinitely, even in a static crowd.
    if (st.dFacing === 0 && Math.abs(st.turn) < 1e-4) st.turn = 0;
    if (st.still && st.move < MIN_WEIGHT) {
      st.move = 0;
      st.speed = 0;
    } else if (!st.still && st.move > 1 - MIN_WEIGHT) st.move = 1;

    const v = st.speed;
    if (st.move < PARK) {
      st.phase = st.lead;
      st.side = 0;
    } else {
      if (st.sideTarget !== 0 || st.side !== 0) {
        st.side += (st.sideTarget - st.side) * this.kTurn;
        if (st.sideTarget === 0 && Math.abs(st.side) < MIN_WEIGHT) st.side = 0;
      }
      if (ds > 0) {
        const side = Math.abs(st.side);
        const length = side > MIN_WEIGHT ? (1 - side) * cycleAt(v) + side * sideCycle(v) : cycleAt(v);
        st.phase += (st.dir * ds) / length;
        st.phase -= Math.floor(st.phase);
      }
    }
    st.idlePhase += (this.dt * st.idleRate) / IDLE_PERIOD_S;
    st.idlePhase -= Math.floor(st.idlePhase);
  }

  /**
   * Full pose update into `st.bones`: blend clips, layer the carry pose, add the turn lead, solve
   * the skeleton, plant the feet and apply the foot lock. `map` gives the walking surface under
   * each foot; pass null to plant on flat ground at the root height (far soldiers, no lock).
   */
  evaluate(st: SoldierAnim, carry: Carry, root: Root, map: MapData | null, lock: FootLock, climb = 0): void {
    locoWeights(st.speed, st.move, st);
    const loco = this.loco;
    loco.fill(0);
    if (st.wIdle > MIN_WEIGHT) this.idle(st, st.wIdle);
    const lateral = Math.abs(st.side) * st.move;
    if (st.move - lateral > MIN_WEIGHT) sampleLocomotion(st.speed, st.phase, st.move - lateral, loco);
    if (lateral > MIN_WEIGHT) addSidestep(loco, st.phase, st.speed, lateral, st.side * st.dir > 0);

    const pose = this.pose;
    const base = carry.base;
    const scale = carry.scale;
    for (let c = 0; c < POSE_SIZE; c++) pose[c] = base[c]! + scale[c]! * loco[c]!;

    // Push off into a run and sit back to stop. The shoulders bank into
    // corners while the head steers first and stays nearly level.
    const lead = clamp(st.turn * LEAD_GAIN, -LEAD_MAX, LEAD_MAX);
    const push = (st.still ? -0.35 : 0.52) * st.dir * (st.move - lateral) * (1 - st.move) * Math.min(1, st.speed * 0.5);
    const bank = (lead * 0.34 * Math.min(1, st.speed * 0.4) + st.side * 0.105) * st.move;
    pose[TORSO_X] = pose[TORSO_X]! + push;
    pose[TORSO_Y] = pose[TORSO_Y]! + lead * 0.55;
    pose[TORSO_Z] = pose[TORSO_Z]! - bank;
    pose[HEAD_X] = pose[HEAD_X]! - push * 0.8;
    pose[HEAD_Y] = pose[HEAD_Y]! + lead * 0.85;
    pose[HEAD_Y + 1] = pose[HEAD_Y + 1]! + bank * 0.74;
    const lean = pose[TORSO_X]!;

    // Work (civil units at their building), then the combat layers: stance, actions, charge and
    // flee over locomotion (arms absolute, body offsets).
    let wl = 0;
    let wr = 0;
    if (st.work > 0 && st.workClip !== null) {
      applyWork(pose, st, this.now, 1 - st.move);
      wl = st.work;
      wr = st.work;
    }
    if (st.set !== null && st.fighting) {
      applyCombat(pose, st, this.now, 1 - st.move);
      if (COMBAT_ARMS.left > wl) wl = COMBAT_ARMS.left;
      if (COMBAT_ARMS.right > wr) wr = COMBAT_ARMS.right;
    }
    // Arms that hold something take back the torso's run lean, so spears and bows stay upright;
    // combat arms are authored for an upright body and take it back fully.
    pose[UPPER_L_X] = pose[UPPER_L_X]! - (carry.counterL + (1 - carry.counterL) * wl) * lean;
    pose[UPPER_R_X] = pose[UPPER_R_X]! - (carry.counterR + (1 - carry.counterR) * wr) * lean;

    this.tiltRise = 0;
    if (map !== null) {
      // Side slope: raise the uphill hip (model +x is the body's left), legs squared below.
      const hx = root.cos * HIP_HALF * root.scale;
      const hz = -root.sin * HIP_HALF * root.scale;
      const rise = surfaceAt(map, root.x + hx, root.z + hz) - surfaceAt(map, root.x - hx, root.z - hz);
      const tilt = clamp(Math.asin(clamp(rise / (2 * HIP_HALF * root.scale), -1, 1)), -HIP_TILT_MAX, HIP_TILT_MAX);
      pose[PELVIS_Z] = pose[PELVIS_Z]! + tilt;
      pose[TORSO_Z] = pose[TORSO_Z]! - tilt;
      this.tiltRise = HIP_HALF * Math.sin(tilt);
    }
    squareLegs(pose);
    if (climb > 0) this.climb(climb, root.y, st.stanceOffset);

    const m = st.bones;
    solvePose(pose, m);
    st.poseFrame = this.frame;

    // Plant as on flat ground: the lowest sole point touches. Walk and idle stay fully grounded;
    // the run keeps most of its flight phase but never sinks into the ground. The hip tilt's rise
    // is ground following, so it is left out here.
    const k = root.scale;
    let low0 = Infinity;
    let low1 = Infinity;
    let heel0 = 0;
    let heel1 = 0;
    for (let i = 0; i < 4; i++) {
      const s = i * 3;
      const o = SOLES[s]! * MAT_SIZE;
      const py = SOLES[s + 1]!;
      const pz = SOLES[s + 2]!;
      const my = m[o + 5]! * py + m[o + 6]! * pz + m[o + 7]!;
      let g = 0;
      if (map !== null) {
        const mx = m[o + 1]! * py + m[o + 2]! * pz + m[o + 3]!;
        const mz = m[o + 9]! * py + m[o + 10]! * pz + m[o + 11]!;
        const wx = root.x + (root.cos * mx + root.sin * mz) * k;
        const wz = root.z + (root.cos * mz - root.sin * mx) * k;
        g = (surfaceAt(map, wx, wz) - root.y) / k;
        this.soleX[i] = wx;
        this.soleZ[i] = wz;
      }
      this.soleY[i] = my;
      this.soleG[i] = g;
      const flat = my - (i < 2 ? this.tiltRise : -this.tiltRise);
      if (i < 2) {
        if (flat < low0) low0 = flat;
      } else if (flat < low1) low1 = flat;
      if (i === 0) heel0 = flat;
      else if (i === 2) heel1 = flat;
    }
    const low = low0 < low1 ? low0 : low1;
    const share = plantShare(st);
    let lift = -low;
    if (lift < 0) lift *= share;

    if (map === null) {
      liftBones(m, lift);
      st.lockFrame = -1;
      st.posed = true;
      return;
    }

    // Uneven ground: each foot meets its own ground. On the move the body settles onto the lower
    // supporting foot's ground and the other knee bends to reach its own (capped on very steep
    // ground), so no foot floats and the planted foot still locks. A foot supports while it touches
    // or while its heel comes in to land: a swinging foot (heel up, toe skimming the ground) does
    // not pull the body down, and a landing one does so smoothly before its heel strikes.
    // Standing, the legs are straight and the rigid foot would pitch hard, so the body rests on
    // the higher foot instead (the hip tilt above already levels side slopes).
    const g0 = this.contactGround(0);
    const g1 = this.contactGround(1);
    const top = g0 > g1 ? g0 : g1;
    const w0 = this.support(low0 + lift, heel0 + lift);
    const w1 = this.support(low1 + lift, heel1 + lift);
    const key0 = g0 < g1 ? g0 + (1 - w0) * (g1 - g0) : g0;
    const key1 = g1 < g0 ? g1 + (1 - w1) * (g0 - g1) : g1;
    let floor = top - (top - (key0 < key1 ? key0 : key1)) * st.move;
    // A step down deeper than any walkable slope gives (a deck or cliff edge) is a drop: that foot floats.
    if (top - floor > MAX_FOOT_UP / k) floor = top;
    // Weight moves from foot to foot over a few frames, not at once (LOD poses skip frames).
    const gap = this.frame - st.floorFrame;
    if (gap === 1) floor = st.floor + (floor - st.floor) * this.kFloor;
    else if (gap > 1 && gap <= FLOOR_GAP) floor = st.floor + (floor - st.floor) * (1 - Math.exp(-this.dt * gap * FLOOR_RATE));
    if (floor > top) floor = top;
    if (top - floor > MAX_FOOT_UP / k) floor = top - MAX_FOOT_UP / k;
    st.floor = floor;
    st.floorFrame = this.frame;
    this.footUp[0] = g0 > floor ? g0 - floor : 0;
    this.footUp[1] = g1 > floor ? g1 - floor : 0;
    lift += floor;
    liftBones(m, lift);

    if (lock !== FootLock.Off) this.lockFeet(st, root, lift, share, lock === FootLock.Hold);
    else {
      this.groundFeet(st, share);
      st.lockFrame = -1;
    }
    st.posed = true;
  }

  /**
   * Pose a rider on his seat: the carry and idle on the upper body, combat layers, a straddle leg
   * pose (thighs forward and out, shins down to the stirrups), the pelvis pitched and rolled with
   * the horse, a small bob on the gait and a forward lean at the gallop. No planting: the root is
   * placed HIP_HEIGHT below the seat, so the hip joint sits on the saddle. Combat clips turn the
   * waist, never the hips, so the legs keep their grip on the horse. `seated`: a cart driver on
   * his bench, legs down to the footboard instead of round a horse.
   */
  evaluateRider(st: SoldierAnim, carry: Carry, seat: Seat, seated = false): void {
    const loco = this.loco;
    loco.fill(0);
    this.idle(st, 1, seat.gallop);
    const pose = this.pose;
    const base = carry.base;
    const scale = carry.scale;
    for (let c = 0; c < POSE_SIZE; c++) pose[c] = base[c]! + scale[c]! * loco[c]!;
    const g = seat.gallop;
    const wave = Math.PI * 2 * seat.phase;
    // Riders sit back against the horse's pitch, lean in at the gallop and give a little at each stride.
    pose[PELVIS_X] = pose[PELVIS_X]! + seat.pitch * 0.85;
    pose[PELVIS_Z] = pose[PELVIS_Z]! + seat.roll;
    pose[TORSO_X] = pose[TORSO_X]! - seat.pitch * 0.6 + RIDER_LEAN * g + RIDER_ROCK * g * Math.sin(wave);
    // Look into the bend, bank over the saddle and keep the eyes level.
    const lead = clamp(st.turn * LEAD_GAIN, -LEAD_MAX, LEAD_MAX);
    pose[TORSO_Y] = pose[TORSO_Y]! + lead * 0.38;
    pose[TORSO_Z] = pose[TORSO_Z]! - lead * g * 0.5;
    pose[HEAD_X] = pose[HEAD_X]! - RIDER_LEAN * 0.6 * g;
    pose[HEAD_Y] = pose[HEAD_Y]! + lead * 0.88;
    pose[HEAD_Y + 1] = pose[HEAD_Y + 1]! + lead * g * 0.38;
    const lean = pose[TORSO_X]!;

    let wl = 0;
    let wr = 0;
    if (st.set !== null && st.fighting) {
      const px = pose[PELVIS_X]!;
      const py = pose[PELVIS_Y]!;
      const pz = pose[PELVIS_Z]!;
      applyCombat(pose, st, this.now, 0);
      wl = COMBAT_ARMS.left;
      wr = COMBAT_ARMS.right;
      // The hips ride the saddle: a clip's hip turn (a bow draw, a lunge) goes to the waist, so
      // the straddled legs stay on the horse.
      pose[TORSO_X] = pose[TORSO_X]! + pose[PELVIS_X]! - px;
      pose[TORSO_Y] = pose[TORSO_Y]! + pose[PELVIS_Y]! - py;
      pose[TORSO_Z] = pose[TORSO_Z]! + pose[PELVIS_Z]! - pz;
      pose[PELVIS_X] = px;
      pose[PELVIS_Y] = py;
      pose[PELVIS_Z] = pz;
    }
    pose[UPPER_L_X] = pose[UPPER_L_X]! - (carry.counterL + (1 - carry.counterL) * wl) * lean;
    pose[UPPER_R_X] = pose[UPPER_R_X]! - (carry.counterR + (1 - carry.counterR) * wr) * lean;
    if (seated) sit(pose);
    else straddle(pose, g);
    pose[OFFSET] = 0;
    pose[OFFSET + 1] = -RIDER_BOB * (1 - g) * (0.5 - 0.5 * Math.cos(wave * 2)) - RIDER_BOB * 1.6 * g * (0.5 - 0.5 * Math.cos(wave));
    pose[OFFSET + 2] = 0;

    solvePose(pose, st.bones);
    st.poseFrame = this.frame;
    st.posed = true;
    st.lockFrame = -1;
    st.floorFrame = -1;
  }

  /**
   * Pose a fighter standing on a chariot's car at its stand point (the root): idle and the combat
   * layers (standing clips: archers shoot, spearmen thrust over the side) over a braced stance, feet
   * apart and knees soft, giving with the car's bounce and leaning into its speed. The feet rest on
   * the floor (the root height), and the whole body tilts with the floor. `cos` and `sin` are the
   * fighter's facing (it may differ from the car's heading).
   */
  evaluateStanding(st: SoldierAnim, carry: Carry, stand: Stand, cos: number, sin: number): void {
    const loco = this.loco;
    loco.fill(0);
    this.idle(st, 1, stand.speed);
    const pose = this.pose;
    const base = carry.base;
    const scale = carry.scale;
    for (let c = 0; c < POSE_SIZE; c++) pose[c] = base[c]! + scale[c]! * loco[c]!;
    const g = stand.speed;
    const flex = CAR_KNEE + CAR_KNEE_SPEED * g - stand.bob * CAR_GIVE;
    pose[THIGH_L] = pose[THIGH_L]! - flex * 0.55;
    pose[SHIN_L] = pose[SHIN_L]! + flex;
    pose[THIGH_R] = pose[THIGH_R]! - flex * 0.45;
    pose[SHIN_R] = pose[SHIN_R]! + flex * 0.9;
    // Feet apart: z > 0 swings the left foot out to +x (the body's left), z < 0 the right foot to -x.
    pose[THIGH_L + 2] = pose[THIGH_L + 2]! + CAR_SPREAD;
    pose[THIGH_R + 2] = pose[THIGH_R + 2]! - CAR_SPREAD;
    pose[TORSO_X] = pose[TORSO_X]! + CAR_LEAN * g;
    const lean = pose[TORSO_X]!;
    let wl = 0;
    let wr = 0;
    if (st.set !== null && st.fighting) {
      applyCombat(pose, st, this.now, 1);
      wl = COMBAT_ARMS.left;
      wr = COMBAT_ARMS.right;
    }
    pose[UPPER_L_X] = pose[UPPER_L_X]! - (carry.counterL + (1 - carry.counterL) * wl) * lean;
    pose[UPPER_R_X] = pose[UPPER_R_X]! - (carry.counterR + (1 - carry.counterR) * wr) * lean;
    squareLegs(pose);
    const m = st.bones;
    solvePose(pose, m);
    // Feet on the floor.
    let low = Infinity;
    for (let i = 0; i < 4; i++) {
      const s = i * 3;
      const o = SOLES[s]! * MAT_SIZE;
      const y = m[o + 5]! * SOLES[s + 1]! + m[o + 6]! * SOLES[s + 2]! + m[o + 7]!;
      if (y < low) low = y;
    }
    liftBones(m, -low);
    // Tilt with the floor: its normal in the fighter's frame, as a pitch and a roll about the feet.
    const mx = stand.nx * cos - stand.nz * sin;
    const mz = stand.nx * sin + stand.nz * cos;
    const ax = Math.atan2(mz, stand.ny);
    const az = -Math.asin(clamp(mx, -1, 1));
    if (Math.abs(ax) + Math.abs(az) > 1e-4) tiltBones(m, ax, az);
    st.poseFrame = this.frame;
    st.posed = true;
    st.lockFrame = -1;
    st.floorFrame = -1;
  }

  /**
   * Pose a whole-body clip that is not standing on the feet (a canned fall, a get-up) on flat
   * ground at the root. `from` > 0 blends that share of the soldier's `from` bones in (a ragdoll
   * the get-up rises out of).
   */
  evaluateBody(st: SoldierAnim, clip: ActClip, t: number, from: number): void {
    poseBody(clip, t, st.bones);
    if (from > 0 && st.fromValid) blendBones(st.from, st.bones, 1 - from, st.bones);
    st.poseFrame = this.frame;
    st.posed = true;
    st.lockFrame = -1;
    st.floorFrame = -1;
  }

  /** Support weight (0 to 1) of a foot from its lowest point's and heel's heights over flat ground. */
  private support(lowest: number, heel: number): number {
    const touch = 1 - smoothstep(TOUCH_FROM, TOUCH_TO, lowest);
    const land = 1 - smoothstep(HEEL_FROM, HEEL_TO, heel);
    return touch > land ? touch : land;
  }

  /**
   * Ground under foot `f` (model units from the root) that the hip tilt has not already met: the
   * height its lowest sole point rests at, less the tilt's rise of that foot.
   */
  private contactGround(f: number): number {
    const yh = this.soleY[f * 2]!;
    const yt = this.soleY[f * 2 + 1]!;
    const hh = yh - this.soleG[f * 2]!;
    const ht = yt - this.soleG[f * 2 + 1]!;
    return (yh < yt ? yh : yt) - (hh < ht ? hh : ht) - (f === 0 ? this.tiltRise : -this.tiltRise);
  }

  /** Without the foot lock: only bend each leg that must reach up to its own ground. */
  private groundFeet(st: SoldierAnim, share: number): void {
    let bent = false;
    for (let f = 0; f < 2; f++) {
      const up = this.footUp[f]!;
      if (up <= LOCK_MIN) continue;
      this.bendLegUp(st.bones, f, false, 0, up, 0);
      bent = true;
    }
    if (bent) this.replant(st.bones, share);
  }

  /** Update both feet's lock offsets and steps, and bend the legs to apply them. */
  private lockFeet(st: SoldierAnim, root: Root, lift: number, share: number, hold: boolean): void {
    const feet = st.feet;
    const valid = st.lockFrame === this.frame - 1;
    st.lockFrame = this.frame;
    const c = root.cos;
    const s = root.sin;
    const k = root.scale;
    let bent = false;
    for (let f = 0; f < 2; f++) {
      const heel = f * 2;
      const toe = heel + 1;
      const b = f * FOOT_STATE;
      // Heights over the foot's own ground once the slope bend below is applied (as on flat ground).
      const slope = this.footUp[f]!;
      const hh = this.soleY[heel]! + lift + slope - this.soleG[heel]!;
      const th = this.soleY[toe]! + lift + slope - this.soleG[toe]!;
      const id = th < hh ? toe : heel;
      const h = th < hh ? th : hh;
      let cx = feet[b]!;
      let cz = feet[b + 1]!;
      let u = feet[b + 8]!;
      const other = feet[(1 - f) * FOOT_STATE + 8]!;
      let down = false;
      let fast = 0;
      if (!valid) {
        cx = 0;
        cz = 0;
        u = -1;
      } else if (u >= 0) {
        // Stepping: ease the offset away while the foot is in the air.
        u += this.dt / STEP_TIME;
        const e = u >= 1 ? 0 : 1 - u * u * (3 - 2 * u);
        if (u >= 1) u = -1;
        cx = feet[b + 6]! * e;
        cz = feet[b + 7]! * e;
      } else {
        const p = b + 2 + (id - heel) * 2;
        const mx = this.soleX[id]! - feet[p]!;
        const mz = this.soleZ[id]! - feet[p + 1]!;
        const m2 = mx * mx + mz * mz;
        // Touch down when barely moving. While the other foot is mid-step this one carries the
        // body (the re-plant lowers it onto this foot), so it holds wherever the pose has it.
        down = hold && (other >= 0 || (h < PLANT_H && (feet[b + 10] === 1 || m2 < this.slow2)));
        fast = smoothstep(this.slow2, 4 * this.slow2, m2);
        if (down && !st.still) {
          // On the move, a foot the pose pulls far away is leaving the ground: let it go.
          const nx = cx - mx;
          const nz = cz - mz;
          if (nx * nx + nz * nz > LET_GO * LET_GO) down = false;
        }
        if (down) {
          // Planted: whatever the pose slid since last frame, the offset takes back.
          cx -= mx;
          cz -= mz;
        } else if (!(hold && st.still && h < PLANT_H && cx * cx + cz * cz > STEP_MIN * STEP_MIN)) {
          // Lifted: let the offset go. (A low foot of a standing soldier keeps it and steps below.)
          cx *= this.keep;
          cz *= this.keep;
        }
      }
      // In the soldier's frame: sideways (model x) and along the step (model z).
      let side = c * cx - s * cz;
      let fwd = s * cx + c * cz;
      const far = fwd > STEP_FWD || fwd < -STEP_FWD || side > STEP_SIDE || side < -STEP_SIDE;
      // Standing still, a held foot left too far behind, or a low foot that would drag back to
      // the pose, steps. While walking the gait lifts every foot soon enough on its own.
      const drag = h < PLANT_H && !down && side * side + fwd * fwd > STEP_MIN * STEP_MIN;
      if (u < 0 && hold && st.still && other < 0 && (far || drag)) {
        u = 0;
        feet[b + 6] = cx;
        feet[b + 7] = cz;
        feet[b + 9] = Math.min(STEP_ARC_MAX, STEP_ARC * Math.sqrt(side * side + fwd * fwd));
      }
      if (side > LOCK_SIDE || side < -LOCK_SIDE || fwd > LOCK_FWD || fwd < -LOCK_FWD) {
        side = side < -LOCK_SIDE ? -LOCK_SIDE : side > LOCK_SIDE ? LOCK_SIDE : side;
        fwd = fwd < -LOCK_FWD ? -LOCK_FWD : fwd > LOCK_FWD ? LOCK_FWD : fwd;
        cx = c * side + s * fwd;
        cz = c * fwd - s * side;
      }
      feet[b] = cx;
      feet[b + 1] = cz;
      feet[b + 2] = this.soleX[heel]!;
      feet[b + 3] = this.soleZ[heel]!;
      feet[b + 4] = this.soleX[toe]!;
      feet[b + 5] = this.soleZ[toe]!;
      feet[b + 8] = u;
      feet[b + 10] = down && u < 0 ? 1 : 0;
      let up = 0;
      if (u >= 0) up = feet[b + 9]! * Math.sin(Math.PI * u);
      // A swinging foot that skims the ground keeps a little clearance until it slows to land.
      else if (!down && h < SKIM_H) up = (SKIM_H - h) * fast;
      if (slope > LOCK_MIN) {
        this.bendLegUp(st.bones, f, id === toe, side / k, up / k + slope, fwd / k);
        bent = true;
      } else if (up > 0 || side * side + fwd * fwd > LOCK_MIN * LOCK_MIN) {
        this.bendLeg(st.bones, f, id === toe, side / k, up / k, fwd / k);
        bent = true;
      }
    }
    if (bent) this.replant(st.bones, share);
  }

  /**
   * Re-solve the legs after a bend and re-plant against the same ground samples: the lowest sole
   * touches its ground again (a float is pulled down by `share`, as in the first plant).
   */
  private replant(m: Float32Array, share: number): void {
    solvePose(this.pose, m, Bone.ThighL);
    let low = Infinity;
    for (let i = 0; i < 4; i++) {
      const o = SOLES[i * 3]! * MAT_SIZE;
      const y = m[o + 5]! * SOLES[i * 3 + 1]! + m[o + 6]! * SOLES[i * 3 + 2]! + m[o + 7]! - this.soleG[i]!;
      if (y < low) low = y;
    }
    let lift = -low;
    if (lift < 0) lift *= share;
    liftBones(m, lift);
  }

  /**
   * Move one foot's sole point (the toe when `toe`, else the heel) by (side, up, fwd) model meters:
   * the IK change in the leg's plane, a thigh roll for the sideways part. Worked in the pelvis
   * frame (it twists while walking) and applied as a delta to the pose, so a zero offset changes
   * nothing. Exact for the small moves of the foot lock, steps and skims.
   */
  private bendLeg(m: Float32Array, f: number, toe: boolean, side: number, up: number, fwd: number): void {
    const thigh = f === 0 ? Bone.ThighL : Bone.ThighR;
    const ho = thigh * MAT_SIZE;
    const so = (thigh + 1) * MAT_SIZE;
    const py = toe ? TOE[1] : HEEL[1];
    const pz = toe ? TOE[2] : HEEL[2];
    // Hip to sole point in model space, then in the pelvis frame (pelvis matrix columns are its axes).
    const vx = m[so + 1]! * py + m[so + 2]! * pz + m[so + 3]! - m[ho + 3]!;
    const vy = m[so + 5]! * py + m[so + 6]! * pz + m[so + 7]! - m[ho + 7]!;
    const vz = m[so + 9]! * py + m[so + 10]! * pz + m[so + 11]! - m[ho + 11]!;
    const dy = m[1]! * vx + m[5]! * vy + m[9]! * vz;
    const dz = m[2]! * vx + m[6]! * vy + m[10]! * vz;
    const ex = m[0]! * side + m[4]! * up + m[8]! * fwd;
    const ey = m[1]! * side + m[5]! * up + m[9]! * fwd;
    const ez = m[2]! * side + m[6]! * up + m[10]! * fwd;
    const reach = toe ? TOE_REACH : HEEL_REACH;
    const angle = toe ? TOE_ANGLE : HEEL_ANGLE;
    const pose = this.pose;
    const t = thigh * 3;
    // Branch: does the knee-to-sole line bend forward or backward of the hip-to-sole line?
    const bend = pose[t + 3]! + angle >= 0 ? 1 : -1;
    solveLeg(dz, dy, reach, angle, bend);
    const t0 = LEG_IK.thigh;
    const k0 = LEG_IK.shin - t0;
    solveLeg(dz + ez, dy + ey, reach, angle, bend);
    pose[t] = pose[t]! + LEG_IK.thigh - t0;
    pose[t + 3] = pose[t + 3]! + LEG_IK.shin - LEG_IK.thigh - k0;
    pose[t + 2] = pose[t + 2]! + ex / Math.sqrt(vx * vx + vy * vy + vz * vz);
  }

  /**
   * Like bendLeg, for a foot raised to higher ground (large `up`): the anchor sole point (the toe
   * when `toe`, else the heel) shifts by (side, fwd) and the lowest sole point over its ground rises
   * by `up`. On a near straight leg a toe solve would lock or overbend the knee, so the IK works on
   * the heel there (the knee always bends forward) and on the toe only once the knee is well bent.
   * It corrects its target over a few passes, since the rigid foot pitches with the shin, and keeps
   * the best pass.
   */
  private bendLegUp(m: Float32Array, f: number, toe: boolean, side: number, up: number, fwd: number): void {
    const thigh = f === 0 ? Bone.ThighL : Bone.ThighR;
    const ho = thigh * MAT_SIZE;
    const so = (thigh + 1) * MAT_SIZE;
    // Hip to heel and hip to toe in model space, then in the pelvis frame.
    const hx = m[so + 1]! * HEEL[1] + m[so + 2]! * HEEL[2] + m[so + 3]! - m[ho + 3]!;
    const hy = m[so + 5]! * HEEL[1] + m[so + 6]! * HEEL[2] + m[so + 7]! - m[ho + 7]!;
    const hz = m[so + 9]! * HEEL[1] + m[so + 10]! * HEEL[2] + m[so + 11]! - m[ho + 11]!;
    const tx = m[so + 1]! * TOE[1] + m[so + 2]! * TOE[2] + m[so + 3]! - m[ho + 3]!;
    const ty = m[so + 5]! * TOE[1] + m[so + 6]! * TOE[2] + m[so + 7]! - m[ho + 7]!;
    const tz = m[so + 9]! * TOE[1] + m[so + 10]! * TOE[2] + m[so + 11]! - m[ho + 11]!;
    const heelY = m[1]! * hx + m[5]! * hy + m[9]! * hz;
    const heelZ = m[2]! * hx + m[6]! * hy + m[10]! * hz;
    // Toe height is kept over the heel's ground (gd: how much higher the toe's ground is).
    const gd = this.soleG[f * 2 + 1]! - this.soleG[f * 2]!;
    const toeY = m[1]! * tx + m[5]! * ty + m[9]! * tz - gd;
    const toeZ = m[2]! * tx + m[6]! * ty + m[10]! * tz;
    const ex = m[0]! * side + m[4]! * up + m[8]! * fwd;
    const ey = m[1]! * side + m[5]! * up + m[9]! * fwd;
    const ez = m[2]! * side + m[6]! * up + m[10]! * fwd;
    const goalY = (toeY < heelY ? toeY : heelY) + ey;

    const pose = this.pose;
    const t = thigh * 3;
    // The point the IK solves for: the toe anchor once the knee is bent well past the toe line.
    const onToe = toe && pose[t + 3]! + TOE_ANGLE >= TOE_SOLVE_MIN;
    const reach = onToe ? TOE_REACH : HEEL_REACH;
    const angle = onToe ? TOE_ANGLE : HEEL_ANGLE;
    const pz = onToe ? toeZ : heelZ;
    const py = onToe ? toeY + gd : heelY;
    const bend = pose[t + 3]! + angle >= 0 ? 1 : -1;
    solveLeg(pz, py, reach, angle, bend);
    const t0 = LEG_IK.thigh;
    const s0 = LEG_IK.shin;
    // Heel and toe in the planar leg model at the start (relative to the hip).
    const c0 = Math.cos(s0);
    const n0 = Math.sin(s0);
    const k0y = -THIGH * Math.cos(t0);
    const k0z = -THIGH * Math.sin(t0);
    const h0y = k0y + HEEL[1] * c0 - HEEL[2] * n0;
    const h0z = k0z + HEEL[1] * n0 + HEEL[2] * c0;
    const o0y = k0y + TOE[1] * c0 - TOE[2] * n0;
    const o0z = k0z + TOE[1] * n0 + TOE[2] * c0;
    let dz = ez;
    let dy = ey;
    let bestT = t0;
    let bestS = s0;
    let bestErr = Infinity;
    for (let pass = 0; pass < IK_PASSES; pass++) {
      solveLeg(pz + dz, py + dy, reach, angle, bend);
      const t1 = LEG_IK.thigh;
      const s1 = LEG_IK.shin;
      const c1 = Math.cos(s1);
      const n1 = Math.sin(s1);
      const k1y = -THIGH * Math.cos(t1);
      const k1z = -THIGH * Math.sin(t1);
      // Where the heel and toe end up: the lower one meets the goal height, the anchor its place.
      const hY = heelY + k1y + HEEL[1] * c1 - HEEL[2] * n1 - h0y;
      const oY = toeY + k1y + TOE[1] * c1 - TOE[2] * n1 - o0y;
      const errY = goalY - (oY < hY ? oY : hY);
      const errZ = toe
        ? ez - (k1z + TOE[1] * n1 + TOE[2] * c1 - o0z)
        : ez - (k1z + HEEL[1] * n1 + HEEL[2] * c1 - h0z);
      const err = (errY < 0 ? -errY : errY) + (errZ < 0 ? -errZ : errZ);
      // A growing error means the foot's pitch outruns the correction: keep the best pass so far.
      if (err >= bestErr) break;
      bestErr = err;
      bestT = t1;
      bestS = s1;
      if (err < IK_TOL) break;
      dy += errY;
      dz += errZ;
    }
    pose[t] = pose[t]! + bestT - t0;
    pose[t + 3] = pose[t + 3]! + bestS - bestT - (s0 - t0);
    pose[t + 2] = pose[t + 2]! + ex / Math.sqrt(hx * hx + hy * hy + hz * hz);
  }
}
