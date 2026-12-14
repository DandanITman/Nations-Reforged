// Sling clips (docs/GDD.md sections 3 and 9.4): the sling hangs from the right fist; the aim raises it
// and whirls it overhead about three turns, ending cocked behind the shoulder, so the sim's 'fire'
// whips it forward over the head and lets the stone go; the reload fetches a stone from the bag at
// the left hip and loads the pouch. Close in, the loaded sling is lashed like a flail and the free
// hand punches. Times in seconds; model space as in clipKit.ts.

import { Ease, makeClip, type ActClip, type ActSpec, type KeyDef } from './act';
import type { ArmGoal, V3 } from './armIk';
import { at, CROUCH, LUNGE, nudge, shoulderR, SHIELD_GUARD, SHIELD_HIGH, SHIELD_PUNCH, spec, STANCE, u, type SetCtx } from './clipKit';
import type { RangedClips } from './clipsRanged';

const { Smooth, Out, In, Snap, Linear } = Ease;

/** Pouch distance from the fist (m) when the visual does not say. */
const REACH = 0.65;
/** Whirl: cone half-angle, and the cone axis tilt out to the right (away from the head), degrees. */
const CONE = 46;
const TILT = 22;
/** Upper arm direction while whirling (raised above the right shoulder, out to the right). */
const UPPER = u(-0.42, 0.9, 0.08);
const UPPER_LEN = 0.29;
const FORE_LEN = 0.285;
/** Whirl steps: 45 degrees each, from pointing right (180) down to cocked back right (-135). */
const STEP = 45;
const FROM = 180;
const STEPS = 23;
/** Wind-in time, then the whirl time (s): about 2.9 turns. */
const WIND = 0.18;
const WHIRL = 0.82;
/** Sim time into the fire clip at which the stone leaves the pouch (render hides the loaded stone). */
export const SLING_RELEASE = 0.06;
/** Reload clip time at which the stone is in the pouch (render shows it again). */
export const SLING_LOADED = 0.95;

const D = Math.PI / 180;

/**
 * Melee clips of the light ranged families (slings, fire pots), named `${name}.*`: an overhand lash
 * with the right hand's item (a loaded sling swung like a flail, a pot hand clubbing) and a jab with
 * the free left fist (a shield punch with a shield).
 */
