// Siege engine crew clips (docs/TECH.md section 23.4, GDD section 3: crisp). Crews have empty hands.
// They stand by the engine with a hand on its frame, fight with fists and shoves, and work the engine
// by its kind: bolt throwers are winched and loaded with a bolt and shot by a trigger; a traction
// stone thrower is hauled down hand over hand and fired by every man yanking his rope; counterweight
// trebuchets are wound down at a windlass, loaded with a stone and loosed by a pin. Ram crews grip
// the frame and heave with each blow; ladder crews push the ladder and brace it up as it rises.
// Every engine pose is authored for a man with the engine on his right; `mirrorClip` gives the men
// on its other side. Times in seconds; model space as in clipKit.ts.

import type { GunId } from '../../../data/units';
import { Ease, makeClip, type ActClip, type ActSpec, type KeyDef } from './act';
import type { ArmGoal, V3 } from './armIk';
import { CROUCH, LUNGE, mirrorClip, spec, STANCE, type SetCtx } from './clipKit';
import type { MeleeClips } from './clipsMelee';

const { Smooth, Out, In, Snap, Linear } = Ease;

/** How a crew works its engine. */
export type EngineGroup = 'bolt' | 'traction' | 'weight' | 'ram' | 'ladder';

export function engineGroup(gun: GunId | null | undefined): EngineGroup {
  switch (gun) {
    case 'ishihajiki':
      return 'traction';
    case 'manjaniq':
    case 'trebuchet':
    case 'warwolf':
      return 'weight';
    case 'ram':
      return 'ram';
    case 'ladder':
      return 'ladder';
    default:
      return 'bolt';
  }
}

/** Engine poses outside the sim's actions (EngineLayer picks them from the engine's state). */
export interface EngineClips {
  /** Hands on the frame, leaning in, while the engine rolls (held; the legs keep walking). */
  readonly push: ActClip;
  /** Rams: hands on the frame (held), and the heave of one blow played from the blow (held at its end, drawn back). */
  readonly grip: ActClip | null;
  readonly heave: ActClip | null;
  /** Ladders: bracing it up while it rises (cyclic), steadying it once it stands (held). */
  readonly raise: ActClip | null;
  readonly hold: ActClip | null;
}

/** The action clips of a crew side (the authored side, or the mirrored one). */
export interface CrewSide {
  readonly standby: ActClip;
  readonly aim: ActClip | null;
  readonly fire: ActClip | null;
  readonly reload: readonly ActClip[];
  readonly engine: EngineClips;
}

export interface CrewClips extends MeleeClips {
  readonly group: EngineGroup;
  /** [engine on the man's right (as authored), engine on his left (mirrored)]. */
  readonly sides: readonly [CrewSide, CrewSide];
}

/**
 * Heave of a ram blow: the strike lands this far (s) into the clip, which starts at the sim's blow
 * (`firedAt`), as the engine renderer swings the log home (its RAM_STRIKE).
 */
export const HEAVE_STRIKE = 0.14;

const hand = (p: V3, elbow: V3): ArmGoal => ({ fist: p, elbow });
const R_DOWN: V3 = [-0.5, -1, 0];
const L_DOWN: V3 = [0.5, -1, 0];
const R_OUT: V3 = [-1, -0.4, 0];
const L_OUT: V3 = [1, -0.4, 0];

/** Hands at `r` and `l`, over `body`. */
const hands = (body: ActSpec, r: V3, l: V3, er: V3 = R_DOWN, el: V3 = L_DOWN): ActSpec => spec(body, { armR: hand(r, er), armL: hand(l, el) });

function held(name: string, ctx: SetCtx, from: ActSpec, to: ActSpec, legsReplace = false): ActClip {
  return makeClip(
    name,
    ctx,
    [
      [0, Smooth, from],
      [0.3, Out, to],
    ],
    { hold: true, legsReplace, fadeIn: 0.15, fadeOut: 0.3 },
  );
}

function loopClip(name: string, ctx: SetCtx, a: ActSpec, b: ActSpec, half = 1.3): ActClip {
  return makeClip(
    name,
    ctx,
    [
      [0, Smooth, a],
      [half, Smooth, b],
      [half * 2, Smooth, a],
    ],
    { cyclic: true, fadeIn: 0.25, fadeOut: 0.3 },
  );
}

