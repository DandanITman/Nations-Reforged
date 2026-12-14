// Guard animal sounds (play-test round 5, sim/guards): a war dog's bark and a lion's growl as the pack
// sets on an enemy. Synthesised like the other sounds; pure TypeScript.

import { Biquad, buffer, fadeEdges, Noise, normalize } from './synth';

const TAU = Math.PI * 2;

/**
 * A big dog's bark: a rough voiced burst whose pitch jumps up and falls, through a mouth formant,
 * with breath noise; one or two barks per variant.
 */
export function bark(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const two = nz.unit() < 0.4;
  const dur = two ? 0.48 : 0.26;
  const out = buffer(sr, dur);
  const f1 = new Biquad().bandpass(sr, nz.range(700, 900), 1.4);
  const f2 = new Biquad().bandpass(sr, nz.range(1500, 1900), 2);
  const breath = new Biquad().bandpass(sr, 1200, 0.8);
  for (const at of two ? [0, nz.range(0.2, 0.24)] : [0]) {
    const len = nz.range(0.14, 0.19);
    const f0 = nz.range(170, 230);
    const i0 = Math.round(at * sr);
    const n = Math.round(len * sr);
    let ph = 0;
    for (let j = 0; j < n && i0 + j < out.length; j++) {
      const u = j / n;
      // Up fast, then falling; a hard attack and a quick decay.
      const f = f0 * (1 + 0.5 * Math.min(1, u * 8) - 0.55 * u);
      ph += (TAU * f) / sr;
      const env = Math.min(1, u * 40) * Math.pow(1 - u, 1.6);
      // A buzzy pulse train (vocal folds) plus noise for the rasp.
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(ph), 6) * 2 - 0.4;
      const src = pulse + nz.white() * 0.45;
      out[i0 + j] = out[i0 + j]! + (f1.run(src) * 1.3 + f2.run(src) * 0.6 + breath.run(nz.white()) * 0.15) * env;
    }
  }
  return normalize(fadeEdges(out, sr, 0.002, 0.04));
}

/** A lion's growl: a low, rough, swelling rumble with a ragged throat flutter. */
export function growl(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const dur = nz.range(0.8, 1.05);
  const out = buffer(sr, dur);
  const lp = new Biquad().lowpass(sr, 520, 0.9);
  const form = new Biquad().bandpass(sr, nz.range(300, 380), 1.2);
  const f0 = nz.range(62, 78);
  const flutter = nz.range(22, 30);
  let ph = 0;
  const n = out.length;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const u = t / dur;
    const f = f0 * (1 + 0.25 * Math.sin(Math.PI * u));
    ph += (TAU * f) / sr;
    const env = Math.sin(Math.PI * Math.min(1, u * 1.2)) ** 1.2;
    const rough = 0.6 + 0.4 * Math.sin(TAU * flutter * t + nz.white() * 0.6);
    const src = (Math.pow(0.5 + 0.5 * Math.sin(ph), 4) * 2 - 0.3) * rough + nz.white() * 0.35;
    out[i] = (lp.run(src) * 1.1 + form.run(src) * 0.8) * env;
  }
  return normalize(fadeEdges(out, sr, 0.01, 0.12));
}
