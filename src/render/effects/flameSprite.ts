// Flame flipbook (play-test round 12): frames of one flame tongue drawn at load time from domain-warped
// fractal noise that scrolls upward and loops (the noise wraps in y over the loop), so the frames play
// round without a jump. Each texel holds the flame's heat (red) and coverage (alpha); the shader turns
// heat into colour. Coverage is soft everywhere and exactly 0 on every edge of every frame, so a quad
// never shows a hard silhouette. Plain TypeScript, no three.js, no DOM: tests read the frames directly.

/** Frames in the loop, and the size of one frame (texels). */
export const FLAME_FRAMES = 16;
export const FLAME_W = 48;
export const FLAME_H = 96;
/** Noise cells the flame rises through in one loop (the noise wraps in y with this period). */
const RISE = 4;

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca77);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae3d);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t: number): number => t * t * (3 - 2 * t);

/** Value noise, wrapping in y with period `py` cells. */
function noise(x: number, y: number, py: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const y0 = ((yi % py) + py) % py;
  const y1 = (y0 + 1) % py;
  const a = hash(xi, y0, seed);
  const b = hash(xi + 1, y0, seed);
  const c = hash(xi, y1, seed);
  const d = hash(xi + 1, y1, seed);
  const u = fade(fx);
  const v = fade(fy);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Three octaves, each wrapping in y (periods py, 2 py, 4 py), about 0 to 1. */
function fbm(x: number, y: number, py: number, seed: number): number {
  const v = 0.5 * noise(x, y, py, seed) + 0.25 * noise(x * 2 + 17.3, y * 2, py * 2, seed + 1) + 0.125 * noise(x * 4 + 41.9, y * 4, py * 4, seed + 2);
  return v / 0.875;
}

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Heat (0 to 1) and coverage (0 to 1) of the flame at (u, v) of a frame (v = 0 at the base) at loop
 * phase `phase` (0 to 1), into `out`. Edge windows are applied by the caller (they depend on texels).
 */
export function flameAt(u: number, v: number, phase: number, out: { heat: number; alpha: number }): void {
  // Noise rising through the tongue, warped by a coarser noise so the licks curl and split.
  const ny = v * 2.2 - phase * RISE;
  const n1 = fbm(u * 3 + 3.1, ny, RISE, 11);
  const n2 = fbm(u * 5 + n1 * 1.6, ny * 2 + n1 * 1.2 - phase * RISE, RISE * 2, 29);
  // The tongue wavers more the higher it goes.
  const x = u - 0.5 - (n1 - 0.5) * 0.5 * v;
  const half = 0.34 * Math.pow(Math.max(0, 1 - v), 0.8) * (0.75 + 0.25 * smooth(0, 0.2, v)) + 0.03;
  const across = Math.exp(-1.8 * (x / half) * (x / half));
  const body = across * smooth(0.01, 0.19, v);
  // Hot low and in the middle; the noise eats the upper part into separate licks.
  // Finer vertical folds break up the crown while keeping a continuous hot base.
  const fold = noise(u * 8 + 0.38 * n2, ny * 2 + n1, RISE * 2, 57);
  let heat = body * (1.0 - 0.88 * v) * (0.24 + 1.42 * n2) - 0.09 - 0.25 * v * (1 - n2)
    + across * (fold - 0.5) * (0.14 + v * 0.31);
  heat = heat < 0 ? 0 : heat > 1 ? 1 : heat;
  out.heat = heat;
  out.alpha = smooth(0.0, 0.4, heat);
}

/**
 * The flipbook as one row of FLAME_FRAMES frames, RGBA bytes, (FLAME_FRAMES x FLAME_W) by FLAME_H, row 0
 * at the base of the flame: red is heat, alpha is coverage (green and blue 0). Edges fade to exactly 0
 * over a few texels (more at the top, where the licks break off).
 */
export function makeFlameFrames(): Uint8Array {
  const W = FLAME_FRAMES * FLAME_W;
  const data = new Uint8Array(W * FLAME_H * 4);
  const out = { heat: 0, alpha: 0 };
  for (let f = 0; f < FLAME_FRAMES; f++) {
    const phase = f / FLAME_FRAMES;
    for (let j = 0; j < FLAME_H; j++) {
      const v = (j + 0.5) / FLAME_H;
      const ey = Math.min(smooth(0, 12, j), smooth(0, 14, FLAME_H - 1 - j));
      for (let i = 0; i < FLAME_W; i++) {
        const ex = Math.min(smooth(0, 9, i), smooth(0, 9, FLAME_W - 1 - i));
        const win = ex * ey;
        let heat = 0;
        let alpha = 0;
        if (win > 0) {
          flameAt((i + 0.5) / FLAME_W, v, phase, out);
          heat = out.heat * win;
          alpha = out.alpha * win;
        }
        const p = (j * W + f * FLAME_W + i) * 4;
        data[p] = Math.round(heat * 255);
        data[p + 3] = Math.round(alpha * 255);
      }
    }
  }
  return data;
}
