// Offline DSP for synthesised sound effects. Pure TypeScript (no WebAudio), so sounds can be
// rendered into plain sample arrays and unit tested. Everything is deterministic for a seed.

/** Decays stop at -80 dB: inaudible, and it saves most of the work. */
const SILENT = 1e-4;

/** Seeded random numbers (mulberry32). */
export class Noise {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0 || 0x2545f491;
  }

  /** Float in [0, 1). */
  unit(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** White noise sample in [-1, 1). */
  white(): number {
    return this.unit() * 2 - 1;
  }

  range(a: number, b: number): number {
    return a + (b - a) * this.unit();
  }
}

/** RBJ cookbook biquad (direct form 1). Set a shape, then `run` sample by sample. */
export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  lowpass(sr: number, f: number, q = 0.707): this {
    const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr;
    const cw = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    return this.set((1 - cw) / 2, 1 - cw, (1 - cw) / 2, 1 + al, -2 * cw, 1 - al);
  }

  highpass(sr: number, f: number, q = 0.707): this {
    const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr;
    const cw = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    return this.set((1 + cw) / 2, -(1 + cw), (1 + cw) / 2, 1 + al, -2 * cw, 1 - al);
  }

  /** Band pass with 0 dB peak gain. */
  bandpass(sr: number, f: number, q = 1): this {
    const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr;
    const cw = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    return this.set(al, 0, -al, 1 + al, -2 * cw, 1 - al);
  }

  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }

  private set(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): this {
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
    return this;
  }
}

/** A new silent buffer `dur` seconds long. */
export function buffer(sr: number, dur: number): Float32Array {
  return new Float32Array(Math.max(1, Math.round(sr * dur)));
}

/**
 * Add a decaying sine partial: `freq` Hz, peak `amp`, decay time constant `tau` s, starting at
 * sample `start`, with a linear attack of `attack` s. Uses a rotating phasor (no sin per sample).
 */
export function addPartial(
  out: Float32Array,
  sr: number,
  start: number,
  freq: number,
  amp: number,
  tau: number,
  phase = 0,
  attack = 0.001,
): void {
  if (freq <= 0 || freq >= sr * 0.5) return;
  const w = (2 * Math.PI * freq) / sr;
  const cr = Math.cos(w);
  const sr1 = Math.sin(w);
  let c = Math.cos(phase);
  let s = Math.sin(phase);
  let env = amp;
  const k = Math.exp(-1 / (tau * sr));
  const atk = Math.max(1, attack * sr);
  const n = out.length;
  for (let i = Math.max(0, start), j = 0; i < n; i++, j++) {
    out[i] = out[i]! + s * env * (j < atk ? j / atk : 1);
    const nc = c * cr - s * sr1;
    s = s * cr + c * sr1;
    c = nc;
    env *= k;
    if (env < SILENT * amp) break;
  }
}

/**
 * Add a sine whose frequency glides exponentially from f0 to f1 (time constant `glide` s), with a
 * decay `tau` s: thumps, drum skins and cannon booms.
 */
export function addSweep(
  out: Float32Array,
  sr: number,
  start: number,
  f0: number,
  f1: number,
  glide: number,
  amp: number,
  tau: number,
  attack = 0.002,
): void {
  const n = out.length;
  const kg = Math.exp(-1 / (glide * sr));
  const ke = Math.exp(-1 / (tau * sr));
  const atk = Math.max(1, attack * sr);
  let d = f0 - f1;
  let env = amp;
  let ph = 0;
  for (let i = Math.max(0, start), j = 0; i < n; i++, j++) {
    out[i] = out[i]! + Math.sin(ph) * env * (j < atk ? j / atk : 1);
    ph += (2 * Math.PI * (f1 + d)) / sr;
    d *= kg;
    env *= ke;
    if (env < SILENT * amp) break;
  }
}

/**
 * Add filtered noise with an attack and exponential decay. `filter` shapes it (or null for white).
 * Returns nothing; writes into `out` from sample `start`.
 */
export function addNoise(
  out: Float32Array,
  sr: number,
  start: number,
  noise: Noise,
  amp: number,
  tau: number,
  filter: Biquad | null,
  attack = 0.0005,
  maxDur = 10,
): void {
  const n = Math.min(out.length, Math.max(0, start) + Math.round(maxDur * sr));
  const ke = Math.exp(-1 / (tau * sr));
  const atk = Math.max(1, attack * sr);
  let env = amp;
  for (let i = Math.max(0, start), j = 0; i < n; i++, j++) {
    const w = noise.white();
    const v = filter !== null ? filter.run(w) : w;
    out[i] = out[i]! + v * env * (j < atk ? j / atk : 1);
    env *= ke;
    if (env < SILENT * amp) break;
  }
}

