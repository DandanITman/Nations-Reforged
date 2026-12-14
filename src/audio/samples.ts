// Recorded sound files (play-test round 8). public/sfx/manifest.json maps a SoundId to a list of files
// under public/sfx/. GameAudio fetches it when audio starts, decodes the files, and from then on plays a
// random file of that id in place of the synthesised variants, through the same buckets, distance,
// reach, pan, reverb and volume as before. No manifest, an empty one ({}) or a bad one: nothing changes.
// Sample-only sounds (war cries, death cries, groans, volleys, arrow and blade hits by what they struck)
// have no synth render. Until files exist for one it is silent, or plays its fallback synth sound
// (an arrow in a shield knocks like today until an 'arrowShield' file is added).
// Pure TypeScript apart from the decode, which takes the context and fetch as arguments (unit tested).

import { SOUND_LIST, type SoundDef, type SoundId } from './sounds';

/** A sound with no synth render: it plays only recorded files, or `fallback` while it has none. */
export interface SampleOnlyDef extends SoundDef {
  /** Synth sound played while no file of this id is decoded, or null for silence. */
  readonly fallback: SoundId | null;
}

const silent = (): Float32Array => new Float32Array(0);

const only = (id: SoundId, fallback: SoundId | null, o: Omit<SoundDef, 'id' | 'render' | 'variants' | 'rate'>): SampleOnlyDef => ({
  id,
  render: silent,
  variants: 0,
  rate: 0,
  fallback,
  ...o,
});

/**
 * Sample-only sounds, after SOUND_LIST in AUDIO_LIST. Levels, reach and rate limits follow the synth
 * sound each one stands in for; voices are rate limited again where they are cued (armyCues VoiceRule).
 */
export const SAMPLE_ONLY: readonly SampleOnlyDef[] = [
  // Blades, by what they struck (a parry stays 'clang', a miss 'swish').
  only('swordArmor', 'tick', { gain: 0.4, ref: 18, pitchJitter: 0.1, minGap: 0.06, maxLayers: 3, spread: 0.1, priority: 1, reverb: 0.25 }),
  only('shieldBash', 'knock', { gain: 0.45, ref: 20, pitchJitter: 0.1, minGap: 0.06, maxLayers: 3, spread: 0.1, priority: 1, reverb: 0.25 }),
  only('fleshHit', 'hit', { gain: 0.42, ref: 16, pitchJitter: 0.1, minGap: 0.05, maxLayers: 3, spread: 0.08, priority: 1, reverb: 0.15 }),
  // Arrows, by what they struck (on armour they still 'tick').
  only('arrowFlesh', 'hit', { gain: 0.4, ref: 16, pitchJitter: 0.1, minGap: 0.05, maxLayers: 3, spread: 0.1, priority: 0.9, reverb: 0.15 }),
  only('arrowShield', 'knock', { gain: 0.42, ref: 18, pitchJitter: 0.1, minGap: 0.05, maxLayers: 3, spread: 0.12, priority: 0.9, reverb: 0.2 }),
  only('arrowGround', 'thud', { gain: 0.36, ref: 16, pitchJitter: 0.12, minGap: 0.04, maxLayers: 4, spread: 0.15, priority: 0.7, reverb: 0.2 }),
  // One rain of arrows or one line of muskets per squad volley, on top of each shot's own sound.
  only('volley', null, { gain: 0.45, ref: 50, pitchJitter: 0.05, minGap: 0.3, maxLayers: 2, spread: 0.2, priority: 2, reverb: 0.35 }),
  // Play-test round 9: until a file is added, a gun volley plays the synthesised 'musketVolley'.
  only('gunVolley', 'musketVolley', { gain: 0.6, ref: 80, pitchJitter: 0.04, minGap: 0.3, maxLayers: 2, spread: 0.15, priority: 2.5, reverb: 0.5 }),
  // Voices: a squad's war cry as its charge starts, a man's yell as he cuts one down, death cries, groans.
  only('warCry', null, { gain: 0.55, ref: 70, pitchJitter: 0.05, minGap: 0.8, maxLayers: 2, spread: 0.3, priority: 2.8, reverb: 0.45 }),
  only('yell', null, { gain: 0.3, ref: 20, pitchJitter: 0.08, minGap: 0.4, maxLayers: 2, spread: 0.2, priority: 1.1, reverb: 0.25 }),
  only('deathCry', null, { gain: 0.32, ref: 20, pitchJitter: 0.08, minGap: 0.25, maxLayers: 2, spread: 0.15, priority: 1.2, reverb: 0.3 }),
  only('groan', null, { gain: 0.24, ref: 14, pitchJitter: 0.08, minGap: 0.5, maxLayers: 1, spread: 0, priority: 0.8, reverb: 0.2 }),
  // A building placed: a thump of timber going down (the work blows while it rises stay 'hammer').
  only('buildPlace', null, { gain: 0.3, ref: 40, pitchJitter: 0.05, minGap: 0.3, maxLayers: 1, spread: 0, priority: 1.4, reverb: 0.25 }),
  // Play-test round 14: the bed of swords and shouting under a large melee, played only as a loop (GameAudio watchBed).
  only('battleBed', null, { gain: 0.3, ref: 60, pitchJitter: 0, minGap: 0, maxLayers: 1, spread: 0, priority: 0.5, reverb: 0.25 }),
  // Play-test round 15: work at farms and mines (GameAudio workSound). Quiet ambient work like 'dig' and
  // 'clink'. Farms stay silent until a 'plow' file is listed; a mine falls back to the synth clink.
  only('plow', null, { gain: 0.22, ref: 14, pitchJitter: 0.08, minGap: 0.45, maxLayers: 2, spread: 0.18, priority: 0.3, reverb: 0.25 }),
  only('pick', 'clink', { gain: 0.24, ref: 14, pitchJitter: 0.08, minGap: 0.35, maxLayers: 2, spread: 0.15, priority: 0.3, reverb: 0.3 }),
];

