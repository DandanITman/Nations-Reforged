// Economy sounds: event cues, ambient work levels and the character of the new sounds (docs/TECH.md section 22).

import { describe, expect, it } from 'vitest';
import { economyCue, workSound } from '../src/audio/economyCues';
import { AUDIO_INDEX, AUDIO_LIST, FALLBACK, SAMPLE_ONLY } from '../src/audio/samples';
import { SOUND_INDEX, SOUND_LIST, soundSeed, type SoundId } from '../src/audio/sounds';
import { ambientGain, heightGain } from '../src/audio/spatial';
import type { SimEvent } from '../src/sim/types';

const ev = (e: Record<string, unknown>): SimEvent => ({ seq: 1, tick: 0, ...e }) as SimEvent;

const render = (id: SoundId, variant = 0): { a: Float32Array; sr: number } => {
  const i = SOUND_INDEX[id];
  const def = SOUND_LIST[i]!;
  const sr = def.rate > 0 ? def.rate : 44100;
  return { a: def.render(sr, soundSeed(i, variant)), sr };
};

const rms = (a: Float32Array, from: number, to: number): number => {
  let s = 0;
  const lo = Math.max(0, Math.floor(from));
  const hi = Math.min(a.length, Math.floor(to));
  for (let i = lo; i < hi; i++) s += a[i]! * a[i]!;
  return Math.sqrt(s / Math.max(1, hi - lo));
};

/** Zero crossings per second over [from, to) seconds: a rough brightness or pitch measure. */
const crossings = (a: Float32Array, sr: number, from: number, to: number): number => {
  let n = 0;
  const lo = Math.max(1, Math.floor(from * sr));
  const hi = Math.min(a.length, Math.floor(to * sr));
  for (let i = lo; i < hi; i++) if (a[i - 1]! < 0 !== a[i]! < 0) n++;
  return n / Math.max(1e-6, (hi - lo) / sr);
};

/** Separate blows: 5 ms windows that jump above half the peak level after a quiet gap. */
const onsets = (a: Float32Array, sr: number): number => {
  const w = Math.round(0.005 * sr);
  let peak = 0;
  for (let i = 0; i + w <= a.length; i += w) peak = Math.max(peak, rms(a, i, i + w));
  let n = 0;
  let quiet = true;
  for (let i = 0; i + w <= a.length; i += w) {
    const r = rms(a, i, i + w);
    if (quiet && r > peak * 0.5) {
      n++;
      quiet = false;
    } else if (r < peak * 0.12) {
      quiet = true;
    }
  }
  return n;
};

