// Shared shapes for the fort kit (docs/TECH.md 23.4): extruded wall profiles cut into spans (breaches
// lower a span), battered polygon prisms, merlons, sandbags, face decals for damage (cracks and dark
// patches), hanging banners in the owner's colour. Model space: y up, ground at y = 0, +z is the outer
// (enemy) side of a wall, x runs along it.

import type { Mesher, P3 } from '../../buildings/kit/Mesher';
import { COMMON, tone } from '../../buildings/kit/style';
import type { RGB } from '../../world/palette';

/** Piece bodies start this far below the ground, so slopes show masonry instead of a gap. */
export const SINK = -2.5;

/** Damage level: 0 intact, 1 cracked (below 70 percent), 2 broken (below 40 percent). */
export type Damage = 0 | 1 | 2;

export type Rnd = () => number;

/** Seeded random numbers in [0, 1) (mulberry32), so a model's damage is the same every build. */
export function rng(seed: number): Rnd {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One stretch of wall along x; `k` scales the profile above ground (1 intact, below 1 a breach). */
export interface Span {
  x0: number;
  x1: number;
  k: number;
}

/**
 * Cut a wall of length L into spans. Broken walls (damage 2) get one or two breaches, kept away from
 * the ends so joints with towers and other walls stay whole.
 */
export function spans(L: number, damage: Damage, rnd: Rnd): Span[] {
  const h = L / 2;
  if (damage < 2 || L < 2) return [{ x0: -h, x1: h, k: 1 }];
  const n = L >= 6 ? 2 : 1;
  const out: Span[] = [];
  let x = -h;
  for (let i = 0; i < n; i++) {
    const w = Math.min(2.4, Math.max(0.9, L * (0.13 + rnd() * 0.07)));
    const lo = -h + 0.7 + (i * L) / n;
    const hi = -h + ((i + 1) * L) / n - 0.7;
    if (hi - lo < w) continue;
    const c = lo + w / 2 + rnd() * (hi - lo - w);
    const a = Math.max(x, c - w / 2);
    if (a > x + 1e-3) out.push({ x0: x, x1: a, k: 1 });
    out.push({ x0: a, x1: c + w / 2, k: 0.42 + rnd() * 0.22 });
    x = c + w / 2;
  }
  if (h > x + 1e-3) out.push({ x0: x, x1: h, k: 1 });
  return out;
}

/** True when x lies in a breach. */
export function inBreach(sp: readonly Span[], x: number): boolean {
  for (const s of sp) if (s.k < 1 && x >= s.x0 - 0.05 && x <= s.x1 + 0.05) return true;
  return false;
}

/**
 * Extrude a profile along x from x0 to x1. The profile is (z, y) pairs from the outer foot to the inner
 * foot with z never increasing (one top height per z), both feet at the lowest y. `cols[i]` colours the
 * face from point i to i + 1. Heights above ground scale by `k` (breaches). End caps close both ends.
 */
export function extrude(m: Mesher, prof: readonly number[], cols: readonly RGB[], x0: number, x1: number, k = 1, caps = true): void {
  const n = prof.length / 2;
  const Y = (i: number): number => {
    const y = prof[i * 2 + 1]!;
    return y > 0 ? y * k : y;
  };
  const Z = (i: number): number => prof[i * 2]!;
  let base = Infinity;
  for (let i = 0; i < n; i++) base = Math.min(base, Y(i));
  for (let i = 0; i + 1 < n; i++) {
    const za = Z(i);
    const zb = Z(i + 1);
    const ya = Y(i);
    const yb = Y(i + 1);
    const dz = zb - za;
    const dy = yb - ya;
    if (Math.abs(dz) + Math.abs(dy) < 1e-5) continue;
    m.set(cols[Math.min(i, cols.length - 1)]!);
    m.quad([x0, ya, za], [x1, ya, za], [x1, yb, zb], [x0, yb, zb], [0, -dz, dy]);
    if (caps && Math.abs(dz) > 1e-5) {
      m.quad([x0, base, za], [x0, base, zb], [x0, yb, zb], [x0, ya, za], [-1, 0, 0]);
      m.quad([x1, base, za], [x1, base, zb], [x1, yb, zb], [x1, ya, za], [1, 0, 0]);
    }
  }
}

/** Extrude a profile over every span (each with its own breach scale). */
export function extrudeSpans(m: Mesher, prof: readonly number[], cols: readonly RGB[], sp: readonly Span[], kOf: (k: number) => number = (k) => k): void {
  for (const s of sp) extrude(m, prof, cols, s.x0, s.x1, kOf(s.k));
}

/** A sloped wall face: z at height y runs from zb (at yb) to zt (at yt); `s` is its outward z sign. */
export interface Face {
  zb: number;
  yb: number;
  zt: number;
  yt: number;
  s: 1 | -1;
}

export function faceZ(f: Face, y: number): number {
  return f.zb + ((f.zt - f.zb) * (y - f.yb)) / Math.max(1e-4, f.yt - f.yb);
}

/** A flat quad lying on a face, `lift` out from it (decals, slits, bands). */
export function onFace(m: Mesher, f: Face, x0: number, y0: number, x1: number, y1: number, lift = 0.03): void {
  const za = faceZ(f, y0) + f.s * lift;
  const zb = faceZ(f, y1) + f.s * lift;
  const slope = (f.zt - f.zb) / Math.max(1e-4, f.yt - f.yb);
  m.quad([x0, y0, za], [x1, y0, za], [x1, y1, zb], [x0, y1, zb], [0, -slope * f.s, f.s]);
}

/** A visible arrow slit and its matching release point, just outside the face. */
export function arrowSlit(m: Mesher, f: Face, x0: number, y0: number, x1: number, y1: number): void {
  onFace(m, f, x0, y0, x1, y1);
  const y = (y0 + y1) / 2;
  m.arrowPort((x0 + x1) / 2, y, faceZ(f, y) + f.s * 0.05, 0, f.s);
}

/** One centred opening on each vertical face of a rectangular tower storey. */
export function towerSlits(m: Mesher, col: RGB, halfX: number, halfZ: number, y0: number, y1: number): void {
  for (let side = 0; side < 4; side++) {
    const r = side % 2 === 0 ? halfZ : halfX;
    m.push().turn(side * Math.PI / 2).set(col);
    arrowSlit(m, { zb: r, zt: r, yb: y0, yt: y1, s: 1 }, -0.09, y0, 0.09, y1);
    m.pop();
  }
}

/** A band (string course) proud of a face from y to y + h along x0..x1. */
export function bandOn(m: Mesher, f: Face, x0: number, x1: number, y: number, h: number, out = 0.08): void {
  const za = faceZ(f, y) + f.s * out;
  const zb = faceZ(f, y + h) + f.s * out;
  const z0 = faceZ(f, y) - f.s * 0.02;
  m.quad([x0, y + h, zb], [x1, y + h, zb], [x1, y + h, z0], [x0, y + h, z0], [0, 1, 0]);
  m.quad([x0, y, za], [x1, y, za], [x1, y + h, zb], [x0, y + h, zb], [0, 0, f.s]);
}

/** Cracks and dark patches over a face (damage 1 and 2). Stays within x0..x1 and below yTop. */
export function damageFace(m: Mesher, f: Face, col: RGB, x0: number, x1: number, yLo: number, yTop: number, damage: Damage, rnd: Rnd, cracks = true): void {
  if (damage === 0 || x1 - x0 < 0.6 || yTop - yLo < 0.6) return;
  const len = x1 - x0;
  const patches = Math.max(1, Math.round(len / 4)) + (damage === 2 ? 1 : 0);
  m.set(tone(col, 0.58));
  for (let i = 0; i < patches; i++) {
    const w = Math.min(len * 0.6, 0.8 + rnd() * 1.4);
    const h = Math.min(yTop - yLo, 0.6 + rnd() * 1.2);
    const cx = x0 + w / 2 + rnd() * (len - w);
    const cy = yLo + h / 2 + rnd() * (yTop - yLo - h);
    onFace(m, f, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, 0.025);
    // Soot streak above a patch.
    if (rnd() < 0.5 && cy + h < yTop - 0.3) {
      m.set(tone(col, 0.72));
      onFace(m, f, cx - w * 0.25, cy + h / 2, cx + w * 0.25, Math.min(yTop - 0.05, cy + h / 2 + 0.6), 0.02);
      m.set(tone(col, 0.58));
    }
  }
  if (!cracks) return;
  const n = Math.max(1, Math.round(len / 3.5)) * (damage === 2 ? 2 : 1);
  m.set(COMMON.black);
  for (let i = 0; i < n; i++) {
    let px = x0 + 0.3 + rnd() * (len - 0.6);
    let py = yTop - 0.1 - rnd() * 0.4;
    const steps = 3;
    const drop = (yTop - yLo) * (0.35 + rnd() * 0.4);
    for (let k = 0; k < steps; k++) {
      const nx = Math.max(x0 + 0.1, Math.min(x1 - 0.1, px + (rnd() - 0.5) * 0.9));
      const ny = Math.max(yLo, py - (drop / steps) * (0.7 + rnd() * 0.6));
      m.beam([px, py, faceZ(f, py) + f.s * 0.02], [nx, ny, faceZ(f, ny) + f.s * 0.02], 0.07);
      px = nx;
      py = ny;
    }
  }
}

/** Rubble chunks along a stretch at the foot of a broken wall (local z from z0 to z1). */
export function rubble(m: Mesher, cols: readonly RGB[], x0: number, x1: number, z0: number, z1: number, n: number, size: number, rnd: Rnd): void {
  for (let i = 0; i < n; i++) {
    const s = size * (0.45 + rnd() * 0.75);
    m.set(cols[Math.floor(rnd() * cols.length)]!);
    m.tbox(x0 + rnd() * (x1 - x0), -0.12, z0 + rnd() * (z1 - z0), s, s * (0.45 + rnd() * 0.5), s * (0.7 + rnd() * 0.5), rnd() * 3);
  }
}

export type MerlonShape = 'square' | 'round' | 'stepped';

/**
 * Merlons along x0..x1 on a parapet top at height y, centred at z, `w` wide, `h` high, `t` thick,
 * `gap` between them. Breaches and (at damage 2) a share at random are left out. `each` adds details
 * per merlon (slits). Returns the count.
 */
export function merlons(m: Mesher, col: RGB, x0: number, x1: number, z: number, y: number, w: number, h: number, t: number, gap: number, shape: MerlonShape, sp: readonly Span[], damage: Damage, rnd: Rnd, each?: (cx: number) => void): number {
  const len = x1 - x0;
  const n = Math.max(1, Math.floor((len + gap) / (w + gap)));
  const step = len / n;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const cx = x0 + (i + 0.5) * step;
    if (inBreach(sp, cx)) continue;
    if (damage === 2 && rnd() < 0.38) continue;
    if (damage === 1 && rnd() < 0.08) continue;
    m.set(col);
    if (shape === 'round') {
      m.block(cx, y - 0.05, z, w, h * 0.7, t);
      m.cyl(cx, z, y + h * 0.65, y + h, Math.min(w, t) * 0.5, Math.min(w, t) * 0.22, 6);
    } else if (shape === 'stepped') {
      m.block(cx, y - 0.05, z, w, h * 0.62, t);
      m.block(cx, y + h * 0.57, z, w * 0.62, h * 0.25, t * 0.9);
      m.cyl(cx, z, y + h * 0.82, y + h, w * 0.3, 0, 4, false, false, Math.PI / 4);
    } else {
      m.block(cx, y - 0.05, z, w, h + 0.05, t);
    }
    if (each) each(cx);
    count++;
  }
  return count;
}

