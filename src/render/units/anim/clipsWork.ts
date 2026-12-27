// Work clips of civil units (docs/TECH.md section 22.4, GDD section 3: crisp): hoeing a field,
// chopping wood, swinging a pick, hammering with a mallet (standing at a wall, or kneeling at the
// sill) and reading at the university. Each loops; a wind-up eases in, the blow snaps down and a
// recovery settles. Arms are absolute, the body and legs are offsets over the standing pose (the
// kneel replaces the legs). Times in seconds; model space as in clipKit.ts.
// The work layer plays every clip with a blow (`hit`) on its worker's shared beat (render/workBeat.ts,
// TECH 30) and holds its `rest` pose through a beat he lets pass. Soldiers digging in work with the
// field clips of their weapon family (clipsField.ts); engineers carry tools and use these.

import type { BeatKind } from '../../workBeat';
import { Ease, makeClip, type ActClip, type ActSpec, type ClipOptions, type KeyDef } from './act';
import type { ArmGoal, V3 } from './armIk';
import { at, ELBOW_DOWN_R, ELBOW_OUT_R, spec, u, type SetCtx } from './clipKit';
import { fieldClips } from './clipsField';
import { chat, restClips } from './clipsRest';
import { talk } from './clipsTalk';

/** Work kinds a civil soldier can play. */
export const Work = { None: 0, Hoe: 1, Chop: 2, Pick: 3, Hammer: 4, Read: 5, Talk: 6, Rest: 7 } as const;
export type Work = (typeof Work)[keyof typeof Work];

/** The beat a work kind's blows fall on, or null (reading has none). */
export function beatOfWork(kind: Work): BeatKind | null {
  switch (kind) {
    case Work.Hoe:
      return 'hoe';
    case Work.Chop:
      return 'chop';
    case Work.Pick:
      return 'pick';
    case Work.Hammer:
      return 'hammer';
    default:
      return null;
  }
}

/** The work clip kind for a beat. */
export function workOfBeat(beat: BeatKind): Work {
  return beat === 'hoe' ? Work.Hoe : beat === 'chop' ? Work.Chop : beat === 'pick' ? Work.Pick : Work.Hammer;
}

/** The work clips of one clip set: tool users get the four trades, staff users read. */
export interface WorkClips {
  readonly hoe: ActClip | null;
  readonly chop: ActClip | null;
  readonly pick: ActClip | null;
  /** Hammering variants: standing at chest height, kneeling at the sill. */
  readonly hammer: readonly ActClip[];
  readonly read: ActClip | null;
  /** Scholars talking together in their city (clipsTalk.ts, play-test round 6), and idle citizens (clipsRest.ts). */
  readonly talk: ActClip | null;
  /** What an idle citizen does on his own (clipsRest.ts), or none. */
  readonly rest?: readonly ActClip[];
}

// Accelerate into the contact key. The rebound is fast at first, then settles.
const { Smooth, Out, In } = Ease;

/** Right fist at `p`, item along `d`; the left hand on the shaft `s` meters up from the right fist. */
function two(p: V3, d: V3, s: number, elbow: V3 = ELBOW_DOWN_R): { armR: ArmGoal; armL: ArmGoal } {
  return { armR: { fist: p, aim: d, elbow }, armL: { fist: at(p, d, s), onShaft: true, elbow: [0.3, -1, 0] } };
}

/** A looping work clip: the last key repeats the first. `o` adds the blow and rest times. */
function loop(name: string, ctx: SetCtx, keys: readonly KeyDef[], o: ClipOptions = {}): ActClip {
  return makeClip(name, ctx, keys, { cyclic: true, fadeIn: 0.3, fadeOut: 0.3, ...o });
}

/** Feet set apart, knees soft: the working stance under every standing clip. */
const PLANT: ActSpec = { thighL: [-8, 0, 2], shinL: [10], thighR: [6, 0, -2], shinR: [8] };

// ---------------------------------------------------------------- hoe (farm)

function hoe(ctx: SetCtx): ActClip {
  // Raised: blade up high in front; struck: the right fist over the left hand before the belly, the
  // handle steep down and forward, the blade biting the soil a stride ahead; then drawn back. The raise
  // keeps the fist near the centre line with the elbow out, so the forearm holds the blade
  // (civilGear.ts HOE_BLADE_DEG) on the soil side of the handle through the whole stroke, and the
  // deeper bend and reachable fists put the edge in the soil (play-test round 6).
  const lift = spec(PLANT, { torso: [4, -6, 0], head: [2, 4, 0] }, two([-0.04, 1.3, 0.14], u(0.02, 0.8, 0.6), 0.36, ELBOW_OUT_R));
  const bent = { pelvis: [14, 0, 0], torso: [34, -4, 0], head: [12, 2, 0], thighL: [-20, 0, 2], shinL: [26], thighR: [-6, 0, -2], shinR: [22] } as const;
  const hit = spec(PLANT, bent, two([-0.03, 1.12, 0.19], u(0.05, -0.78, 0.62), 0.36, ELBOW_OUT_R));
  const sink = spec(hit, { torso: [36, -4, 0] }, two([-0.03, 1.1, 0.18], u(0.05, -0.82, 0.57), 0.36, ELBOW_OUT_R));
  const drag = spec(PLANT, { pelvis: [10, 0, 0], torso: [26, -4, 0], head: [10, 2, 0], thighL: [-14, 0, 2], shinL: [18], thighR: [-2, 0, -2], shinR: [14] }, two([-0.05, 1.2, 0.06], u(0.05, -0.9, 0.43), 0.36, ELBOW_OUT_R));
  return loop('work.hoe', ctx, [
    [0, Smooth, lift],
    [0.36, In, hit],
    [0.5, Out, sink],
    [0.9, Smooth, drag],
    [1.4, Smooth, lift],
  ], { hit: 0.36, rest: 0.9 });
}

