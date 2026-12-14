// Siege sounds: event cues, the capture drum watch, the character of the new sounds and the seamless
// drum loop (docs/TECH.md section 23.4).

import { describe, expect, it } from 'vitest';
import { TRAPS } from '../src/data/traps';
import { TRAP_LOOK, type TrapLook } from '../src/render/effects/trapLooks';
import {
  CaptureWatch,
  DRUM_HOLD,
  impactCues,
  noticeCue,
  razedCues,
  shotCues,
  structureHitCues,
  TRAP_CUES,
  towerShotCues,
} from '../src/audio/siegeCues';
import { CAPTURE_LOOP_RATE, CAPTURE_LOOP_SECONDS, captureDrumLoop } from '../src/audio/siegeSounds';
import { SOUND_INDEX, SOUND_LIST, soundSeed, type SoundId } from '../src/audio/sounds';
import { cityDefaults } from '../src/sim/structures';
import type { City, SimEvent } from '../src/sim/types';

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

/** Separate blows: 10 ms windows that jump above `share` of the peak level after a quiet gap. */
const onsets = (a: Float32Array, sr: number, share = 0.5): number => {
  const w = Math.round(0.01 * sr);
  let peak = 0;
  for (let i = 0; i + w <= a.length; i += w) peak = Math.max(peak, rms(a, i, i + w));
  let n = 0;
  let quiet = true;
  for (let i = 0; i + w <= a.length; i += w) {
    const r = rms(a, i, i + w);
    if (quiet && r > peak * share) {
      n++;
      quiet = false;
    } else if (r < peak * share * 0.3) {
      quiet = true;
    }
  }
  return n;
};

function city(id: number, owner: number, x: number, z: number): City {
  return { id, owner, name: 'C', x, z, level: 1, capital: false, radius: 80, townHall: -1, region: -1, farmSlots: [], founded: 0, ...cityDefaults() };
}

