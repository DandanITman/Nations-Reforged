// Ground-following model builder for the rare resource props (docs/TECH.md section 31). Each site is
// baked onto the terrain once (bake.ts), so every item of a prop says how it follows the ground: a
// point item (a sack, a horse, a post) stands rigidly on the ground at its anchor, a span item (a rope,
// a trellis wire, a drying line) is sheared between the ground at its two ends, and a drape item (a
// ground patch, a salt pan) puts every vertex on the ground under it. Vertices outside any item stand
// on the ground at the site's centre. Model space as the building kit: y up from the ground, front +z.

import { hash01 } from '../../core/rng';
import { Mesher, type P3 } from '../buildings/kit/Mesher';
import type { RGB } from '../world/palette';

/** How an item follows the ground. */
export const Follow = { Point: 0, Span: 1, Drape: 2 } as const;
export type Follow = (typeof Follow)[keyof typeof Follow];

/** Numbers per item: first vertex, end vertex, Follow mode, anchor a (x, z), anchor b (x, z). */
export const ITEM_STRIDE = 7;
/** Numbers per glint: point (x, y, z) and its ground anchor (x, z). */
export const GLINT_STRIDE = 5;

export class RareMesher extends Mesher {
  /** Items, ITEM_STRIDE numbers each, in vertex order. */
  readonly items: number[] = [];
  /** Glint points (crystal tips), GLINT_STRIDE numbers each. */
  readonly glints: number[] = [];
  private open = false;

  /** Everything `fn` adds stands rigidly on the ground at (x, z). */
  point(x: number, z: number, fn: () => void): this {
    return this.item(Follow.Point, x, z, x, z, fn);
  }

  /** Everything `fn` adds is sheared between the ground at (ax, az) and at (bx, bz). */
  span(ax: number, az: number, bx: number, bz: number, fn: () => void): this {
    return this.item(Follow.Span, ax, az, bx, bz, fn);
  }

  /** Every vertex `fn` adds lies on the ground under it (patches, pans, low ridges). */
  drape(fn: () => void): this {
    return this.item(Follow.Drape, 0, 0, 0, 0, fn);
  }

  /** A glint at (x, y, z) on something standing on the ground at (ax, az). */
  glint(x: number, y: number, z: number, ax: number, az: number): this {
    this.glints.push(x, y, z, ax, az);
    return this;
  }

  private item(mode: Follow, ax: number, az: number, bx: number, bz: number, fn: () => void): this {
    if (this.open) throw new Error('rare kit: ground items do not nest');
    this.open = true;
    const start = this.vertexCount;
    try {
      fn();
    } finally {
      this.open = false;
    }
    const end = this.vertexCount;
    if (end > start) this.items.push(start, end, mode, ax, az, bx, bz);
    return this;
  }
}

/**
 * A ground patch: a disc of radius r about (x, z) with a ragged edge, `lift` above the ground, in rings
 * about a meter apart so it can follow the terrain. Raw faces: wrap it in a drape item.
 */
export function discPatch(m: Mesher, x: number, z: number, r: number, col: RGB, seed: number, lift = 0.05, sectors = 14): void {
  const rings = Math.max(1, Math.round(r / 1.1));
  const edge = (i: number): number => r * (0.84 + 0.16 * hash01(seed * 131 + (i % sectors)));
  const at = (i: number, f: number): P3 => {
    const a = (i / sectors) * Math.PI * 2;
    const rr = edge(i) * f;
    return [x + Math.sin(a) * rr, lift, z + Math.cos(a) * rr];
  };
  m.set(col);
  const up: P3 = [0, 1, 0];
  for (let k = 0; k < rings; k++) {
    const f0 = k / rings;
    const f1 = (k + 1) / rings;
    for (let i = 0; i < sectors; i++) {
      if (k === 0) m.tri([x, lift, z], at(i, f1), at(i + 1, f1), up);
      else m.quad(at(i, f0), at(i + 1, f0), at(i + 1, f1), at(i, f1), up);
    }
  }
}

/**
 * A flat rectangle x0..x1 by z0..z1 at height y, split into cells about `step` m across so it can
 * follow the terrain. Raw faces: wrap it in a drape item.
 */