// ---------------------------------------------------------------- fists (crews fight unarmed)

function fists(ctx: SetCtx): MeleeClips {
  const guardBody = spec(STANCE, { torso: [6, -14, 0], head: [-6, 12, 0] });
  const readyA = hands(guardBody, [-0.1, 1.36, 0.22], [0.1, 1.4, 0.3]);
  const readyB = hands(spec(guardBody, { torso: [7, -13, 1] }), [-0.1, 1.35, 0.22], [0.1, 1.39, 0.3]);
  const ready = loopClip('crew.guard', ctx, readyA, readyB);
  const swing = (name: string, keys: readonly KeyDef[], hit: number): ActClip =>
    makeClip(name, ctx, keys, { hit, fadeIn: 0.1, fadeOut: 0.22, minPlay: hit + 0.12 });
  const jab = swing(
    'crew.jab',
    [
      [0, Smooth, readyA],
      [0.22, In, hands(spec(STANCE, { torso: [4, -22, 0], head: [-4, 18, 0] }), [-0.1, 1.36, 0.2], [0.12, 1.38, 0.14])],
      [0.32, Snap, hands(spec(LUNGE, { torso: [12, 14, 0], head: [-8, -6, 0] }), [-0.1, 1.36, 0.16], [0.03, 1.46, 0.62], R_DOWN, [0.3, -1, 0])],
      [0.46, Out, hands(spec(LUNGE, { torso: [13, 15, 0], head: [-8, -6, 0] }), [-0.1, 1.36, 0.16], [0.03, 1.45, 0.6], R_DOWN, [0.3, -1, 0])],
      [0.85, Smooth, readyA],
    ],
    0.32,
  );
  const cross = swing(
    'crew.cross',
    [
      [0, Smooth, readyA],
      [0.26, In, hands(spec(STANCE, { pelvis: [0, -8, 0], torso: [4, -26, 0], head: [-4, 22, 0] }), [-0.16, 1.36, 0.06], [0.1, 1.42, 0.3])],
      [0.36, Snap, hands(spec(LUNGE, { pelvis: [2, 8, 0], torso: [14, 22, 0], head: [-8, -10, 0] }), [-0.02, 1.46, 0.6], [0.12, 1.38, 0.18], [-0.3, -1, 0])],
      [0.5, Out, hands(spec(LUNGE, { pelvis: [2, 8, 0], torso: [15, 24, 0], head: [-8, -10, 0] }), [0.0, 1.44, 0.58], [0.12, 1.37, 0.17], [-0.3, -1, 0])],
      [0.95, Smooth, readyA],
    ],
    0.36,
  );
  const shove = swing(
    'crew.shove',
    [
      [0, Smooth, readyA],
      [0.28, In, hands(spec(STANCE, CROUCH, { torso: [10, -4, 0], head: [-10, 2, 0] }), [-0.14, 1.22, 0.16], [0.14, 1.22, 0.16], R_OUT, L_OUT)],
      [0.38, Snap, hands(spec(LUNGE, { torso: [18, 0, 0], head: [-12, 0, 0] }), [-0.15, 1.3, 0.62], [0.15, 1.3, 0.62], R_OUT, L_OUT)],
      [0.52, Out, hands(spec(LUNGE, { torso: [19, 0, 0], head: [-12, 0, 0] }), [-0.15, 1.29, 0.6], [0.15, 1.29, 0.6], R_OUT, L_OUT)],
      [1.0, Smooth, readyA],
    ],
    0.38,
  );
  const up = hands(spec(STANCE, { torso: [-4, -6, 0], head: [8, 4, 0] }), [-0.08, 1.62, 0.24], [0.08, 1.64, 0.26], R_OUT, L_OUT);
  const impact = hands(spec(STANCE, { torso: [-9, -8, 0], head: [12, 4, 0] }), [-0.08, 1.63, 0.2], [0.08, 1.65, 0.22], R_OUT, L_OUT);
  const block = makeClip(
    'crew.block',
    ctx,
    [
      [0, Smooth, readyA],
      [0.06, Snap, up],
      [0.13, Out, impact],
      [0.45, Smooth, up],
      [0.8, Smooth, readyA],
    ],
    { fadeIn: 0.04, fadeOut: 0.2, minPlay: 0.18 },
  );
  const brace = held('crew.brace', ctx, readyA, spec(readyA, CROUCH, { torso: [14, -10, 0], head: [-12, 8, 0] }), true);
  const run = hands({ torso: [14, -4, 0], head: [-12, 2, 0] }, [-0.16, 1.24, 0.2], [0.16, 1.24, 0.2]);
  const charge = makeClip(
    'crew.charge',
    ctx,
    [
      [0, Smooth, run],
      [1, Smooth, run],
    ],
    { hold: true, fadeIn: 0.3, fadeOut: 0.35 },
  );
  return { ready, swings: [jab, cross, shove], block, brace, charge };
}

