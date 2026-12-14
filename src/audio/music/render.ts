// Off-budget rendering of the score (docs/TECH.md section 28.3): a RenderJob turns a Score into a mono
// buffer a slice at a time, so the frame budget is kept (Music gives it a few ms per frame), then
// levels it to the score's loudness with a soft limiter.

import type { NationId } from '../../data/nations';
import type { Score } from './compose';
import { MUSIC_RATE, Noise, noteLength, renderNote, VOICE_STATE, VOICES, type VoiceSet } from './voices';

/** Samples rendered between clock checks. */
const SLICE = 2048;
/** The limiter: linear up to KNEE, then easing toward CEILING. */
const KNEE = 0.6;
const CEILING = 0.96;
/** Cues fade out over their last this many seconds. */
const CUE_FADE = 0.8;

/** Soft limiter: linear to KNEE, then a smooth curve that never passes CEILING. */
export function softLimit(x: number): number {
  const a = Math.abs(x);
  if (a <= KNEE) return x;
  const room = CEILING - KNEE;
  const y = KNEE + (room * (a - KNEE)) / (room + (a - KNEE));
  return x < 0 ? -y : y;
}

type Phase = 'notes' | 'measure' | 'level' | 'done';

export class RenderJob {
  readonly out: Float32Array;
  readonly loop: boolean;
  private readonly score: Score;
  private readonly voices: VoiceSet;
  private readonly noise: Noise;
  private readonly st = new Float64Array(VOICE_STATE);
  private phase: Phase = 'notes';
  private note = 0;
  private pos = 0;
  private sumSq = 0;
  private peak = 0;
  private gain = 1;

  constructor(score: Score, nation: NationId, seed: number) {
    this.score = score;
    this.loop = score.loop;
    this.voices = VOICES[nation];
    this.noise = new Noise(seed);
    this.out = new Float32Array(Math.max(1, Math.round(score.seconds * MUSIC_RATE)));
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  /** Sample rate of `out`. */
  get rate(): number {
    return MUSIC_RATE;
  }

  /**
   * Work until `clock()` passes `deadline` (same units) or the job is done. Returns true when done.
   * Pass Infinity to finish at once.
   */
  run(deadline: number, clock: () => number = () => performance.now()): boolean {
    while (this.phase !== 'done') {
      this.slice();
      if (deadline !== Infinity && clock() >= deadline) break;
    }
    return this.phase === 'done';
  }

  /** One bounded piece of work. */
  private slice(): void {
    const out = this.out;
    const len = out.length;
    switch (this.phase) {
      case 'notes': {
        const notes = this.score.notes;
        if (this.note >= notes.length) {
          this.phase = 'measure';
          this.pos = 0;
          return;
        }
        const n = notes[this.note]!;
        if (this.pos === 0) this.st.fill(0);
        const total = noteLength(n, this.voices);
        const to = Math.min(total, this.pos + SLICE);
        const at = Math.round(n.start * MUSIC_RATE);
        renderNote(out, this.loop ? len : 0, at, n, this.voices, this.pos, to, this.st, this.noise);
        this.pos = to;
        if (to >= total) {
          this.note++;
          this.pos = 0;
        }
        return;
      }
      case 'measure': {
        const end = Math.min(len, this.pos + SLICE * 8);
        let s = this.sumSq;
        let p = this.peak;
        for (let i = this.pos; i < end; i++) {
          const v = out[i]!;
          s += v * v;
          const a = v < 0 ? -v : v;
          if (a > p) p = a;
        }
        this.sumSq = s;
        this.peak = p;
        this.pos = end;
        if (end >= len) {
          const rms = Math.sqrt(this.sumSq / len);
          this.gain = rms > 1e-6 ? this.score.targetRms / rms : 1;
          this.phase = 'level';
          this.pos = 0;
        }
        return;
      }
      case 'level': {
        const end = Math.min(len, this.pos + SLICE * 8);
        const g = this.gain;
        const fadeFrom = this.loop ? len : len - Math.round(CUE_FADE * MUSIC_RATE);
        for (let i = this.pos; i < end; i++) {
          let v = softLimit(out[i]! * g);
          if (i >= fadeFrom) v *= (len - i) / (len - fadeFrom);
          out[i] = v;
        }
        this.pos = end;
        if (end >= len) this.phase = 'done';
        return;
      }
      case 'done':
        return;
    }
  }
}
