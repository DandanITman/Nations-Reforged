// Horse posing (docs/TECH.md sections 11 and 15.8). Per horse per frame: gait phase from the
// distance walked, gait blend by speed, body bob, pitch and roll, legs, neck, head and a sprung
// tail. Writes model-space bone matrices into HorseState.bones.
//
// Legs work in model space, in each leg's side plane (y, z):
// - A hoof in stance has a ground contact point that moves back exactly as far as the body moves
//   forward, so it holds still on the ground. It lands heel first and rolls over the toe at the end
//   (breakover). The fetlock sits on the hoof by a fixed pastern.
// - A front leg hangs from a pendulum pivot at the withers: forearm and cannon point at it, and the
//   knee folds forward in swing by a set angle. The elbow slides a few centimetres inside the chest,
//   where nobody sees it, so the visible leg never stretches and the hoof never skates.
// - A hind leg is a two-link IK from the hip: femur and cannon keep a fixed angle between them (the
//   horse's reciprocal apparatus), which leaves the stifle and the hock as one virtual joint.
// - Swing moves the fetlock from lift-off to the next landing on an arc, with the hoof curled back.
//   It leaves and meets the ground at ground speed, so the hoof never skids.
//
// Allocation free in steady state. The hot path passes numbers between its helpers through small
// Float64Array scratch buffers instead of call arguments: the optimizer cannot inline every helper
// of a function this size, and numbers passed to or returned from a call it did not inline are
// boxed on the heap.

import { clamp, smoothstep } from '../../../core/math';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { MapData } from '../../../sim/map/types';
import { blendGait, gaitWave, newBlend } from './horseGait';
import {
  CANNON_F,
  CANNON_H,
  CANNON_H_REST,
  CONTACT_F,
  CONTACT_H,
  ELBOW_Y,
  FEMUR,
  FEMUR_REST,
  FOREARM,
  FRONT_PIVOT_Y,
  FRONT_X,
  FRONT_Z,
  HB,
  HEEL_DZ,
  HIND_X,
  HIP,
  HORSE_BONES,
  HORSE_JOINTS,
  PASTERN_DY,
  PASTERN_DZ,
  RIDER_HIP,
  SEAT_Y,
  TIBIA,
  TIBIA_REST,
  TOE_DZ,
} from './horseRig';
import { composeV, copy34, M34, mul, rotX, rotXcs } from './mat34';
import { HorseState, rand } from './horseState';
import { ELEPHANT_STRIDE, poseElephant, poseFallenElephant } from './elephantPose';

export { HorseState };

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
/** A pawing front hoof at full weight: fetlock lift and reach forward (m), hoof curl and knee fold (rad). */
const PAW_LIFT = 0.24;
const PAW_FWD = 0.1;
const PAW_CURL = 40 * DEG;
const PAW_FOLD = 95 * DEG;

/** Smoothing rates (1/s) for speed, the move share, turn rate and ground slope. */
const SPEED_RATE = 4;
const MOVE_RATE = 6;
const TURN_RATE = 6;
const SLOPE_RATE = 8;
/** Ground speed (m/s) above which the horse counts as moving. */
const MOVE_FROM = 0.05;
/** Below this move share the gait phase holds still. */
const PARK = 0.01;
/** Largest stride step (m) between two frames that still counts as walking. */
const MAX_STEP = 3;
/** Larger jumps between frames are teleports: the horse starts fresh. */
const TELEPORT = 6;
/** Ground slope samples: half the spacing along the body and across it (m). */
const SLOPE_Z = 0.9;
const SLOPE_X = 0.35;
const SLOPE_MAX = 0.8;

/** Heel-first landing tilt (rad). */
const LAND = 5 * DEG;
/** Breakover starts at this share of the stance; the landing tilt is gone by LAND_END. */
const BRK_START = 0.72;
const LAND_END = 0.12;
/** Resting hind leg: toe tip angle, hip drop roll. */
const REST_TIP = 26 * DEG;
const REST_ROLL = 2.2 * DEG;
/** Head dip (grazing, sniffing): neck and head pitch at full dip. */
const DIP_NECK = 42 * DEG;
const DIP_HEAD = 18 * DEG;

/** Tail springs: stiffness (rad/s) and damping ratio of the dock and the hair. */
const TAIL_W = 11;
const TAIL_Z = 0.45;
const HAIR_W = 7;
const HAIR_Z = 0.4;
/** Tail droop per m/s of body rise, and lag per rad/s of turn. */
const TAIL_BOB = 0.35;
const TAIL_TURN = 0.22;

/** Hind virtual link: femur and cannon held at a fixed angle act as one link of length LINK_A. */
const GAMMA0 = FEMUR_REST - CANNON_H_REST;
const LINK_A = Math.sqrt(FEMUR * FEMUR + CANNON_H * CANNON_H + 2 * FEMUR * CANNON_H * Math.cos(GAMMA0));
const DELTA0 = Math.atan2(CANNON_H * Math.sin(GAMMA0), FEMUR + CANNON_H * Math.cos(GAMMA0));
const HIND_HI = LINK_A + TIBIA - 1e-4;
const HIND_LO = Math.abs(LINK_A - TIBIA) + 1e-4;

