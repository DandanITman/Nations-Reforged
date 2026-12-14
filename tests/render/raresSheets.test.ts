// Dev tool, opt in: RARE_SHEETS=./.shots/rares npx vitest run tests/render/raresSheets.test.ts
// Rasterises the six rare resource props, the stall and the strategic marker (flat Lambert shading
// with a z-buffer, no GPU) to PNG sheets, flat and baked onto bumpy ground, to look at the models.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RARE_KINDS } from '../../src/data/rares';
import { RareBake } from '../../src/render/rares/bake';
import { buildMarkerBase, buildMarkerGem, buildRareModel, buildStallModel } from '../../src/render/rares/kit';
import { flatMap } from '../sim/helpers';
import { Canvas } from './poseSheet';

const OUT = process.env.RARE_SHEETS ?? '';

/** Player colour used for paint faces on the sheets (linear). */
const PAINT = [0.62, 0.05, 0.04];

class Raster {
  readonly cv: Canvas;
  private readonly zb: Float32Array;
  constructor(w: number, h: number) {
    this.cv = new Canvas(w, h);
    this.zb = new Float32Array(w * h).fill(Infinity);
    this.cv.px.fill(236);
  }

  /** Draw triangles (positions, colours, info) seen from yaw / pitch, centred at (cx, cy) px, `scale` px per m. */
  draw(pos: ArrayLike<number>, col: ArrayLike<number>, info: ArrayLike<number> | null, cx: number, cy: number, scale: number, yaw: number, pitch: number, ox = 0, oy = 0, oz = 0, count = pos.length / 3): void {
    const cyw = Math.cos(yaw);
    const syw = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const L = [0.45, 0.8, 0.4];
    const ll = Math.hypot(L[0]!, L[1]!, L[2]!);
    const P = (i: number): [number, number, number] => {
      const x = pos[i * 3]! - ox;
      const y = pos[i * 3 + 1]! - oy;
      const z = pos[i * 3 + 2]! - oz;
      const x1 = x * cyw - z * syw;
      const z1 = x * syw + z * cyw;
      const y2 = y * cp - z1 * sp;
      const z2 = y * sp + z1 * cp;
      return [cx + x1 * scale, cy - y2 * scale, -z2];
    };
    for (let t = 0; t < count; t += 3) {
      const a = P(t);
      const b = P(t + 1);
      const c = P(t + 2);
      const ux = pos[(t + 1) * 3]! - pos[t * 3]!;
      const uy = pos[(t + 1) * 3 + 1]! - pos[t * 3 + 1]!;
      const uz = pos[(t + 1) * 3 + 2]! - pos[t * 3 + 2]!;
      const vx = pos[(t + 2) * 3]! - pos[t * 3]!;
      const vy = pos[(t + 2) * 3 + 1]! - pos[t * 3 + 1]!;
      const vz = pos[(t + 2) * 3 + 2]! - pos[t * 3 + 2]!;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      // Back faces: the screen-space winding (x right, y down) is clockwise for front faces here.
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (area >= 0) continue;
      const lam = Math.max(0, (nx * L[0]! + ny * L[1]! + nz * L[2]!) / ll);
      const shade = 0.42 + 0.75 * lam;
      const paint = info !== null && info[t * 3]! > 0.5;
      const rgb = [0, 1, 2].map((k) => {
        const v = col[t * 3 + k]! * (paint ? PAINT[k]! : 1) * shade;
        const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
        return Math.max(0, Math.min(255, Math.round(s * 255)));
      });
      this.fill(a, b, c, rgb);
    }
  }

  private fill(a: number[], b: number[], c: number[], rgb: number[]): void {
    const { w, h } = this.cv;
    const x0 = Math.max(0, Math.floor(Math.min(a[0]!, b[0]!, c[0]!)));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0]!, b[0]!, c[0]!)));
    const y0 = Math.max(0, Math.floor(Math.min(a[1]!, b[1]!, c[1]!)));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1]!, b[1]!, c[1]!)));
    const den = (b[1]! - c[1]!) * (a[0]! - c[0]!) + (c[0]! - b[0]!) * (a[1]! - c[1]!);
    if (Math.abs(den) < 1e-9) return;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const l0 = ((b[1]! - c[1]!) * (px - c[0]!) + (c[0]! - b[0]!) * (py - c[1]!)) / den;
        const l1 = ((c[1]! - a[1]!) * (px - c[0]!) + (a[0]! - c[0]!) * (py - c[1]!)) / den;
        const l2 = 1 - l0 - l1;
        if (l0 < 0 || l1 < 0 || l2 < 0) continue;
        const z = l0 * a[2]! + l1 * b[2]! + l2 * c[2]!;
        const o = y * w + x;
        if (z >= this.zb[o]!) continue;
        this.zb[o] = z;
        this.cv.px[o * 3] = rgb[0]!;
        this.cv.px[o * 3 + 1] = rgb[1]!;
        this.cv.px[o * 3 + 2] = rgb[2]!;
      }
    }
  }
}

