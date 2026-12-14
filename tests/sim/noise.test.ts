import { describe, expect, it } from 'vitest';
import { Noise2D } from '../../src/core/noise';

describe('Noise2D', () => {
  it('is deterministic per seed and differs between seeds', () => {
    const a = new Noise2D(7);
    const b = new Noise2D(7);
    const c = new Noise2D(8);
    let diff = 0;
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37;
      const y = i * 0.11 - 3;
      expect(a.noise(x, y)).toBe(b.noise(x, y));
      expect(a.fbm(x, y, 4)).toBe(b.fbm(x, y, 4));
      diff += Math.abs(a.noise(x, y) - c.noise(x, y));
    }
    expect(diff).toBeGreaterThan(1);
  });

  it('stays roughly inside [-1, 1] and is smooth', () => {
    const n = new Noise2D(123);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 20000; i++) {
      const x = (i % 200) * 0.173;
      const y = Math.floor(i / 200) * 0.173;
      const v = n.noise(x, y);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      // Small step, small change.
      expect(Math.abs(n.noise(x + 0.001, y) - v)).toBeLessThan(0.01);
      const r = n.ridged(x, y, 3);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1.0001);
    }
    expect(lo).toBeGreaterThan(-1.05);
    expect(hi).toBeLessThan(1.05);
    expect(hi - lo).toBeGreaterThan(1.2);
  });
});
