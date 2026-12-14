// Melee clips per weapon family (docs/GDD.md sections 3 and 9.6): a fighting stance, swing and
// thrust variants with a readable wind-up, a snap strike and a follow-through, blocks, the spear
// brace and the charge carry. Arm poses are solved at bake time from fist targets and weapon
// directions (see armIk.ts); the weapon direction wins, so a fist target is where the hand would
// like to be. Pole weapons sit in the right fist at a fixed angle, so a level pole puts the right
// fist back by the hip (the rear hand) and the left hand rides ahead on the shaft. Times in seconds.

import { KIRIKOMI } from '../../../data/japan';
import { ARM_R, Ease, makeClip, type ActClip, type ActSpec, type KeyDef } from './act';
import type { ArmGoal, V3 } from './armIk';
import {
  at,
  BRACE_LEGS,
  CROUCH,
  ELBOW_DOWN_R,
  ELBOW_OUT_R,
  LUNGE,
  nudge,
  SHIELD_GUARD,
  SHIELD_HIGH,
  SHIELD_PUNCH,
  spec,
  STANCE,
  u,
  viaElbow,
  type SetCtx,
} from './clipKit';

/** Melee clips of one weapon family. */
export interface MeleeClips {
  ready: ActClip;
  /** Stance while serving a gun, not in a duel (gun crews), or null. */
  standby?: ActClip;
  swings: ActClip[];
  block: ActClip;
  brace: ActClip;
  charge: ActClip;
}

const { Smooth, Out, In, Snap, Linear } = Ease;

/** A staff-family item reaching less than this from the fist (m) is a book, not a shaft. */
const SHORT_ITEM = 0.5;

/** Right arm goal: fist at `p`, weapon along `d`. */
const grip = (p: V3, d: V3, elbow: V3 = ELBOW_DOWN_R): ArmGoal => ({ fist: p, aim: d, elbow });

/** Left hand on the right hand's shaft, as near `p` as the shaft passes. */
const onShaft = (p: V3): ArmGoal => ({ fist: p, onShaft: true, elbow: [0.25, -1, 0] });

/** Free left hand held up in a guard, for one-handed weapons without a shield. */
const FREE_GUARD: ArmGoal = { fist: [0.13, 1.16, 0.24], elbow: [0.3, -1, 0] };

/** Left arm for one-handed weapons: shield goal, or the free hand's guard. */
const offHand = (ctx: SetCtx, shield: ArmGoal = SHIELD_GUARD, free: ArmGoal = FREE_GUARD): ArmGoal =>
  ctx.shield ? shield : free;

/** A cyclic stance: a slow breath between two close poses. */
export function stanceLoop(name: string, ctx: SetCtx, a: ActSpec, b: ActSpec): ActClip {
  return makeClip(
    name,
    ctx,
    [
      [0, Smooth, a],
      [1.3, Smooth, b],
      [2.6, Smooth, a],
    ],
    { cyclic: true, fadeIn: 0.2, fadeOut: 0.3 },
  );
}

/** A one-key pose clip, used as a held layer (charge carries). */
export const poseClip = (name: string, ctx: SetCtx, s: ActSpec, mask?: number): ActClip =>
  makeClip(
    name,
    ctx,
    [
      [0, Smooth, s],
      [1, Smooth, s],
    ],
    { hold: true, fadeIn: 0.3, fadeOut: 0.35, mask },
  );

/** Swing timing shared by every family: strike at `hit`, a strike always plays to its follow-through. */
export function swingClip(name: string, ctx: SetCtx, keys: readonly KeyDef[], hit: number): ActClip {
  return makeClip(name, ctx, keys, { hit, fadeIn: 0.1, fadeOut: 0.22, minPlay: hit + 0.12 });
}

/** Block: up fast, take the blow, hold, back to the stance. */
export function blockClip(name: string, ctx: SetCtx, ready: ActSpec, up: ActSpec, impact: ActSpec): ActClip {
  return makeClip(
    name,
    ctx,
    [
      [0, Smooth, ready],
      [0.06, Snap, up],
      [0.13, Out, impact],
      [0.45, Smooth, up],
      [0.8, Smooth, ready],
    ],
    { fadeIn: 0.04, fadeOut: 0.2, minPlay: 0.18 },
  );
}

/** Held crouch (brace) from the stance. */
const braceClip = (name: string, ctx: SetCtx, ready: ActSpec, pose: ActSpec): ActClip =>
  makeClip(
    name,
    ctx,
    [
      [0, Smooth, ready],
      [0.35, Out, pose],
    ],
    { hold: true, legsReplace: true, fadeIn: 0.12, fadeOut: 0.35 },
  );

const WIND = spec(STANCE, { pelvis: [0, -14, 0], torso: [5, -30, 0], head: [-4, 26, 0], offset: [0, 0, -0.065] });
const STRIKE = spec(LUNGE, { torso: [18, 6, 0], head: [-12, 0, 0], offset: [0, 0, 0.15] });
const FOLLOW = spec(LUNGE, { torso: [21, 8, 0], head: [-12, 0, 0], offset: [0, 0, 0.2] });

/** Kirikomi: cut clean through the guard and reverse along the other diagonal. The end of
 * the draw is the wind-up for the return, so the fighter never resets between the cuts. */
export function rushClips(ctx: SetCtx): readonly [ActClip, ActClip] | null {
  if (ctx.mounted || (ctx.kind !== 'sword' && ctx.kind !== 'polearm')) return null;
  const cut = (fist: V3, aim: V3, body: ActSpec): ActSpec => spec(body, {
    armR: grip(fist, aim, ELBOW_OUT_R),
    armL: ctx.shield ? SHIELD_GUARD : ctx.kind === 'polearm' ? onShaft([0.06, 1.21, 0.36])
      : { fist: [0.41, 1.06, -0.13], elbow: [0.6, -1, 0] },
  });
  const high = cut([-0.28, 1.69, 0.09], u(-0.54, 0.67, -0.5),
    spec(WIND, { torso: [8, -29, 5], head: [-7, 31, -5] }));
  const wide = cut([-0.52, 1.46, 0.38], u(-0.89, 0.34, 0.33),
    spec(STANCE, { torso: [16, -17, 6], head: [-12, 19, -6] }));
  const through = cut([-0.1, 1.26, 0.8], u(0.06, -0.2, 1),
    spec(STRIKE, { torso: [19, 11, 4], head: [-15, -8, -4], offset: [0, -0.04, 0.22] }));
  const low = cut([0.21, 1.02, 0.61], u(0.98, -0.22, 0.01),
    spec(FOLLOW, { torso: [17, 36, -9], head: [-10, -24, 7], offset: [0.06, -0.06, 0.18] }));
  const rise = cut([-0.09, 1.15, 0.8], u(-0.05, 0.27, 1),
    spec(STRIKE, { torso: [14, 1, -4], head: [-9, 3, 4], offset: [-0.03, -0.05, 0.26] }));
  const finish = cut([-0.51, 1.53, 0.32], u(-0.88, 0.46, -0.04),
    spec(FOLLOW, { torso: [4, -29, 7], head: [-4, 24, -6] }));
  const { swingHit: hit, swingDur: end } = KIRIKOMI;
  const opts = { hit, minPlay: hit + 0.075, fadeIn: 0.055, fadeOut: 0.12 };
  return [
    makeClip('kirikomi.draw', ctx, [
      [0, Smooth, high], [hit - 0.075, In, wide], [hit, Linear, through],
      [hit + 0.092, Out, low], [end, Smooth, low],
    ], opts),
    makeClip('kirikomi.return', ctx, [
      [0, Smooth, low], [hit - 0.105, Smooth, low], [hit, In, rise],
      [hit + 0.095, Out, finish], [end, Smooth, high],
    ], opts),
  ];
}

