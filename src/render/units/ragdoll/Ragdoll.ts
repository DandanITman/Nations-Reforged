// Verlet ragdoll for deaths and knockdowns (docs/TECH.md sections 15.1 and 15.8). Render only: the
// sim has already decided the outcome. Joints are points, bones are distance constraints, a few
// soft ranges and hinge checks keep the body plausible (light angle limits), the ground comes from
// surfaceAt with friction, and the body sleeps once it settles. Bone matrices for drawing are
// rebuilt from the points each frame, keeping each bone's twist at the moment of death.

import { surfaceAt } from '../../../sim/map/heightfield';
import type { MapData } from '../../../sim/map/types';
import { Bone, BONE_COUNT, GRIP, MAT_SIZE } from '../rig';

/** Points of the ragdoll. */
export const RP = {
  Pelvis: 0,
  Neck: 1,
  Head: 2,
  ShoulderL: 3,
  ElbowL: 4,
  HandL: 5,
  ShoulderR: 6,
  ElbowR: 7,
  HandR: 8,
  HipL: 9,
  KneeL: 10,
  AnkleL: 11,
  HipR: 12,
  KneeR: 13,
  AnkleR: 14,
  /** Tips of long items in the right and left hands (spears, bows), so they lie on the ground. */
  TipR: 15,
  TipL: 16,
} as const;
const N = 17;

/** Ground contact radius (m) and inverse mass of each point. */
const RADIUS = [0.11, 0.1, 0.11, 0.07, 0.05, 0.045, 0.07, 0.05, 0.045, 0.08, 0.06, 0.06, 0.08, 0.06, 0.06, 0.02, 0.02];
const INV_MASS = [0.5, 0.8, 1.2, 1, 1.5, 2, 1, 1.5, 2, 0.8, 1.2, 1.5, 0.8, 1.2, 1.5, 3, 3];

/** Constraint kinds: rigid (initial length), range (ratio of the initial length), minimum (absolute). */
const RIGID = 0;
const RANGE = 1;
const MIN = 2;
/** [a, b, kind, lo, hi]. Tip constraints come last (skipped when the hand holds nothing long). */
const LINKS: readonly (readonly [number, number, number, number, number])[] = [
  [0, 1, RIGID, 1, 1],
  [1, 2, RIGID, 1, 1],
  [1, 3, RIGID, 1, 1],
  [1, 6, RIGID, 1, 1],
  [3, 6, RIGID, 1, 1],
  [0, 3, RIGID, 1, 1],
  [0, 6, RIGID, 1, 1],
  [0, 9, RIGID, 1, 1],
  [0, 12, RIGID, 1, 1],
  [9, 12, RIGID, 1, 1],
  [3, 4, RIGID, 1, 1],
  [4, 5, RIGID, 1, 1],
  [6, 7, RIGID, 1, 1],
  [7, 8, RIGID, 1, 1],
  [9, 10, RIGID, 1, 1],
  [10, 11, RIGID, 1, 1],
  [12, 13, RIGID, 1, 1],
  [13, 14, RIGID, 1, 1],
  // Waist: bend and twist a little between chest and hips.
  [1, 9, RANGE, 0.9, 1.05],
  [1, 12, RANGE, 0.9, 1.05],
  [3, 9, RANGE, 0.85, 1.08],
  [6, 12, RANGE, 0.85, 1.08],
  // Neck: the head nods and tilts within limits.
  [2, 3, RANGE, 0.85, 1.1],
  [2, 6, RANGE, 0.85, 1.1],
  // Folds: a knee or elbow never closes completely, knees and feet never pass through each other.
  [9, 11, MIN, 0.3, 0],
  [12, 14, MIN, 0.3, 0],
  [3, 5, MIN, 0.14, 0],
  [6, 8, MIN, 0.14, 0],
  [10, 13, MIN, 0.12, 0],
  [11, 14, MIN, 0.1, 0],
  [4, 9, MIN, 0.1, 0],
  [7, 12, MIN, 0.1, 0],
  // Item tips, rigid with the forearm.
  [8, 15, RIGID, 1, 1],
  [7, 15, RIGID, 1, 1],
  [5, 16, RIGID, 1, 1],
  [4, 16, RIGID, 1, 1],
];
const TIP_LINKS = 4;
const L = LINKS.length;
/** The table flattened for the solver loop. */
const LA = Int32Array.from(LINKS, (l) => l[0] * 3);
const LB = Int32Array.from(LINKS, (l) => l[1] * 3);
// A Kirikomi casualty breaks into two articulated pieces. The spine keeps point 0 as
// its base. The belt follows the hip pair on the lower piece instead.
const lower = (p: number): boolean => p >= RP.HipL && p <= RP.AnkleR;
const JOINS_WAIST = Uint8Array.from(LINKS, ([a, b]) => Number(lower(a) !== lower(b)));
const LKIND = Uint8Array.from(LINKS, (l) => l[2]);
const LLO = Float64Array.from(LINKS, (l) => l[3]);
const LHI = Float64Array.from(LINKS, (l) => l[4]);
const WA = Float64Array.from(LINKS, (l) => INV_MASS[l[0]]! / (INV_MASS[l[0]]! + INV_MASS[l[1]]!));
const WB = Float64Array.from(LINKS, (l) => INV_MASS[l[1]]! / (INV_MASS[l[0]]! + INV_MASS[l[1]]!));

