// Recorded sound files (play-test round 8): the public/sfx manifest, its fallback to the synth sounds,
// the sample-only sounds' routing, and the voice and volley rate limits.

import { describe, expect, it } from 'vitest';
import {
  arrowHitSound,
  DEATH_CRY,
  deathVoice,
  meleeSound,
  SquadPacer,
  VOLLEY,
  VoicePacer,
  WAR_CRY,
  WAR_CRY_CHANCE,
  WAR_CRY_COOLDOWN,
  WarCryPacer,
  woundVoice,
} from '../src/audio/armyCues';
import { economyCue } from '../src/audio/economyCues';
import { GameAudio } from '../src/audio/GameAudio';
import { renderEffects } from '../src/audio/renderEffects';
import { CAPTURE_LOOP_RATE } from '../src/audio/siegeSounds';
import {
  AUDIO_INDEX,
  AUDIO_LIST,
  FALLBACK,
  MAX_FILES,
  monoNormalized,
  parseManifest,
  SAMPLE_ONLY,
  SAMPLE_PEAK,
  SampleBank,
  type FetchFn,
  type SampleContext,
  sampleUrl,
} from '../src/audio/samples';
import { SOUND_INDEX, SOUND_LIST, soundSeed } from '../src/audio/sounds';
import type { SimEvent } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

/** A stand-in for an AudioBuffer: channels of samples. */
class FakeBuffer {
  readonly length: number;
  readonly numberOfChannels: number;
  constructor(
    readonly channels: Float32Array[],
    readonly sampleRate = 44100,
  ) {
    this.length = channels[0]?.length ?? 0;
    this.numberOfChannels = channels.length;
  }
  getChannelData(c: number): Float32Array {
    return this.channels[c]!;
  }
}

/** A context whose decode reads the bytes as a list of float samples (one channel), or fails on 'bad'. */
const fakeCtx: SampleContext = {
  createBuffer: (ch: number, n: number, sr: number) => new FakeBuffer(Array.from({ length: ch }, () => new Float32Array(n)), sr) as unknown as AudioBuffer,
  decodeAudioData: async (data: ArrayBuffer) => {
    const text = new TextDecoder().decode(data);
    if (text === 'bad') throw new Error('cannot decode');
    return new FakeBuffer([Float32Array.from(text.split(',').map(Number))]) as unknown as AudioBuffer;
  },
} as unknown as SampleContext;

