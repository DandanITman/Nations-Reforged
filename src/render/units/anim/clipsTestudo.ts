// The Roman shield lock (play-test round 8, sim/combat/testudo.ts): held stances for the soldiers of
// a squad standing in a testudo (Squad.testudo), one per place in the block. The front rank holds the
// shield square to the front, its top at the chin, crouched a little behind it; the outer files of the
// ranks behind turn theirs out to the flanks; the inner ranks raise theirs overhead, faces up and a
// little forward, a roof of shields (the testudo). Weapons stay ready: the front rank and swordsmen
// keep the fighting stance's weapon arm, the poles behind the front stand upright so they do not run
// through the man ahead. Only shield sets on foot get them. Model space as in clipKit (faces +z, left
// is +x). Bake time only.

import { Bone, BONE_OFFSET, BONES_SIZE, GRIP, MAT_SIZE, OFFSET, solvePose } from '../rig';
import { Ease, makeClip, type ActClip } from './act';
import { solveArm, type ArmGoal, type V3 } from './armIk';
import { ELBOW_DOWN_R, SHIELD_NORMAL, u, type SetCtx } from './clipKit';
import { isPike } from './clipsMelee';

/** Places in the block, by their shield. */
export const Lock = { Front: 0, Left: 1, Right: 2, Roof: 3 } as const;
export type Lock = (typeof Lock)[keyof typeof Lock];

/** The four lock stances, indexed by Lock. */
export type TestudoClips = readonly [ActClip, ActClip, ActClip, ActClip];

const DEG = Math.PI / 180;
const UPPER_ARM = -BONE_OFFSET[Bone.ForearmL]![1];
const FOREARM = -GRIP[1];
const UPPER_L = Bone.UpperArmL * 3;
const UPPER_R = Bone.UpperArmR * 3;

/** A body change from the fighting stance (degrees, meters): added to its key pose. */
interface BodyDelta {
  pelvis?: V3;
  torso?: V3;
  head?: V3;
  thighL?: number;
  shinL?: number;
  thighR?: number;
  shinR?: number;
  offset?: V3;
}

/** Where the shield goes: its face normal and the board's top direction, and where the fist would like to be. */
interface ShieldAim {
  normal: V3;
  up: V3;
  fist: V3;
}

/** Soft knees behind the shield (standing only; walking keeps its stride). */
const KNEES = { thighL: -12, shinL: 18, thighR: -6, shinR: 14 } as const;

/**
 * Front rank: shield square to the front (a touch toward the left, as carried), top at the chin, the
 * man leaning into it with his head up behind the rim.
 */
const FRONT: { body: BodyDelta; shield: ShieldAim } = {
  body: { ...KNEES, torso: [4, 4, 0], head: [-6, -4, 0], offset: [0, 0, 0.02] },
  shield: { normal: u(0.08, 0.03, 1), up: [0, 1, 0], fist: [0.08, 1.3, 0.52] },
};

/** Left file behind the front: the shield turned out to the left flank, its face a little forward. */
const LEFT: { body: BodyDelta; shield: ShieldAim } = {
  body: { ...KNEES, torso: [3, 4, 0], head: [-2, -4, 0] },
  shield: { normal: u(1, 0, 0.18), up: [0, 1, 0], fist: [0.32, 1.2, 0.12] },
};

/**
 * Right file behind the front: the shield is on the left arm, so it cannot face right square; it is
 * carried across the chest to the front right corner and the body turns toward it.
 */
const RIGHT: { body: BodyDelta; shield: ShieldAim } = {
  body: { ...KNEES, pelvis: [0, -10, 0], torso: [5, -16, 0], head: [-4, 18, 0] },
  shield: { normal: u(-0.62, 0.02, 0.78), up: [0, 1, 0], fist: [-0.02, 1.26, 0.42] },
};

/**
 * Inner ranks: the shield overhead, its face up and tilted 10 degrees forward and 8 to the left, the
 * board's top toward the back. The forearm keeps its carry angle to the board, so it rises across to
 * the right and the board sits a little left of the head; the roll lifts its right edge (curved
 * boards droop at the edges) clear of the helmet. Front to back it spans about from the back of the
 * man's own head to just short of the man ahead, so the ranks' boards meet like roof tiles.
 */
const ROOF: { body: BodyDelta; shield: ShieldAim } = {
  body: { ...KNEES, torso: [-6, 0, 0], head: [2, 0, 0] },
  shield: { normal: u(0.14, 0.97, 0.17), up: [0, 0.17, -0.98], fist: [0.1, 1.84, 0.0] },
};

/** The weapon arm of a lock stance: a goal for the right arm, or the arm of a pose (the stance). */
type Weapon = ArmGoal | Float32Array;

