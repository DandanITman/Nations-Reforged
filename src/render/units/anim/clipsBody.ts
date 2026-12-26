// Whole-body clips (docs/GDD.md sections 3 and 9.5): the wound flinch, additive hit reactions,
// canned death falls for far soldiers, get-ups from the back and the front after a knockdown, the
// rider thrown back in the saddle, and the flee layer (weapon low, looking back). Times in seconds.

import { ARM_L, ARM_R, Ease, makeClip, type ActClip, type ActSpec } from './act';
import type { ArmGoal } from './armIk';
import { u, type SetCtx } from './clipKit';

export interface BodyClips {
  /** Wound flinch (the sim's 'hit' action): body only, arms keep their pose. */
  hit: ActClip;
  /** Additive reactions: a hard flinch (wounds) and a small jolt (blocked blows, glances). */
  flinch: ActClip;
  jolt: ActClip;
  evade: ActClip;
  /** Canned falls ending on the back, face down and crumpled on the left side. */
  fallBack: ActClip;
  fallFwd: ActClip;
  crumple: ActClip;
  /** Get-ups that start lying on the back or face down (root at the pelvis) and end standing. */
  getUpBack: ActClip;
  getUpFront: ActClip;
  /** A rider thrown back in the saddle by a braced charge (mounted knockdown). */
  saddleRock: ActClip;
  /** Running away: weapon low, glancing back over each shoulder. */
  flee: ActClip;
}

const { Smooth, Out, In, Snap } = Ease;

/** Lying on the back: body flat, arms spread on the ground, knees a little up. */
const SUPINE: ActSpec = {
  pelvis: [-88, 0, 0],
  torso: [-3, 0, 0],
  head: [-8, 10, 0],
  thighL: [-10, 0, 8],
  shinL: [16],
  thighR: [-22, 0, -6],
  shinR: [34],
  upperArmL: [-12, 0, 96],
  forearmL: [-30],
  upperArmR: [-8, 0, -70],
  forearmR: [-46],
};

/** Lying face down, head turned to the side, one arm up and one by the side. */
const PRONE: ActSpec = {
  pelvis: [86, 0, 0],
  torso: [2, 0, 0],
  head: [-14, 28, 0],
  thighL: [4, 0, 6],
  shinL: [8],
  thighR: [2, 0, -8],
  shinR: [26],
  upperArmL: [0, 0, 124],
  forearmL: [-34],
  upperArmR: [6, 0, -24],
  forearmR: [-20],
};

