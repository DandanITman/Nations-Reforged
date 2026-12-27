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
const THIGH_L = Bone.ThighL * 3;
const THIGH_R = Bone.ThighR * 3;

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
  } else if (role === 'sack' || role === 'pelts' || role === 'rug') {
    p[CHEST] += 6 * RAD;
    p[CHEST + 2] -= 4 * RAD;
    p[HEAD + 2] -= 9 * RAD;
    p[R] = -44 * RAD;
    p[R + 2] = 0;
    p[R + 3] = -126 * RAD;
    p[L + 2] += 6 * RAD;
  } else if (role === 'kneel' || role === 'fill') {
    // Down on the right knee, both hands busy at the ground before it.
    const work = Math.sin(now * 5 + phase * 6);
    p[THIGH_L] = -82 * RAD;
    p[THIGH_L + 3] = 84 * RAD;
    p[THIGH_R] = 6 * RAD;
    p[THIGH_R + 3] = 92 * RAD;
    p[CHEST] += 34 * RAD;
    p[HEAD] += 12 * RAD;
    p[L] = (-34 + 6 * work) * RAD;
    p[R] = (-38 - 7 * work) * RAD;
    p[L + 3] = (-34 - 8 * work) * RAD;
    p[R + 3] = (-30 + 10 * work) * RAD;
  } else if (role === 'pray') {
    // On both knees with the palms together, bowing now and then.
    const bow = Math.max(0, Math.sin(now * 1.3 + phase * 6)) ** 2;
    p[THIGH_L] = p[THIGH_R] = -28 * RAD;
    p[THIGH_L + 3] = p[THIGH_R + 3] = 118 * RAD;
    p[CHEST] += (4 + 40 * bow) * RAD;
    p[HEAD] += (10 + 14 * bow) * RAD;
    p[L] = p[R] = -46 * RAD;
    p[L + 2] = -16 * RAD;
    p[R + 2] = 16 * RAD;
    p[L + 3] = p[R + 3] = -92 * RAD;
  } else if (role === 'weave') {
    // On both knees at the loom: the hands pass the thread to and fro, then the beater comes down three times.
    const t = (now / 4.2 + phase) % 1;
    const beat = t > 0.7 ? Math.abs(Math.sin((t - 0.7) / 0.3 * 3 * Math.PI)) : 0;
    const pass = t < 0.7 ? Math.sin(t / 0.7 * 4 * Math.PI) : 0;
    p[THIGH_L] = p[THIGH_R] = -28 * RAD;
    p[THIGH_L + 3] = p[THIGH_R + 3] = 118 * RAD;
    p[CHEST] += (8 + 5 * beat) * RAD;
    p[CHEST + 1] = 12 * pass * RAD;
    p[HEAD] += 4 * RAD;
    p[L] = (-62 + 14 * pass) * RAD;
    p[R] = (-62 - 14 * pass - 48 * beat) * RAD;
    p[L + 2] = (10 + 14 * pass) * RAD;
    p[R + 2] = (-10 + 14 * pass) * RAD;
    p[L + 3] = (-46 - 10 * pass) * RAD;
    p[R + 3] = (-46 + 10 * pass + 22 * beat) * RAD;
  } else if (role === 'sit') {
    // On a low rim with the knees up, a hand moving now and then.
    const wave = Math.max(0, Math.sin(now * 0.9 + phase * 6)) ** 3;
    p[THIGH_L] = -114 * RAD;
    p[THIGH_R] = -108 * RAD;
    p[THIGH_L + 3] = 100 * RAD;
    p[THIGH_R + 3] = 88 * RAD;
    p[CHEST] += 12 * RAD;
    p[HEAD] += 5 * Math.sin(now * 0.7 + phase * 4) * RAD;
    p[HEAD + 1] = 24 * Math.sin(now * 0.45 + phase * 9) * RAD;
    p[L] = -52 * RAD;
    p[L + 3] = -24 * RAD;
    p[R] = (-48 - 14 * wave) * RAD;
    p[R + 3] = (-28 - 62 * wave) * RAD;
  } else if (role === 'can') {
    p[R] *= 0.35;
    p[R + 2] -= 7 * RAD;
    p[R + 3] = -6 * RAD;
    p[CHEST + 2] += 4 * RAD;
  } else if (role === 'water') {
    // The can held out over the bed, swept slowly from side to side.
    p[CHEST] += 9 * RAD;
    p[CHEST + 1] = 20 * Math.sin(now * 1.4 + phase * 6) * RAD;
    p[HEAD] += 16 * RAD;
    p[R] = -51 * RAD;
    p[R + 3] = -25 * RAD;
    p[L] = -14 * RAD;
    p[L + 3] = -30 * RAD;
  } else if (role === 'lead') {
    // One hand pays out the long rope, the other keeps the coil.
    const give = Math.sin(now * 2.2 + phase * 6);
    p[HEAD + 1] = 4 * give * RAD;
    p[R] = (-68 + 5 * give) * RAD;
    p[R + 2] = 4 * RAD;
    p[R + 3] = -20 * RAD;
    p[L] = -26 * RAD;
    p[L + 3] = (-72 - 5 * give) * RAD;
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