const C_FEMUR = Math.cos(FEMUR_REST);
const S_FEMUR = Math.sin(FEMUR_REST);
const C_TIBIA = Math.cos(TIBIA_REST);
const S_TIBIA = Math.sin(TIBIA_REST);
const C_CANNON = Math.cos(CANNON_H_REST);
const S_CANNON = Math.sin(CANNON_H_REST);
const C_DELTA = Math.cos(DELTA0);
const S_DELTA = Math.sin(DELTA0);
const C_GAMMA = Math.cos(GAMMA0);
const S_GAMMA = Math.sin(GAMMA0);

/** Barrel centre height (standing) and its offset from the body joint: the pivot of a fall. */
const BARREL_Y = 1.07;
const BARREL_OFF = BARREL_Y - SEAT_Y;

const J = HORSE_JOINTS;
const BODY_J = J[HB.Body]!;
const NECK_J = J[HB.Neck]!;
const HEAD_J = J[HB.Head]!;
const TAIL_J = J[HB.Tail]!;
const HAIR_J = J[HB.TailHair]!;
/** Pivots in the body bone's frame (relative to the seat joint): front withers pivot, hip. */
const PIVOT_FY = FRONT_PIVOT_Y - SEAT_Y;
const PIVOT_HY = HIP[0] - SEAT_Y;
const PIVOT_HZ = HIP[1];

// Scratch slots. Inputs of step(): the root, facing, speed, stride and frame time.
const IN_X = 0;
const IN_Y = 1;
const IN_Z = 2;
const IN_F = 3;
const IN_SPEED = 4;
const IN_STRIDE = 5;
const IN_DT = 6;
// Per horse: ground plane, slope angle and the hoof rotations shared by all four legs.
const K_GX = 0;
const K_GZ = 1;
const K_SLOPE = 2;
const K_CS = 3;
const K_SS = 4;
const K_CB = 5;
const K_SB = 6;
const K_CL = 7;
const K_SL = 8;
// fetlock(): inputs (leg x, contact z, toe roll, cos and sin of roll plus slope), outputs.
const F_X = 0;
const F_CZ = 1;
const F_ROLL = 2;
const F_C = 3;
const F_S = 4;
const F_FY = 5;
const F_FZ = 6;
const F_PSI = 7;
// Leg solve inputs: leg x, pivot (y, z), fetlock (y, z), hoof cos and sin, knee fold.
const L_X = 0;
const L_PY = 1;
const L_PZ = 2;
const L_FY = 3;
const L_FZ = 4;
const L_CP = 5;
const L_SP = 6;
const L_FOLD = 7;

export class HorsePoser {
  /** Inputs of step(): x, y, z (ground point), facing, speed (m/s), stride (m), dt (s). */
  readonly input = new Float64Array(7);

  private readonly w = new Float64Array(4);
  private readonly b = newBlend();
  private readonly wave = new Float64Array(5);
  private readonly B = new Float64Array(M34);
  private readonly G = new Float64Array(M34);
  private readonly L = new Float64Array(M34);
  private readonly N = new Float64Array(M34);
  private readonly T = new Float64Array(M34);
  private readonly tmp = new Float64Array(M34);
  /** Euler angles and offset for composeV. */
  private readonly e6 = new Float64Array(6);
  private readonly k = new Float64Array(9);
  private readonly f = new Float64Array(8);
  private readonly leg = new Float64Array(8);
  /** Smoothing factors for the current frame time: speed, move, turn, slope, slope learning, resting leg. */
  private readonly sm = new Float64Array(6);
  private kdt = -1;
  /** Fall key blend of the corpse being posed: buckle weight and lying weight. */
  private ka = 0;
  private kb = 0;

  /** Advance and pose one living horse (see step). Convenience for tests and tools. */
  update(st: HorseState, x: number, y: number, z: number, facing: number, speed: number, stride: number, dt: number, map: MapData | null): void {
    const v = this.input;
    v[IN_X] = x;
    v[IN_Y] = y;
    v[IN_Z] = z;
    v[IN_F] = facing;
    v[IN_SPEED] = speed;
    v[IN_STRIDE] = stride;
    v[IN_DT] = dt;
    this.step(st, map);
  }