/** Physics step (s), constraint passes per step and the most steps per frame. */
export const RAG_STEP = 1 / 60;
const PASSES = 6;
const GRAVITY = 13;
/** Velocity kept per step in the air, and the share of sliding speed kept on the ground. */
const DAMP = 0.996;
const SLIDE = 0.35;
/** Settle: per-step movement (m) under which a step counts as still, steps to sleep, minimum age (s). */
const STILL = 0.0012;
const STILL_STEPS = 30;
const MIN_AGE = 0.8;
/** A ragdoll sleeps after this long (s) whatever it does. */
const MAX_AGE = 8;
/** Ankle point in shin space and the head top in head space. */
const ANKLE: readonly [number, number, number] = [0, -0.43, 0.03];
const HEAD_TOP: readonly [number, number, number] = [0, 0.3, 0];
const WAIST = 0.07;
/** Pushes go past 1 for bodies thrown by heavy shot (play-test round 8); this is the most. */
export const PUSH_MAX = 2.1;

/**
 * The push a death of `cause` with the sim's `force` (0 to 1) gives the ragdoll (play-test round 8):
 * round shot throws a man off his feet along its flight, a siege stone nearly as hard, canister hurls
 * him back from the gun. Other causes keep the sim's force. Play-test round 12: round shot throws a man
 * about 2 m up and 6 to 8 m along (a push of 2), so it reads from the battle view.
 */
export function deathPush(cause: string, force: number): number {
  const k = cause === 'roundshot' ? 2 : cause === 'canister' ? 1.4 : cause === 'stone' ? 1.35 : 1;
  return Math.min(PUSH_MAX, force * k);
}

export class Ragdoll {
  /** Point positions and previous positions (world, m). */
  readonly x = new Float64Array(N * 3);
  readonly p = new Float64Array(N * 3);
  private readonly rest = new Float64Array(L);
  private readonly ground = new Float64Array(N);
  /** Per bone: derived rotation at the start, transposed and times the true rotation (twist kept). */
  private readonly corr = new Float64Array(BONE_COUNT * 9);
  /** Last hinge x axes of the left arm, right arm, left leg and right leg. */
  private readonly hinge = new Float64Array(12);
  /** Item tips in forearm bone space. */
  private readonly tipR = new Float64Array(3);
  private readonly tipL = new Float64Array(3);
  private hasTipR = false;
  private hasTipL = false;
  private readonly rot = new Float64Array(BONE_COUNT * 9);
  private readonly org = new Float64Array(BONE_COUNT * 3);
  /** Height scale of the soldier, and the anchor bones are written relative to. */
  k = 1;
  ax = 0;
  ay = 0;
  az = 0;
  /** Simulating (false once settled). */
  awake = true;
  /** Seconds simulated, and steps in a row without movement. */
  age = 0;
  private still = 0;
  private split = false;
  /** Sim time it starts to move (a blow still landing), and hit-stop frames after that. */
  wakeAt = 0;
  hold = 0;
  /** Pool bookkeeping. */
  inUse = false;

