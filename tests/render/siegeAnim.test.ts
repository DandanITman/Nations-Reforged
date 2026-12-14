// Siege engine animation curves (docs/TECH.md 23.4): pure functions of the time since the shot and
// the reload progress. Checks the key poses and that every curve is continuous where phases meet.

import { describe, expect, it } from 'vitest';
import {
  ARM_LOAD,
  armAngle,
  armLoaded,
  BOLT_LOAD,
  boltDraw,
  boltLoaded,
  boltSlider,
  ladderAngle,
  RAM_STRIKE,
  ramSwing,
  SLING_FLOOR,
  slingAngle,
  SNAP_TIME,
  weightSwing,
  windShare,
} from '../../src/render/units/artillery/engineAnim';
import { groundSling } from '../../src/render/units/artillery/enginePose';
import { buildPiece } from '../../src/render/units/artillery/gunModels';
import type { ArmRig } from '../../src/render/units/artillery/rig';

const arm = (key: 'trebuchet' | 'ishihajiki' | 'warwolf'): ArmRig => buildPiece(key).rig as ArmRig;

/** Largest jump of f between samples `step` apart over [a, b]. */
function maxJump(f: (t: number) => number, a: number, b: number, step: number): number {
  let worst = 0;
  let prev = f(a);
  for (let t = a + step; t <= b; t += step) {
    const v = f(t);
    worst = Math.max(worst, Math.abs(v - prev));
    prev = v;
  }
  return worst;
}

describe('bolt thrower cycle', () => {
  it('is drawn and loaded before the first shot, snaps on the shot, winds over the reload', () => {
    expect(boltDraw(-1, 1)).toBe(1);
    expect(boltSlider(-1, 1)).toBe(1);
    expect(boltLoaded(-1, 1)).toBe(true);
    expect(boltDraw(SNAP_TIME, 0)).toBeLessThanOrEqual(0.001);
    expect(boltLoaded(0.2, 0.1)).toBe(false);
    // The string shivers a little after the snap and settles straight.
    expect(Math.abs(boltDraw(SNAP_TIME + 0.03, 0.01))).toBeLessThan(0.13);
    expect(Math.abs(boltDraw(1, 0.1))).toBeLessThan(1e-3);
    // The slider runs forward to the string, then the winch draws both back.
    expect(boltSlider(1, 0.2)).toBe(0);
    let last = -1;
    for (let p = 0.24; p <= 1; p += 0.02) {
      const d = boltDraw(5, p);
      expect(d).toBeGreaterThanOrEqual(last - 1e-9);
      expect(boltSlider(5, p)).toBeCloseTo(d, 9);
      last = d;
    }
    expect(boltDraw(5, 1)).toBe(1);
    expect(boltLoaded(5, BOLT_LOAD)).toBe(true);
    expect(maxJump((p) => boltSlider(5, p), 0, 1, 0.001)).toBeLessThan(0.02);
  });
});