/** Front rank gladius: low at the right of the shield, point forward and a little up. */
const SWORD_FRONT: ArmGoal = { fist: [-0.27, 1.1, 0.24], aim: u(0.04, 0.32, 0.95), elbow: ELBOW_DOWN_R };
/** Front rank spear: levelled at the hip beside the shield, the fist forward. */
const SPEAR_FRONT: ArmGoal = { fist: [-0.34, 1.0, 0.26], aim: u(0, 0.2, 1), elbow: ELBOW_DOWN_R };
/** Poles behind the front: upright before the right shoulder, in the gap between his roof shield and his right neighbour's. */
const POLE_UP: ArmGoal = { fist: [-0.2, 1.0, 0.26], aim: u(-0.03, 1, 0.08), elbow: ELBOW_DOWN_R };

const bones = new Float32Array(BONES_SIZE);
/** Steps of the elbow search over half a turn. */
const SEARCH = 36;

/** Rotation (3x3 row major) taking frame (n0, up0) to frame (n1, up1); ups are made square to their normals. */
function frameTurn(n0: V3, up0: V3, n1: V3, up1: V3): number[] {
  const basis = (n: V3, up: V3): V3[] => {
    const k = up[0] * n[0] + up[1] * n[1] + up[2] * n[2];
    const v = u(up[0] - k * n[0], up[1] - k * n[1], up[2] - k * n[2]);
    const s: V3 = [v[1] * n[2] - v[2] * n[1], v[2] * n[0] - v[0] * n[2], v[0] * n[1] - v[1] * n[0]];
    return [n, v, s];
  };
  const a = basis(n0, up0);
  const b = basis(n1, up1);
  const m: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m.push(b[0]![r]! * a[0]![c]! + b[1]![r]! * a[1]![c]! + b[2]![r]! * a[2]![c]!);
  return m;
}

/**
 * The left arm goal that holds the shield in `aim`: the forearm keeps its carry angle to the board, so
 * turning the carry's shield frame to the wanted one fixes the forearm's direction; the elbow is then
 * put on the upper arm's reach from the shoulder, as near as it goes to the wanted fist. Fist, face
 * and the board's top all go to the solver, so it cannot take the other arm that fits fist and face.
 */
function shieldGoal(ctx: SetCtx, pose: Float32Array, aim: ShieldAim): ArmGoal {
  solvePose(ctx.carry.base, bones);
  const o = Bone.ForearmL * MAT_SIZE;
  // Elbow to fist in the carry pose (the forearm's -y).
  const f0: V3 = [-bones[o + 1]!, -bones[o + 5]!, -bones[o + 9]!];
  // The board's top in forearm space: the carry's up (model +y) carried back.
  const top: V3 = [bones[o + 4]!, bones[o + 5]!, bones[o + 6]!];
  const m = frameTurn(SHIELD_NORMAL, [0, 1, 0], aim.normal, aim.up);
  const f: V3 = [m[0]! * f0[0] + m[1]! * f0[1] + m[2]! * f0[2], m[3]! * f0[0] + m[4]! * f0[1] + m[5]! * f0[2], m[6]! * f0[0] + m[7]! * f0[1] + m[8]! * f0[2]];
  solvePose(pose, bones);
  const s = Bone.UpperArmL * MAT_SIZE;
  const sh: V3 = [bones[s + 3]!, bones[s + 7]!, bones[s + 11]!];
  // The fists that hold the board so lie on a sphere round the shoulder: take the one nearest the
  // wanted fist, its height counting most.
  const cx = sh[0] + f[0] * FOREARM - aim.fist[0];
  const cy = sh[1] + f[1] * FOREARM - aim.fist[1];
  const cz = sh[2] + f[2] * FOREARM - aim.fist[2];
  let best = Infinity;
  let ex = 0;
  let ey = -1;
  let ez = 0;
  for (let i = 0; i <= SEARCH; i++) {
    const a = (i / SEARCH) * Math.PI;
    for (let j = 0; j < SEARCH * 2; j++) {
      const b = (j / SEARCH) * Math.PI;
      const dx = Math.sin(a) * Math.cos(b);
      const dy = Math.cos(a);
      const dz = Math.sin(a) * Math.sin(b);
      const qx = cx + dx * UPPER_ARM;
      const qy = cy + dy * UPPER_ARM;
      const qz = cz + dz * UPPER_ARM;
      const err = qx * qx + 3 * qy * qy + qz * qz;
      if (err < best) {
        best = err;
        ex = dx;
        ey = dy;
        ez = dz;
      }
    }
  }
  const elbow: V3 = [sh[0] + ex * UPPER_ARM, sh[1] + ey * UPPER_ARM, sh[2] + ez * UPPER_ARM];
  const fist: V3 = [elbow[0] + f[0] * FOREARM, elbow[1] + f[1] * FOREARM, elbow[2] + f[2] * FOREARM];
  // Elbow hint: its side of the shoulder to fist line.
  const lx = fist[0] - sh[0];
  const ly = fist[1] - sh[1];
  const lz = fist[2] - sh[2];
  const ll = lx * lx + ly * ly + lz * lz;
  const q = ((elbow[0] - sh[0]) * lx + (elbow[1] - sh[1]) * ly + (elbow[2] - sh[2]) * lz) / ll;
  const hx = elbow[0] - sh[0] - lx * q;
  const hy = elbow[1] - sh[1] - ly * q;
  const hz = elbow[2] - sh[2] - lz * q;
  const hl = Math.hypot(hx, hy, hz);
  // The carry's up is square to its normal, so the turn takes it to the wanted top: m times +y.
  return { fist, aim: aim.normal, roll: { axis: top, dir: [m[1]!, m[4]!, m[7]!] }, elbow: hl > 1e-4 ? [hx / hl, hy / hl, hz / hl] : [1, -0.3, 0] };
}