export function rectPatch(m: Mesher, x0: number, z0: number, x1: number, z1: number, y: number, col: RGB, step = 1): void {
  const nx = Math.max(1, Math.round(Math.abs(x1 - x0) / step));
  const nz = Math.max(1, Math.round(Math.abs(z1 - z0) / step));
  m.set(col);
  const up: P3 = [0, 1, 0];
  for (let i = 0; i < nx; i++) {
    const a0 = x0 + ((x1 - x0) * i) / nx;
    const a1 = x0 + ((x1 - x0) * (i + 1)) / nx;
    for (let k = 0; k < nz; k++) {
      const b0 = z0 + ((z1 - z0) * k) / nz;
      const b1 = z0 + ((z1 - z0) * (k + 1)) / nz;
      m.quad([a0, y, b0], [a1, y, b0], [a1, y, b1], [a0, y, b1], up);
    }
  }
}

/** An irregular low rock or heap: n jittered sides from the ground (and a little below) to a blunt top. */
export function lump(m: Mesher, x: number, z: number, r: number, h: number, col: RGB, seed: number, n = 7, topK = 0.38): void {
  const rad = (i: number, k: number): number => r * k * (0.78 + 0.32 * hash01(seed * 977 + (i % n)));
  const ring = (i: number, k: number, y: number): P3 => {
    const a = (i / n) * Math.PI * 2 + seed;
    const rr = rad(i, k);
    return [x + Math.sin(a) * rr, y, z + Math.cos(a) * rr];
  };
  m.set(col);
  const top: P3 = [x + Math.sin(seed * 3.1) * r * 0.12, h, z + Math.cos(seed * 3.1) * r * 0.12];
  for (let i = 0; i < n; i++) {
    const am = ((i + 0.5) / n) * Math.PI * 2 + seed;
    const out: P3 = [Math.sin(am), 0.5, Math.cos(am)];
    m.quad(ring(i, 1, -0.25), ring(i + 1, 1, -0.25), ring(i + 1, 0.82, h * 0.55), ring(i, 0.82, h * 0.55), out);
    m.quad(ring(i, 0.82, h * 0.55), ring(i + 1, 0.82, h * 0.55), ring(i + 1, topK, h * 0.92), ring(i, topK, h * 0.92), [out[0], 1.2, out[2]]);
    m.tri(ring(i, topK, h * 0.92), ring(i + 1, topK, h * 0.92), top, [0, 1, 0]);
  }
}

/**
 * A crystal: a six-sided prism from `base` along unit `dir`, `len` long with a pointed tip (the last
 * quarter), radius r. Returns the tip.
 */
export function crystal(m: Mesher, base: P3, dir: P3, len: number, r: number, col: RGB, tipCol: RGB): P3 {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const w: P3 = [dir[0] / l, dir[1] / l, dir[2] / l];
  // Side axes, as Mesher.rod picks them.
  let ux = -w[2];
  let uz = w[0];
  let ul = Math.hypot(ux, uz);
  if (ul < 1e-4) {
    ux = 1;
    uz = 0;
    ul = 1;
  }
  ux /= ul;
  uz /= ul;
  const vx = w[1] * uz;
  const vy = w[2] * ux - w[0] * uz;
  const vz = -w[1] * ux;
  const n = 6;
  const shoulder = len * 0.74;
  const ringAt = (d: number, k: number): P3 => {
    const a = (k / n) * Math.PI * 2;
    const cu = Math.cos(a) * r;
    const sv = Math.sin(a) * r;
    return [base[0] + w[0] * d + ux * cu + vx * sv, base[1] + w[1] * d + vy * sv, base[2] + w[2] * d + uz * cu + vz * sv];
  };
  const tip: P3 = [base[0] + w[0] * len, base[1] + w[1] * len, base[2] + w[2] * len];
  for (let k = 0; k < n; k++) {
    const am = ((k + 0.5) / n) * Math.PI * 2;
    const hint: P3 = [ux * Math.cos(am) + vx * Math.sin(am), vy * Math.sin(am), uz * Math.cos(am) + vz * Math.sin(am)];
    m.set(k % 2 === 0 ? col : [col[0] * 0.86, col[1] * 0.86, col[2] * 0.86]);
    m.quad(ringAt(-0.2, k), ringAt(-0.2, k + 1), ringAt(shoulder, k + 1), ringAt(shoulder, k), hint);
    m.set(k % 2 === 0 ? tipCol : col);
    m.tri(ringAt(shoulder, k), ringAt(shoulder, k + 1), tip, [hint[0] + w[0], hint[1] + w[1], hint[2] + w[2]]);
  }
  return tip;
}
