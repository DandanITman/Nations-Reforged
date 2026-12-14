// Field work clips of foot soldiers digging in (docs/TECH.md sections 24.4 and 30, GDD 10.4): a soldier
// has no tools, so he works with what he carries. A spearman or billman tamps with his shaft upright,
// driving the butt down into the earth round a stake; a swordsman or a gunner kneels and pounds with the
// pommel or the butt; an archer, slinger or thrower kneels and drives the stakes home with his fist (a
// stone in it). Each loops on the shared work beat (render/workBeat.ts): the blow at `hit`, the
// rest pose at `rest`. Engineers carry real tools and use the trade clips (clipsWork.ts).
// Arms are absolute, the body offsets over the standing pose; the kneel replaces the legs.

import { Ease, makeClip, type ActClip, type ActSpec } from './act';
import type { ArmGoal, V3 } from './armIk';
import { ELBOW_DOWN_R, ELBOW_OUT_R, spec, u, type SetCtx } from './clipKit';

const { Smooth, Out, Snap } = Ease;

/** A gun's butt reaches about this far below the fist (m): the visuals author 0.22 to 0.34. */
const GUN_BUTT = 0.3;
/** Shafts with less butt than this (m) behind the fist are worked kneeling, like a pommel. */
const SHORT_BUTT = 0.5;

/** Feet set apart, knees soft. */
const PLANT: ActSpec = { thighL: [-8, 0, 2], shinL: [10], thighR: [6, 0, -2], shinR: [8] };

/** Kneeling on the right knee, the left foot forward. */
const KNEEL: ActSpec = {
  pelvis: [6, -6, 0],
  thighL: [-82, 0, 6],
  shinL: [84],
  thighR: [6, 0, -4],
  shinR: [92],
  offset: [0, -0.44, 0],
};

/** A shield held out of the way at the left side, its face turned out and forward. */
const shieldAside = (y: number): ArmGoal => ({ fist: [0.27, y, 0.14], aim: u(0.72, 0.12, 0.68), elbow: [0.5, -1, 0] });
/** The free left hand holding the stake where the blow lands (kneeling). */
const HOLD_LOW: ArmGoal = { fist: [0.08, 0.46, 0.46], elbow: [0.4, -1, 0] };
/** A bow held upright at the left side, out of the way. */
const BOW_ASIDE: ArmGoal = { fist: [0.3, 0.64, 0.16], aim: [0, 1, 0], elbow: [0.6, -1, 0] };

/**
 * Standing tamp with a long shaft held upright (the tip back over the right shoulder, the butt down
 * and forward), raised and driven down from a crouch, the butt landing at the earth round the stake
 * (a short butt lands on the stake's head). `butt` is the shaft behind the right fist (m).
 */
function tamp(ctx: SetCtx, butt: number): ActClip {
  const d = u(0.04, 0.96, -0.26);
  // Aim the blow a hand's breadth into the earth: the fixed grip stops the fist a little short of it.
  const hitY = Math.min(1.42, Math.max(0.66, d[1] * butt - 0.08));
  const upY = Math.min(1.72, hitY + 0.56);
  const left = (y: number, z: number): ArmGoal => (ctx.shield ? shieldAside(Math.min(1.05, y - 0.15)) : { fist: [-0.06, y + 0.3, z + 0.02], onShaft: true, elbow: [0.3, -1, 0] });
  const pose = (fist: V3, body: ActSpec, elbow: V3 = ELBOW_DOWN_R): ActSpec => spec(body, { armR: { fist, aim: d, elbow }, armL: left(fist[1], fist[2]) });
  // Raised tall on straight legs, then driven down from a deep crouch: the shoulders sink with the
  // blow, as the fixed grip keeps the forearm from reaching low on its own.
  const upBody = spec(PLANT, { torso: [0, -8, 0], head: [6, 6, 0] });
  const hitBody = spec(PLANT, { pelvis: [10, 0, 0], torso: [24, -6, 0], head: [14, 4, 0], thighL: [-44, 0, 3], shinL: [62], thighR: [-30, 0, -3], shinR: [52] });
  const up = pose([-0.1, upY, 0.24], upBody, ELBOW_OUT_R);
  const hit = pose([-0.08, hitY, 0.3], hitBody);
  const settle = pose([-0.08, hitY + 0.04, 0.29], spec(hitBody, { torso: [23, -6, 0], thighL: [-42, 0, 3], shinL: [58], thighR: [-28, 0, -3], shinR: [48] }));
  const lift = pose([-0.09, hitY + 0.22, 0.27], spec(PLANT, { pelvis: [5, 0, 0], torso: [12, -7, 0], head: [9, 5, 0], thighL: [-22, 0, 2], shinL: [30], thighR: [-12, 0, -2], shinR: [24] }));
  return makeClip(
    'field.tamp',
    ctx,
    [
      [0, Smooth, up],
      [0.3, Snap, hit],
      [0.42, Out, settle],
      [0.66, Smooth, lift],
      [0.9, Smooth, up],
    ],
    { cyclic: true, fadeIn: 0.35, fadeOut: 0.3, hit: 0.3, rest: 0.42 },
  );
}

