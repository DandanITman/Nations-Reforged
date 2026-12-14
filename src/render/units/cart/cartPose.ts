// Cart posing (docs/TECH.md section 22.4). Per cart per frame: the wheels roll with the distance the
// cart moves (turning on the spot turns them against each other), the cart and its animal tilt to
// the ground, and the animal walks: a four-beat walk driven by the distance travelled, so a hoof in
// stance moves back exactly as far as the cart moves forward and holds still on the ground. Each leg
// is a two-bone chain solved to its hoof (front knees fold forward, hocks back); the body bobs, the
// head nods with the steps and the tail swishes. A wrecked cart tips over, sheds a wheel, and its
// animal falls on its side. Writes model-space bone matrices into CartState.bones. Allocation free.

import { angleDiff, clamp, smoothstep } from '../../../core/math';
import { hash01 } from '../../../core/rng';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { MapData } from '../../../sim/map/types';
import { apply, compose, M34, mul, type P3 } from '../mount/mat34';
import type { CartModel } from './cartModel';
import { AXLE_Z, CART_BONES, CB, LEG_LOWER, LEG_UPPER, legPair, legSide, SEAT_HIP, TRACK, WHEEL_R, type Draft } from './cartRig';

const TAU = Math.PI * 2;

/** Smoothing rates (1/s) of speed, the move share and the ground slope. */
const SPEED_RATE = 5;
const MOVE_RATE = 4;
const SLOPE_RATE = 8;
/** Ground speed (m/s) and turn rate (rad/s) above which the animal walks. */
const MOVE_FROM = 0.05;
const TURN_FROM = 0.15;
/** Turning on the spot: the animal walks this far (m) per radian of turn. */
const TURN_ARM = 1.2;
/** Moves longer than this (m) between frames are teleports: the cart starts fresh. */
const TELEPORT = 6;
const MAX_STEP = 3;
/** Ground samples: ahead to the animal, back to the axle, and across the axle (m). */
const SLOPE_AHEAD = 1.6;
const SLOPE_MAX = 0.6;
/** The body rides this much (m) under full leg extension standing, so the legs keep a soft bend. */
const SAG = 0.025;
/** Walking it sinks just enough for the legs to reach the ends of the stride at the top of its bob, plus this margin (m). */
const SAG_MARGIN = 0.006;
/**
 * Each leg swings from a pivot this far (m) above its visible top, inside the barrel, so the leg
 * reaches farther fore and aft while its top stays hidden in the body.
 */
const PIVOT_UP = 0.12;
/** Stance start of each leg as a cycle fraction (lateral walk): front left, front right, hind left, hind right. */
const OFF: readonly number[] = [0.25, 0.75, 0, 0.5];
/** Wreck: fall time (s), cart roll (rad), animal roll (rad). */
const FALL_TIME = 0.9;
const CART_ROLL = 0.42;
const BODY_ROLL = 1.42;
/** Leg angles of a fallen animal (rad, upper and lower), front and hind: stiff and a little splayed. */
const SPLAY_F: readonly [number, number] = [-0.35, 0.25];
const SPLAY_H: readonly [number, number] = [0.4, -0.3];

/** Render state of one cart, keyed by its driver's soldier id. The sim never sees it. */
export class CartState {
  readonly id: number;
  /** Model (batch) index. */
  model = -1;
  readonly bones = new Float32Array(CART_BONES * M34);
  /** Paint texels: player rgb and variation, coat rgb, points rgb (linear). */
  readonly paint = new Float32Array(12);
  frame = -1;
  seen = false;
  x = 0;
  y = 0;
  z = 0;
  facing = 0;
  stride = Number.NaN;
  /** Walk cycle fraction [0, 1). */
  phase: number;
  speed = 0;
  move = 0;
  /** Smoothed ground slope under the cart: rise per meter sideways (+x) and forward (+z). */
  gx = 0;
  gz = 0;
  wheelL = 0;
  wheelR = 0;
  clock = 0;
  readonly seed: number;
  /** Body height (m), pitch and head nod (rad) and body-frame leg angles (upper, lower per leg) of the last pose. */
  bodyY = 0;
  bodyE = 0;
  nodE = 0;
  readonly legs = new Float64Array(8);
  /** Seat this frame: hip height over the ground (m), pitch and roll (rad). */
  seatY = SEAT_HIP;
  pitch = 0;
  roll = 0;
  /** Wreck: since when (s), and the side it tips to (+1 its left). */
  wreck = false;
  age = 0;
  /** The wreck has finished falling: its bones hold still. */
  settled = false;
  readonly side: number;