/**
 * Battered prism over a convex polygon (x, z pairs, any winding): sides from y0 to y1, the top
 * polygon shrunk toward the centroid by `inset` meters. With `top`, the top is capped.
 */
export function prism(m: Mesher, pts: readonly number[], y0: number, y1: number, inset: number, top = true): void {
  const n = pts.length / 2;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += pts[i * 2]!;
    cz += pts[i * 2 + 1]!;
  }
  cx /= n;
  cz /= n;
  const up = (i: number): P3 => {
    const x = pts[i * 2]!;
    const z = pts[i * 2 + 1]!;
    const d = Math.hypot(x - cx, z - cz) || 1;
    const k = Math.max(0, (d - inset) / d);
    return [cx + (x - cx) * k, y1, cz + (z - cz) * k];
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a: P3 = [pts[i * 2]!, y0, pts[i * 2 + 1]!];
    const b: P3 = [pts[j * 2]!, y0, pts[j * 2 + 1]!];
    const mx = (a[0] + b[0]) / 2 - cx;
    const mz = (a[2] + b[2]) / 2 - cz;
    m.quad(a, b, up(j), up(i), [mx, inset / Math.max(0.1, y1 - y0), mz]);
    if (top) m.tri([cx, y1, cz], up(i), up(j), [0, 1, 0]);
  }
}