// ---------------------------------------------------------------- pole weapons: spear, polearm, rammer

/**
 * Spear and other poles held with the right fist as the rear hand. `two` puts the left hand on the
 * shaft ahead; with a shield the left arm covers instead.
 */
function pole(ctx: SetCtx, name: string, brace: { d: V3; fist: V3 }): MeleeClips {
  const pose = (rp: V3, d: V3, lead: V3, body: ActSpec, shield: ArmGoal = SHIELD_GUARD): ActSpec =>
    spec(body, { armR: grip(rp, d), armL: ctx.shield ? shield : onShaft(lead) });
  const readyBody = spec(STANCE, { torso: [8, -18, 0], head: [-5, 16, 0] });
  const d0 = u(0, 0.22, 1);
  const r0: V3 = [-0.22, 0.98, -0.15];
  const lead0: V3 = [-0.12, 1.1, 0.36];
  const readyA = pose(r0, d0, lead0, readyBody);
  const readyB = pose(nudge(r0, 0, 0.05, -0.08), u(-0.06, 0.09, 1), lead0, spec(readyBody, { torso: [13, -22, 1], head: [-9, 20, 0] }));
  const ready = stanceLoop(`${name}.ready`, ctx, readyA, readyB);

  // Accelerate through contact, then ease the follow-through into the guard.
  const high = swingClip(
    `${name}.thrust`,
    ctx,
    [
      [0, Smooth, readyA],
      [0.26, In, pose([-0.22, 0.98, -0.38], u(0, 0.24, 1), lead0, WIND)],
      [0.36, In, pose([-0.18, 0.96, 0.06], u(0, 0.14, 1), lead0, STRIKE, SHIELD_PUNCH)],
      [0.5, Out, pose([-0.18, 0.96, 0.08], u(0, 0.14, 1), lead0, FOLLOW, SHIELD_PUNCH)],
      [0.95, Smooth, readyA],
    ],
    0.36,
  );

  // Low thrust at the legs, sinking into the front knee.
  const lowLead: V3 = [-0.12, 1.0, 0.38];
  const low = swingClip(
    `${name}.thrustLow`,
    ctx,
    [
      [0, Smooth, readyA],
      [0.28, In, pose([-0.22, 0.94, -0.34], u(0, -0.02, 1), lowLead, spec(WIND, { torso: [10, -28, 0], thighL: [-18], shinL: [22], thighR: [6], shinR: [16] }))],
      [0.39, In, pose([-0.18, 0.9, 0.04], u(0, -0.14, 1), lowLead, spec(STRIKE, { torso: [24, 4, 0], thighL: [-34], shinL: [42] }), SHIELD_PUNCH)],
      [0.52, Out, pose([-0.18, 0.9, 0.05], u(0, -0.15, 1), lowLead, spec(FOLLOW, { torso: [25, 6, 0], thighL: [-34], shinL: [42] }), SHIELD_PUNCH)],
      [1.0, Smooth, readyA],
    ],
    0.39,
  );

  // A feint jab, then the real one.
  const double = swingClip(
    `${name}.doubleJab`,
    ctx,
    [
      [0, Smooth, readyA],
      [0.14, In, pose([-0.22, 0.98, -0.3], d0, lead0, spec(readyBody, { torso: [6, -24, 0] }))],
      [0.22, In, pose([-0.2, 0.97, -0.08], d0, lead0, spec(readyBody, { torso: [12, -8, 0] }))],
      [0.36, Smooth, pose([-0.22, 0.98, -0.36], d0, lead0, WIND)],
      [0.46, In, pose([-0.18, 0.96, 0.06], u(0, 0.16, 1), lead0, STRIKE, SHIELD_PUNCH)],
      [0.58, Out, pose([-0.18, 0.96, 0.07], u(0, 0.16, 1), lead0, FOLLOW, SHIELD_PUNCH)],
      [1.0, Smooth, readyA],
    ],
    0.46,
  );

  // Parry: sweep the point across to the left and up, or take the blow on the shield.
  const up = ctx.shield
    ? pose(nudge(r0, 0, 0, -0.08), d0, lead0, spec(STANCE, { torso: [6, -10, 0], head: [8, 6, 0] }), SHIELD_HIGH)
    : pose([-0.2, 1.04, 0.12], u(0.45, 0.45, 0.9), [0.0, 1.24, 0.42], spec(STANCE, { torso: [3, 10, 0], head: [-4, -4, 0] }));
  const impact = ctx.shield
    ? pose(nudge(r0, 0, 0, -0.1), d0, lead0, spec(STANCE, { torso: [0, -8, 0], head: [6, 6, 0] }), SHIELD_PUNCH)
    : pose([-0.2, 1.05, 0.08], u(0.5, 0.5, 0.86), [0.02, 1.27, 0.38], spec(STANCE, { torso: [-2, 12, 0], head: [-8, -4, 0] }));
  const block = blockClip(`${name}.block`, ctx, readyA, up, impact);

  // Brace: set low against a charge, legs deep.
  const braceBody = spec(BRACE_LEGS, { torso: [22, -16, 0], head: [-24, 14, 0] });
  const braceLead: V3 = [0.0, 1.06, 0.36];
  const bracePose = pose(brace.fist, brace.d, braceLead, braceBody, { fist: [0.1, 1.08, 0.38], aim: u(0.15, 0.12, 1) });
  const braced = braceClip(`${name}.brace`, ctx, readyA, bracePose);

  // Charge: levelled at the hip, leaning in.
  const charge = poseClip(`${name}.charge`, ctx, pose([-0.2, 0.96, -0.08], u(0, 0.05, 1), lead0, { torso: [14, -10, 0], head: [-14, 8, 0] }));
  // Polearms (bills, naginata, partisans) also cut: big two-handed chops and slashes.
  const swings = name === 'polearm' ? [high, cuts(ctx, readyA), ...bigCuts(ctx, readyA)] : [high, low, double];
  // Pull the point up and away, then drop it over the opposing guard with the whole shoulder.
  if (name === 'spear') swings.push(swingClip('spear.overhand', ctx, [
    [0, Smooth, readyA],
    [0.2, Smooth, pose([-0.36, 1.28, -0.21], u(-0.1, 0.4, 1), [-0.18, 1.45, 0.32], WIND)],
    [0.32, Out, pose([-0.33, 1.56, -0.17], u(0.07, 0.05, 1), [-0.1, 1.51, 0.33], spec(WIND, { torso: [-6, -23, 0] }), SHIELD_HIGH)],
    [0.47, In, pose([-0.22, 1.4, 0.24], u(0.12, -0.2, 1), [0, 1.36, 0.49], STRIKE, SHIELD_PUNCH)],
    [0.58, Out, pose([-0.22, 1.3, 0.25], u(0.15, -0.27, 1), [0, 1.28, 0.51], FOLLOW, SHIELD_PUNCH)],
    [1.07, Smooth, readyA],
  ], 0.47));
  if (name !== 'rammer') return { ready, swings, block, brace: braced, charge };
  // Gun crews stand by the gun with the rammer upright at the side, ready to serve.
  const upright = u(0, 0.97, 0.24);
  const restBody = spec(STANCE, { pelvis: [0, -4, 0], torso: [4, -6, 0], head: [-3, 6, 0] });
  const restA = pose([-0.24, 1.0, 0.08], upright, [-0.2, 1.32, 0.16], restBody);
  const restB = pose([-0.24, 0.99, 0.08], upright, [-0.2, 1.31, 0.16], spec(restBody, { torso: [5, -5, 1] }));
  const standby = stanceLoop('rammer.standby', ctx, restA, restB);
  return { ready, standby, swings, block, brace: braced, charge };
}

