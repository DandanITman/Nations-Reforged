// The shared work beat (docs/TECH.md section 30): one clock, a pure function of sim time and the
// worker's key, that the work clips strike on and the work effects and sounds fall on.

import { describe, expect, it } from 'vitest';
import {
  BEAT_JITTER,
  BEAT_PERIOD,
  BEAT_SKIP,
  beatClipTime,
  beatIndex,
  beatPeriod,
  beatPhase,
  beatSkipped,
  beatTime,
  pulseCount,
  strikesIn,
  workKey,
  type BeatKind,
} from '../../src/render/workBeat';

const KINDS: readonly BeatKind[] = ['hoe', 'chop', 'pick', 'hammer'];

describe('work beat', () => {
  it('gives every worker his own steady period and phase, near the kind period', () => {
    for (const kind of KINDS) {
      const seen = new Set<number>();
      for (let key = 0; key < 200; key++) {
        const per = beatPeriod(kind, key);
        expect(per).toBeGreaterThanOrEqual(BEAT_PERIOD[kind] * (1 - BEAT_JITTER) - 1e-9);
        expect(per).toBeLessThanOrEqual(BEAT_PERIOD[kind] * (1 + BEAT_JITTER) + 1e-9);
        expect(beatPeriod(kind, key)).toBe(per);
        const ph = beatPhase(kind, key);
        expect(ph).toBeGreaterThanOrEqual(0);
        expect(ph).toBeLessThan(per);
        seen.add(Math.round(ph * 1000));
      }
      // Phases spread: a crowd never strikes in step.
      expect(seen.size).toBeGreaterThan(150);
    }
  });

  it('keys tell the men of a squad apart, and squads apart', () => {
    expect(workKey(5, 0)).not.toBe(workKey(5, 1));
    expect(workKey(5, 0)).not.toBe(workKey(6, 0));
    expect(workKey(5, 127)).toBeLessThan(workKey(6, 0));
  });

  it('beat times and indices agree, and strikes fall once per beat that is not skipped', () => {
    for (const kind of KINDS) {
      const key = workKey(42, 3);
      let skipped = 0;
      for (let n = 1; n < 400; n++) {
        const t = beatTime(kind, key, n);
        expect(beatIndex(kind, key, t + 1e-6)).toBe(n);
        expect(beatIndex(kind, key, t - 1e-6)).toBe(n - 1);
        // The blow lands in any span (t0, t1] that holds its time, unless the beat is skipped.
        expect(strikesIn(kind, key, t - 0.01, t + 0.01)).toBe(!beatSkipped(key, n));
        if (beatSkipped(key, n)) skipped++;
      }
      expect(skipped / 399).toBeGreaterThan(BEAT_SKIP * 0.6);
      expect(skipped / 399).toBeLessThan(BEAT_SKIP * 1.4);
    }
  });

  it('counts the same blows whatever the frame rate', () => {
    const count = (step: number): number => {
      let n = 0;
      for (let t = 0; t < 120 - 1e-9; t += step) if (strikesIn('hammer', 77, t, t + step)) n++;
      return n;
    };
    expect(count(1 / 60)).toBe(count(1 / 20));
    expect(count(1 / 144)).toBe(count(1 / 20));
    const beats = pulseCount(0, 120, beatPeriod('hammer', 77), beatPhase('hammer', 77));
    expect(count(1 / 20)).toBeLessThanOrEqual(beats);
    expect(count(1 / 20)).toBeGreaterThan(beats * (1 - BEAT_SKIP) * 0.7);
  });

  it('maps a clip so its blow lands on each beat, it plays forward between blows, and rests through a skipped one', () => {
    const hit = 0.36;
    const rest = 0.9;
    const dur = 1.4;
    const key = workKey(9, 2);
    for (let n = 5; n < 80; n++) {
      const t = beatTime('hoe', key, n);
      const at = beatClipTime('hoe', key, t + 1e-7, hit, rest, dur);
      if (beatSkipped(key, n)) expect(at).toBeCloseTo(rest, 4);
      else expect(at).toBeCloseTo(hit, 4);
    }
    // Continuous: small steps of sim time move the clip by small steps (wrapping at the loop end).
    let prev = beatClipTime('hoe', key, 100, hit, rest, dur);
    const per = beatPeriod('hoe', key);
    for (let t = 100; t < 160; t += 0.01) {
      const c = beatClipTime('hoe', key, t, hit, rest, dur);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThan(dur);
      let d = c - prev;
      if (d < -dur / 2) d += dur;
      expect(d).toBeGreaterThanOrEqual(-1e-6);
      expect(d).toBeLessThanOrEqual((0.01 * dur) / per + 1e-6);
      prev = c;
    }
  });
});
