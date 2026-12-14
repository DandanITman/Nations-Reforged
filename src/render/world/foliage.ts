// Foliage texture atlas for the trees (play-test round 10, docs/FOLIAGE_PROMPTS.md). One 1024 px canvas holds
// every leaf and bark picture the tree meshes sample (world/trees.ts), so all trees share one material:
//
//   +-----------+-----------+
//   | broad A   | broad B   |   leaf clusters with alpha (512 px each)
//   +-----------+-----+-----+
//   | needles   |birch|     |   needle spray: base at the left, tip at the right; birch: small leaves
//   |           +--+--+bark |   two opaque leaf masses (broadleaf, pine) for the solid crown cores
//   |           |mb|mp|     |   bark: opaque, grain running up
//   +-----------+--+--+-----+
//
// The pictures are painted on the canvas at start (deterministic brush strokes), so the game works with no
// files. A PNG at src/assets/foliage/<name>.png replaces its cell once it loads (FOLIAGE_FILES). The shader
// uses the texture's brightness (normalised by FOLIAGE_GAIN to an average of 1) and a little of its hue, so
// the map's biome colours (instance colours) stay the colour of the trees whatever the files look like.

import * as THREE from 'three';
import { rnd } from './noise';

/** Atlas side in pixels. */
export const ATLAS_SIZE = 1024;

/** A cell of the atlas in canvas pixels (y down). */
export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const CELLS = {
  broadA: { x: 0, y: 0, w: 512, h: 512 },
  broadB: { x: 512, y: 0, w: 512, h: 512 },
  needles: { x: 0, y: 512, w: 512, h: 512 },
  birch: { x: 512, y: 512, w: 256, h: 256 },
  massBroad: { x: 512, y: 768, w: 128, h: 256 },
  massPine: { x: 640, y: 768, w: 128, h: 256 },
  bark: { x: 768, y: 512, w: 256, h: 512 },
} as const satisfies Record<string, Cell>;

/** The bark cell starts at this u and ends at this v (the shader tells bark from leaves by uv). */
export const BARK_U = CELLS.bark.x / ATLAS_SIZE;
export const BARK_V = 1 - CELLS.bark.y / ATLAS_SIZE;

/** Pixels kept clear of each cell edge when sampling, so mip levels bleed less from the neighbours. */
const PAD = 6;

/** Texture uv of a point (s across, t up, both 0..1) in a cell. */
export function cellUV(c: Cell, s: number, t: number): [number, number] {
  const x = c.x + PAD + s * (c.w - 2 * PAD);
  const y = c.y + PAD + (1 - t) * (c.h - 2 * PAD);
  return [x / ATLAS_SIZE, 1 - y / ATLAS_SIZE];
}

/**
 * Shader uniform: x leaf brightness gain, y bark brightness gain (1 / the mean linear brightness of the
 * leaf and bark pixels), z share of the texture's own hue kept (the rest is its brightness only).
 */
export const FOLIAGE_GAIN = { value: new THREE.Vector3(1, 1, 0.3) };

/** Optional painted files (docs/FOLIAGE_PROMPTS.md), by file name without .png, and the cell each fills. */
export const FOLIAGE_FILES: Record<string, keyof typeof CELLS> = {
  leaves_broadleaf: 'broadA',
  leaves_broadleaf2: 'broadB',
  needles_pine: 'needles',
  leaves_birch: 'birch',
  bark: 'bark',
};

const FILES = import.meta.glob('../../assets/foliage/*.png', { eager: true, query: '?url', import: 'default' }) as Record<
  string,
  string
>;

/** URL of a painted foliage file, or null when there is none. */
export function foliageFile(name: string): string | null {
  for (const path in FILES) if (path.endsWith(`/${name}.png`)) return FILES[path]!;
  return null;
}

// ---- Painting ----

type Ctx = CanvasRenderingContext2D;

const rgb = (r: number, g: number, b: number): string => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;