function geo(g: THREE.BufferGeometry): [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>] {
  return [g.getAttribute('position').array, g.getAttribute('color').array, g.getAttribute('bInfo').array];
}

describe.skipIf(OUT === '')('rare resource sheets', () => {
  it('draws every kind, flat and on bumpy ground, plus the stall and the marker', () => {
    mkdirSync(OUT, { recursive: true });
    const cell = 520;
    for (const [name, yaw, pitch] of [
      ['front', 0.6, 0.62],
      ['back', 0.6 + Math.PI, 0.62],
      ['top', 0.3, 1.25],
    ] as const) {
      const r = new Raster(cell * 3, cell * 2);
      RARE_KINDS.forEach((kind, i) => {
        const md = buildRareModel(kind);
        r.draw(md.positions, md.colors, md.info, cell * (i % 3) + cell / 2, cell * Math.floor(i / 3) + cell * 0.62, 52, yaw, pitch);
      });
      r.cv.save(join(OUT, `rares-${name}.png`));
    }
    // Bumpy ground: every kind baked onto hills, drawn with the terrain under it.
    const map = flatMap(200);
    for (let i = 0; i < map.heights.length; i++) {
      const x = (i % map.hw) * map.heightRes;
      const z = Math.floor(i / map.hw) * map.heightRes;
      map.heights[i] = 5 + Math.sin(x * 0.11) * 1.6 + Math.cos(z * 0.09) * 1.4;
    }
    const places = RARE_KINDS.map((kind, i) => ({ x: 40 + (i % 3) * 30, z: 40 + Math.floor(i / 3) * 30, cos: Math.cos(i), sin: Math.sin(i), model: buildRareModel(kind) }));
    const bake = new RareBake(map, places);
    const r = new Raster(cell * 3, cell * 2);
    const g = bake.geometry;
    places.forEach((p, i) => {
      // The terrain under the site as a grid of quads.
      const tp: number[] = [];
      const tc: number[] = [];
      const s = 1;
      for (let a = -6; a < 6; a += s) {
        for (let b = -6; b < 6; b += s) {
          const q = [
            [a, b],
            [a, b + s],
            [a + s, b + s],
            [a + s, b],
          ].map(([u, v]) => [p.x + u!, 5 + Math.sin((p.x + u!) * 0.11) * 1.6 + Math.cos((p.z + v!) * 0.09) * 1.4 - 0.01, p.z + v!]);
          for (const k of [0, 1, 2, 0, 2, 3]) {
            tp.push(...q[k]!);
            tc.push(0.2, 0.32, 0.12);
          }
        }
      }
      const cx = cell * (i % 3) + cell / 2;
      const cy = cell * Math.floor(i / 3) + cell * 0.62;
      const oy = 5;
      r.draw(tp, tc, null, cx, cy, 40, 0.6, 0.62, p.x, oy, p.z);
      const st = bake.starts[i]!;
      const en = bake.ends[i]!;
      const pos = (g.getAttribute('position').array as Float32Array).subarray(st * 3, en * 3);
      const col = (g.getAttribute('color').array as Float32Array).subarray(st * 3, en * 3);
      const inf = (g.getAttribute('bInfo').array as Float32Array).subarray(st * 3, en * 3);
      r.draw(pos, col, inf, cx, cy, 40, 0.6, 0.62, p.x, oy, p.z);
    });
    r.cv.save(join(OUT, 'rares-baked.png'));
    // The stall and the marker.
    const r2 = new Raster(cell * 3, cell);
    const stall = buildStallModel();
    const [sp, sc, si] = geo(stall.geometry);
    r2.draw(sp, sc, si, cell / 2, cell * 0.6, 110, 0.6, 0.45);
    r2.draw(sp, sc, si, cell * 1.5, cell * 0.6, 110, 0.6 + Math.PI, 0.45);
    const gem = buildMarkerGem();
    const base = buildMarkerBase();
    const [gp, gc, gi] = geo(gem.geometry);
    const [bp, bc, bi] = geo(base.geometry);
    r2.draw(bp, bc, bi, cell * 2.5, cell * 0.75, 110, 0.6, 0.9);
    r2.draw(gp, gc, gi, cell * 2.5, cell * 0.75, 110, 0.6, 0.9, 0, -0.25, 0);
    r2.cv.save(join(OUT, 'rares-stall-marker.png'));
    expect(bake.drawn).toBe(0);
  });
});