/**
 * The right arm of a pole held in its fixed grip, placed by the elbow (see viaElbow): the upper arm
 * leaves the shoulder along `upper`, the forearm turns toward `fore`, the item points along `d`.
 */
const poleArm = (ctx: SetCtx, body: ActSpec, upper: V3, d: V3, fore: V3): ArmGoal => viaElbow(ctx, body, upper, d, fore);

/** A polearm's rising cut: blade low behind on the right, swept up through the target past the right side. */
function cuts(ctx: SetCtx, readyA: ActSpec, name = 'polearm'): ActClip {
  const key = (body: ActSpec, upper: V3, d: V3, fore: V3, lead: V3): ActSpec =>
    spec(body, { armR: poleArm(ctx, body, upper, d, fore), armL: ctx.shield ? SHIELD_PUNCH : onShaft(lead) });
  const wind = spec(STANCE, { torso: [6, -24, 0], head: [-4, 20, 0] });
  const strike = spec(LUNGE, { torso: [12, 6, 0], head: [-8, -4, 0] });
  const follow = spec(LUNGE, { torso: [8, 8, 0], head: [-10, -6, 0] });
  return swingClip(
    `${name}.rising`,
    ctx,
    [
      [0, Smooth, readyA],
      [0.28, In, key(wind, u(-0.35, -0.9, 0.1), u(-0.12, -0.45, -0.88), u(0.3, 0.2, 0.9), [-0.22, 1.1, 0.3])],
      [0.4, In, key(strike, u(-0.45, -0.45, 0.75), u(-0.08, 0.6, 0.8), u(0.3, -0.9, 0), [-0.22, 0.98, 0.08])],
      [0.53, Out, key(follow, u(-0.5, -0.2, 0.84), u(-0.1, 0.75, 0.65), u(0.3, -0.9, 0), [-0.24, 1.08, 0.08])],
      [1.0, Smooth, readyA],
    ],
    0.4,
  );
}

/**
 * Big two-handed cuts of a pole weapon held with the right fist up the haft and the left hand down
 * by the butt: an overhead chop from over the right shoulder, and a diagonal slash from high right
 * to low left. The right elbow stays out to the side, so the butt passes outside the body. With a
 * shield the left arm covers instead and the blow is one-handed.
 */
function bigCuts(ctx: SetCtx, readyA: ActSpec, name = 'polearm'): ActClip[] {
  const key = (body: ActSpec, upper: V3, d: V3, fore: V3, lead: V3, strike = false): ActSpec =>
    spec(body, {
      armR: poleArm(ctx, body, upper, d, fore),
      armL: ctx.shield ? (strike ? SHIELD_PUNCH : SHIELD_GUARD) : { fist: lead, onShaft: true, elbow: [0.4, -0.8, 0] },
    });
  const raise = spec(STANCE, { pelvis: [0, -6, 0], torso: [-4, -12, 0], head: [-6, 10, 0] });
  const over = spec(STANCE, { pelvis: [0, -6, 0], torso: [-10, -16, 0], head: [-8, 12, 0] });
  const hit = spec(LUNGE, { torso: [24, 4, 0], head: [-12, 0, 0] });
  const down = spec(LUNGE, { torso: [28, 6, 0], head: [-12, 0, 0] });
  const chop = swingClip(
    `${name}.chop`,
    ctx,
    [
      [0, Smooth, readyA],
      // Up the right side first, so the head never crosses the face.
      [0.16, Smooth, key(raise, u(-0.7, -0.1, 0.4), u(-0.25, 0.95, 0.05), u(0.3, 0.5, 0.6), [-0.24, 1.1, 0.24])],
      [0.32, In, key(over, u(-0.6, 0.65, 0.2), u(-0.05, 0.5, -0.86), u(0.4, 0.5, 0.5), [-0.2, 1.4, 0.24])],
      [0.44, In, key(hit, u(-0.4, -0.25, 0.88), u(0.12, -0.42, 0.9), u(0.3, -0.7, -0.5), [-0.22, 1.24, 0.12], true)],
      [0.58, Out, key(down, u(-0.4, -0.45, 0.8), u(0.1, -0.74, 0.66), u(0.3, -0.6, -0.6), [-0.22, 1.18, 0.12], true)],
      [1.1, Smooth, readyA],
    ],
    0.44,
  );
  const wind = spec(WIND, { torso: [-2, -34, 0], head: [-4, 28, 0] });
  const across = spec(LUNGE, { torso: [16, 18, 0], head: [-8, -8, 0] });
  const through = spec(LUNGE, { torso: [18, 28, 0], head: [-8, -12, 0] });
  const slash = swingClip(
    `${name}.slash`,
    ctx,
    [
      [0, Smooth, readyA],
      [0.14, Smooth, key(raise, u(-0.7, -0.1, 0.4), u(-0.25, 0.95, 0.05), u(0.3, 0.5, 0.6), [-0.24, 1.1, 0.24])],
      [0.3, In, key(wind, u(-0.75, 0.45, -0.1), u(-0.48, 0.55, -0.68), u(0.5, 0.6, 0.4), [-0.2, 1.3, 0.16])],
      [0.42, In, key(across, u(-0.3, -0.35, 0.88), u(0.62, -0.2, 0.76), u(0.4, -0.6, -0.4), [-0.16, 1.16, 0.2], true)],
      [0.56, Out, key(through, u(-0.05, -0.5, 0.86), u(0.86, -0.44, 0.26), u(0.3, -0.6, -0.5), [-0.06, 1.06, 0.26], true)],
      [1.05, Smooth, readyA],
    ],
    0.42,
  );
  return [chop, slash];
}