// ---------------------------------------------------------------- engine work (engine on the man's right)

/** By the engine: right hand on its frame, left hand on the hip. */
function standbyPoses(): [ActSpec, ActSpec] {
  const body = spec(STANCE, { torso: [2, -10, 0], head: [-2, 12, 0] });
  const a = hands(body, [-0.38, 1.04, 0.16], [0.21, 1.0, -0.03], R_DOWN, [1, -0.2, -0.3]);
  const b = hands(spec(body, { torso: [3, -9, 1] }), [-0.38, 1.03, 0.16], [0.21, 0.99, -0.03], R_DOWN, [1, -0.2, -0.3]);
  return [a, b];
}

/** Turning a windlass crank at the right front: both hands on the handle, 8 steps a turn. */
function winch(ctx: SetCtx, rest: ActSpec): ActClip {
  const c: V3 = [-0.3, 1.1, 0.28];
  const r = 0.14;
  const turn = 0.9;
  const start = 0.3;
  const keys: KeyDef[] = [[0, Smooth, rest]];
  const at = new Map<number, ActSpec>();
  for (let i = 0; i <= 8; i++) {
    const k = i % 8;
    let s = at.get(k);
    if (!s) {
      const a = (k / 8) * Math.PI * 2;
      // The handle goes over the top and comes down at the front: lean in as it comes down and back.
      const y = c[1] + r * Math.cos(a);
      const z = c[2] + r * Math.sin(a);
      const lean = 10 + 8 * Math.sin(a) + 4 * (1 - Math.cos(a));
      const body = spec(STANCE, { torso: [lean, -18, 0], head: [-lean * 0.6, 12, 0], offset: [0, -0.012 * (1 - Math.cos(a)), 0] });
      s = hands(body, [c[0] - 0.04, y, z], [c[0] + 0.09, y, z], R_DOWN, [0.3, -1, 0]);
      at.set(k, s);
    }
    keys.push([start + (i * turn) / 8, i === 0 ? Smooth : Linear, s]);
  }
  keys.push([start + turn + 0.35, Smooth, rest]);
  return makeClip('crew.winch', ctx, keys, { fill: true, loop: [start, start + turn], fadeIn: 0.2, fadeOut: 0.3 });
}

/** Hauling a rope down hand over hand from above, sinking into each pull. */
function haul(ctx: SetCtx, rest: ActSpec): ActClip {
  const pull = (rightHigh: boolean): ActSpec =>
    hands(
      spec(STANCE, CROUCH, { torso: [-6, -4, 0], head: [-16, 4, 0], thighL: [-20], shinL: [30], thighR: [-16], shinR: [26], offset: [0, -0.03, -0.02] }),
      rightHigh ? [-0.06, 1.9, 0.34] : [-0.05, 1.24, 0.3],
      rightHigh ? [0.04, 1.24, 0.3] : [0.04, 1.9, 0.34],
      R_DOWN,
      L_DOWN,
    );
  const mid = hands(spec(STANCE, { torso: [-2, -4, 0], head: [-20, 4, 0] }), [-0.05, 1.58, 0.33], [0.04, 1.58, 0.33]);
  const a = pull(true);
  const b = pull(false);
  return makeClip(
    'crew.haul',
    ctx,
    [
      [0, Smooth, rest],
      [0.35, Smooth, a],
      [0.68, Smooth, mid],
      [1.0, Out, b],
      [1.33, Smooth, mid],
      [1.65, Out, a],
      [2.0, Smooth, rest],
    ],
    { fill: true, loop: [0.35, 1.65], legsReplace: true, fadeIn: 0.2, fadeOut: 0.3 },
  );
}

