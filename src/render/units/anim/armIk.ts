// Load-time arm solver for authoring combat key poses by targets (docs/TECH.md section 15.8): put a
// fist at a point and turn the held item toward a direction. Damped least squares over the upper
// arm (x, y, z) and forearm (x bend, y twist) angles with a numeric Jacobian on a dedicated
// two-bone FK. It runs only while clips are baked, never per frame.

import { Bone, BONE_OFFSET, BONES_SIZE, GRIP, MAT_SIZE, POSE_SIZE, solvePose } from '../rig';

export type V3 = readonly [number, number, number];

/**
 * Where an arm should go in a key pose. Points and directions are model space of the unplanted
 * pose. The item direction wins over the fist position: a rigid fist can only hold its item at
 * one angle to the forearm, so the fist lands as close to `fist` as that direction allows.
 */
export interface ArmGoal {
  /** Fist centre. */
  fist: V3;
  /** Direction the held item's axis should point (unit), or omitted to leave it free. */
  aim?: V3;
  /** Soft preference: the side the elbow sticks out to, away from the shoulder to fist line. */
  elbow?: V3;
  /**
   * Left hand only: grip the right hand's item at the point of its shaft nearest to `fist`
   * (resolved after the right arm is solved), so two-handed holds stay on the shaft.
   */
  onShaft?: boolean;
  /**
   * A second item axis to hold: `axis` in forearm space should point along `dir` (model space). It
   * fixes the item's roll round `aim` (a shield's top), which fist and aim alone leave to the seed.
   */
  roll?: { readonly axis: V3; readonly dir: V3 };
}

const DEG = Math.PI / 180;
/** Residual weights: aim error (per unit of direction), elbow preference, pull toward the seed. */
const W_AIM = 1.2;
const W_ELBOW = 0.06;
const W_REG = 0.01;
const ITERATIONS = 40;
const H = 1e-4;
const PARAMS = 5;
/** Fist error (m) and aim error (rad) under which the seeded answer is kept without other tries. */
const GOOD_FIST = 0.05;
const GOOD_AIM = 0.07;
/** Upper arm length: shoulder to elbow (m). */
const ELBOW_Y = BONE_OFFSET[Bone.ForearmL]![1];

/** Angle limits (rad) for [upper x, upper y, upper z, forearm x, forearm y] of the left arm. */
const LIMITS_L: readonly (readonly [number, number])[] = [
  [-210 * DEG, 75 * DEG],
  [-110 * DEG, 110 * DEG],
  [-45 * DEG, 140 * DEG],
  [-155 * DEG, 0],
  [-100 * DEG, 100 * DEG],
];
/** The right arm mirrors the left: twist and roll limits flip sign. */
const LIMITS_R: readonly (readonly [number, number])[] = LIMITS_L.map(([lo, hi], i) =>
  i === 1 || i === 2 || i === 4 ? ([-hi, -lo] as const) : ([lo, hi] as const),
);

const bones = new Float32Array(BONES_SIZE);
const work = new Float32Array(POSE_SIZE);
/** Most residual entries: fist 3, aim 3, roll 3, elbow 3, seed pull 5. */
const MAX_RES = 17;
const res0 = new Float64Array(MAX_RES);
const res1 = new Float64Array(MAX_RES);
const jac = new Float64Array(MAX_RES * PARAMS);
/** Entries the last residual call filled. */
let resCount = 0;
const ata = new Float64Array(PARAMS * PARAMS);
const atb = new Float64Array(PARAMS);
const step = new Float64Array(PARAMS);
const trial = new Float64Array(PARAMS);
const best = new Float64Array(PARAMS);
const cur = new Float64Array(PARAMS);
const seedP = new Float64Array(PARAMS);

