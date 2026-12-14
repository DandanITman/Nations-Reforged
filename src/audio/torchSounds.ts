// Torch and fire sounds (play-test round 2, docs/TECH.md section 33.x): the soft flutter of a burning
// torch thrown past, and the crackle of a building on fire (played again and again near the listener,
// so the overlapping bursts make a running crackle without a loop strip). Synthesised from noise like
// the other sounds; pure TypeScript.

import { addCrackle, Biquad, buffer, fadeEdges, Noise, normalize } from './synth';

const TAU = Math.PI * 2;

/** A thrown torch: a short, low whoosh with the flame fluttering in it (the rag flapping as it spins). */
export function torchWhoosh(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const dur = nz.range(0.42, 0.55);
  const out = buffer(sr, dur);
  const bp = new Biquad();
  const lp = new Biquad().lowpass(sr, 900);
  const flutter = nz.range(14, 22);
  const phase = nz.unit() * TAU;
  const n = out.length;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const u = t / dur;
    // Swells in and dies away; the band falls as it flies off.
    const env = Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 1.6;
    if (i % 32 === 0) bp.bandpass(sr, 700 - 380 * u, 1.1);
    const flap = 0.65 + 0.35 * Math.sin(TAU * flutter * t + phase);
    const w = nz.white();
    out[i] = out[i]! + (bp.run(w) * 1.2 + lp.run(w) * 0.35) * env * flap;
  }
  addCrackle(out, sr, nz, 0, dur, 0.004, dur, 0.35, new Biquad().bandpass(sr, 2800, 1.6));
  return normalize(fadeEdges(out, sr, 0.004, 0.08));
}

/** A building on fire: the low roar of the flames under sharp crackles and the odd pop of timber. */
export function crackle(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const dur = 1.6;
  const out = buffer(sr, dur);
  const lp = new Biquad().lowpass(sr, 260, 0.8);
  const n = out.length;
  const breathe = nz.range(0.8, 1.4);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = 0.7 + 0.3 * Math.sin(TAU * breathe * t);
    out[i] = out[i]! + lp.run(nz.white()) * env * 1.4;
  }
  // Crackles all through (no decay: the sound repeats), and a few louder pops.
  addCrackle(out, sr, nz, 0, dur, 0.0035, 1e6, 0.9, new Biquad().bandpass(sr, nz.range(2400, 3200), 1.4));
  addCrackle(out, sr, nz, 0, dur, 0.0004, 1e6, 1.6, new Biquad().bandpass(sr, nz.range(900, 1300), 1.2));
  return normalize(fadeEdges(out, sr, 0.15, 0.3));
}