/** Mix `src` into `out` from sample `at`, times `gain`, through an optional filter. */
export function mixInto(out: Float32Array, src: Float32Array, at: number, gain: number, filter: Biquad | null = null): void {
  const n = Math.min(out.length - at, src.length);
  for (let i = 0; i < n; i++) {
    const v = filter !== null ? filter.run(src[i]!) : src[i]!;
    out[at + i] = out[at + i]! + v * gain;
  }
}

/** Short fades at both ends so nothing clicks. */
export function fadeEdges(out: Float32Array, sr: number, inSec = 0.0005, outSec = 0.03): Float32Array {
  const n = out.length;
  const a = Math.min(n, Math.max(1, Math.round(inSec * sr)));
  const b = Math.min(n, Math.max(1, Math.round(outSec * sr)));
  for (let i = 0; i < a; i++) out[i] = out[i]! * (i / a);
  for (let i = 0; i < b; i++) out[n - 1 - i] = out[n - 1 - i]! * (i / b);
  return out;
}

/** Scale so the loudest sample is `peak`. */
export function normalize(out: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (let i = 0; i < out.length; i++) {
    const v = Math.abs(out[i]!);
    if (v > m) m = v;
  }
  if (m > 1e-9) {
    const k = peak / m;
    for (let i = 0; i < out.length; i++) out[i] = out[i]! * k;
  }
  return out;
}

/**
 * Low rumble: leaky-integrated (brown) noise, low passed, rolling in strength like distant thunder.
 * Rises over `rise` s from sample `start`, then decays with `tau` s.
 */
export function addRumble(
  out: Float32Array,
  sr: number,
  nz: Noise,
  start: number,
  amp: number,
  tau: number,
  cutoff: number,
  rise: number,
): void {
  const lp = new Biquad().lowpass(sr, cutoff, 0.7);
  const ke = Math.exp(-1 / (tau * sr));
  const atk = Math.max(1, rise * sr);
  const hop = Math.max(1, Math.round(0.11 * sr));
  const km = 1 - Math.exp((-Math.PI * 2 * 5) / sr);
  let brown = 0;
  let mod = 0.5;
  let target = 0.5;
  let env = amp;
  for (let i = Math.max(0, start), j = 0; i < out.length; i++, j++) {
    brown = brown * 0.985 + nz.white() * 0.12;
    if (j % hop === 0) target = nz.unit();
    mod += (target - mod) * km;
    out[i] = out[i]! + lp.run(brown) * env * (j < atk ? j / atk : 1) * (0.55 + 0.45 * mod);
    env *= ke;
  }
}

/** Short sparse crackle: random impulses through `filter`, thinning out with time constant `tau` s. */
export function addCrackle(
  out: Float32Array,
  sr: number,
  nz: Noise,
  start: number,
  dur: number,
  density: number,
  tau: number,
  amp: number,
  filter: Biquad,
): void {
  const n = Math.min(out.length, start + Math.round(dur * sr));
  for (let i = Math.max(0, start); i < n; i++) {
    const t = (i - start) / sr;
    const imp = nz.unit() < density * Math.exp(-t / tau) ? nz.white() : 0;
    out[i] = out[i]! + filter.run(imp) * amp;
  }
}

/** One control point of a brass tone: frequency (Hz), amplitude and brightness (0 dull to 1 bright). */
export interface BrassPoint {
  f: number;
  a: number;
  bright: number;
}

/**
 * Brass tone: a band-limited sawtooth-like stack of `harmonics` partials. `shape` fills in the
 * frequency, amplitude and brightness at time t (called every 32 samples), so one routine plays
 * horn calls and falling rout horns.
 */
export function addBrass(out: Float32Array, sr: number, harmonics: number, shape: (t: number, p: BrassPoint) => void): void {
  const n = out.length;
  const p: BrassPoint = { f: 0, a: 0, bright: 0 };
  // The phase as a rotating phasor (cos, sin): no trig per sample. Each block sets the step for its
  // frequency and puts the phasor back on the unit circle.
  let c = 1;
  let s = 0;
  let cr = 1;
  let si = 0;
  const block = 32;
  for (let i = 0; i < n; i++) {
    if (i % block === 0) {
      shape(i / sr, p);
      const w = (2 * Math.PI * p.f) / sr;
      cr = Math.cos(w);
      si = Math.sin(w);
      const l = Math.sqrt(c * c + s * s) || 1;
      c /= l;
      s /= l;
    }
    const nc = c * cr - s * si;
    s = s * cr + c * si;
    c = nc;
    if (p.a <= 0) continue;
    const f = p.f;
    // sin(k ph) by the Chebyshev recurrence: s_k = 2 cos(ph) s_(k-1) - s_(k-2).
    const c2 = 2 * c;
    let s0 = 0;
    let s1 = s;
    let sum = 0;
    let g = 1;
    for (let k = 1; k <= harmonics; k++) {
      if (f * k >= sr * 0.45) break;
      sum += (s1 * g) / k;
      const s2 = c2 * s1 - s0;
      s0 = s1;
      s1 = s2;
      g *= p.bright;
    }
    out[i] = out[i]! + sum * p.a;
  }
}
