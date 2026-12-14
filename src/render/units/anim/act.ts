// One-shot and looping action clips for combat (docs/TECH.md section 15.8, GDD section 3: crisp).
// Keys are strong poses at times in seconds; each segment has its own easing, so a wind-up can
// creep, a strike snap and a recovery settle. Arm channels are absolute angles; body and leg
// channels are offsets added over locomotion (see CombatLayer). Sampling is allocation free.

import { BONE_COUNT, Bone, bonePoint, BONES_SIZE, GRIP, OFFSET, POSE_SIZE, solvePose } from '../rig';
import { ARM_ERROR, handFrame, solveArm, type ArmGoal, type V3 } from './armIk';
import { CLEAR_MARGIN, itemClearance } from './bodyClear';
import type { Carry } from './carry';

/** Segment easing, applied on the way into a key. */
export const Ease = {
  /** Even speed. */
  Linear: 0,
  /** Ease in and out (smoothstep). */
  Smooth: 1,
  /** Fast start, soft landing: strikes and recoils. */
  Out: 2,
  /** Slow start, fast end: wind-ups that release into a strike. */
  In: 3,
  /** Very fast start (cubic out): the snap of a strike. */
  Snap: 4,
  /** Hold the previous key, then jump. */
  Step: 5,
} as const;
export type Ease = (typeof Ease)[keyof typeof Ease];

export interface ActKey {
  /** Time from the clip start (s). */
  readonly t: number;
  readonly ease: Ease;
  readonly pose: Float32Array;
}

export interface ActClip {
  readonly name: string;
  readonly keys: readonly ActKey[];
  /** Time of the last key (s). */
  readonly dur: number;
  /** Strike moment (s) of a swing or a work blow, -1 when none. */
  readonly hit: number;
  /** Work clips: the rest pose's time (s), held through a beat the worker lets pass (-1: none). */
  readonly rest: number;
  /** Leg channels replace locomotion (crouches, falls) instead of adding while standing. */
  readonly legsReplace: boolean;
  /** Loop region [loopA, loopB) (s) the sampler may repeat, or -1 when none. */
  readonly loopA: number;
  readonly loopB: number;
  /** Holds its last key while the sim action lasts (aim, brace, a nocked arrow). */
  readonly hold: boolean;
  /** The whole clip loops (ready stance, flee). */
  readonly cyclic: boolean;
  /** Blend times in and out (s). */
  readonly fadeIn: number;
  readonly fadeOut: number;
  /** A new action waits until this much of the clip has played (s), so a strike always lands. */
  readonly minPlay: number;
  /** Stretch to fill the action time (reload sequences) instead of only speeding up. */
  readonly fill: boolean;
  /** Additive reaction: every channel is an offset (flinch, jolt). */
  readonly additive: boolean;
  /** Arms the clip drives: bit 1 the right arm, bit 2 the left arm. Others keep their pose. */
  readonly mask: number;
}

/** Arm mask bits. */
export const ARM_R = 1;
export const ARM_L = 2;

type Rot = readonly [number, number?, number?];

/** One key as authored: degrees per bone, pelvis offset in meters, or arm targets for the solver. */
export interface ActSpec {
  pelvis?: Rot;
  torso?: Rot;
  head?: Rot;
  upperArmL?: Rot;
  forearmL?: Rot;
  upperArmR?: Rot;
  forearmR?: Rot;
  thighL?: Rot;
  shinL?: Rot;
  thighR?: Rot;
  shinR?: Rot;
  offset?: readonly [number, number, number];
  /** Arm targets, solved at bake time (they win over explicit arm angles). */
  armL?: ArmGoal;
  armR?: ArmGoal;
}

const BONE_KEYS = [
  'pelvis',
  'torso',
  'head',
  'upperArmL',
  'forearmL',
  'upperArmR',
  'forearmR',
  'thighL',
  'shinL',
  'thighR',
  'shinR',
] as const;

const DEG = Math.PI / 180;

/** First and one past the last pose channel of the arms (absolute in combat clips). */
export const ARM_FROM = Bone.UpperArmL * 3;
export const ARM_TO = Bone.ThighL * 3;
/** Leg channels (thighs and shins). */
export const LEG_FROM = Bone.ThighL * 3;
export const LEG_TO = BONE_COUNT * 3;