  /**
   * Start from a posed soldier: `bones` are his model-space bone matrices, drawn at root (x, y, z)
   * with facing cos/sin and height scale k. (vx, vz) is his ground velocity, (dirX, dirZ) and force
   * (0 to 1, up to PUSH_MAX for heavy shot) the push; `side` (-1 or 1) picks which way a shove twists
   * the body. Item tips are in forearm bone space, or null.
   */
  init(
    bones: Float32Array,
    rx: number,
    ry: number,
    rz: number,
    cos: number,
    sin: number,
    k: number,
    tipR: readonly [number, number, number] | null,
    tipL: readonly [number, number, number] | null,
    map: MapData,
  ): void {
    this.k = k;
    this.awake = true;
    this.age = 0;
    this.split = false;
    this.still = 0;
    this.hold = 0;
    this.hasTipR = tipR !== null;
    this.hasTipL = tipL !== null;
    if (tipR) this.tipR.set(tipR);
    if (tipL) this.tipL.set(tipL);
    const put = (i: number, b: number, q: readonly [number, number, number] | Float64Array | null): void => {
      const o = b * MAT_SIZE;
      let mx = bones[o + 3]!;
      let my = bones[o + 7]!;
      let mz = bones[o + 11]!;
      if (q !== null) {
        mx += bones[o]! * q[0]! + bones[o + 1]! * q[1]! + bones[o + 2]! * q[2]!;
        my += bones[o + 4]! * q[0]! + bones[o + 5]! * q[1]! + bones[o + 6]! * q[2]!;
        mz += bones[o + 8]! * q[0]! + bones[o + 9]! * q[1]! + bones[o + 10]! * q[2]!;
      }
      const j = i * 3;
      this.x[j] = rx + (cos * mx + sin * mz) * k;
      this.x[j + 1] = ry + my * k;
      this.x[j + 2] = rz + (cos * mz - sin * mx) * k;
    };
    put(RP.Pelvis, Bone.Pelvis, null);
    put(RP.Neck, Bone.Head, null);
    put(RP.Head, Bone.Head, HEAD_TOP);
    put(RP.ShoulderL, Bone.UpperArmL, null);
    put(RP.ElbowL, Bone.ForearmL, null);
    put(RP.HandL, Bone.ForearmL, GRIP);
    put(RP.ShoulderR, Bone.UpperArmR, null);
    put(RP.ElbowR, Bone.ForearmR, null);
    put(RP.HandR, Bone.ForearmR, GRIP);
    put(RP.HipL, Bone.ThighL, null);
    put(RP.KneeL, Bone.ShinL, null);
    put(RP.AnkleL, Bone.ShinL, ANKLE);
    put(RP.HipR, Bone.ThighR, null);
    put(RP.KneeR, Bone.ShinR, null);
    put(RP.AnkleR, Bone.ShinR, ANKLE);
    put(RP.TipR, Bone.ForearmR, tipR ? this.tipR : GRIP);
    put(RP.TipL, Bone.ForearmL, tipL ? this.tipL : GRIP);
    this.p.set(this.x);
    const x = this.x;
    for (let c = 0; c < L; c++) {
      const a = LINKS[c]![0] * 3;
      const b = LINKS[c]![1] * 3;
      this.rest[c] = Math.hypot(x[b]! - x[a]!, x[b + 1]! - x[a + 1]!, x[b + 2]! - x[a + 2]!);
    }
    // Anchor: under the pelvis on the ground.
    this.ax = x[0]!;
    this.az = x[2]!;
    this.ay = surfaceAt(map, this.ax, this.az);

    // True bone rotations in world space (yaw times model rotation), and the hinge axes they start with.
    const rot = this.rot;
    for (let b = 0; b < BONE_COUNT; b++) {
      const o = b * MAT_SIZE;
      const r = b * 9;
      for (let c = 0; c < 3; c++) {
        const m0 = bones[o + c]!;
        const m1 = bones[o + 4 + c]!;
        const m2 = bones[o + 8 + c]!;
        rot[r + c] = cos * m0 + sin * m2;
        rot[r + 3 + c] = m1;
        rot[r + 6 + c] = cos * m2 - sin * m0;
      }
    }
    const seed = (h: number, b: number): void => {
      this.hinge[h * 3] = rot[b * 9]!;
      this.hinge[h * 3 + 1] = rot[b * 9 + 3]!;
      this.hinge[h * 3 + 2] = rot[b * 9 + 6]!;
    };
    seed(0, Bone.UpperArmL);
    seed(1, Bone.UpperArmR);
    seed(2, Bone.ThighL);
    seed(3, Bone.ThighR);
    // Corrections: derived^T x true, so the first frame matches the pose exactly.
    const tru = this.corr;
    tru.set(rot);
    this.derive();
    for (let b = 0; b < BONE_COUNT; b++) {
      const r = b * 9;
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          // (D^T T)_ij = sum_k D_ki T_kj
          let s = 0;
          for (let q = 0; q < 3; q++) s += rot[r + q * 3 + i]! * tru[r + q * 3 + j]!;
          tmp9[i * 3 + j] = s;
        }
      }
      for (let i = 0; i < 9; i++) tru[r + i] = tmp9[i]!;
    }
  }

  /** Add a velocity change to every point (m/s), weighted per body part: the upper body takes the most. */
  push(dirX: number, dirZ: number, force: number, fwdX: number, fwdZ: number, side: number, mounted: boolean, kirikomi = false): void {
    let l = Math.hypot(dirX, dirZ);
    if (l < 1e-6) {
      dirX = -fwdX;
      dirZ = -fwdZ;
      l = Math.hypot(dirX, dirZ) || 1;
    }
    dirX /= l;
    dirZ /= l;
    const f = force < 0 ? 0 : force > PUSH_MAX ? PUSH_MAX : force;
    const h = RAG_STEP;
    const add = (i: number, vx: number, vy: number, vz: number): void => {
      const j = i * 3;
      this.p[j] = this.p[j]! - vx * h;
      this.p[j + 1] = this.p[j + 1]! - vy * h;
      this.p[j + 2] = this.p[j + 2]! - vz * h;
    };
    const up = f > 0.45 ? (f - 0.45) * 4.5 : 0;
    const upper = 1.1 + 4 * f;
    const arms = 0.8 + 3 * f;
    const hips = 0.5 + 2.2 * f;
    const legs = 0.15 + 0.8 * f;
    // Sideways twist: one shoulder is shoved harder than the other.
    const sx = -dirZ * side * 0.5 * (0.4 + f);
    const sz = dirX * side * 0.5 * (0.4 + f);
    add(RP.Neck, dirX * upper, up, dirZ * upper);
    add(RP.Head, dirX * (upper + 0.6), up, dirZ * (upper + 0.6));
    add(RP.ShoulderL, dirX * upper + sx, up, dirZ * upper + sz);
    add(RP.ShoulderR, dirX * upper - sx, up, dirZ * upper - sz);
    for (let i: number = RP.ElbowL; i <= RP.HandR; i++) if (i !== RP.ShoulderR) add(i, dirX * arms, up * 0.8, dirZ * arms);
    add(RP.TipL, dirX * arms, up * 0.8, dirZ * arms);
    add(RP.TipR, dirX * arms, up * 0.8, dirZ * arms);
    add(RP.Pelvis, dirX * hips, up * 0.7 - 0.3, dirZ * hips);
    add(RP.HipL, dirX * hips, up * 0.7 - 0.3, dirZ * hips);
    add(RP.HipR, dirX * hips, up * 0.7 - 0.3, dirZ * hips);
    // Knees buckle forward, so the body folds instead of falling like a plank.
    add(RP.KneeL, dirX * legs + fwdX * 0.7, up * 0.4 - 0.4, dirZ * legs + fwdZ * 0.7);
    add(RP.KneeR, dirX * legs + fwdX * 0.6, up * 0.4 - 0.4, dirZ * legs + fwdZ * 0.6);
    add(RP.AnkleL, dirX * legs * 0.5, up * 0.3, dirZ * legs * 0.5);
    add(RP.AnkleR, dirX * legs * 0.5, up * 0.3, dirZ * legs * 0.5);
    if (mounted) {
      // Thrown from the saddle: up and off to one side.
      const ox = -fwdZ * side * 1.4;
      const oz = fwdX * side * 1.4;
      for (let i = 0; i < N; i++) add(i, ox, 1.2, oz);
    }
    if (kirikomi) {
      this.split = true;
      for (let i = 0; i < N; i++) {
        const lateral = side * (lower(i) ? -0.8 : 1.8);
        add(i, -dirZ * lateral, lower(i) ? -0.4 : 1.2, dirX * lateral);
      }
    }
    this.awake = true;
    this.still = 0;
  }

  /** Give every point a velocity (m/s), e.g. the soldier's own run. */
  carry(vx: number, vy: number, vz: number): void {
    const h = RAG_STEP;
    for (let i = 0; i < N; i++) {
      const j = i * 3;
      this.p[j] = this.p[j]! - vx * h;
      this.p[j + 1] = this.p[j + 1]! - vy * h;
      this.p[j + 2] = this.p[j + 2]! - vz * h;
    }
  }

  /** One physics step. */
  step(map: MapData): void {
    const x = this.x;
    const p = this.p;
    const h2 = RAG_STEP * RAG_STEP;
    let moved = 0;
    for (let i = 0; i < N; i++) {
      const j = i * 3;
      const vx = (x[j]! - p[j]!) * DAMP;
      const vy = (x[j + 1]! - p[j + 1]!) * DAMP;
      const vz = (x[j + 2]! - p[j + 2]!) * DAMP;
      p[j] = x[j]!;
      p[j + 1] = x[j + 1]!;
      p[j + 2] = x[j + 2]!;
      x[j] = x[j]! + vx;
      x[j + 1] = x[j + 1]! + vy - GRAVITY * h2;
      x[j + 2] = x[j + 2]! + vz;
      this.ground[i] = surfaceAt(map, x[j]!, x[j + 2]!) + RADIUS[i]!;
    }
    const links = this.hasTipR || this.hasTipL ? L : L - TIP_LINKS;
    const tipR = this.hasTipR;
    const tipL = this.hasTipL;
    const rest = this.rest;
    const k = this.k;
    const ground = this.ground;
    for (let pass = 0; pass < PASSES; pass++) {
      for (let c = 0; c < links; c++) {
        if (this.split && JOINS_WAIST[c]) continue;
        const ja = LA[c]!;
        const jb = LB[c]!;
        if ((jb === RP.TipR * 3 && !tipR) || (jb === RP.TipL * 3 && !tipL)) continue;
        const dx = x[jb]! - x[ja]!;
        const dy = x[jb + 1]! - x[ja + 1]!;
        const dz = x[jb + 2]! - x[ja + 2]!;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 1e-18) continue;
        const d = Math.sqrt(d2);
        const r = rest[c]!;
        const kind = LKIND[c]!;
        let target = d;
        if (kind === RIGID) target = r;
        else if (kind === RANGE) {
          const lo = r * LLO[c]!;
          const hi = r * LHI[c]!;
          target = d < lo ? lo : d > hi ? hi : d;
        } else if (d < LLO[c]! * k) target = LLO[c]! * k;
        if (target === d) continue;
        const s = (d - target) / d;
        const sa = s * WA[c]!;
        const sb = s * WB[c]!;
        x[ja] = x[ja]! + dx * sa;
        x[ja + 1] = x[ja + 1]! + dy * sa;
        x[ja + 2] = x[ja + 2]! + dz * sa;
        x[jb] = x[jb]! - dx * sb;
        x[jb + 1] = x[jb + 1]! - dy * sb;
        x[jb + 2] = x[jb + 2]! - dz * sb;
      }
      // Hinge limits every other pass: cheap enough, and the bones settle them in between.
      if (pass & 1) this.hinges();
      for (let i = 0; i < N; i++) {
        const j = i * 3 + 1;
        if (x[j]! < ground[i]!) x[j] = ground[i]!;
      }
    }
    // An empty hand's tip point rides on the hand.
    if (!this.hasTipR) this.pin(RP.TipR, RP.HandR);
    if (!this.hasTipL) this.pin(RP.TipL, RP.HandL);
    // Ground friction, and no bounce.
    for (let i = 0; i < N; i++) {
      const j = i * 3;
      if (x[j + 1]! <= this.ground[i]! + 0.002) {
        p[j] = x[j]! - (x[j]! - p[j]!) * SLIDE;
        p[j + 2] = x[j + 2]! - (x[j + 2]! - p[j + 2]!) * SLIDE;
        if (p[j + 1]! < x[j + 1]!) p[j + 1] = x[j + 1]!;
      }
      const mx = x[j]! - p[j]!;
      const my = x[j + 1]! - p[j + 1]!;
      const mz = x[j + 2]! - p[j + 2]!;
      const m2 = mx * mx + my * my + mz * mz;
      if (m2 > moved) moved = m2;
    }
    this.age += RAG_STEP;
    this.still = moved < STILL * STILL ? this.still + 1 : 0;
    if ((this.still >= STILL_STEPS && this.age > MIN_AGE) || this.age > MAX_AGE) this.awake = false;
  }

  private pin(i: number, to: number): void {
    for (let c = 0; c < 3; c++) {
      this.x[i * 3 + c] = this.x[to * 3 + c]!;
      this.p[i * 3 + c] = this.p[to * 3 + c]!;
    }
  }

  /** Knees and elbows bend one way only: a joint bent backward is pushed back toward straight. */
  private hinges(): void {
    const x = this.x;
    // Pelvis left axis and chest left axis (from the hip and shoulder points).
    for (let side = 0; side < 4; side++) {
      const leg = side >= 2;
      const a = leg ? (side === 2 ? RP.HipL : RP.HipR) : side === 0 ? RP.ShoulderL : RP.ShoulderR;
      const ja = a * 3;
      const jb = (a + 1) * 3;
      const jc = (a + 2) * 3;
      const ux = x[jb]! - x[ja]!;
      const uy = x[jb + 1]! - x[ja + 1]!;
      const uz = x[jb + 2]! - x[ja + 2]!;
      const fx = x[jc]! - x[jb]!;
      const fy = x[jc + 1]! - x[jb + 1]!;
      const fz = x[jc + 2]! - x[jb + 2]!;
      // Bend normal: legs u x f, arms f x u, should agree with the joint's last hinge axis.
      let nx = uy * fz - uz * fy;
      let ny = uz * fx - ux * fz;
      let nz = ux * fy - uy * fx;
      if (!leg) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const h = side * 3;
      const dot = nx * this.hinge[h]! + ny * this.hinge[h + 1]! + nz * this.hinge[h + 2]!;
      if (dot >= 0) continue;
      // Bent the wrong way: move the middle joint halfway toward the straight line.
      const ul = Math.hypot(ux, uy, uz);
      const fl = Math.hypot(fx, fy, fz);
      const t = ul / (ul + fl);
      const mx = x[ja]! + (x[jc]! - x[ja]!) * t;
      const my = x[ja + 1]! + (x[jc + 1]! - x[ja + 1]!) * t;
      const mz = x[ja + 2]! + (x[jc + 2]! - x[ja + 2]!) * t;
      x[jb] = x[jb]! + (mx - x[jb]!) * 0.5;
      x[jb + 1] = x[jb + 1]! + (my - x[jb + 1]!) * 0.5;
      x[jb + 2] = x[jb + 2]! + (mz - x[jb + 2]!) * 0.5;
    }
  }

  /** Rebuild world rotations (`rot`, before corrections) and bone origins (`org`) from the points. */
  private derive(): void {
    const x = this.x;
    const k = this.k;
    // Spine and the pelvis and chest left axes.
    const sp = axis(x, RP.Pelvis, RP.Neck, A0);
    if (this.split) {
      // After separation, derive the pelvis from hips and thighs independently of the spine.
      const left = axis(x, RP.HipR, RP.HipL, A1);
      for (let j = 0; j < 3; j++) {
        A3[j] = x[RP.HipL * 3 + j]! + x[RP.HipR * 3 + j]!
          - x[RP.KneeL * 3 + j]! - x[RP.KneeR * 3 + j]!;
      }
      const up = ortho(A3, left, A3);
      frame(this.rot, Bone.Pelvis, left, up);
      for (let j = 0; j < 3; j++) {
        this.org[j] = (x[RP.HipL * 3 + j]! + x[RP.HipR * 3 + j]!) * 0.5 + up[j]! * 0.03 * k;
      }
    } else {
      frame(this.rot, Bone.Pelvis, sideAxis(x, RP.HipR, RP.HipL, sp, A1), sp);
      setOrg(this.org, Bone.Pelvis, x[0]!, x[1]!, x[2]!);
    }
    frame(this.rot, Bone.Torso, sideAxis(x, RP.ShoulderR, RP.ShoulderL, sp, A2), sp);
    setOrg(this.org, Bone.Torso, x[0]! + sp[0]! * WAIST * k, x[1]! + sp[1]! * WAIST * k, x[2]! + sp[2]! * WAIST * k);
    const hy = axis(x, RP.Neck, RP.Head, A3);
    frame(this.rot, Bone.Head, ortho(A2, hy, A4), hy);
    setOrg(this.org, Bone.Head, x[3]!, x[4]!, x[5]!);
    this.limb(0, RP.ShoulderL, Bone.UpperArmL, false, this.hasTipL ? this.tipL : null, RP.TipL);
    this.limb(1, RP.ShoulderR, Bone.UpperArmR, false, this.hasTipR ? this.tipR : null, RP.TipR);
    this.limb(2, RP.HipL, Bone.ThighL, true, null, -1);
    this.limb(3, RP.HipR, Bone.ThighR, true, null, -1);
  }

  /** Frames of a two-bone limb from its three points; the hinge axis keeps the last one while straight. */
  private limb(h: number, a: number, upper: number, leg: boolean, tip: Float64Array | null, tipPoint: number): void {
    const x = this.x;
    const ja = a * 3;
    const jb = (a + 1) * 3;
    const jc = (a + 2) * 3;
    const ux = x[jb]! - x[ja]!;
    const uy = x[jb + 1]! - x[ja + 1]!;
    const uz = x[jb + 2]! - x[ja + 2]!;
    const fx = x[jc]! - x[jb]!;
    const fy = x[jc + 1]! - x[jb + 1]!;
    const fz = x[jc + 2]! - x[jb + 2]!;
    let nx = uy * fz - uz * fy;
    let ny = uz * fx - ux * fz;
    let nz = ux * fy - uy * fx;
    if (!leg) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const ul = Math.hypot(ux, uy, uz) || 1;
    const fl = Math.hypot(fx, fy, fz) || 1;
    const nl = Math.hypot(nx, ny, nz);
    const bend = nl / (ul * fl);
    const w = bend <= 0.05 ? 0 : bend >= 0.25 ? 1 : ((bend - 0.05) / 0.2) ** 2 * (3 - 2 * ((bend - 0.05) / 0.2));
    const hi = h * 3;
    let hx = this.hinge[hi]!;
    let hy = this.hinge[hi + 1]!;
    let hz = this.hinge[hi + 2]!;
    if (nl > 1e-9) {
      hx += (nx / nl - hx) * w;
      hy += (ny / nl - hy) * w;
      hz += (nz / nl - hz) * w;
    }
    const uy0 = A5;
    uy0[0] = -ux / ul;
    uy0[1] = -uy / ul;
    uy0[2] = -uz / ul;
    const ax = A6;
    ax[0] = hx;
    ax[1] = hy;
    ax[2] = hz;
    ortho(ax, uy0, ax);
    this.hinge[hi] = ax[0]!;
    this.hinge[hi + 1] = ax[1]!;
    this.hinge[hi + 2] = ax[2]!;
    frame(this.rot, upper, ax, uy0);
    setOrg(this.org, upper, x[ja]!, x[ja + 1]!, x[ja + 2]!);
    const fy0 = A7;
    fy0[0] = -fx / fl;
    fy0[1] = -fy / fl;
    fy0[2] = -fz / fl;
    if (tip !== null) {
      // A held item fixes the forearm's twist: turn the frame until the tip lines up.
      const jt = tipPoint * 3;
      const tx = x[jt]! - x[jc]!;
      const ty = x[jt + 1]! - x[jc + 1]!;
      const tz = x[jt + 2]! - x[jc + 2]!;
      const d = tx * fy0[0]! + ty * fy0[1]! + tz * fy0[2]!;
      let px = tx - fy0[0]! * d;
      let py = ty - fy0[1]! * d;
      let pz = tz - fy0[2]! * d;
      const pl = Math.hypot(px, py, pz);
      const lx = tip[0]! - GRIP[0];
      const lz = tip[2]! - GRIP[2];
      const ll = Math.hypot(lx, lz);
      if (pl > 1e-4 && ll > 1e-4) {
        px /= pl;
        py /= pl;
        pz /= pl;
        const c = lx / ll;
        const s = lz / ll;
        // x = cos(phi) A - sin(phi) (A x Y), A the tip direction across the forearm.
        const cx = py * fy0[2]! - pz * fy0[1]!;
        const cy = pz * fy0[0]! - px * fy0[2]!;
        const cz = px * fy0[1]! - py * fy0[0]!;
        A8[0] = c * px - s * cx;
        A8[1] = c * py - s * cy;
        A8[2] = c * pz - s * cz;
        frame(this.rot, upper + 1, ortho(A8, fy0, A8), fy0);
        setOrg(this.org, upper + 1, x[jb]!, x[jb + 1]!, x[jb + 2]!);
        return;
      }
    }
    frame(this.rot, upper + 1, ortho(ax, fy0, A8), fy0);
    setOrg(this.org, upper + 1, x[jb]!, x[jb + 1]!, x[jb + 2]!);
  }

  /** Write bone matrices relative to the anchor (identity yaw, divided by k) into `out`. */
  write(out: Float32Array): void {
    this.derive();
    const rot = this.rot;
    const corr = this.corr;
    const inv = 1 / this.k;
    for (let b = 0; b < BONE_COUNT; b++) {
      const r = b * 9;
      const o = b * MAT_SIZE;
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          out[o + i * 4 + j] = rot[r + i * 3]! * corr[r + j]! + rot[r + i * 3 + 1]! * corr[r + 3 + j]! + rot[r + i * 3 + 2]! * corr[r + 6 + j]!;
        }
      }
      out[o + 3] = (this.org[b * 3]! - this.ax) * inv;
      out[o + 7] = (this.org[b * 3 + 1]! - this.ay) * inv;
      out[o + 11] = (this.org[b * 3 + 2]! - this.az) * inv;
    }
  }

  /** True when the chest faces up (lying on the back). */
  chestUp(): boolean {
    this.derive();
    // Chest forward is the torso's z axis: x cross y of its frame.
    const r = Bone.Torso * 9;
    const rot = this.rot;
    const zy = rot[r + 3 + 2]!;
    // Correction keeps the twist only; the derived frame's z is close enough for up or down.
    return zy > 0;
  }

  /** Pelvis and neck positions (world), for the get-up root. */
  get pelvisX(): number {
    return this.x[0]!;
  }
  get pelvisZ(): number {
    return this.x[2]!;
  }
  get neckX(): number {
    return this.x[3]!;
  }
  get neckZ(): number {
    return this.x[5]!;
  }
}