  constructor(id: number) {
    this.id = id;
    this.seed = hash01(id * 11 + 3);
    this.phase = hash01(id * 11 + 5);
    this.side = hash01(id * 11 + 7) < 0.5 ? 1 : -1;
    this.paint[3] = hash01(id * 11 + 9);
  }
}

export class CartPoser {
  /** Inputs of step(): x, y, z (ground point under the driver), facing, speed (m/s), stride (m), dt (s). */
  readonly input = new Float64Array(7);

  private readonly G = new Float64Array(M34);
  private readonly B0 = new Float64Array(M34);
  private readonly B = new Float64Array(M34);
  private readonly L = new Float64Array(M34);
  private readonly U = new Float64Array(M34);
  private readonly P = new Float64Array(M34);
  private readonly C = new Float64Array(M34);
  private readonly p: P3 = { x: 0, y: 0, z: 0 };

  /** Advance and pose one living cart for `model` (see input). */
  step(st: CartState, model: CartModel, map: MapData | null): void {
    const v = this.input;
    const x = v[0]!;
    const y = v[1]!;
    const z = v[2]!;
    const facing = v[3]!;
    const speed = v[4]!;
    const stride = v[5]!;
    const dt = v[6]! > 0 ? v[6]! : 0;
    const d = model.draft;
    const sf = Math.sin(facing);
    const cf = Math.cos(facing);
    const dx = x - st.x;
    const dz = z - st.z;
    let turn = 0;
    if (!st.seen || dx * dx + dz * dz > TELEPORT * TELEPORT) {
      st.seen = true;
      st.stride = stride;
      st.speed = speed;
      st.move = speed > MOVE_FROM ? 1 : 0;
      this.slope(st, map, x, z, sf, cf, 1);
    } else {
      const along = dx * sf + dz * cf;
      const dTurn = angleDiff(st.facing, facing);
      turn = dt > 0 ? dTurn / dt : 0;
      st.wheelL += (along - dTurn * TRACK) / WHEEL_R;
      st.wheelR += (along + dTurn * TRACK) / WHEEL_R;
      let ds = stride - st.stride;
      if (!(ds >= 0 && ds < MAX_STEP)) ds = 0;
      if (along < 0) ds = -ds;
      ds += Math.abs(dTurn) * TURN_ARM;
      const vv = clamp(st.speed, 0, 3);
      st.phase += ds / (d.cycle0 + d.cycle1 * vv);
      st.phase -= Math.floor(st.phase);
      this.slope(st, map, x, z, sf, cf, 1 - Math.exp(-dt * SLOPE_RATE));
    }
    st.stride = stride;
    st.x = x;
    st.y = y;
    st.z = z;
    st.facing = facing;
    st.speed += (speed - st.speed) * (1 - Math.exp(-dt * SPEED_RATE));
    const moving = speed > MOVE_FROM || Math.abs(turn) > TURN_FROM;
    st.move += ((moving ? 1 : 0) - st.move) * (1 - Math.exp(-dt * MOVE_RATE));
    st.clock += dt;
    this.pose(st, model);
  }

  /** Learn the ground slope under the cart (k: smoothing share, 1 snaps). */
  private slope(st: CartState, map: MapData | null, x: number, z: number, sf: number, cf: number, k: number): void {
    if (map === null) return;
    const back = -AXLE_Z;
    const front = surfaceAt(map, x + sf * SLOPE_AHEAD, z + cf * SLOPE_AHEAD);
    const rear = surfaceAt(map, x - sf * back, z - cf * back);
    const gz = clamp((front - rear) / (SLOPE_AHEAD + back), -SLOPE_MAX, SLOPE_MAX);
    const ax = x - sf * back;
    const az = z - cf * back;
    const left = surfaceAt(map, ax + cf * TRACK, az - sf * TRACK);
    const right = surfaceAt(map, ax - cf * TRACK, az + sf * TRACK);
    const gx = clamp((left - right) / (2 * TRACK), -SLOPE_MAX, SLOPE_MAX);
    st.gz += (gz - st.gz) * k;
    st.gx += (gx - st.gx) * k;
  }

