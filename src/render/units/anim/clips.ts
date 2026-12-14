// Locomotion and idle clips, authored as strong key poses (docs/GDD.md section 3, docs/TECH.md section 11).
// Gait cycles start at left heel strike; the second half is the first half mirrored.

import { bakeLoop, key, mirroredCycle, type Clip } from './clip';
import { measureGait, type Gait } from './gait';

/** Seconds per idle loop. */
export const IDLE_PERIOD_S = 6;

/** Walk: heel strike, loading, mid stance, terminal stance. Leg angles keep the stance foot planted. */
export const WALK: Clip = bakeLoop(
  mirroredCycle([
    key(0, {
      thighL: [-20],
      shinL: [4],
      thighR: [13.5],
      shinR: [24],
      upperArmL: [16],
      forearmL: [-6],
      upperArmR: [-16],
      forearmR: [-20],
      pelvis: [0, -5, 0],
      torso: [3, 8, 0],
      head: [-2, -3, 0],
    }),
    key(0.125, {
      thighL: [-14.5],
      shinL: [13],
      thighR: [5],
      shinR: [52],
      upperArmL: [9],
      forearmL: [-7],
      upperArmR: [-9],
      forearmR: [-16],
      pelvis: [0, -3, 1.5],
      torso: [3, 5, -1.5],
      head: [-2, -2, 0],
      offset: [0.012, 0, 0],
    }),
    key(0.25, {
      thighL: [0],
      shinL: [5],
      thighR: [-16],
      shinR: [65],
      upperArmL: [0],
      forearmL: [-10],
      upperArmR: [0],
      forearmR: [-12],
      pelvis: [0, 0, 1.8],
      torso: [3, 0, -2],
      head: [-2, 0, 0],
      offset: [0.018, 0, 0],
    }),
    key(0.375, {
      thighL: [9.5],
      shinL: [6],
      thighR: [-23],
      shinR: [22],
      upperArmL: [-9],
      forearmL: [-14],
      upperArmR: [9],
      forearmR: [-8],
      pelvis: [0, 3, 1],
      torso: [3, -5, -1],
      head: [-2, 2, 0],
      offset: [0.01, 0, 0],
    }),
  ]),
  64,
);

/**
 * Short steps for slow speeds (settling into a slot, the inside of a wheel, wading). Its own key
 * poses: a scaled-down walk would drag the swing toe, since the rigid foot has no ankle. The swing
 * thigh comes well forward before the knee straightens, so the toe clears the stance foot, and the
 * pelvis barely rolls (a dropped swing hip costs clearance). Blends cleanly with the walk.
 */
export const SHORT: Clip = bakeLoop(
  mirroredCycle([
    key(0, {
      thighL: [-9],
      shinL: [3],
      thighR: [6],
      shinR: [26],
      upperArmL: [9],
      forearmL: [-7],
      upperArmR: [-9],
      forearmR: [-16],
      pelvis: [0, -3, 0],
      torso: [2, 5, 0],
      head: [-1, -2, 0],
    }),
    key(0.125, {
      thighL: [-6],
      shinL: [7],
      thighR: [-7],
      shinR: [60],
      upperArmL: [5],
      forearmL: [-8],
      upperArmR: [-5],
      forearmR: [-14],
      pelvis: [0, -2, 0.6],
      torso: [2, 3, -1],
      head: [-1, -1, 0],
      offset: [0.008, 0, 0],
    }),
    key(0.25, {
      thighL: [-1],
      shinL: [4],
      thighR: [-21],
      shinR: [63],
      upperArmL: [0],
      forearmL: [-10],
      upperArmR: [0],
      forearmR: [-12],
      pelvis: [0, 0, 0.8],
      torso: [2, 0, -1.5],
      head: [-1, 0, 0],
      offset: [0.012, 0, 0],
    }),
    key(0.375, {
      thighL: [4],
      shinL: [5],
      thighR: [-20],
      shinR: [16],
      upperArmL: [-5],
      forearmL: [-12],
      upperArmR: [5],
      forearmR: [-9],
      pelvis: [0, 2, 0.4],
      torso: [2, -3, -0.8],
      head: [-1, 1, 0],
      offset: [0.007, 0, 0],
    }),
  ]),
  64,
);