// ---------------------------------------------------------------- axe (woodcutter)

function chop(ctx: SetCtx): ActClip {
  // Wound up over the right shoulder, swung down and across into a trunk at waist height, worked free.
  const wind = spec(PLANT, { pelvis: [0, -12, 0], torso: [-2, -30, 0], head: [-2, 26, 0] }, two([-0.22, 1.5, -0.02], u(-0.42, 0.62, -0.66), 0.16, ELBOW_OUT_R));
  const hit = spec(PLANT, { pelvis: [2, 10, 0], torso: [16, 18, 0], head: [-6, -12, 0], thighL: [-14, 0, 2], shinL: [16] }, two([0.0, 1.06, 0.42], u(0.56, 0.02, 0.83), 0.16));
  const bite = spec(hit, { torso: [17, 20, 0] }, two([0.02, 1.05, 0.41], u(0.58, -0.02, 0.81), 0.16));
  const free = spec(PLANT, { pelvis: [0, 2, 0], torso: [8, 0, 0], head: [-2, -2, 0] }, two([-0.1, 1.14, 0.22], u(0.25, 0.55, 0.8), 0.16));
  return loop('work.chop', ctx, [
    [0, Smooth, wind],
    [0.4, In, hit],
    [0.52, Out, bite],
    [0.86, Smooth, free],
    [1.3, Smooth, wind],
  ], { hit: 0.4, rest: 0.86 });
}

// ---------------------------------------------------------------- pick (mine)

function pick(ctx: SetCtx): ActClip {
  // Raised high overhead with the head behind, driven down into the rock in front, levered up. The
  // raise keeps the fist on the centre line, so the forearm turns the pick head (civilGear.ts pick)
  // into the swing plane through the raise and the blow (play-test round 5: it was turned sideways).
  const raise = spec(PLANT, { torso: [-10, 0, 0], head: [-8, 0, 0] }, two([0, 1.62, -0.12], u(0.02, 0.5, -0.86), 0.24, ELBOW_OUT_R));
  const hit = spec(PLANT, { pelvis: [8, 0, 0], torso: [32, 0, 0], head: [14, 0, 0], thighL: [-30, 0, 3], shinL: [40], thighR: [-16, 0, -3], shinR: [34] }, two([-0.02, 1.0, 0.26], u(0.02, -0.82, 0.57), 0.24, ELBOW_OUT_R));
  const bite = spec(hit, { torso: [33, 0, 0] }, two([-0.02, 0.98, 0.25], u(0.02, -0.86, 0.5), 0.24, ELBOW_OUT_R));
  const lever = spec(PLANT, { pelvis: [5, 0, 0], torso: [20, 0, 0], head: [8, 0, 0], thighL: [-14, 0, 2], shinL: [18], thighR: [-4, 0, -2], shinR: [14] }, two([-0.06, 1.04, 0.2], u(0.02, -0.4, 0.92), 0.24, ELBOW_DOWN_R));
  return loop('work.pick', ctx, [
    [0, Smooth, raise],
    [0.46, In, hit],
    [0.58, Out, bite],
    [0.98, Smooth, lever],
    [1.55, Smooth, raise],
  ], { hit: 0.46, rest: 0.98 });
}

// ---------------------------------------------------------------- mallet (construction and repair)

/** Left hand holding a peg or a plank where the mallet lands. */
const HOLD_HIGH: ArmGoal = { fist: [0.06, 1.14, 0.42], elbow: [0.4, -1, 0] };
const HOLD_LOW: ArmGoal = { fist: [0.08, 0.44, 0.46], elbow: [0.4, -1, 0] };

function hammerHigh(ctx: SetCtx): ActClip {
  const body = spec(PLANT, { torso: [6, -8, 0], head: [6, 6, 0] });
  const up = spec(body, { armR: { fist: [-0.2, 1.46, 0.16], aim: u(-0.05, 0.62, -0.78), elbow: ELBOW_OUT_R }, armL: HOLD_HIGH });
  const hit = spec(body, { torso: [10, -2, 0] }, { armR: { fist: [-0.1, 1.12, 0.3], aim: u(0.12, 0.3, 0.95) }, armL: HOLD_HIGH });
  const rebound = spec(body, { torso: [9, -4, 0] }, { armR: { fist: [-0.12, 1.17, 0.27], aim: u(0.1, 0.5, 0.86) }, armL: HOLD_HIGH });
  return loop('work.hammer', ctx, [
    [0, Smooth, up],
    [0.24, In, hit],
    [0.34, Out, rebound],
    [0.64, Smooth, up],
  ], { hit: 0.24, rest: 0.34 });
}

