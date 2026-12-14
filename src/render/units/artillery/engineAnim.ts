// Siege engine animation curves (docs/TECH.md sections 15.8 and 23.4). Pure functions of the seconds
// since the motion of the last shot began (`e`, negative when the engine never fired) and the reload
// progress (`p`, 0 just fired to 1 loaded), so the renderer poses an engine at any moment from the
// sim fields alone. Key poses are strong and the motions short: a snap, a whip, a blow, then a slow
// wind back.

import type { ArmRig } from './rig';

const PI = Math.PI;
const HALF_PI = PI / 2;

/** Smoothstep on 0..1, clamped. */
export function smooth(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** Seconds an arm or a ram log takes to ease back from a foreseen shot that never came. */
export const EASE_BACK = 0.8;

/** `to`, eased in from `from` over EASE_BACK seconds, `since` seconds after the ease began. */
export function easeBack(from: number, to: number, since: number): number {
  if (!(since >= 0) || since >= EASE_BACK) return to;
  return from + (to - from) * smooth(since / EASE_BACK);
}

// ---------------------------------------------------------------- Bolt throwers

/** Seconds the string takes to snap forward. */
export const SNAP_TIME = 0.05;
/** Reload shares: the slider runs forward to the string, then the winch draws it back. */
const PUSH0 = 0.04;
const PUSH1 = 0.18;
const WIND0 = 0.24;
const WIND1 = 0.88;
/** Reload share when the next bolt is laid in the groove. */
export const BOLT_LOAD = 0.92;

/**
 * How far the string is drawn: 1 at full draw, 0 straight across the tips. Slightly negative while
 * it shivers forward after the snap.
 */
export function boltDraw(e: number, p: number): number {
  if (!(e >= 0)) return 1;
  if (e < SNAP_TIME) {
    const u = e / SNAP_TIME;
    return 1 - u * u;
  }
  if (p >= WIND0) return smooth((p - WIND0) / (WIND1 - WIND0));
  const t = e - SNAP_TIME;
  return -0.12 * Math.exp(-t / 0.08) * Math.sin(t * 60);
}

/** Slider (claw) position along the stock: 1 back at full draw, 0 forward at the resting string. */
export function boltSlider(e: number, p: number): number {
  if (!(e >= 0) || p < PUSH0) return 1;
  if (p < PUSH1) return 1 - smooth((p - PUSH0) / (PUSH1 - PUSH0));
  if (p < WIND0) return 0;
  return smooth((p - WIND0) / (WIND1 - WIND0));
}

/** A bolt lies in the groove: before the first shot, and from late in each reload. */
export const boltLoaded = (e: number, p: number): boolean => !(e >= 0) || p >= BOLT_LOAD;

// ---------------------------------------------------------------- Trebuchets

/** Pouch height when the sling lies along the trough. */
export const SLING_FLOOR = 0.2;
/** Reload shares: a counterweight arm is wound down over WIND_A0..WIND_A1, then the stone is loaded. */
const WIND_A0 = 0.12;
const WIND_A1 = 0.82;
export const ARM_LOAD = 0.9;
/** Counterweight arm: decay (s) and rate (rad/s) of its rocking after the swing. */
const SETTLE_DECAY = 0.9;
const SETTLE_RATE = 2.6;
/** Traction arm: the pullers hold it down, then let go and it falls back onto its stop. */
const HOLD = 0.35;
const FALL = 0.75;

/** Share of the swing done at `u` (0..1 of the swing time): starts slow, whips, brakes at the top. */
export const swingShare = smooth;

/** Swing share `u` at which the arm reaches angle `release` (bisection on swingShare). */
export function releaseShare(cocked: number, top: number, release: number): number {
  const want = (release - cocked) / (top - cocked);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (swingShare(mid) < want) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Counterweight winding share: 0 just after the shot, 1 when the arm is cocked again. */
export function windShare(p: number): number {
  return smooth((p - WIND_A0) / (WIND_A1 - WIND_A0));
}

/**
 * Arm angle (rad about x; the long arm points along (z, y) = (-cos a, sin a)). Cocked until it
 * fires; swings up and over; a counterweight arm rocks about the vertical and is wound back down
 * over the reload, a traction arm is let go and falls back onto its stop.
 */
export function armAngle(r: ArmRig, e: number, p: number): number {
  if (!(e >= 0)) return r.cocked;
  const T = r.swing;
  if (e < T) return r.cocked + (r.top - r.cocked) * swingShare(e / T);
  const t = e - T;
  if (!r.traction) {
    const settle = HALF_PI + (r.top - HALF_PI) * Math.exp(-t / SETTLE_DECAY) * Math.cos(t * SETTLE_RATE);
    return settle + (r.cocked - settle) * windShare(p);
  }
  if (t < HOLD) return r.top;
  const f = t - HOLD;
  if (f < FALL) {
    const u = f / FALL;
    return r.top + (r.cocked - r.top) * u * u;
  }
  const b = f - FALL;
  return r.cocked + 0.1 * Math.exp(-b / 0.18) * Math.abs(Math.sin(b * 16));
}

/** Sling angle relative to the arm during the swing (u = 0..1 of the swing time). */
export function slingRel(r: ArmRig, u: number): number {
  const ur = r.releaseU;
  if (u <= ur) {
    const v = u / ur;
    return r.rel0 + (r.relRelease - r.rel0) * v * v;
  }
  const v = Math.min(1, (u - ur) / (1 - ur));
  return r.relRelease + (r.relEnd - r.relRelease) * (1 - (1 - v) * (1 - v));
}

/**
 * Sling angle in the arm's plane (rad; direction (z, y) = (cos s, sin s) from the arm tip): laid out
 * before the shot, whipping round over the top during the swing, then the empty pouch swings and
 * hangs. The renderer keeps the pouch above the ground (it then lies along the trough).
 */
export function slingAngle(r: ArmRig, e: number, theta: number): number {
  const alpha = PI - theta;
  if (!(e >= 0)) return alpha + r.rel0;
  const T = r.swing;
  if (e < T) return alpha + slingRel(r, e / T);
  const t = e - T;
  return -HALF_PI + 0.45 * Math.exp(-t / 0.6) * Math.sin(t * 4.5);
}

/** Counterweight swing (rad about x, world frame): it lags as it drops, then rocks and settles. */
export function weightSwing(r: ArmRig, e: number): number {
  if (r.drop <= 0 || !(e >= 0)) return 0;
  const T = r.swing;
  if (e < T) return -0.5 * Math.sin((PI * e) / T);
  const t = e - T;
  return 0.32 * Math.exp(-t / 0.8) * Math.sin(t * 3.2);
}

/**
 * A stone sits in the sling: before the first shot, during a swing until it leaves `release` seconds
 * in (0 when the swing began with the shot), and from late in each reload.
 */
export const armLoaded = (e: number, p: number, release = 0): boolean => !(e >= 0) || e < release || p >= ARM_LOAD;

// ---------------------------------------------------------------- Rams

/** Seconds from the blow's start to the strike (the sim's firedAt is the hit). */
export const RAM_STRIKE = 0.14;
const RAM_REBOUND = 0.4;
const RAM_SETTLE = 0.5;
const RAM_DRAW = 2.2;
const RAM_REBOUND_ANGLE = -0.12;

/**
 * Ram log swing (rad, + forward). One blow per shot: from where the log hung (`from`) it swings
 * into the strike, rebounds, settles, then the crew draws it back to `back` for the next blow.
 * Before the first blow it hangs drawn back to `back`.
 */
export function ramSwing(e: number, from: number, strike: number, back: number): number {
  if (!(e >= 0)) return back;
  if (e < RAM_STRIKE) {
    const u = e / RAM_STRIKE;
    return from + (strike - from) * u * u;
  }
  let t = e - RAM_STRIKE;
  if (t < RAM_REBOUND) return strike + (RAM_REBOUND_ANGLE - strike) * smooth(t / RAM_REBOUND);
  t -= RAM_REBOUND;
  if (t < RAM_SETTLE) return RAM_REBOUND_ANGLE * (1 - smooth(t / RAM_SETTLE));
  t -= RAM_SETTLE;
  return back * smooth(t / RAM_DRAW);
}

// ---------------------------------------------------------------- Ladders

/** Ladder angle above the forward horizontal: PI lying back on its cart, `lean` against the wall. */
export function ladderAngle(raise: number, lean: number): number {
  return PI - (PI - lean) * smooth(raise);
}
