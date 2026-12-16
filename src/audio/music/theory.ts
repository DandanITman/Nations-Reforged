// Music theory for the synthesised score (docs/TECH.md section 28.3): nation-flavoured scales (Japanese
// pentatonic, Egyptian modes with a raised second, English modes), the shared chord progression, the
// tempo by art era, and which layer plays for a situation. Pure data and functions.

import { fromKits } from '../../data/nations';
import { eraOfAge } from '../../data/ages';
import type { NationId } from '../../data/nations';

export type MusicLayer = 'calm' | 'tension' | 'battle';
export const LAYERS: readonly MusicLayer[] = ['calm', 'tension', 'battle'];
export type MusicCue = 'victory' | 'defeat';

/** Art eras the score knows (the MVP ends in era 3, GDD 4). */
export const MUSIC_ERAS = 3;

/** The score's era for an age (1 to MUSIC_ERAS). */
export const musicEra = (age: number): number => Math.max(1, Math.min(MUSIC_ERAS, eraOfAge(age)));

/**
 * Scale (semitones above the root) per nation and era. Japan: Yo, In (miyako-bushi) and Hirajoshi
 * pentatonics. Egypt: Hijaz and Hijaz Kar (a minor second, then the raised second). England: Dorian,
 * Aeolian and Mixolydian.
 */
const SCALES: Record<NationId, readonly (readonly number[])[]> = fromKits<readonly (readonly number[])[]>({
  japan: [
    [0, 2, 5, 7, 9],
    [0, 1, 5, 7, 8],
    [0, 2, 3, 7, 8],
  ],
  egypt: [
    [0, 1, 4, 5, 7, 8, 10],
    [0, 1, 4, 5, 7, 8, 11],
    [0, 1, 4, 5, 7, 8, 10],
  ],
  england: [
    [0, 2, 3, 5, 7, 9, 10],
    [0, 2, 3, 5, 7, 8, 10],
    [0, 2, 4, 5, 7, 9, 10],
  ],
  // Rome (play-test round 8): the Greek modes of the hymns, Dorian, then Phrygian and Lydian (Byzantine chant).
  rome: [
    [0, 2, 3, 5, 7, 9, 10],
    [0, 1, 3, 5, 7, 8, 10],
    [0, 2, 4, 6, 7, 9, 11],
  ],
});

export const scaleFor = (nation: NationId, era: number): readonly number[] =>
  SCALES[nation][Math.max(1, Math.min(MUSIC_ERAS, era)) - 1]!;

/** Root note (MIDI) per nation: D for Japan, E for Egypt, G for England, A for Rome. */
export const ROOT_MIDI: Record<NationId, number> = fromKits<number>({ japan: 62, egypt: 64, england: 67, rome: 57 });

/**
 * Bar roots of the 8-bar loop as scale steps (shared by every layer of a nation, so layers can cross
 * fade while they play in step). Steps wrap into higher octaves past the scale length.
 */
export const PROGRESSION: Record<NationId, readonly number[]> = fromKits<readonly number[]>({
  japan: [0, 0, 2, 0, 3, 2, 1, 0],
  egypt: [0, 0, 1, 0, 3, 1, 4, 0],
  england: [0, 0, 6, 0, 3, 3, 4, 0],
  rome: [0, 0, 4, 0, 3, 5, 4, 0],
});

export const BEATS_PER_BAR = 4;
export const LOOP_BARS = 8;
export const LOOP_BEATS = BEATS_PER_BAR * LOOP_BARS;

/** Beats per minute by era: the score quickens as the ages pass. */
export const tempoFor = (era: number): number => [84, 92, 100][Math.max(1, Math.min(MUSIC_ERAS, era)) - 1]!;

/** Loop length in seconds for an era. */
export const loopSeconds = (era: number): number => (LOOP_BEATS * 60) / tempoFor(era);

/** MIDI note of scale step `step` (any integer) in `octave` octaves above the root. */
export function stepMidi(nation: NationId, era: number, step: number, octave = 0): number {
  const scale = scaleFor(nation, era);
  const n = scale.length;
  const wrap = Math.floor(step / n);
  const idx = step - wrap * n;
  return ROOT_MIDI[nation] + 12 * (octave + wrap) + scale[idx]!;
}

export const midiHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

/** What the world looks like to the music (TECH 28.3). */
export interface Situation {
  /** The human's squads are fighting, or the human's buildings are under fire. */
  battle: boolean;
  /** Enemy squads seen near the human's land. */
  tension: boolean;
}

/** Seconds the battle layer stays after the last fight, and the tension layer after the last sighting. */
export const BATTLE_HOLD = 14;
export const TENSION_HOLD = 10;

/**
 * Layer choice with hold times: it rises at once (calm to tension to battle) and falls back only when
 * the hold since the last fight or sighting has passed.
 */
export class LayerPicker {
  layer: MusicLayer = 'calm';
  private battleUntil = -Infinity;
  private tensionUntil = -Infinity;

  /** `now` in seconds (any clock that only moves forward). */
  update(now: number, s: Situation): MusicLayer {
    if (s.battle) this.battleUntil = now + BATTLE_HOLD;
    if (s.tension) this.tensionUntil = now + TENSION_HOLD;
    this.layer = now < this.battleUntil ? 'battle' : now < this.tensionUntil ? 'tension' : 'calm';
    return this.layer;
  }
}
