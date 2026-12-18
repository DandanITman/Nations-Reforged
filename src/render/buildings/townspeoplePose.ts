// Poses in the unit rig's local axes. Keep feet on the courtyard, even when the
// visitor is walking, leaning across a counter or shifting weight to listen.
import { bakeLoop, key, sampleAdd } from '../units/anim/clip';
import { IDLE, IDLE_PERIOD_S } from '../units/anim/clips';
import { cycleAt, sampleLocomotion, squareLegs } from '../units/anim/loco';
import { Bone, HEEL, liftBones, MAT_SIZE, solvePose, TOE } from '../units/rig';
import type { TownRole } from './townspeopleKit';

const RAD = Math.PI / 180;
const WALK_SPEED = 1.45;
const CYCLE = cycleAt(WALK_SPEED);
const L = Bone.UpperArmL * 3;
const R = Bone.UpperArmR * 3;
const HEAD = Bone.Head * 3;
const CHEST = Bone.Torso * 3;

// Present the parcel, lean into the exchange, then hold it against the chest again.
const OFFER = bakeLoop([
  key(0, { head: [9, -12], upperArmR: [-9, 19, -10], forearmR: [-74], upperArmL: [-12, -16, 11], forearmL: [-44] }),
  key(0.19, { head: [-4, 8], upperArmR: [-21, 21, -12], forearmR: [-86], upperArmL: [-32, 4, 21], forearmL: [-70] }),
  key(0.38, { torso: [7, 10], head: [1, -8], upperArmR: [-68, 12, -6], forearmR: [-27], upperArmL: [3, 0, 9], forearmL: [-26] }),
  key(0.52, { torso: [9, 12], head: [6, -7], upperArmR: [-74, 10, -5], forearmR: [-18], upperArmL: [6, 0, 9], forearmL: [-24] }),
  key(0.75, { torso: [0, -4], head: [-4, 9], upperArmR: [-16, 16, -10], forearmR: [-78], upperArmL: [-18, -14, 17], forearmL: [-59] }),
], 64, 0.42);

// Three pen strokes on the sloped page with little lifts between them, then a
// pause to look up. The left hand stays under the near corner of the tablet.
const WRITE = bakeLoop([
  key(0, { head: [30], upperArmR: [-8, 24, -9], forearmR: [-108] }),
  key(0.17, { head: [33, 6], upperArmR: [-25, 51, -9], forearmR: [-94] }),
  key(0.22, { head: [33], upperArmR: [-5, 36, -9], forearmR: [-120] }),
  key(0.27, { head: [31], upperArmR: [0, 23, -9], forearmR: [-115] }),
  key(0.42, { head: [33, 5], upperArmR: [-17, 49, -9], forearmR: [-101] }),
  key(0.47, { head: [33], upperArmR: [2, 34, -9], forearmR: [-125] }),
  key(0.52, { head: [33], upperArmR: [9, 22, -9], forearmR: [-121] }),
  key(0.64, { head: [34, 6], upperArmR: [-9, 48, -9], forearmR: [-107] }),
  key(0.77, { head: [-2, -9], upperArmR: [-28, 11, -21], forearmR: [-102] }),
  key(0.87, { head: [6, 3], upperArmR: [-24, 13, -17], forearmR: [-105] }),
], 80, 0.62);

const CHAT = bakeLoop([
  key(0, { head: [0, -4], upperArmL: [0, 0, 9], forearmL: [-18], upperArmR: [-4, 12, -9], forearmR: [-42] }),
  key(0.12, { head: [15, -3], upperArmL: [-3, 0, 10], forearmL: [-16], upperArmR: [-7, 11, -10], forearmR: [-46] }),
  key(0.24, { head: [-4, 9], torso: [2, 9], upperArmL: [-16, 4, 19], forearmL: [-66], upperArmR: [-30, 18, -17], forearmR: [-94] }),
  key(0.41, { head: [3, -11], torso: [6, -8], upperArmL: [-34, -18, 7], forearmL: [-52], upperArmR: [-43, -8, -25], forearmR: [-36] }),
  key(0.57, { head: [-4, 2], torso: [1, 2], upperArmL: [-17, 12, 29], forearmL: [-83], upperArmR: [-22, 24, -10], forearmR: [-84] }),
  key(0.76, { head: [4, 7], upperArmL: [4, 0, 8], forearmL: [-17], upperArmR: [-8, 14, -9], forearmR: [-38] }),
], 64, 0.4);

function sole(m: Float32Array, bone: number): number {
  const i = bone * MAT_SIZE;
  return m[i + 7] + m[i + 5] * HEEL[1] + Math.min(m[i + 6] * HEEL[2], m[i + 6] * TOE[2]);
}

/** Reuse the measured walk cycle and the idle weight shifts under the activity. */
export function poseVisitor(p: Float32Array, bones: Float32Array, role: TownRole, now: number,
                            phase: number, stride: number, moving: number): void {
  p.fill(0);
  if (moving > 0) sampleLocomotion(WALK_SPEED, stride / CYCLE + phase, moving, p);
  if (moving < 1) sampleAdd(IDLE, now / IDLE_PERIOD_S + phase, 1 - moving, p);
  squareLegs(p);
  // A little daylight between hands and tunic keeps the swing readable from above.
  p[L + 2] += 9 * RAD;
  p[R + 2] -= 9 * RAD;
  if (role === 'basket') {
    p[CHEST] -= 4 * RAD;
    p[HEAD] += 8 * RAD;
    p[L] = p[R] = -22 * RAD;
    p[L + 2] = p[R + 2] = 0;
    p[L + 3] = p[R + 3] = -58 * RAD;
  } else if (role === 'sack') {
    p[CHEST] += 6 * RAD;
    p[CHEST + 2] -= 4 * RAD;
    p[HEAD + 2] -= 9 * RAD;
    p[R] = -44 * RAD;
    p[R + 2] = 0;
    p[R + 3] = -126 * RAD;
    p[L + 2] += 6 * RAD;
  } else if (role !== 'walker') {
    p.fill(0, L, Bone.ThighL * 3);
    const t = now * (0.9 + 0.2 * phase);
    if (role === 'scribe') {
      sampleAdd(WRITE, t / 4.1 + phase, 1, p);
      p[L] = -20 * RAD;
      p[L + 3] = -66 * RAD;
      p[CHEST] += 4 * RAD;
    } else if (role === 'seller') sampleAdd(OFFER, t / 3.9 + phase, 1, p);
    else sampleAdd(CHAT, t / 5.6 + phase, 1, p);
  }
  solvePose(p, bones);
  liftBones(bones, -Math.min(sole(bones, Bone.ShinL), sole(bones, Bone.ShinR)));
}
