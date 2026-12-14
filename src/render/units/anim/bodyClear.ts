// Body clearance of a held item (docs/TECH.md section 23.4: long pikes, axes and slings must never cut
// through the soldier): the right hand's item as a segment from its butt to its tip against capsules
// round the pelvis, torso, head, thighs and shins. Used at bake time to pick arm solutions and to
// split clip segments whose blend would swing the item through the body. Never per frame.

import { Bone, BONES_SIZE, GRIP, MAT_SIZE, solvePose } from '../rig';
import type { V3 } from './armIk';

/** Body capsules: bone, two points in bone space, radius (m). Arms are left out (they hold the item). */
const CAPSULES: readonly (readonly [number, number, number, number, number, number, number, number])[] = [
  [Bone.Pelvis, 0, -0.06, 0, 0, 0.08, 0, 0.12],
  [Bone.Torso, 0, 0.04, 0, 0, 0.34, 0, 0.12],
  [Bone.Head, 0, 0.12, 0.01, 0, 0.26, 0.01, 0.1],
  [Bone.ThighL, 0, -0.04, 0, 0, -0.42, 0, 0.065],
  [Bone.ThighR, 0, -0.04, 0, 0, -0.42, 0, 0.065],
  [Bone.ShinL, 0, -0.02, 0, 0, -0.44, 0, 0.05],
  [Bone.ShinR, 0, -0.02, 0, 0, -0.44, 0, 0.05],
];

/** Item radius (m) the clearance allows for: a shaft or a sling cord. */
export const ITEM_RADIUS = 0.02;
/** Gap (m) bake-time picks keep on top, so a blend between two clear keys stays clear. */
export const CLEAR_MARGIN = 0.015;
/** Item length checked past the fist (m): farther out it cannot reach the body. */
const CHECK_REACH = 1.6;

const bones = new Float32Array(BONES_SIZE);
const a = new Float64Array(3);
const b = new Float64Array(3);
const c = new Float64Array(3);
const d = new Float64Array(3);

function point(bone: number, x: number, y: number, z: number, out: Float64Array): void {
  const o = bone * MAT_SIZE;
  out[0] = bones[o]! * x + bones[o + 1]! * y + bones[o + 2]! * z + bones[o + 3]!;
  out[1] = bones[o + 4]! * x + bones[o + 5]! * y + bones[o + 6]! * z + bones[o + 7]!;
  out[2] = bones[o + 8]! * x + bones[o + 9]! * y + bones[o + 10]! * z + bones[o + 11]!;
}

/** Closest distance between segments ab and cd. */
export function segmentDistance(a0: ArrayLike<number>, a1: ArrayLike<number>, c0: ArrayLike<number>, c1: ArrayLike<number>): number {
  const ux = a1[0]! - a0[0]!;
  const uy = a1[1]! - a0[1]!;
  const uz = a1[2]! - a0[2]!;
  const vx = c1[0]! - c0[0]!;
  const vy = c1[1]! - c0[1]!;
  const vz = c1[2]! - c0[2]!;
  const wx = a0[0]! - c0[0]!;
  const wy = a0[1]! - c0[1]!;
  const wz = a0[2]! - c0[2]!;
  const A = ux * ux + uy * uy + uz * uz;
  const B = ux * vx + uy * vy + uz * vz;
  const C = vx * vx + vy * vy + vz * vz;
  const D = ux * wx + uy * wy + uz * wz;
  const E = vx * wx + vy * wy + vz * wz;
  const den = A * C - B * B;
  let s = den > 1e-12 ? (B * E - C * D) / den : 0;
  s = s < 0 ? 0 : s > 1 ? 1 : s;
  let t = C > 1e-12 ? (B * s + E) / C : 0;
  if (t < 0 || t > 1) {
    t = t < 0 ? 0 : 1;
    s = A > 1e-12 ? (B * t - D) / A : 0;
    s = s < 0 ? 0 : s > 1 ? 1 : s;
  }
  const ex = wx + ux * s - vx * t;
  const ey = wy + uy * s - vy * t;
  const ez = wz + uz * s - vz * t;
  return Math.sqrt(ex * ex + ey * ey + ez * ez);
}

/**
 * Smallest gap (m) between the right hand's item in `pose` (a rig pose) and the body, the item's
 * radius taken off: below 0 it cuts into the body. `axis` is the item axis in forearm space, `butt`
 * and `reach` how far it runs behind and ahead of the fist.
 */
export function itemClearance(pose: ArrayLike<number>, axis: V3, butt: number, reach: number): number {
  solvePose(pose, bones);
  const r = Math.min(reach, CHECK_REACH);
  point(Bone.ForearmR, GRIP[0] - axis[0] * butt, GRIP[1] - axis[1] * butt, GRIP[2] - axis[2] * butt, a);
  point(Bone.ForearmR, GRIP[0] + axis[0] * r, GRIP[1] + axis[1] * r, GRIP[2] + axis[2] * r, b);
  let worst = Infinity;
  for (const k of CAPSULES) {
    point(k[0], k[1], k[2], k[3], c);
    point(k[0], k[4], k[5], k[6], d);
    const g = segmentDistance(a, b, c, d) - k[7] - ITEM_RADIUS;
    if (g < worst) worst = g;
  }
  return worst;
}