describe('siege cues', () => {
  it('each siege projectile has its release sound; the Warwolf creaks louder than a traction thrower', () => {
    expect(shotCues('sling', 'sling')[0]!.sound).toBe('sling');
    expect(shotCues('bolt', 'great_crossbow')[0]!.sound).toBe('ballista');
    expect(shotCues('firepot', 'firepot')[0]!.sound).toBe('swish');
    expect(shotCues('stone', 'trebuchet')[0]!.sound).toBe('trebuchet');
    expect(shotCues('stone', 'warwolf')[0]!.weight).toBeGreaterThan(shotCues('stone', 'trebuchet')[0]!.weight);
    expect(shotCues('stone', 'stone_thrower')[0]!.weight).toBeLessThan(shotCues('stone', 'trebuchet')[0]!.weight);
    expect(shotCues('arrow', 'yumi')).toHaveLength(0);
  });

  it('impacts: stones crack and thud, pots burst, sling stones and bolts hit like shot', () => {
    expect(impactCues('stone', true, 'miss').map((c) => c.sound)).toContain('stoneHit');
    expect(impactCues('firepot', false, 'kill')[0]!.sound).toBe('firepot');
    expect(impactCues('sling', true, 'miss')[0]!.sound).toBe('thud');
    expect(impactCues('bolt', false, 'shield')[0]!.sound).toBe('knock');
    expect(impactCues('bolt', false, 'armor')[0]!.sound).toBe('tick');
  });

  it('structure hits sound by cause and material', () => {
    expect(structureHitCues('ram', 'stone', true)[0]!.sound).toBe('ram');
    expect(structureHitCues('stone', 'stone', false).map((c) => c.sound)).toEqual(['stoneHit']);
    expect(structureHitCues('stone', 'wood', false).map((c) => c.sound)).toContain('knock');
    expect(structureHitCues('roundshot', 'earth', false).map((c) => c.sound)).toContain('shotThud');
    expect(structureHitCues('melee', 'wood', false)[0]!.sound).toBe('chop');
    // A gate is timber in a stone wall.
    expect(structureHitCues('melee', 'stone', true)[0]!.sound).toBe('chop');
    expect(structureHitCues('melee', 'stone', false)[0]!.sound).toBe('tick');
    expect(structureHitCues('firepot', 'mudbrick', false)[0]!.sound).toBe('firepot');
  });

  it('towers shoot volleys, guns and cannon; collapses rumble', () => {
    expect(towerShotCues('arrow')[0]!.sound).toBe('twang');
    expect(towerShotCues('bullet')[0]!.sound).toBe('crack');
    expect(towerShotCues('roundshot')[0]!.sound).toBe('boom');
    expect(razedCues(true)[0]!.sound).toBe('crumble');
    expect(razedCues(true)[0]!.weight).toBeGreaterThan(razedCues(false)[0]!.weight);
  });

  it('every trap look has sounds, and every cue names a real sound', () => {
    const looks = new Set<TrapLook>(Object.values(TRAP_LOOK));
    for (const t of TRAPS) expect(looks.has(TRAP_LOOK[t.id]!)).toBe(true);
    for (const look of Object.keys(TRAP_CUES) as TrapLook[]) {
      const cues = TRAP_CUES[look];
      expect(cues.length, look).toBeGreaterThan(0);
      for (const c of cues) {
        expect(SOUND_INDEX[c.sound], `${look}: ${c.sound}`).toBeDefined();
        expect(c.weight).toBeGreaterThan(0);
      }
    }
    expect(TRAP_CUES.oil[0]!.sound).toBe('sizzle');
    expect(TRAP_CUES.blast[0]!.sound).toBe('blast');
    expect(TRAP_CUES.small[0]!.sound).toBe('trapSnap');
    expect(TRAP_CUES.pit[0]!.sound).toBe('trapThump');
  });

  it('alarms and stings are for the human player only', () => {
    const human = 0;
    expect(noticeCue(ev({ kind: 'waterCut', city: 1, owner: 0, cut: true, x: 0, z: 0 }), human)?.sound).toBe('gong');
    expect(noticeCue(ev({ kind: 'waterCut', city: 1, owner: 0, cut: false, x: 0, z: 0 }), human)).toBeNull();
    expect(noticeCue(ev({ kind: 'waterCut', city: 2, owner: 1, cut: true, x: 0, z: 0 }), human)).toBeNull();
    expect(noticeCue(ev({ kind: 'signal', owner: 0, chain: 1, x: 0, z: 0 }), human)).toBeNull();
    expect(noticeCue(ev({ kind: 'signal', owner: 1, chain: 1, x: 0, z: 0 }), human)).toBeNull();
    expect(noticeCue(ev({ kind: 'victory', player: 0 }), human)?.sound).toBe('victory');
    expect(noticeCue(ev({ kind: 'victory', player: 1 }), human)).toBeNull();
    expect(noticeCue(ev({ kind: 'playerDefeated', player: 0, by: 1 }), human)?.sound).toBe('defeat');
    expect(noticeCue(ev({ kind: 'playerDefeated', player: 1, by: 0 }), human)).toBeNull();
    // Outcome stings win any voice.
    expect(SOUND_LIST[SOUND_INDEX.victory]!.priority).toBeGreaterThan(SOUND_LIST[SOUND_INDEX.crumble]!.priority);
    expect(SOUND_LIST[SOUND_INDEX.defeat]!.priority).toBeGreaterThan(SOUND_LIST[SOUND_INDEX.blast]!.priority);
  });

  it('rate limits keep busy siege sounds in check', () => {
    for (const id of ['stoneHit', 'crumble', 'ram', 'trebuchet', 'blast', 'gong', 'signalHorn', 'victory', 'defeat'] as SoundId[]) {
      const def = SOUND_LIST[SOUND_INDEX[id]]!;
      expect(def.minGap, id).toBeGreaterThan(0.1);
      expect(def.maxLayers, id).toBeLessThanOrEqual(3);
    }
    // The ram's boom is a single blow per voice; collapses and blasts carry far.
    expect(SOUND_LIST[SOUND_INDEX.ram]!.maxLayers).toBe(1);
    expect(SOUND_LIST[SOUND_INDEX.crumble]!.ref).toBeGreaterThan(SOUND_LIST[SOUND_INDEX.trapSnap]!.ref * 4);
  });
});