/** Every sound GameAudio can play: SOUND_LIST (same positions) then SAMPLE_ONLY. */
export const AUDIO_LIST: readonly SoundDef[] = [...SOUND_LIST, ...SAMPLE_ONLY];

/** Position of each sound in AUDIO_LIST (synth sounds keep their SOUND_INDEX). */
export const AUDIO_INDEX: Readonly<Record<SoundId, number>> = Object.fromEntries(AUDIO_LIST.map((d, i) => [d.id, i])) as Record<
  SoundId,
  number
>;

/** For each AUDIO_LIST position: what plays while it has no file. Itself for a synth sound, the fallback's position, or -1 (silent). */
export const FALLBACK: Int16Array = Int16Array.from(AUDIO_LIST, (d, i) => {
  if (i < SOUND_LIST.length) return i;
  const fb = (d as SampleOnlyDef).fallback;
  return fb === null ? -1 : AUDIO_INDEX[fb];
});

/** Most files per sound. */
export const MAX_FILES = 16;
/** Decoded files are scaled to this peak (the synth sounds' normalize peak) times their manifest gain. */
export const SAMPLE_PEAK = 0.9;
/** Highest manifest gain. */
const MAX_GAIN = 4;
/** A file path: relative, under public/sfx/, an audio extension, no '..'. */
const FILE_RE = /^[A-Za-z0-9_\- ][A-Za-z0-9_\-. /]*\.(ogg|mp3|wav|m4a|webm|flac|opus)$/i;

/** One file of a sound: its path under public/sfx/ and a level factor. */
export interface SampleFile {
  readonly file: string;
  readonly gain: number;
}

export interface ParsedManifest {
  /** Files by AUDIO_LIST position (only sounds with at least one good file). */
  readonly files: Map<number, SampleFile[]>;
  /** What was skipped and why (for one console warning). */
  readonly problems: string[];
}

function fileOf(v: unknown): SampleFile | string {
  let file: unknown = v;
  let gain = 1;
  if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    file = o.file;
    if (o.gain !== undefined) {
      if (typeof o.gain !== 'number' || !Number.isFinite(o.gain) || o.gain <= 0 || o.gain > MAX_GAIN) return `bad gain ${String(o.gain)}`;
      gain = o.gain;
    }
  }
  if (typeof file !== 'string') return 'not a file path';
  if (!FILE_RE.test(file) || file.split('/').some((p) => p === '..' || p === '.' || p === '')) return `bad path "${file}"`;
  return { file, gain };
}

/**
 * Read a manifest: { "<SoundId>": ["path.ogg", { "file": "path.mp3", "gain": 0.8 }, ...] }, paths
 * relative to public/sfx/. A single path may stand for a list of one. Keys that start with '_' are
 * comments. Unknown ids, bad paths and bad gains are skipped and reported; anything that is not an
 * object gives an empty manifest.
 */
