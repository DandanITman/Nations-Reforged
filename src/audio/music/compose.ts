// The score's notes (docs/TECH.md section 28.3): per nation, era and layer an 8-bar loop on the nation's
// progression, and the victory and defeat cues. Every layer of an era shares tempo, length and harmony,
// so the layers play in step and cross fade cleanly. Deterministic from a seed per loop.

import { fromKits } from '../../data/nations';
import type { NationId } from '../../data/nations';
import {
  BEATS_PER_BAR,
  LAYERS,
  LOOP_BARS,
  LOOP_BEATS,
  PROGRESSION,
  scaleFor,
  stepMidi,
  tempoFor,
  type MusicCue,
  type MusicLayer,
} from './theory';
import type { Instrument, Note } from './voices';

export interface Score {
  notes: Note[];
  /** Length in seconds (a loop's period, or a cue's length with its tail). */
  seconds: number;
  /** A loop wraps its tails to the start; a cue cuts them. */
  loop: boolean;
  /** Loudness (RMS) the rendered buffer is levelled to. */
  targetRms: number;
}

const NATION_INDEX: Record<NationId, number> = fromKits<number>({ japan: 0, egypt: 1, england: 2, rome: 3 });

/** Loudness per layer: calm stays well under the effects, battle a little louder. */
export const LAYER_RMS: Record<MusicLayer, number> = { calm: 0.075, tension: 0.09, battle: 0.115 };
const CUE_RMS = 0.11;

/** mulberry32 in 0..1. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed of one loop or cue. */
export const scoreSeed = (nation: NationId, era: number, part: number): number =>
  (Math.imul(NATION_INDEX[nation] + 1, 0x9e3779b1) ^ Math.imul(era, 0x85ebca6b) ^ Math.imul(part + 7, 0xc2b2ae35)) >>> 0;

/** A rhythm cell: [beat in the bar, length in beats]. */
type Cell = readonly [number, number];

const CALM_RHYTHMS: readonly (readonly Cell[])[] = [
  [[0, 2], [2, 2]],
  [[0, 3], [3, 1]],
  [[0, 1.5], [1.5, 0.5], [2, 2]],
  [[0, 4]],
];
const TENSION_RHYTHMS: readonly (readonly Cell[])[] = [
  [[0, 4]],
  [[0, 2], [2, 2]],
  [[0, 3], [3, 1]],
];
const BATTLE_RHYTHMS: readonly (readonly Cell[])[] = [
  [[0, 1], [1, 0.5], [1.5, 0.5], [2, 1], [3, 1]],
  [[0, 0.5], [0.5, 0.5], [1, 1], [2, 0.5], [2.5, 0.5], [3, 1]],
  [[0, 1.5], [1.5, 0.5], [2, 2]],
  [[0, 1], [1, 1], [2, 0.5], [2.5, 0.5], [3, 1]],
];

/** One note of a motif: rhythm cell plus a step offset from the bar's chord root. */
interface MotifNote {
  bar: number;
  beat: number;
  len: number;
  offset: number;
}

class Writer {
  readonly notes: Note[] = [];
  readonly spb: number;
  readonly n: number;

  constructor(
    readonly nation: NationId,
    readonly era: number,
  ) {
    this.spb = 60 / tempoFor(era);
    this.n = scaleFor(nation, era).length;
  }

  add(inst: Instrument, beat: number, beats: number, midi: number, vel: number): void {
    this.notes.push({ inst, start: beat * this.spb, dur: beats * this.spb, midi, vel });
  }

  /** MIDI of scale step `step` in `oct` octaves from the root. */
  m(step: number, oct: number): number {
    return stepMidi(this.nation, this.era, step, oct);
  }

  /** Chord root step of bar `bar` (0 to 7). */
  root(bar: number): number {
    return PROGRESSION[this.nation][bar % LOOP_BARS]!;
  }

  /** Nearest chord tone (root, +2 or +4 steps, any octave) of bar `bar` to `step`. */
  snap(bar: number, step: number): number {
    const r = this.root(bar);
    let best = r;
    for (let o = -2; o <= 2; o++) {
      for (const t of [0, 2, 4]) {
        const c = r + t + o * this.n;
        if (Math.abs(c - step) < Math.abs(best - step)) best = c;
      }
    }
    return best;
  }