/** One leaf: a pointed oval from (x, y) along `ang`, its lit half a little lighter. */
function leaf(ctx: Ctx, x: number, y: number, len: number, wid: number, ang: number, tone: number, warm: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.42, -wid, len, 0);
  ctx.quadraticCurveTo(len * 0.42, wid, 0, 0);
  ctx.fillStyle = rgb(tone * (0.86 + warm), tone, tone * (0.68 - warm * 0.5));
  ctx.fill();
  // The upper half catches more light: a lighter, warmer facet.
  ctx.beginPath();
  ctx.moveTo(len * 0.04, 0);
  ctx.quadraticCurveTo(len * 0.42, -wid * 0.92, len * 0.96, 0);
  ctx.closePath();
  const t2 = Math.min(255, tone * 1.16);
  ctx.fillStyle = rgb(t2 * (0.9 + warm), t2, t2 * (0.66 - warm * 0.5));
  ctx.fill();
  // Midrib.
  ctx.strokeStyle = rgb(tone * 0.62, tone * 0.66, tone * 0.45);
  ctx.lineWidth = Math.max(0.6, wid * 0.12);
  ctx.beginPath();
  ctx.moveTo(len * 0.05, 0);
  ctx.lineTo(len * 0.85, 0);
  ctx.stroke();
  ctx.restore();
}

/**
 * A puffy leaf cluster filling a cell: `lobes` overlapping round clumps of many small leaves (`len` and
 * `wid` of the cell), each clump lit on its top left and dark on its lower right, and the whole cluster
 * lighter toward the top, so a card reads as a soft lumpy ball of leaves. A few thin twigs show in the gaps.
 */
function cluster(ctx: Ctx, c: Cell, lobes: number, len: number, wid: number, seed: number): void {
  const side = Math.min(c.w, c.h);
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  const L = len * side;
  const W = wid * side;
  const R = side * 0.5 - PAD - L * 0.6;
  ctx.save();
  ctx.beginPath();
  ctx.rect(c.x + 2, c.y + 2, c.w - 4, c.h - 4);
  ctx.clip();
  ctx.strokeStyle = rgb(62, 54, 42);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + rnd(k, 0, seed);
    ctx.lineWidth = 2 + 2 * rnd(k, 1, seed);
    ctx.beginPath();
    ctx.moveTo(cx, cy + R * 0.2);
    ctx.quadraticCurveTo(cx + Math.cos(a) * R * 0.3, cy + Math.sin(a) * R * 0.2, cx + Math.cos(a) * R * 0.7, cy + Math.sin(a) * R * 0.7);
    ctx.stroke();
  }
  // Clumps: one in the middle, the rest around it, painted bottom first so upper clumps overlap them.
  const clumps: [number, number, number][] = [[cx, cy, R * 0.55]];
  for (let k = 1; k < lobes; k++) {
    const a = ((k - 1) / (lobes - 1)) * Math.PI * 2 + (rnd(k, 2, seed) - 0.5) * 0.6;
    const rs = R * (0.36 + 0.12 * rnd(k, 3, seed));
    const d = R - rs;
    clumps.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d, rs]);
  }
  clumps.sort((p, q) => q[1] - p[1]);
  clumps.forEach(([x0, y0, rs], k) => {
    const n = Math.round(((Math.PI * rs * rs) / (0.6 * L * W)) * 1.5);
    // Deep leaves first, the lit rim last.
    for (let i = 0; i < n; i++) {
      const id = k * 4096 + i;
      const f = i / n;
      const r = rs * Math.sqrt(0.15 + 0.85 * rnd(id, 4, seed)) * (0.55 + 0.45 * f);
      const a = rnd(id, 5, seed) * Math.PI * 2;
      const x = x0 + Math.cos(a) * r;
      const y = y0 + Math.sin(a) * r;
      // Light from the top left on the clump, and the whole cluster lighter toward its top.
      const lit = (-(x - x0) * 0.6 - (y - y0) * 0.8) / rs;
      const high = (cy - y) / R;
      const tone = Math.max(60, Math.min(225, 128 + 55 * lit * (0.4 + 0.6 * f) + 22 * high + 46 * (f - 0.5) + 24 * (rnd(id, 6, seed) - 0.5)));
      const warm = (rnd(id, 7, seed) - 0.45) * 0.14 + Math.max(0, lit) * 0.05;
      const s = 0.75 + 0.5 * rnd(id, 8, seed);
      leaf(ctx, x, y, L * s, W * s, rnd(id, 9, seed) * Math.PI * 2, tone, warm);
    }
  });
  ctx.restore();
}

/**
 * A needle bough: a twig from the left edge (base) to the right (tip) with side shoots, dense needles all
 * along, dark underneath and light on top, with pale fresh tips.
 */