export function bodyClips(ctx: SetCtx): BodyClips {
  const hit = makeClip(
    'body.hit',
    ctx,
    [
      [0, Smooth, {}],
      [0.07, Snap, { pelvis: [-4], torso: [-18, 13, 8], head: [-18, 10, 0], thighL: [-6], shinL: [14], thighR: [-8], shinR: [16], offset: [-0.03, 0, -0.13] }],
      [0.23, Out, { torso: [-8, 5, 3], head: [7, 5, 0], thighL: [-12], shinL: [22], thighR: [-15], shinR: [29], offset: [-0.04, 0, -0.09] }],
      [0.42, Smooth, { torso: [6, -2, 0], head: [6, -3, 0], thighL: [-6], shinL: [10], thighR: [-6], shinR: [11] }],
      [0.6, Smooth, {}],
    ],
    { mask: 0, fadeIn: 0.03, fadeOut: 0.2, minPlay: 0.2 },
  );

  const flinch = makeClip(
    'react.flinch',
    ctx,
    [
      [0, Smooth, {}],
      [0.06, Snap, { torso: [-21, 14, 10], head: [-19, 11, -4], upperArmL: [-16], upperArmR: [-9], offset: [-0.06, 0, -0.13] }],
      [0.16, Out, { torso: [-9, 7, 7], head: [6, 5, -2], upperArmL: [-6], upperArmR: [-2], offset: [-0.035, 0, -0.1] }],
      [0.28, Smooth, { torso: [4, -3, -1], head: [4, -2, 0], offset: [0, 0, 0.012] }],
      [0.43, Smooth, {}],
    ],
    { additive: true },
  );
  const jolt = makeClip(
    'react.jolt',
    ctx,
    [
      [0, Smooth, {}],
      [0.05, Snap, { torso: [-11, 5, 3], head: [-8], upperArmL: [-8], upperArmR: [-8], forearmL: [-10], forearmR: [-10], offset: [0, 0, -0.07] }],
      [0.15, Out, { torso: [2, -3, 0], head: [4], upperArmL: [3], upperArmR: [3] }],
      [0.25, Smooth, {}],
    ],
    { additive: true },
  );

  // A near miss in a duel: slip the line, stay behind the guard, then spring back.
  const evade = makeClip('react.evade', ctx, [
    [0, Smooth, {}],
    [0.09, Out, { torso: [-12, -19, 11], head: [6, 13, -6], thighL: [-9], shinL: [16], thighR: [-18], shinR: [28], offset: [-0.08, 0, -0.12] }],
    [0.2, Smooth, { torso: [-5, -14, 8], head: [6, 10, -5], thighL: [-6], shinL: [11], thighR: [-12], shinR: [18], offset: [-0.05, 0, -0.09] }],
    [0.43, Smooth, {}],
  ], { additive: true });
  const fall = { legsReplace: true, fadeIn: 0.05, fadeOut: 0.2, hold: true };
  const fallBack = makeClip(
    'fall.back',
    ctx,
    [
      [0, Smooth, {}],
      [
        0.14,
        Out,
        {
          torso: [-18, 6, 4],
          head: [-24, 0, 0],
          thighL: [-8],
          shinL: [18],
          thighR: [-4],
          shinR: [14],
          upperArmL: [-50, 0, 30],
          forearmL: [-40],
          upperArmR: [-50, 0, -30],
          forearmR: [-40],
          offset: [0, 0, -0.04],
        },
      ],
      [
        0.42,
        In,
        {
          pelvis: [-48, 0, 0],
          torso: [-10],
          head: [-18],
          thighL: [-55],
          shinL: [70],
          thighR: [-45],
          shinR: [60],
          upperArmL: [-60, 0, 60],
          forearmL: [-30],
          upperArmR: [-60, 0, -60],
          forearmR: [-30],
          offset: [0, 0, -0.45],
        },
      ],
      [0.7, Out, { ...SUPINE, offset: [0, 0, -0.8] }],
      [0.9, Smooth, { ...SUPINE, head: [-12, 14, 0], offset: [0, 0, -0.82] }],
    ],
    fall,
  );
  const fallFwd = makeClip(
    'fall.forward',
    ctx,
    [
      [0, Smooth, {}],
      [0.14, Out, { torso: [16], head: [10], thighL: [-20], shinL: [35], thighR: [-16], shinR: [30], upperArmL: [-60, 0, 15], upperArmR: [-60, 0, -15], forearmL: [-20], forearmR: [-20] }],
      [
        0.42,
        In,
        {
          pelvis: [40],
          torso: [12],
          head: [-10],
          thighL: [-20],
          shinL: [50],
          thighR: [-10],
          shinR: [40],
          upperArmL: [-110, 0, 25],
          forearmL: [-15],
          upperArmR: [-110, 0, -25],
          forearmR: [-15],
          offset: [0, 0, 0.35],
        },
      ],
      [0.7, Out, { ...PRONE, offset: [0, 0, 0.8] }],
      [0.9, Smooth, { ...PRONE, head: [-16, 32, 0], offset: [0, 0, 0.82] }],
    ],
    fall,
  );
  const crumple = makeClip(
    'fall.crumple',
    ctx,
    [
      [0, Smooth, {}],
      [0.15, Out, { torso: [25], head: [20], thighL: [-40], shinL: [70], thighR: [-40], shinR: [70], upperArmL: [-20, 0, 10], upperArmR: [-20, 0, -10], offset: [0, 0, 0.05] }],
      [0.45, In, { pelvis: [10], torso: [35], head: [30], thighL: [-85], shinL: [140], thighR: [-85], shinR: [140], upperArmL: [-10, 0, 8], upperArmR: [-10, 0, -8], offset: [0, 0, 0.1] }],
      [
        0.78,
        Out,
        {
          pelvis: [10, 0, -80],
          torso: [20, 0, -5],
          head: [10, 0, -10],
          thighL: [-70],
          shinL: [100],
          thighR: [-60],
          shinR: [90],
          upperArmL: [-30, 0, 20],
          forearmL: [-40],
          upperArmR: [-60, 0, -10],
          forearmR: [-50],
          offset: [0.4, 0, 0.1],
        },
      ],
      [0.95, Smooth, { pelvis: [8, 0, -84], torso: [22, 0, -4], head: [14, 0, -14], thighL: [-70], shinL: [100], thighR: [-60], shinR: [90], upperArmL: [-30, 0, 20], forearmL: [-40], upperArmR: [-60, 0, -10], forearmR: [-50], offset: [0.42, 0, 0.1] }],
    ],
    fall,
  );

  const rise = { legsReplace: true, fadeIn: 0.05, fadeOut: 0.15 };
  const getUpBack = makeClip(
    'getup.back',
    ctx,
    [
      [0, Smooth, SUPINE],
      [0.32, Smooth, { pelvis: [-70], torso: [60], head: [10], thighL: [-30], shinL: [80], thighR: [-26], shinR: [70], upperArmL: [30, 0, 15], forearmL: [-10], upperArmR: [30, 0, -15], forearmR: [-10] }],
      [0.62, Out, { pelvis: [-10], torso: [40], head: [-10], thighL: [-95], shinL: [125], thighR: [-90], shinR: [120], upperArmL: [-60, 0, 10], forearmL: [-30], upperArmR: [-60, 0, -10], forearmR: [-30] }],
      [0.95, Smooth, { torso: [18], head: [-6], thighL: [-45], shinL: [60], thighR: [-42], shinR: [56], upperArmL: [-20, 0, 8], forearmL: [-30], upperArmR: [-20, 0, -8], forearmR: [-30] }],
      [1.25, Smooth, {}],
    ],
    rise,
  );
  const getUpFront = makeClip(
    'getup.front',
    ctx,
    [
      [0, Smooth, PRONE],
      [0.25, Smooth, { ...PRONE, head: [-30, 0, 0], upperArmL: [-70, 0, 20], forearmL: [-60], upperArmR: [-70, 0, -20], forearmR: [-60] }],
      [0.5, Smooth, { pelvis: [30], torso: [30], head: [-30], thighL: [-30], shinL: [90], thighR: [-30], shinR: [90], upperArmL: [-80, 0, 10], forearmL: [-10], upperArmR: [-80, 0, -10], forearmR: [-10] }],
      [0.85, Out, { pelvis: [5], torso: [25], head: [-10], thighL: [-85], shinL: [85], thighR: [-5], shinR: [95], upperArmL: [-30, 0, 10], forearmL: [-40], upperArmR: [-30, 0, -10], forearmR: [-40] }],
      [1.3, Smooth, {}],
    ],
    rise,
  );

  const saddleRock = makeClip(
    'rider.rock',
    ctx,
    [
      [0, Smooth, {}],
      [0.1, Snap, { pelvis: [-12], torso: [-38, 12, 10], head: [-28], upperArmL: [-120, 0, 40], forearmL: [-30], upperArmR: [-110, 0, -40], forearmR: [-30] }],
      [0.45, Out, { pelvis: [-8], torso: [-30, 10, 8], head: [-20], upperArmL: [-90, 0, 30], forearmL: [-30], upperArmR: [-90, 0, -30], forearmR: [-30] }],
      [1.0, Smooth, { torso: [-8], upperArmL: [-30, 0, 10], upperArmR: [-30, 0, -10] }],
      [1.6, Smooth, {}],
    ],
    { fadeIn: 0.04, fadeOut: 0.3, minPlay: 0.4 },
  );

  // Flee: the weapon arm low, the other arm free to pump; glances back over each shoulder.
  const bowSide = ctx.kind === 'bow';
  const low: ArmGoal = bowSide
    ? { fist: [0.26, 0.86, 0.14], aim: u(0.2, 0.9, 0.35) }
    : { fist: [-0.26, 0.9, 0.12], aim: fleeAim(ctx) };
  const arm = (s: ActSpec): ActSpec => (bowSide ? { ...s, armL: low } : { ...s, armR: low });
  const ahead = arm({ torso: [10], head: [-6] });
  const flee = makeClip(
    'flee',
    ctx,
    [
      [0, Smooth, ahead],
      [0.55, Smooth, arm({ torso: [6, -28, 0], head: [-4, -72, 0] })],
      [1.05, Smooth, ahead],
      [1.6, Smooth, ahead],
      [2.1, Smooth, arm({ torso: [6, 26, 0], head: [-4, 68, 0] })],
      [2.6, Smooth, ahead],
    ],
    { cyclic: true, mask: bowSide ? ARM_L : ARM_R, fadeIn: 0.4, fadeOut: 0.5 },
  );

  return { hit, flinch, jolt, evade, fallBack, fallFwd, crumple, getUpBack, getUpFront, saddleRock, flee };
}

/** The weapon's lowered direction while running away. */
function fleeAim(ctx: SetCtx): readonly [number, number, number] {
  switch (ctx.kind) {
    case 'spear':
      return u(0, 0.55, 0.84);
    case 'polearm':
    case 'rammer':
    // Guard animals never use humanoid clips (render/units/beast draws them).
    case 'bite':
    case 'crew':
      return u(0, 0.3, 0.95);
    case 'sling':
    case 'throw':
      return u(0, -0.35, 0.94);
    case 'sword':
      return u(0, -0.35, 0.94);
    case 'tool':
      return u(0, 0.45, 0.89);
    case 'staff':
      return u(0, 0.85, 0.52);
    case 'gun':
      return u(0, 0.75, 0.66);
    case 'lance':
      return u(0, 0.6, 0.8);
    case 'bow':
      return u(0, 1, 0);
  }
}