const tmp9 = new Float64Array(9);
const A0 = new Float64Array(3);
const A1 = new Float64Array(3);
const A2 = new Float64Array(3);
const A3 = new Float64Array(3);
const A4 = new Float64Array(3);
const A5 = new Float64Array(3);
const A6 = new Float64Array(3);
const A7 = new Float64Array(3);
const A8 = new Float64Array(3);

/** Unit vector from point a to point b. */
function axis(x: Float64Array, a: number, b: number, out: Float64Array): Float64Array {
  const dx = x[b * 3]! - x[a * 3]!;
  const dy = x[b * 3 + 1]! - x[a * 3 + 1]!;
  const dz = x[b * 3 + 2]! - x[a * 3 + 2]!;
  const l = Math.hypot(dx, dy, dz) || 1;
  out[0] = dx / l;
  out[1] = dy / l;
  out[2] = dz / l;
  return out;
}

/** Unit vector from point a to point b with its component along unit `y` removed. */
function sideAxis(x: Float64Array, a: number, b: number, y: Float64Array, out: Float64Array): Float64Array {
  axis(x, a, b, out);
  return ortho(out, y, out);
}

/** `v` with its component along unit `y` removed, normalised, into `out` (a fallback when parallel). */
function ortho(v: Float64Array, y: Float64Array, out: Float64Array): Float64Array {
  const d = v[0]! * y[0]! + v[1]! * y[1]! + v[2]! * y[2]!;
  let ox = v[0]! - y[0]! * d;
  let oy = v[1]! - y[1]! * d;
  let oz = v[2]! - y[2]! * d;
  let l = Math.hypot(ox, oy, oz);
  if (l < 1e-6) {
    // Pick any axis across y.
    ox = y[1]!;
    oy = -y[0]!;
    oz = 0;
    l = Math.hypot(ox, oy, oz) || 1;
  }
  out[0] = ox / l;
  out[1] = oy / l;
  out[2] = oz / l;
  return out;
}