describe('economy cues', () => {
  const human = 0;

  it('the human hears their own notices; rivals make no notice sounds', () => {
    expect(economyCue(ev({ kind: 'ageUp', owner: 0, age: 2, x: 0, z: 0 }), human)?.sound).toBe('fanfare');
    expect(economyCue(ev({ kind: 'ageUp', owner: 1, age: 2, x: 0, z: 0 }), human)).toBeNull();
    expect(economyCue(ev({ kind: 'refused', owner: 0, reason: 'Not enough timber' }), human)?.mode).toBe('ui');
    expect(economyCue(ev({ kind: 'refused', owner: 1, reason: 'x' }), human)).toBeNull();
    expect(economyCue(ev({ kind: 'researchDone', owner: 0, tech: 'civic_1' }), human)?.sound).toBe('pageTurn');
    expect(economyCue(ev({ kind: 'buildingDone', building: 3, owner: 0 }), human)?.sound).toBe('chime');
    expect(economyCue(ev({ kind: 'buildingDone', building: 3, owner: 1 }), human)).toBeNull();
    expect(economyCue(ev({ kind: 'unitTrained', squad: 4, building: 3, owner: 0 }), human)?.sound).toBe('trainHorn');
    expect(economyCue(ev({ kind: 'unitTrained', squad: 4, building: 3, owner: 1 }), human)).toBeNull();
  });

  it('a new age plays the fanfare, not a page turn as well', () => {
    expect(economyCue(ev({ kind: 'researchDone', owner: 0, tech: 'age' }), human)).toBeNull();
  });

  it('trade is heard where it arrives, own and rival alike, with no floor (silent past the reach)', () => {
    const own = economyCue(ev({ kind: 'tradeArrived', owner: 0, route: 1, amount: 9, x: 1, z: 2 }), human)!;
    const rival = economyCue(ev({ kind: 'tradeArrived', owner: 1, route: 2, amount: 9, x: 1, z: 2 }), human)!;
    expect(own.sound).toBe('coins');
    expect(own.mode).toBe('world');
    expect(own.floor).toBe(0);
    expect(rival.mode).toBe('world');
    expect(rival.floor).toBe(0);
  });

  it('a finished building and a trained unit are placed world sounds, never heard map-wide', () => {
    for (const e of [ev({ kind: 'buildingDone', building: 3, owner: 0 }), ev({ kind: 'unitTrained', squad: 4, building: 3, owner: 0 })]) {
      const c = economyCue(e, human)!;
      expect(c.mode).toBe('world');
      expect(c.floor).toBe(0);
    }
    // The human's own notices stay UI sounds.
    expect(economyCue(ev({ kind: 'ageUp', owner: 0, age: 2, x: 0, z: 0 }), human)?.mode).toBe('ui');
    expect(economyCue(ev({ kind: 'researchDone', owner: 0, tech: 'civic_1' }), human)?.mode).toBe('ui');
  });

  it('combat and other events are not economy cues', () => {
    expect(economyCue(ev({ kind: 'rankUp', squad: 1, rank: 1 }), human)).toBeNull();
    expect(economyCue(ev({ kind: 'cityLevel', city: 1, owner: 0, level: 2 }), human)).toBeNull();
  });

  it('never allocates: the same cue object comes back', () => {
    const e = ev({ kind: 'refused', owner: 0, reason: 'x' });
    expect(economyCue(e, human)).toBe(economyCue(e, human));
  });
});

describe('ambient work levels', () => {
  it('fade faster than battle sounds as the camera rises', () => {
    expect(ambientGain(20)).toBe(1);
    expect(ambientGain(80)).toBeLessThan(0.55);
    expect(ambientGain(200)).toBeLessThan(0.25);
    expect(ambientGain(120)).toBeLessThan(heightGain(120));
  });

  it('work sounds are quiet, rate limited and give way to everything else', () => {
    // Digging at field works (milestone 5) is ambient work too.
    const work: SoundId[] = ['chop', 'clink', 'hammer', 'dig'];
    let lowestOther = Infinity;
    for (const d of SOUND_LIST) if (!work.includes(d.id)) lowestOther = Math.min(lowestOther, d.priority);
    for (const id of work) {
      const d = SOUND_LIST[SOUND_INDEX[id]]!;
      expect(d.priority).toBeLessThan(lowestOther);
      expect(d.minGap).toBeGreaterThanOrEqual(0.3);
      expect(d.maxLayers).toBeLessThanOrEqual(2);
      expect(d.gain).toBeLessThanOrEqual(0.3);
    }
  });

  it('farm and mine work (play-test round 15) are sample-only work sounds, as quiet and rate limited as the rest', () => {
    for (const id of ['plow', 'pick'] as SoundId[]) {
      expect(SAMPLE_ONLY.some((d) => d.id === id)).toBe(true);
      const d = AUDIO_LIST[AUDIO_INDEX[id]]!;
      expect(d.priority).toBeLessThanOrEqual(SOUND_LIST[SOUND_INDEX.dig]!.priority);
      expect(d.minGap).toBeGreaterThanOrEqual(0.3);
      expect(d.maxLayers).toBeLessThanOrEqual(2);
      expect(d.gain).toBeLessThanOrEqual(0.3);
      expect(d.ref).toBeLessThanOrEqual(SOUND_LIST[SOUND_INDEX.chop]!.ref);
    }
    // With no file a farm stays quiet, as before; a mine falls back to the synthesised clink.
    expect(FALLBACK[AUDIO_INDEX.plow]).toBe(-1);
    expect(FALLBACK[AUDIO_INDEX.pick]).toBe(AUDIO_INDEX.clink);
  });

  it('each work stroke plays the sound of its work and site', () => {
    expect(workSound('hoe', 'farm')).toBe('plow');
    expect(workSound('hoe', 'wall')).toBe('dig');
    expect(workSound('pick', 'mine')).toBe('pick');
    // The Forge's smith is told as a pick blow: he keeps the anvil clink.
    expect(workSound('pick', 'forge')).toBe('clink');
    expect(workSound('chop', 'woodcutter')).toBe('chop');
    expect(workSound('hammer', 'barracks')).toBe('hammer');
  });

  it('UI cues carry everywhere and outrank the work', () => {
    for (const id of ['fanfare', 'refused', 'pageTurn'] as SoundId[]) {
      const d = SOUND_LIST[SOUND_INDEX[id]]!;
      expect(d.ref).toBeGreaterThanOrEqual(1000);
      expect(d.minGap).toBeGreaterThan(0);
    }
    expect(SOUND_LIST[SOUND_INDEX.fanfare]!.priority).toBeGreaterThan(SOUND_LIST[SOUND_INDEX.boom]!.priority);
  });
});