/** Torso matrix (3x4 row major) of the pose being solved, and the arm's shoulder offset. */
const tor = new Float64Array(12);
let shX = 0;
let shY = 0;
let shZ = 0;
/** Arm FK results: shoulder (0..2), elbow (3..5), forearm rotation rows (6..14). */
const fk = new Float64Array(15);
const lu = new Float64Array(9);
const lf = new Float64Array(9);
const ru = new Float64Array(9);

/** Pose channel of each solver parameter for the arm. */
function channels(left: boolean): number[] {
  const u = (left ? Bone.UpperArmL : Bone.UpperArmR) * 3;
  const f = (left ? Bone.ForearmL : Bone.ForearmR) * 3;
  return [u, u + 1, u + 2, f, f + 1];
}

/** Rotation rows of Euler XYZ (x, y, z) into `r` (row major 3x3), as in rig.solvePose. */
function euler(x: number, y: number, z: number, r: Float64Array): void {
  const a = Math.cos(x);
  const b = Math.sin(x);
  const c = Math.cos(y);
  const d = Math.sin(y);
  const e = Math.cos(z);
  const f = Math.sin(z);
  r[0] = c * e;
  r[1] = -c * f;
  r[2] = d;
  r[3] = a * f + b * e * d;
  r[4] = a * e - b * f * d;
  r[5] = -b * c;
  r[6] = b * f - a * e * d;
  r[7] = b * e + a * f * d;
  r[8] = a * c;
}

/** Shoulder, elbow and forearm rotation for arm parameters `p` (upper x, y, z, forearm x, y). */
function armFk(p: Float64Array): void {
  euler(p[0]!, p[1]!, p[2]!, lu);
  euler(p[3]!, p[4]!, 0, lf);
  for (let r = 0; r < 3; r++) {
    const t0 = tor[r * 4]!;
    const t1 = tor[r * 4 + 1]!;
    const t2 = tor[r * 4 + 2]!;
    for (let c = 0; c < 3; c++) ru[r * 3 + c] = t0 * lu[c]! + t1 * lu[3 + c]! + t2 * lu[6 + c]!;
  }
  const sx = tor[0]! * shX + tor[1]! * shY + tor[2]! * shZ + tor[3]!;
  const sy = tor[4]! * shX + tor[5]! * shY + tor[6]! * shZ + tor[7]!;
  const sz = tor[8]! * shX + tor[9]! * shY + tor[10]! * shZ + tor[11]!;
  fk[0] = sx;
  fk[1] = sy;
  fk[2] = sz;
  fk[3] = sx + ru[1]! * ELBOW_Y;
  fk[4] = sy + ru[4]! * ELBOW_Y;
  fk[5] = sz + ru[7]! * ELBOW_Y;
  for (let r = 0; r < 3; r++) {
    const u0 = ru[r * 3]!;
    const u1 = ru[r * 3 + 1]!;
    const u2 = ru[r * 3 + 2]!;
    for (let c = 0; c < 3; c++) fk[6 + r * 3 + c] = u0 * lf[c]! + u1 * lf[3 + c]! + u2 * lf[6 + c]!;
  }
}

const fistX = (): number => fk[6]! * GRIP[0] + fk[7]! * GRIP[1] + fk[8]! * GRIP[2] + fk[3]!;
const fistY = (): number => fk[9]! * GRIP[0] + fk[10]! * GRIP[1] + fk[11]! * GRIP[2] + fk[4]!;
const fistZ = (): number => fk[12]! * GRIP[0] + fk[13]! * GRIP[1] + fk[14]! * GRIP[2] + fk[5]!;

