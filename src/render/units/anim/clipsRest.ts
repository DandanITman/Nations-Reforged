// What citizens with nothing to do play while they stand (play-test round 18): a chat with the one beside them,
// or on their own the tool goes on the shoulder for a look round, a stretch and a wipe of the brow, a roll of the
// neck. Small and slow, so a citizen at rest never looks like one at work. Loops; every tool stays in the right
// hand (all run along the same axis, clipsWork.ts), arms absolute, body offsets over the standing pose.

import { Ease, makeClip, type ActClip, type ActSpec } from './act';
import type { ArmGoal, V3 } from './armIk';
import { ELBOW_DOWN_R, spec, u, type SetCtx } from './clipKit';

const { Smooth, Out, In } = Ease;
const LOOP = { cyclic: true, fadeIn: 0.3, fadeOut: 0.3 } as const;

/** The weight on one leg, and on the other. */
const LEFT: ActSpec = { thighL: [-3, 0, 2], shinL: [4], thighR: [3, 0, -3], shinR: [7], offset: [0.02, 0, 0] };
const RIGHT: ActSpec = { thighL: [3, 0, 3], shinL: [7], thighR: [-3, 0, -2], shinR: [4], offset: [-0.02, 0, 0] };

/** The tool over the right shoulder, held low on its handle. */
const SHOULDER: ArmGoal = { fist: [-0.21, 1.17, 0.21], aim: u(-0.1, 0.62, -0.78), elbow: ELBOW_DOWN_R };
const left = (fist: V3, elbow: V3 = [0.4, -1, -0.1]): ArmGoal => ({ fist, elbow });
/** The free hand: on the hip, or before the belly between two gestures. */
const HIP = left([0.23, 0.99, 0.06], [1, -0.2, -0.5]);
const BELLY = left([0.12, 0.99, 0.23]);

/** A chat: the free hand talks, the head nods, and he listens in between (his neighbour plays it out of step). */
export function chat(ctx: SetCtx): ActClip {
  const listen = spec(LEFT, { torso: [2, 0, 0], head: [2, 0, 0], armL: HIP });
  const nod = spec(listen, { head: [13, 2, 0] });
  const open = spec(LEFT, { torso: [1, 5, 0], head: [-3, 5, 0], armL: left([0.28, 1.24, 0.36]) });
  const sweep = spec(LEFT, { torso: [2, -5, 0], head: [2, -5, 0], armL: left([0.05, 1.18, 0.41]) });
  const point = spec(RIGHT, { torso: [0, 12, 0], head: [-3, 22, 0], armL: left([0.47, 1.37, 0.26], [0.3, -1, -0.3]) });
  const laugh = spec(RIGHT, { torso: [-7, 0, 0], head: [-12, 0, 3], armL: BELLY });
  const settle = spec(RIGHT, { torso: [5, 0, 0], head: [8, 0, 0], armL: BELLY });
  return makeClip('rest.chat', ctx, [
    [0, Smooth, listen],
    [1.1, Smooth, nod],
    [1.6, Smooth, listen],
    [2.4, Out, open],
    [3.1, Smooth, sweep],
    [3.7, Smooth, open],
    [4.5, In, listen],
    [6.0, Smooth, nod],
    [6.5, Smooth, listen],
    [7.3, Out, point],
    [8.6, Smooth, point],
    [9.4, Smooth, laugh],
    [9.8, Smooth, settle],
    [10.2, Smooth, laugh],
    [11.0, Smooth, settle],
    [12.0, Smooth, listen],
  ], LOOP);
}

/** On his own: the tool on the shoulder, a look to both sides with a hand over the eyes, and down again. */
function lookout(ctx: SetCtx): ActClip {
  const stand = spec(LEFT, {});
  const up = spec(LEFT, { torso: [-2, 0, 0], armR: SHOULDER, armL: HIP });
  const shade = left([0.1, 1.68, 0.2], [1, 0.1, 0.1]);
  const far = spec(RIGHT, { torso: [-2, 20, 0], head: [-5, 30, 0], armR: SHOULDER, armL: shade });
  const other = spec(LEFT, { torso: [-2, -12, 0], head: [-4, -28, 0], armR: SHOULDER, armL: shade });
  const down = spec(LEFT, { torso: [4, -4, 0], head: [16, -14, 0] });
  return makeClip('rest.lookout', ctx, [
    [0, Smooth, stand],
    [2.4, Smooth, stand],
    [3.2, Smooth, up],
    [5.4, Smooth, up],
    [6.2, Smooth, far],
    [7.8, Smooth, far],
    [8.8, Smooth, other],
    [10.2, Smooth, other],
    [11.0, Smooth, up],
    [12.6, Smooth, up],
    [13.4, Smooth, stand],
    [14.6, Smooth, down],
    [15.8, Smooth, down],
    [16.6, Smooth, stand],
  ], LOOP);
}

/** On his own: a stretch with the free arm up and the back arched, a wipe of the brow, a hand at the small of the back. */
function stretch(ctx: SetCtx): ActClip {
  const stand = spec(RIGHT, {});
  const reach = spec(LEFT, { torso: [-12, -4, -5], head: [-16, 0, 0], armL: left([0.32, 1.98, -0.02], [1, 0.4, -0.4]) });
  const sag = spec(LEFT, { torso: [9, 4, 0], head: [12, 0, 0], armL: BELLY });
  const brow = spec(RIGHT, { torso: [3, 0, 0], head: [8, 4, 0], armL: left([0.13, 1.62, 0.18], [1, -0.3, 0.2]) });
  const wiped = spec(RIGHT, { torso: [2, 0, 0], head: [2, 12, 0], armL: left([-0.02, 1.64, 0.19], [1, -0.3, 0.2]) });
  const back = spec(LEFT, { pelvis: [-5, 0, 0], torso: [-9, 6, 0], head: [-3, 10, 4], armL: left([0.18, 0.98, -0.13], [1, 0, -0.6]) });
  return makeClip('rest.stretch', ctx, [
    [0, Smooth, stand],
    [2.2, Smooth, stand],
    [3.2, Smooth, reach],
    [4.6, Smooth, reach],
    [5.4, Smooth, sag],
    [6.4, Smooth, stand],
    [8.8, Smooth, stand],
    [9.6, Smooth, brow],
    [10.3, Smooth, wiped],
    [11.2, Smooth, stand],
    [12.8, Smooth, back],
    [14.6, Smooth, back],
    [15.6, Smooth, stand],
  ], LOOP);
}

export const restClips = (ctx: SetCtx): readonly ActClip[] => [lookout(ctx), stretch(ctx)];