describe('capture drum watch', () => {
  it('plays while a bar the human cares about fills, holds briefly, then stops', () => {
    const cw = new CaptureWatch();
    const mine = city(1, 0, 100, 100);
    const theirs = city(2, 1, 400, 400);
    const cities = [mine, theirs];
    expect(cw.update(cities, 0, 0, 0, 0)).toBe(false);
    // An enemy fills the bar of the human's city.
    mine.capturer = 1;
    let t = 0;
    for (let k = 0; k < 10; k++) {
      t += 0.05;
      mine.capture += 0.01;
      expect(cw.update(cities, 0, t, 0, 0)).toBe(true);
    }
    expect(cw.x).toBe(100);
    // Defenders arrive: the bar stops; the drums hold a moment, then stop.
    expect(cw.update(cities, 0, t + DRUM_HOLD * 0.5, 0, 0)).toBe(true);
    expect(cw.update(cities, 0, t + DRUM_HOLD + 0.1, 0, 0)).toBe(false);
    // A draining bar does not drum.
    mine.capture -= 0.05;
    expect(cw.update(cities, 0, t + 2, 0, 0)).toBe(false);
  });

  it('drums for the human taking a city, not for rivals fighting each other, and picks the nearest', () => {
    const cw = new CaptureWatch();
    const a = city(3, 1, 500, 500);
    const b = city(70, 1, 50, 60);
    const rival = city(5, 1, 200, 200);
    const cities = [a, b, rival];
    a.capturer = 0;
    b.capturer = 0;
    rival.capturer = 2;
    cw.update(cities, 0, 0, 0, 0);
    a.capture = 0.2;
    b.capture = 0.1;
    expect(cw.update(cities, 0, 0.1, 40, 40)).toBe(true);
    expect(cw.x).toBe(50);
    a.capture = 0.2;
    b.capture = 0.1;
    rival.capture = 0.5;
    expect(cw.update(cities, 0, 2, 40, 40)).toBe(false);
  });
});

