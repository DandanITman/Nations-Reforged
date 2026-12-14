// Talking (play-test round 6): scholars who stop together in their city talk. The book hangs closed
// in the right hand by the hip; the free left hand makes open-palm gestures, the head nods and turns a
// little, and now and then the book comes up to make a point. Between the gestures he listens, so two
// talkers out of phase (each plays at his own pace) seem to take turns. Loops; model space as in
// clipKit.ts (faces +z, his left is +x), arms absolute, body offsets over the standing pose.

import { Ease, makeClip, type ActClip, type ActSpec } from './act';
import type { ArmGoal, V3 } from './armIk';
import { spec, u, type SetCtx } from './clipKit';

const { Smooth, Out, In } = Ease;

/** Standing easy, the weight a little on the left foot. */
const EASY: ActSpec = { thighL: [-3, 0, 2], shinL: [4], thighR: [3, 0, -3], shinR: [6] };

/** The closed book held low at the right hip. */
const bookLow = (dy = 0): ArmGoal => ({ fist: [-0.22, 0.9 + dy, 0.12], aim: u(0.05, -0.15, 0.99), elbow: [-0.6, -1, 0] });
/** The book raised before the chest to make a point. */
const bookUp: ArmGoal = { fist: [-0.14, 1.14, 0.3], aim: u(0.1, 0.55, 0.83), elbow: [-0.6, -1, 0] };
/** The left hand: resting before the belly, or out with the palm open. */
const hand = (fist: V3): ArmGoal => ({ fist, elbow: [0.35, -1, -0.1] });
const REST: V3 = [0.1, 0.98, 0.24];

/** The talk clip of a staff set (scholars). */
export function talk(ctx: SetCtx): ActClip {
  const listen = spec(EASY, { torso: [2, 0, 0], head: [2, 0, 0], armR: bookLow(), armL: hand(REST) });
  const nod = spec(EASY, { torso: [3, 0, 0], head: [12, 2, 0], armR: bookLow(), armL: hand(REST) });
  const open = spec(EASY, { torso: [1, 4, 0], head: [-2, 6, 0], armR: bookLow(0.01), armL: hand([0.24, 1.22, 0.38]) });
  const sweep = spec(EASY, { torso: [1, -3, 0], head: [0, -4, 0], armR: bookLow(0.01), armL: hand([0.06, 1.18, 0.4]) });
  const lift = spec(EASY, { torso: [3, 0, 0], head: [4, 0, 0], armR: bookUp, armL: hand([0.2, 1.1, 0.3]) });
  const tap = spec(EASY, { torso: [5, 0, 0], head: [9, 0, 0], armR: { ...bookUp, fist: [-0.13, 1.08, 0.32] }, armL: hand(REST) });
  return makeClip(
    'work.talk',
    ctx,
    [
      [0, Smooth, listen],
      [0.9, Smooth, nod],
      [1.4, Smooth, listen],
      [2.0, Out, open],
      [2.7, Smooth, sweep],
      [3.3, Smooth, open],
      [3.9, In, listen],
      [4.8, Smooth, lift],
      [5.2, Out, tap],
      [5.6, Smooth, lift],
      [6.3, Smooth, listen],
      [6.9, Smooth, nod],
      [7.4, Smooth, listen],
    ],
    { cyclic: true, fadeIn: 0.3, fadeOut: 0.3 },
  );
}
