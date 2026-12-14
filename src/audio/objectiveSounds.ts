// Map objective, event and optional-victory sounds (docs/TECH.md section 26.6), synthesised from scratch
// like the rest: each renders one variant into a sample array for a seed. sounds.ts lists them.
// Pure TypeScript.

import {
  addBrass,
  addCrackle,
  addNoise,
  addPartial,
  addRumble,
  addSweep,
  Biquad,
  buffer,
  fadeEdges,
  Noise,
  normalize,
  type BrassPoint,
} from './synth';

const TAU = Math.PI * 2;

interface Note {
  at: number;
  dur: number;
  f: number;
}

/** Glassy bell partials (a small struck bar or bowl): ratio, level and decay share. */
const GLASS_RATIO = [1, 2.76, 5.4];
const GLASS_AMP = [1, 0.32, 0.12];
const GLASS_TAU = [1, 0.45, 0.22];

/** Add one glassy bell note at sample `start`. */
function addGlass(out: Float32Array, sr: number, nz: Noise, start: number, f: number, amp: number, tau: number): void {
  for (let k = 0; k < GLASS_RATIO.length; k++) {
    addPartial(out, sr, start, f * GLASS_RATIO[k]!, amp * GLASS_AMP[k]!, tau * GLASS_TAU[k]!, nz.unit() * TAU, 0.002);
  }
}

/** Tiny bright pings scattered from `t0` over `dur` s: the sparkle over a chime. */
function addSparkle(out: Float32Array, sr: number, nz: Noise, t0: number, dur: number, count: number, amp: number): void {
  for (let k = 0; k < count; k++) {
    const at = t0 + Math.pow(nz.unit(), 1.3) * dur;
    const a = amp * nz.range(0.4, 1) * (1 - (at - t0) / (dur * 1.4));
    addPartial(out, sr, Math.round(at * sr), nz.range(4200, 7600), a, nz.range(0.03, 0.08), nz.unit() * TAU, 0.0004);
  }
}

// ---- Objectives ----

/** Ruins explored: E5, G sharp 5, B5 and E6 rising. */
const DISCOVER_NOTES = [659.3, 830.6, 987.8, 1318.5];

/** Ruins explored: a rising arpeggio of glassy bells under a sparkle. */
export function discover(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.3);
  for (let k = 0; k < DISCOVER_NOTES.length; k++) {
    addGlass(out, sr, nz, Math.round(k * 0.09 * sr), DISCOVER_NOTES[k]!, k === 3 ? 1 : 0.75, k === 3 ? 0.9 : 0.55);
  }
  addSparkle(out, sr, nz, 0.05, 0.9, 16, 0.18);
  addNoise(out, sr, 0, nz, 0.04, 0.4, new Biquad().highpass(sr, 5000), 0.05, 0.9);
  return normalize(fadeEdges(out, sr, 0.001, 0.25));
}

/** Singing bowl modes: the relic's chime rings like a struck bowl, its modes beating slowly. */
const BOWL_RATIO = [1, 2.71, 5.15, 8.4];
const BOWL_AMP = [1, 0.5, 0.22, 0.08];
const BOWL_TAU = [1.7, 1.1, 0.6, 0.35];

/** A relic taken up or housed: a struck bowl and a fifth above it, beating slowly, over a soft breath of air. */
export function relicChime(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 3.2);
  const f0 = nz.range(505, 525);
  for (let n = 0; n < 2; n++) {
    const f = n === 0 ? f0 : f0 * 1.5;
    const s = Math.round(n * 0.22 * sr);
    const a = n === 0 ? 1 : 0.6;
    for (let k = 0; k < BOWL_RATIO.length; k++) {
      addPartial(out, sr, s, f * BOWL_RATIO[k]!, a * BOWL_AMP[k]!, BOWL_TAU[k]!, nz.unit() * TAU, 0.003);
      addPartial(out, sr, s, f * BOWL_RATIO[k]! + nz.range(1, 2.4), a * BOWL_AMP[k]! * 0.6, BOWL_TAU[k]!, nz.unit() * TAU, 0.003);
    }
  }
  // A breath of air swelling under it.
  const bp = new Biquad().bandpass(sr, 1800, 0.8);
  const n = Math.min(out.length, Math.round(1.6 * sr));
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    out[i] = out[i]! + bp.run(nz.white()) * Math.sin((Math.PI * t) / 1.6) * 0.06;
  }
  addSparkle(out, sr, nz, 0.1, 0.8, 8, 0.08);
  return normalize(fadeEdges(out, sr, 0.001, 0.3));
}

/** Raiders arrive: a rough, deep horn, two long blasts, the second higher. */
const WAR_CALL: Note[] = [
  { at: 0, dur: 1.2, f: 110 },
  { at: 1.4, dur: 1.7, f: 123.5 },
];

