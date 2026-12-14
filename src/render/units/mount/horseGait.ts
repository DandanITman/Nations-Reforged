// Horse gaits (GDD 9.3: walk 1.8 m/s, trot 4, canter 6, gallop 10 to 12). Each gait is a set of
// parameters on one shared cycle: footfall offsets per leg, duty factor, cycle length, swing lift,
// knee fold, body bob, pitch and head nod. Gaits blend by speed. A hoof in stance travels back
// exactly L = duty x cycle per cycle while the body moves one cycle length (cycle = L / duty), so a
// planted hoof holds still on the ground at any speed and in any blend.

import { smoothstep } from '../../../core/math';

const DEG = Math.PI / 180;

export interface GaitDef {
  /** Cycle length (m, distance per full stride) = d0 + d1 x speed. */
  d0: number;
  d1: number;
  /** Share of the cycle a hoof is on the ground. */
  duty: number;
  /** Stance start of each leg as a cycle fraction: front left, front right, hind left, hind right. */
  off: readonly [number, number, number, number];
  /** Stance centre shift forward (m), front and hind legs. */
  reachF: number;
  reachH: number;
  /** Fetlock lift at mid swing (m), front and hind. */
  liftF: number;
  liftH: number;
  /** Front knee fold at its peak in swing (rad). */
  fold: number;
  /** Hoof flex in swing (rad), front and hind. */
  flexF: number;
  flexH: number;
  /** Toe-down breakover at the end of stance (rad). */
  brk: number;
  /** Body lowering (m) and bob: amplitude (m), harmonic and the cycle fraction of the lowest point. */
  drop: number;
  bob: number;
  bobH: number;
  bobP: number;
  /** Body pitch (rad, positive nose down): amplitude, harmonic, fraction of the most nose-down point. */
  pitch: number;
  pitchH: number;
  pitchP: number;
  /** Neck base pitch (rad, positive nose down) and nod: amplitude, harmonic, fraction of the lowest head. */
  neck: number;
  nod: number;
  nodH: number;
  nodP: number;
  /** Head pitch relative to the neck (rad). */
  head: number;
  /** Body roll amplitude (rad, first harmonic, peak at rollP). */
  roll: number;
  rollP: number;
  /** Tail raise (rad). */
  tail: number;
}

export const WALK: GaitDef = {
  d0: 0.5,
  d1: 0.61,
  duty: 0.62,
  off: [0.25, 0.75, 0, 0.5],
  reachF: 0,
  reachH: 0,
  liftF: 0.11,
  liftH: 0.09,
  fold: 55 * DEG,
  flexF: 38 * DEG,
  flexH: 30 * DEG,
  brk: 22 * DEG,
  drop: 0,
  bob: 0.012,
  bobH: 2,
  bobP: 0.25,
  pitch: 0.6 * DEG,
  pitchH: 2,
  pitchP: 0.25,
  neck: 0,
  nod: 4 * DEG,
  nodH: 2,
  nodP: 0.27,
  head: 0,
  roll: 1.2 * DEG,
  rollP: 0.12,
  tail: 0,
};

export const TROT: GaitDef = {
  d0: 1.3,
  d1: 0.3,
  duty: 0.42,
  off: [0.5, 1, 0, 0.5],
  reachF: 0.02,
  reachH: 0.02,
  liftF: 0.26,
  liftH: 0.2,
  fold: 100 * DEG,
  flexF: 75 * DEG,
  flexH: 55 * DEG,
  brk: 30 * DEG,
  drop: 0.03,
  bob: 0.04,
  bobH: 2,
  bobP: 0.21,
  pitch: 0.5 * DEG,
  pitchH: 2,
  pitchP: 0.21,
  neck: -4 * DEG,
  nod: 1.5 * DEG,
  nodH: 2,
  nodP: 0.21,
  head: 0,
  roll: 0.6 * DEG,
  rollP: 0.21,
  tail: 18 * DEG,
};

