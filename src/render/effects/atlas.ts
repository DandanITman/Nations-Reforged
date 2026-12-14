// Soft sprites for smoke, dust, flashes and glows, drawn once on a canvas (no image files).
// One row of square frames. RGB is a grey shading factor and alpha is the shape; layers tint them.

import * as THREE from 'three';
import { Rng } from '../../core/rng';

export const ATLAS_FRAMES = 5;
/** Lumpy cloud puffs (two shapes for variety). */
export const FRAME_PUFF = 0;
export const FRAME_PUFF2 = 1;
/** Star burst with a hot core, for muzzle flashes. */
export const FRAME_FLASH = 2;
/** Plain soft round dot, for glows and spray. */
export const FRAME_DOT = 3;
/** Four-pointed twinkle, for golden sparkles (trade, age-up). */
export const FRAME_TWINKLE = 4;

const SIZE = 128;

/** A radial blob, lit from above (the highlight sits a little high). */
function blob(g: CanvasRenderingContext2D, x: number, y: number, r: number, a: number): void {
  const grad = g.createRadialGradient(x, y - r * 0.3, r * 0.05, x, y, r);
  grad.addColorStop(0, `rgba(255,255,255,${a})`);
  grad.addColorStop(0.55, `rgba(228,228,228,${a * 0.62})`);
  grad.addColorStop(1, 'rgba(205,205,205,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

function puff(g: CanvasRenderingContext2D, ox: number, seed: number): void {
  const rng = new Rng(seed);
  const c = SIZE / 2;
  blob(g, ox + c, c, SIZE * 0.34, 0.5);
  for (let i = 0; i < 10; i++) {
    const a = rng.next() * Math.PI * 2;
    const r = rng.range(0.04, 0.19) * SIZE;
    blob(g, ox + c + Math.cos(a) * r, c + Math.sin(a) * r, rng.range(0.13, 0.23) * SIZE, rng.range(0.22, 0.42));
  }
}

function flash(g: CanvasRenderingContext2D, ox: number): void {
  const c = SIZE / 2;
  const x = ox + c;
  const rng = new Rng(91);
  g.save();
  g.globalCompositeOperation = 'lighter';
  // Spikes: thin triangles fading outward.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rng.range(-0.25, 0.25);
    const len = rng.range(0.28, 0.46) * SIZE;
    const w = rng.range(0.04, 0.07) * SIZE;
    const ex = x + Math.cos(a) * len;
    const ey = c + Math.sin(a) * len;
    const grad = g.createLinearGradient(x, c, ex, ey);
    grad.addColorStop(0, 'rgba(255,255,255,0.75)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x + Math.cos(a + Math.PI / 2) * w, c + Math.sin(a + Math.PI / 2) * w);
    g.lineTo(ex, ey);
    g.lineTo(x + Math.cos(a - Math.PI / 2) * w, c + Math.sin(a - Math.PI / 2) * w);
    g.closePath();
    g.fill();
  }
  // Hot core.
  const core = g.createRadialGradient(x, c, 0, x, c, SIZE * 0.36);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.18, 'rgba(255,255,255,0.95)');
  core.addColorStop(0.45, 'rgba(200,200,200,0.4)');
  core.addColorStop(1, 'rgba(160,160,160,0)');
  g.fillStyle = core;
  g.beginPath();
  g.arc(x, c, SIZE * 0.36, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function dot(g: CanvasRenderingContext2D, ox: number): void {
  const c = SIZE / 2;
  const grad = g.createRadialGradient(ox + c, c, 0, ox + c, c, SIZE * 0.46);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(ox + c, c, SIZE * 0.46, 0, Math.PI * 2);
  g.fill();
}

/** A thin ray from the frame centre at angle `a`, fading outward. */
function ray(g: CanvasRenderingContext2D, x: number, y: number, a: number, len: number, w: number, alpha: number): void {
  const ex = x + Math.cos(a) * len;
  const ey = y + Math.sin(a) * len;
  const grad = g.createLinearGradient(x, y, ex, ey);
  grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(x + Math.cos(a + Math.PI / 2) * w, y + Math.sin(a + Math.PI / 2) * w);
  g.lineTo(ex, ey);
  g.lineTo(x + Math.cos(a - Math.PI / 2) * w, y + Math.sin(a - Math.PI / 2) * w);
  g.closePath();
  g.fill();
}

/** Twinkle: four long rays, four short diagonal ones and a small hot core. */
function twinkle(g: CanvasRenderingContext2D, ox: number): void {
  const c = SIZE / 2;
  const x = ox + c;
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) ray(g, x, c, (i * Math.PI) / 2, SIZE * 0.46, SIZE * 0.035, 0.95);
  for (let i = 0; i < 4; i++) ray(g, x, c, Math.PI / 4 + (i * Math.PI) / 2, SIZE * 0.2, SIZE * 0.025, 0.5);
  const core = g.createRadialGradient(x, c, 0, x, c, SIZE * 0.17);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = core;
  g.beginPath();
  g.arc(x, c, SIZE * 0.17, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** Draw the atlas. Needs a DOM (call from render code only). */
export function makeEffectAtlas(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE * ATLAS_FRAMES;
  canvas.height = SIZE;
  const g = canvas.getContext('2d');
  if (g !== null) {
    puff(g, FRAME_PUFF * SIZE, 17);
    puff(g, FRAME_PUFF2 * SIZE, 4242);
    flash(g, FRAME_FLASH * SIZE);
    dot(g, FRAME_DOT * SIZE);
    twinkle(g, FRAME_TWINKLE * SIZE);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