/** Run: strike, load, push, toe off, flight. Strong forward lean, pumping bent arms. */
export const RUN: Clip = bakeLoop(
  mirroredCycle([
    key(0, {
      thighL: [-24],
      shinL: [16],
      thighR: [6],
      shinR: [92],
      upperArmL: [30],
      forearmL: [-62],
      upperArmR: [-34],
      forearmR: [-88],
      pelvis: [0, -8, 0],
      torso: [12, 12, 0],
      head: [-10, -4, 0],
      offset: [0, -0.03, 0],
    }),
    key(0.1, {
      thighL: [-8],
      shinL: [32],
      thighR: [-18],
      shinR: [106],
      upperArmL: [18],
      forearmL: [-66],
      upperArmR: [-20],
      forearmR: [-84],
      pelvis: [0, -4, 3],
      torso: [13, 6, -2],
      head: [-10, -2, 0],
      offset: [0.01, -0.055, 0],
    }),
    key(0.22, {
      thighL: [8],
      shinL: [22],
      thighR: [-36],
      shinR: [84],
      upperArmL: [-2],
      forearmL: [-72],
      upperArmR: [2],
      forearmR: [-74],
      pelvis: [0, 2, 2],
      torso: [12, -2, -1],
      head: [-10, 1, 0],
      offset: [0.006, -0.01, 0],
    }),
    key(0.32, {
      thighL: [19],
      shinL: [26],
      thighR: [-40],
      shinR: [52],
      upperArmL: [-22],
      forearmL: [-84],
      upperArmR: [22],
      forearmR: [-64],
      pelvis: [0, 6, 0],
      torso: [11, -8, 0],
      head: [-10, 3, 0],
      offset: [0, 0.03, 0],
    }),
    key(0.42, {
      thighL: [16],
      shinL: [66],
      thighR: [-32],
      shinR: [24],
      upperArmL: [-32],
      forearmL: [-88],
      upperArmR: [32],
      forearmR: [-62],
      pelvis: [0, 8, 0],
      torso: [12, -11, 0],
      head: [-10, 4, 0],
      offset: [0, 0.01, 0],
    }),
  ]),
  64,
);

/** Idle: breathing, a slow weight shift side to side, glances and a small shoulder fidget. */
export const IDLE: Clip = bakeLoop(
  [
    key(0, {}),
    key(0.125, {
      torso: [-1.3, 1, -0.6],
      head: [0.6, 2, 0],
      upperArmL: [0, 0, 1.5],
      upperArmR: [0, 0, -1.5],
      pelvis: [0, 0, 0.8],
      offset: [0.012, 0, 0],
    }),
    key(0.25, {
      torso: [0.2, 1, -1.2],
      head: [1, 9, -1],
      upperArmL: [0, 0, 0.5],
      upperArmR: [0, 0, -0.5],
      pelvis: [0, 2, 1.6],
      thighR: [-3],
      shinR: [6],
      offset: [0.022, 0, 0],
    }),
    key(0.375, {
      torso: [0.5, 1, -1],
      head: [2, 6, 0],
      pelvis: [0, 2, 1.4],
      thighR: [-3],
      shinR: [6],
      offset: [0.018, 0, 0],
    }),
    key(0.5, {
      torso: [-0.6, 0, 0],
      head: [1.5, 0, 0],
      upperArmL: [0, 0, 1],
      upperArmR: [0, 0, -1],
    }),
    key(0.625, {
      torso: [-1.3, -1, 0.6],
      head: [0, -3, 0],
      upperArmL: [0, 0, 1.5],
      upperArmR: [0, 0, -1.5],
      pelvis: [0, 0, -0.8],
      offset: [-0.012, 0, 0],
    }),
    key(0.75, {
      torso: [0.4, -1, 1.2],
      head: [4, -6, 1],
      pelvis: [0, -2, -1.6],
      thighL: [-3],
      shinL: [6],
      offset: [-0.022, 0, 0],
    }),
    key(0.875, {
      torso: [0.8, -2, 0.6],
      head: [-1, -2, 0],
      upperArmL: [2, 0, 2],
      upperArmR: [-5, 0, -3],
      forearmR: [-8],
      pelvis: [0, -1, -0.8],
      offset: [-0.012, 0, 0],
    }),
    key(0.94, {
      head: [0, 1, 0],
      upperArmR: [-1, 0, -1],
    }),
  ],
  96,
  0.15,
);