/** A fetch over a map of URL to body: a string is a file's bytes, anything else is JSON; missing is a 404. */
function fakeFetch(files: Record<string, unknown>): FetchFn & { urls: string[] } {
  const urls: string[] = [];
  const fn = (async (url: string) => {
    urls.push(url);
    if (!(url in files)) return { ok: false, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
    const body = files[url];
    return {
      ok: true,
      json: async () => {
        if (typeof body === 'string') throw new SyntaxError('not JSON');
        return body;
      },
      arrayBuffer: async () => new TextEncoder().encode(String(body)).buffer,
    };
  }) as FetchFn & { urls: string[] };
  fn.urls = urls;
  return fn;
}

const ev = (e: Record<string, unknown>): SimEvent => ({ seq: 1, tick: 0, ...e }) as SimEvent;

describe('sample sound list', () => {
  it('keeps every synth sound at its SOUND_INDEX and puts the sample-only sounds after them', () => {
    for (let i = 0; i < SOUND_LIST.length; i++) {
      expect(AUDIO_LIST[i]).toBe(SOUND_LIST[i]);
      expect(AUDIO_INDEX[SOUND_LIST[i]!.id]).toBe(SOUND_INDEX[SOUND_LIST[i]!.id]);
    }
    expect(AUDIO_LIST.length).toBe(SOUND_LIST.length + SAMPLE_ONLY.length);
    const ids = new Set(AUDIO_LIST.map((d) => d.id));
    expect(ids.size).toBe(AUDIO_LIST.length);
  });

  it('a synth sound falls back to itself, a sample-only one to its synth stand-in or to silence', () => {
    for (let i = 0; i < SOUND_LIST.length; i++) expect(FALLBACK[i]).toBe(i);
    expect(FALLBACK[AUDIO_INDEX.arrowShield]).toBe(SOUND_INDEX.knock);
    expect(FALLBACK[AUDIO_INDEX.arrowGround]).toBe(SOUND_INDEX.thud);
    expect(FALLBACK[AUDIO_INDEX.arrowFlesh]).toBe(SOUND_INDEX.hit);
    expect(FALLBACK[AUDIO_INDEX.swordArmor]).toBe(SOUND_INDEX.tick);
    expect(FALLBACK[AUDIO_INDEX.shieldBash]).toBe(SOUND_INDEX.knock);
    expect(FALLBACK[AUDIO_INDEX.fleshHit]).toBe(SOUND_INDEX.hit);
    // Play-test round 9: a gun volley is heard without files, as the synthesised rank volley.
    expect(FALLBACK[AUDIO_INDEX.gunVolley]).toBe(SOUND_INDEX.musketVolley);
    for (const id of ['warCry', 'yell', 'deathCry', 'groan', 'volley', 'buildPlace', 'battleBed'] as const) expect(FALLBACK[AUDIO_INDEX[id]]).toBe(-1);
    // Fallbacks are synth sounds, so a route never lands on another silent sound.
    for (const d of SAMPLE_ONLY) {
      const fb = FALLBACK[AUDIO_INDEX[d.id]]!;
      expect(fb).toBeLessThan(SOUND_LIST.length);
      expect(d.variants).toBe(0);
      expect(d.gain).toBeGreaterThan(0);
    }
  });
});

describe('sfx manifest', () => {
  it('reads paths and gains by sound id, skipping comments', () => {
    const m = parseManifest({
      _comment: 'files under public/sfx',
      clang: ['sword/clash1.ogg', { file: 'sword/clash2.mp3', gain: 0.7 }],
      warCry: 'voices/charge.wav',
    });
    expect(m.problems).toEqual([]);
    expect(m.files.get(AUDIO_INDEX.clang)).toEqual([
      { file: 'sword/clash1.ogg', gain: 1 },
      { file: 'sword/clash2.mp3', gain: 0.7 },
    ]);
    expect(m.files.get(AUDIO_INDEX.warCry)).toEqual([{ file: 'voices/charge.wav', gain: 1 }]);
    expect(m.files.size).toBe(2);
  });

  it('an empty manifest, or one that is not an object, changes nothing', () => {
    expect(parseManifest({}).files.size).toBe(0);
    expect(parseManifest({}).problems).toEqual([]);
    for (const bad of [null, 3, 'x', [], undefined]) {
      const m = parseManifest(bad);
      expect(m.files.size).toBe(0);
      expect(m.problems.length).toBe(1);
    }
  });

  it('skips unknown ids, unsafe or odd paths and bad gains, and reports them', () => {
    const m = parseManifest({
      notASound: ['a.ogg'],
      boom: ['../secret.ogg', '/abs.ogg', 'http://x.com/a.mp3', 'a.txt', 'a//b.ogg', 'ok/good.ogg', 7],
      crack: [{ file: 'g.ogg', gain: 0 }, { file: 'h.ogg', gain: 99 }, { file: 'i.ogg', gain: 'loud' }],
      hit: [],
    });
    expect(m.files.get(AUDIO_INDEX.boom)).toEqual([{ file: 'ok/good.ogg', gain: 1 }]);
    expect(m.files.has(AUDIO_INDEX.crack)).toBe(false);
    expect(m.files.has(AUDIO_INDEX.hit)).toBe(false);
    expect(m.problems.length).toBe(1 + 6 + 3);
    expect(m.problems[0]).toContain('notASound');
  });

  it(`keeps at most ${MAX_FILES} files per sound`, () => {
    const list = Array.from({ length: MAX_FILES + 3 }, (_, i) => `v${i}.ogg`);
    const m = parseManifest({ hooves: list });
    expect(m.files.get(AUDIO_INDEX.hooves)!.length).toBe(MAX_FILES);
    expect(m.problems.length).toBe(3);
  });

  it('builds file URLs under the base path', () => {
    expect(sampleUrl('/', 'manifest.json')).toBe('/sfx/manifest.json');
    expect(sampleUrl('/game/', 'war cry/a.ogg')).toBe('/game/sfx/war%20cry/a.ogg');
  });
});

describe('sample bank', () => {
  it('folds to one channel at the synth peak times the manifest gain', () => {
    const src = new FakeBuffer([Float32Array.from([0, 0.2, -0.4]), Float32Array.from([0, 0.2, 0])]) as unknown as AudioBuffer;
    const out = monoNormalized(fakeCtx, src, 0.5)!;
    expect(out.numberOfChannels).toBe(1);
    const d = out.getChannelData(0);
    expect(Math.max(...Array.from(d, Math.abs))).toBeCloseTo(SAMPLE_PEAK * 0.5, 6);
    expect(d[1]! / d[2]!).toBeCloseTo(0.2 / -0.2, 6);
    expect(monoNormalized(fakeCtx, new FakeBuffer([new Float32Array(10)]) as unknown as AudioBuffer, 1)).toBeNull();
  });

  it('with no manifest (missing, or a dev server page instead of JSON) nothing loads and every sound routes as before', async () => {
    for (const files of [{}, { '/sfx/manifest.json': '<!doctype html>' }]) {
      const bank = new SampleBank();
      const warned: string[] = [];
      expect(await bank.load(fakeCtx, fakeFetch(files), '/', (m) => warned.push(m))).toBe(0);
      expect(warned).toEqual([]);
      for (let i = 0; i < AUDIO_LIST.length; i++) {
        expect(bank.has(i)).toBe(false);
        expect(bank.route(i)).toBe(FALLBACK[i]);
      }
    }
  });

  it('decodes the listed files; a sound with files plays them, a missing or broken file is skipped with one warning', async () => {
    const fetch = fakeFetch({
      '/sfx/manifest.json': { clang: ['a.ogg', 'b.ogg', 'gone.ogg'], warCry: ['cry.ogg'], groan: ['bad.ogg'] },
      '/sfx/a.ogg': '0,0.5,-0.25',
      '/sfx/b.ogg': '0.1,0.1',
      '/sfx/cry.ogg': '0,1,0',
      '/sfx/bad.ogg': 'bad',
    });
    const bank = new SampleBank();
    const warned: string[] = [];
    expect(await bank.load(fakeCtx, fetch, '/', (m) => warned.push(m))).toBe(3);
    expect(bank.buffers[AUDIO_INDEX.clang]!.length).toBe(2);
    expect(bank.route(AUDIO_INDEX.clang)).toBe(AUDIO_INDEX.clang);
    // A sample-only sound with a file plays it instead of being silent.
    expect(bank.route(AUDIO_INDEX.warCry)).toBe(AUDIO_INDEX.warCry);
    // One whose only file failed stays silent; one never listed keeps its fallback.
    expect(bank.route(AUDIO_INDEX.groan)).toBe(-1);
    expect(bank.route(AUDIO_INDEX.arrowShield)).toBe(SOUND_INDEX.knock);
    expect(warned.length).toBe(1);
    expect(warned[0]).toContain('gone.ogg');
    expect(warned[0]).toContain('bad.ogg');
    for (const b of bank.buffers[AUDIO_INDEX.clang]!) {
      const d = b.getChannelData(0);
      expect(Math.max(...Array.from(d, Math.abs))).toBeCloseTo(SAMPLE_PEAK, 6);
    }
  });
});

describe('blow, arrow and voice cues', () => {
  it('melee blows and arrows sound by what they struck', () => {
    expect(meleeSound('parry')).toBe('clang');
    expect(meleeSound('shield')).toBe('shieldBash');
    expect(meleeSound('armor')).toBe('swordArmor');
    expect(meleeSound('miss')).toBe('swish');
    expect(meleeSound('wound')).toBe('fleshHit');
    expect(meleeSound('kill')).toBe('fleshHit');
    expect(arrowHitSound(true, 'miss')).toBe('arrowGround');
    expect(arrowHitSound(false, 'shield')).toBe('arrowShield');
    expect(arrowHitSound(false, 'armor')).toBe('tick');
    expect(arrowHitSound(false, 'wound')).toBe('arrowFlesh');
    expect(arrowHitSound(false, 'kill')).toBe('arrowFlesh');
  });

  it('men cry out when they fall in battle, not when they waste away', () => {
    expect(deathVoice('melee')).toBe('deathCry');
    expect(deathVoice('arrow')).toBe('deathCry');
    expect(deathVoice('attrition')).toBeNull();
    expect(woundVoice('bullet')).toBe('groan');
    expect(woundVoice('attrition')).toBeNull();
  });

  it('a voice pacer keeps its gap, its chance, its range and its camera height', () => {
    const p = new VoicePacer(DEATH_CRY);
    expect(p.allow(0, 0, 0, 60, 0)).toBe(true);
    expect(p.allow(DEATH_CRY.gap * 0.5, 0, 0, 60, 0)).toBe(false);
    expect(p.allow(DEATH_CRY.gap * 1.01, 0, 0, 60, DEATH_CRY.chance + 0.01)).toBe(false);
    expect(p.allow(DEATH_CRY.gap * 1.01, DEATH_CRY.range + 1, 0, 60, 0)).toBe(false);
    expect(p.allow(DEATH_CRY.gap * 1.01, 0, 0, DEATH_CRY.top + 1, 0)).toBe(false);
    expect(p.allow(DEATH_CRY.gap * 1.01, 0, 0, 60, 0)).toBe(true);
    // Over a busy minute: roughly the chance of the events that are not inside the gap.
    const q = new VoicePacer(DEATH_CRY);
    let n = 0;
    for (let i = 0; i < 600; i++) if (q.allow(i * 0.1, 5, 5, 60, (i * 0.618034) % 1)) n++;
    expect(n).toBeGreaterThan(40);
    expect(n).toBeLessThan(60 / DEATH_CRY.gap + 1);
  });

  it('a squad pacer keeps one clock per squad', () => {
    const p = new SquadPacer(VOLLEY);
    expect(p.allow(1, 0, 0, 0, 60)).toBe(true);
    expect(p.allow(2, 0, 0, 0, 60)).toBe(true);
    expect(p.allow(1, VOLLEY.gap - 0.1, 0, 0, 60)).toBe(false);
    expect(p.allow(1, VOLLEY.gap + 0.1, 0, 0, 60)).toBe(true);
    p.forget(2);
    expect(p.allow(2, 0.5, 0, 0, 60)).toBe(true);
  });

  it('the war cry sounds at most once per attack, rarely, with a long cooldown', () => {
    expect(WAR_CRY.gap).toBe(WAR_CRY_COOLDOWN);
    expect(WAR_CRY.chance).toBe(WAR_CRY_CHANCE);
    const p = new WarCryPacer();
    // Twenty squads charge in one attack, staggered over 3 s (each within WAR_CRY_GROUP s of the last): one cry.
    let n = 0;
    for (let i = 0; i < 20; i++) if (p.allow(i * 0.15, 10, 10, 60, 0)) n++;
    expect(n).toBe(1);
    // A new attack 10 s later: the cooldown blocks it, even with a winning roll.
    expect(p.allow(13, 10, 10, 60, 0)).toBe(false);
    // A new attack after the cooldown with a losing roll: no cry, and its later squads do not roll again.
    expect(p.allow(3 + WAR_CRY_COOLDOWN, 10, 10, 60, WAR_CRY_CHANCE)).toBe(false);
    expect(p.allow(3.5 + WAR_CRY_COOLDOWN, 10, 10, 60, 0)).toBe(false);
    // The next attack after a quiet spell with a winning roll cries.
    expect(p.allow(10 + WAR_CRY_COOLDOWN, 10, 10, 60, 0)).toBe(true);
    // Too far or too high: not heard, and no new attack starts.
    const q = new WarCryPacer();
    expect(q.allow(0, WAR_CRY.range + 1, 0, 60, 0)).toBe(false);
    expect(q.allow(0.1, 0, 0, WAR_CRY.top + 1, 0)).toBe(false);
    expect(q.allow(0.2, 0, 0, 60, 0)).toBe(true);
    // Over ten minutes of attacks every 20 s with even rolls: about one in four is allowed, never two within the cooldown.
    const r = new WarCryPacer();
    const at: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t = i * 20;
      for (let s = 0; s < 8; s++) if (r.allow(t + s * 0.2, 5, 5, 60, ((i * 0.618034) % 1 + s * 0.37) % 1)) at.push(t);
    }
    expect(at.length).toBeGreaterThan(0);
    expect(at.length).toBeLessThanOrEqual(Math.ceil(600 / WAR_CRY_COOLDOWN));
    for (let k = 1; k < at.length; k++) expect(at[k]! - at[k - 1]!).toBeGreaterThanOrEqual(WAR_CRY_COOLDOWN);
  });

  it("the human's own placed building thumps (sample-only), a rival's is silent", () => {
    expect(economyCue(ev({ kind: 'buildingPlaced', building: 1, owner: 0 }), 0)?.sound).toBe('buildPlace');
    expect(economyCue(ev({ kind: 'buildingPlaced', building: 1, owner: 1 }), 0)).toBeNull();
  });
});