/** Store a rotation with local x and y axes (unit, orthogonal) as rows into `rot` for bone b. */
function frame(rot: Float64Array, b: number, x: Float64Array, y: Float64Array): void {
  const r = b * 9;
  const zx = x[1]! * y[2]! - x[2]! * y[1]!;
  const zy = x[2]! * y[0]! - x[0]! * y[2]!;
  const zz = x[0]! * y[1]! - x[1]! * y[0]!;
  rot[r] = x[0]!;
  rot[r + 1] = y[0]!;
  rot[r + 2] = zx;
  rot[r + 3] = x[1]!;
  rot[r + 4] = y[1]!;
  rot[r + 5] = zy;
  rot[r + 6] = x[2]!;
  rot[r + 7] = y[2]!;
  rot[r + 8] = zz;
}

function setOrg(org: Float64Array, b: number, x: number, y: number, z: number): void {
  org[b * 3] = x;
  org[b * 3 + 1] = y;
  org[b * 3 + 2] = z;
}

/** A fixed set of ragdolls reused for every fall; none is allocated while playing. */
export class RagdollPool {
  private readonly all: Ragdoll[] = [];
  /** Ragdolls in use, in the order they were taken. */
  readonly active: Ragdoll[] = [];
  private acc = 0;

  constructor(readonly capacity: number) {}