/**
 * Axes (Dane axes, battle axes) in the polearm family: a high guard with the head up by the left
 * shoulder, then only cuts: the overhead chop, the diagonal slash, a rising backhand and the
 * rising cut. The haft is short, so the left hand works down by the butt.
 */
function axe(ctx: SetCtx, brace: { d: V3; fist: V3 }): MeleeClips {
  const key = (body: ActSpec, upper: V3, d: V3, fore: V3, lead: V3, shield: ArmGoal = SHIELD_GUARD): ActSpec =>
    spec(body, { armR: poleArm(ctx, body, upper, d, fore), armL: ctx.shield ? shield : { fist: lead, onShaft: true, elbow: [0.4, -1, 0] } });
  const readyBody = spec(STANCE, { torso: [6, -12, 0], head: [-4, 12, 0] });
  const readyA = key(readyBody, u(-0.4, -0.88, 0.25), u(0.3, 0.8, 0.52), u(0.3, -0.5, 0.8), [-0.2, 0.92, 0.12]);
  const readyB = key(spec(readyBody, { torso: [7, -11, 1] }), u(-0.4, -0.88, 0.24), u(0.3, 0.8, 0.52), u(0.3, -0.5, 0.8), [-0.2, 0.92, 0.12]);
  const ready = stanceLoop('axe.ready', ctx, readyA, readyB);
  const [chop, slash] = bigCuts(ctx, readyA, 'axe');
  const twist = spec(STANCE, { torso: [6, 28, 0], head: [-4, -20, 0] });
  const reach = spec(LUNGE, { torso: [12, -16, 0], head: [-8, 10, 0] });
  const after = spec(LUNGE, { torso: [10, -22, 0], head: [-8, 14, 0] });
  const back = swingClip(
    'axe.backhand',
    ctx,
    [
      [0, Smooth, readyA],
      [0.28, In, key(twist, u(0.2, -0.75, 0.62), u(0.86, 0.32, -0.4), u(0.5, 0.3, -0.2), [-0.1, 1.02, 0.34])],
      [0.4, In, key(reach, u(-0.3, -0.2, 0.93), u(-0.6, 0.35, 0.72), u(0.4, -0.7, -0.3), [-0.06, 1.18, 0.42], SHIELD_PUNCH)],
      [0.47, Linear, key(after, u(-0.36, -0.08, 0.93), u(-0.74, 0.38, 0.55), u(0.35, -0.75, -0.3), [-0.1, 1.24, 0.46], SHIELD_PUNCH)],
      [0.56, Out, key(after, u(-0.42, 0.02, 0.9), u(-0.82, 0.42, 0.38), u(0.3, -0.8, -0.3), [-0.12, 1.28, 0.48], SHIELD_PUNCH)],
      [1.0, Smooth, readyA],
    ],
    0.4,
  );
  const guard = spec(STANCE, { torso: [0, -4, 0], head: [8, 2, 0] });
  const struck = spec(STANCE, { torso: [-5, -4, 0], head: [8, 2, 0] });
  const up = key(guard, u(-0.55, -0.2, 0.8), u(1, 0.2, 0.06), u(0.2, 0.7, 0.2), [0.14, 1.5, 0.3], SHIELD_HIGH);
  const impact = key(struck, u(-0.55, -0.15, 0.8), u(1, 0.22, 0.04), u(0.2, 0.7, 0.2), [0.14, 1.53, 0.26], SHIELD_PUNCH);
  const block = blockClip('axe.block', ctx, readyA, up, impact);
  const braceBody = spec(BRACE_LEGS, { torso: [20, -14, 0], head: [-22, 12, 0] });
  const braced = braceClip('axe.brace', ctx, readyA, spec(braceBody, { armR: grip(brace.fist, brace.d), armL: ctx.shield ? SHIELD_GUARD : onShaft([0.0, 1.0, 0.3]) }));
  const run = { torso: [12, -8, 0], head: [-12, 6, 0] } as const;
  const charge = poseClip('axe.charge', ctx, key(run, u(-0.6, 0.2, 0.3), u(-0.08, 0.6, -0.8), u(0.4, 0.6, 0.5), [-0.1, 1.44, 0.24]));
  return { ready, swings: [chop, slash, back, cuts(ctx, readyA, 'axe')], block, brace: braced, charge };
}

/**
 * Pikes (spear family, melee 'pike'): carried upright, levelled low at the right hip for the ready,
 * side on, the right forearm hanging under the shaft and the left hand well forward on it, so the
 * long butt runs back outside the right hip and never through the body. Thrusts are pushes: the rear
 * hand draws back along the shaft and drives it through the front hand (at the chest, at the legs,
 * or a feint and a push). The brace kneels on the right knee with the butt set in the ground behind
 * the right foot and the point raised to a horse's chest.
 */