/** A row of sandbags along x0..x1 at height y, centred at z, `layers` high (staggered). */
export function sandbags(m: Mesher, col: RGB, x0: number, x1: number, z: number, y: number, layers: number, depth = 0.36): void {
  const bw = 0.56;
  for (let l = 0; l < layers; l++) {
    const off = l % 2 === 0 ? 0 : bw / 2;
    const n = Math.max(1, Math.floor((x1 - x0 - off) / bw));
    for (let i = 0; i < n; i++) {
      m.set(tone(col, 0.92 + ((i * 7 + l * 3) % 5) * 0.035));
      const cx = x0 + off + (i + 0.5) * bw;
      m.frustum(cx, z, y + l * 0.22, y + l * 0.22 + 0.22, bw - 0.03, depth, bw - 0.12, depth * 0.78);
    }
  }
}

/** Sandbags around a ring of radius r at height y (a fighting position or a pillbox skirt). */
export function sandbagRing(m: Mesher, col: RGB, cx: number, cz: number, r: number, y: number, layers: number, from = 0, to = Math.PI * 2): void {
  const n = Math.max(3, Math.round(((to - from) * r) / 0.56));
  for (let l = 0; l < layers; l++) {
    for (let i = 0; i < n; i++) {
      const a = from + ((i + (l % 2) * 0.5 + 0.5) / n) * (to - from);
      m.set(tone(col, 0.92 + ((i * 7 + l * 3) % 5) * 0.035));
      m.push().move(cx + Math.sin(a) * r, 0, cz + Math.cos(a) * r).turn(a);
      m.frustum(0, 0, y + l * 0.22, y + l * 0.22 + 0.22, 0.52, 0.36, 0.42, 0.28);
      m.pop();
    }
  }
}