/**
 * Kneeling pound: the right fist (with a pommel, a gun butt or a stone in it) raised and brought down
 * on the stake before the left knee. `low` is the fist's height at the blow (m); `aim` points the held
 * item (null leaves it free); `left` is the left arm.
 */
function pound(ctx: SetCtx, name: string, low: number, aim: V3 | null, left: (y: number) => ArmGoal): ActClip {
  const hitY = low;
  const upY = hitY + (ctx.kind === 'gun' ? 0.47 : 0.38);
  const body = spec(KNEEL, { torso: [26, -8, 0], head: [14, 6, 0] });
  const arm = (fist: V3, elbow: V3 = ELBOW_DOWN_R): ArmGoal => (aim !== null ? { fist, aim, elbow } : { fist, elbow });
  const up = spec(body, { armR: arm([-0.16, upY, 0.3], ELBOW_OUT_R), armL: left(upY) });
  const hit = spec(body, { torso: [31, -2, 0] }, { armR: arm([-0.08, hitY, 0.38]), armL: left(hitY) });
  const rebound = spec(body, { torso: [30, -4, 0] }, { armR: arm([-0.1, hitY + 0.06, 0.37]), armL: left(hitY + 0.06) });
  return makeClip(
    name,
    ctx,
    [
      [0, Smooth, up],
      [0.28, Snap, hit],
      [0.38, Out, rebound],
      [0.72, Smooth, up],
    ],
    { cyclic: true, legsReplace: true, fadeIn: 0.4, fadeOut: 0.4, hit: 0.28, rest: 0.38 },
  );
}

/**
 * The field work clip of a foot soldier's weapon family, or null for families that never dig in
 * (riders, gun and engine crews) and for tools and staffs (their own work clips).
 */
export function fieldClips(ctx: SetCtx): ActClip | null {
  if (ctx.mounted) return null;
  const free = (): ArmGoal => HOLD_LOW;
  const guard = (y: number): ArmGoal => shieldAside(Math.max(0.5, Math.min(0.8, y - 0.1)));
  switch (ctx.kind) {
    case 'spear':
    case 'polearm': {
      const butt = ctx.buttR ?? 0;
      if (butt >= SHORT_BUTT) return tamp(ctx, butt);
      return pound(ctx, 'field.poundShaft', Math.max(0.45, butt + 0.1), u(0.04, 0.9, -0.42), ctx.shield ? guard : free);
    }
    case 'sword':
      // The blade forward and up, the pommel brought down onto the stake.
      return pound(ctx, 'field.pommel', 0.48, u(0.1, 0.5, 0.86), ctx.shield ? guard : free);
    case 'gun':
      // Muzzle up and back over the shoulder, the butt driven down onto the stake, both hands on the piece.
      return pound(ctx, 'field.butt', GUN_BUTT + 0.2, u(0.04, 0.88, -0.47), ctx.shield ? guard : (y) => ({ fist: [-0.06, y + 0.3, 0.3], onShaft: true, elbow: [0.3, -1, 0] }));
    case 'bow':
      return pound(ctx, 'field.fist', 0.44, null, () => BOW_ASIDE);
    case 'sling':
    case 'throw':
      return pound(ctx, 'field.fist', 0.44, null, ctx.shield ? guard : free);
    default:
      return null;
  }
}