function pike(ctx: SetCtx): MeleeClips {
  const key = (body: ActSpec, upper: V3, d: V3, lead: V3, shield: ArmGoal = SHIELD_GUARD, fore: V3 = u(0.05, -1, 0.1)): ActSpec =>
    spec(body, { armR: poleArm(ctx, body, upper, d, fore), armL: ctx.shield ? shield : { fist: lead, onShaft: true, elbow: [0.4, -1, 0] } });
  const readyBody = spec(STANCE, { pelvis: [0, -14, 0], torso: [14, -16, 0], head: [-12, 26, 0] });
  const level = u(0.05, 0.06, 1);
  const lead0: V3 = [-0.24, 1.0, 0.46];
  const readyA = key(readyBody, u(-0.35, -0.75, 0.55), level, lead0);
  const readyB = key(spec(readyBody, { torso: [15, -15, 1] }), u(-0.35, -0.76, 0.54), level, lead0);
  const ready = stanceLoop('pike.ready', ctx, readyA, readyB);

  const draw = spec(readyBody, { pelvis: [0, -18, 0], torso: [10, -20, 0], thighR: [10], shinR: [8], offset: [0, 0, -0.05] });
  const drive = spec(LUNGE, { pelvis: [4, -10, 0], torso: [22, -8, 0], head: [-16, 20, 0] });
  const driven = spec(drive, { torso: [23, -7, 0] });
  const drawn = key(draw, u(-0.28, -0.92, -0.2), u(0.05, 0.08, 1), lead0);
  // Push at the chest: the rear hand draws back along the shaft, then drives it through the front hand.
  const high = swingClip(
    'pike.push',
    ctx,
    [
      [0, Smooth, readyA],
      [0.3, In, drawn],
      [0.42, In, key(drive, u(-0.38, -0.35, 0.86), u(0.04, 0.06, 1), [-0.22, 1.04, 0.62], SHIELD_PUNCH)],
      [0.58, Out, key(driven, u(-0.38, -0.36, 0.86), u(0.04, 0.05, 1), [-0.22, 1.04, 0.62], SHIELD_PUNCH)],
      [1.1, Smooth, readyA],
    ],
    0.42,
  );
  // Low push at the legs.
  const lowBody = spec(drive, { torso: [28, -8, 0], thighL: [-36], shinL: [44] });
  const low = swingClip(
    'pike.pushLow',
    ctx,
    [
      [0, Smooth, readyA],
      [0.3, In, key(draw, u(-0.28, -0.92, -0.2), u(0.05, -0.04, 1), lead0)],
      [0.43, In, key(lowBody, u(-0.38, -0.4, 0.84), u(0.04, -0.14, 0.99), [-0.22, 0.94, 0.6], SHIELD_PUNCH)],
      [0.58, Out, key(spec(lowBody, { torso: [29, -7, 0] }), u(-0.38, -0.41, 0.84), u(0.04, -0.15, 0.99), [-0.22, 0.94, 0.6], SHIELD_PUNCH)],
      [1.15, Smooth, readyA],
    ],
    0.43,
  );
  // A short feint, then the full push.
  const feint = swingClip(
    'pike.feint',
    ctx,
    [
      [0, Smooth, readyA],
      [0.16, In, key(draw, u(-0.3, -0.9, -0.1), level, lead0)],
      [0.26, In, key(readyBody, u(-0.36, -0.6, 0.7), level, lead0)],
      [0.42, Smooth, drawn],
      [0.53, In, key(drive, u(-0.38, -0.35, 0.86), u(0.04, 0.07, 1), [-0.22, 1.04, 0.62], SHIELD_PUNCH)],
      [0.68, Out, key(driven, u(-0.38, -0.36, 0.86), u(0.04, 0.07, 1), [-0.22, 1.04, 0.62], SHIELD_PUNCH)],
      [1.15, Smooth, readyA],
    ],
    0.53,
  );
  // Parry: the point swept up and across to the left.
  const parry = spec(STANCE, { pelvis: [0, -10, 0], torso: [3, -10, 0], head: [-4, 14, 0] });
  const parried = spec(STANCE, { pelvis: [0, -10, 0], torso: [-2, -8, 0], head: [-8, 14, 0] });
  const up = key(parry, u(-0.4, -0.7, 0.5), u(0.3, 0.38, 0.88), [-0.1, 1.2, 0.44], SHIELD_HIGH);
  const impact = key(parried, u(-0.4, -0.7, 0.48), u(0.34, 0.42, 0.84), [-0.08, 1.22, 0.42], SHIELD_PUNCH);
  const block = blockClip('pike.block', ctx, readyA, up, impact);

  // Brace: kneeling on the right knee, the butt set in the ground behind the right foot (the rear
  // fist as low as the butt's length lets it be).
  const rise = (26 * Math.PI) / 180;
  const db = u(0.06, Math.sin(rise), Math.cos(rise));
  const kneel: ActSpec = { pelvis: [8, -8, 0], thighL: [-84, 0, 6], shinL: [86], thighR: [8, 0, -4], shinR: [94], offset: [0, -0.44, 0] };
  const braceBody = spec(kneel, { torso: [30, -10, 0], head: [-36, 10, 0] });
  const bracePose = key(braceBody, u(-0.2, -0.95, 0.2), db, [-0.2, 0.58, 0.5], { fist: [0.08, 0.86, 0.32], aim: u(0.15, 0.12, 1) }, u(0, -1, 0.2));
  const crouch = spec(readyBody, { torso: [18, -14, 0], thighL: [-36], shinL: [42], thighR: [6], shinR: [34], offset: [0, -0.12, 0] });
  const brace = makeClip(
    'pike.brace',
    ctx,
    [
      [0, Smooth, readyA],
      [0.16, Smooth, key(crouch, u(-0.35, -0.8, 0.45), u(0.07, 0.2, 0.98), lead0)],
      [0.38, Out, bracePose],
    ],
    { hold: true, legsReplace: true, fadeIn: 0.12, fadeOut: 0.35 },
  );

  // Charge: levelled, leaning in behind the point.
  const charge = poseClip('pike.charge', ctx, key(spec(readyBody, { torso: [18, -16, 0], head: [-16, 26, 0] }), u(-0.35, -0.74, 0.57), u(0.05, 0.04, 1), lead0));
  return { ready, swings: [high, low, feint], block, brace, charge };
}

// ---------------------------------------------------------------- sword (with shield or a free hand)