/** Fill `out` with the weighted residual for parameters `p`; returns its squared length. */
function residual(p: Float64Array, goal: ArmGoal, axis: V3 | null, out: Float64Array): number {
  armFk(p);
  const fx = fistX();
  const fy = fistY();
  const fz = fistZ();
  let n = 0;
  out[n++] = fx - goal.fist[0];
  out[n++] = fy - goal.fist[1];
  out[n++] = fz - goal.fist[2];
  if (goal.aim && axis) {
    const ax = fk[6]! * axis[0] + fk[7]! * axis[1] + fk[8]! * axis[2];
    const ay = fk[9]! * axis[0] + fk[10]! * axis[1] + fk[11]! * axis[2];
    const az = fk[12]! * axis[0] + fk[13]! * axis[1] + fk[14]! * axis[2];
    out[n++] = W_AIM * (ax - goal.aim[0]);
    out[n++] = W_AIM * (ay - goal.aim[1]);
    out[n++] = W_AIM * (az - goal.aim[2]);
  }
  if (goal.roll) {
    const r = goal.roll.axis;
    const d = goal.roll.dir;
    out[n++] = W_AIM * (fk[6]! * r[0] + fk[7]! * r[1] + fk[8]! * r[2] - d[0]);
    out[n++] = W_AIM * (fk[9]! * r[0] + fk[10]! * r[1] + fk[11]! * r[2] - d[1]);
    out[n++] = W_AIM * (fk[12]! * r[0] + fk[13]! * r[1] + fk[14]! * r[2] - d[2]);
  }
  if (goal.elbow) {
    // Elbow offset from the shoulder to fist line, as a unit direction.
    const sx = fk[0]!;
    const sy = fk[1]!;
    const sz = fk[2]!;
    const ex = fk[3]! - sx;
    const ey = fk[4]! - sy;
    const ez = fk[5]! - sz;
    const lx = fx - sx;
    const ly = fy - sy;
    const lz = fz - sz;
    const ll = lx * lx + ly * ly + lz * lz;
    const k = ll > 1e-9 ? (ex * lx + ey * ly + ez * lz) / ll : 0;
    let px = ex - lx * k;
    let py = ey - ly * k;
    let pz = ez - lz * k;
    const pl = Math.hypot(px, py, pz);
    if (pl > 1e-4) {
      px /= pl;
      py /= pl;
      pz /= pl;
      out[n++] = W_ELBOW * (px - goal.elbow[0]);
      out[n++] = W_ELBOW * (py - goal.elbow[1]);
      out[n++] = W_ELBOW * (pz - goal.elbow[2]);
    } else {
      out[n++] = 0;
      out[n++] = 0;
      out[n++] = 0;
    }
  }
  for (let i = 0; i < PARAMS; i++) out[n++] = W_REG * (p[i]! - seedP[i]!);
  let s = 0;
  for (let i = 0; i < n; i++) s += out[i]! * out[i]!;
  resCount = n;
  return s;
}

function clampTo(p: Float64Array, lim: readonly (readonly [number, number])[]): void {
  for (let i = 0; i < PARAMS; i++) {
    const [lo, hi] = lim[i]!;
    const v = p[i]!;
    p[i] = v < lo ? lo : v > hi ? hi : v;
  }
}

/** Solve A x = b for a small dense system in place (Gaussian elimination with pivoting). */
function solveSmall(a: Float64Array, b: Float64Array, x: Float64Array, n: number): boolean {
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r * n + c]!) > Math.abs(a[piv * n + c]!)) piv = r;
    if (Math.abs(a[piv * n + c]!) < 1e-14) return false;
    if (piv !== c) {
      for (let k = 0; k < n; k++) {
        const t = a[c * n + k]!;
        a[c * n + k] = a[piv * n + k]!;
        a[piv * n + k] = t;
      }
      const t = b[c]!;
      b[c] = b[piv]!;
      b[piv] = t;
    }
    for (let r = c + 1; r < n; r++) {
      const f = a[r * n + c]! / a[c * n + c]!;
      if (f === 0) continue;
      for (let k = c; k < n; k++) a[r * n + k] = a[r * n + k]! - f * a[c * n + k]!;
      b[r] = b[r]! - f * b[c]!;
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]!;
    for (let k = r + 1; k < n; k++) s -= a[r * n + k]! * x[k]!;
    x[r] = s / a[r * n + r]!;
  }
  return true;
}