export const CANTER: GaitDef = {
  d0: 1.5,
  d1: 0.3,
  duty: 0.36,
  off: [0.28, 0.52, 0, 0.28],
  reachF: 0.06,
  reachH: 0.1,
  liftF: 0.28,
  liftH: 0.24,
  fold: 105 * DEG,
  flexF: 80 * DEG,
  flexH: 58 * DEG,
  brk: 34 * DEG,
  drop: 0.05,
  bob: 0.055,
  bobH: 1,
  bobP: 0.45,
  pitch: 5 * DEG,
  pitchH: 1,
  pitchP: 0.55,
  neck: 4 * DEG,
  nod: 6 * DEG,
  nodH: 1,
  nodP: 0.6,
  head: -4 * DEG,
  roll: 1 * DEG,
  rollP: 0.4,
  tail: 28 * DEG,
};

export const GALLOP: GaitDef = {
  d0: 2.1,
  d1: 0.3,
  duty: 0.25,
  off: [0.36, 0.46, 0, 0.12],
  reachF: 0.12,
  reachH: 0.16,
  liftF: 0.32,
  liftH: 0.3,
  fold: 112 * DEG,
  flexF: 88 * DEG,
  flexH: 62 * DEG,
  brk: 38 * DEG,
  drop: 0.08,
  bob: 0.065,
  bobH: 1,
  bobP: 0.38,
  pitch: 5.5 * DEG,
  pitchH: 1,
  pitchP: 0.5,
  neck: 14 * DEG,
  nod: 7 * DEG,
  nodH: 1,
  nodP: 0.5,
  head: -10 * DEG,
  roll: 1 * DEG,
  rollP: 0.4,
  tail: 40 * DEG,
};

export const GAITS: readonly GaitDef[] = [WALK, TROT, CANTER, GALLOP];

/** Gait weights for speed v (m/s): walk, trot, canter, gallop. At most two are non-zero. */
export function gaitWeights(v: number, w: Float64Array): void {
  const t1 = smoothstep(2.4, 3.2, v);
  const t2 = smoothstep(4.6, 5.3, v);
  const t3 = smoothstep(7.6, 9, v);
  w[0] = 1 - t1;
  w[1] = t1 * (1 - t2);
  w[2] = t2 * (1 - t3);
  w[3] = t3;
}

/** Blended gait parameters at one speed (a mutable GaitDef plus the cycle length). */
export interface Blend extends Omit<GaitDef, 'off'> {
  off: Float64Array;
  /** Cycle length (m) and stance travel (m) at this speed. */
  cycle: number;
  stance: number;
  /** Gallop share 0 to 1. */
  gallop: number;
}

export function newBlend(): Blend {
  return {
    d0: 0,
    d1: 0,
    duty: 0,
    off: new Float64Array(4),
    reachF: 0,
    reachH: 0,
    liftF: 0,
    liftH: 0,
    fold: 0,
    flexF: 0,
    flexH: 0,
    brk: 0,
    drop: 0,
    bob: 0,
    bobH: 1,
    bobP: 0,
    pitch: 0,
    pitchH: 1,
    pitchP: 0,
    neck: 0,
    nod: 0,
    nodH: 1,
    nodP: 0,
    head: 0,
    roll: 0,
    rollP: 0,
    tail: 0,
    cycle: 1,
    stance: 1,
    gallop: 0,
  };
}

/** Shortest cycle (m): very slow steps keep a sensible cadence. */
const MIN_CYCLE = 0.6;

/** Cycle length (m) at speed v for the given weights. */
export function cycleOf(v: number, w: Float64Array): number {
  let c = 0;
  for (let g = 0; g < 4; g++) {
    const wg = w[g]!;
    if (wg > 0) c += wg * (GAITS[g]!.d0 + GAITS[g]!.d1 * v);
  }
  return c > MIN_CYCLE ? c : MIN_CYCLE;
}

/**
 * Blend the gait parameters for speed v (m/s) into `b`. Harmonic terms (bob, pitch, nod, roll)
 * are not blended here: evaluate them per gait with `gaitWave`, since their shapes differ.
 */
