// Guard animal posing (play-test round 5): a cheap procedural gait (a four-beat walk blending into a
// bounding gallop, driven by the distance run so paws do not slide much), idle breathing, looks and
// tail wags, the bite (crouch, lunge, the jaw snapping shut as the sim's blow lands, a lion's paw
// swipe), a flinch when hit, a roll onto the side when knocked down, and the fall when it dies. Bones
// are written as model-space 3x4 matrices for RigidBatch. Render only: the sim never sees this.

import { clamp, smoothstep } from '../../../core/math';
import { hash01 } from '../../../core/rng';
import { SWING_DUR, SWING_HIT } from '../../../sim/combat/constants';
import type { V3 } from '../visuals/shapes';
import { compose, M34, mul } from '../mount/mat34';
import { BB, BEAST_BONES, beastJoints, LEGS, type BeastSpec } from './beastRig';

/** Per-animal render state, keyed by soldier id. */
export class BeastState {
  readonly id: number;
  readonly bones = new Float32Array(BEAST_BONES * M34);
  /** Paint texels: player rgb and variation, coat rgb, points rgb (linear). */
  readonly paint = new Float32Array(12);
  frame = -1;
  /** Species batch index. */
  kind = -1;
  readonly scale: number;
  readonly seed: number;
  stride = Number.NaN;
  phase: number;
  speed = 0;
  clock = 0;
  /** Lion swipes with its left (+1) or right (-1) paw. */
  readonly paw: number;
  reach = 0.2;
  maulStart = -1;

  // Knockdown and death.
  down = 0;
  dead = false;
  age = 0;
  /** Side it falls to: +1 its left, -1 its right. */
  side: number;
  /** Root of the corpse. */
  x = 0;
  y = 0;
  z = 0;
  facing = 0;
  settled = false;

  constructor(id: number) {
    this.id = id;
    this.scale = 0.95 + 0.1 * hash01(id * 7 + 1);
    this.seed = hash01(id * 7 + 2);
    this.phase = hash01(id * 7 + 3);
    this.paw = hash01(id * 7 + 4) < 0.5 ? 1 : -1;
    this.side = hash01(id * 7 + 5) < 0.5 ? 1 : -1;
    this.paint[3] = hash01(id * 7 + 6);
  }
}

/** What a frame's pose is built from. */
export interface BeastInput {
  speed: number;
  stride: number;
  dt: number;
  /** Ground pitch under the body (rad, nose down positive). */
  slope: number;
  /** Seconds into a bite (swing), or -1. */
  bite: number;
  /** Seconds into a flinch (hit or block), or -1. */
  flinch: number;
  /** Lying on its side 0 to 1 (knockdown). */
  down: number;
  /** Extra metres to cover in a lion's pounce. Dogs only bite. */
  pounce?: number;
  /** The swing killed its target, so the lion shakes it on landing. */
  maul?: boolean;
}

const WALK_OFF: readonly number[] = [0, 0.5, 0.75, 0.25];
const RUN_OFF: readonly number[] = [0, 0.1, 0.55, 0.65];

/** Poses beasts of one species into their state's bone matrices. */
export class BeastPoser {
  private readonly spec: BeastSpec;
  private readonly joints: V3[];
  /** Scratch: the body matrix, a local matrix and a leg's upper matrix. */
  private readonly body = new Float64Array(M34);
  private readonly local = new Float64Array(M34);
  private readonly upper = new Float64Array(M34);
  private readonly out = new Float64Array(M34);

  constructor(spec: BeastSpec) {
    this.spec = spec;
    this.joints = beastJoints(spec);
  }