/** Lifting a stone from the ground, carrying it round and heaving it into the sling or cup. */
function loadStone(ctx: SetCtx, rest: ActSpec): ActClip {
  return makeClip(
    'crew.loadStone',
    ctx,
    [
      [0, Smooth, rest],
      [0.45, Smooth, hands(spec(CROUCH, { thighL: [-60], shinL: [80], thighR: [-56], shinR: [76], torso: [40, 0, 0], head: [-16, 0, 0], offset: [0, -0.1, 0] }), [-0.09, 0.46, 0.46], [0.11, 0.46, 0.46], R_OUT, L_OUT)],
      [0.9, Out, hands(spec(STANCE, { torso: [6, 0, 0], head: [-4, 0, 0] }), [-0.09, 1.14, 0.3], [0.11, 1.14, 0.3], R_OUT, L_OUT)],
      [1.3, Smooth, hands(spec(STANCE, { pelvis: [0, -10, 0], torso: [6, -26, 0], head: [-4, 14, 0] }), [-0.28, 1.22, 0.3], [-0.06, 1.24, 0.38], R_OUT, L_OUT)],
      [1.6, Out, hands(spec(LUNGE, { pelvis: [0, -10, 0], torso: [14, -30, 0], head: [-14, 14, 0] }), [-0.36, 1.44, 0.46], [-0.14, 1.46, 0.52], R_OUT, L_OUT)],
      [2.1, Smooth, rest],
      [2.4, Smooth, rest],
    ],
    { hold: true, legsReplace: true, fadeIn: 0.2, fadeOut: 0.3 },
  );
}

/** Lifting a bolt from the ground at the left, laying it on the stock at the right, sliding it home. */
function loadBolt(ctx: SetCtx, rest: ActSpec): ActClip {
  const turned = spec(STANCE, { pelvis: [0, -12, 0], torso: [12, -24, 0], head: [-10, 12, 0] });
  return makeClip(
    'crew.loadBolt',
    ctx,
    [
      [0, Smooth, rest],
      [0.45, Smooth, hands(spec(CROUCH, { thighL: [-56], shinL: [76], thighR: [-50], shinR: [70], torso: [36, 18, 0], head: [-12, 6, 0], offset: [0, -0.09, 0] }), [0.02, 0.46, 0.4], [0.24, 0.46, 0.22], R_OUT, L_OUT)],
      [0.9, Out, hands(spec(STANCE, { torso: [6, -6, 0], head: [-4, 4, 0] }), [-0.06, 1.12, 0.12], [-0.02, 1.14, 0.46], R_DOWN, [0.6, -1, 0])],
      [1.3, Smooth, hands(turned, [-0.28, 1.1, 0.08], [-0.2, 1.12, 0.4], R_DOWN, [0.6, -1, 0])],
      [1.65, Out, hands(spec(turned, { torso: [16, -24, 0] }), [-0.28, 1.08, 0.2], [-0.2, 1.1, 0.5], R_DOWN, [0.6, -1, 0])],
      [2.05, Smooth, rest],
      [2.3, Smooth, rest],
    ],
    { hold: true, legsReplace: true, fadeIn: 0.2, fadeOut: 0.3 },
  );
}