  /** A free ragdoll, or null when all are busy (the caller plays a canned fall instead). */
  acquire(): Ragdoll | null {
    if (this.active.length >= this.capacity) return null;
    let r: Ragdoll | undefined;
    for (let i = 0; i < this.all.length; i++) {
      if (!this.all[i]!.inUse) {
        r = this.all[i]!;
        break;
      }
    }
    if (r === undefined) {
      r = new Ragdoll();
      this.all.push(r);
    }
    r.inUse = true;
    this.active.push(r);
    return r;
  }

  release(r: Ragdoll): void {
    if (!r.inUse) return;
    r.inUse = false;
    const i = this.active.indexOf(r);
    if (i >= 0) this.active.splice(i, 1);
  }

  /** Step every awake ragdoll on fixed steps. `now` is the sim time (late blows hold them still). */
  step(dt: number, now: number, map: MapData): void {
    this.acc += dt > 0 ? dt : 0;
    let steps = 0;
    while (this.acc >= RAG_STEP && steps < 3) {
      this.acc -= RAG_STEP;
      steps++;
    }
    if (steps === 3) this.acc = 0;
    const list = this.active;
    for (let i = 0; i < list.length; i++) {
      const r = list[i]!;
      if (!r.awake || now < r.wakeAt) continue;
      if (r.hold > 0) {
        r.hold--;
        continue;
      }
      for (let s = 0; s < steps && r.awake; s++) r.step(map);
    }
  }
}