/** Levenberg-Marquardt from the parameters in `cur`. Returns the final cost; `cur` holds the result. */
function descend(goal: ArmGoal, axis: V3 | null, lim: readonly (readonly [number, number])[]): number {
  let lambda = 1e-2;
  let cost = residual(cur, goal, axis, res0);
  const m = resCount;
  for (let it = 0; it < ITERATIONS && cost > 1e-12; it++) {
    for (let j = 0; j < PARAMS; j++) {
      trial.set(cur);
      trial[j] = trial[j]! + H;
      residual(trial, goal, axis, res1);
      for (let i = 0; i < m; i++) jac[i * PARAMS + j] = (res1[i]! - res0[i]!) / H;
    }
    for (let a = 0; a < PARAMS; a++) {
      let g = 0;
      for (let i = 0; i < m; i++) g += jac[i * PARAMS + a]! * res0[i]!;
      atb[a] = -g;
      for (let b = 0; b < PARAMS; b++) {
        let s = 0;
        for (let i = 0; i < m; i++) s += jac[i * PARAMS + a]! * jac[i * PARAMS + b]!;
        ata[a * PARAMS + b] = s;
      }
    }
    for (let a = 0; a < PARAMS; a++) ata[a * PARAMS + a] = ata[a * PARAMS + a]! * (1 + lambda) + 1e-9;
    if (!solveSmall(ata, atb, step, PARAMS)) break;
    for (let i = 0; i < PARAMS; i++) trial[i] = cur[i]! + step[i]!;
    clampTo(trial, lim);
    const c = residual(trial, goal, axis, res1);
    if (c < cost) {
      const gain = cost - c;
      cur.set(trial);
      res0.set(res1);
      cost = c;
      lambda = Math.max(1e-6, lambda / 3);
      // Converged: the step barely helps any more.
      if (gain < cost * 1e-4 + 1e-12) break;
    } else {
      lambda *= 5;
      if (lambda > 1e6) break;
    }
  }
  return cost;
}

/** Fist and aim error (m and rad) of the last `solveArm` call, and work counters, for authoring checks. */
export const ARM_ERROR = { fist: 0, aim: 0, solves: 0, descents: 0 };

/** Store the fist and aim errors of the arm parameters in `cur` in ARM_ERROR. */
function measure(goal: ArmGoal, axis: V3 | null): void {
  armFk(cur);
  ARM_ERROR.fist = Math.hypot(fistX() - goal.fist[0], fistY() - goal.fist[1], fistZ() - goal.fist[2]);
  ARM_ERROR.aim = 0;
  if (goal.aim && axis) {
    const ax = fk[6]! * axis[0] + fk[7]! * axis[1] + fk[8]! * axis[2];
    const ay = fk[9]! * axis[0] + fk[10]! * axis[1] + fk[11]! * axis[2];
    const az = fk[12]! * axis[0] + fk[13]! * axis[1] + fk[14]! * axis[2];
    const dot = ax * goal.aim[0] + ay * goal.aim[1] + az * goal.aim[2];
    ARM_ERROR.aim = Math.acos(Math.max(-1, Math.min(1, dot)));
  }
}

/**
 * Solve one arm of `pose` (radians, rig pose layout) in place so the fist reaches `goal.fist` and,
 * when `axis` (held item axis in forearm space) and `goal.aim` are given, the item points along
 * `goal.aim`. The arm's current angles are the seed; a few alternative seeds (up to `tries` in all)
 * guard against a poor local fit, and the closest good answer wins.
 */