/** What a clip set is baked against: the carry pose and the held items' axes in forearm space. */
export interface BakeCtx {
  readonly carry: Carry;
  readonly axisR: V3 | null;
  readonly axisL: V3 | null;
  /**
   * The right hand's item as a span behind (butt) and ahead of (reach) the fist (m), when its clips
   * must keep it out of the body (pole weapons, slings): segments are then split where the blend
   * between keys would swing it through the body or off its path. Null or absent: no check.
   */
  readonly clearance?: ItemSpan | null;
}

/** A held item's extent along its axis from the fist (m). */
export interface ItemSpan {
  readonly butt: number;
  readonly reach: number;
}

export interface ClipOptions {
  hit?: number;
  rest?: number;
  legsReplace?: boolean;
  loop?: readonly [number, number];
  hold?: boolean;
  cyclic?: boolean;
  fadeIn?: number;
  fadeOut?: number;
  minPlay?: number;
  fill?: boolean;
  additive?: boolean;
  mask?: number;
}

/** A key as authored: time (s), easing into it and the pose spec (or an already baked pose). */
export type KeyDef = readonly [number, Ease, ActSpec | Float32Array];

/** Optional bake-time hook that receives each solved arm's remaining error (authoring checks, tests). */
export const bakeHook: { report: ((clip: string, t: number, left: boolean, fist: number, aim: number) => void) | null } = {
  report: null,
};

/** Bake one key pose. Arms default to the carry pose (or the previous key's solved arm). */
function keyPose(
  ctx: BakeCtx,
  spec: ActSpec | Float32Array,
  prev: Float32Array | null,
  additive: boolean,
  name: string,
  t: number,
): Float32Array {
  if (spec instanceof Float32Array) return spec.slice();
  const p = new Float32Array(POSE_SIZE);
  if (!additive) {
    for (let c = ARM_FROM; c < ARM_TO; c++) p[c] = ctx.carry.base[c]!;
  }
  for (let b = 0; b < BONE_COUNT; b++) {
    const r = spec[BONE_KEYS[b]!];
    if (!r) continue;
    p[b * 3] = (r[0] ?? 0) * DEG;
    p[b * 3 + 1] = (r[1] ?? 0) * DEG;
    p[b * 3 + 2] = (r[2] ?? 0) * DEG;
  }
  if (spec.offset) {
    p[OFFSET] = spec.offset[0];
    p[OFFSET + 1] = spec.offset[1];
    p[OFFSET + 2] = spec.offset[2];
  }
  // The right arm first: a left hand on the shaft grips wherever the right hand put it.
  for (const left of [false, true]) {
    let goal = left ? spec.armL : spec.armR;
    if (!goal) continue;
    const u = (left ? Bone.UpperArmL : Bone.UpperArmR) * 3;
    // Seed from the previous key so neighbouring keys stay on the same solution branch.
    if (prev) for (let c = u; c < u + 6; c++) p[c] = prev[c]!;
    if (left && goal.onShaft && ctx.axisR) goal = { fist: shaftPoint(p, ctx.axisR, goal.fist), elbow: goal.elbow };
    solveArm(p, left, goal, left ? ctx.axisL : ctx.axisR);
    bakeHook.report?.(name, t, left, ARM_ERROR.fist, ARM_ERROR.aim);
  }
  return p;
}

/** Shortest distance (m) from the right fist along its item that a second hand may grip. */
const SHAFT_MIN = 0.14;
/** Farthest a second hand grips behind the right fist (the butt side of a pole). */
const SHAFT_BACK = 0.55;
const fistTmp = [0, 0, 0];
const dirTmp = [0, 0, 0];