function needles(ctx: Ctx, c: Cell, seed: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(c.x + 2, c.y + 2, c.w - 4, c.h - 4);
  ctx.clip();
  const x0 = c.x + PAD;
  const x1 = c.x + c.w - PAD * 3;
  const cy = c.y + c.h / 2;
  const span = x1 - x0;
  const twig = (ax: number, ay: number, bx: number, by: number, len: number, pass: number, id: number): void => {
    const steps = Math.max(4, Math.round(Math.hypot(bx - ax, by - ay) / 3));
    const dir = Math.atan2(by - ay, bx - ax);
    ctx.strokeStyle = rgb(70, 60, 46);
    ctx.lineWidth = pass === 0 ? 4 : 2.5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    for (let s = 0; s < steps; s++) {
      const f = s / steps;
      const px = ax + (bx - ax) * f;
      const py = ay + (by - ay) * f;
      // Needles shorten toward the tip; the last part is fresh, pale growth.
      const nl = len * (1 - 0.45 * f) * (0.8 + 0.4 * rnd(id * 131 + s, 0, seed));
      for (const side of [-1, 1]) {
        const a = dir + side * (0.6 + 0.35 * rnd(id * 131 + s, side + 2, seed));
        const base = pass === 0 ? 105 : pass === 1 ? 165 : 205;
        const tone = Math.min(235, base * (0.85 + 0.3 * rnd(id * 131 + s, side + 5, seed)) + (f > 0.75 ? 30 : 0));
        ctx.strokeStyle = rgb(tone * 0.84, tone, tone * 0.74);
        ctx.lineWidth = pass === 2 ? 1.6 : 2.2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a) * nl, py + Math.sin(a) * nl);
        ctx.stroke();
      }
    }
  };
  // A fan of three boughs from the base (the middle one longest), each a twig with side shoots on both
  // sides, so the outline is ragged. Three passes: a dark under-layer, the body, then light needles on
  // the upper side only.
  const shoots = 12;
  for (let pass = 0; pass < 3; pass++) {
    const lift = pass === 2 ? -4 : 0;
    for (let fan = 0; fan < 3; fan++) {
      const turn = fan === 0 ? 0 : fan === 1 ? -0.32 : 0.3;
      const len = fan === 0 ? 1 : 0.72;
      const ex = x0 + span * len * Math.cos(turn);
      const ey = cy + span * len * Math.sin(turn) + 6 + lift;
      twig(x0, cy + lift, ex, ey, c.h * 0.075, pass, fan * 40);
      for (let k = 0; k < shoots; k++) {
        const f = 0.12 + (0.8 * k) / shoots;
        const side = k % 2 === 0 ? -1 : 1;
        if (pass === 2 && side > 0 && rnd(k + fan * 40, 4, seed) < 0.6) continue;
        const ax = x0 + (ex - x0) * f;
        const ay = cy + lift + (ey - cy - lift) * f;
        const reach = c.h * (fan === 0 ? 0.22 : 0.16) * Math.sin(Math.PI * (0.2 + 0.8 * (1 - f))) * (0.7 + 0.5 * rnd(k + fan * 40, 1, seed));
        const dir = Math.atan2(ey - cy - lift, ex - x0) + side * (0.7 + 0.3 * rnd(k + fan * 40, 2, seed));
        twig(ax, ay, ax + Math.cos(dir) * reach, ay + Math.sin(dir) * reach, c.h * 0.06, pass, fan * 40 + k + 1);
      }
    }
  }
  ctx.restore();
}

/** An opaque mass: a dark fill covered by `n` leaves (or needles when `needle`), for the solid crown cores. */
function mass(ctx: Ctx, c: Cell, n: number, needle: boolean, seed: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(c.x, c.y, c.w, c.h);
  ctx.clip();
  ctx.fillStyle = needle ? rgb(52, 62, 48) : rgb(66, 76, 54);
  ctx.fillRect(c.x, c.y, c.w, c.h);
  for (let i = 0; i < n; i++) {
    const x = c.x + rnd(i, 0, seed) * c.w;
    const y = c.y + rnd(i, 1, seed) * c.h;
    const a = rnd(i, 2, seed) * Math.PI * 2;
    // Small leaves and needles: the core is stretched over a whole crown.
    const tone = 85 + 100 * rnd(i, 3, seed);
    if (needle) {
      ctx.strokeStyle = rgb(tone * 0.84, tone, tone * 0.74);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9);
      ctx.stroke();
    } else {
      leaf(ctx, x, y, 11, 4.5, a, tone, 0.02);
    }
  }
  ctx.restore();
}