  /** A 2-bar motif from the rhythm cells, as offsets from each bar's chord root. */
  motif(rand: () => number, rhythms: readonly (readonly Cell[])[], span: number, leap: number): MotifNote[] {
    const out: MotifNote[] = [];
    let step = 2;
    for (let bar = 0; bar < 2; bar++) {
      const cells = rhythms[Math.floor(rand() * rhythms.length)]!;
      for (const [beat, len] of cells) {
        if (beat % 2 === 0) {
          // Strong beats sit on chord tones.
          const tones = [0, 2, 4, this.n];
          step = tones.reduce((a, b) => (Math.abs(b - step) < Math.abs(a - step) ? b : a), tones[0]!);
        } else {
          const r = rand();
          step += r < 0.3 ? -1 : r < 0.6 ? 1 : r < 0.75 ? -leap : r < 0.9 ? leap : 0;
        }
        step = Math.max(-1, Math.min(span, step));
        out.push({ bar, beat, len, offset: step });
      }
    }
    return out;
  }

  /** Play a motif from bar `bar`, each note on its own bar's chord; `end` resolves the last note to the root. */
  play(inst: Instrument, motif: readonly MotifNote[], bar: number, oct: number, vel: number, end: boolean): void {
    for (let i = 0; i < motif.length; i++) {
      const mn = motif[i]!;
      const b = bar + mn.bar;
      let step = this.root(b) + mn.offset;
      if (mn.beat % 2 === 0) step = this.snap(b, step);
      if (end && i === motif.length - 1) step = this.snap(b, 0);
      const accent = mn.beat === 0 ? 1 : mn.beat % 1 === 0 ? 0.88 : 0.76;
      this.add(inst, b * BEATS_PER_BAR + mn.beat, mn.len * 0.94, this.m(step, oct), vel * accent);
    }
  }

  /** Drone on the tonic for the whole loop, one overlapping note per bar (no dip at bar lines). */
  tonicDrone(oct: number, vel: number): void {
    for (let bar = 0; bar < LOOP_BARS; bar++) this.add('drone', bar * BEATS_PER_BAR, BEATS_PER_BAR + 1, this.m(0, oct), vel);
  }

  /** Each bar's chord root as a softer drone (bars on the tonic are skipped: the tonic drone has them). */
  rootDrone(oct: number, vel: number): void {
    for (let bar = 0; bar < LOOP_BARS; bar++) {
      const r = this.root(bar);
      if (r !== 0) this.add('drone', bar * BEATS_PER_BAR, BEATS_PER_BAR + 1, this.m(r, oct), vel);
    }
  }

  /** The bar's chord (root, +2, +4 steps) held as a pad. */
  pads(oct: number, vel: number, cluster = false): void {
    for (let bar = 0; bar < LOOP_BARS; bar++) {
      const r = this.root(bar);
      const tones = cluster ? [0, 1, 4] : [0, 2, 4];
      for (const t of tones) this.add('pad', bar * BEATS_PER_BAR, BEATS_PER_BAR + 1.2, this.m(r + t, oct), vel);
    }
  }
}

function calm(w: Writer, rand: () => number): void {
  const era = w.era;
  w.tonicDrone(-2, 0.75);
  w.rootDrone(-1, 0.32);
  // Plucked chord tones: sparse in era 1, broken eighths later.
  const pattern: readonly Cell[] =
    era === 1 ? [[0, 1.5], [1.5, 1.5], [3, 1]] : era === 2 ? [[0, 1], [1, 0.5], [1.5, 1], [2.5, 0.5], [3, 1]] : [[0, 0.5], [0.5, 0.5], [1, 0.5], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 0.5], [3.5, 0.5]];
  const shape = [0, 2, 4, 2 + w.n, 4, 2, 0, 2];
  for (let bar = 0; bar < LOOP_BARS; bar++) {
    const r = w.root(bar);
    pattern.forEach(([beat, len], i) => {
      const vel = (beat === 0 ? 0.62 : 0.42) * (era === 3 ? 0.8 : 1);
      w.add('pluck', bar * BEATS_PER_BAR + beat, len, w.m(r + shape[i % shape.length]!, -1), vel);
    });
  }
  // The flute: one phrase in era 1, two from era 2.
  const motif = w.motif(rand, CALM_RHYTHMS, w.n + 2, 2);
  w.play('flute', motif, 4, 0, 0.55, true);
  if (era >= 2) w.play('flute', w.motif(rand, CALM_RHYTHMS, w.n + 2, 2), 0, 0, 0.5, false);
  if (era >= 2) {
    w.add('drumLow', 0, 1, 36, 0.22);
    w.add('drumLow', 4 * BEATS_PER_BAR, 1, 36, 0.22);
  }
  if (era === 3) w.pads(-1, 0.5);
}