  /**
   * Advance one living horse by `input` dt and pose it: root at the ground point (x, y, z) facing
   * `facing`, ground speed (m/s) and stride (m walked, drives the gait). `map` gives the ground
   * slope under the horse; without it the slope is learned from the height change while moving.
   */
  step(st: HorseState, map: MapData | null): void {
    const v = this.input;
    const x = v[IN_X]!;
    const y = v[IN_Y]!;
    const z = v[IN_Z]!;
    const facing = v[IN_F]!;
    const speed = v[IN_SPEED]!;
    const stride = v[IN_STRIDE]!;
    const dt = v[IN_DT]!;
    const sm = this.sm;
    if (dt !== this.kdt) {
      this.kdt = dt;
      sm[0] = 1 - Math.exp(-dt * SPEED_RATE);
      sm[1] = 1 - Math.exp(-dt * MOVE_RATE);
      sm[2] = 1 - Math.exp(-dt * TURN_RATE);
      sm[3] = 1 - Math.exp(-dt * SLOPE_RATE);
      sm[4] = 1 - Math.exp(-dt * 3);
      sm[5] = 1 - Math.exp(-dt * 1.5);
    }
    const k = st.scale;
    const sf = Math.sin(facing);
    const cf = Math.cos(facing);
    let dx = x - st.x;
    let dz = z - st.z;
    let moved = Math.sqrt(dx * dx + dz * dz);
    const fresh = !st.seen || moved > TELEPORT;
    if (fresh) {
      st.seen = true;
      st.stride = stride;
      st.facing = facing;
      st.y = y;
      st.speed = speed / k;
      st.move = speed > MOVE_FROM ? 1 : 0;
      dx = 0;
      dz = 0;
      moved = 0;
    }
    let ds = stride - st.stride;
    if (!(ds > 0 && ds < MAX_STEP)) ds = 0;
    st.stride = stride;
    const along = dx * sf + dz * cf;
    if (moved > 1e-3) st.dir = along < -0.25 * moved ? -1 : 1;

    if (speed > MOVE_FROM) st.speed += (speed / k - st.speed) * sm[0]!;
    st.move += ((speed > MOVE_FROM ? 1 : 0) - st.move) * sm[1]!;
    let turn = facing - st.facing;
    turn -= Math.round(turn / TAU) * TAU;
    const rate = dt > 0 ? Math.max(-4, Math.min(4, turn / dt)) : 0;
    st.turn += (rate - st.turn) * sm[2]!;

    // The gait blend serves both the phase advance and the pose below.
    if (!st.elephant) blendGait(st.speed, this.w, this.b);
    if (st.move > PARK) {
      st.phase += (st.dir * ds) / k / (st.elephant ? ELEPHANT_STRIDE : this.b.cycle);
      st.phase -= Math.floor(st.phase);
    }

    // Ground slope in the horse's frame (sampled when it moves; a standing horse keeps its own).
    if (map !== null) {
      if (fresh || moved > 0.002) {
        const fx = sf * SLOPE_Z;
        const fz = cf * SLOPE_Z;
        const rx = cf * SLOPE_X;
        const rz = -sf * SLOPE_X;
        const tz = (surfaceAt(map, x + fx, z + fz) - surfaceAt(map, x - fx, z - fz)) / (2 * SLOPE_Z);
        const tx = (surfaceAt(map, x + rx, z + rz) - surfaceAt(map, x - rx, z - rz)) / (2 * SLOPE_X);
        const kg = fresh ? 1 : sm[3]!;
        st.gz += (Math.max(-SLOPE_MAX, Math.min(SLOPE_MAX, tz)) - st.gz) * kg;
        st.gx += (Math.max(-SLOPE_MAX, Math.min(SLOPE_MAX, tx)) - st.gx) * kg;
      }
    } else if (moved > 0.02 && Math.abs(along) > 0.6 * moved) {
      const t = Math.max(-SLOPE_MAX, Math.min(SLOPE_MAX, (y - st.y) / along));
      st.gz += (t - st.gz) * sm[4]!;
      st.gx -= st.gx * sm[4]!;
    }

    st.x = x;
    st.y = y;
    st.z = z;
    st.facing = facing;
    this.idle(st, dt);
    if (st.elephant) poseElephant(st);
    else this.pose(st, dt);
  }

  /** Idle behaviour timers: breathing, looking around, head dips, tail swishes, a resting hind leg. */
  private idle(st: HorseState, dt: number): void {
    st.clock += dt;
    const c = st.clock;
    const idle = 1 - st.move;
    if (idle > 1e-3) {
      st.breath = 0.005 * Math.sin(c * 1.75 + st.seedA * 6.28);
      st.look = 0.2 * Math.sin(c * 0.41 + st.seedA * 9) * Math.sin(c * 0.17 + st.seedB * 7);
    }

    if (st.dipAt < 0) {
      st.dipW = 0;
      if (c > st.dipNext && idle > 0.9) st.dipAt = c;
    } else {
      // Down over 1.1 s, hold, back up from 3.2 s to 4.4 s.
      const t = c - st.dipAt;
      const down = Math.min(1, t / 1.1);
      const up = Math.max(0, Math.min(1, (t - 3.2) / 1.2));
      st.dipW = idle * down * down * (3 - 2 * down) * (1 - up * up * (3 - 2 * up));
      if (t > 4.4 || idle < 0.5) {
        st.dipAt = -1;
        st.dipNext = c + 6 + 10 * rand(st);
      }
    }

    if (st.swishAt < 0) {
      st.swish = 0;
      if (c > st.swishNext) st.swishAt = c;
    } else {
      const t = c - st.swishAt;
      const on = Math.min(1, t / 0.2);
      const off = Math.max(0, Math.min(1, (t - 0.9) / 0.5));
      st.swish = (0.25 + 0.3 * idle) * Math.sin(t * 13) * on * on * (3 - 2 * on) * (1 - off * off * (3 - 2 * off));
      if (t > 1.4) {
        st.swishAt = -1;
        st.swishNext = c + 3 + 7 * rand(st);
      }
    }

    if (c > st.restNext && !st.restSwap) st.restSwap = true;
    const want = idle > 0.95 && !st.restSwap ? 1 : 0;
    st.restW += (want - st.restW) * this.sm[5]!;
    if (st.restSwap && st.restW < 0.03) {
      st.restSwap = false;
      st.restSide = -st.restSide;
      st.restNext = c + 10 + 12 * rand(st);
    }
  }