/** Bark: a mid fill, long wavy vertical strokes darker and lighter, a few short cracks across. */
function bark(ctx: Ctx, c: Cell, seed: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(c.x, c.y, c.w, c.h);
  ctx.clip();
  ctx.fillStyle = rgb(128, 118, 106);
  ctx.fillRect(c.x, c.y, c.w, c.h);
  for (let i = 0; i < 260; i++) {
    const x = c.x + rnd(i, 0, seed) * c.w;
    const y = c.y + rnd(i, 1, seed) * c.h - 60;
    const len = 60 + 220 * rnd(i, 2, seed);
    const dark = rnd(i, 3, seed) < 0.62;
    const t = dark ? 60 + 40 * rnd(i, 4, seed) : 150 + 40 * rnd(i, 4, seed);
    ctx.strokeStyle = rgb(t, t * 0.92, t * 0.82);
    ctx.lineWidth = 2 + 5 * rnd(i, 5, seed);
    const wob = (rnd(i, 6, seed) - 0.5) * 18;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + wob, y + len * 0.33, x - wob, y + len * 0.66, x + wob * 0.5, y + len);
    ctx.stroke();
  }
  ctx.strokeStyle = rgb(52, 46, 40);
  for (let i = 0; i < 40; i++) {
    const x = c.x + rnd(i, 7, seed) * c.w;
    const y = c.y + rnd(i, 8, seed) * c.h;
    ctx.lineWidth = 2 + 2 * rnd(i, 9, seed);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 10 + 18 * rnd(i, 10, seed), y + (rnd(i, 11, seed) - 0.5) * 6);
    ctx.stroke();
  }
  ctx.restore();
}

/** Paints a cell's picture again from the canvas brushes. */
function paintCell(ctx: Ctx, key: keyof typeof CELLS): void {
  const c = CELLS[key];
  ctx.clearRect(c.x, c.y, c.w, c.h);
  if (key === 'broadA') cluster(ctx, c, 7, 0.07, 0.028, 0x51a3);
  else if (key === 'broadB') cluster(ctx, c, 6, 0.085, 0.034, 0x7b21);
  else if (key === 'birch') cluster(ctx, c, 6, 0.1, 0.042, 0x2c47);
  else if (key === 'needles') needles(ctx, c, 0x3e19);
  else if (key === 'massBroad') mass(ctx, c, 1400, false, 0x6a0d);
  else if (key === 'massPine') mass(ctx, c, 2200, true, 0x1f83);
  else bark(ctx, c, 0x4c2b);
}

/** Mean linear brightness of the opaque pixels of some cells. */
function meanLum(data: Uint8ClampedArray, cells: readonly Cell[]): number {
  let sum = 0;
  let n = 0;
  for (const c of cells) {
    // Every 2nd pixel each way is plenty.
    for (let y = c.y; y < c.y + c.h; y += 2) {
      for (let x = c.x; x < c.x + c.w; x += 2) {
        const o = (y * ATLAS_SIZE + x) * 4;
        if (data[o + 3]! < 128) continue;
        const r = (data[o]! / 255) ** 2.2;
        const g = (data[o + 1]! / 255) ** 2.2;
        const b = (data[o + 2]! / 255) ** 2.2;
        sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        n++;
      }
    }
  }
  return n > 0 ? sum / n : 0.25;
}

/** Brightness gains (leaf, bark) that bring the average leaf and bark pixel to 1. */
function updateGain(data: Uint8ClampedArray): void {
  const leafMean = meanLum(data, [CELLS.broadA, CELLS.broadB, CELLS.needles, CELLS.birch]);
  const barkMean = meanLum(data, [CELLS.bark]);
  FOLIAGE_GAIN.value.set(1 / Math.max(0.02, leafMean), 1 / Math.max(0.02, barkMean), FOLIAGE_GAIN.value.z);
}

