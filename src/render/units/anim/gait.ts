// Distance-matched gait timing. Each gait clip is measured once: we find the planted heel or toe at
// every sample and how fast it moves back relative to the body. The result maps "fraction of a
// cycle walked" to clip phase, so the planted foot stays exactly still on flat ground at any speed.

import { Bone, BONES_SIZE, HEEL, MAT_SIZE, POSE_SIZE, solvePose, TOE } from '../rig';
import type { Clip } from './clip';

/** Distance timing of a gait: cycle length and the distance-to-phase warp. */
export interface GaitTiming {
  /** Meters the body travels per full cycle. */
  readonly cycle: number;
  /** Clip phase at distance fraction q = i / WARP_STEPS (WARP_STEPS + 1 entries, 0 to 1). */
  readonly warp: Float32Array;
}

export interface Gait extends GaitTiming {
  readonly clip: Clip;
}

const WARP_STEPS = 128;
/** A sole closer than this to the ground (m) counts as planted. */
const CONTACT = 0.004;
/** Cycles shorter than this (m) are treated as standing still. */
const MIN_CYCLE = 1e-4;

/**
 * Measure a gait clip. `plantW` matches the runtime foot plant: how much of a float above the
 * ground is pulled down (1 for walking, less for running so its flight phase survives).
 * A clip whose feet barely move gets an even warp and a near zero cycle.
 */
export function measureGait(clip: Clip, plantW: number): Gait {
  const n = clip.n;
  const m = new Float32Array(BONES_SIZE);
  const pose = new Float32Array(POSE_SIZE);
  const id = new Int8Array(n);
  const z = new Float32Array(n);
  const planted = new Uint8Array(n);
  const shins = [Bone.ShinL, Bone.ShinR];
  const soles = [HEEL, TOE];

  for (let i = 0; i < n; i++) {
    pose.set(clip.data.subarray(i * POSE_SIZE, (i + 1) * POSE_SIZE));
    solvePose(pose, m);
    let lowY = Infinity;
    for (let f = 0; f < 2; f++) {
      const o = shins[f]! * MAT_SIZE;
      for (let k = 0; k < 2; k++) {
        const s = soles[k]!;
        const y = m[o + 4]! * s[0] + m[o + 5]! * s[1] + m[o + 6]! * s[2] + m[o + 7]!;
        if (y < lowY) {
          lowY = y;
          id[i] = f * 2 + k;
          z[i] = m[o + 8]! * s[0] + m[o + 9]! * s[1] + m[o + 10]! * s[2] + m[o + 11]!;
        }
      }
    }
    let lift = -lowY;
    if (lift < 0) lift *= plantW;
    planted[i] = lowY + lift < CONTACT ? 1 : 0;
  }

  // Backward travel of the planted point per sample; NaN where nothing is planted or contact moves.
  const d = new Float64Array(n);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (planted[i] && planted[j] && id[i] === id[j]) {
      d[i] = Math.max(0, z[i]! - z[j]!);
      sum += d[i]!;
      count++;
    } else d[i] = Number.NaN;
  }
  const rate = count > 0 ? sum / count : 0;
  const warp = new Float32Array(WARP_STEPS + 1);
  if (rate * n < MIN_CYCLE) {
    for (let k = 0; k <= WARP_STEPS; k++) warp[k] = k / WARP_STEPS;
    return { clip, cycle: rate * n, warp };
  }
  // Flight and contact changes advance at the average rate; slow contact never fully stalls.
  for (let i = 0; i < n; i++) d[i] = Number.isNaN(d[i]!) ? rate : Math.max(d[i]!, rate * 0.2);

  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i]! + d[i]!;
  const cycle = cum[n]!;
  let i = 0;
  for (let k = 0; k <= WARP_STEPS; k++) {
    const target = (k / WARP_STEPS) * cycle;
    while (i < n - 1 && cum[i + 1]! < target) i++;
    warp[k] = (i + (target - cum[i]!) / d[i]!) / n;
  }
  warp[WARP_STEPS] = 1;
  return { clip, cycle, warp };
}

/** Clip phase for distance fraction q (wraps to [0, 1)). */
export function gaitPhase(g: GaitTiming, q: number): number {
  const f = (q - Math.floor(q)) * WARP_STEPS;
  const i = f < WARP_STEPS - 1 ? Math.floor(f) : WARP_STEPS - 1;
  const w = g.warp;
  return w[i]! + (w[i + 1]! - w[i]!) * (f - i);
}