/** A folded banner in the owner's colour hanging on a wall face at z (facing +z), from yTop down. */
export function hangingBanner(m: Mesher, x: number, z: number, yTop: number, w: number, h: number, trim: RGB): void {
  m.set(trim).box(x - w / 2 - 0.08, yTop - 0.12, z, x + w / 2 + 0.08, yTop, z + 0.1);
  // A folded hanging cloth with a split tail and an embroidered centre.
  const y = yTop - h;
  const fold = z + 0.11;
  const edge = z + 0.055;
  for (const s of [-1, 1]) {
    const side = x + s * w / 2;
    const inner = x + s * w * 0.38;
    const point = y - 0.24;
    const top = yTop - 0.1;
    m.player(s > 0 ? 1.14 : 0.9);
    m.quad([x, top, fold], [side, top, edge], [side, y, edge], [x, y, fold], [0, 0, 1]);
    m.player(0.87);
    m.tri([x, y, fold], [side, y, edge], [inner, point, edge], [0, 0, 1]);
    m.set(trim);
    m.tri([x, top - 0.16*h, fold + 0.005], [x, top - 0.56*h, fold + 0.005],
      [x + s * w * 0.23, top - 0.36*h, fold - 0.018], [0, 0, 1]);
    m.box(side - 0.026, y, edge, side + 0.026, top, edge + 0.025);
  }
}