/** Raiders' war horn: deep and raw, growling as it blows, with the breath roaring through it. */
export function warHorn(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 3.4);
  const growl = nz.range(26, 32);
  addBrass(out, sr, 9, (t: number, p: BrassPoint) => {
    p.a = 0;
    for (const n of WAR_CALL) {
      const tn = t - n.at;
      if (tn < 0 || tn > n.dur) continue;
      // A blown animal horn: a rough flutter (amplitude and pitch), a sag at the end of the breath.
      const rough = 1 - 0.25 * (0.5 + 0.5 * Math.sin(TAU * growl * tn));
      const sag = 1 - 0.03 * Math.max(0, (tn - n.dur * 0.7) / (n.dur * 0.3));
      p.f = n.f * (1 - 0.08 * Math.exp(-tn / 0.06)) * sag * (1 + 0.004 * Math.sin(TAU * growl * tn));
      p.a = Math.min(1, tn / 0.08) * Math.min(1, (n.dur - tn) / 0.3) * rough;
      p.bright = 0.5 + 0.1 * Math.min(1, tn / 0.3);
      return;
    }
  });
  addNoise(out, sr, 0, nz, 0.05, 3, new Biquad().bandpass(sr, 700, 0.6), 0.1, 3.2);
  return normalize(fadeEdges(out, sr, 0.001, 0.15));
}

// ---- Events and announcements ----

/** An event announced: D5, A4, then D5 again, on soft bells. */
const ANNOUNCE_NOTES = [
  { at: 0, f: 587.3, a: 0.85 },
  { at: 0.17, f: 440, a: 0.7 },
  { at: 0.34, f: 587.3, a: 1 },
];
const ANNOUNCE_RATIO = [1, 2, 3, 4.16];
const ANNOUNCE_AMP = [1, 0.3, 0.12, 0.05];
const ANNOUNCE_TAU = [0.7, 0.4, 0.25, 0.14];

/** An event announcement: three soft bell notes, down and back up. */
export function announce(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.1);
  for (const n of ANNOUNCE_NOTES) {
    const s = Math.round(n.at * sr);
    for (let k = 0; k < ANNOUNCE_RATIO.length; k++) {
      addPartial(out, sr, s, n.f * ANNOUNCE_RATIO[k]!, n.a * ANNOUNCE_AMP[k]!, ANNOUNCE_TAU[k]!, nz.unit() * TAU, 0.004);
    }
  }
  return normalize(fadeEdges(out, sr, 0.001, 0.2));
}

/** The dam breaks: when (s) the masonry blocks land after the first crack. */
const DAM_BLOCKS = 8;

/**
 * The dam breaks: a huge crack, masonry crashing down and a long rumble, then the rushing roar of the
 * released river building up and running on.
 */
export function damBreak(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const dur = 9;
  const out = buffer(sr, dur);
  addNoise(out, sr, 0, nz, 1.4, 0.008, new Biquad().highpass(sr, 1200), 0.0001);
  addNoise(out, sr, 0, nz, 1.2, 0.15, new Biquad().lowpass(sr, 1500, 0.8), 0.002);
  addSweep(out, sr, 0, nz.range(60, 70), 26, 0.15, 1.1, 0.5, 0.003);
  addRumble(out, sr, nz, Math.round(0.05 * sr), 1.1, 2.4, 160, 0.3);
  const lp = new Biquad().lowpass(sr, 1000);
  for (let k = 0; k < DAM_BLOCKS; k++) {
    const at = 0.2 + Math.pow(nz.unit(), 1.3) * 2.2;
    const s = Math.round(at * sr);
    const a = nz.range(0.3, 0.6) * (1 - at / 3);
    addSweep(out, sr, s, nz.range(90, 120), 40, 0.02, a, 0.1, 0.001);
    addNoise(out, sr, s, nz, a * 0.8, 0.04, lp, 0.0005, 0.25);
  }
  // Rushing water: noise whose band opens and swells over three seconds, churning, then running on and fading.
  const wl = new Biquad();
  const wh = new Biquad();
  const w0 = Math.round(0.4 * sr);
  let churn = 0.5;
  let target = 0.5;
  const hop = Math.round(0.09 * sr);
  const kc = 1 - Math.exp(-(TAU * 4) / sr);
  for (let i = w0, j = 0; i < out.length; i++, j++) {
    const t = j / sr;
    const rise = Math.min(1, t / 3);
    const env = rise * rise * Math.min(1, (dur - 0.4 - t) / 3.5);
    if (j % hop === 0) target = nz.unit();
    churn += (target - churn) * kc;
    if (j % 32 === 0) {
      wl.lowpass(sr, 500 + 2600 * rise * (0.75 + 0.25 * churn), 0.7);
      wh.bandpass(sr, 3200 + 1200 * churn, 0.8);
    }
    const w = nz.white();
    out[i] = out[i]! + (wl.run(w) * 0.9 + wh.run(w) * 0.25) * env * (0.7 + 0.3 * churn) * 1.1;
  }
  return normalize(fadeEdges(out, sr, 0.0002, 0.5));
}

/** Wonder done: a rising call, C4, G4, C5, E5, then G5 held over the C major chord. */
const WONDER_CALL: Note[] = [
  { at: 0.55, dur: 0.24, f: 261.6 },
  { at: 0.82, dur: 0.24, f: 392 },
  { at: 1.09, dur: 0.22, f: 523.3 },
  { at: 1.34, dur: 0.22, f: 659.3 },
  { at: 1.58, dur: 1.55, f: 784 },
];
const WONDER_CHORD = [
  { f: 261.6, a: 0.55 },
  { f: 329.6, a: 0.45 },
  { f: 392, a: 0.45 },
];
const WONDER_HOLD = 1.58;
const WONDER_END = 3.13;