function tension(w: Writer, rand: () => number): void {
  const era = w.era;
  w.tonicDrone(-2, 0.85);
  w.rootDrone(-1, 0.3);
  // A low ostinato: quarters in era 1, eighths later.
  const step = era === 1 ? 1 : 0.5;
  for (let bar = 0; bar < LOOP_BARS; bar++) {
    const r = w.root(bar);
    const figure = [r, r, r + 2, r, r + 1, r, r + 2, r - 1];
    let i = 0;
    for (let beat = 0; beat < BEATS_PER_BAR; beat += step) {
      w.add('bass', bar * BEATS_PER_BAR + beat, step, w.m(figure[i % figure.length]!, -1), i % 2 === 0 ? 0.5 : 0.32);
      i++;
    }
    // Heartbeat.
    w.add('drumLow', bar * BEATS_PER_BAR, 0.5, 36, 0.62);
    w.add('drumLow', bar * BEATS_PER_BAR + 0.5, 0.5, 36, 0.36);
    if (era >= 2) w.add('drumMid', bar * BEATS_PER_BAR + 2.5, 0.5, 40, 0.3);
    if (era === 3) w.add('drumHigh', bar * BEATS_PER_BAR + 3.5, 0.25, 60, 0.3);
  }
  // A held, uneasy line on the second step (the minor second in Hijaz and In).
  if (era >= 2) {
    w.add('flute', 2 * BEATS_PER_BAR, 7, w.m(1, 0), 0.38);
    w.add('flute', 6 * BEATS_PER_BAR, 3.5, w.m(4, 0), 0.34);
    w.add('flute', 7 * BEATS_PER_BAR + 2, 2, w.m(1, 0), 0.3);
  } else {
    w.play('flute', w.motif(rand, TENSION_RHYTHMS, 4, 1), 4, 0, 0.4, false);
  }
  for (let bar = 0; bar < LOOP_BARS; bar += 2) w.add('metal', bar * BEATS_PER_BAR + 2, 1, w.m(0, 2), 0.28);
  if (era === 3) w.pads(-1, 0.42, true);
}