/** Stagger a few courses over an intact face. Vary the stone tint without
 * advancing the random sequence used to build breaches and rubble. */
export function courses(m: Mesher, f: Face, stone: RGB, left: number, right: number, from: number, to: number): void {
  if (right - left < 1 || to - from < 0.65) return;
  const rows = Math.min(6, Math.max(1, Math.round((to - from) / 0.72)));
  const rise = (to - from) / rows;
  const width = (right - left) / Math.max(1, Math.round((right - left) / 1.46));
  for (let i = 0; i < rows; i++) {
    const y = from + i * rise;
    const start = i % 2 === 0 ? left : left - width / 2;
    for (let a = start, j = 0; a < right - 0.1; a += width, j++) {
      const shade = ((i * 3 + j * 7 + i * j) % 11) - 5;
      if (Math.abs(shade) < 2) continue;
      m.set(tone(stone, 1 + 0.029 * shade));
      onFace(m, f, Math.max(left, a) + 0.024, y + 0.035, Math.min(right, a + width) - 0.024, y + rise - 0.012, 0.014);
    }
  }
}

/** Dark arrow or gun slits on a face, every `step` along x0..x1, from y to y + h. */
export function slits(m: Mesher, col: RGB, f: Face, x0: number, x1: number, y: number, h: number, w: number, step: number, sp: readonly Span[] | null = null): void {
  const n = Math.max(1, Math.floor((x1 - x0) / step));
  m.set(col);
  for (let i = 0; i < n; i++) {
    const cx = x0 + ((i + 0.5) * (x1 - x0)) / n;
    if (sp && inBreach(sp, cx)) continue;
    onFace(m, f, cx - w / 2, y, cx + w / 2, y + h, 0.03);
  }
}

/** Ring of slits around a cylinder of radius r(y) (round towers). */
export function cylSlits(m: Mesher, col: RGB, cx: number, cz: number, r: number, y: number, h: number, w: number, n: number, rot = 0, firing = false): void {
  m.set(col);
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    m.push().move(cx + Math.sin(a) * (r + 0.02), 0, cz + Math.cos(a) * (r + 0.02)).turn(a);
    m.quad([-w / 2, y, 0], [w / 2, y, 0], [w / 2, y + h, 0], [-w / 2, y + h, 0], [0, 0, 1]);
    if (firing) m.arrowPort(0, y + h / 2, 0.02);
    m.pop();
  }
}

/** Dark patches and cracks on a cylinder (round towers), damage 1 and 2. */
export function damageCyl(m: Mesher, col: RGB, cx: number, cz: number, r: number, y0: number, y1: number, damage: Damage, rnd: Rnd): void {
  if (damage === 0) return;
  const n = damage === 2 ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const h = (y1 - y0) * (0.2 + rnd() * 0.25);
    const y = y0 + rnd() * (y1 - y0 - h);
    const w = 0.7 + rnd() * 1.0;
    m.push().move(cx + Math.sin(a) * (r + 0.03), 0, cz + Math.cos(a) * (r + 0.03)).turn(a);
    m.set(tone(col, 0.58));
    m.quad([-w / 2, y, 0], [w / 2, y, 0], [w / 2, y + h, 0], [-w / 2, y + h, 0], [0, 0, 1]);
    m.set(COMMON.black);
    m.beam([w * 0.1, y + h + 0.5, 0.01], [-w * 0.15, y + h * 0.4, 0.01], 0.07);
    m.beam([-w * 0.15, y + h * 0.4, 0.01], [w * 0.2, y - 0.3, 0.01], 0.07);
    m.pop();
  }
}

/** A small stake with a pennant in the owner's colour (rebuild markers, trap markers). */
export function marker(m: Mesher, x: number, z: number, h: number, pole: RGB): void {
  m.set(pole).block(x, -0.2, z, 0.07, h + 0.2, 0.07);
  m.player(1).panelTri([x, h - 0.02, z], [x + 0.55, h - 0.2, z], [x, h - 0.4, z], [0, 0, 1]);
}