describe('economy sound character', () => {
  it('hammering is two or three separate blows', () => {
    for (let v = 0; v < 3; v++) {
      const { a, sr } = render('hammer', v);
      const n = onsets(a, sr);
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(3);
    }
  });

  it('an axe chop is a single blow and duller than a pick on rock', () => {
    const chop = render('chop');
    const clink = render('clink');
    expect(onsets(chop.a, chop.sr)).toBe(1);
    expect(crossings(clink.a, clink.sr, 0, 0.1)).toBeGreaterThan(crossings(chop.a, chop.sr, 0, 0.1) * 1.5);
  });

  it('the chime rises to its second note', () => {
    const { a, sr } = render('chime');
    expect(crossings(a, sr, 0.3, 0.8)).toBeGreaterThan(crossings(a, sr, 0.02, 0.13) * 1.2);
  });

  it('the fanfare builds into a held chord', () => {
    const { a, sr } = render('fanfare');
    const start = rms(a, 0, 0.12 * sr);
    const held = rms(a, 0.6 * sr, 1.5 * sr);
    expect(held).toBeGreaterThan(start * 1.3);
    // Still sounding near the end of the hold, then gone.
    expect(rms(a, 1.6 * sr, 1.7 * sr)).toBeGreaterThan(0.05);
    expect(rms(a, 2.3 * sr, 2.5 * sr)).toBeLessThan(0.02);
  });

  it('coins are bright, the refused click is low and short', () => {
    const coins = render('coins');
    const refused = render('refused');
    expect(crossings(coins.a, coins.sr, 0, 0.3)).toBeGreaterThan(3000);
    expect(crossings(refused.a, refused.sr, 0, 0.08)).toBeLessThan(600);
    expect(rms(refused.a, 0.12 * refused.sr, refused.a.length)).toBeLessThan(rms(refused.a, 0, 0.04 * refused.sr) * 0.1);
  });

  it.skipIf(!process.env.PERF)('each economy sound renders fast enough to warm up within a few frames', () => {
    const ids: SoundId[] = ['chop', 'clink', 'hammer', 'chime', 'coins', 'trainHorn', 'fanfare', 'refused', 'pageTurn'];
    for (const id of ids) {
      // The first render pays for the JIT; time the second.
      render(id);
      const t0 = performance.now();
      render(id);
      const ms = performance.now() - t0;
      console.log(`${id}: ${ms.toFixed(1)} ms`);
      expect(ms).toBeLessThan(15);
    }
  });
});
