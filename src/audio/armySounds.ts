// Army, general, field work and alarm sounds (docs/TECH.md section 24.7), synthesised from scratch like
// the rest: each renders one variant into a sample array for a seed. sounds.ts lists them. The town
// bell peals once when rung and gives an all clear when released (no loop).
// Pure TypeScript.

import {
  addBrass,
  addCrackle,
  addNoise,
  addPartial,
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

/** Amplitude of a held note at `tn` s into it: an attack ramp of `atk` s and a release of `rel` s at the end. */
function noteEnv(tn: number, dur: number, atk: number, rel: number): number {
  if (tn < 0 || tn > dur) return 0;
  return Math.min(1, tn / atk) * Math.min(1, (dur - tn) / rel);
}

// ---- Alarms ----

/** Under attack: three urgent blasts, the last one held, on two horns a fifth apart. */
const ATTACK_CALL: Note[] = [
  { at: 0, dur: 0.2, f: 196 },
  { at: 0.27, dur: 0.2, f: 196 },
  { at: 0.54, dur: 1.15, f: 220 },
];

/** The attack horn: three short, hard blasts that rise on the last, held note, with breath noise. */
export function attackHorn(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 1.95);
  for (let v = 0; v < 2; v++) {
    const ratio = v === 0 ? 1 : 1.5;
    const level = v === 0 ? 1 : 0.55;
    addBrass(out, sr, 7, (t: number, p: BrassPoint) => {
      p.a = 0;
      for (const n of ATTACK_CALL) {
        const tn = t - n.at;
        if (tn < 0 || tn > n.dur) continue;
        const held = n.dur > 0.5;
        // Each blast scoops up into its pitch; the held one swells and wavers a little.
        const vib = held ? 1 + 0.007 * Math.sin(TAU * 5 * tn) * Math.min(1, Math.max(0, (tn - 0.2) / 0.3)) : 1;
        p.f = n.f * ratio * (1 - 0.06 * Math.exp(-tn / 0.03)) * vib;
        p.a = noteEnv(tn, n.dur, 0.018, held ? 0.3 : 0.04) * level * (held ? 0.9 + 0.1 * Math.min(1, tn / 0.5) : 0.95);
        p.bright = 0.4 + 0.18 * Math.min(1, tn / 0.05);
        return;
      }
    });
  }
  addNoise(out, sr, 0, nz, 0.03, 1.4, new Biquad().bandpass(sr, 1100, 0.7), 0.02, 1.8);
  return normalize(fadeEdges(out, sr, 0.001, 0.12));
}

/** Church bell partials: hum, prime, tierce, quint, nominal and the upper ring (ratios to the strike note). */
const TOLL_RATIO = [0.5, 1, 1.2, 1.5, 2, 2.5, 2.67, 3, 4.07];
const TOLL_AMP = [0.55, 0.7, 0.5, 0.3, 1, 0.35, 0.28, 0.22, 0.14];
const TOLL_TAU = [2.6, 1.9, 1.5, 1.1, 1.2, 0.7, 0.6, 0.5, 0.35];

/** Add one strike of a bronze bell at sample `start`: its partials, a slow beating pair on the low ones and the clapper's knock. */
function addBell(out: Float32Array, sr: number, nz: Noise, start: number, f0: number, amp: number, decay: number): void {
  for (let k = 0; k < TOLL_RATIO.length; k++) {
    const f = f0 * TOLL_RATIO[k]! * nz.range(0.997, 1.003);
    const a = TOLL_AMP[k]! * amp;
    const tau = TOLL_TAU[k]! * decay;
    addPartial(out, sr, start, f, a, tau, nz.unit() * TAU, 0.002);
    // Bells are not round: each low mode splits into a slowly beating pair.
    if (k < 3) addPartial(out, sr, start, f + nz.range(0.8, 2.2), a * 0.45, tau, nz.unit() * TAU, 0.002);
  }
  addNoise(out, sr, start, nz, amp * 0.35, 0.006, new Biquad().bandpass(sr, f0 * 6, 1.2), 0.0003, 0.05);
}

/** A single toll of a big bronze bell (another player's town bell heard ringing). */
export function bellToll(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 4.6);
  addBell(out, sr, nz, 0, nz.range(226, 240), 1, 1);
  return normalize(fadeEdges(out, sr, 0.001, 0.6));
}