  /** Full pose of a living horse into st.bones, and its seat. Uses this.b blended in step(). */
  private pose(st: HorseState, dt: number): void {
    const b = this.b;
    const wave = this.wave;
    gaitWave(st.phase, this.w, wave);
    const m = st.move;
    const idle = 1 - m;
    const out = st.bones;
    const B = this.B;
    const K = this.k;
    const gx = st.gx;
    const slope = -Math.atan(st.gz);
    K[K_GX] = gx;
    K[K_GZ] = st.gz;
    K[K_SLOPE] = slope;
    K[K_CS] = Math.cos(slope);
    K[K_SS] = Math.sin(slope);
    K[K_CB] = Math.cos(slope + b.brk);
    K[K_SB] = Math.sin(slope + b.brk);
    K[K_CL] = Math.cos(slope - LAND);
    K[K_SL] = Math.sin(slope - LAND);

    // Body: pitches with the slope and the gait, rolls with the gait, a turn lean and a resting leg.
    const lean = Math.max(-0.12, Math.min(0.12, -0.02 * st.turn * st.speed)) * m;
    const pitch = slope * 0.9 + m * wave[1]!;
    const roll = Math.atan(gx) * 0.25 + m * wave[3]! + lean - st.restSide * st.restW * REST_ROLL;
    const bodyY = SEAT_Y + m * (wave[0]! - b.drop) + idle * st.breath - 0.012 * st.restW;
    const e6 = this.e6;
    e6[0] = pitch;
    e6[1] = 0;
    e6[2] = roll;
    e6[3] = 0;
    e6[4] = bodyY;
    e6[5] = 0;
    composeV(B, 0, e6);
    copy34(out, HB.Body * M34, B, 0);
    st.seatY = bodyY + RIDER_HIP;
    st.pitch = pitch;
    st.roll = roll;
    st.gallop = m * b.gallop;

    for (let l = 0; l < 4; l++) this.poseLeg(st, l);

    // Neck and head: gait nod, a turn lead, idle looks and head dips, level-ish on slopes.
    const nod = m * wave[2]!;
    const yaw = Math.max(-0.35, Math.min(0.35, 0.3 * st.turn)) + idle * st.look;
    const nibble = st.dipW * 0.05 * Math.sin(st.clock * 9);
    e6[0] = m * b.neck + nod + st.dipW * DIP_NECK - slope * 0.4;
    e6[1] = yaw;
    e6[2] = m * (b.head - 0.5 * nod) + st.dipW * DIP_HEAD + nibble;
    this.neckAndHead(out);

    // Tail: two damped springs (dock and hair) for secondary motion.
    const rise = m * wave[4]! * (st.speed / b.cycle) * st.dir;
    const tpT = m * b.tail + 0.04 - TAIL_BOB * rise;
    const tsT = Math.max(-0.5, Math.min(0.5, -TAIL_TURN * st.turn)) + st.swish;
    const steps = dt > 0 ? Math.min(8, Math.ceil(dt / 0.02)) : 0;
    const h = steps > 0 ? dt / steps : 0;
    for (let i = 0; i < steps; i++) {
      st.tpv += (TAIL_W * TAIL_W * (tpT - st.tp) - 2 * TAIL_Z * TAIL_W * st.tpv) * h;
      st.tp += st.tpv * h;
      st.tsv += (TAIL_W * TAIL_W * (tsT - st.ts) - 2 * TAIL_Z * TAIL_W * st.tsv) * h;
      st.ts += st.tsv * h;
      st.hpv += (HAIR_W * HAIR_W * (st.tp - st.hp) - 2 * HAIR_Z * HAIR_W * st.hpv) * h;
      st.hp += st.hpv * h;
      st.hsv += (HAIR_W * HAIR_W * (st.ts - st.hs) - 2 * HAIR_Z * HAIR_W * st.hsv) * h;
      st.hs += st.hsv * h;
    }
    e6[0] = st.tp;
    e6[1] = st.ts;
    e6[2] = st.hp - st.tp + 0.3 * st.gallop;
    e6[3] = st.hs - st.ts;
    this.tail(out);
  }

