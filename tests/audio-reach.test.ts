// Reach of world sounds (play-test round 4): placed sounds fade with ground distance from the camera
// target and are silent past hearRange, so the far side of the map makes no sound.

import { describe, expect, it } from 'vitest';
import { hearRange, reachGain } from '../src/audio/spatial';

describe('sound reach', () => {
  it('is about two screen widths at the start zoom and grows with the camera, capped under a map width', () => {
    // Start zoom: camera about 70 m up, a view about 115 m wide.
    expect(hearRange(70)).toBeGreaterThan(200);
    expect(hearRange(70)).toBeLessThan(280);
    expect(hearRange(10)).toBeLessThan(hearRange(70));
    expect(hearRange(400)).toBe(hearRange(1000));
    // The smallest map is 520 m wide: its far side is always out of reach.
    expect(hearRange(1000)).toBeLessThan(400);
    expect(hearRange(-5)).toBe(hearRange(0));
  });

  it('is full near, fades smoothly and is silent at and past the reach', () => {
    const r = 240;
    expect(reachGain(0, r)).toBe(1);
    expect(reachGain(r * 0.5, r)).toBe(1);
    expect(reachGain(r, r)).toBe(0);
    expect(reachGain(r * 3, r)).toBe(0);
    let last = 1;
    for (let d = 0; d <= r; d += 5) {
      const g = reachGain(d, r);
      expect(g).toBeLessThanOrEqual(last + 1e-12);
      expect(g).toBeGreaterThanOrEqual(0);
      last = g;
    }
    const mid = reachGain(r * 0.775, r);
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
  });

  it('silences the far side of every map size at the start zoom', () => {
    for (const side of [520, 640, 800]) expect(reachGain(side * 0.7, hearRange(70))).toBe(0);
  });
});