function sword(ctx: SetCtx): MeleeClips {
  const one = (p: V3, d: V3, body: ActSpec, off: ArmGoal = offHand(ctx), elbow: V3 = ELBOW_DOWN_R): ActSpec =>
    spec(body, { armR: grip(p, d, elbow), armL: off });
  const readyBody = spec(STANCE, { torso: [8, -14, 0], head: [-5, 12, 0] });
  const r0: V3 = [-0.2, 1.12, 0.22];
  const d0 = u(0.16, 0.8, 0.58);
  const readyA = one(r0, d0, readyBody);
  const readyB = one([-0.25, 1.18, 0.13], u(-0.08, 0.58, 0.81), spec(readyBody, { torso: [12, -23, 2], head: [-7, 20, 0], offset: [-0.025, 0, -0.03] }));
  const ready = stanceLoop('sword.ready', ctx, readyA, readyB);

  // Open the shield on the left as the blade crosses the centre line.
  const strikeOff = offHand(ctx, { fist: [0.39, 1.19, 0.19], aim: u(0.72, 0.08, 1), elbow: [0.6, -1, 0] });
  const forehand = swingClip(
    'sword.forehand',
    ctx,
    [
      [0, Smooth, readyA],
      [0.28, In, one([-0.26, 1.58, -0.02], u(0.12, 0.45, -0.88), spec(STANCE, { torso: [0, -30, 0], head: [-3, 24, 0] }), offHand(ctx), ELBOW_OUT_R)],
      [0.35, In, one([-0.33, 1.5, 0.29], u(-0.45, 0.64, 0.65), spec(STANCE, { torso: [9, -8, 4], head: [-5, 10, 0] }), offHand(ctx), ELBOW_OUT_R)],
      [0.4, Linear, one([-0.12, 1.27, 0.43], u(0.21, -0.12, 1), spec(STRIKE, { torso: [16, 12, 0], head: [-8, -6, 0] }), strikeOff)],
      [0.54, Out, one([0.08, 1.05, 0.28], u(0.8, -0.55, 0.25), spec(FOLLOW, { torso: [18, 26, 0], head: [-8, -10, 0] }), strikeOff)],
      [1.0, Smooth, readyA],
    ],
    0.4,
  );

  const backhand = swingClip(
    'sword.backhand',
    ctx,
    [
      [0, Smooth, readyA],
      [0.26, In, one([0.06, 1.08, 0.2], u(0.9, -0.15, -0.4), spec(STANCE, { torso: [6, 26, 0], head: [-4, -18, 0] }))],
      [0.38, In, one([-0.1, 1.27, 0.41], u(0.03, 0.22, 1), spec(STRIKE, { torso: [12, -5, 0], head: [-8, 4, 0] }), strikeOff)],
      [0.52, Out, one([-0.28, 1.46, 0.24], u(-0.85, 0.5, 0.15), spec(FOLLOW, { torso: [10, -24, 0], head: [-8, 14, 0] }), strikeOff, ELBOW_OUT_R)],
      [1.0, Smooth, readyA],
    ],
    0.38,
  );

  const overhead = swingClip(
    'sword.overhead',
    ctx,
    [
      [0, Smooth, readyA],
      [0.3, In, one([-0.14, 1.8, 0.0], u(0, 0.25, -0.97), spec(STANCE, { torso: [-8, -8, 0], head: [-8, 6, 0] }), offHand(ctx), ELBOW_OUT_R)],
      [0.36, In, one([-0.18, 1.76, 0.26], u(0, 0.82, 0.57), spec(STANCE, { torso: [5, -3, 0], head: [-4, 3, 0] }), offHand(ctx), ELBOW_OUT_R)],
      [0.42, Linear, one([-0.08, 1.36, 0.42], u(0.04, -0.12, 1), STRIKE, strikeOff)],
      [0.56, Out, one([-0.06, 1.12, 0.36], u(0.05, -0.7, 0.71), FOLLOW, strikeOff)],
      [1.05, Smooth, readyA],
    ],
    0.42,
  );

  // Show high, then duck into a low, rising cut. Finish wide before coming back to guard.
  const sweep = swingClip('sword.risingCut', ctx, [
    [0, Smooth, readyA],
    [0.15, Out, one([-0.28, 1.37, 0.14], d0, WIND, offHand(ctx, SHIELD_HIGH))],
    [0.32, Smooth, one([-0.38, 0.92, 0.13], u(-0.87, -0.42, 0.22), spec(WIND, { torso: [15, -33, 8], head: [-9, 29, -5], thighL: [-28], shinL: [32] }), offHand(ctx), ELBOW_OUT_R)],
    [0.46, In, one([-0.18, 1.04, 0.43], u(0.09, 0.21, 1), STRIKE, strikeOff)],
    [0.6, Out, one([0.09, 1.44, 0.33], u(0.81, 0.58, 0.2), spec(FOLLOW, { torso: [4, 25, -7], head: [-6, -15, 4] }), offHand(ctx))],
    [1.02, Smooth, readyA],
  ], 0.46);
  // A short guard beat and a committed step through it, followed by a sharp withdrawal.
  const thrust = swingClip('sword.riposte', ctx, [
    [0, Smooth, readyA],
    [0.13, Out, one([-0.23, 1.24, 0.22], u(-0.4, 0.66, 0.62), spec(STANCE, { torso: [-7, -17, 0], head: [5, 10, 0] }), offHand(ctx, SHIELD_HIGH))],
    [0.27, Smooth, one([-0.3, 1.12, -0.12], u(0.1, 0.13, 1), WIND)],
    [0.42, In, one([-0.16, 1.22, 0.48], u(0.1, 0.04, 1), STRIKE, strikeOff)],
    [0.5, Out, one([-0.14, 1.22, 0.52], u(0.1, 0.04, 1), FOLLOW, strikeOff)],
    [0.71, Smooth, one([-0.26, 1.12, 0.09], u(0.1, 0.32, 1), readyBody)],
    [0.94, Smooth, readyA],
  ], 0.42);
  const up = ctx.shield
    ? one([-0.26, 1.3, 0.05], u(0.05, 0.9, 0.4), spec(STANCE, { torso: [6, -10, 0], head: [10, 6, 0] }), SHIELD_HIGH)
    : one([-0.06, 1.3, 0.32], u(0.75, 0.65, 0.1), spec(STANCE, { torso: [4, 6, 0], head: [-2, -4, 0] }));
  const impact = ctx.shield
    ? one([-0.26, 1.28, 0.02], u(0.05, 0.9, 0.4), spec(STANCE, { torso: [0, -8, 0], head: [8, 6, 0] }), SHIELD_PUNCH)
    : one([-0.07, 1.31, 0.28], u(0.78, 0.6, 0.12), spec(STANCE, { torso: [-2, 8, 0], head: [-6, -4, 0] }));
  const block = blockClip('sword.block', ctx, readyA, up, impact);

  // Brace: a shield wall crouch with the blade over the rim (or a low guard without a shield).
  const brace = braceClip(
    'sword.brace',
    ctx,
    readyA,
    one([-0.18, 1.26, 0.18], u(0.1, 0.3, 1), spec(CROUCH, { torso: [16, -10, 0], head: [-14, 8, 0] }), offHand(ctx, { fist: [0.1, 1.12, 0.36], aim: u(0.12, 0.08, 1) })),
  );
  const charge = poseClip(
    'sword.charge',
    ctx,
    one([-0.22, 1.66, 0.08], u(0.05, 0.85, 0.5), { torso: [12, -6, 0], head: [-12, 4, 0] }, offHand(ctx), ELBOW_OUT_R),
  );
  // Beat aside a blow with a high guard, drop under it, then cut across
  // on a diagonal. The guard goes out of the way before the blade comes through.
  const counter = swingClip('sword.counter', ctx, [
    [0, Smooth, readyB],
    [0.12, Out, up],
    [0.2, Out, impact],
    [0.31, Smooth, one([-0.37, 1.54, 0.05], u(-0.58, 0.66, -0.46),
      spec(WIND, { torso: [5, -29, 8], head: [-3, 26, -5], offset: [-0.05, 0, -0.07] }), offHand(ctx), ELBOW_OUT_R)],
    [0.4, In, one([-0.38, 1.47, 0.32], u(-0.48, 0.61, 0.72),
      spec(STANCE, { torso: [12, -6, 6], head: [-6, 6, -4] }), strikeOff, ELBOW_OUT_R)],
    [0.46, Linear, one([-0.13, 1.25, 0.46], u(0.12, -0.21, 1),
      spec(STRIKE, { torso: [19, 12, 1], head: [-12, -8, 0] }), strikeOff)],
    [0.6, Out, one([0.1, 0.99, 0.28], u(0.68, -0.66, 0.21),
      spec(FOLLOW, { torso: [22, 30, -7], head: [-15, -19, 4] }), strikeOff)],
    [0.79, Smooth, one([-0.16, 1.01, 0.24], u(0.28, 0.04, 1), readyBody)],
    [1.03, Smooth, readyA],
  ], 0.46);
  return { ready, swings: [forehand, backhand, overhead, sweep, thrust, counter], block, brace, charge };
}