/** A wonder finished: a timpani roll rising into a brass call that lands on a held major chord, with a cymbal. */
export function wonderFanfare(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 3.6);
  // The timpani roll: quick strokes growing louder, then the big stroke under the held chord.
  for (let k = 0; k < 10; k++) {
    const at = k * 0.055;
    addSweep(out, sr, Math.round(at * sr), 105, 62, 0.03, 0.18 + 0.05 * k, 0.12, 0.001);
  }
  addSweep(out, sr, Math.round(WONDER_HOLD * sr), 100, 48, 0.04, 1, 0.5, 0.002);
  addBrass(out, sr, 8, (t: number, p: BrassPoint) => {
    p.a = 0;
    for (const n of WONDER_CALL) {
      const tn = t - n.at;
      if (tn < 0 || tn > n.dur) continue;
      const held = n.dur > 1;
      const vib = held ? 1 + 0.005 * Math.sin(TAU * 5.2 * tn) * Math.min(1, tn / 0.4) : 1;
      p.f = n.f * (1 - 0.035 * Math.exp(-tn / 0.02)) * vib;
      p.a = Math.min(1, tn / 0.02) * Math.min(1, (n.dur - tn) / (held ? 0.5 : 0.04)) * (held ? 1 : 0.85);
      p.bright = 0.4 + 0.2 * Math.min(1, tn / 0.08);
      return;
    }
  });
  for (let v = 0; v < WONDER_CHORD.length; v++) {
    const c = WONDER_CHORD[v]!;
    const detune = 1 + (v - 1) * 0.0015;
    addBrass(out, sr, 5, (t: number, p: BrassPoint) => {
      p.f = c.f * detune;
      const tn = t - WONDER_HOLD;
      if (tn < 0 || t > WONDER_END) {
        p.a = 0;
        return;
      }
      p.a = Math.min(1, tn / 0.08) * Math.min(1, (WONDER_END - t) / 0.5) * c.a;
      p.bright = 0.34;
    });
  }
  addNoise(out, sr, Math.round(WONDER_HOLD * sr), nz, 0.3, 1, new Biquad().highpass(sr, 4500), 0.003, 1.9);
  return normalize(fadeEdges(out, sr, 0.001, 0.2));
}

// ---- Victory countdowns ----

/** A countdown tick: a short wooden tock. */
export function countTick(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.14);
  addNoise(out, sr, 0, nz, 0.9, 0.0025, new Biquad().bandpass(sr, nz.range(2300, 2700), 1.6), 0.0001);
  addPartial(out, sr, 0, nz.range(880, 960), 0.6, 0.018, nz.unit() * TAU, 0.0003);
  addPartial(out, sr, 0, nz.range(1700, 1800), 0.25, 0.01, nz.unit() * TAU, 0.0003);
  return normalize(fadeEdges(out, sr, 0.0002, 0.02));
}

/** The last ten seconds of a countdown: a harder tick with a low knock under it and a short high ring. */
export function countBeat(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.32);
  addNoise(out, sr, 0, nz, 1, 0.003, new Biquad().bandpass(sr, 2500, 1.4), 0.0001);
  addPartial(out, sr, 0, 1174.7, 0.55, 0.07, 0, 0.0005);
  addPartial(out, sr, 0, 2349.3, 0.15, 0.04, 0, 0.0005);
  addSweep(out, sr, 0, 150, 70, 0.015, 0.8, 0.045, 0.0008);
  return normalize(fadeEdges(out, sr, 0.0002, 0.03));
}

// ---- Gold ----

/** Gold rush: a shower of coins pouring out, thick at first then thinning, over soft thumps. */
export function coinShower(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 1.9);
  const pings = 26;
  for (let k = 0; k < pings; k++) {
    const at = Math.pow(nz.unit(), 1.5) * 1.3;
    const s = Math.round(at * sr);
    const f = nz.range(3000, 5800);
    const a = nz.range(0.35, 1) * (1 - at / 1.8);
    addPartial(out, sr, s, f, a, nz.range(0.04, 0.09), nz.unit() * TAU, 0.0003);
    addPartial(out, sr, s, f * nz.range(1.38, 1.5), a * 0.55, nz.range(0.025, 0.05), nz.unit() * TAU, 0.0003);
    addNoise(out, sr, s, nz, a * 0.3, 0.0012, new Biquad().highpass(sr, 4000), 0.0001, 0.015);
  }
  for (let k = 0; k < 4; k++) addSweep(out, sr, Math.round(k * 0.22 * sr), 200, 110, 0.02, 0.22, 0.04, 0.001);
  addCrackle(out, sr, nz, 0, 1.2, 0.01, 0.4, 0.4, new Biquad().highpass(sr, 5000));
  return normalize(fadeEdges(out, sr, 0.0005, 0.12));
}