  /** Pose leg `l` (front left, front right, hind left, hind right) of a living horse. */
  private poseLeg(st: HorseState, l: number): void {
    const b = this.b;
    const K = this.k;
    const F = this.f;
    const B = this.B;
    const m = st.move;
    const front = l < 2;
    const side = l % 2 === 0 ? 1 : -1;
    const x = side * (front ? FRONT_X : HIND_X);
    // Pivot through the body matrix (rotation about the seat joint).
    const ly = front ? PIVOT_FY : PIVOT_HY;
    const lz = front ? FRONT_Z : PIVOT_HZ;
    const py = B[4]! * x + B[5]! * ly + B[6]! * lz + B[7]!;
    const pz = B[8]! * x + B[9]! * ly + B[10]! * lz + B[11]!;
    const cz0 = front ? CONTACT_F : CONTACT_H;
    const slope = K[K_SLOPE]!;
    F[F_X] = x;
    let fy = 0;
    let fz = 0;
    let psi = 0;
    let cp = 1;
    let sp = 0;
    let fold = 0;

    if (m < 0.999) {
      // Standing: square, or a hind leg resting on its toe.
      const rest = !front && side === st.restSide ? st.restW : 0;
      F[F_CZ] = cz0 + 0.05 * rest;
      F[F_ROLL] = REST_TIP * rest;
      F[F_C] = rest > 0 ? Math.cos(slope + REST_TIP * rest) : K[K_CS]!;
      F[F_S] = rest > 0 ? Math.sin(slope + REST_TIP * rest) : K[K_SS]!;
      this.fetlock();
      fy = F[F_FY]!;
      fz = F[F_FZ]!;
      psi = F[F_PSI]!;
      cp = F[F_C]!;
      sp = F[F_S]!;
    }

    if (m > 0.001) {
      const L = b.stance;
      const duty = b.duty;
      const reach = front ? b.reachF : b.reachH;
      let lp = st.phase - b.off[l]!;
      lp -= Math.floor(lp);
      let ty: number;
      let tz: number;
      let tpsi: number;
      let tc: number;
      let ts: number;
      let tfold = 0;
      if (lp < duty) {
        // Stance: heel first, flat, then rolling over the toe.
        const u = lp / duty;
        let tilt = 0;
        if (u > BRK_START) {
          const q = (u - BRK_START) / (1 - BRK_START);
          tilt = b.brk * q * q * (3 - 2 * q);
        } else if (u < LAND_END) {
          const q = u / LAND_END;
          tilt = -LAND * (1 - q * q * (3 - 2 * q));
        }
        F[F_CZ] = cz0 + reach + L * (0.5 - u);
        F[F_ROLL] = tilt;
        F[F_C] = tilt === 0 ? K[K_CS]! : Math.cos(slope + tilt);
        F[F_S] = tilt === 0 ? K[K_SS]! : Math.sin(slope + tilt);
        this.fetlock();
        ty = F[F_FY]!;
        tz = F[F_FZ]!;
        tpsi = F[F_PSI]!;
        tc = F[F_C]!;
        ts = F[F_S]!;
      } else {
        // Swing from lift-off to the next landing.
        const s = (lp - duty) / (1 - duty);
        F[F_CZ] = cz0 + reach - 0.5 * L;
        F[F_ROLL] = b.brk;
        F[F_C] = K[K_CB]!;
        F[F_S] = K[K_SB]!;
        this.fetlock();
        const ay = F[F_FY]!;
        const az = F[F_FZ]!;
        const apsi = F[F_PSI]!;
        F[F_CZ] = cz0 + reach + 0.5 * L;
        F[F_ROLL] = -LAND;
        F[F_C] = K[K_CL]!;
        F[F_S] = K[K_SL]!;
        this.fetlock();
        // Leave and meet the ground at ground speed (no skid), easing forward in between.
        const ez = s * s * (3 - 2 * s);
        const u1 = 1 - s;
        const match = s * u1 * u1 * u1 * u1 - u1 * s * s * s * s;
        const arc = Math.sin(Math.PI * (front ? Math.pow(s, 0.756) : s));
        ty = ay + (F[F_FY]! - ay) * s + (front ? b.liftF : b.liftH) * arc;
        tz = az + (F[F_FZ]! - az) * ez - b.cycle * (1 - duty) * match;
        // Hoof curls back (rise to 1 by s = 0.3, gone by 0.85); the front knee folds (0.38, 0.88).
        tpsi = apsi + (F[F_PSI]! - apsi) * s + (front ? b.flexF : b.flexH) * bumpOf(s, 0.3, 0.85);
        tc = Math.cos(tpsi);
        ts = Math.sin(tpsi);
        if (front) tfold = b.fold * bumpOf(s, 0.38, 0.88);
      }
      if (m >= 0.999) {
        fy = ty;
        fz = tz;
        cp = tc;
        sp = ts;
        fold = tfold;
      } else {
        fy += (ty - fy) * m;
        fz += (tz - fz) * m;
        psi += (tpsi - psi) * m;
        cp = Math.cos(psi);
        sp = Math.sin(psi);
        fold = tfold * m;
      }
    }
    // A pawing front right hoof (the general's rally point): lifted, curled back, the knee folded.
    if (front && side < 0 && st.paw > 0 && m < 1) {
      const w = st.paw * (1 - m);
      fy += PAW_LIFT * w;
      fz += PAW_FWD * w;
      const ang = Math.atan2(sp, cp) + PAW_CURL * w;
      cp = Math.cos(ang);
      sp = Math.sin(ang);
      fold += PAW_FOLD * w;
    }
    const g = this.leg;
    g[L_X] = x;
    g[L_PY] = py;
    g[L_PZ] = pz;
    g[L_FY] = fy;
    g[L_FZ] = fz;
    g[L_CP] = cp;
    g[L_SP] = sp;
    g[L_FOLD] = fold;
    if (front) this.solveFront(st.bones, l === 0 ? HB.ForearmFL : HB.ForearmFR);
    else this.solveHind(st.bones, l === 2 ? HB.ThighHL : HB.ThighHR);
  }

