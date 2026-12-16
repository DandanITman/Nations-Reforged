// Instrument voices for the synthesised score (docs/TECH.md section 28.3). Each nation plays its own
// set: Japan a koto, shakuhachi, sho-like drone, taiko and a small gong; Egypt an oud, ney, drone,
// doum, tek and riq; England a lute, recorder, hurdy-gurdy drone, tabor, snare and bell. Notes render
// sample by sample into a mono buffer, in slices, with all their state in a small scratch array.

import { fromKits } from '../../data/nations';
import type { NationId } from '../../data/nations';
import { midiHz } from './theory';

/** Sample rate of the score (low on purpose: soft instruments, small buffers). */
export const MUSIC_RATE = 22050;

export type Instrument = 'pluck' | 'bass' | 'flute' | 'drone' | 'pad' | 'drumLow' | 'drumMid' | 'drumHigh' | 'metal';

export interface Note {
  inst: Instrument;
  /** Start and length in seconds. */
  start: number;
  dur: number;
  midi: number;
  /** 0 to 1. */
  vel: number;
}

interface PluckVoice {
  /** Partial levels 1 to 4. */
  partials: readonly [number, number, number, number];
  /** Fundamental decay time (s); higher partials die faster. */
  decay: number;
  /** Start pitch offset in semitones, gliding to the note in a few ms (koto press, oud slide). */
  bend: number;
}

interface FluteVoice {
  breath: number;
  vibRate: number;
  /** Vibrato depth as a share of the frequency. */
  vibDepth: number;
  vibDelay: number;
  h2: number;
  h3: number;
}

interface SustainVoice {
  /** Harmonic levels from the fundamental up. */
  harmonics: readonly number[];
  /** Detune of the second voice in cents. */
  detune: number;
  attack: number;
  release: number;
}

interface DrumVoice {
  /** Membrane: start and end frequency (Hz), decay (s), click level. */
  lowF0: number;
  lowF1: number;
  lowDecay: number;
  click: number;
  midF0: number;
  midF1: number;
  midDecay: number;
  /** High drum: tone (Hz) and its decay, noise level and decay. */
  highTone: number;
  highToneDecay: number;
  highNoise: number;
  highNoiseDecay: number;
  /** Metal partial ratios and decay (gong, riq jingles, bell). */
  metalRatios: readonly number[];
  metalDecay: number;
}

export interface VoiceSet {
  pluck: PluckVoice;
  bass: PluckVoice;
  flute: FluteVoice;
  drone: SustainVoice;
  pad: SustainVoice;
  drum: DrumVoice;
}