function battle(w: Writer, rand: () => number): void {
  const era = w.era;
  w.tonicDrone(-2, 0.6);
  for (let bar = 0; bar < LOOP_BARS; bar++) {
    const b0 = bar * BEATS_PER_BAR;
    const r = w.root(bar);
    // Drums.
    const lows: readonly Cell[] = era === 1 ? [[0, 0.9], [2, 0.8], [2.5, 0.55]] : [[0, 0.95], [1.5, 0.6], [2, 0.8], [3, 0.6]];
    for (const [beat, vel] of lows) w.add('drumLow', b0 + beat, 0.5, 36, vel);
    if (era === 1) {
      w.add('drumMid', b0 + 1, 0.5, 40, 0.55);
      w.add('drumMid', b0 + 3, 0.5, 40, 0.55);
    }
    const hat = era === 3 ? 0.25 : 0.5;
    for (let beat = 0; beat < BEATS_PER_BAR; beat += hat) {
      const strong = beat % 1 === 0;
      w.add('drumHigh', b0 + beat, hat, 60, strong ? 0.5 : 0.28);
    }
    // A fill at the end of each 4-bar phrase.
    if (bar % 4 === 3) for (let k = 0; k < 4; k++) w.add('drumMid', b0 + 3 + k * 0.25, 0.25, 40, 0.4 + k * 0.12);
    // Driving bass in octaves.
    for (let k = 0; k < 8; k++) w.add('bass', b0 + k * 0.5, 0.5, w.m(r, k % 2 === 0 ? -2 : -1), k % 2 === 0 ? 0.62 : 0.45);
    // Chord stabs from era 2.
    if (era >= 2) {
      for (const beat of [0.5, 2.5]) {
        w.add('pluck', b0 + beat, 0.5, w.m(r, -1), 0.5);
        w.add('pluck', b0 + beat, 0.5, w.m(r + 2, -1), 0.42);
      }
    }
  }
  // Metal: a crash on each phrase, riq-like jingles in Egypt.
  w.add('metal', 0, 2, w.m(0, 2), 0.5);
  w.add('metal', 4 * BEATS_PER_BAR, 2, w.m(0, 2), 0.45);
  if (w.nation === 'egypt') for (let beat = 0.5; beat < LOOP_BEATS; beat += 1) w.add('metal', beat, 0.25, w.m(4, 2), 0.16);
  // The melody: short calls in era 1, full phrases later (A, A on the next chords, B, A resolving).
  const a = w.motif(rand, BATTLE_RHYTHMS, w.n + 3, 2);
  if (era === 1) {
    w.play('flute', a, 2, 1, 0.5, false);
    w.play('flute', a, 6, 1, 0.5, true);
  } else {
    const b = w.motif(rand, BATTLE_RHYTHMS, w.n + 3, 3);
    w.play('flute', a, 0, 1, 0.55, false);
    w.play('flute', a, 2, 1, 0.55, false);
    w.play('flute', b, 4, 1, 0.55, false);
    w.play('flute', a, 6, 1, 0.58, true);
  }
  if (era === 3) w.pads(-1, 0.36);
}

/** One 8-bar loop of a layer. */
export function composeLayer(nation: NationId, era: number, layer: MusicLayer): Score {
  const w = new Writer(nation, era);
  const rand = rng(scoreSeed(nation, era, LAYERS.indexOf(layer)));
  if (layer === 'calm') calm(w, rand);
  else if (layer === 'tension') tension(w, rand);
  else battle(w, rand);
  return { notes: w.notes, seconds: LOOP_BEATS * w.spb, loop: true, targetRms: LAYER_RMS[layer] };
}

/** The victory (rising, bright) or defeat (falling, slow) cue. */
export function composeCue(nation: NationId, era: number, cue: MusicCue): Score {
  const w = new Writer(nation, era);
  const n = w.n;
  if (cue === 'victory') {
    // A rising run over a drum roll, then the tonic chord with a crash.
    const run = [0, 2, 4, n, n + 2, n + 4, 2 * n];
    run.forEach((s, i) => w.add('pluck', i * 0.5, 0.5, w.m(s, -1), 0.55 + i * 0.05));
    for (let k = 0; k < 14; k++) w.add('drumMid', k * 0.25, 0.25, 40, 0.25 + k * 0.035);
    const hit = 4;
    w.add('drumLow', hit, 1, 36, 1);
    w.add('metal', hit, 3, w.m(0, 2), 0.6);
    for (const s of [0, 2, 4]) w.add('pad', hit, 6, w.m(s, -1), 0.6);
    w.add('drone', hit, 6, w.m(0, -2), 0.8);
    w.add('flute', hit, 4.5, w.m(n, 0), 0.6);
    w.add('flute', hit - 1, 1, w.m(4, 0), 0.5);
    return { notes: w.notes, seconds: (hit + 6) * w.spb + 1.2, loop: false, targetRms: CUE_RMS };
  }
  // Defeat: a slow fall to the root over a low drone, two heavy drums.
  w.add('drone', 0, 9, w.m(0, -2), 0.8);
  w.add('drumLow', 0, 1, 36, 0.8);
  w.add('drumLow', 4, 1, 36, 0.6);
  const fall = [4, 3, 2, 1, 0];
  fall.forEach((s, i) => w.add('flute', i * 1.5, i === fall.length - 1 ? 3 : 1.4, w.m(s, 0), 0.55 - i * 0.04));
  w.add('bass', 7.5, 2, w.m(0, -2), 0.6);
  w.add('metal', 7.5, 2, w.m(0, 1), 0.3);
  return { notes: w.notes, seconds: 9 * w.spb + 1.5, loop: false, targetRms: CUE_RMS * 0.85 };
}