export function freeHandMelee(
  ctx: SetCtx,
  name: string,
  readyA: ActSpec,
  slingAt: (p: V3, d: V3) => ArmGoal,
): Pick<RangedClips, 'swings' | 'block' | 'brace' | 'charge'> {
  const off = (g: ArmGoal): ArmGoal => (ctx.shield ? SHIELD_PUNCH : g);
  const swing = (clip: string, keys: readonly KeyDef[], hit: number): ActClip =>
    makeClip(`${name}.${clip}`, ctx, keys, { hit, fadeIn: 0.1, fadeOut: 0.22, minPlay: hit + 0.12 });
  // Lash: the loaded sling swung overhead and down like a flail.
  const lash = swing(
    'lash',
    [
      [0, Smooth, readyA],
      [0.3, In, spec(STANCE, { torso: [-6, -26, 0], head: [-4, 22, 0], armR: slingAt([-0.22, 1.76, -0.12], u(-0.25, 0.35, -0.9)), armL: off({ fist: [0.16, 1.3, 0.3], elbow: [0.4, -1, 0] }) })],
      [0.42, Snap, spec(LUNGE, { torso: [18, 10, 0], head: [-10, -4, 0], armR: slingAt([-0.06, 1.38, 0.44], u(0.05, -0.15, 0.99)), armL: off({ fist: [0.2, 1.1, 0.05], elbow: [0.4, -1, 0] }) })],
      [0.56, Out, spec(LUNGE, { torso: [22, 10, 0], head: [-10, -6, 0], armR: slingAt([-0.06, 1.1, 0.48], u(0.1, -0.6, 0.79)), armL: off({ fist: [0.2, 1.1, 0.05], elbow: [0.4, -1, 0] }) })],
      [0.8, Smooth, spec(STANCE, { torso: [8, -4, 0], head: [-4, 4, 0], armR: slingAt([-0.22, 1.0, 0.3], u(-0.12, -0.75, 0.65)), armL: off({ fist: [0.14, 1.04, 0.18], elbow: [0.5, -1, 0] }) })],
      [1.1, Smooth, readyA],
    ],
    0.42,
  );
  // Jab with the free left fist (with a shield: a shield punch).
  const jab = swing(
    'jab',
    [
      [0, Smooth, readyA],
      [0.22, In, spec(STANCE, { torso: [4, -22, 0], head: [-4, 18, 0], armL: ctx.shield ? SHIELD_GUARD : { fist: [0.12, 1.3, 0.12], elbow: [0.5, -1, 0] } })],
      [0.32, Snap, spec(LUNGE, { torso: [12, 16, 0], head: [-8, -6, 0], armL: ctx.shield ? SHIELD_PUNCH : { fist: [0.04, 1.42, 0.6], elbow: [0.3, -1, 0] } })],
      [0.46, Out, spec(LUNGE, { torso: [13, 17, 0], head: [-8, -6, 0], armL: ctx.shield ? SHIELD_PUNCH : { fist: [0.04, 1.41, 0.58], elbow: [0.3, -1, 0] } })],
      [0.9, Smooth, readyA],
    ],
    0.32,
  );
  const up = spec(STANCE, { torso: [-4, -6, 0], head: [8, 4, 0], armR: slingAt([-0.14, 1.52, 0.2], u(-0.2, -0.9, 0.3)), armL: ctx.shield ? SHIELD_HIGH : { fist: [0.12, 1.52, 0.24], elbow: [0.6, -1, 0] } });
  const impact = spec(STANCE, { torso: [-8, -8, 0], head: [10, 4, 0], armR: slingAt([-0.15, 1.53, 0.16], u(-0.2, -0.9, 0.3)), armL: ctx.shield ? SHIELD_PUNCH : { fist: [0.13, 1.53, 0.2], elbow: [0.6, -1, 0] } });
  const block = makeClip(
    `${name}.block`,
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
  const brace = makeClip(
    `${name}.brace`,
    ctx,
    [
      [0, Smooth, readyA],
      [0.3, Out, spec(readyA, CROUCH, { torso: [14, -10, 0], head: [-12, 8, 0] })],
    ],
    { hold: true, legsReplace: true, fadeIn: 0.12, fadeOut: 0.35 },
  );
  const run = spec(readyA, { torso: [12, -6, 0], head: [-12, 4, 0] });
  const charge = makeClip(
    `${name}.charge`,
    ctx,
    [
      [0, Smooth, run],
      [1, Smooth, run],
    ],
    { hold: true, fadeIn: 0.3, fadeOut: 0.35 },
  );
  return { swings: [lash, jab], block, brace, charge };
}

/**
 * Sling clips. The whirl is solved for the sling's own axis (its cords run on from the forearm), so
 * the pouch sweeps a wide cone over the head while the fist circles above the right shoulder.
 */
export function slingClips(ctx: SetCtx): RangedClips {
  const reach = ctx.reachR > 0.2 ? ctx.reachR : REACH;
  const slingAt = (p: V3, d: V3): ArmGoal => ({ fist: p, aim: d, elbow: [-0.6, -1, 0] });
  const free = (p: V3): ArmGoal => (ctx.shield ? SHIELD_GUARD : { fist: p, elbow: [0.5, -1, 0] });

  // Ready: the loaded sling hangs at the right side, a spare stone in the left hand.
  const readyBody = spec(STANCE, { torso: [4, -12, 0], head: [-3, 10, 0] });
  const hang = u(-0.04, -1, 0.1);
  const readyA = spec(readyBody, { armR: slingAt([-0.25, 0.88, 0.07], hang), armL: free([0.1, 1.0, 0.22]) });
  const readyB = spec(readyBody, { torso: [5, -11, 1], armR: slingAt([-0.25, 0.87, 0.07], hang), armL: free([0.1, 0.99, 0.22]) });
  const ready = makeClip(
    'sling.ready',
    ctx,
    [
      [0, Smooth, readyA],
      [1.3, Smooth, readyB],
      [2.6, Smooth, readyA],
    ],
    { cyclic: true, fadeIn: 0.25, fadeOut: 0.3 },
  );

  // Whirl: side on to the target, the left arm pointing at it, the right arm up. The fist rides a
  // small circle round the raised elbow while the sling sweeps the cone; the steps run clockwise
  // seen from above (the pouch comes forward along the right side) and end cocked back and right.
  const whirlBody = spec(STANCE, { pelvis: [0, -22, 0], torso: [-4, -30, 0], head: [-6, 44, 0], thighL: [-18], shinL: [16] });
  const sh = shoulderR(whirlBody);
  const elbow: V3 = at(sh, UPPER, UPPER_LEN);
  const tilt = TILT * D;
  const axis: V3 = [-Math.sin(tilt), Math.cos(tilt), 0];
  const e1: V3 = [Math.cos(tilt), Math.sin(tilt), 0];
  const cone = CONE * D;
  const point: ArmGoal = ctx.shield ? SHIELD_GUARD : { fist: [0.24, 1.46, 0.46], elbow: [0.4, -1, 0] };
  const turn = new Map<number, ActSpec>();
  const whirlAt = (deg: number): ActSpec => {
    const k = ((Math.round(deg) % 360) + 360) % 360;
    let s = turn.get(k);
    if (s) return s;
    const th = k * D;
    const c = Math.cos(cone);
    const n = Math.sin(cone);
    // Cone direction: round the tilted axis, theta 0 toward the head (+x), 90 forward (+z).
    const d = u(axis[0] * c + n * Math.cos(th) * e1[0], axis[1] * c + n * Math.cos(th) * e1[1], n * Math.sin(th));
    s = spec(whirlBody, { armR: slingAt(at(elbow, d, FORE_LEN), d), armL: point });
    turn.set(k, s);
    return s;
  };
  const keys: KeyDef[] = [[0, Smooth, readyA]];
  const dt = WHIRL / STEPS;
  for (let i = 0; i <= STEPS; i++) keys.push([WIND + i * dt, i === 0 ? In : Linear, whirlAt(FROM - i * STEP)]);
  // The loop region is one whole turn (8 steps), so a longer aim keeps whirling and still ends cocked.
  const aim = makeClip('sling.whirl', ctx, keys, { fill: true, loop: [WIND + dt, WIND + 9 * dt], fadeIn: 0.1, fadeOut: 0.25 });

  // Release: whipped forward over the head (the stone flies), then the arm follows through down
  // across the body as the weight comes onto the front foot.
  const cocked = aim.keys[aim.keys.length - 1]!.pose;
  const loose = spec(LUNGE, { pelvis: [2, -6, 0], torso: [6, 4, 0], head: [-8, 18, 0], armR: slingAt([-0.16, 1.86, 0.26], u(-0.05, 0.55, 0.83)), armL: free([0.24, 1.08, -0.02]) });
  const through = spec(LUNGE, { pelvis: [4, 6, 0], torso: [20, 14, 0], head: [-12, 4, 0], armR: slingAt([-0.04, 1.16, 0.5], u(0.12, -0.55, 0.83)), armL: free([0.26, 1.02, -0.06]) });
  const fire = makeClip(
    'sling.release',
    ctx,
    [
      [0, Smooth, cocked],
      [SLING_RELEASE, Snap, loose],
      [0.24, Out, through],
      [0.6, Smooth, spec(STANCE, { torso: [8, -4, 0], head: [-4, 6, 0], armR: slingAt([-0.22, 1.0, 0.3], u(-0.12, -0.75, 0.65)), armL: free([0.14, 1.0, 0.18]) })],
      [1.0, Smooth, readyA],
    ],
    { fadeIn: 0.03, fadeOut: 0.25, minPlay: 0.35 },
  );

  // Reload: a stone from the bag at the left hip; the right arm swings the sling up in front so the
  // left hand drops the stone into the pouch at its end; then back to the ready hold.
  const loadBody = spec(STANCE, { torso: [10, 4, 0], head: [12, -4, 0] });
  const lift: V3 = [-0.12, 1.12, 0.2];
  const out = u(0.3, 0.25, 0.92);
  const pouch = at(lift, out, reach - 0.05);
  const reload = makeClip(
    'sling.load',
    ctx,
    [
      [0, Smooth, readyA],
      [0.35, Smooth, spec(STANCE, { torso: [8, 12, 0], head: [22, 24, 0], armR: slingAt([-0.25, 0.89, 0.08], hang), armL: { fist: [0.27, 0.92, -0.03], elbow: [0.7, -1, 0] } })],
      [0.65, Out, spec(loadBody, { armR: slingAt(nudge(lift, -0.04, -0.12, -0.06), u(0.15, -0.6, 0.78)), armL: { fist: [0.08, 1.12, 0.3], elbow: [0.5, -1, 0] } })],
      [SLING_LOADED, Smooth, spec(loadBody, { head: [14, -6, 0], armR: slingAt(lift, out), armL: { fist: pouch, onShaft: true, elbow: [0.5, -1, 0] } })],
      [1.2, Smooth, spec(loadBody, { head: [12, -6, 0], armR: slingAt(nudge(lift, 0, -0.02, 0), out), armL: { fist: nudge(pouch, 0, -0.03, -0.04), onShaft: true, elbow: [0.5, -1, 0] } })],
      [1.45, Smooth, spec(STANCE, { torso: [6, -8, 0], head: [-2, 8, 0], armR: slingAt([-0.22, 1.0, 0.3], u(-0.12, -0.75, 0.65)), armL: free([0.12, 1.0, 0.2]) })],
      [1.75, Smooth, readyA],
      [2.0, Smooth, readyA],
    ],
    { hold: true, fadeIn: 0.15, fadeOut: 0.3 },
  );

  return { ready, ...freeHandMelee(ctx, 'sling', readyA, slingAt), aim, fire, reload: [reload] };
}