  /**
   * Fetlock of a planted hoof whose ground contact (centre under the hoof) is at F_CZ, tilted by
   * F_ROLL (rad, positive toe down: it pivots on the toe; negative: on the heel) and lying along the
   * ground slope. F_C and F_S hold the cosine and sine of roll plus the slope angle. Writes the
   * fetlock (F_FY, F_FZ) and the hoof bone's tilt F_PSI.
   */
  private fetlock(): void {
    const F = this.f;
    const K = this.k;
    const roll = F[F_ROLL]!;
    const c = F[F_C]!;
    const s = F[F_S]!;
    const pdz = roll >= 0 ? TOE_DZ : HEEL_DZ;
    const pz = F[F_CZ]! + pdz;
    const py = K[K_GX]! * F[F_X]! + K[K_GZ]! * pz;
    const lz = PASTERN_DZ - pdz;
    F[F_FY] = py + PASTERN_DY * c - lz * s;
    F[F_FZ] = pz + PASTERN_DY * s + lz * c;
    F[F_PSI] = roll + K[K_SLOPE]!;
  }

  /**
   * Front leg from its withers pivot to the fetlock with the knee folded by L_FOLD: the folded
   * forearm and cannon span a line that points at the pivot. Bones turn by minus their hanging angle
   * (0 straight down, positive forward), built from the segment directions: cosine is the drop over
   * the length, sine the forward run over the length.
   */
  private solveFront(out: Float32Array, bone: number): void {
    const g = this.leg;
    const x = g[L_X]!;
    const fy = g[L_FY]!;
    const fz = g[L_FZ]!;
    const fold = g[L_FOLD]!;
    let uy = g[L_PY]! - fy;
    let uz = g[L_PZ]! - fz;
    const d = Math.sqrt(uy * uy + uz * uz) || 1;
    uy /= d;
    uz /= d;
    const f = FOREARM;
    const c = CANNON_F;
    const o = bone * M34;
    if (fold > 1e-4) {
      const ell = Math.sqrt(f * f + c * c + 2 * f * c * Math.cos(fold));
      const ey = fy + uy * ell;
      const ez = fz + uz * ell;
      // Knee forward of the elbow-to-fetlock line.
      const xk = (f * f - c * c + ell * ell) / (2 * ell);
      const hk = Math.sqrt(Math.max(0, f * f - xk * xk));
      const ky = ey - uy * xk - uz * hk;
      const kz = ez - uz * xk + uy * hk;
      rotXcs(out, o, (ey - ky) / f, -(kz - ez) / f, x, ey, ez);
      rotXcs(out, o + M34, (ky - fy) / c, -(fz - kz) / c, x, ky, kz);
    } else {
      // Straight column along the line to the pivot.
      const ey = fy + uy * (f + c);
      const ez = fz + uz * (f + c);
      rotXcs(out, o, uy, uz, x, ey, ez);
      rotXcs(out, o + M34, uy, uz, x, ey - uy * f, ez - uz * f);
    }
    rotXcs(out, o + 2 * M34, g[L_CP]!, g[L_SP]!, x, fy, fz);
  }

  /** Hind leg from the hip to the fetlock. Out of reach, the hip slides along the leg (hidden). */
  private solveHind(out: Float32Array, bone: number): void {
    const g = this.leg;
    const x = g[L_X]!;
    const fy = g[L_FY]!;
    const fz = g[L_FZ]!;
    let hy = g[L_PY]!;
    let hz = g[L_PZ]!;
    const vy = fy - hy;
    const vz = fz - hz;
    let d = Math.sqrt(vy * vy + vz * vz) || 1e-6;
    const ey = vy / d;
    const ez = vz / d;
    if (d > HIND_HI || d < HIND_LO) {
      d = d > HIND_HI ? HIND_HI : HIND_LO;
      hy = fy - ey * d;
      hz = fz - ez * d;
    }
    const xa = (LINK_A * LINK_A - TIBIA * TIBIA + d * d) / (2 * d);
    const ha = Math.sqrt(Math.max(0, LINK_A * LINK_A - xa * xa));
    // Virtual joint forward of the hip-to-fetlock line (stifle forward, hock back).
    const jy = hy + ey * xa + ez * ha;
    const jz = hz + ez * xa - ey * ha;
    // Hanging angles as (cosine, sine): the virtual link; the femur is the link plus DELTA0; the
    // cannon is the femur minus GAMMA0; the tibia runs from the virtual joint to the fetlock.
    const cA = (hy - jy) / LINK_A;
    const sA = (jz - hz) / LINK_A;
    const cF = cA * C_DELTA - sA * S_DELTA;
    const sF = sA * C_DELTA + cA * S_DELTA;
    const cC = cF * C_GAMMA + sF * S_GAMMA;
    const sC = sF * C_GAMMA - cF * S_GAMMA;
    const cT = (jy - fy) / TIBIA;
    const sT = (fz - jz) / TIBIA;
    const sy = hy - FEMUR * cF;
    const sz = hz + FEMUR * sF;
    const ky = sy - TIBIA * cT;
    const kz = sz + TIBIA * sT;
    // Each bone turns by minus (angle - rest angle).
    const o = bone * M34;
    rotXcs(out, o, cF * C_FEMUR + sF * S_FEMUR, -(sF * C_FEMUR - cF * S_FEMUR), x, hy, hz);
    rotXcs(out, o + M34, cT * C_TIBIA + sT * S_TIBIA, -(sT * C_TIBIA - cT * S_TIBIA), x, sy, sz);
    rotXcs(out, o + 2 * M34, cC * C_CANNON + sC * S_CANNON, -(sC * C_CANNON - cC * S_CANNON), x, ky, kz);
    rotXcs(out, o + 3 * M34, g[L_CP]!, g[L_SP]!, x, fy, fz);
  }