/**
 * Copies the canvas into the texture's pixels (rows flipped, so v runs up) and gives every clear pixel its
 * cell's average leaf colour. A canvas keeps no colour under clear pixels, and filtering would then pull
 * black into every leaf edge (a dark fringe); the average colour blends in unseen.
 */
function upload(ctx: Ctx, out: Uint8Array): void {
  const data = ctx.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE).data;
  updateGain(data);
  for (const c of Object.values(CELLS)) {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let y = c.y; y < c.y + c.h; y += 2) {
      for (let x = c.x; x < c.x + c.w; x += 2) {
        const o = (y * ATLAS_SIZE + x) * 4;
        if (data[o + 3]! < 200) continue;
        r += data[o]!;
        g += data[o + 1]!;
        b += data[o + 2]!;
        n++;
      }
    }
    if (n > 0) {
      r /= n;
      g /= n;
      b /= n;
    }
    for (let y = c.y; y < c.y + c.h; y++) {
      const row = (ATLAS_SIZE - 1 - y) * ATLAS_SIZE;
      for (let x = c.x; x < c.x + c.w; x++) {
        const o = (y * ATLAS_SIZE + x) * 4;
        const t = (row + x) * 4;
        const a = data[o + 3]!;
        // Faint edge pixels carry little colour of their own: lean them to the average too.
        const k = a >= 128 ? 1 : a / 128;
        out[t] = data[o]! * k + r * (1 - k);
        out[t + 1] = data[o + 1]! * k + g * (1 - k);
        out[t + 2] = data[o + 2]! * k + b * (1 - k);
        out[t + 3] = a;
      }
    }
  }
}

/** The masses are leaves on a dark fill: rebuilt from the leaf cells when a file replaces them. */
function remass(ctx: Ctx, from: Cell, to: Cell, dark: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(to.x, to.y, to.w, to.h);
  ctx.clip();
  ctx.fillStyle = dark;
  ctx.fillRect(to.x, to.y, to.w, to.h);
  // Two rows of the cluster, shrunk to the mass's width, overlapping.
  const s = to.w * 1.3;
  for (let k = 0; k < 4; k++) ctx.drawImage(ctx.canvas, from.x, from.y, from.w, from.h, to.x - s * 0.15 + (k % 2) * to.w * 0.1, to.y - s * 0.15 + k * (to.h / 3.2), s, s);
  ctx.restore();
}

let atlas: THREE.DataTexture | null = null;

/**
 * The shared foliage atlas texture (null outside a browser, e.g. in tests). Painted on first use; any
 * painted files found replace their cells as they load.
 */
export function foliageAtlas(): THREE.Texture | null {
  if (atlas !== null) return atlas;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx === null) return null;
  for (const key of Object.keys(CELLS) as (keyof typeof CELLS)[]) paintCell(ctx, key);
  const pixels = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  upload(ctx, pixels);
  const tex = new THREE.DataTexture(pixels, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.name = 'foliage-atlas';
  atlas = tex;
  loadFiles(ctx, tex, pixels);
  return tex;
}

/** Draws each painted file found into its cell when it loads (one broadleaf file fills both broad cells). */
function loadFiles(ctx: Ctx, tex: THREE.DataTexture, pixels: Uint8Array): void {
  const second = foliageFile('leaves_broadleaf2') !== null;
  for (const name in FOLIAGE_FILES) {
    const url = foliageFile(name);
    if (url === null) continue;
    const img = new Image();
    img.onload = () => {
      const key = FOLIAGE_FILES[name]!;
      const c = CELLS[key];
      ctx.clearRect(c.x, c.y, c.w, c.h);
      ctx.drawImage(img, c.x, c.y, c.w, c.h);
      if (key === 'broadA' && !second) {
        // The second broad cell gets the same picture, mirrored.
        const b = CELLS.broadB;
        ctx.clearRect(b.x, b.y, b.w, b.h);
        ctx.save();
        ctx.translate(b.x + b.w, b.y);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 0, 0, b.w, b.h);
        ctx.restore();
      }
      if (key === 'broadA') remass(ctx, CELLS.broadA, CELLS.massBroad, rgb(66, 76, 54));
      if (key === 'needles') remass(ctx, CELLS.needles, CELLS.massPine, rgb(52, 62, 48));
      upload(ctx, pixels);
      tex.needsUpdate = true;
    };
    img.src = url;
  }
}
