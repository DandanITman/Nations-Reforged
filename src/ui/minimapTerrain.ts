// Pre-renders the minimap terrain once: kind colours, hillshade, water depth, trees, rocks, bridges.
// North is up: map x runs right, map z runs down.

import { TerrainKind, type MapData } from '../sim/map/types';

type Rgb = readonly [number, number, number];

/** Map-look colours per terrain kind (land). */
const KIND_RGB: Record<number, Rgb> = {
  [TerrainKind.Grass]: [112, 142, 76],
  [TerrainKind.Dirt]: [141, 118, 82],
  [TerrainKind.Sand]: [201, 182, 128],
  [TerrainKind.Rock]: [134, 134, 126],
  [TerrainKind.Forest]: [78, 108, 58],
  [TerrainKind.Cliff]: [104, 96, 88],
};
const SHALLOW_RGB: Rgb = [96, 152, 178];
const DEEP_RGB: Rgb = [44, 90, 130];
/** Meters of water depth that read as fully deep. */
const DEEP_AT = 3.5;

/** Light from the north-west, above (the usual map convention). */
const LIGHT = (() => {
  const x = -1;
  const y = 1.3;
  const z = -1;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l] as const;
})();
/** Slope exaggeration so gentle hills still read on a small map. */
const RELIEF = 2.2;

/** The parts of a map the terrain painter reads (the skirmish setup's map preview sends only these). */
export type TerrainSource = Pick<MapData, 'width' | 'depth' | 'hw' | 'hd' | 'heights' | 'kinds' | 'heightRes' | 'waterLevel' | 'trees' | 'rocks' | 'bridges'>;