export function solveArm(pose: Float32Array, left: boolean, goal: ArmGoal, axis: V3 | null, tries = 5): void {
  const ch = channels(left);
  const lim = left ? LIMITS_L : LIMITS_R;
  const side = left ? 1 : -1;
  work.set(pose);
  solvePose(work, bones, 0, Bone.Head + 1);
  const to = Bone.Torso * MAT_SIZE;
  for (let i = 0; i < 12; i++) tor[i] = bones[to + i]!;
  const off = BONE_OFFSET[left ? Bone.UpperArmL : Bone.UpperArmR]!;
  shX = off[0];
  shY = off[1];
  shZ = off[2];
  ARM_ERROR.solves++;
  for (let i = 0; i < PARAMS; i++) seedP[i] = pose[ch[i]!]!;
  clampTo(seedP, lim);
  const seeds: readonly (readonly number[])[] = [
    [0, 0, 0, 0, 0],
    [-60 * DEG, 0, 10 * DEG * side, -50 * DEG, 0],
    [-150 * DEG, 0, 0, -40 * DEG, 0],
    [20 * DEG, 40 * DEG * side, 10 * DEG * side, -110 * DEG, 0],
    [-80 * DEG, -30 * DEG * side, 40 * DEG * side, -120 * DEG, 0],
  ];
  let bestCost = Infinity;
  const n = Math.min(seeds.length, Math.max(1, tries));
  for (let s = 0; s < n; s++) {
    const d = seeds[s]!;
    for (let i = 0; i < PARAMS; i++) cur[i] = s === 0 ? seedP[i]! : d[i]!;
    clampTo(cur, lim);
    const c = descend(goal, axis, lim);
    ARM_ERROR.descents++;
    // Prefer the seeded answer unless another one is clearly better.
    if (c < bestCost * (s === 0 ? 1 : 0.8)) {
      bestCost = c;
      best.set(cur);
    }
    // A close fit from the seed needs no other tries.
    if (s === 0) {
      measure(goal, axis);
      if (ARM_ERROR.fist < GOOD_FIST && ARM_ERROR.aim < GOOD_AIM) break;
    }
  }
  for (let i = 0; i < PARAMS; i++) pose[ch[i]!] = best[i]!;
  cur.set(best);
  measure(goal, axis);
}

/**
 * Model-space fist position and item direction of one arm of `pose` (for two-handed holds: the
 * other hand grips this item). `axis` is the item's axis in forearm space.
 */
export function handFrame(pose: Float32Array, left: boolean, axis: V3, fist: number[], dir: number[]): void {
  work.set(pose);
  solvePose(work, bones);
  const fo = (left ? Bone.ForearmL : Bone.ForearmR) * MAT_SIZE;
  fist[0] = bones[fo]! * GRIP[0] + bones[fo + 1]! * GRIP[1] + bones[fo + 2]! * GRIP[2] + bones[fo + 3]!;
  fist[1] = bones[fo + 4]! * GRIP[0] + bones[fo + 5]! * GRIP[1] + bones[fo + 6]! * GRIP[2] + bones[fo + 7]!;
  fist[2] = bones[fo + 8]! * GRIP[0] + bones[fo + 9]! * GRIP[1] + bones[fo + 10]! * GRIP[2] + bones[fo + 11]!;
  dir[0] = bones[fo]! * axis[0] + bones[fo + 1]! * axis[1] + bones[fo + 2]! * axis[2];
  dir[1] = bones[fo + 4]! * axis[0] + bones[fo + 5]! * axis[1] + bones[fo + 6]! * axis[2];
  dir[2] = bones[fo + 8]! * axis[0] + bones[fo + 9]! * axis[1] + bones[fo + 10]! * axis[2];
}

/** A held item's axis in forearm space: its model-space direction in the carry pose, carried back. */
export function forearmAxis(carryBones: Float32Array, left: boolean, dir: V3): V3 {
  const o = (left ? Bone.ForearmL : Bone.ForearmR) * MAT_SIZE;
  const x = carryBones[o]! * dir[0] + carryBones[o + 4]! * dir[1] + carryBones[o + 8]! * dir[2];
  const y = carryBones[o + 1]! * dir[0] + carryBones[o + 5]! * dir[1] + carryBones[o + 9]! * dir[2];
  const z = carryBones[o + 2]! * dir[0] + carryBones[o + 6]! * dir[1] + carryBones[o + 10]! * dir[2];
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}