describe('siege sound character', () => {
  it('the trebuchet creaks before the arm slams, then its sling whooshes', () => {
    const { a, sr } = render('trebuchet');
    // Most energy comes with the release, after the creak.
    expect(rms(a, 0.45 * sr, 0.6 * sr)).toBeGreaterThan(rms(a, 0, 0.4 * sr) * 1.5);
    expect(rms(a, 0.05 * sr, 0.4 * sr)).toBeGreaterThan(0.005);
    expect(rms(a, 0.7 * sr, 1.1 * sr)).toBeGreaterThan(0.02);
  });

  it('a sling whirrs round, then snaps', () => {
    const { a, sr } = render('sling');
    expect(onsets(a, sr, 0.25)).toBeGreaterThanOrEqual(2);
    // The snap is bright.
    expect(crossings(a, sr, 0.5, 0.62)).toBeGreaterThan(1500);
  });

  it('a stone hit and a collapse rumble on; a collapse lasts longest', () => {
    const hit = render('stoneHit');
    const fall = render('crumble');
    expect(rms(hit.a, 0.5 * hit.sr, 1 * hit.sr)).toBeGreaterThan(0.01);
    expect(rms(fall.a, 2 * fall.sr, 3 * fall.sr)).toBeGreaterThan(0.02);
    expect(fall.a.length / fall.sr).toBeGreaterThan(hit.a.length / hit.sr);
    // A collapse is mostly low.
    expect(crossings(fall.a, fall.sr, 0.5, 2)).toBeLessThan(crossings(hit.a, hit.sr, 0, 0.02));
  });

  it('a ram booms low and its timbers groan after', () => {
    const { a, sr } = render('ram');
    expect(crossings(a, sr, 0, 0.2)).toBeLessThan(700);
    expect(rms(a, 0.5 * sr, 1.2 * sr)).toBeGreaterThan(0.02);
  });

  it('a fire pot shatters bright, then burns; hot oil hisses', () => {
    const pot = render('firepot');
    expect(crossings(pot.a, pot.sr, 0, 0.02)).toBeGreaterThan(2500);
    expect(rms(pot.a, 0.1 * pot.sr, 0.5 * pot.sr)).toBeGreaterThan(0.02);
    const oil = render('sizzle');
    expect(crossings(oil.a, oil.sr, 0.4, 0.8)).toBeGreaterThan(4000);
  });

  it('the gong rings long; the stings end quietly', () => {
    const g = render('gong');
    expect(rms(g.a, 3 * g.sr, 3.5 * g.sr)).toBeGreaterThan(0.02);
    expect(rms(g.a, 0, 0.5 * g.sr)).toBeGreaterThan(rms(g.a, 3 * g.sr, 3.5 * g.sr));
    for (const id of ['victory', 'defeat', 'signalHorn'] as SoundId[]) {
      const { a, sr } = render(id);
      expect(rms(a, 0.6 * sr, 1.6 * sr), id).toBeGreaterThan(0.05);
      expect(rms(a, a.length - 0.1 * sr, a.length), id).toBeLessThan(0.02);
    }
  });

  it('victory is brighter and higher than defeat', () => {
    const v = render('victory');
    const d = render('defeat');
    expect(crossings(v.a, v.sr, 0.8, 1.6)).toBeGreaterThan(crossings(d.a, d.sr, 1.4, 2.2));
  });

  it('the capture drums loop without a seam and beat six drums a bar', () => {
    const sr = CAPTURE_LOOP_RATE;
    const a = captureDrumLoop(sr, 1);
    expect(a.length).toBe(Math.round(CAPTURE_LOOP_SECONDS * sr));
    let peak = 0;
    let step = 0;
    for (let i = 0; i < a.length; i++) {
      expect(Number.isFinite(a[i]!)).toBe(true);
      peak = Math.max(peak, Math.abs(a[i]!));
      if (i > 0) step = Math.max(step, Math.abs(a[i]! - a[i - 1]!));
    }
    expect(peak).toBeCloseTo(0.9, 3);
    // Wrapping round is no bigger a jump than any step inside it.
    expect(Math.abs(a[0]! - a[a.length - 1]!)).toBeLessThanOrEqual(step * 1.05);
    // Six drum strokes and two rests a bar: each stroke jumps well above the 10 ms before it (the
    // first one above the end of the bar, as the loop wraps round); a rest only clicks.
    const w = Math.round(0.01 * sr);
    const beat = a.length / 8;
    const at = (i: number): number => rms(a, i, i + w);
    for (let k = 0; k < 8; k++) {
      const s = Math.round(k * beat);
      const before = k === 0 ? rms(a, a.length - w, a.length) : at(s - w);
      const rise = at(s) / before;
      if (k === 1 || k === 5) expect(rise, `rest ${k}`).toBeLessThan(1.4);
      else expect(rise, `stroke ${k}`).toBeGreaterThan(1.6);
    }
    expect(captureDrumLoop(sr, 1)).toEqual(a);
  });

  it.skipIf(!process.env.PERF)('each siege sound renders fast enough to warm up within a few frames', () => {
    const ids: SoundId[] = ['trebuchet', 'stoneHit', 'ballista', 'sling', 'firepot', 'ram', 'crumble', 'trapThump', 'trapSnap', 'sizzle', 'blast', 'gong', 'signalHorn', 'victory', 'defeat'];
    for (const id of ids) {
      // The first render pays for the JIT; time the second.
      render(id);
      const t0 = performance.now();
      render(id);
      const ms = performance.now() - t0;
      console.log(`${id}: ${ms.toFixed(1)} ms`);
      expect(ms).toBeLessThan(15);
    }
    captureDrumLoop(CAPTURE_LOOP_RATE, 1);
    const t0 = performance.now();
    captureDrumLoop(CAPTURE_LOOP_RATE, 1);
    expect(performance.now() - t0).toBeLessThan(15);
  });
});
