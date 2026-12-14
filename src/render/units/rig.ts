// Soldier rig: bones, rest skeleton, pose layout and forward kinematics (docs/TECH.md section 11).
// Model space: meters, y up, the soldier faces +z and stands on y = 0.
// three.js is right-handed, so the body's anatomical left is +x and its anatomical right is -x.
// No three.js here: this runs per soldier per frame and works on plain typed arrays.

export const Bone = {
  Pelvis: 0,
  Torso: 1,
  Head: 2,
  UpperArmL: 3,
  ForearmL: 4,
  UpperArmR: 5,
  ForearmR: 6,
  ThighL: 7,
  ShinL: 8,
  ThighR: 9,
  ShinR: 10,
} as const;
export type Bone = (typeof Bone)[keyof typeof Bone];

export const BONE_COUNT = 11;

/** Parent of each bone, -1 for the root (pelvis). Parents always come before children. */
export const BONE_PARENT: readonly number[] = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 0, 9];

/** Bone on the other side of the body (itself for centre bones). */
export const BONE_MIRROR: readonly number[] = [0, 1, 2, 5, 6, 3, 4, 9, 10, 7, 8];

/** Joint position relative to the parent joint in the rest pose (meters). The pelvis entry is in model space. */
export const BONE_OFFSET: readonly (readonly [number, number, number])[] = [
  [0, 0.95, 0], // pelvis: hip centre
  [0, 0.07, 0], // torso: waist
  [0, 0.46, 0], // head: neck base
  [0.215, 0.38, 0], // upper arm L: shoulder
  [0, -0.29, 0], // forearm L: elbow
  [-0.215, 0.38, 0], // upper arm R
  [0, -0.29, 0], // forearm R
  [0.1, -0.03, 0], // thigh L: hip joint
  [0, -0.44, 0], // shin L: knee
  [-0.1, -0.03, 0], // thigh R
  [0, -0.44, 0], // shin R
];

/** Rest-pose joint positions in model space, derived from the offsets. */
export const BONE_REST: readonly (readonly [number, number, number])[] = (() => {
  const out: [number, number, number][] = [];
  for (let b = 0; b < BONE_COUNT; b++) {
    const o = BONE_OFFSET[b]!;
    const p = BONE_PARENT[b]!;
    const base = p < 0 ? [0, 0, 0] : out[p]!;
    out.push([base[0]! + o[0], base[1]! + o[1], base[2]! + o[2]]);
  }
  return out;
})();

/** Hip joint to sole of the foot, straight leg (meters). */
export const LEG_LENGTH = 0.92;
/** Grip point (centre of the fist) in forearm space. */
export const GRIP: readonly [number, number, number] = [0, -0.285, 0];
/** Lowest heel and toe points of the foot in shin space. */
export const HEEL: readonly [number, number, number] = [0, -0.48, -0.08];
export const TOE: readonly [number, number, number] = [0, -0.48, 0.17];

/**
 * Pose layout: Euler rotation per bone (radians, three.js 'XYZ' order: x pitch, y twist, z roll),
 * then the pelvis offset (meters). Rotations are relative to the rest pose, so all zeros is
 * standing straight with the arms hanging.
 *
 * Signs for a hanging limb (thigh, shin, upper arm, forearm): x < 0 swings it forward, so a bent
 * knee is shin x > 0 and a bent elbow is forearm x < 0. For the torso and head x > 0 leans forward.
 * y > 0 turns toward +x (the body's left). z > 0 tilts the top of a bone toward -x.
 */
export const POSE_SIZE = BONE_COUNT * 3 + 3;
/** Index of the pelvis offset x in a pose (y and z follow). */
export const OFFSET = BONE_COUNT * 3;

/** Bone matrices: 3x4 row-major (r00 r01 r02 tx, r10 r11 r12 ty, r20 r21 r22 tz) per bone. */
export const MAT_SIZE = 12;
export const BONES_SIZE = BONE_COUNT * MAT_SIZE;

/**
 * Forward kinematics: model-space bone matrices for a pose.
 * Allocation free; `out` must hold BONES_SIZE floats. With `first` > 0 only bones from `first` on
 * are solved (their parents must already be in `out`), e.g. the legs after a foot IK fix; `end`
 * stops before that bone.
 */
