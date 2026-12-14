// Fire pot clips (docs/GDD.md sections 3 and 5.6, Naffatun): the pot rides in the right fist before
// the hip. The aim brings it up to the chest where the left hand lights it, then winds up side on,
// the pot cocked behind the head and the left arm pointing at the target; the sim's 'fire' snaps it
// over in an overhand throw with a step onto the front foot and a follow-through down across the
// body. The reload takes a new pot from the satchel at the left hip. Times in seconds.

import { Ease, makeClip, type ActSpec } from './act';
import type { ArmGoal, V3 } from './armIk';
import { LUNGE, SHIELD_GUARD, spec, STANCE, type SetCtx } from './clipKit';
import type { RangedClips } from './clipsRanged';
import { freeHandMelee } from './clipsSling';

const { Smooth, Out, In, Snap } = Ease;

/** Sim time into the fire clip at which the pot leaves the hand (render hides the pot in hand). */
export const THROW_RELEASE = 0.07;
/** Reload clip time at which a new pot is in the hand (render shows it again). */
export const THROW_TAKE = 0.55;

export function throwClips(ctx: SetCtx): RangedClips {
  const hand = (p: V3): ArmGoal => ({ fist: p, elbow: [-0.6, -1, 0] });
  const handOut = (p: V3): ArmGoal => ({ fist: p, elbow: [-1, -0.2, 0] });
  const free = (p: V3, elbow: V3 = [0.5, -1, 0]): ArmGoal => (ctx.shield ? SHIELD_GUARD : { fist: p, elbow });

  const readyBody = spec(STANCE, { torso: [5, -10, 0], head: [-3, 8, 0] });
  const pot: V3 = [-0.2, 1.0, 0.21];
  const readyA: ActSpec = spec(readyBody, { armR: hand(pot), armL: free([0.12, 1.04, 0.22]) });
  const readyB: ActSpec = spec(readyBody, { torso: [6, -9, 1], armR: hand([-0.2, 0.99, 0.21]), armL: free([0.12, 1.03, 0.22]) });
  const ready = makeClip(
    'throw.ready',
    ctx,
    [
      [0, Smooth, readyA],
      [1.3, Smooth, readyB],
      [2.6, Smooth, readyA],
    ],
    { cyclic: true, fadeIn: 0.25, fadeOut: 0.3 },
  );

  // Light it at the chest (the left hand strikes the wick), then wind up side on.
  const lightBody = spec(STANCE, { torso: [10, -4, 0], head: [18, 4, 0] });
  const windBody = spec(STANCE, { pelvis: [0, -24, 0], torso: [-8, -36, 0], head: [-4, 46, 0], thighL: [-16], shinL: [14], thighR: [12], shinR: [16], offset: [0, 0, -0.05] });
  const cock: V3 = [-0.24, 1.62, -0.3];
  const point = free([0.24, 1.44, 0.5], [0.4, -1, 0]);
  const aim = makeClip(
    'throw.windup',
    ctx,
    [
      [0, Smooth, readyA],
      [0.25, Smooth, spec(lightBody, { armR: hand([-0.07, 1.2, 0.3]), armL: free([0.05, 1.25, 0.33]) })],
      [0.42, Snap, spec(lightBody, { head: [20, 2, 0], armR: hand([-0.07, 1.2, 0.3]), armL: free([0.08, 1.2, 0.38]) })],
      [0.78, In, spec(windBody, { armR: handOut(cock), armL: point })],
      [1.0, Smooth, spec(windBody, { torso: [-9, -37, 0], armR: handOut([-0.25, 1.6, -0.32]), armL: point })],
    ],
    { hold: true, fadeIn: 0.12, fadeOut: 0.3 },
  );

  // Overhand throw: the arm whips over the shoulder, the weight onto the front foot.
  const wound = aim.keys[aim.keys.length - 1]!.pose;
  const fire = makeClip(
    'throw.overhand',
    ctx,
    [
      [0, Smooth, wound],
      [THROW_RELEASE, Snap, spec(LUNGE, { pelvis: [2, -4, 0], torso: [8, 8, 0], head: [-8, 12, 0], armR: handOut([-0.12, 1.8, 0.34]), armL: free([0.25, 1.06, -0.04], [0.6, -1, 0]) })],
      [0.24, Out, spec(LUNGE, { pelvis: [4, 8, 0], torso: [24, 22, 0], head: [-12, 0, 0], armR: hand([0.1, 0.98, 0.4]), armL: free([0.26, 1.02, -0.08], [0.6, -1, 0]) })],
      [0.55, Smooth, spec(STANCE, { torso: [10, 4, 0], head: [-4, 4, 0], armR: hand([-0.1, 1.0, 0.3]), armL: free([0.14, 1.02, 0.2]) })],
      [0.9, Smooth, readyA],
    ],
    { fadeIn: 0.03, fadeOut: 0.25, minPlay: 0.3 },
  );

  // Reload: the right hand crosses to the satchel at the left hip, takes a pot and brings it back.
  const reach = spec(STANCE, { torso: [12, 22, 0], head: [20, 20, 0] });
  const reload = makeClip(
    'throw.take',
    ctx,
    [
      [0, Smooth, readyA],
      [0.35, Smooth, spec(reach, { armR: hand([0.26, 1.0, 0.16]), armL: free([0.28, 1.1, 0.24], [0.7, -1, 0]) })],
      [THROW_TAKE, Out, spec(reach, { torso: [14, 22, 0], armR: hand([0.28, 0.96, 0.14]), armL: free([0.28, 1.1, 0.24], [0.7, -1, 0]) })],
      [0.95, Smooth, spec(readyBody, { torso: [8, 2, 0], head: [10, 4, 0], armR: hand([-0.12, 1.06, 0.26]), armL: free([0.12, 1.04, 0.22]) })],
      [1.4, Smooth, readyA],
    ],
    { hold: true, fadeIn: 0.15, fadeOut: 0.3 },
  );

  // Melee: the free fist jabs and the pot hand clubs overhand.
  return { ready, ...freeHandMelee(ctx, 'throw', readyA, (p) => hand(p)), aim, fire, reload: [reload] };
}