  /** A living animal's pose for this frame. */
  pose(st: BeastState, v: BeastInput): void {
    const s = this.spec;
    const dt = v.dt;
    st.clock += dt;
    st.speed += (v.speed - st.speed) * (1 - Math.exp(-dt * 8));
    const k = st.scale;
    const sp = st.speed / k;
    const gallop = smoothstep(2.4, 4.6, sp);
    const move = smoothstep(0.08, 0.6, sp);
    const cycle = s.walkCycle + (s.runCycle - s.walkCycle) * gallop;
    if (!Number.isNaN(st.stride)) {
      const d = v.stride - st.stride;
      if (d > 0 && d < 5) st.phase = (st.phase + d / (cycle * k)) % 1;
    }
    st.stride = v.stride;
    const ph = st.phase * Math.PI * 2;

    // Body: bob and rock with the gait, breathe at rest, follow the slope.
    let bob = move * ((1 - gallop) * 0.012 * Math.cos(ph * 2) + gallop * 0.04 * Math.cos(ph)) + 0.004 * Math.sin(st.clock * 2.2) * (1 - move);
    let pitch = v.slope + gallop * move * 0.09 * Math.sin(ph + 0.6);
    let lunge = 0;
    let headPitch = -pitch * 0.6 + gallop * move * 0.18;
    let headYaw = (1 - move) * 0.35 * Math.sin(st.clock * 0.35 + st.seed * 6) * smoothstep(0.3, 0.7, Math.sin(st.clock * 0.13 + st.seed * 9) * 0.5 + 0.5);
    let jaw = 0.04 + 0.05 * gallop * move;
    let roll = 0;

    let coil = 0, leap = 0, grab = 0, shake = 0;
    if (v.bite >= 0 && v.bite < SWING_DUR && v.pounce !== undefined) {
      // Coil low on bent legs, spring up with both paws forward and close on the sim's hit frame.
      const t = v.bite;
      coil = smoothstep(0, 0.13, t) * (1 - smoothstep(0.13, 0.22, t));
      const flight = clamp((t - 0.14) / 0.38, 0, 1);
      leap = 4 * flight * (1 - flight);
      grab = smoothstep(0.17, 0.34, t) * (1 - smoothstep(SWING_HIT, 0.6, t));
      const land = smoothstep(SWING_HIT, 0.54, t) * (1 - smoothstep(0.54, SWING_DUR, t));
      // On the opening charge the sim carries the body forward. Pull back early on a close target.
      const strike = smoothstep(0, v.pounce < 0 ? 0.18 : SWING_HIT, t) * (1 - smoothstep(SWING_HIT, SWING_DUR, t));
      shake = v.maul ? st.paw * land * Math.sin((t - SWING_HIT) * 33) : 0;
      lunge = v.pounce * strike - 0.22 * coil - (v.maul ? 0.16 * land : 0);
      bob += 0.37 * leap - 0.12 * coil - 0.09 * land;
      pitch += (0.98 * flight - 0.7) * leap + 0.1 * land;
      headPitch += 0.18 * leap + (v.maul ? 0.62 : 0.18) * land;
      headYaw = headYaw * (1 - Math.max(coil, leap, grab, land)) + 0.62 * shake;
      jaw = 0.74 * smoothstep(0.12, 0.33, t) * (1 - smoothstep(0.39, SWING_HIT, t));
      roll += 0.14 * shake;
      coil += 0.85 * land;
    } else if (v.bite >= 0 && v.bite < SWING_DUR) {
      const t = v.bite;
      const wind = smoothstep(0, 0.3, t) * (1 - smoothstep(0.3, 0.42, t));
      const strike = smoothstep(0.3, SWING_HIT, t) * (1 - smoothstep(0.55, SWING_DUR, t));
      bob -= 0.04 * k * wind;
      pitch += 0.06 * wind - 0.1 * strike;
      lunge = 0.16 * k * strike - 0.05 * k * wind;
      headPitch += -0.35 * wind + 0.4 * strike;
      headYaw *= 1 - Math.max(wind, strike);
      jaw = Math.max(jaw, 0.55 * smoothstep(0.1, 0.38, t) * (1 - smoothstep(0.4, SWING_HIT + 0.03, t)));
    }
    if (v.flinch >= 0 && v.flinch < 0.3) {
      const f = Math.sin((v.flinch / 0.3) * Math.PI);
      pitch -= 0.08 * f;
      lunge -= 0.06 * k * f;
      headPitch -= 0.2 * f;
    }
    // Knocked down: on the side, legs loose.
    const down = v.down;
    if (down > 0) {
      roll = st.side * (Math.PI / 2) * down;
      bob = bob * (1 - down) - (s.bodyY - s.width * 0.55) * down;
    }

    this.writeBody(st, pitch, roll, bob, lunge);
    this.writeHead(st, headPitch, headYaw, jaw);
    // Tail: dogs wag at rest, lions swish; all stream out behind at a run.
    const wag = (1 - move * 0.7) * Math.sin(st.clock * (s.width > 0.4 ? 1.6 : 7) + st.seed * 4) * (s.width > 0.4 ? 0.3 : 0.4);
    this.child(st, BB.Body, BB.Tail, -0.25 * gallop * move + 0.46 * leap, wag - 0.42 * shake, 0);

    // Legs.
    const amp = move * (0.3 + 0.42 * gallop);
    for (let leg = 0; leg < LEGS; leg++) {
      const off = WALK_OFF[leg]! + (RUN_OFF[leg]! - WALK_OFF[leg]!) * gallop;
      const t = ph + off * Math.PI * 2;
      const lift = Math.max(0, Math.cos(t)) * move;
      const front = leg < 2;
      let up = -amp * Math.sin(t);
      let lo = front ? (0.55 + 0.6 * gallop) * lift : -(0.45 + 0.5 * gallop) * lift;
      if (coil || leap || grab) {
        const gait = 1 - Math.max(coil, leap, grab);
        const lead = (leg === 0) === (st.paw > 0);
        up = up * gait + (front ? 0.48 * coil - (lead ? 1.62 : 1.36) * grab : -0.54 * coil + 0.86 * leap);
        lo = lo * gait + (front ? -1.24 * coil + 0.24 * grab : 1.12 * coil - 0.28 * leap);
      }
      if (down > 0) {
        up = up * (1 - down) + down * (front ? -0.35 : 0.3) * (leg % 2 === 0 ? 1 : 0.6);
        lo = lo * (1 - down) + down * (front ? 0.2 : -0.25);
      }
      this.leg(st, 4 + leg * 2, up, lo);
    }
  }