/** One lock key: the stance pose changed by `body`, the weapon arm from `weapon`, the shield arm solved. */
function lockPose(ctx: SetCtx, stance: Float32Array, weapon: Weapon, body: BodyDelta, shield: ShieldAim, breath: number): Float32Array {
  const p = stance.slice();
  const add = (bone: number, r: V3 | undefined): void => {
    if (!r) return;
    for (let i = 0; i < 3; i++) p[bone * 3 + i] = p[bone * 3 + i]! + r[i]! * DEG;
  };
  add(Bone.Pelvis, body.pelvis);
  add(Bone.Torso, body.torso);
  add(Bone.Head, body.head);
  p[Bone.Torso * 3] = p[Bone.Torso * 3]! + breath * DEG;
  p[Bone.ThighL * 3] = p[Bone.ThighL * 3]! + (body.thighL ?? 0) * DEG;
  p[Bone.ShinL * 3] = p[Bone.ShinL * 3]! + (body.shinL ?? 0) * DEG;
  p[Bone.ThighR * 3] = p[Bone.ThighR * 3]! + (body.thighR ?? 0) * DEG;
  p[Bone.ShinR * 3] = p[Bone.ShinR * 3]! + (body.shinR ?? 0) * DEG;
  if (body.offset) for (let i = 0; i < 3; i++) p[OFFSET + i] = p[OFFSET + i]! + body.offset[i]!;
  if (weapon instanceof Float32Array) for (let c = UPPER_R; c < UPPER_R + 6; c++) p[c] = weapon[c]!;
  else solveArm(p, false, weapon, ctx.axisR);
  solveArm(p, true, shieldGoal(ctx, p, shield), ctx.axisL);
  return p;
}

/** A held lock stance: a slow breath, faded in and out by the combat layer's own weight. */
function lockClip(name: string, ctx: SetCtx, stance: Float32Array, weapon: Weapon, place: { body: BodyDelta; shield: ShieldAim }): ActClip {
  const a = lockPose(ctx, stance, weapon, place.body, place.shield, 0);
  const b = lockPose(ctx, stance, weapon, place.body, place.shield, 1);
  return makeClip(
    name,
    ctx,
    [
      [0, Ease.Smooth, a],
      [1.4, Ease.Smooth, b],
      [2.8, Ease.Smooth, a],
    ],
    { cyclic: true, fadeIn: 0.3, fadeOut: 0.3 },
  );
}

/**
 * The lock stances of a shield set on foot, built on its fighting stance `ready`, or null (riders,
 * shieldless sets, missile and work families).
 */
export function testudoClips(ctx: SetCtx, ready: ActClip): TestudoClips | null {
  if (!ctx.shield || ctx.mounted || ctx.axisL === null) return null;
  if (ctx.kind !== 'spear' && ctx.kind !== 'sword' && ctx.kind !== 'polearm') return null;
  const stance = ready.keys[0]!.pose;
  const sword = ctx.kind === 'sword';
  // The front rank: the gladius low beside the shield's right edge, a spear levelled with the fist
  // well forward (so its butt stays out of the man behind), pikes and axes as in their stance.
  const front = sword ? SWORD_FRONT : ctx.kind === 'spear' && !isPike(ctx) ? SPEAR_FRONT : stance;
  // Poles behind the front rank stand upright out at the right side, clear of the man ahead and of the roof.
  const behind = sword ? stance : POLE_UP;
  const n = ctx.kind;
  return [
    lockClip(`${n}.lockFront`, ctx, stance, front, FRONT),
    lockClip(`${n}.lockLeft`, ctx, stance, behind, LEFT),
    lockClip(`${n}.lockRight`, ctx, stance, behind, RIGHT),
    lockClip(`${n}.lockRoof`, ctx, stance, behind, ROOF),
  ];
}

/**
 * A soldier's place in the block from his formation slot (sim/units/formation.ts layoutInto): slots
 * run rank by rank from the front, and inside a rank from the most negative lx (the body's right,
 * model -x) to the most positive (his left). `count` is the squad's living men.
 */
export function lockPlace(slot: number, files: number, count: number): Lock {
  const f = files < 1 ? 1 : Math.floor(files);
  const r = Math.floor(slot / f);
  if (r === 0) return Lock.Front;
  const inRank = Math.min(f, count - r * f);
  const k = slot - r * f;
  if (k >= inRank - 1) return Lock.Left;
  if (k === 0) return Lock.Right;
  return Lock.Roof;
}