/** Head leads a look over the flank, the shoulders follow, then settle. */
const WATCH = bakeLoop([
  key(0, {}),
  key(0.12, { torso: [-1.6, 1, -1], head: [0, 2], offset: [0.016, 0, 0] }),
  key(0.18, { torso: [-1, 2, -1], head: [-3, 23, -2], offset: [0.018, 0, 0] }),
  key(0.25, { torso: [0, 9, -2], head: [-5, 21, -2], upperArmR: [-5], pelvis: [0, 2, 1], offset: [0.026, 0, 0] }),
  key(0.33, { torso: [1, 8, -1], head: [-2, 17], upperArmR: [-4], pelvis: [0, 2, 1], offset: [0.022, 0, 0] }),
  key(0.39, { torso: [1, 4, -1], head: [2, -4], offset: [0.011, 0, 0] }),
  key(0.46, {}),
  key(0.64, { torso: [-1.6, -1, 1], head: [0, -2], offset: [-0.014, 0, 0] }),
  key(0.74, { torso: [-0.4, -3, 2], head: [6, -10, 1], pelvis: [0, -1, -1], thighL: [-3], shinL: [6], offset: [-0.026, 0, 0] }),
  key(0.84, { torso: [2, -2, 1], head: [2, -2], pelvis: [0, -1, -1], offset: [-0.018, 0, 0] }),
], 96, 0.35);

/** Relax onto one hip, glance down at the grip, roll the shoulder and straighten. */
const SETTLE = bakeLoop([
  key(0, {}),
  key(0.14, { torso: [-1.5, 2, -1], head: [1, 6], offset: [0.014, 0, 0] }),
  key(0.28, { torso: [1, 3, -1], head: [2, 1], offset: [0.01, 0, 0] }),
  key(0.38, { torso: [0, -1, 2], head: [0, -2, -1], pelvis: [0, -1, -2], thighL: [-4], shinL: [8], offset: [-0.032, 0, 0] }),
  key(0.47, { torso: [0, -2, 2], head: [12, -18], pelvis: [0, -2, -2], thighL: [-4], shinL: [8], offset: [-0.034, 0, 0] }),
  key(0.54, { torso: [2, -4, 4], head: [13, -16, -3], pelvis: [0, -2, -2], upperArmR: [-14, -4, -5], forearmR: [-21], thighL: [-4], shinL: [8], offset: [-0.034, 0, 0] }),
  key(0.62, { torso: [-2, 2, 1], head: [7, -8], pelvis: [0, 1, -1], upperArmR: [3, 0, -7], forearmR: [-5], offset: [-0.019, 0, 0] }),
  key(0.71, { torso: [1, 1, -1], head: [-2, 1], upperArmR: [2, 0, -1] }),
  key(0.83, { torso: [-1, 1], head: [1, 2] }),
], 96, 0.25);

/** Stable per soldier. All three loops use the same single interpolated lookup. */
export const IDLE_STYLES = [IDLE, WATCH, IDLE, SETTLE] as const;

/** Share of a float above the ground the foot plant pulls down while running (flight survives). */
export const RUN_PLANT = 0.35;

/** Walk timing: about 1.5 m per full cycle (two steps), feet planted. */
export const WALK_GAIT: Gait = measureGait(WALK, 1);
/** Short step timing: about 0.95 m per full cycle. */
export const SHORT_GAIT: Gait = measureGait(SHORT, 1);
/** Run timing: about 2.5 m per full cycle. */
export const RUN_GAIT: Gait = measureGait(RUN, RUN_PLANT);