/** The point of the right hand's item nearest to `near`, kept off the right fist itself. */
function shaftPoint(pose: Float32Array, axis: V3, near: V3): V3 {
  handFrame(pose, false, axis, fistTmp, dirTmp);
  let s = (near[0] - fistTmp[0]!) * dirTmp[0]! + (near[1] - fistTmp[1]!) * dirTmp[1]! + (near[2] - fistTmp[2]!) * dirTmp[2]!;
  if (s > -SHAFT_MIN && s < SHAFT_MIN) s = s < 0 ? -SHAFT_MIN : SHAFT_MIN;
  if (s < -SHAFT_BACK) s = -SHAFT_BACK;
  return [fistTmp[0]! + dirTmp[0]! * s, fistTmp[1]! + dirTmp[1]! * s, fistTmp[2]! + dirTmp[2]! * s];
}

/** Poses already baked for a spec object, per bake context: shared keys (a ready pose that opens and
 * closes many clips) are solved once and match exactly. */
const baked = new WeakMap<BakeCtx, WeakMap<ActSpec, Float32Array>>();

/** Bake a clip from authored keys (sorted by time; the first key should be at 0). */
export function makeClip(name: string, ctx: BakeCtx, keys: readonly KeyDef[], o: ClipOptions = {}): ActClip {
  const out: ActKey[] = [];
  let prev: Float32Array | null = null;
  let memo = baked.get(ctx);
  if (!memo) {
    memo = new WeakMap();
    baked.set(ctx, memo);
  }
  const specs: (ActSpec | null)[] = [];
  for (const [t, ease, spec] of keys) {
    const additive = o.additive ?? false;
    let pose: Float32Array;
    if (spec instanceof Float32Array || additive) pose = keyPose(ctx, spec, prev, additive, name, t);
    else {
      const hit = memo.get(spec);
      if (hit) pose = hit.slice();
      else {
        pose = keyPose(ctx, spec, prev, false, name, t);
        memo.set(spec, pose.slice());
      }
    }
    out.push({ t, ease, pose });
    specs.push(spec instanceof Float32Array || additive ? null : spec);
    prev = pose;
  }
  if (ctx.axisR !== null && ctx.clearance && !(o.additive ?? false)) refine(ctx, out, specs);
  const dur = out.length > 0 ? out[out.length - 1]!.t : 0;
  return {
    name,
    keys: out,
    dur,
    hit: o.hit ?? -1,
    rest: o.rest ?? -1,
    legsReplace: o.legsReplace ?? false,
    loopA: o.loop ? o.loop[0] : -1,
    loopB: o.loop ? o.loop[1] : -1,
    hold: o.hold ?? false,
    cyclic: o.cyclic ?? false,
    fadeIn: o.fadeIn ?? 0.12,
    fadeOut: o.fadeOut ?? 0.25,
    minPlay: o.minPlay ?? 0,
    fill: o.fill ?? false,
    additive: o.additive ?? false,
    mask: o.mask ?? ARM_R | ARM_L,
  };
}

// ---------------------------------------------------------------- path refinement

/**
 * Item swing (rad) or fist drift (m) off the straight path at a segment's middle beyond which the
 * blend between two keys is taken to flip the arm, and a solved middle key goes in. Depth of the
 * splitting, and the shortest segment split (s).
 */
const SWING_OFF = (25 * Math.PI) / 180;
const FIST_OFF = 0.12;
const REFINE_DEPTH = 4;
const REFINE_MIN = 0.02;
const fa = [0, 0, 0];
const fb = [0, 0, 0];
const fm = [0, 0, 0];
const da = [0, 0, 0];
const db = [0, 0, 0];
const dm = [0, 0, 0];
const refineBones = new Float32Array(BONES_SIZE);

/**
 * Keys solved one by one can sit on different arm solutions; the angle blend between them then
 * swings the held item off its path (through the body, round the back). Where the item at a
 * segment's middle strays from the path between its ends, a middle key is solved there, seeded from
 * the segment's start so the arm stays on its branch, and both halves are checked again.
 */
function refine(ctx: BakeCtx, keys: ActKey[], specs: (ActSpec | null)[]): void {
  const axis = ctx.axisR!;
  let i = 0;
  while (i + 1 < keys.length) {
    const sa = specs[i];
    const sb = specs[i + 1];
    let added = 0;
    if (keys[i + 1]!.ease !== Ease.Step && sa?.armR?.aim && sb?.armR?.aim) added = split(ctx, axis, keys, specs, i, 0);
    i += added + 1;
  }
}