  /** Bones of a living cart: ground tilt, rolling wheels, the walking animal. */
  private pose(st: CartState, model: CartModel): void {
    const d = model.draft;
    const out = st.bones;
    const G = this.G;
    const L = this.L;
    const B0 = this.B0;
    const B = this.B;
    const ex = -Math.atan(st.gz);
    const ez = Math.atan(st.gx);
    compose(G, 0, ex, 0, ez, 0, 0, 0);
    const move = st.move;
    const w = TAU * st.phase;
    const wv = (st.wheelL + st.wheelR) * 0.5;
    // Cart on its axle, a little rattle as the wheels turn.
    compose(L, 0, 0.006 * move * Math.sin(wv * 3), 0, 0, 0, WHEEL_R, AXLE_Z);
    mul(out, CB.Cart * M34, G, 0, L, 0);
    compose(L, 0, st.wheelL, 0, 0, TRACK, WHEEL_R, AXLE_Z);
    mul(out, CB.WheelL * M34, G, 0, L, 0);
    compose(L, 0, st.wheelR, 0, 0, -TRACK, WHEEL_R, AXLE_Z);
    mul(out, CB.WheelR * M34, G, 0, L, 0);

    // Walk: stride length and stance share by speed; the body sinks enough for the legs to reach.
    const vv = clamp(st.speed, 0, 3);
    const cycle = d.cycle0 + d.cycle1 * vv;
    const duty = clamp(d.duty0 - d.duty1 * vv, 0.45, 0.8);
    const sweep = duty * cycle;
    const legLen = Math.min(d.front.top, d.hind.top) + PIVOT_UP;
    const reach = legLen - Math.sqrt(Math.max(0, legLen * legLen - 0.25 * sweep * sweep));
    const sag = SAG + (Math.max(SAG, reach + d.bob + SAG_MARGIN) - SAG) * move;

    // Animal body: bob twice a cycle, a slight pitch, a slow breath when standing.
    const bob = -d.bob * move * Math.cos(2 * w) + 0.004 * (1 - move) * Math.sin(st.clock * 1.6 + st.seed * 6) - sag;
    const bodyE = 0.012 * move * Math.sin(2 * w + 0.6);
    st.bodyE = bodyE;
    st.bodyY = d.bodyY + bob;
    compose(B0, 0, bodyE, 0, 0, 0, st.bodyY, d.az);
    mul(B, 0, G, 0, B0, 0);
    this.copyTo(out, CB.Body, B);
    // Head nods with the steps; standing it drifts down and up.
    const nod = d.nod * move * Math.sin(2 * w + 1.2) + (1 - move) * (0.05 + 0.07 * Math.sin(st.clock * 0.45 + st.seed * 10));
    st.nodE = nod;
    compose(L, 0, nod, 0, 0, 0, d.neck[0] - d.bodyY, d.neck[1]);
    mul(out, CB.Head * M34, B, 0, L, 0);
    const swish = 0.28 * Math.sin(st.clock * 2.1 + st.seed * 7) * (0.35 + 0.65 * (1 - move));
    compose(L, 0, 0.06 * move, swish, 0, 0, d.tail[0] - d.bodyY, d.tail[1]);
    mul(out, CB.Tail * M34, B, 0, L, 0);

    // Legs: each hoof follows the walk; the chain is solved in the cart's ground frame.
    const p = this.p;
    for (let leg = 0; leg < 4; leg++) {
      const lp = legPair(d, leg);
      const front = leg < 2;
      const lx = lp.x * legSide(leg);
      apply(B0, 0, lx, lp.top + PIVOT_UP - d.bodyY, lp.z, p);
      let u = st.phase - OFF[leg]!;
      u -= Math.floor(u);
      let hz: number;
      let hy = 0;
      if (u < duty) hz = sweep * (0.5 - u / duty);
      else {
        const s = (u - duty) / (1 - duty);
        hz = sweep * (smoothstep(0, 1, s) - 0.5);
        hy = (front ? d.liftF : d.liftH) * Math.sin(Math.PI * s);
      }
      const ty = hy * move;
      const tz = d.az + lp.z + hz * move;
      const a = lp.top + PIVOT_UP - lp.knee;
      const b = lp.knee;
      const vy = ty - p.y;
      const vz = tz - p.z;
      const dist = clamp(Math.hypot(vy, vz), Math.abs(a - b) + 1e-4, a + b - 1e-4);
      const phi = Math.atan2(vz, -vy);
      const alpha = Math.acos(clamp((a * a + dist * dist - b * b) / (2 * a * dist), -1, 1));
      const tu = front ? phi + alpha : phi - alpha;
      const ky = p.y - a * Math.cos(tu);
      const kz = p.z + a * Math.sin(tu);
      const tl = Math.atan2(tz - kz, ky - ty);
      const ru = -tu - bodyE;
      const rl = tu - tl;
      st.legs[leg * 2] = ru;
      st.legs[leg * 2 + 1] = rl;
      this.leg(out, B, d, leg, ru, rl);
    }

    st.seatY = SEAT_HIP * G[5]! + 0.008 * move * Math.abs(Math.sin(wv * 2));
    st.pitch = ex;
    st.roll = ez;
  }

