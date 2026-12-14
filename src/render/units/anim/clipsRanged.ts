// Ranged and gun crew clips (docs/GDD.md sections 3 and 9.4): bow draw, aim and release, nocking;
// gun aim, recoil and a reload that fills the reload time (bite, pour, ram, prime); the crew's
// ramming and loading, stepping clear and the flinch at the shot; and the melee fallbacks of
// archers (bow bash, dagger jab) and gunners (bayonet guard and lunges). Times in seconds.

import { Ease, makeClip, type ActClip, type ActSpec, type KeyDef } from './act';
import type { ArmGoal, V3 } from './armIk';
import { at, CROUCH, ELBOW_DOWN_R, LUNGE, nudge, spec, STANCE, u, type SetCtx } from './clipKit';
import type { MeleeClips } from './clipsMelee';

/** Ranged clips of one weapon family; melee for when the squad is caught in close combat. */
export interface RangedClips extends MeleeClips {
  aim: ActClip | null;
  fire: ActClip | null;
  /** Reload variants (gun crews: ramming, loading); empty when none. */
  reload: ActClip[];
}

const { Smooth, Out, In, Snap } = Ease;

const grip = (p: V3, d: V3, elbow: V3 = ELBOW_DOWN_R): ArmGoal => ({ fist: p, aim: d, elbow });

function stanceLoop(name: string, ctx: SetCtx, a: ActSpec, b: ActSpec): ActClip {
  return makeClip(
    name,
    ctx,
    [
      [0, Smooth, a],
      [1.3, Smooth, b],
      [2.6, Smooth, a],
    ],
    { cyclic: true, fadeIn: 0.25, fadeOut: 0.3 },
  );
}

const swing = (name: string, ctx: SetCtx, keys: readonly KeyDef[], hit: number): ActClip =>
  makeClip(name, ctx, keys, { hit, fadeIn: 0.1, fadeOut: 0.22, minPlay: hit + 0.12 });