/** Own bell rung: three quick strokes of the two alarm bells (F4, D4, F4), the last left to ring out. */
const RING_STROKES = [
  { at: 0, f: 349.2, amp: 1, decay: 0.42 },
  { at: 0.38, f: 293.7, amp: 0.85, decay: 0.42 },
  { at: 0.76, f: 349.2, amp: 0.95, decay: 0.8 },
];

/** The town bell rung: a short alarm peal, ding dong ding, that rings out once (it never loops). */
export function bellRing(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 3.8);
  for (const s of RING_STROKES) addBell(out, sr, nz, Math.round(s.at * sr), s.f * nz.range(0.998, 1.002), s.amp, s.decay);
  return normalize(fadeEdges(out, sr, 0.001, 0.6));
}

/** Own bell released: two soft strokes falling D4 to A3, slower than the alarm, muffled: the all clear. */
const RELEASE_STROKES = [
  { at: 0, f: 293.7, amp: 0.7, decay: 0.6 },
  { at: 0.62, f: 220, amp: 1, decay: 0.9 },
];
/** Low pass (Hz) that takes the clang off the release strokes. */
const RELEASE_LP = 1500;

/** The town bell released: two gentle falling strokes, darker and slower than the ring, that settle away. */
export function bellRelease(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 3.4);
  for (const s of RELEASE_STROKES) addBell(out, sr, nz, Math.round(s.at * sr), s.f * nz.range(0.998, 1.002), s.amp, s.decay);
  const lp = new Biquad().lowpass(sr, RELEASE_LP);
  for (let i = 0; i < out.length; i++) out[i] = lp.run(out[i]!);
  return normalize(fadeEdges(out, sr, 0.001, 0.5));
}

// ---- Generals ----

/** Rally: two brass stabs (G major, then C major held), each with the men's shout. */
const RALLY_STABS = [
  { at: 0, dur: 0.24, chord: [196, 246.9, 293.7], shout: 1 },
  { at: 0.34, dur: 0.75, chord: [261.6, 329.6, 392], shout: 0.8 },
];
/** Vowel formants of a shouted "hah" (Hz) and their bandwidth Q. */
const SHOUT_F1 = 760;
const SHOUT_F2 = 1220;

/** Rally: a punchy brass chord stab, then a held one, over a short shout of the men around the general. */
export function rallyCall(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 1.45);
  for (const stab of RALLY_STABS) {
    for (let v = 0; v < stab.chord.length; v++) {
      const f0 = stab.chord[v]! * (1 + (v - 1) * 0.002);
      const held = stab.dur > 0.5;
      addBrass(out, sr, 6, (t: number, p: BrassPoint) => {
        const tn = t - stab.at;
        p.f = f0 * (1 - 0.05 * Math.exp(-Math.max(0, tn) / 0.02));
        if (tn < 0 || tn > stab.dur) {
          p.a = 0;
          return;
        }
        // Sforzando: hit hard, drop back, hold.
        const punch = 0.55 + 0.45 * Math.exp(-tn / 0.08);
        p.a = noteEnv(tn, stab.dur, 0.012, held ? 0.25 : 0.05) * punch * (v === 0 ? 0.9 : 0.6);
        p.bright = 0.36 + 0.24 * Math.exp(-tn / 0.1);
      });
    }
    // The shout: a few rough voices (buzzes near 130 Hz) through the vowel formants, falling as it ends.
    const s0 = Math.round(stab.at * sr);
    const len = Math.min(out.length - s0, Math.round((stab.dur + 0.15) * sr));
    const f1 = new Biquad().bandpass(sr, SHOUT_F1 * nz.range(0.95, 1.05), 2.2);
    const f2 = new Biquad().bandpass(sr, SHOUT_F2 * nz.range(0.95, 1.05), 2.6);
    const ph = [nz.unit(), nz.unit(), nz.unit(), nz.unit()];
    const pitch = [nz.range(115, 125), nz.range(128, 138), nz.range(142, 152), nz.range(160, 170)];
    for (let j = 0; j < len; j++) {
      const t = j / sr;
      const fall = 1 - 0.12 * Math.min(1, t / (stab.dur + 0.15));
      let buzz = 0;
      for (let k = 0; k < 4; k++) {
        ph[k] = ph[k]! + (pitch[k]! * fall * (1 + 0.02 * nz.white())) / sr;
        if (ph[k]! >= 1) ph[k] = ph[k]! - 1;
        buzz += 2 * ph[k]! - 1;
      }
      const src = buzz * 0.25 + nz.white() * 0.35;
      const env = Math.min(1, t / 0.015) * Math.exp(-t / (stab.dur * 0.6 + 0.05)) * stab.shout;
      out[s0 + j] = out[s0 + j]! + (f1.run(src) * 1.4 + f2.run(src)) * env * 1.6;
    }
  }
  return normalize(fadeEdges(out, sr, 0.001, 0.1));
}

