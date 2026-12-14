// Shared authoring kit for the combat clips: the bake context of a clip set, vector helpers and the
// common body poses (stances, crouches). Model space of the unplanted pose: the soldier faces +z,
// his left is +x, the hip centre sits at y = 0.95 and the shoulders at y = 1.40.

import type { GunId, WeaponKind } from '../../../data/units';
import type { MeleeWeaponId } from '../../../data/weapons';
import { mirrorPose, pose as keyPose } from './clip';
import { Bone, BONE_OFFSET, BONES_SIZE, GRIP, MAT_SIZE, POSE_SIZE, solvePose } from '../rig';
import type { ActClip, ActSpec, BakeCtx } from './act';
import { ARM_ERROR, solveArm, type ArmGoal, type V3 } from './armIk';
import { CLEAR_MARGIN, itemClearance } from './bodyClear';

/** A clip set's bake context: carry pose, held item axes and reaches, weapon family. */
export interface SetCtx extends BakeCtx {
  readonly kind: WeaponKind;
  readonly shield: boolean;
  readonly mounted: boolean;
  /** Fist to tip of the right and left hand items (m), 0 when empty. */
  readonly reachR: number;
  readonly reachL: number;
  /** Fist to butt of the right hand's shaft (m), 0 when it ends at the fist (milestone 4: pikes). */
  readonly buttR?: number;
  /** The unit's melee weapon (pikes, axes and partisans fight differently in their family), or null. */
  readonly melee?: MeleeWeaponId | null;
  /** The engine a crew serves (siege crews work it differently), or null. */
  readonly gun?: GunId | null;
}

const jointBones = new Float32Array(BONES_SIZE);

/** Model-space joint of `bone` in the body pose of `s` (arm goals ignored, arms at rest). */
export function jointOf(s: ActSpec, bone: number): V3 {
  solvePose(keyPose(s), jointBones);
  const o = bone * MAT_SIZE;
  return [jointBones[o + 3]!, jointBones[o + 7]!, jointBones[o + 11]!];
}

/** Right shoulder joint of a body pose (model space). */
export const shoulderR = (s: ActSpec): V3 => jointOf(s, Bone.UpperArmR);

/** Upper arm and forearm (elbow to fist centre) lengths (m). */
const UPPER_ARM = BONE_OFFSET[Bone.ForearmR]![1] * -1;
const FOREARM = -GRIP[1];

/** Turns (degrees) of the forearm round the item tried after the asked one, nearest first. */
const ROLLS = [0, 40, -40, 80, -80, 120, -120, 160, -160];
/** A tried arm is good enough within these fist (m) and aim (rad) errors. */
const NEAR_FIST = 0.035;
const NEAR_AIM = 0.05;
const scratch = new Float32Array(POSE_SIZE);
/** Solver starts per tried arm (the seed and the most useful alternatives). */
const TRIES = 2;

/**
 * A right arm goal that the rigid grip can reach. The item sits in the fist at a fixed angle to the
 * forearm (ctx.axisR), and the forearm can only twist so far, so a fist target picked freely is often
 * out of reach for the item direction asked (the solver then flips the arm between keys). Here the
 * elbow is placed instead: the upper arm leaves the shoulder of `body` along `upper`, the forearm
 * lies on the cone the grip angle allows round `d`, as near to `fore` as the twist limits let it, and
 * the fist lands at its end. Pole weapons use it to keep the elbow out of the chest. Bake time only.
 */
export function viaElbow(ctx: SetCtx, body: ActSpec, upper: V3, d: V3, fore: V3): ArmGoal {
  const s = shoulderR(body);
  const uu = u(upper[0], upper[1], upper[2]);
  const e: V3 = [s[0] + uu[0] * UPPER_ARM, s[1] + uu[1] * UPPER_ARM, s[2] + uu[2] * UPPER_ARM];
  const dd = u(d[0], d[1], d[2]);
  // Cosine of the angle between the forearm (elbow to fist, -y in forearm space) and the item.
  const ca = ctx.axisR !== null ? -ctx.axisR[1] : 0;
  const sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  const k = fore[0] * dd[0] + fore[1] * dd[1] + fore[2] * dd[2];
  const p0 = u(fore[0] - k * dd[0], fore[1] - k * dd[1], fore[2] - k * dd[2]);
  // Second axis of the cone's plane: d x p0.
  const q0: V3 = [dd[1] * p0[2] - dd[2] * p0[1], dd[2] * p0[0] - dd[0] * p0[2], dd[0] * p0[1] - dd[1] * p0[0]];
  const base = keyPose(body);
  const carry = ctx.carry.base;
  const arm = Bone.UpperArmR * 3;
  let best: ArmGoal | null = null;
  let bestErr = Infinity;
  for (const deg of ROLLS) {
    const a = (deg * Math.PI) / 180;
    const c = Math.cos(a);
    const n = Math.sin(a);
    const px = p0[0] * c + q0[0] * n;
    const py = p0[1] * c + q0[1] * n;
    const pz = p0[2] * c + q0[2] * n;
    const fist: V3 = [e[0] + (ca * dd[0] + sa * px) * FOREARM, e[1] + (ca * dd[1] + sa * py) * FOREARM, e[2] + (ca * dd[2] + sa * pz) * FOREARM];
    const goal: ArmGoal = { fist, aim: dd, elbow: elbowSide(s, e, fist) };
    if (ctx.axisR === null) return goal;
    scratch.set(base);
    for (let i = arm; i < arm + 6; i++) scratch[i] = carry[i]!;
    solveArm(scratch, false, goal, ctx.axisR, TRIES);
    const fistErr = ARM_ERROR.fist;
    const aimErr = ARM_ERROR.aim;
    // An arm whose item cuts into the body is a poor pick however close it gets.
    const span = ctx.clearance;
    const cut = span ? Math.max(0, CLEAR_MARGIN - itemClearance(scratch, ctx.axisR, span.butt, span.reach)) : 0;
    if (fistErr < NEAR_FIST && aimErr < NEAR_AIM && cut === 0) return goal;
    const err = fistErr + 0.3 * aimErr + 4 * cut;
    if (err < bestErr) {
      bestErr = err;
      best = goal;
    }
  }
  return best!;
}