interface Inner {
  buckets: { count: number }[];
  bank: SampleBank;
  add(index: number, x: number, z: number, weight: number, floor?: number): void;
}

describe('game audio with and without files', () => {
  it('resumes interrupted synthesis in variant order with the original seeds and sample rates', () => {
    const ready = SOUND_LIST.map(def => def.variants);
    const i = SOUND_INDEX.twang;
    const def = SOUND_LIST[i]!;
    ready[i] = def.variants - 1;
    const effects = [...renderEffects(48000, ready)];
    expect(effects.map(e => e.sound)).toEqual([i, 'drums']);
    expect(effects[0]!.rate).toBe(48000);
    const expected = def.render(48000, soundSeed(i, def.variants - 1));
    expect(effects[0]!.data.length).toBe(expected.length);
    expect(effects[0]!.data.every((v, q) => v === expected[q])).toBe(true);
    expect(effects[1]!.rate).toBe(CAPTURE_LOOP_RATE);
    expect(effects[1]!.data.length).toBeGreaterThan(0);
  });

  it('a sample-only sound without files is silent or counts as its fallback; with files it counts as itself', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const audio = new GameAudio(world);
    const inner = audio as unknown as Inner;
    inner.add(AUDIO_INDEX.warCry, 0, 0, 1);
    expect(inner.buckets[AUDIO_INDEX.warCry]!.count).toBe(0);
    inner.add(AUDIO_INDEX.arrowShield, 0, 0, 1);
    expect(inner.buckets[AUDIO_INDEX.arrowShield]!.count).toBe(0);
    expect(inner.buckets[SOUND_INDEX.knock]!.count).toBe(1);
    // A file decoded for the war cry and the shield hit: they count as themselves.
    const buf = new FakeBuffer([new Float32Array([0, 0.5])]) as unknown as AudioBuffer;
    inner.bank.buffers[AUDIO_INDEX.warCry]!.push(buf);
    inner.bank.buffers[AUDIO_INDEX.arrowShield]!.push(buf);
    inner.add(AUDIO_INDEX.warCry, 0, 0, 1);
    inner.add(AUDIO_INDEX.arrowShield, 0, 0, 1);
    expect(inner.buckets[AUDIO_INDEX.warCry]!.count).toBe(1);
    expect(inner.buckets[AUDIO_INDEX.arrowShield]!.count).toBe(1);
    expect(inner.buckets[SOUND_INDEX.knock]!.count).toBe(1);
    audio.dispose();
  });
});