/** Kneeling on the right knee, the left foot forward. */
const KNEEL: ActSpec = {
  pelvis: [6, -6, 0],
  thighL: [-82, 0, 6],
  shinL: [84],
  thighR: [6, 0, -4],
  shinR: [92],
  offset: [0, -0.44, 0],
};

function hammerLow(ctx: SetCtx): ActClip {
  const body = spec(KNEEL, { torso: [28, -8, 0], head: [16, 6, 0] });
  const up = spec(body, { armR: { fist: [-0.18, 0.92, 0.3], aim: u(-0.05, 0.75, -0.66), elbow: ELBOW_OUT_R }, armL: HOLD_LOW });
  const hit = spec(body, { torso: [32, -2, 0] }, { armR: { fist: [-0.08, 0.5, 0.36], aim: u(0.1, -0.05, 0.99) }, armL: HOLD_LOW });
  const rebound = spec(body, { torso: [31, -4, 0] }, { armR: { fist: [-0.1, 0.56, 0.34], aim: u(0.1, 0.25, 0.96) }, armL: HOLD_LOW });
  return makeClip(
    'work.hammerLow',
    ctx,
    [
      [0, Smooth, up],
      [0.28, In, hit],
      [0.38, Out, rebound],
      [0.72, Smooth, up],
    ],
    { cyclic: true, legsReplace: true, fadeIn: 0.4, fadeOut: 0.4, hit: 0.28, rest: 0.38 },
  );
}

// ---------------------------------------------------------------- reading (scholars at the university)

function read(ctx: SetCtx): ActClip {
  // The book held open before the chest in both hands, head bowed; now and then a page turns.
  const body = spec(PLANT, { torso: [6, 0, 0], head: [22, 0, 0] });
  const book = (x: number, y: number): ArmGoal => ({ fist: [-0.08 + x, 1.16 + y, 0.3], aim: u(0.2, 0.6, 0.77), elbow: [-0.5, -1, 0] });
  const support: ArmGoal = { fist: [0.08, 1.12, 0.32], elbow: [0.5, -1, 0] };
  const a = spec(body, { armR: book(0, 0), armL: support });
  const b = spec(body, { torso: [7, 3, 0], head: [26, 4, 0], armR: book(0.004, -0.012), armL: { fist: [0.08, 1.11, 0.33], elbow: [0.5, -1, 0] } });
  const lift = spec(body, { torso: [6, -2, 0], head: [20, -6, 0], armR: book(0, 0), armL: { fist: [0.02, 1.26, 0.36], elbow: [0.5, -1, 0] } });
  const over = spec(body, { torso: [6, -4, 0], head: [18, -10, 0], armR: book(0, 0), armL: { fist: [-0.1, 1.24, 0.36], elbow: [0.4, -1, 0] } });
  return loop('work.read', ctx, [
    [0, Smooth, a],
    [1.6, Smooth, b],
    [2.8, Smooth, a],
    [3.15, In, lift],
    [3.5, Out, over],
    [3.9, Smooth, a],
    [5.2, Smooth, a],
  ]);
}

/**
 * Work clips for a clip set: work tools get the trades, staffs (scholars) read, and the foot soldiers
 * who dig in work with their own weapon (clipsField.ts); riders, gun and engine crews have none.
 */
export function workClips(ctx: SetCtx): WorkClips | null {
  if (ctx.mounted) return null;
  if (ctx.kind === 'tool') return { hoe: hoe(ctx), chop: chop(ctx), pick: pick(ctx), hammer: [hammerHigh(ctx), hammerLow(ctx)], read: null, talk: chat(ctx), rest: restClips(ctx) };
  if (ctx.kind === 'staff') return { hoe: null, chop: null, pick: null, hammer: [], read: read(ctx), talk: talk(ctx) };
  const drive = fieldClips(ctx);
  if (drive === null) return null;
  return { hoe: drive, chop: drive, pick: null, hammer: [drive], read: null, talk: null };
}

/** The clip for a work kind (hammer variant `variant`), or null when the set has none. */
export function workClip(w: WorkClips, kind: Work, variant: number): ActClip | null {
  switch (kind) {
    case Work.Hoe:
      return w.hoe;
    case Work.Chop:
      return w.chop;
    case Work.Pick:
      return w.pick;
    case Work.Hammer:
      return w.hammer.length > 0 ? w.hammer[variant % w.hammer.length]! : null;
    case Work.Read:
      return w.read;
    case Work.Talk:
      return w.talk;
    case Work.Rest:
      return w.rest?.length ? w.rest[variant % w.rest.length]! : null;
    default:
      return null;
  }
}
