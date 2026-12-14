import { afterEach, describe, expect, it, vi } from 'vitest';
import { decayShake, RTSCamera, shakeOffset } from '../../src/render/camera/RTSCamera';
import { flatMap } from '../sim/helpers';

describe('camera shake', () => {
  it('bounds even stacked impacts in screen pixels and quiets them as the camera pulls out', () => {
    const pixels = (dist: number): number => shakeOffset(1, dist, 0) * 540 / (dist * Math.tan(Math.PI / 8));
    expect(pixels(15)).toBeLessThan(2.5);
    expect(pixels(80)).toBeLessThan(1);
    expect(pixels(150)).toBeLessThan(0.6);
    expect(shakeOffset(50, 15, 0)).toBe(shakeOffset(1, 15, 0));
  });

  it('grows with zoom distance, but slower than the distance', () => {
    const near = shakeOffset(1, 15, 0);
    const far = shakeOffset(1, 150, 0);
    expect(far).toBeGreaterThan(near);
    expect(far / near).toBeLessThan(10);
  });

  it('fades out as strategic zoom starts and never shakes on the war map', () => {
    expect(shakeOffset(1, 300, 1)).toBe(0);
    expect(shakeOffset(1, 260, 0.5)).toBe(0);
    const part = shakeOffset(1, 230, 0.1);
    expect(part).toBeGreaterThan(0);
    expect(part).toBeLessThan(shakeOffset(1, 230, 0));
  });

  it('dies away in about 0.25 s', () => {
    let level = 1;
    for (let t = 0; t < 0.25 - 1e-9; t += 1 / 60) level = decayShake(level, 1 / 60);
    expect(level).toBeLessThan(0.05);
    expect(decayShake(0.1, 0.25)).toBe(0);
    expect(shakeOffset(0, 50, 0)).toBe(0);
  });
});

describe('RTSCamera.addShake', () => {
  /** A camera on a flat map, with just enough browser globals for its event wiring. */
  function makeCamera(): RTSCamera {
    const noop = (): void => {};
    vi.stubGlobal('window', { addEventListener: noop, innerWidth: 1280, innerHeight: 720 });
    vi.stubGlobal('document', { addEventListener: noop, documentElement: { addEventListener: noop } });
    const dom = { addEventListener: noop, hasPointerCapture: () => false } as unknown as HTMLElement;
    const cam = new RTSCamera(dom, flatMap(200));
    cam.resize(1280, 720);
    cam.focus(100, 100, true);
    return cam;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('moves the view, keeps the height steady, and settles back after the decay', () => {
    const calm = makeCamera();
    const shaken = makeCamera();
    calm.update(1 / 60);
    shaken.update(1 / 60);
    const rest = shaken.camera.position.clone();

    shaken.addShake(1);
    calm.update(1 / 60);
    shaken.update(1 / 60);
    const first = shaken.camera.position.distanceTo(rest);
    expect(first).toBeGreaterThan(0);
    calm.update(1 / 60);
    shaken.update(1 / 60);
    expect(shaken.camera.position.distanceTo(rest)).toBeGreaterThan(first);
    // Height (and so strategicT, pan speed and audio) ignores the shake offset.
    expect(shaken.height).toBeCloseTo(calm.height, 9);
    expect(shaken.strategicT).toBe(calm.strategicT);

    for (let i = 0; i < 30; i++) {
      calm.update(1 / 60);
      shaken.update(1 / 60);
    }
    expect(shaken.camera.position.distanceTo(calm.camera.position)).toBeLessThan(1e-9);
  });

  it.each([20, 40, 60])('keeps consecutive frames steady in a sustained barrage at %i fps', (fps) => {
    const cam = makeCamera();
    cam.resize(1920, 1080);
    const previous = cam.target.clone().project(cam.camera);
    let peakStep = 0;
    // A dense charge, a brief lull and another impact before the first one has faded.
    for (let i = 0; i < fps * 2; i++) {
      if (i < fps || i === Math.round(fps * 1.15)) cam.addShake(1);
      cam.update(1 / fps);
      const point = cam.target.clone().project(cam.camera);
      const step = Math.hypot(960 * (point.x - previous.x), 540 * (point.y - previous.y));
      peakStep = Math.max(peakStep, step);
      previous.copy(point);
    }
    expect(peakStep).toBeGreaterThan(0);
    expect(peakStep).toBeLessThan(0.65);
    expect(Math.hypot(previous.x, previous.y)).toBeLessThan(1e-9);
  });

  it('ignores zero, negative and NaN strengths', () => {
    const cam = makeCamera();
    cam.update(1 / 60);
    const rest = cam.camera.position.clone();
    cam.addShake(0);
    cam.addShake(-1);
    cam.addShake(Number.NaN);
    cam.update(1 / 60);
    expect(cam.camera.position.distanceTo(rest)).toBeLessThan(1e-9);
  });
});