export function parseManifest(json: unknown): ParsedManifest {
  const files = new Map<number, SampleFile[]>();
  const problems: string[] = [];
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    problems.push('manifest is not an object');
    return { files, problems };
  }
  for (const [key, value] of Object.entries(json as Record<string, unknown>)) {
    if (key.startsWith('_')) continue;
    const index = (AUDIO_INDEX as Record<string, number | undefined>)[key];
    if (index === undefined) {
      problems.push(`unknown sound "${key}"`);
      continue;
    }
    const list = Array.isArray(value) ? value : [value];
    const good: SampleFile[] = [];
    for (const v of list) {
      const f = fileOf(v);
      if (typeof f === 'string') problems.push(`${key}: ${f}`);
      else if (good.length >= MAX_FILES) problems.push(`${key}: more than ${MAX_FILES} files`);
      else good.push(f);
    }
    if (good.length > 0) files.set(index, good);
  }
  return { files, problems };
}

/** URL of a file under public/sfx/ for the app's base path. */
export function sampleUrl(base: string, file: string): string {
  return `${base}sfx/${encodeURI(file)}`;
}

/** The parts of an AudioContext the bank needs (fakes in tests). */
export type SampleContext = Pick<BaseAudioContext, 'decodeAudioData' | 'createBuffer'>;
export type FetchFn = (url: string, init?: RequestInit) => Promise<Pick<Response, 'ok' | 'json' | 'arrayBuffer'>>;

/** Fold `src` to one channel scaled to SAMPLE_PEAK times `gain` (null when it is silent or empty). */
export function monoNormalized(ctx: SampleContext, src: AudioBuffer, gain: number): AudioBuffer | null {
  const n = src.length;
  const ch = src.numberOfChannels;
  if (n === 0 || ch === 0) return null;
  const mono = new Float32Array(n);
  for (let c = 0; c < ch; c++) {
    const d = src.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] = mono[i]! + d[i]! / ch;
  }
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.abs(mono[i]!);
    if (v > peak) peak = v;
  }
  if (!(peak > 1e-6)) return null;
  const k = (SAMPLE_PEAK * gain) / peak;
  for (let i = 0; i < n; i++) mono[i] = mono[i]! * k;
  const out = ctx.createBuffer(1, n, src.sampleRate);
  out.getChannelData(0).set(mono);
  return out;
}

/** Decoded files per AUDIO_LIST position, and which sound to play for a position right now. */
export class SampleBank {
  /** Decoded files by AUDIO_LIST position (empty: none yet). */
  readonly buffers: AudioBuffer[][] = AUDIO_LIST.map(() => []);
  /** Files decoded so far. */
  loaded = 0;

  /** Position to play for sound `index` now: itself when it has files or is synthesised, else its fallback, or -1. */
  route(index: number): number {
    return this.buffers[index]!.length > 0 ? index : FALLBACK[index]!;
  }

  /** True when sound `index` plays recorded files now. */
  has(index: number): boolean {
    return this.buffers[index]!.length > 0;
  }

  /**
   * Fetch public/sfx/manifest.json under `base` and decode every good file into the bank. Each sound
   * switches to its files as soon as the first decodes. A missing or bad manifest, or a file that will
   * not load, is skipped (one console warning lists the problems). Resolves to the files decoded.
   */
  async load(ctx: SampleContext, fetchFn: FetchFn, base: string, warn: (msg: string) => void = () => undefined): Promise<number> {
    let json: unknown;
    try {
      const res = await fetchFn(sampleUrl(base, 'manifest.json'), { cache: 'no-cache' });
      if (!res.ok) return 0;
      json = await res.json();
    } catch {
      // No manifest (a dev server may answer with its index page): the synth sounds stay.
      return 0;
    }
    const { files, problems } = parseManifest(json);
    const jobs: Promise<void>[] = [];
    for (const [index, list] of files) {
      for (const f of list) {
        jobs.push(
          (async () => {
            try {
              const res = await fetchFn(sampleUrl(base, f.file));
              if (!res.ok) throw new Error('not found');
              const buf = monoNormalized(ctx, await ctx.decodeAudioData(await res.arrayBuffer()), f.gain);
              if (buf === null) throw new Error('silent');
              this.buffers[index]!.push(buf);
              this.loaded++;
            } catch (err) {
              problems.push(`${f.file}: ${err instanceof Error ? err.message : 'failed'}`);
            }
          })(),
        );
      }
    }
    await Promise.all(jobs);
    if (problems.length > 0) warn(`sfx: skipped ${problems.length}: ${problems.join('; ')}`);
    return this.loaded;
  }
}
