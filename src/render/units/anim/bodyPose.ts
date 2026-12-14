// Whole-body poses that are not standing on the feet: canned falls, lying corpses and get-ups
// (docs/TECH.md section 15.8). The lowest body point rests on flat ground at the root, and two
// bone sets can be blended (rotations by quaternion, joints linearly), e.g. a ragdoll into a get-up.

import { Bone, BONES_SIZE, GRIP, HEEL, liftBones, MAT_SIZE, POSE_SIZE, solvePose, TOE } from '../rig';
import { sampleAct, type ActClip } from './act';

/** Points that can touch the ground: bone, point in bone space, radius (m). */
const POINTS: readonly (readonly [number, number, number, number, number])[] = [
  [Bone.Pelvis, 0, 0, 0, 0.11],
  [Bone.Torso, 0, 0.2, 0, 0.12],
  [Bone.Torso, 0, 0.4, 0, 0.11],
  [Bone.Head, 0, 0.12, 0, 0.11],
  [Bone.UpperArmL, 0, 0, 0, 0.06],
  [Bone.UpperArmR, 0, 0, 0, 0.06],
  [Bone.ForearmL, 0, 0, 0, 0.05],
  [Bone.ForearmR, 0, 0, 0, 0.05],
  [Bone.ForearmL, GRIP[0], GRIP[1], GRIP[2], 0.045],
  [Bone.ForearmR, GRIP[0], GRIP[1], GRIP[2], 0.045],
  [Bone.ShinL, 0, 0, 0, 0.06],
  [Bone.ShinR, 0, 0, 0, 0.06],
  [Bone.ShinL, HEEL[0], HEEL[1], HEEL[2], 0],
  [Bone.ShinL, TOE[0], TOE[1], TOE[2], 0],
  [Bone.ShinR, HEEL[0], HEEL[1], HEEL[2], 0],
  [Bone.ShinR, TOE[0], TOE[1], TOE[2], 0],
];

/** Lift (or drop) the bones so the lowest body point rests on y = 0. Returns the shift. */
export function plantLowest(m: Float32Array): number {
  let low = Infinity;
  for (let i = 0; i < POINTS.length; i++) {
    const p = POINTS[i]!;
    const o = p[0] * MAT_SIZE;
    const y = m[o + 4]! * p[1] + m[o + 5]! * p[2] + m[o + 6]! * p[3] + m[o + 7]! - p[4];
    if (y < low) low = y;
  }
  liftBones(m, -low);
  return -low;
}

const pose = new Float32Array(POSE_SIZE);

/** Bones of a whole-body clip at time `t`, planted on flat ground (model space). */
export function poseBody(clip: ActClip, t: number, out: Float32Array): void {
  sampleAct(clip, t, pose);
  solvePose(pose, out);
  plantLowest(out);
}

/** Write the quaternion (x, y, z, w) of the rotation block of bone matrix `m` at offset `o` into q. */
function quat(m: Float32Array, o: number, q: Float64Array): void {
  const m00 = m[o]!;
  const m01 = m[o + 1]!;
  const m02 = m[o + 2]!;
  const m10 = m[o + 4]!;
  const m11 = m[o + 5]!;
  const m12 = m[o + 6]!;
  const m20 = m[o + 8]!;
  const m21 = m[o + 9]!;
  const m22 = m[o + 10]!;
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    q[3] = 0.25 / s;
    q[0] = (m21 - m12) * s;
    q[1] = (m02 - m20) * s;
    q[2] = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q[3] = (m21 - m12) / s;
    q[0] = 0.25 * s;
    q[1] = (m01 + m10) / s;
    q[2] = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q[3] = (m02 - m20) / s;
    q[0] = (m01 + m10) / s;
    q[1] = 0.25 * s;
    q[2] = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q[3] = (m10 - m01) / s;
    q[0] = (m02 + m20) / s;
    q[1] = (m12 + m21) / s;
    q[2] = 0.25 * s;
  }
}

const qa = new Float64Array(4);
const qb = new Float64Array(4);

/**
 * out = blend of bone sets a (w = 0) and b (w = 1): rotations by normalised quaternion lerp along
 * the short way, joints linearly. `out` may be `b`.
 */
export function blendBones(a: Float32Array, b: Float32Array, w: number, out: Float32Array): void {
  for (let o = 0; o < BONES_SIZE; o += MAT_SIZE) {
    quat(a, o, qa);
    quat(b, o, qb);
    const sign = qa[0]! * qb[0]! + qa[1]! * qb[1]! + qa[2]! * qb[2]! + qa[3]! * qb[3]! < 0 ? -1 : 1;
    let x = qa[0]! + (qb[0]! * sign - qa[0]!) * w;
    let y = qa[1]! + (qb[1]! * sign - qa[1]!) * w;
    let z = qa[2]! + (qb[2]! * sign - qa[2]!) * w;
    let s = qa[3]! + (qb[3]! * sign - qa[3]!) * w;
    const l = 1 / Math.sqrt(x * x + y * y + z * z + s * s);
    x *= l;
    y *= l;
    z *= l;
    s *= l;
    const tx = a[o + 3]! + (b[o + 3]! - a[o + 3]!) * w;
    const ty = a[o + 7]! + (b[o + 7]! - a[o + 7]!) * w;
    const tz = a[o + 11]! + (b[o + 11]! - a[o + 11]!) * w;
    out[o] = 1 - 2 * (y * y + z * z);
    out[o + 1] = 2 * (x * y - z * s);
    out[o + 2] = 2 * (x * z + y * s);
    out[o + 3] = tx;
    out[o + 4] = 2 * (x * y + z * s);
    out[o + 5] = 1 - 2 * (x * x + z * z);
    out[o + 6] = 2 * (y * z - x * s);
    out[o + 7] = ty;
    out[o + 8] = 2 * (x * z - y * s);
    out[o + 9] = 2 * (y * z + x * s);
    out[o + 10] = 1 - 2 * (x * x + y * y);
    out[o + 11] = tz;
  }
}

/**
 * Re-express world-relative bones (identity yaw, joints relative to anchor (ax, ay, az), divided by
 * scale k) in a root frame at (rx, ry, rz) with facing cos/sin: out = R(-facing) (anchor + k bone - root) / k.
 */
export function rebase(
  src: Float32Array,
  ax: number,
  ay: number,
  az: number,
  rx: number,
  ry: number,
  rz: number,
  cos: number,
  sin: number,
  k: number,
  out: Float32Array,
): void {
  const dx = (ax - rx) / k;
  const dy = (ay - ry) / k;
  const dz = (az - rz) / k;
  for (let o = 0; o < BONES_SIZE; o += MAT_SIZE) {
    // Inverse yaw: world (x, z) -> model (cos x - sin z, sin x + cos z).
    for (let c = 0; c < 3; c++) {
      const r0 = src[o + c]!;
      const r2 = src[o + 8 + c]!;
      out[o + c] = cos * r0 - sin * r2;
      out[o + 4 + c] = src[o + 4 + c]!;
      out[o + 8 + c] = sin * r0 + cos * r2;
    }
    const tx = src[o + 3]! + dx;
    const ty = src[o + 7]! + dy;
    const tz = src[o + 11]! + dz;
    out[o + 3] = cos * tx - sin * tz;
    out[o + 7] = ty;
    out[o + 11] = sin * tx + cos * tz;
  }
}
