// Synthesised sound effects and positional mixing rules (docs/TECH.md section 15.8).

import { describe, expect, it } from 'vitest';
import { SOUND_LIST, soundSeed } from '../src/audio/sounds';
import { airCutoff, distanceGain, heightGain, listenerDistance, mergedLevel, panFor, reverbSend } from '../src/audio/spatial';
import { addPartial, Biquad, buffer } from '../src/audio/synth';

const rms = (a: Float32Array, from = 0, to = a.length): number => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i]! * a[i]!;
  return Math.sqrt(s / Math.max(1, to - from));
};

describe('synthesised sounds', () => {
  for (let i = 0; i < SOUND_LIST.length; i++) {
    const def = SOUND_LIST[i]!;
    it(`${def.id}: finite, normalised, audible, deterministic`, () => {
      const sr = def.rate > 0 ? def.rate : 44100;
      const a = def.render(sr, soundSeed(i, 0));
      expect(a.length).toBeGreaterThan(sr * 0.1);
      let peak = 0;
      for (let k = 0; k < a.length; k++) {
        expect(Number.isFinite(a[k]!)).toBe(true);
        peak = Math.max(peak, Math.abs(a[k]!));
      }
      expect(peak).toBeGreaterThan(0.85);
      expect(peak).toBeLessThanOrEqual(0.9 + 1e-6);
      expect(rms(a)).toBeGreaterThan(0.01);
      // Ends quietly (no click at the tail).
      expect(Math.abs(a[a.length - 1]!)).toBeLessThan(0.01);
      const b = def.render(sr, soundSeed(i, 0));
      expect(b).toEqual(a);
      if (def.variants > 1) {
        const c = def.render(sr, soundSeed(i, 1));
        expect(c.length === a.length && c.every((v, k) => v === a[k])).toBe(false);
      }
    });
  }
});

describe('synth primitives', () => {
  it('low pass keeps lows and cuts highs', () => {
    const sr = 48000;
    const low = buffer(sr, 0.2);
    const high = buffer(sr, 0.2);
    addPartial(low, sr, 0, 100, 1, 100, 0, 0);
    addPartial(high, sr, 0, 10000, 1, 100, 0, 0);
    const f1 = new Biquad().lowpass(sr, 500);
    const f2 = new Biquad().lowpass(sr, 500);
    for (let i = 0; i < low.length; i++) {
      low[i] = f1.run(low[i]!);
      high[i] = f2.run(high[i]!);
    }
    expect(rms(low, 2000)).toBeGreaterThan(0.6);
    expect(rms(high, 2000)).toBeLessThan(0.01);
  });

  it('band pass peaks at its centre', () => {
    const sr = 48000;
    const at = (f: number): number => {
      const a = buffer(sr, 0.2);
      addPartial(a, sr, 0, f, 1, 100, 0, 0);
      const bp = new Biquad().bandpass(sr, 1000, 2);
      for (let i = 0; i < a.length; i++) a[i] = bp.run(a[i]!);
      return rms(a, 2000);
    };
    expect(at(1000)).toBeGreaterThan(0.6);
    expect(at(1000)).toBeGreaterThan(at(250) * 3);
    expect(at(1000)).toBeGreaterThan(at(4000) * 3);
  });
});

describe('positional mixing', () => {
  it('distance gain is flat near and falls off far', () => {
    expect(distanceGain(0, 20)).toBe(1);
    expect(distanceGain(20, 20)).toBeCloseTo(Math.SQRT1_2);
    expect(distanceGain(200, 20)).toBeLessThan(0.11);
  });

  it('high cameras hear less, and the ear is up with the camera', () => {
    expect(heightGain(50)).toBe(1);
    expect(heightGain(260)).toBeLessThan(0.5);
    expect(listenerDistance(0, 0, 100)).toBeCloseTo(45);
    expect(listenerDistance(30, 40, 0)).toBeCloseTo(50);
  });

  it('far sounds are duller and wetter', () => {
    expect(airCutoff(0)).toBe(20000);
    expect(airCutoff(300)).toBeLessThan(10000);
    expect(airCutoff(5000)).toBe(900);
    expect(reverbSend(400, 1)).toBeGreaterThan(reverbSend(20, 1));
  });

  it('merged events add as power, capped against the loudest', () => {
    expect(mergedLevel(4 * 0.01, 0.1)).toBeCloseTo(0.2);
    expect(mergedLevel(12 * 0.01, 0.1)).toBeCloseTo(0.25);
  });

  it('pans to the screen side', () => {
    // Camera looking along +z (yaw 0): screen right is -x.
    expect(panFor(-20, 0, 0)).toBeGreaterThan(0.3);
    expect(panFor(20, 0, 0)).toBeLessThan(-0.3);
    expect(Math.abs(panFor(0, 30, 0))).toBeLessThan(1e-9);
  });
});