  /** Bones of a wreck `st.age` seconds after its driver died. */
  poseWreck(st: CartState, model: CartModel): void {
    const d = model.draft;
    const out = st.bones;
    const G = this.G;
    const L = this.L;
    const B = this.B;
    const u = smoothstep(0, 1, st.age / FALL_TIME);
    const s = st.side;
    compose(G, 0, -Math.atan(st.gz), 0, Math.atan(st.gx), 0, 0, 0);
    // The cart tips onto the side that lost its wheel.
    const C = this.C;
    compose(L, 0, 0.08 * u, 0, -s * CART_ROLL * u, s * 0.16 * u, WHEEL_R - 0.22 * u, AXLE_Z);
    mul(C, 0, G, 0, L, 0);
    this.copyTo(out, CB.Cart, C);
    const kept = s > 0 ? CB.WheelR : CB.WheelL;
    const lost = s > 0 ? CB.WheelL : CB.WheelR;
    compose(L, 0, s > 0 ? st.wheelR : st.wheelL, 0, 0, -s * TRACK, 0, 0);
    mul(out, kept * M34, C, 0, L, 0);
    compose(L, 0, (s > 0 ? st.wheelL : st.wheelR) * (1 - u), 0.5 * s * u, (s * Math.PI * u) / 2, s * (TRACK + 0.5 * u), WHEEL_R - (WHEEL_R - 0.05) * u, AXLE_Z - 0.25 * u);
    mul(out, lost * M34, G, 0, L, 0);
    // The animal falls on the same side and lies still, head down, legs stiff.
    compose(L, 0, st.bodyE * (1 - u), 0, -s * BODY_ROLL * u, s * 0.3 * u, st.bodyY + (d.lieY - st.bodyY) * u, d.az + 0.06 * u);
    mul(B, 0, G, 0, L, 0);
    this.copyTo(out, CB.Body, B);
    compose(L, 0, st.nodE + (0.4 - st.nodE) * u, 0, s * 0.3 * u, 0, d.neck[0] - d.bodyY, d.neck[1]);
    mul(out, CB.Head * M34, B, 0, L, 0);
    compose(L, 0, 0.3 * u, 0, 0, 0, d.tail[0] - d.bodyY, d.tail[1]);
    mul(out, CB.Tail * M34, B, 0, L, 0);
    for (let leg = 0; leg < 4; leg++) {
      const sp = leg < 2 ? SPLAY_F : SPLAY_H;
      const ru = st.legs[leg * 2]! + (sp[0] - st.legs[leg * 2]!) * u;
      const rl = st.legs[leg * 2 + 1]! + (sp[1] - st.legs[leg * 2 + 1]!) * u;
      this.leg(out, B, d, leg, ru, rl);
    }
    st.seatY = 0;
  }

  /** Upper and lower bones of one leg from body-frame angles (the upper turns about its pivot). */
  private leg(out: Float32Array, B: Float64Array, d: Draft, leg: number, ru: number, rl: number): void {
    const lp = legPair(d, leg);
    const L = this.L;
    const P = this.P;
    const U = this.U;
    compose(L, 0, ru, 0, 0, lp.x * legSide(leg), lp.top + PIVOT_UP - d.bodyY, lp.z);
    mul(P, 0, B, 0, L, 0);
    compose(L, 0, 0, 0, 0, 0, -PIVOT_UP, 0);
    mul(U, 0, P, 0, L, 0);
    this.copyTo(out, LEG_UPPER[leg]!, U);
    compose(L, 0, rl, 0, 0, 0, lp.knee - lp.top, 0);
    mul(out, LEG_LOWER[leg]! * M34, U, 0, L, 0);
  }

  private copyTo(out: Float32Array, bone: number, m: Float64Array): void {
    const o = bone * M34;
    for (let i = 0; i < M34; i++) out[o + i] = m[i]!;
  }
}