function engineWork(ctx: SetCtx, group: EngineGroup): CrewSide {
  const [restA, restB] = standbyPoses();
  const standby = loopClip(`crew.standby`, ctx, restA, restB);

  // Shared engine poses: pushing it along.
  const pushPose = hands(spec({ torso: [22, -4, 0], head: [-16, 2, 0] }), [-0.16, 1.2, 0.5], [0.12, 1.2, 0.5], R_OUT, L_OUT);
  const push = held('crew.push', ctx, restA, pushPose);

  let grip: ActClip | null = null;
  let heave: ActClip | null = null;
  let raise: ActClip | null = null;
  let hold: ActClip | null = null;
  let aim: ActClip | null = null;
  let fire: ActClip | null = null;
  let reload: ActClip[] = [];

  // The master lays the engine: points at the target, the trigger rope in his right hand.
  const pointPose = hands(spec(STANCE, { torso: [-2, -10, 0], head: [-12, 10, 0] }), [-0.34, 1.18, 0.12], [0.22, 1.58, 0.5], R_DOWN, [0.3, -1, 0]);
  const point = held('crew.point', ctx, restA, pointPose);

  switch (group) {
    case 'bolt': {
      // Sight along the stock, a hand on the trigger; the shot snaps the trigger back.
      const sight = hands(spec(CROUCH, { torso: [28, -18, 0], head: [-18, 16, 0] }), [-0.3, 0.98, 0.06], [-0.22, 1.02, 0.36], R_DOWN, [0.4, -1, 0]);
      aim = held('crew.sight', ctx, restA, sight, true);
      fire = makeClip(
        'crew.trigger',
        ctx,
        [
          [0, Smooth, sight],
          [0.05, Snap, hands(spec(CROUCH, { torso: [18, -22, 0], head: [-10, 18, 0] }), [-0.3, 1.04, -0.06], [-0.2, 1.06, 0.3], R_DOWN, [0.4, -1, 0])],
          [0.4, Out, hands(spec(STANCE, { torso: [4, -16, 0], head: [-8, 14, 0] }), [-0.34, 1.06, 0.06], [0.16, 1.08, 0.2])],
          [1.1, Smooth, restA],
        ],
        { legsReplace: true, fadeIn: 0.04, fadeOut: 0.3, minPlay: 0.3 },
      );
      reload = [winch(ctx, restA), loadBolt(ctx, restA)];
      break;
    }
    case 'traction': {
      aim = point;
      // Every man yanks his rope down at once: the arm flies up and the stone goes.
      const high = hands(spec(STANCE, { torso: [-8, -4, 0], head: [-22, 4, 0] }), [-0.06, 1.95, 0.32], [0.06, 1.95, 0.32]);
      const low = hands(spec(CROUCH, { thighL: [-58], shinL: [74], thighR: [-52], shinR: [70], torso: [26, -4, 0], head: [-14, 4, 0], offset: [0, -0.1, -0.03] }), [-0.06, 1.0, 0.3], [0.06, 1.0, 0.3], R_OUT, L_OUT);
      fire = makeClip(
        'crew.yank',
        ctx,
        [
          [0, Smooth, restA],
          [0.04, Snap, high],
          [0.14, Snap, low],
          [0.55, Out, spec(low, { torso: [22, -4, 0], head: [-24, 4, 0] })],
          [1.3, Smooth, restA],
        ],
        { legsReplace: true, fadeIn: 0.03, fadeOut: 0.3, minPlay: 0.45 },
      );
      reload = [haul(ctx, restA), loadStone(ctx, restA), haul(ctx, restA)];
      break;
    }
    case 'weight': {
      aim = point;
      // The pin is yanked; everyone steps back and watches the arm go over.
      fire = makeClip(
        'crew.loose',
        ctx,
        [
          [0, Smooth, pointPose],
          [0.06, Snap, hands(spec(STANCE, { torso: [-4, -26, 0], head: [-14, 18, 0] }), [-0.36, 1.1, -0.2], [0.2, 1.3, 0.3])],
          [0.45, Out, hands(spec(STANCE, { torso: [-10, -10, 0], head: [-34, 4, 0], offset: [0, 0, -0.08] }), [-0.28, 1.02, 0.0], [0.24, 1.02, 0.0])],
          [1.4, Smooth, restA],
        ],
        { fadeIn: 0.04, fadeOut: 0.3, minPlay: 0.3 },
      );
      reload = [winch(ctx, restA), winch(ctx, restA), loadStone(ctx, restA)];
      break;
    }
    case 'ram': {
      // Hands on the log's handle to the right at shoulder height; each blow is a heave.
      const gripBody = spec(STANCE, { torso: [8, -22, 0], head: [-6, 16, 0] });
      const gripPose = hands(gripBody, [-0.42, 1.34, 0.02], [-0.26, 1.36, 0.3], R_DOWN, [0.4, -1, 0]);
      const back = hands(spec(STANCE, { torso: [-4, -28, 0], head: [-2, 20, 0], thighL: [-4], thighR: [14], shinR: [12], offset: [0, 0, -0.06] }), [-0.44, 1.34, -0.2], [-0.32, 1.36, 0.1], R_DOWN, [0.4, -1, 0]);
      const strike = hands(spec(LUNGE, { torso: [18, -14, 0], head: [-12, 10, 0], offset: [0, 0, 0.08] }), [-0.38, 1.36, 0.28], [-0.2, 1.38, 0.48], R_DOWN, [0.4, -1, 0]);
      grip = held('crew.grip', ctx, restA, gripPose);
      heave = makeClip(
        'crew.heave',
        ctx,
        [
          [0, Smooth, back],
          [HEAVE_STRIKE, In, strike],
          [HEAVE_STRIKE + 0.4, Out, spec(strike, { torso: [20, -12, 0] })],
          [HEAVE_STRIKE + 0.9, Smooth, gripPose],
          [HEAVE_STRIKE + 3.1, Smooth, back],
        ],
        { hold: true, fadeIn: 0.1, fadeOut: 0.3 },
      );
      fire = makeClip(
        'crew.blow',
        ctx,
        [
          [0, Smooth, back],
          [HEAVE_STRIKE, In, strike],
          [HEAVE_STRIKE + 0.4, Out, spec(strike, { torso: [20, -12, 0] })],
          [HEAVE_STRIKE + 0.9, Smooth, gripPose],
        ],
        { fadeIn: 0.04, fadeOut: 0.3, minPlay: 0.3 },
      );
      break;
    }
    case 'ladder': {
      // Bracing the ladder up as it rises: arms high, pushing in short heaves; once up, steadying it.
      const legs: ActSpec = { thighL: [-40, 0, 4], shinL: [50], thighR: [28, 0, -4], shinR: [20], offset: [0, -0.05, 0.02] };
      const pushA = hands(spec(legs, { torso: [16, 0, 0], head: [-34, 0, 0] }), [-0.15, 1.78, 0.32], [0.15, 1.78, 0.32], R_OUT, L_OUT);
      const pushB = hands(spec(legs, { torso: [20, 0, 0], head: [-30, 0, 0], offset: [0, -0.04, 0.05] }), [-0.15, 1.9, 0.44], [0.15, 1.9, 0.44], R_OUT, L_OUT);
      raise = makeClip(
        'crew.raise',
        ctx,
        [
          [0, Smooth, pushA],
          [0.45, Out, pushB],
          [1.2, Smooth, pushA],
        ],
        { cyclic: true, legsReplace: true, fadeIn: 0.3, fadeOut: 0.35 },
      );
      hold = held('crew.steady', ctx, restA, hands(spec(STANCE, { torso: [6, 0, 0], head: [-28, 0, 0] }), [-0.18, 1.52, 0.4], [0.18, 1.52, 0.4], R_OUT, L_OUT));
      // The sim's raising work ('reload' at the wall): heave after heave over the raise time.
      reload = [
        makeClip(
          'crew.raiseLadder',
          ctx,
          [
            [0, Smooth, restA],
            [0.3, Smooth, pushA],
            [0.75, Out, pushB],
            [1.5, Smooth, pushA],
            [1.9, Smooth, restA],
          ],
          { fill: true, loop: [0.3, 1.5], legsReplace: true, fadeIn: 0.3, fadeOut: 0.35 },
        ),
      ];
      fire = makeClip(
        'crew.heaveUp',
        ctx,
        [
          [0, Smooth, pushA],
          [0.1, Snap, pushB],
          [0.8, Smooth, pushA],
        ],
        { legsReplace: true, fadeIn: 0.05, fadeOut: 0.3, minPlay: 0.2 },
      );
      break;
    }
  }
  return { standby, aim, fire, reload, engine: { push, grip, heave, raise, hold } };
}

function mirrorSide(s: CrewSide): CrewSide {
  const m = (c: ActClip | null): ActClip | null => (c === null ? null : mirrorClip(c));
  const e = s.engine;
  return {
    standby: mirrorClip(s.standby),
    aim: m(s.aim),
    fire: m(s.fire),
    reload: s.reload.map((c) => mirrorClip(c)),
    engine: { push: mirrorClip(e.push), grip: m(e.grip), heave: m(e.heave), raise: m(e.raise), hold: m(e.hold) },
  };
}

/** Clips of a siege engine crew (weapon family 'crew') for the engine in `ctx.gun`. */
export function engineCrewClips(ctx: SetCtx): CrewClips {
  const group = engineGroup(ctx.gun);
  const side = engineWork(ctx, group);
  return { ...fists(ctx), group, sides: [side, mirrorSide(side)] };
}