/** Fist nudges (m) tried for a middle key that would still cut the body: out to the right, up, forward, back. */
const NUDGES: readonly V3[] = [
  [0, 0, 0],
  [-0.1, 0, 0],
  [0, 0, 0.1],
  [-0.1, 0, 0.1],
  [0, 0.1, 0],
  [-0.1, 0.1, 0],
  [-0.2, 0, 0],
  [-0.1, 0.1, 0.1],
  [0, 0.2, 0],
  [-0.2, 0.15, 0],
  [-0.2, 0, 0.15],
  [0, 0.15, 0.15],
  [-0.3, 0.1, 0],
  [0, 0, -0.12],
];

/** Split the segment from keys[i] to keys[i + 1] if its middle strays (recursively, both halves). */
function split(ctx: BakeCtx, axis: V3, keys: ActKey[], specs: (ActSpec | null)[], i: number, depth: number): number {
  const a = keys[i]!;
  const b = keys[i + 1]!;
  const span = ctx.clearance!;
  handFrame(a.pose, false, axis, fa, da);
  handFrame(b.pose, false, axis, fb, db);
  const mid = new Float32Array(POSE_SIZE);
  const ends = Math.min(itemClearance(a.pose, axis, span.butt, span.reach), itemClearance(b.pose, axis, span.butt, span.reach));
  // Look along the blend in sixteenths: a flip can be brief.
  let strays = false;
  for (let q = 1; q <= 15 && !strays; q++) {
    const w = q / 16;
    for (let c = 0; c < POSE_SIZE; c++) mid[c] = a.pose[c]! + (b.pose[c]! - a.pose[c]!) * w;
    handFrame(mid, false, axis, fm, dm);
    const x0 = da[0]! + (db[0]! - da[0]!) * w;
    const y0 = da[1]! + (db[1]! - da[1]!) * w;
    const z0 = da[2]! + (db[2]! - da[2]!) * w;
    const l0 = Math.hypot(x0, y0, z0);
    const drift = Math.hypot(fm[0]! - (fa[0]! + (fb[0]! - fa[0]!) * w), fm[1]! - (fa[1]! + (fb[1]! - fa[1]!) * w), fm[2]! - (fa[2]! + (fb[2]! - fa[2]!) * w));
    const swing = l0 > 0.3 ? Math.acos(Math.max(-1, Math.min(1, (dm[0]! * x0 + dm[1]! * y0 + dm[2]! * z0) / l0))) : 0;
    const cut = itemClearance(mid, axis, span.butt, span.reach) < Math.min(CLEAR_MARGIN, ends - 0.005);
    strays = swing > SWING_OFF || drift > FIST_OFF || cut;
  }
  if (!strays) return 0;
  // Split as far as it goes; a stray left over is an arm changing branch (the rigid grip has no
  // wrist): that short step jumps cleanly from one pose to the next instead of blending through
  // the body.
  if (depth >= REFINE_DEPTH || b.t - a.t < REFINE_MIN) {
    keys[i + 1] = { t: b.t, ease: Ease.Step, pose: b.pose };
    return 0;
  }
  for (let c = 0; c < POSE_SIZE; c++) mid[c] = (a.pose[c]! + b.pose[c]!) * 0.5;
  handFrame(mid, false, axis, fm, dm);
  let ex = da[0]! + db[0]!;
  let ey = da[1]! + db[1]!;
  let ez = da[2]! + db[2]!;
  const el = Math.hypot(ex, ey, ez);
  const fx = (fa[0]! + fb[0]!) * 0.5;
  const fy = (fa[1]! + fb[1]!) * 0.5;
  const fz = (fa[2]! + fb[2]!) * 0.5;
  if (el > 0.3) {
    ex /= el;
    ey /= el;
    ez /= el;
  } else {
    // Opposite ends (a full turn of the item): the path's middle is the blend's own direction.
    ex = dm[0]!;
    ey = dm[1]!;
    ez = dm[2]!;
  }

  // The middle key: body halfway, the right arm solved from the segment's start for the path's
  // middle (nudged out from the body until the item clears it), the left hand on the shaft (or
  // halfway between its two goals).
  const ua = Bone.UpperArmR * 3;
  const sb = specs[i + 1]!;
  const sa = specs[i]!;
  const elbow = sb.armR?.elbow ?? sa.armR?.elbow;
  const p = new Float32Array(POSE_SIZE);
  let best: Float32Array | null = null;
  let bestClear = -Infinity;
  let gx = fx;
  let gy = fy;
  let gz = fz;
  for (const n of NUDGES) {
    p.set(mid);
    for (let c = ua; c < ua + 6; c++) p[c] = a.pose[c]!;
    const goal: ArmGoal = { fist: [fx + n[0], fy + n[1], fz + n[2]], aim: [ex, ey, ez], elbow };
    // Seeded from the segment's start, so the middle stays on the arm's branch where it can.
    solveArm(p, false, goal, axis);
    const clear = itemClearance(p, axis, span.butt, span.reach);
    if (clear > bestClear) {
      bestClear = clear;
      best = p.slice();
      gx = goal.fist[0];
      gy = goal.fist[1];
      gz = goal.fist[2];
    }
    if (clear >= CLEAR_MARGIN) break;
  }
  p.set(best!);
  const la = sa.armL;
  const lb = sb.armL;
  if (la && lb) {
    const ul = Bone.UpperArmL * 3;
    for (let c = ul; c < ul + 6; c++) p[c] = a.pose[c]!;
    const near: V3 = [(la.fist[0] + lb.fist[0]) * 0.5, (la.fist[1] + lb.fist[1]) * 0.5, (la.fist[2] + lb.fist[2]) * 0.5];
    if (la.onShaft && lb.onShaft) solveArm(p, true, { fist: shaftPoint(p, axis, near), elbow: lb.elbow }, ctx.axisL);
    else if (!la.onShaft && !lb.onShaft) {
      solvePose(a.pose, refineBones);
      const l0 = { x: 0, y: 0, z: 0 };
      bonePoint(refineBones, Bone.ForearmL, GRIP, l0);
      solvePose(b.pose, refineBones);
      const l1 = { x: 0, y: 0, z: 0 };
      bonePoint(refineBones, Bone.ForearmL, GRIP, l1);
      solveArm(p, true, { fist: [(l0.x + l1.x) * 0.5, (l0.y + l1.y) * 0.5, (l0.z + l1.z) * 0.5], elbow: lb.elbow }, ctx.axisL);
    }
  }
  // Timing: the middle goes where the segment's easing reaches half way, and the halves ease so the
  // whole keeps its feel (a snap stays fast at the start and settles at the end).
  const [x, e0, e1] = halfWay(b.ease);
  const t = a.t + (b.t - a.t) * x;
  keys.splice(i + 1, 0, { t, ease: e0, pose: p });
  keys[i + 2] = { t: b.t, ease: e1, pose: b.pose };
  // The middle key's goals, for splitting its halves again: the left goal is where its fist landed.
  let armL: ArmGoal | undefined;
  if (la && lb) {
    solvePose(p, refineBones);
    const lf = { x: 0, y: 0, z: 0 };
    bonePoint(refineBones, Bone.ForearmL, GRIP, lf);
    armL = { fist: [lf.x, lf.y, lf.z], onShaft: la.onShaft && lb.onShaft, elbow: lb.elbow ?? la.elbow };
  }
  const spec: ActSpec = { armR: { fist: [gx, gy, gz], aim: [ex, ey, ez], elbow }, ...(armL ? { armL } : {}) };
  specs.splice(i + 1, 0, spec);
  let added = 1;
  added += split(ctx, axis, keys, specs, i + 1, depth + 1);
  added += split(ctx, axis, keys, specs, i, depth + 1);
  return added;
}

