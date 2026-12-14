// Squad ability poses (play-test round 10b, docs/IDEAS_round10.md section 4): Set Spears, Charge! and
// England's Hollow Square (the outer row of a formed square kneels to aim and fire: the gun's aim and
// shot with the Set Spears kneel for legs).
// Set Spears: the front rank kneels with the spear butt planted (the family's brace pose with the legs
// put in a kneel on the right knee and the body lowered, so the fist and butt come down to the ground
// while the point stays raised at a horse's chest); the second rank stands and levels its spears over
// them (the fighting stance, held). Pikes already kneel in their brace, so they keep it. Charge!: the
// boosted charge leans the body further into the run (an additive delta over the charge carry,
// CombatLayer.applyCombat). Built from the clips already baked for the set, so no new arm solving.
// Japan's Kirikomi (play-test round 16): sword men cutting in run with the blade raised high over the
// head (one solved key, played in place of the charge carry while the squad's Kirikomi runs).

import { Bone, OFFSET, POSE_SIZE } from '../rig';
import type { ActClip } from './act';
import { ARM_R, Ease, makeClip } from './act';
import { ELBOW_OUT_R, SHIELD_GUARD, u, type SetCtx } from './clipKit';
import type { MeleeClips } from './clipsMelee';

const DEG = Math.PI / 180;
const { Smooth, Out } = Ease;

export interface AbilityClips {
  /** Set Spears, front rank: kneeling, butt planted (held). */
  readonly kneel: ActClip;
  /** Set Spears, second rank: standing, spear levelled over the front rank (held). */
  readonly level: ActClip;
  /**
   * Japan's Kirikomi (play-test round 16): the charge carry of a man cutting in, the blade raised high over
   * the head, edge to the front, ready to cut down (held). Sword sets only; other sets keep their charge.
   */
  readonly raised: ActClip;
}

/** Last key pose of a clip (its held pose). */
const lastPose = (c: ActClip): Float32Array => c.keys[c.keys.length - 1]!.pose;

/** Kneel on the right knee (as the pike brace), the body lowered. Degrees, offset in m. */
const KNEEL: ReadonlyArray<readonly [number, number, number, number]> = [
  [Bone.Pelvis, 8, -8, 0],
  [Bone.ThighL, -84, 0, 6],
  [Bone.ShinL, 86, 0, 0],
  [Bone.ThighR, 8, 0, -4],
  [Bone.ShinR, 94, 0, 0],
];
const KNEEL_DROP = -0.44;

/** The Set Spears poses of a melee set. `pike`: the brace is already a kneel. */
export function abilityClips(ctx: SetCtx, fight: MeleeClips, pike: boolean): AbilityClips {
  const ready = fight.ready.keys[0]!.pose;
  let kneel = fight.brace;
  if (!pike) {
    const braced = lastPose(fight.brace);
    const k = braced.slice();
    for (const [b, x, y, z] of KNEEL) {
      k[b * 3] = x * DEG;
      k[b * 3 + 1] = y * DEG;
      k[b * 3 + 2] = z * DEG;
    }
    // A touch more lean over the planted spear.
    k[Bone.Torso * 3] = k[Bone.Torso * 3]! + 8 * DEG;
    k[OFFSET + 1] = KNEEL_DROP;
    kneel = makeClip(
      `${fight.brace.name}.kneel`,
      ctx,
      [
        [0, Smooth, ready],
        [0.18, Smooth, braced],
        [0.45, Out, k],
      ],
      { hold: true, legsReplace: true, fadeIn: 0.12, fadeOut: 0.35 },
    );
  }
  const lv = ready.slice();
  // Square to the front and upright, the spear held level over the kneeling rank.
  lv[Bone.Torso * 3] = lv[Bone.Torso * 3]! - 4 * DEG;
  const level = makeClip(
    `${fight.ready.name}.level`,
    ctx,
    [
      [0, Smooth, ready],
      [0.3, Out, lv],
    ],
    { hold: true, fadeIn: 0.2, fadeOut: 0.35 },
  );
  return { kneel, level, raised: ctx.kind === 'sword' ? raisedClip(ctx) : fight.charge };
}

/** Kirikomi: the right fist above the head, the blade up and back over it; leaning into the run. */
const RAISED_FIST: readonly [number, number, number] = [-0.12, 1.9, 0.06];
const RAISED_AIM = u(0.04, 0.72, -0.7);

/** Kirikomi's raised blade (a held layer like the charge carry; a shield arm keeps its guard, a free arm swings with the run). */
function raisedClip(ctx: SetCtx): ActClip {
  const pose = {
    torso: [14, -6, 0] as const,
    head: [-14, 4, 0] as const,
    armR: { fist: RAISED_FIST, aim: RAISED_AIM, elbow: ELBOW_OUT_R },
    ...(ctx.shield ? { armL: SHIELD_GUARD } : {}),
  };
  return makeClip(
    'sword.kirikomi',
    ctx,
    [
      [0, Smooth, pose],
      [1, Smooth, pose],
    ],
    { hold: true, fadeIn: 0.25, fadeOut: 0.35, mask: ctx.shield ? undefined : ARM_R },
  );
}

/** Hollow Square: the outer row's kneeling aim (held) and shot. */
export interface KneelGunClips {
  readonly aim: ActClip;
  readonly fire: ActClip;
  readonly duck: ActClip;
}

/** A baked pose with the legs put in the Set Spears kneel and the body lowered; the upper body stays. */
function kneeled(pose: Float32Array): Float32Array {
  const k = pose.slice();
  for (const [b, x, y, z] of KNEEL) {
    if (b === Bone.Pelvis) continue;
    k[b * 3] = x * DEG;
    k[b * 3 + 1] = y * DEG;
    k[b * 3 + 2] = z * DEG;
  }
  k[OFFSET + 1] = KNEEL_DROP;
  return k;
}

/**
 * The gun's aim and shot, kneeling (Hollow Square's outer row): the aim goes down on the knee from the
 * standing port arms as it raises the piece; the shot stays down (the reload stands up again).
 */
export function kneelGunClips(ctx: SetCtx, aim: ActClip, fire: ActClip): KneelGunClips {
  const opts = (c: ActClip) => ({ hold: c.hold, legsReplace: true, fadeIn: c.fadeIn, fadeOut: c.fadeOut, minPlay: c.minPlay });
  // After the line fires, keep the gun out in front and fold over the forward leg.
  // Reuse the two-handed grip of the shot so neither hand slides off as the man dips.
  const duck = kneeled(lastPose(aim));
  duck[Bone.Torso * 3] = 29 * DEG;
  duck[Bone.Head * 3] = 21 * DEG;
  return {
    aim: makeClip(`${aim.name}.kneel`, ctx, aim.keys.map((k, i) => [k.t, k.ease, i === 0 ? k.pose : kneeled(k.pose)] as const), opts(aim)),
    fire: makeClip(`${fire.name}.kneel`, ctx, fire.keys.map((k) => [k.t, k.ease, kneeled(k.pose)] as const), opts(fire)),
    duck: makeClip('gun.duck', ctx, [[0, Smooth, lastPose(aim)], [0.36, Smooth, duck]], { hold: true, legsReplace: true }),
  };
}

/** Charge! lean: an additive delta (radians) pitching the body further into the run. */
export const CHARGE_LEAN: Float32Array = (() => {
  const p = new Float32Array(POSE_SIZE);
  p[Bone.Pelvis * 3] = 4 * DEG;
  p[Bone.Torso * 3] = 12 * DEG;
  p[Bone.Head * 3] = -10 * DEG;
  return p;
})();