/** Inspire's chord: C4, E4, G4 and C5 swelling in together, each with a few soft harmonics. */
const INSPIRE_CHORD = [261.6, 329.6, 392, 523.3];
const INSPIRE_HARM = [1, 0.35, 0.15];

/** Inspire: a warm chord that swells up and glows away, with a shimmer of high bells over it. */
export function inspire(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.6);
  for (let v = 0; v < INSPIRE_CHORD.length; v++) {
    const f = INSPIRE_CHORD[v]! * (1 + (v - 1.5) * 0.0012);
    for (let h = 0; h < INSPIRE_HARM.length; h++) {
      const a = (INSPIRE_HARM[h]! * (v === 3 ? 0.6 : 1)) / (1 + v * 0.15);
      addPartial(out, sr, Math.round(v * 0.06 * sr), f * (h + 1), a, 0.75 / (1 + h * 0.5), nz.unit() * TAU, 0.45);
      // A gently beating twin: the chord breathes.
      addPartial(out, sr, Math.round(v * 0.06 * sr), f * (h + 1) + nz.range(0.6, 1.4), a * 0.5, 0.7 / (1 + h * 0.5), nz.unit() * TAU, 0.5);
    }
  }
  for (let k = 0; k < 9; k++) {
    const at = 0.25 + k * 0.11 + nz.range(-0.03, 0.03);
    addPartial(out, sr, Math.round(at * sr), nz.range(1800, 3600), nz.range(0.05, 0.11), nz.range(0.25, 0.5), nz.unit() * TAU, 0.004);
  }
  return normalize(fadeEdges(out, sr, 0.001, 0.25));
}

/** Forced March: a field drum's quick cadence, "rat-a-tat, tat, tat", and a bass drum stroke. */
const MARCH_HITS = [
  { at: 0, a: 0.55 },
  { at: 0.07, a: 0.6 },
  { at: 0.14, a: 1 },
  { at: 0.42, a: 0.8 },
  { at: 0.7, a: 1 },
];

/** Forced March: a snare cadence over a bass drum, the march quickening. */
export function forcedMarch(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 1.5);
  for (const h of MARCH_HITS) {
    const s = Math.round(h.at * sr);
    // Snare: the skin, then the rattle of the wires.
    addSweep(out, sr, s, 240, 170, 0.01, h.a * 0.5, 0.04, 0.0005);
    addNoise(out, sr, s, nz, h.a, 0.032, new Biquad().bandpass(sr, nz.range(2000, 2600), 0.9), 0.0004, 0.2);
    addNoise(out, sr, s, nz, h.a * 0.5, 0.008, new Biquad().highpass(sr, 4500), 0.0002, 0.05);
  }
  addSweep(out, sr, 0, 110, 52, 0.03, 0.8, 0.14, 0.002);
  addSweep(out, sr, Math.round(0.7 * sr), 110, 52, 0.03, 0.9, 0.22, 0.002);
  return normalize(fadeEdges(out, sr, 0.0005, 0.08));
}

/** A general falls: a slow, dark horn, F3 then down to D3 held, over a muffled drum. */
const LAMENT_LINE: Note[] = [
  { at: 0.05, dur: 0.95, f: 174.6 },
  { at: 1.05, dur: 2.0, f: 146.8 },
];

/** The general's death: a sombre low horn falling a minor third, a fifth below it, and a muffled drum stroke. */
export function lament(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 3.3);
  for (let v = 0; v < 2; v++) {
    const ratio = v === 0 ? 1 : 2 / 3;
    addBrass(out, sr, 6, (t: number, p: BrassPoint) => {
      p.a = 0;
      for (const n of LAMENT_LINE) {
        const tn = t - n.at;
        if (tn < 0 || tn > n.dur) continue;
        const last = n.dur > 1.5;
        const sag = last ? 1 - 0.015 * Math.max(0, (tn - 1.2) / 0.8) : 1;
        p.f = n.f * ratio * (1 - 0.025 * Math.exp(-tn / 0.05)) * sag;
        p.a = noteEnv(tn, n.dur, 0.12, last ? 0.9 : 0.12) * (v === 0 ? 0.9 : 0.4);
        p.bright = 0.26;
        return;
      }
    });
  }
  addSweep(out, sr, 0, 85, 40, 0.06, 0.7, 0.45, 0.004);
  addNoise(out, sr, 0, nz, 0.25, 0.05, new Biquad().lowpass(sr, 500), 0.002, 0.3);
  return normalize(fadeEdges(out, sr, 0.001, 0.25));
}