/** Paint a planting onto the existing terrain layer with the same canopy as natural trees. */
export function paintMinimapTrees(ctx: CanvasRenderingContext2D, trees: MapData['trees'], kx: number, kz: number): void {
  const k = Math.min(kx, kz);
  for (const kind of [0, 1] as const) {
    ctx.beginPath();
    for (const t of trees) {
      if (t.kind !== kind) continue;
      const r = Math.max(0.7, (kind === 0 ? 1.5 : 2.0) * t.scale * k);
      const x = t.x * kx;
      const y = t.z * kz;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = kind === 0 ? 'rgba(26, 50, 30, 0.72)' : 'rgba(38, 64, 28, 0.66)';
    ctx.fill();
  }
}

/**
 * Draw the terrain into a new canvas of `w` by `h` pixels.
 * Per-vertex colour and shade come from the height grid, then blend bilinearly per pixel.
 */
export function renderMinimapTerrain(map: TerrainSource, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const { hw, hd, heights, kinds, heightRes, waterLevel } = map;
  const n = hw * hd;
  const vr = new Float32Array(n);
  const vg = new Float32Array(n);
  const vb = new Float32Array(n);

  let minH = Infinity;
  let maxH = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = heights[i]!;
    if (v < minH) minH = v;
    if (v > maxH) maxH = v;
  }
  const midH = (minH + maxH) / 2;
  const span = Math.max(1, maxH - minH);

  for (let iz = 0; iz < hd; iz++) {
    for (let ix = 0; ix < hw; ix++) {
      const i = iz * hw + ix;
      const hgt = heights[i]!;
      const kind = kinds[i]!;
      const isWater = kind === TerrainKind.Shallow || kind === TerrainKind.Deep || hgt < waterLevel;
      if (isWater) {
        let t = Math.min(1, Math.max(0, (waterLevel - hgt) / DEEP_AT));
        if (kind === TerrainKind.Deep) t = Math.max(t, 0.6);
        if (kind === TerrainKind.Shallow) t = Math.min(t, 0.35);
        vr[i] = SHALLOW_RGB[0] + (DEEP_RGB[0] - SHALLOW_RGB[0]) * t;
        vg[i] = SHALLOW_RGB[1] + (DEEP_RGB[1] - SHALLOW_RGB[1]) * t;
        vb[i] = SHALLOW_RGB[2] + (DEEP_RGB[2] - SHALLOW_RGB[2]) * t;
        continue;
      }
      // Hillshade from central differences, relative to flat ground so plains keep their colour.
      const x0 = ix > 0 ? ix - 1 : ix;
      const x1 = ix < hw - 1 ? ix + 1 : ix;
      const z0 = iz > 0 ? iz - 1 : iz;
      const z1 = iz < hd - 1 ? iz + 1 : iz;
      const dx = ((heights[iz * hw + x1]! - heights[iz * hw + x0]!) / ((x1 - x0) * heightRes || 1)) * RELIEF;
      const dz = ((heights[z1 * hw + ix]! - heights[z0 * hw + ix]!) / ((z1 - z0) * heightRes || 1)) * RELIEF;
      const inv = 1 / Math.hypot(dx, 1, dz);
      const lit = (-dx * LIGHT[0] + LIGHT[1] - dz * LIGHT[2]) * inv;
      let f = 1 + (lit - LIGHT[1]) * 1.4;
      f *= 1 + ((hgt - midH) / span) * 0.16;
      if (f < 0.5) f = 0.5;
      else if (f > 1.4) f = 1.4;
      const base = KIND_RGB[kind] ?? KIND_RGB[TerrainKind.Grass]!;
      vr[i] = base[0] * f;
      vg[i] = base[1] * f;
      vb[i] = base[2] * f;
    }
  }

  // Bilinear blend of vertex colours per pixel.
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const gxScale = map.width / heightRes / w;
  const gzScale = map.depth / heightRes / h;
  for (let py = 0; py < h; py++) {
    const gz = (py + 0.5) * gzScale;
    let iz = Math.floor(gz);
    if (iz > hd - 2) iz = hd - 2;
    if (iz < 0) iz = 0;
    const tz = Math.min(1, Math.max(0, gz - iz));
    for (let px = 0; px < w; px++) {
      const gx = (px + 0.5) * gxScale;
      let ix = Math.floor(gx);
      if (ix > hw - 2) ix = hw - 2;
      if (ix < 0) ix = 0;
      const tx = Math.min(1, Math.max(0, gx - ix));
      const i00 = iz * hw + ix;
      const i10 = i00 + 1;
      const i01 = i00 + hw;
      const i11 = i01 + 1;
      const w00 = (1 - tx) * (1 - tz);
      const w10 = tx * (1 - tz);
      const w01 = (1 - tx) * tz;
      const w11 = tx * tz;
      const o = (py * w + px) * 4;
      data[o] = vr[i00]! * w00 + vr[i10]! * w10 + vr[i01]! * w01 + vr[i11]! * w11;
      data[o + 1] = vg[i00]! * w00 + vg[i10]! * w10 + vg[i01]! * w01 + vg[i11]! * w11;
      data[o + 2] = vb[i00]! * w00 + vb[i10]! * w10 + vb[i01]! * w01 + vb[i11]! * w11;
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const kx = w / map.width;
  const kz = h / map.depth;
  const k = Math.min(kx, kz);

  paintMinimapTrees(ctx, map.trees, kx, kz);

  // Rocks: small light dots.
  ctx.beginPath();
  for (const rock of map.rocks) {
    const r = Math.max(0.6, rock.radius * k);
    const x = rock.x * kx;
    const y = rock.z * kz;
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fillStyle = 'rgba(176, 174, 166, 0.85)';
  ctx.fill();

  // Bridges: a plank-coloured deck with a dark edge.
  ctx.lineCap = 'butt';
  for (const b of map.bridges) {
    const width = Math.max(2, b.width * k);
    ctx.beginPath();
    ctx.moveTo(b.x1 * kx, b.z1 * kz);
    ctx.lineTo(b.x2 * kx, b.z2 * kz);
    ctx.strokeStyle = 'rgba(40, 28, 16, 0.9)';
    ctx.lineWidth = width + 2;
    ctx.stroke();
    ctx.strokeStyle = '#a07a4a';
    ctx.lineWidth = width;
    ctx.stroke();
  }

  return canvas;
}
