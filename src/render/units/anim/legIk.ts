// Two-bone leg IK in the leg's sagittal plane, for the foot lock. The "shin" here runs from the knee
// to a sole point (heel or toe), so its length and angle include the foot's offset. Angles are
// hanging angles: 0 points straight down, positive swings the lower end backward (same sign as a
// thigh or shin x rotation). No allocation: results land in `LEG_IK`.

import { Bone, BONE_OFFSET, HEEL, TOE } from '../rig';

/** Thigh length: hip joint to knee joint (m). */
export const THIGH = -BONE_OFFSET[Bone.ShinL]![1];
/** Knee to heel and knee to toe distances, and their angle from the shin axis. */
export const HEEL_REACH = Math.hypot(HEEL[1], HEEL[2]);
export const HEEL_ANGLE = Math.atan2(-HEEL[2], -HEEL[1]);
export const TOE_REACH = Math.hypot(TOE[1], TOE[2]);
export const TOE_ANGLE = Math.atan2(-TOE[2], -TOE[1]);

/** Last solution: absolute thigh angle and absolute shin angle (rad). */
export const LEG_IK = { thigh: 0, shin: 0 };

/**
 * Solve thigh and shin so the sole point reaches (dz, dy) from the hip (dz forward, dy up).
 * `reach` and `angle` describe the sole point (HEEL_* or TOE_*). `bend` picks the branch: 1 when
 * the knee-to-sole line bends forward of the hip-to-sole line, -1 when it bends backward. Out of
 * reach targets are pulled onto the reachable range along the same direction.
 */
export function solveLeg(dz: number, dy: number, reach: number, angle: number, bend: number): void {
  const d0 = Math.sqrt(dz * dz + dy * dy);
  const lo = Math.abs(THIGH - reach) + 1e-3;
  const hi = THIGH + reach - 1e-3;
  const d = d0 < lo ? lo : d0 > hi ? hi : d0;
  const s = d0 > 1e-9 ? d / d0 : 0;
  const tz = dz * s;
  const ty = d0 > 1e-9 ? dy * s : -d;
  let c = (THIGH * THIGH + d * d - reach * reach) / (2 * THIGH * d);
  c = c < -1 ? -1 : c > 1 ? 1 : c;
  const thigh = Math.atan2(-tz, -ty) - bend * Math.acos(c);
  const kz = -THIGH * Math.sin(thigh);
  const ky = -THIGH * Math.cos(thigh);
  LEG_IK.thigh = thigh;
  LEG_IK.shin = Math.atan2(kz - tz, ky - ty) - angle;
}