  /** Neck and head under the body matrix B. e6 holds neck pitch, yaw and head pitch. */
  private neckAndHead(out: Float32Array): void {
    const e6 = this.e6;
    const neckPitch = e6[0]!;
    const yaw = e6[1]!;
    const headPitch = e6[2]!;
    const L = this.L;
    const N = this.N;
    e6[0] = neckPitch;
    e6[1] = yaw;
    e6[2] = 0;
    e6[3] = NECK_J[0] - BODY_J[0];
    e6[4] = NECK_J[1] - BODY_J[1];
    e6[5] = NECK_J[2] - BODY_J[2];
    composeV(L, 0, e6);
    mul(N, 0, this.B, 0, L, 0);
    copy34(out, HB.Neck * M34, N, 0);
    e6[0] = headPitch;
    e6[1] = yaw * 0.5;
    e6[3] = HEAD_J[0] - NECK_J[0];
    e6[4] = HEAD_J[1] - NECK_J[1];
    e6[5] = HEAD_J[2] - NECK_J[2];
    composeV(L, 0, e6);
    mul(this.tmp, 0, N, 0, L, 0);
    copy34(out, HB.Head * M34, this.tmp, 0);
  }

  /** Tail dock and hair under B. e6 holds dock pitch and side, hair pitch and side (pitch raises it back). */
  private tail(out: Float32Array): void {
    const e6 = this.e6;
    const pitch = e6[0]!;
    const side = e6[1]!;
    const hairPitch = e6[2]!;
    const hairSide = e6[3]!;
    const L = this.L;
    const T = this.T;
    e6[0] = pitch;
    e6[1] = 0;
    e6[2] = side;
    e6[3] = TAIL_J[0] - BODY_J[0];
    e6[4] = TAIL_J[1] - BODY_J[1];
    e6[5] = TAIL_J[2] - BODY_J[2];
    composeV(L, 0, e6);
    mul(T, 0, this.B, 0, L, 0);
    copy34(out, HB.Tail * M34, T, 0);
    e6[0] = hairPitch;
    e6[2] = hairSide;
    e6[3] = HAIR_J[0] - TAIL_J[0];
    e6[4] = HAIR_J[1] - TAIL_J[1];
    e6[5] = HAIR_J[2] - TAIL_J[2];
    composeV(L, 0, e6);
    mul(this.tmp, 0, T, 0, L, 0);
    copy34(out, HB.TailHair * M34, this.tmp, 0);
  }

  /** Start the fall of a horse whose rider died. dirX, dirZ: the push (world); force 0 to 1. */
  kill(st: HorseState, dirX: number, dirZ: number, force: number): void {
    st.dead = true;
    st.age = 0;
    st.settled = false;
    st.slide = 0;
    // Fall toward the side the push points to (local +x is (cos f, -sin f)); straight pushes pick a side.
    const lx = dirX * Math.cos(st.facing) - dirZ * Math.sin(st.facing);
    st.side = Math.abs(lx) > 0.2 ? (lx > 0 ? 1 : -1) : st.seedA < 0.5 ? 1 : -1;
    st.v0 = st.speed * st.scale * st.move * st.dir;
    st.fallT = 1.05 - 0.3 * clamp(force, 0, 1);
    if (st.last === null) st.last = new Float32Array(HORSE_BONES * M34);
    st.last.set(st.bones);
  }