export function blendGait(v: number, w: Float64Array, b: Blend): void {
  gaitWeights(v, w);
  b.duty = 0;
  b.reachF = 0;
  b.reachH = 0;
  b.liftF = 0;
  b.liftH = 0;
  b.fold = 0;
  b.flexF = 0;
  b.flexH = 0;
  b.brk = 0;
  b.drop = 0;
  b.neck = 0;
  b.head = 0;
  b.tail = 0;
  const off = b.off;
  off[0] = 0;
  off[1] = 0;
  off[2] = 0;
  off[3] = 0;
  for (let g = 0; g < 4; g++) {
    const k = w[g]!;
    if (k <= 0) continue;
    const d = GAITS[g]!;
    b.duty += k * d.duty;
    b.reachF += k * d.reachF;
    b.reachH += k * d.reachH;
    b.liftF += k * d.liftF;
    b.liftH += k * d.liftH;
    b.fold += k * d.fold;
    b.flexF += k * d.flexF;
    b.flexH += k * d.flexH;
    b.brk += k * d.brk;
    b.drop += k * d.drop;
    b.neck += k * d.neck;
    b.head += k * d.head;
    b.tail += k * d.tail;
    off[0] = off[0]! + k * d.off[0];
    off[1] = off[1]! + k * d.off[1];
    off[2] = off[2]! + k * d.off[2];
    off[3] = off[3]! + k * d.off[3];
  }
  // Slow walking: shorter, lower steps.
  const slow = w[0]! * (1 - Math.min(1, 0.45 + (0.55 * v) / 1.8));
  b.liftF *= 1 - slow;
  b.liftH *= 1 - slow;
  b.fold *= 1 - slow * 0.6;
  b.flexF *= 1 - slow * 0.5;
  b.flexH *= 1 - slow * 0.5;
  b.cycle = cycleOf(v, w);
  b.stance = b.duty * b.cycle;
  b.gallop = w[3]!;
}

const TAU = Math.PI * 2;
/** Samples per cycle in the baked body and head motion of each gait. */
const WAVE_N = 64;
/** Per gait: WAVE_N + 1 samples of (bob, pitch, nod, roll, bob rate). */
const WAVES: readonly Float64Array[] = GAITS.map((d) => {
  const t = new Float64Array((WAVE_N + 1) * 5);
  for (let i = 0; i <= WAVE_N; i++) {
    const p = i / WAVE_N;
    const ab = TAU * d.bobH * (p - d.bobP);
    t[i * 5] = -d.bob * Math.cos(ab);
    t[i * 5 + 1] = d.pitch * Math.cos(TAU * d.pitchH * (p - d.pitchP));
    t[i * 5 + 2] = d.nod * Math.cos(TAU * d.nodH * (p - d.nodP));
    t[i * 5 + 3] = d.roll * Math.cos(TAU * (p - d.rollP));
    t[i * 5 + 4] = d.bob * TAU * d.bobH * Math.sin(ab);
  }
  return t;
});

/**
 * Body and head motion at cycle fraction `p`, summed over gaits by weight: out[0] bob (m, negative
 * is lower), out[1] pitch (rad), out[2] nod (rad), out[3] roll (rad), out[4] bob rate (m per cycle).
 */
export function gaitWave(p: number, w: Float64Array, out: Float64Array): void {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  out[4] = 0;
  const f = (p - Math.floor(p)) * WAVE_N;
  let i = Math.floor(f);
  if (i >= WAVE_N) i = WAVE_N - 1;
  const a = f - i;
  for (let g = 0; g < 4; g++) {
    const wg = w[g]!;
    if (wg <= 0) continue;
    const t = WAVES[g]!;
    const o = i * 5;
    for (let c = 0; c < 5; c++) {
      const v0 = t[o + c]!;
      out[c] = out[c]! + wg * (v0 + (t[o + 5 + c]! - v0) * a);
    }
  }
}