/** Where an easing reaches half way (share of the segment), and the easings of the two halves. */
function halfWay(e: Ease): [number, Ease, Ease] {
  switch (e) {
    case Ease.Smooth:
      return [0.5, Ease.In, Ease.Out];
    case Ease.In:
      return [Math.SQRT1_2, Ease.In, Ease.Linear];
    case Ease.Out:
      return [1 - Math.SQRT1_2, Ease.Linear, Ease.Out];
    case Ease.Snap:
      return [1 - Math.cbrt(0.5), Ease.Linear, Ease.Out];
    default:
      return [0.5, Ease.Linear, Ease.Linear];
  }
}

function ease(kind: Ease, x: number): number {
  switch (kind) {
    case Ease.Linear:
      return x;
    case Ease.Smooth:
      return x * x * (3 - 2 * x);
    case Ease.Out: {
      const u = 1 - x;
      return 1 - u * u;
    }
    case Ease.In:
      return x * x;
    case Ease.Snap: {
      const u = 1 - x;
      return 1 - u * u * u;
    }
    case Ease.Step:
      return x < 1 ? 0 : 1;
  }
}

/** The two keys around a time and the eased blend between them (set by `keysAt`). */
export const KEYS: { a: Float32Array; b: Float32Array; e: number } = {
  a: new Float32Array(POSE_SIZE),
  b: new Float32Array(POSE_SIZE),
  e: 0,
};