// ---------------------------------------------------------------- lance (riders; upright at rest)

function lance(ctx: SetCtx): MeleeClips {
  const one = (p: V3, d: V3, body: ActSpec, off: ArmGoal = SHIELD_GUARD, elbow: V3 = ELBOW_DOWN_R): ActSpec =>
    spec(body, { armR: grip(p, d, elbow), ...(ctx.shield ? { armL: off } : {}) });
  const r0: V3 = [-0.24, 1.02, -0.02];
  const d0 = u(0.06, 0.55, 0.84);
  const readyA = one(r0, d0, { torso: [6, -8, 0], head: [-4, 6, 0] });
  const readyB = one(nudge(r0, 0, -0.012, 0), d0, { torso: [7, -7, 1], head: [-4, 6, 0] });
  const ready = stanceLoop('lance.ready', ctx, readyA, readyB);

  // Couched: the lance level along the right side, aimed across the horse's neck.
  const dc = u(0.12, -0.02, 1);
  const couched = swingClip(
    'lance.couched',
    ctx,
    [
      [0, Smooth, readyA],
      [0.25, In, one([-0.24, 1.0, -0.3], dc, { torso: [2, -16, 0], head: [-6, 12, 0] })],
      [0.36, In, one([-0.2, 1.0, 0.04], dc, { torso: [18, 8, 0], head: [-12, 0, 0] }, SHIELD_PUNCH)],
      [0.5, Out, one([-0.2, 1.0, 0.06], dc, { torso: [19, 9, 0], head: [-12, 0, 0] }, SHIELD_PUNCH)],
      [1.0, Smooth, readyA],
    ],
    0.36,
  );
  // Overhand stab down at a man on foot.
  const stab = swingClip(
    'lance.stab',
    ctx,
    [
      [0, Smooth, readyA],
      [0.3, In, one([-0.24, 1.66, -0.06], u(0, -0.3, 0.95), { torso: [-6, -18, 0], head: [-2, 14, 0] }, SHIELD_GUARD, ELBOW_OUT_R)],
      [0.42, In, one([-0.2, 1.42, 0.28], u(0, -0.62, 0.78), { torso: [18, 6, 0], head: [-10, 0, 0] }, SHIELD_PUNCH, ELBOW_OUT_R)],
      [0.56, Out, one([-0.18, 1.38, 0.3], u(0, -0.66, 0.75), { torso: [19, 7, 0], head: [-10, 0, 0] }, SHIELD_PUNCH, ELBOW_OUT_R)],
      [1.05, Smooth, readyA],
    ],
    0.42,
  );
  const up = ctx.shield
    ? one(nudge(r0, 0, 0, -0.06), d0, { torso: [6, -6, 0], head: [8, 4, 0] }, SHIELD_HIGH)
    : one([-0.14, 1.2, 0.1], u(0.8, 0.5, 0.3), { torso: [2, 6, 0], head: [-2, -4, 0] });
  const impact = ctx.shield
    ? one(nudge(r0, 0, 0, -0.08), d0, { torso: [0, -8, 0], head: [6, 4, 0] }, SHIELD_PUNCH)
    : one([-0.14, 1.21, 0.06], u(0.82, 0.48, 0.32), { torso: [-3, 8, 0], head: [-6, -4, 0] });
  const block = blockClip('lance.block', ctx, readyA, up, impact);
  const brace = braceClip('lance.brace', ctx, readyA, one([-0.24, 0.96, -0.06], u(0.05, 0.4, 0.92), spec(CROUCH, { torso: [16, -10, 0], head: [-14, 8, 0] })));
  const charge = poseClip('lance.charge', ctx, one([-0.22, 1.0, -0.06], dc, { torso: [12, 0, 0], head: [-12, 0, 0] }), ctx.shield ? undefined : ARM_R);
  return { ready, swings: [couched, stab], block, brace, charge };
}

// ---------------------------------------------------------------- two-handed civil gear: work tools and staffs

/**
 * Civil gear fought with both hands: the right fist holds the item, the left hand rides on its
 * shaft `lead` meters from the right fist (ahead up a tool's handle, behind on a staff). Weak, rough
 * blows: an overhead chop, a sweep from the right and a short jab; the shaft held across to block.
 */