  /**
   * Pose a fallen horse `st.age` seconds after death into st.bones: legs buckle, the body drops and
   * rolls onto its side, then lies still. Sets st.slide (how far it slid on). Returns true once settled.
   * Runs only while a horse falls, so it favours clarity over the hot path's scratch passing.
   */
  poseCorpse(st: HorseState): boolean {
    if (st.elephant) return poseFallenElephant(st);
    const t = st.age;
    const T = st.fallT;
    const a = smoothstep(0, 0.42 * T, t);
    const bt = clamp((t - 0.28 * T) / (0.72 * T), 0, 1);
    const bl = bt * bt;
    const bounce = t > T ? 0.035 * Math.sin(Math.PI * Math.min(1, (t - T) / 0.22)) : 0;
    const side = st.side;
    this.ka = a;
    this.kb = bl;

    // Momentum: a running horse carries on a little while it goes down.
    const reach = clamp(0.5 * st.v0 * T, -1, 3);
    const q = Math.min(1, t / T);
    st.slide = reach * (1 - (1 - q) * (1 - q));

    // Body about the barrel centre, then tilted with the ground.
    const e6 = this.e6;
    const R = this.tmp;
    e6[0] = this.lerp3(0, 0.17, 0.02);
    e6[1] = 0;
    e6[2] = -side * (0.1 * a * (1 - bl) + (Math.PI / 2) * bl);
    e6[3] = 0;
    e6[4] = 0;
    e6[5] = 0;
    composeV(R, 0, e6);
    const tx = side * 0.3 * bl;
    const ty = this.lerp3(BARREL_Y, 0.74, 0.27) + bounce;
    R[3] = tx - BARREL_OFF * R[1]!;
    R[7] = ty - BARREL_OFF * R[5]!;
    R[11] = -BARREL_OFF * R[9]!;
    e6[0] = -Math.atan(st.gz);
    e6[2] = Math.atan(st.gx);
    composeV(this.G, 0, e6);
    const B = this.B;
    mul(B, 0, this.G, 0, R, 0);
    const out = st.bones;
    copy34(out, HB.Body * M34, B, 0);

    // Legs in the body's frame.
    for (let l = 0; l < 4; l++) {
      const front = l < 2;
      const sgn = l % 2 === 0 ? 1 : -1;
      const x = sgn * (front ? FRONT_X : HIND_X);
      if (front) {
        const ta = this.lerp3(0, 40 * DEG, 28 * DEG);
        const tc = this.lerp3(0, -70 * DEG, 8 * DEG);
        const hoof = this.lerp3(0, 60 * DEG, 20 * DEG);
        let y = ELBOW_Y - SEAT_Y;
        let z = FRONT_Z;
        const o = (l === 0 ? HB.ForearmFL : HB.ForearmFR) * M34;
        this.legBone(out, o, x, y, z, -ta);
        y -= FOREARM * Math.cos(ta);
        z += FOREARM * Math.sin(ta);
        this.legBone(out, o + M34, x, y, z, -tc);
        y -= CANNON_F * Math.cos(tc);
        z += CANNON_F * Math.sin(tc);
        this.legBone(out, o + 2 * M34, x, y, z, hoof);
      } else {
        const tf = this.lerp3(FEMUR_REST, FEMUR_REST + 40 * DEG, FEMUR_REST + 20 * DEG);
        const tt = this.lerp3(TIBIA_REST, TIBIA_REST - 45 * DEG, TIBIA_REST + 6 * DEG);
        const tc = this.lerp3(CANNON_H_REST, CANNON_H_REST + 30 * DEG, CANNON_H_REST + 16 * DEG);
        const hoof = this.lerp3(0, 30 * DEG, 20 * DEG);
        let y = HIP[0] - SEAT_Y;
        let z = HIP[1];
        const o = (l === 2 ? HB.ThighHL : HB.ThighHR) * M34;
        this.legBone(out, o, x, y, z, -(tf - FEMUR_REST));
        y -= FEMUR * Math.cos(tf);
        z += FEMUR * Math.sin(tf);
        this.legBone(out, o + M34, x, y, z, -(tt - TIBIA_REST));
        y -= TIBIA * Math.cos(tt);
        z += TIBIA * Math.sin(tt);
        this.legBone(out, o + 2 * M34, x, y, z, -(tc - CANNON_H_REST));
        y -= CANNON_H * Math.cos(tc);
        z += CANNON_H * Math.sin(tc);
        this.legBone(out, o + 3 * M34, x, y, z, hoof);
      }
    }
    // Head goes down while the legs buckle; lying, the neck arches back and the tail lies out.
    e6[0] = this.lerp3(0, 0.45, -0.25);
    e6[1] = 0;
    e6[2] = this.lerp3(0, 0.15, 0.25);
    this.neckAndHead(out);
    e6[0] = this.lerp3(0, 0.1, 0.7);
    e6[1] = 0;
    e6[2] = this.lerp3(0, 0, 0.2);
    e6[3] = 0;
    this.tail(out);

    // Blend out of the pose the horse died in.
    const last = st.last;
    const k = smoothstep(0, 0.2, t);
    if (last !== null && k < 1) {
      for (let i = 0; i < out.length; i++) out[i] = last[i]! + (out[i]! - last[i]!) * k;
    }
    st.settled = t > T + 0.3;
    return st.settled;
  }

  /** Value between standing `s`, buckled `k` and lying `lie` for the current fall weights. */
  private lerp3(s: number, k: number, lie: number): number {
    const v = s + (k - s) * this.ka;
    return v + (lie - v) * this.kb;
  }

  /** out[o..] = B * (rotation about x by `angle` at body-local joint (x, y, z)). */
  private legBone(out: Float32Array, o: number, x: number, y: number, z: number, angle: number): void {
    rotX(this.L, 0, angle, x, y, z);
    mul(this.tmp, 0, this.B, 0, this.L, 0);
    copy34(out, o, this.tmp, 0);
  }
}

/** Rise to 1 at `p`, fall back to 0 by `e` (0 after), with smooth ends. */
function bumpOf(s: number, p: number, e: number): number {
  if (s < p) {
    const q = s / p;
    return q * q * (3 - 2 * q);
  }
  if (s < e) {
    const q = (s - p) / (e - p);
    return 1 - q * q * (3 - 2 * q);
  }
  return 0;
}
