// Keyframed looping clips (docs/TECH.md section 11). Keys are authored in degrees, baked once into a
// dense table with cubic Hermite interpolation, then sampled per frame with a cheap linear lookup.

import { BONE_COUNT, BONE_MIRROR, OFFSET, POSE_SIZE } from '../rig';

type Rot = readonly [number, number?, number?];

/** One key pose. Rotations in degrees per bone (x, y, z), pelvis offset in meters. */
export interface KeySpec {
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

/** Build a pose array (radians) from a key spec. Missing bones stay at rest. */
export function pose(spec: KeySpec): Float32Array {
  const p = new Float32Array(POSE_SIZE);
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
  return p;
}

/** Mirror a pose across the body's centre plane: swap left and right, flip twist and roll. */
export function mirrorPose(src: Float32Array): Float32Array {
  const p = new Float32Array(POSE_SIZE);
  for (let b = 0; b < BONE_COUNT; b++) {
    const m = BONE_MIRROR[b]!;
    p[m * 3] = src[b * 3]!;
    p[m * 3 + 1] = -src[b * 3 + 1]!;
    p[m * 3 + 2] = -src[b * 3 + 2]!;
  }
  p[OFFSET] = -src[OFFSET]!;
  p[OFFSET + 1] = src[OFFSET + 1]!;
  p[OFFSET + 2] = src[OFFSET + 2]!;
  return p;
}

export interface Key {
  /** Normalised loop time in [0, 1). */
  t: number;
  pose: Float32Array;
}

export const key = (t: number, spec: KeySpec): Key => ({ t, pose: pose(spec) });

/** A gait cycle from its first half: each key is repeated, mirrored, half a cycle later. */
export function mirroredCycle(half: readonly Key[]): Key[] {
  const out: Key[] = [];
  for (const k of half) out.push(k);
  for (const k of half) out.push({ t: k.t + 0.5, pose: mirrorPose(k.pose) });
  return out;
}

/** A baked looping clip: `n` evenly spaced poses over one loop. */
export interface Clip {
  readonly n: number;
  readonly data: Float32Array;
}

/**
 * Bake a looping clip with cubic Hermite interpolation (Catmull-Rom tangents for uneven key spacing).
 * `tension` 0 is plain Catmull-Rom; higher values flatten the tangents so keys hold a little longer.
 */
export function bakeLoop(keys: readonly Key[], n: number, tension = 0): Clip {
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  const count = sorted.length;
  const data = new Float32Array(n * POSE_SIZE);
  const tAt = (i: number): number => {
    const w = Math.floor(i / count);
    return sorted[((i % count) + count) % count]!.t + w;
  };
  const pAt = (i: number): Float32Array => sorted[((i % count) + count) % count]!.pose;
  const scale = 1 - tension;

  for (let s = 0; s < n; s++) {
    const u = s / n;
    // Segment k: the last key at or before u (wrapping to the previous loop when u is before key 0).
    let k = count - 1;
    for (let i = 0; i < count; i++) if (sorted[i]!.t <= u) k = i;
    let t1 = tAt(k);
    if (t1 > u) t1 -= 1;
    const t0 = t1 - (tAt(k) - tAt(k - 1));
    const t2 = t1 + (tAt(k + 1) - tAt(k));
    const t3 = t2 + (tAt(k + 2) - tAt(k + 1));
    const p0 = pAt(k - 1);
    const p1 = pAt(k);
    const p2 = pAt(k + 1);
    const p3 = pAt(k + 2);
    const h = t2 - t1;
    const x = (u - t1) / h;
    const x2 = x * x;
    const x3 = x2 * x;
    const h00 = 2 * x3 - 3 * x2 + 1;
    const h10 = x3 - 2 * x2 + x;
    const h01 = -2 * x3 + 3 * x2;
    const h11 = x3 - x2;
    const o = s * POSE_SIZE;
    for (let c = 0; c < POSE_SIZE; c++) {
      const m1 = ((p2[c]! - p0[c]!) / (t2 - t0)) * scale;
      const m2 = ((p3[c]! - p1[c]!) / (t3 - t1)) * scale;
      data[o + c] = h00 * p1[c]! + h10 * h * m1 + h01 * p2[c]! + h11 * h * m2;
    }
  }
  return { n, data };
}

/** out += weight * clip(phase). Phase is in loops and wraps. Allocation free. */
export function sampleAdd(clip: Clip, phase: number, weight: number, out: Float32Array): void {
  const n = clip.n;
  const f = (phase - Math.floor(phase)) * n;
  let i0 = Math.floor(f);
  const a = f - i0;
  if (i0 >= n) i0 = 0;
  const i1 = i0 + 1 === n ? 0 : i0 + 1;
  const d = clip.data;
  const o0 = i0 * POSE_SIZE;
  const o1 = i1 * POSE_SIZE;
  for (let c = 0; c < POSE_SIZE; c++) {
    const v0 = d[o0 + c]!;
    out[c] = out[c]! + weight * (v0 + (d[o1 + c]! - v0) * a);
  }
}