function twoHanded(ctx: SetCtx, name: string, lead: number, fwd: number): MeleeClips {
  const two = (p: V3, d: V3, body: ActSpec, s = lead, elbow: V3 = ELBOW_DOWN_R): ActSpec =>
    spec(body, { armR: grip(p, d, elbow), armL: { fist: at(p, d, s), onShaft: true, elbow: [0.3, -1, 0] } });
  // Guard: the item slanted across the body, its working end up by the left shoulder (forward for staffs).
  const readyBody = spec(STANCE, { torso: [6, -10, 0], head: [-4, 10, 0] });
  const r0: V3 = [-0.16, 0.98, 0.2];
  const d0 = u(0.42, 0.78, 0.46 * fwd);
  const readyA = two(r0, d0, readyBody);
  const readyB = two(nudge(r0, 0, -0.012, -0.006), d0, spec(readyBody, { torso: [7, -9, 1] }));
  const ready = stanceLoop(`${name}.ready`, ctx, readyA, readyB);

  // Overhead chop: raised high over the right shoulder, brought down hard in front.
  const chop = swingClip(
    `${name}.chop`,
    ctx,
    [
      [0, Smooth, readyA],
      [0.3, In, two([-0.12, 1.62, 0.02], u(0.05, 0.55, -0.83), spec(STANCE, { torso: [-8, -14, 0], head: [-6, 10, 0] }), lead, ELBOW_OUT_R)],
      [0.42, In, two([-0.06, 1.18, 0.4], u(0.02, -0.25, 0.97), spec(LUNGE, { torso: [22, 4, 0], head: [-12, 0, 0] }))],
      [0.56, Out, two([-0.05, 1.02, 0.38], u(0.02, -0.62, 0.78), spec(LUNGE, { torso: [26, 6, 0], head: [-12, 0, 0] }))],
      [1.05, Smooth, readyA],
    ],
    0.42,
  );
  // Sweep from the right across the body.
  const sweep = swingClip(
    `${name}.sweep`,
    ctx,
    [
      [0, Smooth, readyA],
      [0.28, In, two([-0.3, 1.14, -0.04], u(-0.7, 0.35, -0.62), spec(WIND, { torso: [4, -34, 0], head: [-4, 28, 0] }))],
      [0.4, In, two([-0.06, 1.16, 0.38], u(0.62, 0.18, 0.76), spec(LUNGE, { torso: [14, 18, 0], head: [-8, -8, 0] }))],
      [0.54, Out, two([0.08, 1.12, 0.3], u(0.92, 0.02, 0.4), spec(LUNGE, { torso: [16, 28, 0], head: [-8, -12, 0] }))],
      [1.0, Smooth, readyA],
    ],
    0.4,
  );
  // A short jab with the working end.
  const jab = swingClip(
    `${name}.jab`,
    ctx,
    [
      [0, Smooth, readyA],
      [0.24, In, two([-0.2, 1.04, -0.12], u(0.08, 0.3, 0.95), WIND)],
      [0.34, In, two([-0.12, 1.08, 0.3], u(0.04, 0.18, 0.98), STRIKE)],
      [0.48, Out, two([-0.12, 1.08, 0.31], u(0.04, 0.17, 0.98), FOLLOW)],
      [0.9, Smooth, readyA],
    ],
    0.34,
  );
  // Block: the shaft held level across the chest, pushed up into the blow.
  const up = two([-0.24, 1.3, 0.28], u(1, 0.14, 0.04), spec(STANCE, { torso: [2, -4, 0], head: [6, 2, 0] }), Math.max(0.3, lead));
  const impact = two([-0.24, 1.33, 0.24], u(1, 0.16, 0.02), spec(STANCE, { torso: [-4, -4, 0], head: [8, 2, 0] }), Math.max(0.3, lead));
  const block = blockClip(`${name}.block`, ctx, readyA, up, impact);
  const brace = braceClip(`${name}.brace`, ctx, readyA, two([-0.2, 0.86, 0.04], u(0.05, 0.5, 0.86), spec(BRACE_LEGS, { torso: [20, -14, 0], head: [-22, 12, 0] })));
  const charge = poseClip(`${name}.charge`, ctx, two([-0.14, 1.58, 0.08], u(0.05, 0.75, -0.66), { torso: [10, -8, 0], head: [-12, 6, 0] }, lead, ELBOW_OUT_R));
  return { ready, swings: [chop, sweep, jab], block, brace, charge };
}

/** Melee clips for the melee families (bows and guns have their own in clipsRanged). */
export function meleeClips(ctx: SetCtx): MeleeClips {
  switch (ctx.kind) {
    case 'spear':
      return isPike(ctx) ? pike(ctx) : pole(ctx, 'spear', { d: u(0.06, 0.62, 0.78), fist: [-0.28, 0.82, -0.06] });
    case 'polearm':
      if (ctx.melee === 'axe') return axe(ctx, { d: u(0.06, 0.55, 0.83), fist: [-0.28, 0.86, 0.02] });
      return pole(ctx, 'polearm', { d: u(0.06, 0.55, 0.83), fist: [-0.28, 0.86, 0.02] });
    case 'rammer':
      return pole(ctx, 'rammer', { d: u(0, 0.55, 0.83), fist: [-0.22, 0.84, -0.06] });
    case 'lance':
      return lance(ctx);
    // The left hand rides up the shaft above the right fist.
    case 'tool':
      return twoHanded(ctx, 'tool', 0.3, 1);
    // A book (scholars) is too short to hold in both hands: it is swung one-handed, the other hand free.
    case 'staff':
      return ctx.reachR > 0 && ctx.reachR < SHORT_ITEM ? sword(ctx) : twoHanded(ctx, 'staff', 0.32, 0.8);
    // Slings, fire pots and crews have their own sets (clipsSling, clipsThrow, clipsCrew); a sword
    // set stands in only if one is asked for here.
    case 'sword':
    case 'bow':
    case 'gun':
    case 'sling':
    case 'throw':
    // Guard animals never use humanoid clips (render/units/beast draws them).
    case 'bite':
    case 'crew':
      return sword(ctx);
  }
}

/** A pike reaches farther from the fist than any spear (m), for sets baked without the melee weapon. */
const PIKE_REACH = 4.3;

/** Pikes: the melee weapon says so, or (without it) the shaft is longer than any spear's. */
export const isPike = (ctx: SetCtx): boolean => ctx.melee === 'pike' || (ctx.melee == null && ctx.reachR > PIKE_REACH);