  /** A dead animal's fall onto its side over 0.5 s, then still. */
  poseDead(st: BeastState, dt: number): void {
    const s = this.spec;
    st.age += dt;
    const e = smoothstep(0, 0.5, st.age);
    const roll = st.side * (Math.PI / 2) * e;
    const bob = -(s.bodyY - s.width * 0.55) * e;
    this.writeBody(st, 0.05 * e, roll, bob, 0);
    this.writeHead(st, 0.35 * e, 0.2 * st.side * e, 0.25 * e);
    this.child(st, BB.Body, BB.Tail, 0.4 * e, 0.3 * e, 0);
    for (let leg = 0; leg < LEGS; leg++) {
      const front = leg < 2;
      this.leg(st, 4 + leg * 2, e * (front ? -0.45 : 0.4) * (leg % 2 === 0 ? 1 : 0.5), e * (front ? 0.3 : -0.3));
    }
    if (e >= 1) st.settled = true;
  }

  private writeBody(st: BeastState, pitch: number, roll: number, bob: number, lunge: number): void {
    const j = this.joints[BB.Body]!;
    compose(this.body, 0, pitch, 0, roll, j[0], j[1] + bob, j[2] + lunge);
    st.bones.set(this.body, BB.Body * M34);
  }

  private writeHead(st: BeastState, pitch: number, yaw: number, jaw: number): void {
    this.child(st, BB.Body, BB.Head, clamp(pitch, -0.8, 0.9), yaw, 0);
    this.child(st, BB.Head, BB.Jaw, jaw, 0, 0);
  }

  /** bones[bone] = bones[parent] x (rest offset, rotation). */
  private child(st: BeastState, parent: number, bone: number, ex: number, ey: number, ez: number): void {
    const jp = this.joints[parent]!;
    const jb = this.joints[bone]!;
    compose(this.local, 0, ex, ey, ez, jb[0] - jp[0], jb[1] - jp[1], jb[2] - jp[2]);
    const b = st.bones;
    for (let i = 0; i < M34; i++) this.upper[i] = b[parent * M34 + i]!;
    mul(this.out, 0, this.upper, 0, this.local, 0);
    b.set(this.out, bone * M34);
  }

  /** A leg's upper bone (swing `up`) and lower bone (bend `lo`), both about x. */
  private leg(st: BeastState, upper: number, up: number, lo: number): void {
    this.child(st, BB.Body, upper, up, 0, 0);
    this.child(st, upper, upper + 1, lo, 0, 0);
  }
}
