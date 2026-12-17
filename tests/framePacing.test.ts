import { expect, it } from 'vitest';
import { FramePacing } from '../src/game/framePacing';
import { SimClock } from '../src/game/clock';
import { sanitizeSettings } from '../src/settings/settings';

it.each([60, 120, 144, 165, 240])('paces frames at %i Hz without changing the 2x tick count', hz => {
  for (const cap of [0, 10, 30, 60]) {
    const pace = new FramePacing();
    const clock = new SimClock(.05);
    clock.setSpeed(2);
    let frames = 0, ticks = 0;
    for (let i = 0; i < 10 * hz; i++) {
      ticks += clock.advance(1 / hz);
      if (pace.due(i * 1000 / hz, cap)) frames++;
    }
    expect(frames).toBe(10 * (cap || hz));
    expect(ticks + clock.alpha).toBeCloseTo(400);
  }
});

it('wakes on input or a setting change without a catch-up burst after a stall', () => {
  const p = new FramePacing();
  expect(p.due(0, 10)).toBe(true);
  expect(p.due(8, 10)).toBe(false);
  expect(p.due(9, 60)).toBe(true);
  expect(p.due(3000, 60)).toBe(true);
  expect(p.due(3005, 60)).toBe(false);
  expect(p.due(3010, 0)).toBe(true);
  expect(sanitizeSettings({frameLimit: 0}).frameLimit).toBe(0);
  expect(sanitizeSettings({frameLimit: 30}).frameLimit).toBe(30);
  expect(sanitizeSettings({frameLimit: -1}).frameLimit).toBe(60);
});