/** Elbow hint: the elbow's side of the shoulder to fist line. */
function elbowSide(s: V3, e: V3, fist: V3): V3 {
  const lx = fist[0] - s[0];
  const ly = fist[1] - s[1];
  const lz = fist[2] - s[2];
  const ll = lx * lx + ly * ly + lz * lz;
  const ex = e[0] - s[0];
  const ey = e[1] - s[1];
  const ez = e[2] - s[2];
  const q = ll > 1e-9 ? (ex * lx + ey * ly + ez * lz) / ll : 0;
  const hx = ex - lx * q;
  const hy = ey - ly * q;
  const hz = ez - lz * q;
  const hl = Math.hypot(hx, hy, hz);
  return hl > 1e-4 ? [hx / hl, hy / hl, hz / hl] : [-0.3, -1, 0];
}

/**
 * A clip mirrored across the body's centre plane: left and right swap, turns and rolls flip. Exact
 * only for empty hands (siege crews), whose arm poses carry no item axis.
 */
export function mirrorClip(c: ActClip, name = `${c.name}.mirror`): ActClip {
  const mask = ((c.mask & 1) << 1) | ((c.mask & 2) >> 1);
  return { ...c, name, mask, keys: c.keys.map((k) => ({ t: k.t, ease: k.ease, pose: mirrorPose(k.pose) })) };
}

/** Unit vector. */
export function u(x: number, y: number, z: number): V3 {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/** Point `s` meters along unit direction `d` from `p`. */
export const at = (p: V3, d: V3, s: number): V3 => [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];

/** p + (dx, dy, dz). */
export const nudge = (p: V3, dx: number, dy: number, dz: number): V3 => [p[0] + dx, p[1] + dy, p[2] + dz];

/** Shield faces in their carry pose: forward, turned 12 degrees toward the body's left. */
export const SHIELD_NORMAL: V3 = u(Math.sin((12 * Math.PI) / 180), 0, Math.cos((12 * Math.PI) / 180));

/** Shield held forward at chest height (the carry guard). */
export const SHIELD_GUARD: ArmGoal = { fist: [0.11, 1.22, 0.38], aim: u(0.18, 0.05, 1) };
/** Shield raised to take a blow: higher, tilted back, the head behind it. */
export const SHIELD_HIGH: ArmGoal = { fist: [0.05, 1.38, 0.36], aim: u(0.08, 0.22, 1) };
/** Shield punched forward into the blow. */
export const SHIELD_PUNCH: ArmGoal = { fist: [0.03, 1.34, 0.44], aim: u(0.05, 0.18, 1) };

/** Elbow hints. */
export const ELBOW_DOWN_R: V3 = u(-0.3, -1, 0);
export const ELBOW_OUT_R: V3 = u(-1, -0.3, 0);

/** Fighting stance, left foot forward: knees soft, hips turned a little to the right. */
export const STANCE: ActSpec = {
  pelvis: [0, -8, 0],
  thighL: [-13],
  shinL: [12],
  thighR: [8],
  shinR: [9],
  offset: [0, 0, 0.015],
};

/** Merge key specs (later ones win, field by field). */
export const spec = (...parts: readonly ActSpec[]): ActSpec => Object.assign({}, ...parts) as ActSpec;

/** Weight forward over the front knee (a lunge without moving the feet). */
export const LUNGE: ActSpec = {
  pelvis: [4, 6, 0],
  thighL: [-26],
  shinL: [30],
  thighR: [14],
  shinR: [4],
  offset: [0, 0, 0.07],
};

/** Deep brace: front knee bent, rear leg back, weight low. Legs replace locomotion. */
export const BRACE_LEGS: ActSpec = {
  pelvis: [6, -18, 0],
  thighL: [-62, 0, 4],
  shinL: [74],
  thighR: [32, 0, -4],
  shinR: [42],
  offset: [0, 0, -0.04],
};

/** Half crouch on both knees, feet square. */
export const CROUCH: ActSpec = {
  thighL: [-34],
  shinL: [52],
  thighR: [-30],
  shinR: [48],
};