export function solvePose(pose: ArrayLike<number>, out: Float32Array, first = 0, end: number = BONE_COUNT): void {
  for (let b = first; b < end; b++) {
    const i = b * 3;
    const x = pose[i]!;
    const y = pose[i + 1]!;
    const z = pose[i + 2]!;

    // Euler XYZ to a rotation matrix (same as three.js Matrix4.makeRotationFromEuler).
    const a = x === 0 ? 1 : Math.cos(x);
    const bs = x === 0 ? 0 : Math.sin(x);
    const c = y === 0 ? 1 : Math.cos(y);
    const d = y === 0 ? 0 : Math.sin(y);
    const e = z === 0 ? 1 : Math.cos(z);
    const f = z === 0 ? 0 : Math.sin(z);
    const ae = a * e;
    const af = a * f;
    const be = bs * e;
    const bf = bs * f;
    const l00 = c * e;
    const l01 = -c * f;
    const l02 = d;
    const l10 = af + be * d;
    const l11 = ae - bf * d;
    const l12 = -bs * c;
    const l20 = bf - ae * d;
    const l21 = be + af * d;
    const l22 = a * c;

    const off = BONE_OFFSET[b]!;
    let tx = off[0];
    let ty = off[1];
    let tz = off[2];
    const o = b * MAT_SIZE;
    const p = BONE_PARENT[b]!;

    if (p < 0) {
      tx += pose[OFFSET]!;
      ty += pose[OFFSET + 1]!;
      tz += pose[OFFSET + 2]!;
      out[o] = l00;
      out[o + 1] = l01;
      out[o + 2] = l02;
      out[o + 3] = tx;
      out[o + 4] = l10;
      out[o + 5] = l11;
      out[o + 6] = l12;
      out[o + 7] = ty;
      out[o + 8] = l20;
      out[o + 9] = l21;
      out[o + 10] = l22;
      out[o + 11] = tz;
      continue;
    }

    const q = p * MAT_SIZE;
    const p00 = out[q]!;
    const p01 = out[q + 1]!;
    const p02 = out[q + 2]!;
    const p10 = out[q + 4]!;
    const p11 = out[q + 5]!;
    const p12 = out[q + 6]!;
    const p20 = out[q + 8]!;
    const p21 = out[q + 9]!;
    const p22 = out[q + 10]!;

    out[o] = p00 * l00 + p01 * l10 + p02 * l20;
    out[o + 1] = p00 * l01 + p01 * l11 + p02 * l21;
    out[o + 2] = p00 * l02 + p01 * l12 + p02 * l22;
    out[o + 3] = p00 * tx + p01 * ty + p02 * tz + out[q + 3]!;
    out[o + 4] = p10 * l00 + p11 * l10 + p12 * l20;
    out[o + 5] = p10 * l01 + p11 * l11 + p12 * l21;
    out[o + 6] = p10 * l02 + p11 * l12 + p12 * l22;
    out[o + 7] = p10 * tx + p11 * ty + p12 * tz + out[q + 7]!;
    out[o + 8] = p20 * l00 + p21 * l10 + p22 * l20;
    out[o + 9] = p20 * l01 + p21 * l11 + p22 * l21;
    out[o + 10] = p20 * l02 + p21 * l12 + p22 * l22;
    out[o + 11] = p20 * tx + p21 * ty + p22 * tz + out[q + 11]!;
  }
}

/** Write the model-space position of a bone-local point into `out` (x, y, z). */
export function bonePoint(
  m: Float32Array,
  b: number,
  p: readonly [number, number, number],
  out: { x: number; y: number; z: number },
): void {
  const o = b * MAT_SIZE;
  out.x = m[o]! * p[0] + m[o + 1]! * p[1] + m[o + 2]! * p[2] + m[o + 3]!;
  out.y = m[o + 4]! * p[0] + m[o + 5]! * p[1] + m[o + 6]! * p[2] + m[o + 7]!;
  out.z = m[o + 8]! * p[0] + m[o + 9]! * p[1] + m[o + 10]! * p[2] + m[o + 11]!;
}

/** Shift every bone by (0, dy, 0) in model space. */
export function liftBones(m: Float32Array, dy: number): void {
  for (let o = 7; o < BONES_SIZE; o += MAT_SIZE) m[o] = m[o]! + dy;
}