// ---- Field works and engineers ----

/** A spade into earth: a gritty scrape, the dull crunch of the soil and a trickle of grit off the blade. */
export function dig(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.55);
  // The scrape rises in pitch as the blade goes in.
  const ns = Math.round(nz.range(0.08, 0.12) * sr);
  const bp = new Biquad();
  for (let i = 0; i < ns; i++) {
    if (i % 32 === 0) bp.bandpass(sr, 900 + 1500 * (i / ns), 1.1);
    const env = Math.sin((Math.PI * i) / ns);
    out[i] = out[i]! + bp.run(nz.white()) * env * 0.7;
  }
  addNoise(out, sr, ns, nz, 1, 0.035, new Biquad().lowpass(sr, nz.range(500, 750), 0.8), 0.001, 0.25);
  addSweep(out, sr, ns, nz.range(100, 125), 55, 0.02, 0.7, 0.05, 0.001);
  addCrackle(out, sr, nz, ns + Math.round(0.03 * sr), 0.3, 0.012, 0.08, 0.55, new Biquad().bandpass(sr, 2400, 1.3));
  return normalize(fadeEdges(out, sr));
}

const SPLIT_MODE = [1, 1.71, 2.63, 3.9];
const SPLIT_AMP = [1, 0.6, 0.4, 0.25];

/** Field works breaking: timber cracks with a sharp snap, splinters crackle away and the frame thumps down. */
export function splinter(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 1.1);
  addNoise(out, sr, 0, nz, 1.3, 0.004, new Biquad().highpass(sr, 1600), 0.0001);
  const f0 = nz.range(190, 260);
  for (let k = 0; k < SPLIT_MODE.length; k++) {
    addPartial(out, sr, 0, f0 * SPLIT_MODE[k]! * nz.range(0.95, 1.05), SPLIT_AMP[k]!, 0.06 / (1 + k * 0.4), nz.unit() * TAU, 0.0005);
  }
  addCrackle(out, sr, nz, Math.round(0.01 * sr), 0.7, 0.05, 0.16, 1.1, new Biquad().bandpass(sr, nz.range(1500, 2200), 1));
  const thump = Math.round(nz.range(0.18, 0.26) * sr);
  addSweep(out, sr, thump, 120, 50, 0.03, 0.8, 0.09, 0.001);
  addNoise(out, sr, thump, nz, 0.5, 0.05, new Biquad().lowpass(sr, 700), 0.001, 0.3);
  return normalize(fadeEdges(out, sr, 0.0002, 0.08));
}

/** Disarming a trap: the catch clicks three times, a spring lets go and the trap settles with a soft clunk. */
export function disarm(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.65);
  const clicks = [0, nz.range(0.1, 0.13), nz.range(0.19, 0.23)];
  for (let k = 0; k < clicks.length; k++) {
    const s = Math.round(clicks[k]! * sr);
    const a = k === 2 ? 1 : 0.7;
    addNoise(out, sr, s, nz, a, 0.0012, new Biquad().highpass(sr, 3000), 0.0001, 0.01);
    addPartial(out, sr, s, nz.range(2600, 3400), a * 0.5, 0.012, nz.unit() * TAU, 0.0002);
    addPartial(out, sr, s, nz.range(4800, 5600), a * 0.3, 0.008, nz.unit() * TAU, 0.0002);
  }
  // The spring: a short metallic twang that wobbles down.
  const sp = Math.round(0.3 * sr);
  addSweep(out, sr, sp, 900, 620, 0.05, 0.25, 0.08, 0.001);
  const clunk = Math.round(0.4 * sr);
  addSweep(out, sr, clunk, 170, 85, 0.02, 0.7, 0.05, 0.001);
  addNoise(out, sr, clunk, nz, 0.4, 0.02, new Biquad().lowpass(sr, 900), 0.0005, 0.12);
  return normalize(fadeEdges(out, sr, 0.0002, 0.05));
}