/**
 * Find the keys around time `t` (clamped, or wrapped when cyclic): the pose there is
 * KEYS.a + (KEYS.b - KEYS.a) * KEYS.e. Lets callers blend a sample straight into their pose.
 */
export function keysAt(clip: ActClip, t: number): void {
  const keys = clip.keys;
  const n = keys.length;
  if (clip.cyclic && clip.dur > 0) t -= Math.floor(t / clip.dur) * clip.dur;
  if (!(t > keys[0]!.t)) {
    KEYS.a = keys[0]!.pose;
    KEYS.b = KEYS.a;
    KEYS.e = 0;
    return;
  }
  if (t >= clip.dur) {
    KEYS.a = keys[n - 1]!.pose;
    KEYS.b = KEYS.a;
    KEYS.e = 0;
    return;
  }
  let i = 0;
  while (i < n - 2 && keys[i + 1]!.t <= t) i++;
  const a = keys[i]!;
  const b = keys[i + 1]!;
  const span = b.t - a.t;
  KEYS.a = a.pose;
  KEYS.b = b.pose;
  KEYS.e = span > 0 ? ease(b.ease, (t - a.t) / span) : 1;
}

/** Write the clip pose at time `t` (s) into `out`. Clamped to the clip, or wrapped when cyclic. */
export function sampleAct(clip: ActClip, t: number, out: Float32Array): void {
  const keys = clip.keys;
  const n = keys.length;
  if (clip.cyclic && clip.dur > 0) t -= Math.floor(t / clip.dur) * clip.dur;
  if (!(t > keys[0]!.t)) {
    out.set(keys[0]!.pose);
    return;
  }
  if (t >= clip.dur) {
    out.set(keys[n - 1]!.pose);
    return;
  }
  let i = 0;
  while (i < n - 2 && keys[i + 1]!.t <= t) i++;
  const a = keys[i]!;
  const b = keys[i + 1]!;
  const span = b.t - a.t;
  const e = span > 0 ? ease(b.ease, (t - a.t) / span) : 1;
  const pa = a.pose;
  const pb = b.pose;
  for (let c = 0; c < POSE_SIZE; c++) {
    const v = pa[c]!;
    out[c] = v + (pb[c]! - v) * e;
  }
}

/**
 * Clip time for `u` seconds of play when the loop region repeats `loops` times in all
 * (loops = 1 plays the clip straight through).
 */
export function loopTime(clip: ActClip, u: number, loops: number): number {
  if (clip.loopA < 0 || loops <= 1 || u < clip.loopA) return u;
  const len = clip.loopB - clip.loopA;
  const extra = (loops - 1) * len;
  if (u < clip.loopA + loops * len) {
    const k = u - clip.loopA;
    return clip.loopA + (k - Math.floor(k / len) * len);
  }
  return u - extra;
}

/** Play length (s) of a clip with its loop region repeated `loops` times. */
export const playLength = (clip: ActClip, loops: number): number =>
  clip.dur + (clip.loopA >= 0 && loops > 1 ? (loops - 1) * (clip.loopB - clip.loopA) : 0);