const blockOf = (name: string, ctx: SetCtx, ready: ActSpec, up: ActSpec, impact: ActSpec): ActClip =>
  makeClip(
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

const held = (name: string, ctx: SetCtx, from: ActSpec, to: ActSpec, legsReplace = false): ActClip =>
  makeClip(
    name,
    ctx,
    [
      [0, Smooth, from],
      [0.3, Out, to],
    ],
    { hold: true, legsReplace, fadeIn: 0.12, fadeOut: 0.35 },
  );

const still = (name: string, ctx: SetCtx, s: ActSpec): ActClip =>
  makeClip(
    name,
    ctx,
    [
      [0, Smooth, s],
      [1, Smooth, s],
    ],
    { hold: true, fadeIn: 0.3, fadeOut: 0.35 },
  );

// ---------------------------------------------------------------- bow (left hand), right hand free

function bow(ctx: SetCtx): RangedClips {
  // Bow axis targets (the bow arm's item); the right hand works the string and arrows.
  const bowAt = (p: V3, d: V3): ArmGoal => ({ fist: p, aim: d, elbow: [0.4, -1, 0] });
  const readyBody = spec(STANCE, { torso: [5, -10, 0], head: [-3, 10, 0] });
  const lowBow = bowAt([0.13, 1.02, 0.3], u(0.3, 0.95, 0.05));
  const nockHand: ArmGoal = { fist: [0.03, 1.06, 0.22], elbow: [-0.3, -1, 0] };
  const readyA = spec(readyBody, { armL: lowBow, armR: nockHand });
  const readyB = spec(readyBody, { torso: [6, -9, 1], armL: bowAt([0.13, 1.01, 0.3], u(0.3, 0.95, 0.05)), armR: { fist: [0.03, 1.05, 0.22] } });
  const ready = stanceLoop('bow.ready', ctx, readyA, readyB);

  // Side on to the target: hips and chest turned right, head turned back to look down the arrow.
  const drawBody: ActSpec = spec(STANCE, { pelvis: [0, -20, 0], torso: [2, -50, 0], head: [-2, 46, 0] });
  const bowUp = bowAt([0.08, 1.44, 0.66], u(0.12, 1, 0.05));
  const raised = spec(drawBody, { armL: bowUp, armR: { fist: [0.05, 1.44, 0.52], elbow: [-0.4, -1, 0] } });
  const full = spec(drawBody, { armL: bowAt([0.08, 1.45, 0.68], u(0.12, 1, 0.05)), armR: { fist: [-0.02, 1.56, 0.04], elbow: u(-0.5, 0.25, -0.85) } });
  const aim = makeClip(
    'bow.aim',
    ctx,
    [
      [0, Smooth, readyA],
      [0.28, Out, raised],
      [0.9, Smooth, full],
    ],
    { hold: true, fadeIn: 0.12, fadeOut: 0.3 },
  );
  const loose = spec(drawBody, { armL: bowAt([0.09, 1.4, 0.7], u(0.16, 1, 0.12)), armR: { fist: [-0.1, 1.6, -0.12], elbow: u(-0.5, 0.2, -0.85) } });
  const fire = makeClip(
    'bow.fire',
    ctx,
    [
      [0, Smooth, full],
      [0.06, Snap, loose],
      [0.4, Out, spec(loose, { torso: [2, -48, 0] })],
      [1.0, Smooth, readyA],
    ],
    { fadeIn: 0.04, fadeOut: 0.25, minPlay: 0.35 },
  );
  // Nock: reach to the quiver at the right hip, draw an arrow and set it on the string.
  const reload = makeClip(
    'bow.nock',
    ctx,
    [
      [0, Smooth, readyA],
      [0.35, Smooth, spec(readyBody, { torso: [4, -16, 0], head: [8, -20, 0], armL: lowBow, armR: { fist: [-0.24, 0.98, -0.12], elbow: [-0.6, -1, 0] } })],
      [0.65, Out, spec(readyBody, { torso: [4, -14, 0], head: [2, -6, 0], armL: lowBow, armR: { fist: [-0.2, 1.3, -0.02], elbow: [-0.6, -1, 0] } })],
      [1.05, Smooth, readyA],
      [1.4, Smooth, readyA],
    ],
    { hold: true, fadeIn: 0.15, fadeOut: 0.3 },
  );

  // Melee: a bow bash and a jab with the right fist (a knife at the belt).
  const bash = swing(
    'bow.bash',
    ctx,
    [
      [0, Smooth, readyA],
      [0.25, In, spec(STANCE, { torso: [4, -24, 0], head: [-4, 18, 0], armL: bowAt([0.02, 1.3, 0.05], u(-0.9, 0.3, 0.3)), armR: { fist: [-0.08, 1.4, 0.2] } })],
      [0.36, Snap, spec(LUNGE, { torso: [14, 20, 0], head: [-8, -8, 0], armL: bowAt([0.12, 1.36, 0.55], u(-0.95, 0.25, 0.2)), armR: { fist: [-0.1, 1.38, 0.22] } })],
      [0.5, Out, spec(LUNGE, { torso: [15, 22, 0], head: [-8, -8, 0], armL: bowAt([0.12, 1.35, 0.56], u(-0.95, 0.25, 0.2)), armR: { fist: [-0.1, 1.37, 0.22] } })],
      [0.95, Smooth, readyA],
    ],
    0.36,
  );
  const jab = swing(
    'bow.jab',
    ctx,
    [
      [0, Smooth, readyA],
      [0.24, In, spec(STANCE, { torso: [4, -26, 0], head: [-4, 20, 0], armL: bowAt([0.16, 1.2, 0.36], u(0.3, 0.95, 0.1)), armR: { fist: [-0.27, 1.15, -0.12] } })],
      [0.34, Snap, spec(LUNGE, { torso: [14, 14, 0], head: [-8, -4, 0], armL: bowAt([0.18, 1.16, 0.3], u(0.3, 0.95, 0.1)), armR: { fist: [-0.08, 1.34, 0.5], elbow: ELBOW_DOWN_R } })],
      [0.48, Out, spec(LUNGE, { torso: [15, 15, 0], head: [-8, -4, 0], armL: bowAt([0.18, 1.16, 0.3], u(0.3, 0.95, 0.1)), armR: { fist: [-0.08, 1.33, 0.5] } })],
      [0.9, Smooth, readyA],
    ],
    0.34,
  );
  const guardUp = spec(STANCE, { torso: [-6, -6, 0], head: [8, 4, 0], armL: bowAt([0.1, 1.55, 0.32], u(0.1, 1, 0)), armR: { fist: [-0.12, 1.3, 0.15] } });
  const guardHit = spec(STANCE, { torso: [-10, -8, 0], head: [10, 4, 0], armL: bowAt([0.1, 1.56, 0.27], u(0.1, 1, 0)), armR: { fist: [-0.13, 1.29, 0.12] } });
  const block = blockOf('bow.block', ctx, readyA, guardUp, guardHit);
  const brace = held('bow.brace', ctx, readyA, spec(readyA, CROUCH, { torso: [14, -10, 0], head: [-12, 8, 0] }), true);
  const charge = still('bow.charge', ctx, spec(readyA, { torso: [12, -6, 0], head: [-12, 4, 0] }));
  return { ready, swings: [bash, jab], block, brace, charge, aim, fire, reload: [reload] };
}

// ---------------------------------------------------------------- gun (right hand), left hand on the barrel

function gun(ctx: SetCtx): RangedClips {
  // Distances along the gun from the right fist: the left hand's hold, and the muzzle.
  const r = ctx.reachR > 0.3 ? ctx.reachR : 1;
  const hold = Math.min(0.42, r * 0.45);
  // Where the left hand works at the muzzle: a long piece is worked lower down its barrel.
  const muzzle = Math.min(r, 0.95);
  const two = (p: V3, d: V3, s: number, body: ActSpec, elbow: V3 = ELBOW_DOWN_R): ActSpec =>
    spec(body, { armR: grip(p, d, elbow), armL: { fist: at(p, d, s), onShaft: true, elbow: [0.3, -1, 0] } });
  const handL = (p: V3, d: V3, body: ActSpec, left: V3, elbow: V3 = ELBOW_DOWN_R): ActSpec =>
    spec(body, { armR: grip(p, d, elbow), armL: { fist: left, elbow: [0.4, -1, 0] } });

  // Port arms: the piece slanted across the chest, muzzle up by the left shoulder.
  const portBody = spec(STANCE, { torso: [4, -8, 0], head: [-3, 8, 0] });
  const p0: V3 = [-0.14, 1.04, 0.2];
  const dPort = u(0.5, 0.82, 0.25);
  const portA = two(p0, dPort, hold, portBody);
  const portB = two(nudge(p0, 0, -0.012, 0), dPort, hold, spec(portBody, { torso: [5, -7, 1] }));
  const standby = stanceLoop('gun.port', ctx, portA, portB);

  const aimBody = spec(STANCE, { pelvis: [0, -12, 0], torso: [0, -24, 0], head: [14, 32, 6] });
  const pa: V3 = [-0.24, 1.51, 0.04];
  const da = u(0, 0.03, 1);
  const aimPose = two(pa, da, hold, aimBody);
  const aim = makeClip(
    'gun.aim',
    ctx,
    [
      [0, Smooth, portA],
      [0.35, Out, aimPose],
    ],
    { hold: true, fadeIn: 0.1, fadeOut: 0.3 },
  );
  const dk = u(0, 0.25, 0.97);
  const pk: V3 = [-0.24, 1.55, -0.02];
  const kick = two(pk, dk, hold, spec(aimBody, { torso: [-8, -30, 0], head: [2, 30, 6], offset: [0, 0, -0.055] }));
  const fire = makeClip(
    'gun.fire',
    ctx,
    [
      [0, Smooth, aimPose],
      [0.05, Snap, kick],
      [0.28, Out, aimPose],
      [0.5, Smooth, aimPose],
      [0.9, Smooth, portA],
    ],
    { fadeIn: 0.03, fadeOut: 0.25, minPlay: 0.3 },
  );

  // Reload. The piece stays in the right hand, upright and tilted to the left; the left hand works:
  // cartridge from the pouch, bitten open, powder poured, rod drawn, rammed (the loop), returned,
  // then the pan primed with the piece level, and back to port.
  const reloadBody = spec(STANCE, { torso: [8, 6, 0], head: [10, 8, 0] });
  const pu: V3 = [-0.1, 0.86, 0.24];
  const du = u(0.32, 0.9, 0.3);
  const up = (left: V3, body: ActSpec = reloadBody): ActSpec => handL(pu, du, body, left);
  const top = (s: number): V3 => at(pu, du, s);
  const pp: V3 = [-0.1, 1.08, 0.28];
  const dp = u(0.25, 0.1, 1);
  const prime = (dy: number): ActSpec =>
    handL(pp, dp, spec(STANCE, { torso: [16, -6, 0], head: [22, -4, 0] }), nudge(pp, 0.06, 0.06 + dy, 0.08));
  const reload = makeClip(
    'gun.reload',
    ctx,
    [
      [0, Smooth, portA],
      [0.55, Smooth, up(top(muzzle * 0.5))],
      [1.05, Smooth, up([0.2, 1.0, 0.1])],
      [1.45, Out, up([0.03, 1.55, 0.14], spec(reloadBody, { head: [-8, 10, 0] }))],
      [1.8, Smooth, up([0.04, 1.54, 0.15], spec(reloadBody, { head: [-10, 12, 0] }))],
      [2.3, Smooth, up(nudge(top(muzzle), 0, 0.08, 0))],
      [2.7, Smooth, up(nudge(top(muzzle), 0.02, 0.07, 0.02))],
      [3.2, Smooth, up(top(muzzle * 0.3))],
      [3.6, Out, up(top(muzzle + 0.16))],
      [3.95, In, up(top(muzzle + 0.03), spec(reloadBody, { torso: [12, 6, 0] }))],
      [4.3, Out, up(top(muzzle + 0.16))],
      [4.8, Smooth, up(top(muzzle * 0.25))],
      [5.4, Smooth, prime(0)],
      [5.7, Smooth, prime(0.02)],
      [6.0, Smooth, prime(0)],
      [6.6, Smooth, portA],
    ],
    { fill: true, loop: [3.6, 4.3], fadeIn: 0.2, fadeOut: 0.3 },
  );

  // In a duel he keeps the point level and draws it back into guard after every lunge.
  const dj = u(0, 0.1, 1);
  const guard = two([-0.24, 1.02, -0.13], u(0.14, 0.26, 1), hold, spec(STANCE, { torso: [9, -25, 0], head: [-8, 25, 0] }));
  const ready = stanceLoop('gun.guard', ctx, guard, two([-0.21, 1.0, -0.02], dj, hold, spec(STANCE, { torso: [13, -19, 0], head: [-10, 18, 0] })));
  const jab = swing(
    'gun.bayonet',
    ctx,
    [
      [0, Smooth, guard],
      [0.21, Smooth, two([-0.24, 1.05, -0.32], dj, hold, spec(STANCE, { torso: [3, -33, 0], head: [-4, 30, 0], offset: [0, 0, -0.06] }))],
      [0.38, In, two([-0.15, 1.16, 0.27], dj, hold, spec(LUNGE, { torso: [16, 4, 0], head: [-10, 0, 0], offset: [0, 0, 0.18] }))],
      [0.48, Out, two([-0.15, 1.16, 0.3], dj, hold, spec(LUNGE, { torso: [19, 6, 0], head: [-10, 0, 0], offset: [0, 0, 0.22] }))],
      [0.88, Smooth, guard],
    ],
    0.38,
  );
  const low = swing(
    'gun.bayonetLow',
    ctx,
    [
      [0, Smooth, guard],
      [0.22, Smooth, two([-0.27, 0.96, -0.32], u(-0.15, -0.07, 1), hold, spec(STANCE, { torso: [10, -34, 0], head: [-6, 26, 0] }))],
      [0.4, In, two([-0.15, 0.95, 0.24], u(0.1, -0.14, 1), hold, spec(LUNGE, { torso: [24, 10, 0], head: [-11, -4, 0], thighL: [-38], shinL: [44], offset: [0, 0, 0.16] }))],
      [0.53, Out, two([-0.16, 1.02, 0.25], u(0.14, 0.01, 1), hold, spec(LUNGE, { torso: [21, 12, 0], head: [-10, -4, 0], offset: [0, 0, 0.19] }))],
      [0.96, Smooth, guard],
    ],
    0.4,
  );
  const across = u(1, 0.08, 0);
  const block = blockOf(
    'gun.block',
    ctx,
    guard,
    two([-0.24, 1.42, 0.3], across, hold, spec(STANCE, { torso: [0, -4, 0], head: [8, 0, 0] })),
    two([-0.24, 1.44, 0.26], across, hold, spec(STANCE, { torso: [-5, -6, 0], head: [4, 0, 0] })),
  );
  const brace = held('gun.brace', ctx, portA, spec(portA, CROUCH, { torso: [14, -8, 0], head: [-12, 6, 0] }), true);
  const charge = still('gun.charge', ctx, two([-0.14, 1.05, 0.12], u(0, 0.06, 1), hold, { torso: [14, -10, 0], head: [-14, 8, 0] }));
  return { ready, standby, swings: [jab, low], block, brace, charge, aim, fire, reload: [reload] };
}

// ---------------------------------------------------------------- gun crew (rammer in the right hand)

/** Crew clips for serving the gun: ramming and loading reloads, stepping clear, the flinch. */
export function crewClips(ctx: SetCtx, ready: Float32Array): Pick<RangedClips, 'aim' | 'fire' | 'reload'> {
  const lean = (p: V3, d: V3, s: number, body: ActSpec): ActSpec =>
    spec(body, { armR: grip(p, d), armL: { fist: at(p, d, s), onShaft: true, elbow: [0.3, -1, 0] } });
  const dl = u(0, -0.05, 1);
  const back = lean([-0.16, 1.05, -0.02], dl, 0.42, spec(STANCE, { torso: [10, -10, 0], head: [-8, 8, 0] }));
  const push = lean([-0.12, 1.02, 0.36], dl, 0.42, spec(LUNGE, { torso: [22, -4, 0], head: [-14, 2, 0] }));
  const ram = makeClip(
    'crew.ram',
    ctx,
    [
      [0, Smooth, ready],
      [0.5, Smooth, back],
      [0.85, Out, push],
      [1.25, Smooth, back],
      [1.75, Smooth, ready],
    ],
    { fill: true, loop: [0.5, 1.25], fadeIn: 0.2, fadeOut: 0.3 },
  );
  const upright = u(0, 0.95, 0.3);
  const side: V3 = [-0.22, 1.0, 0.1];
  const load = makeClip(
    'crew.load',
    ctx,
    [
      [0, Smooth, ready],
      [0.5, Smooth, spec(CROUCH, { torso: [40, 0, 0], head: [-20, 0, 0], armR: grip(side, upright), armL: { fist: [0.12, 0.62, 0.42] } })],
      [0.95, Out, spec({ torso: [8, 0, 0], armR: grip(side, upright), armL: { fist: [0.1, 1.22, 0.3] } })],
      [1.45, Out, spec(LUNGE, { torso: [16, 8, 0], head: [-6, -4, 0], armR: grip(side, upright), armL: { fist: [0.06, 1.22, 0.6] } })],
      [1.9, Smooth, ready],
      [2.2, Smooth, ready],
    ],
    { hold: true, legsReplace: true, fadeIn: 0.2, fadeOut: 0.3 },
  );
  // Laying the gun (the gunner): bent over the trail, a hand on the elevation, eyes down the barrel.
  const lay = spec(CROUCH, {
    torso: [28, -6, 0],
    head: [-24, 6, 0],
    armR: grip([-0.24, 0.98, 0.06], upright),
    armL: { fist: [0.1, 0.86, 0.5], elbow: [0.3, -1, 0] },
  });
  const aim = makeClip(
    'crew.lay',
    ctx,
    [
      [0, Smooth, ready],
      [0.5, Smooth, lay],
    ],
    { hold: true, legsReplace: true, fadeIn: 0.15, fadeOut: 0.3 },
  );
  // The shot: everyone turns away from the blast, a hand to the ear, knees giving; then recovers.
  const hunch = spec({
    pelvis: [0, 14, 0],
    torso: [16, 34, 0],
    head: [22, 34, 0],
    thighL: [-12],
    shinL: [22],
    thighR: [-12],
    shinR: [22],
    // Clear of the recoil: weight back and away from the gun.
    offset: [0.04, 0, -0.12],
    armR: grip([-0.24, 1.0, 0.05], upright),
    armL: { fist: [0.12, 1.55, 0.1], elbow: [1, 0.2, 0] },
  });
  const fire = makeClip(
    'crew.flinch',
    ctx,
    [
      [0, Smooth, ready],
      [0.06, Snap, hunch],
      [0.5, Out, hunch],
      [1.3, Smooth, ready],
    ],
    { fadeIn: 0.04, fadeOut: 0.3, minPlay: 0.3 },
  );
  return { aim, fire, reload: [ram, load] };
}

export function rangedClips(ctx: SetCtx): RangedClips {
  return ctx.kind === 'bow' ? bow(ctx) : gun(ctx);
}