describe('trebuchet cycle', () => {
  it('swings a counterweight arm up and over, settles it, then winds it back to cocked', () => {
    const r = arm('trebuchet');
    expect(armAngle(r, -1, 1)).toBe(r.cocked);
    expect(armAngle(r, 0, 0)).toBeCloseTo(r.cocked, 9);
    expect(armAngle(r, r.swing, 0)).toBeCloseTo(r.top, 9);
    expect(r.top).toBeGreaterThan(Math.PI / 2);
    // Rocking about the vertical, settled a few seconds on.
    expect(Math.abs(armAngle(r, r.swing + 6, 0.05) - Math.PI / 2)).toBeLessThan(0.01);
    // Wound down over the reload: monotonic toward cocked once settled.
    let last = armAngle(r, 8, 0.12);
    for (let p = 0.12; p <= 1; p += 0.02) {
      const a = armAngle(r, 8 + p * 30, p);
      expect(a).toBeLessThanOrEqual(last + 1e-9);
      last = a;
    }
    expect(armAngle(r, 40, 1)).toBeCloseTo(r.cocked, 9);
    expect(windShare(0)).toBe(0);
    expect(windShare(1)).toBe(1);
    // Continuous through the swing and into the rocking.
    expect(maxJump((e) => armAngle(r, e, 0), 0, 4, 0.002)).toBeLessThan(0.03);
  });

  it('snaps a traction arm, holds it, lets it fall back onto its stop', () => {
    const r = arm('ishihajiki');
    expect(r.traction).toBe(true);
    expect(armAngle(r, r.swing, 0)).toBeCloseTo(r.top, 9);
    expect(armAngle(r, r.swing + 0.2, 0)).toBeCloseTo(r.top, 9);
    const back = armAngle(r, r.swing + 3, 0.2);
    expect(back).toBeGreaterThanOrEqual(r.cocked);
    expect(back - r.cocked).toBeLessThan(0.01);
    expect(maxJump((e) => armAngle(r, e, 0.1), 0, 4, 0.002)).toBeLessThan(0.05);
  });

  it('whips the sling round over the top and lets the empty pouch hang', () => {
    for (const key of ['trebuchet', 'warwolf', 'ishihajiki'] as const) {
      const r = arm(key);
      const T = r.swing;
      const sling = (e: number): number => slingAngle(r, e, armAngle(r, e, 0));
      // Laid along the trough before the shot.
      expect(Math.cos(slingAngle(r, -1, r.cocked)), key).toBeGreaterThan(0.95);
      // At the release it points up and forward, ahead of the arm.
      const rel = sling(T * r.releaseU);
      expect(Math.sin(rel), key).toBeGreaterThan(0.2);
      expect(Math.cos(rel), key).toBeGreaterThan(0.2);
      // Continuous at the end of the swing (in sine and cosine), then hanging.
      expect(Math.abs(Math.sin(sling(T - 1e-6)) - Math.sin(sling(T + 1e-6))), key).toBeLessThan(1e-3);
      expect(Math.abs(Math.cos(sling(T - 1e-6)) - Math.cos(sling(T + 1e-6))), key).toBeLessThan(1e-3);
      expect(Math.sin(sling(T + 5)), key).toBeLessThan(-0.99);
      expect(armLoaded(1, 0.5)).toBe(false);
      expect(armLoaded(30, ARM_LOAD)).toBe(true);
    }
  });

  it('keeps the pouch off the ground and the counterweight swinging only after the shot', () => {
    const r = arm('trebuchet');
    for (const tipY of [0.3, 0.8, 2, 5]) {
      for (let s = -Math.PI; s <= Math.PI; s += 0.1) {
        const g = groundSling(s, tipY, r.sling);
        expect(tipY + r.sling * Math.sin(g)).toBeGreaterThan(SLING_FLOOR - 1e-9);
      }
    }
    expect(weightSwing(r, -1)).toBe(0);
    expect(Math.abs(weightSwing(r, r.swing / 2))).toBeGreaterThan(0.3);
    expect(Math.abs(weightSwing(r, r.swing + 8))).toBeLessThan(0.01);
  });
});

describe('ram and ladder curves', () => {
  it('ram: from where it hung into the strike, rebound, then drawn back', () => {
    const back = -0.5;
    const strike = 0.12;
    expect(ramSwing(-1, 0, strike, back)).toBe(back);
    expect(ramSwing(0, back, strike, back)).toBe(back);
    expect(ramSwing(RAM_STRIKE, back, strike, back)).toBeCloseTo(strike, 9);
    expect(ramSwing(RAM_STRIKE + 0.2, back, strike, back)).toBeLessThan(strike);
    expect(ramSwing(10, back, strike, back)).toBeCloseTo(back, 9);
    expect(maxJump((e) => ramSwing(e, back, strike, back), 0, 6, 0.002)).toBeLessThan(0.03);
    // Not ready: it hangs at rest after the blow.
    expect(ramSwing(10, back, strike, 0)).toBe(0);
  });

  it('ladder: lying back on its cart at 0, leaning on the wall at 1', () => {
    const lean = 1.2;
    expect(ladderAngle(0, lean)).toBeCloseTo(Math.PI, 9);
    expect(ladderAngle(1, lean)).toBeCloseTo(lean, 9);
    expect(ladderAngle(0.5, lean)).toBeCloseTo((Math.PI + lean) / 2, 9);
  });
});