export const VOICES: Record<NationId, VoiceSet> = fromKits<VoiceSet>({
  japan: {
    pluck: { partials: [1, 0.55, 0.42, 0.3], decay: 1.1, bend: -0.35 },
    bass: { partials: [1, 0.35, 0.12, 0.05], decay: 1.4, bend: 0 },
    flute: { breath: 0.32, vibRate: 5.4, vibDepth: 0.011, vibDelay: 0.3, h2: 0.18, h3: 0.06 },
    drone: { harmonics: [1, 0.3, 0.45, 0.12, 0.22], detune: 6, attack: 0.8, release: 0.8 },
    pad: { harmonics: [1, 0.5, 0.35, 0.25, 0.18, 0.1], detune: 9, attack: 1.2, release: 1.2 },
    drum: {
      lowF0: 120,
      lowF1: 52,
      lowDecay: 0.55,
      click: 0.35,
      midF0: 260,
      midF1: 170,
      midDecay: 0.16,
      highTone: 820,
      highToneDecay: 0.03,
      highNoise: 0.35,
      highNoiseDecay: 0.03,
      metalRatios: [1, 2.76, 5.4, 8.93],
      metalDecay: 0.5,
    },
  },
  egypt: {
    pluck: { partials: [1, 0.7, 0.4, 0.22], decay: 0.85, bend: 0.25 },
    bass: { partials: [1, 0.45, 0.18, 0.06], decay: 1.1, bend: 0 },
    flute: { breath: 0.48, vibRate: 4.6, vibDepth: 0.014, vibDelay: 0.22, h2: 0.12, h3: 0.08 },
    drone: { harmonics: [1, 0.55, 0.4, 0.3, 0.2, 0.12], detune: 5, attack: 0.7, release: 0.7 },
    pad: { harmonics: [1, 0.6, 0.45, 0.3, 0.2], detune: 8, attack: 1, release: 1 },
    drum: {
      lowF0: 140,
      lowF1: 70,
      lowDecay: 0.32,
      click: 0.25,
      midF0: 330,
      midF1: 240,
      midDecay: 0.1,
      highTone: 1150,
      highToneDecay: 0.018,
      highNoise: 0.55,
      highNoiseDecay: 0.025,
      metalRatios: [1, 1.52, 2.94, 4.1],
      metalDecay: 0.12,
    },
  },
  england: {
    pluck: { partials: [1, 0.36, 0.18, 0.08], decay: 1.4, bend: 0 },
    bass: { partials: [1, 0.3, 0.1, 0.04], decay: 1.6, bend: 0 },
    flute: { breath: 0.1, vibRate: 5.1, vibDepth: 0.006, vibDelay: 0.35, h2: 0.08, h3: 0.14 },
    drone: { harmonics: [1, 0.7, 0.5, 0.42, 0.3, 0.22, 0.14], detune: 4, attack: 0.6, release: 0.6 },
    pad: { harmonics: [1, 0.45, 0.3, 0.2, 0.12], detune: 7, attack: 1.1, release: 1.1 },
    drum: {
      lowF0: 110,
      lowF1: 62,
      lowDecay: 0.4,
      click: 0.2,
      midF0: 210,
      midF1: 150,
      midDecay: 0.18,
      highTone: 190,
      highToneDecay: 0.06,
      highNoise: 0.8,
      highNoiseDecay: 0.09,
      metalRatios: [1, 2.0, 2.4, 3.0, 4.2],
      metalDecay: 1.4,
    },
  },
  rome: {
    pluck: { partials: [1, 0.5, 0.3, 0.15], decay: 1.2, bend: 0 },
    bass: { partials: [1, 0.4, 0.15, 0.05], decay: 1.5, bend: 0 },
    flute: { breath: 0.22, vibRate: 4.8, vibDepth: 0.009, vibDelay: 0.3, h2: 0.22, h3: 0.12 },
    drone: { harmonics: [1, 0.6, 0.5, 0.35, 0.25, 0.15], detune: 5, attack: 0.7, release: 0.7 },
    pad: { harmonics: [1, 0.55, 0.4, 0.25, 0.15], detune: 8, attack: 1.1, release: 1.1 },
    drum: {
      lowF0: 115,
      lowF1: 55,
      lowDecay: 0.45,
      click: 0.3,
      midF0: 230,
      midF1: 160,
      midDecay: 0.14,
      highTone: 600,
      highToneDecay: 0.04,
      highNoise: 0.5,
      highNoiseDecay: 0.05,
      metalRatios: [1, 2.4, 3.9, 5.6],
      metalDecay: 0.9,
    },
  },
});

/** Base level per instrument (the mix). */
const LEVEL: Record<Instrument, number> = {
  pluck: 0.34,
  bass: 0.36,
  flute: 0.26,
  drone: 0.11,
  pad: 0.075,
  drumLow: 0.62,
  drumMid: 0.38,
  drumHigh: 0.26,
  metal: 0.13,
};

// ---- Oscillators and noise ----

const SIN_N = 2048;
const SIN = new Float32Array(SIN_N + 1);
for (let i = 0; i <= SIN_N; i++) SIN[i] = Math.sin((i / SIN_N) * Math.PI * 2);

/** Sine of a phase in cycles, 0 <= ph < 1. */
function sinT(ph: number): number {
  const x = ph * SIN_N;
  const i = x | 0;
  const a = SIN[i]!;
  return a + (SIN[i + 1]! - a) * (x - i);
}

/** Seeded white noise (xorshift32) in -1..1. */
export class Noise {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 0x9e3779b9;
  }
  next(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return (this.s / 4294967296) * 2 - 1;
  }
}

/** Samples a note writes, counted from its start (plucks and drums ring past `dur`). */
export function noteLength(n: Note, set: VoiceSet): number {
  const sr = MUSIC_RATE;
  switch (n.inst) {
    case 'pluck':
      return Math.ceil(Math.min(4, Math.max(n.dur, 3 * set.pluck.decay)) * sr);
    case 'bass':
      return Math.ceil(Math.min(4, Math.max(n.dur, 2.5 * set.bass.decay)) * sr);
    case 'flute':
      return Math.ceil((n.dur + 0.14) * sr);
    case 'drone':
    case 'pad':
      return Math.ceil(n.dur * sr);
    case 'drumLow':
      return Math.ceil(set.drum.lowDecay * 5 * sr);
    case 'drumMid':
      return Math.ceil(set.drum.midDecay * 5 * sr);
    case 'drumHigh':
      return Math.ceil(Math.max(set.drum.highNoiseDecay, set.drum.highToneDecay) * 6 * sr);
    case 'metal':
      return Math.ceil(set.drum.metalDecay * 5 * sr);
  }
}

