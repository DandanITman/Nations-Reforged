// Rally clips (docs/TECH.md section 33.x, play-test round 2): the cheer a soldier gives as his general
// rides past (the sim's 'cheer' action: weapon, shield or fist thrown up twice), and the general's point
// (the sim's 'point' action: sword raised high, then thrust forward at the enemy and held). Arms only,
// with a little torso and head, so riders keep their seat and walkers their legs. Times in seconds.

import { ARM_R, Ease, makeClip, type ActClip, type ActSpec } from './act';
import type { ArmGoal } from './armIk';
import { u, type SetCtx } from './clipKit';

export interface RallyClips {
  /** Cheer: both arms up and pumped twice (the weapon in the right hand, shield, bow or fist in the left). */
  cheer: ActClip;
  /** A general's point: the sword hand up, then forward at the enemy; the rein hand stays. */
  point: ActClip;
}

const { Smooth, Out, Snap } = Ease;

/** The right fist high over the shoulder, the weapon up. */
const R_UP: ArmGoal = { fist: [-0.24, 1.84, 0.12], aim: u(0, 1, 0.18), elbow: [-1, -0.2, 0] };
const R_PUMP: ArmGoal = { fist: [-0.26, 1.72, 0.16], aim: u(0, 0.95, 0.3), elbow: [-1, -0.3, 0] };
/** The left fist (or shield, or bow) up. */
const L_UP: ArmGoal = { fist: [0.24, 1.8, 0.14], elbow: [1, -0.2, 0] };
const L_PUMP: ArmGoal = { fist: [0.26, 1.68, 0.18], elbow: [1, -0.3, 0] };

export function rallyClips(ctx: SetCtx): RallyClips {
  const up: ActSpec = { torso: [-6, 0, 0], head: [-16, 0, 0], armR: R_UP, armL: L_UP };
  const pump: ActSpec = { torso: [-2, 0, 0], head: [-10, 0, 0], armR: R_PUMP, armL: L_PUMP };
  const cheer = makeClip(
    'rally.cheer',
    ctx,
    [
      [0, Smooth, {}],
      [0.22, Out, up],
      [0.45, Smooth, pump],
      [0.7, Out, up],
      [0.95, Smooth, pump],
      [1.35, Smooth, {}],
    ],
    { fadeIn: 0.12, fadeOut: 0.3 },
  );

  // The point: the sword goes up behind the head, snaps forward level with the shoulder and holds.
  const raise: ActSpec = { torso: [-6, -8, 0], head: [-10, 0, 0], armR: { fist: [-0.22, 1.86, 0.02], aim: u(0, 0.9, -0.44), elbow: [-1, 0, 0] } };
  const aim: ActSpec = { torso: [10, 6, 0], head: [-8, 0, 0], armR: { fist: [-0.2, 1.48, 0.5], aim: u(0, 0.12, 1), elbow: [-1, -0.4, 0] } };
  const hold: ActSpec = { torso: [8, 5, 0], head: [-7, 0, 0], armR: { fist: [-0.2, 1.46, 0.49], aim: u(0, 0.1, 1), elbow: [-1, -0.4, 0] } };
  const point = makeClip(
    'rally.point',
    ctx,
    [
      [0, Smooth, {}],
      [0.35, Out, raise],
      [0.7, Snap, aim],
      [1.8, Smooth, hold],
      [2.2, Smooth, {}],
    ],
    { mask: ARM_R, fadeIn: 0.1, fadeOut: 0.3, minPlay: 0.8 },
  );
  return { cheer, point };
}