/** Scratch slots a voice keeps between slices. */
export const VOICE_STATE = 24;

/**
 * Render samples [from, to) of note `n` (counted from its start) into `out` at `at + i`, wrapped by
 * `wrap` (the loop length; 0 for no wrap: samples past the end are dropped). `st` holds the voice
 * state: zero it before the first slice of a note.
 */
export function renderNote(
  out: Float32Array,
  wrap: number,
  at: number,
  n: Note,
  set: VoiceSet,
  from: number,
  to: number,
  st: Float64Array,
  noise: Noise,
): void {
  const len = noteLength(n, set);
  const end = Math.min(to, len);
  if (end <= from) return;
  const amp = LEVEL[n.inst] * n.vel;
  const f = midiHz(n.midi);
  const sr = MUSIC_RATE;
  const total = out.length;
  // Fade the last 25 ms of every note so nothing clicks.
  const fadeFrom = len - Math.ceil(0.025 * sr);
  let w = at + from;
  if (wrap > 0) w %= wrap;
  const put = (i: number, v: number): void => {
    const g = i >= fadeFrom ? (len - i) / (len - fadeFrom) : 1;
    if (w < total) out[w] = out[w]! + v * g;
    w++;
    if (wrap > 0 && w >= wrap) w = 0;
  };

  switch (n.inst) {
    case 'pluck':
    case 'bass': {
      // State: 0-3 partial phases, 4-7 partial levels (decaying).
      const v = n.inst === 'pluck' ? set.pluck : set.bass;
      if (from === 0) {
        for (let k = 0; k < 4; k++) {
          st[k] = 0;
          st[4 + k] = v.partials[k]!;
        }
      }
      const m0 = Math.exp(-1 / (v.decay * sr));
      const m1 = Math.exp(-1.9 / (v.decay * sr));
      const m2 = Math.exp(-2.8 / (v.decay * sr));
      const m3 = Math.exp(-3.7 / (v.decay * sr));
      const attack = 0.004 * sr;
      const bendEnd = v.bend !== 0 ? Math.ceil(0.2 * sr) : 0;
      for (let i = from; i < end; i++) {
        const bend = i < bendEnd ? Math.pow(2, (v.bend * Math.exp(-i / (0.03 * sr))) / 12) : 1;
        const df = (f * bend) / sr;
        let s = 0;
        for (let k = 0; k < 4; k++) {
          let ph = st[k]! + df * (k + 1);
          if (ph >= 1) ph -= Math.floor(ph);
          st[k] = ph;
          s += st[4 + k]! * sinT(ph);
        }
        st[4] = st[4]! * m0;
        st[5] = st[5]! * m1;
        st[6] = st[6]! * m2;
        st[7] = st[7]! * m3;
        const env = i < attack ? i / attack : 1;
        put(i, s * env * amp);
      }
      return;
    }
    case 'flute': {
      // State: 0 phase, 1 breath filter, 2 breath burst envelope, 3 attack envelope (falls to 0).
      const v = set.flute;
      if (from === 0) {
        st[2] = 1;
        st[3] = 1;
      }
      const mBurst = Math.exp(-1 / (0.08 * sr));
      const mAtt = Math.exp(-1 / (0.05 * sr));
      const rel = 0.12 * sr;
      const durS = n.dur * sr;
      const vibStart = v.vibDelay * sr;
      const vibRamp = 0.35 * sr;
      const vibStep = v.vibRate / sr;
      for (let i = from; i < end; i++) {
        const vibIn = i <= vibStart ? 0 : Math.min(1, (i - vibStart) / vibRamp);
        let vibPh = i * vibStep;
        vibPh -= Math.floor(vibPh);
        const fi = vibIn > 0 ? f * (1 + v.vibDepth * vibIn * sinT(vibPh)) : f;
        let ph = st[0]! + fi / sr;
        if (ph >= 1) ph -= Math.floor(ph);
        st[0] = ph;
        let ph2 = ph * 2;
        ph2 -= Math.floor(ph2);
        let ph3 = ph * 3;
        ph3 -= Math.floor(ph3);
        const tone = sinT(ph) + v.h2 * sinT(ph2) + v.h3 * sinT(ph3);
        const lp = st[1]! + 0.28 * (noise.next() - st[1]!);
        st[1] = lp;
        const breath = v.breath * lp * (1 + 2.2 * st[2]!);
        const att = 1 - st[3]!;
        st[2] = st[2]! * mBurst;
        st[3] = st[3]! * mAtt;
        const release = i > durS ? Math.max(0, 1 - (i - durS) / rel) : 1;
        put(i, (tone + breath) * att * release * amp);
      }
      return;
    }
    case 'drone':
    case 'pad': {
      // State: 0 and 1 the two voices' phases.
      const v = n.inst === 'drone' ? set.drone : set.pad;
      const h = v.harmonics;
      const hn = h.length;
      const d0 = f / sr;
      const d1 = (f * Math.pow(2, v.detune / 1200)) / sr;
      const att = v.attack * sr;
      const rel = v.release * sr;
      for (let i = from; i < end; i++) {
        let a = st[0]! + d0;
        if (a >= 1) a -= 1;
        st[0] = a;
        let b = st[1]! + d1;
        if (b >= 1) b -= 1;
        st[1] = b;
        let s = 0;
        for (let k = 0; k < hn; k++) {
          let pa = a * (k + 1);
          pa -= Math.floor(pa);
          let pb = b * (k + 1);
          pb -= Math.floor(pb);
          s += h[k]! * (sinT(pa) + sinT(pb));
        }
        const up = i < att ? i / att : 1;
        const down = i > len - rel ? Math.max(0, (len - i) / rel) : 1;
        const e = up * down;
        put(i, s * 0.5 * e * e * (3 - 2 * e) * amp);
      }
      return;
    }
    case 'drumLow':
    case 'drumMid': {
      // State: 0 phase, 1 click filter, 2 pitch drop, 3 body envelope, 4 click envelope.
      const d = set.drum;
      const low = n.inst === 'drumLow';
      const f0 = low ? d.lowF0 : d.midF0;
      const f1 = low ? d.lowF1 : d.midF1;
      const decay = low ? d.lowDecay : d.midDecay;
      if (from === 0) {
        st[2] = 1;
        st[3] = 1;
        st[4] = 1;
      }
      const mPitch = Math.exp(-1 / (0.035 * sr));
      const mBody = Math.exp(-1 / (decay * sr));
      const mClick = Math.exp(-1 / (0.008 * sr));
      for (let i = from; i < end; i++) {
        const fi = f1 + (f0 - f1) * st[2]!;
        let ph = st[0]! + fi / sr;
        if (ph >= 1) ph -= 1;
        st[0] = ph;
        const lp = st[1]! + 0.35 * (noise.next() - st[1]!);
        st[1] = lp;
        const v = sinT(ph) * st[3]! + d.click * lp * st[4]!;
        st[2] = st[2]! * mPitch;
        st[3] = st[3]! * mBody;
        st[4] = st[4]! * mClick;
        put(i, v * amp);
      }
      return;
    }
    case 'drumHigh': {
      // State: 0 phase, 1 noise filter, 2 tone envelope, 3 noise envelope.
      const d = set.drum;
      if (from === 0) {
        st[2] = 1;
        st[3] = 1;
      }
      const mTone = Math.exp(-1 / (d.highToneDecay * sr));
      const mNoise = Math.exp(-1 / (d.highNoiseDecay * sr));
      const dph = d.highTone / sr;
      for (let i = from; i < end; i++) {
        let ph = st[0]! + dph;
        if (ph >= 1) ph -= 1;
        st[0] = ph;
        const x = noise.next();
        const lp = st[1]! + 0.5 * (x - st[1]!);
        st[1] = lp;
        const v = 0.6 * sinT(ph) * st[2]! + d.highNoise * (x - lp) * st[3]!;
        st[2] = st[2]! * mTone;
        st[3] = st[3]! * mNoise;
        put(i, v * amp);
      }
      return;
    }
    case 'metal': {
      // State: 0-7 partial phases, 8-15 partial envelopes, 16-23 their decay per sample.
      const d = set.drum;
      const r = d.metalRatios;
      // Partials at or above 0.45 x the sample rate are left out (no aliasing).
      let rn = 0;
      while (rn < Math.min(8, r.length) && f * r[rn]! < 0.45 * sr) rn++;
      if (from === 0) for (let k = 0; k < rn; k++) st[8 + k] = 1 / (1 + 0.5 * k);
      // Slots 16-23: per-sample decay of each partial (worked out once per slice).
      for (let k = 0; k < rn; k++) st[16 + k] = Math.exp(-(1 + 0.6 * k) / (d.metalDecay * sr));
      const attack = 0.002 * sr;
      for (let i = from; i < end; i++) {
        let s = 0;
        for (let k = 0; k < rn; k++) {
          let ph = st[k]! + (f * r[k]!) / sr;
          if (ph >= 1) ph -= Math.floor(ph);
          st[k] = ph;
          s += sinT(ph) * st[8 + k]!;
        }
        for (let k = 0; k < rn; k++) st[8 + k] = st[8 + k]! * st[16 + k]!;
        put(i, s * amp * (i < attack ? i / attack : 1));
      }
      return;
    }
  }
}
