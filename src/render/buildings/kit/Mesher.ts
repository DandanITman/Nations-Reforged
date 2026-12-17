// Low poly triangle builder for building models (docs/TECH.md section 22.4). Flat faces with one colour
// each, plus per-vertex info: paint (fixed colour or player colour), layer (core, prop, site extra) and a
// banner sway weight. Shapes are authored in model space (y up, front door toward +z) through a small
// transform stack (move and turn about y). Normals are computed from the final positions.

import * as THREE from 'three';
import { hash32 } from '../../../core/rng';
import type { RGB } from '../../world/palette';
import { faceDepth } from './faceDepth';

/** What a vertex belongs to: the building, a small prop (hidden early in strategic zoom), or a site extra. */
// Animated details share the prop fade and construction clipping. Exact
// binary fractions distinguish them from solid props (1) and cloth (1.25).
export const Layer = { Core: 0, Rotor: 0.75, Flame: 0.875, Prop: 1, Site: 2 } as const;
export type Layer = (typeof Layer)[keyof typeof Layer];

/**
 * Added to the layer value of two-sided cloth (panels): a face on each side, so the double-sided site
 * material drops their back faces instead of shading them dark over the other side. The shaders test
 * the layer with thresholds at 0.5 and 1.5, so the flag never changes the layer.
 */
export const TWO_SIDED = 0.25;

export type P3 = readonly [number, number, number];

interface Xf {
  c: number;
  s: number;
  x: number;
  y: number;
  z: number;
}

/** Built geometry plus bounds. */
export interface MeshOut {
  geometry: THREE.BufferGeometry;
  /** Model-space bounds of every vertex. */
  min: THREE.Vector3;
  max: THREE.Vector3;
  triangles: number;
}

/** Sway function: weight for a local vertex. Positive sways along local z, negative along local x. */
export type SwayFn = (x: number, y: number, z: number) => number;

export class Mesher {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly info: number[] = [];
  private readonly stack: Xf[] = [];
  private xf: Xf = { c: 1, s: 0, x: 0, y: 0, z: 0 };
  private cr = 1;
  private cg = 1;
  private cb = 1;
  private paint = 0;
  private faces = 0;
  private twoSided = 0;
  private readonly seed: number;
  layer: Layer = Layer.Core;
  /** Per-face brightness jitter (fraction). */
  jitter = 0.04;
  /** Sway weights for new vertices (banners), or null. */
  sway: SwayFn | null = null;
  /** Main body boxes in model space (x0, z0, x1, z1, top): scaffolding wraps them. */
  readonly bodies: number[] = [];
  /** Smoke vents in model space (x, y, z triples): chimney tops and roof vents, where hearth smoke rises. */
  readonly vents: number[] = [];
  /** Arrow openings: model-space x, y, z and outward x/z normal, five numbers per opening. */
  readonly arrowPorts: number[] = [];

  constructor(seed = 1) {
    this.seed = seed;
  }

  /** Fixed colour for the next faces. */
  set(c: RGB): this {
    this.cr = c[0];
    this.cg = c[1];
    this.cb = c[2];
    this.paint = 0;
    return this;
  }

  /** Player colour for the next faces; `tone` darkens or lightens it. */
  player(tone = 1): this {
    this.cr = tone;
    this.cg = tone;
    this.cb = tone;
    this.paint = 1;
    return this;
  }

  push(): this {
    this.stack.push({ ...this.xf });
    return this;
  }

  pop(): this {
    const t = this.stack.pop();
    if (t) this.xf = t;
    return this;
  }

  /** Move the local origin (in current local axes). */
  move(x: number, y: number, z: number): this {
    const t = this.xf;
    t.x += t.c * x + t.s * z;
    t.y += y;
    t.z += -t.s * x + t.c * z;
    return this;
  }

  /** Turn the local axes about y (same sense as three.js rotation.y). */
  turn(a: number): this {
    const t = this.xf;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const nc = t.c * c - t.s * s;
    const ns = t.s * c + t.c * s;
    t.c = nc;
    t.s = ns;
    return this;
  }

  /** Mark a smoke vent at local (x, y, z): a chimney top or a roof vent (no geometry). */
  vent(x: number, y: number, z: number): this {
    const t = this.xf;
    this.vents.push(t.x + t.c * x + t.s * z, t.y + y, t.z - t.s * x + t.c * z);
    return this;
  }

  /** Record an actual firing opening through the same transform stack as its mesh. */
  arrowPort(x: number, y: number, z: number, nx = 0, nz = 1): this {
    const t = this.xf;
    this.arrowPorts.push(t.x + t.c * x + t.s * z, t.y + y, t.z - t.s * x + t.c * z,
      t.c * nx + t.s * nz, -t.s * nx + t.c * nz);
    return this;
  }

  /** Mark a main body box (local, axis aligned in the current frame) for scaffolding. */
  body(x0: number, z0: number, x1: number, z1: number, top: number): this {
    const t = this.xf;
    let ax = Infinity;
    let az = Infinity;
    let bx = -Infinity;
    let bz = -Infinity;
    for (let i = 0; i < 4; i++) {
      const lx = i & 1 ? x1 : x0;
      const lz = i & 2 ? z1 : z0;
      const wx = t.x + t.c * lx + t.s * lz;
      const wz = t.z - t.s * lx + t.c * lz;
      ax = Math.min(ax, wx);
      az = Math.min(az, wz);
      bx = Math.max(bx, wx);
      bz = Math.max(bz, wz);
    }
    this.bodies.push(ax, az, bx, bz, t.y + top);
    return this;
  }

  private vert(x: number, y: number, z: number, shade: number): void {
    const t = this.xf;
    this.pos.push(t.x + t.c * x + t.s * z, t.y + y, t.z - t.s * x + t.c * z);
    this.col.push(this.cr * shade, this.cg * shade, this.cb * shade);
    this.info.push(this.paint, this.layer + this.twoSided, this.sway ? this.sway(x, y, z) : 0);
  }

  /** One triangle. Winding is fixed so its normal agrees with `hint` (local direction). */
  tri(a: P3, b: P3, c: P3, hint: P3): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-12) return;
    const j = this.jitter > 0 ? 1 + (hash32(this.faces++ * 2654435761 + this.seed) / 4294967296 - 0.5) * 2 * this.jitter : 1;
    this.vert(a[0], a[1], a[2], j);
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] >= 0) {
      this.vert(b[0], b[1], b[2], j);
      this.vert(c[0], c[1], c[2], j);
    } else {
      this.vert(c[0], c[1], c[2], j);
      this.vert(b[0], b[1], b[2], j);
    }
  }

  /** Quad a b c d (in order around its edge). */
  quad(a: P3, b: P3, c: P3, d: P3, hint: P3): void {
    // Both halves of a quad get the same shade.
    const f = this.faces;
    this.tri(a, b, c, hint);
    this.faces = f;
    this.tri(a, c, d, hint);
    this.faces = f + 1;
  }

  /** Model-space (x, z) direction of the current local +z axis. */
  axisZ(): [number, number] {
    return [this.xf.s, this.xf.c];
  }

  /** Axis-aligned box. The bottom face is left out unless asked for (boxes stand on something). */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, bottom = false): void {
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    if (z0 > z1) [z0, z1] = [z1, z0];
    const a: P3 = [x0, y0, z0];
    const b: P3 = [x1, y0, z0];
    const c: P3 = [x1, y0, z1];
    const d: P3 = [x0, y0, z1];
    const e: P3 = [x0, y1, z0];
    const f: P3 = [x1, y1, z0];
    const g: P3 = [x1, y1, z1];
    const h: P3 = [x0, y1, z1];
    this.quad(e, f, g, h, [0, 1, 0]);
    this.quad(d, c, g, h, [0, 0, 1]);
    this.quad(a, b, f, e, [0, 0, -1]);
    this.quad(b, c, g, f, [1, 0, 0]);
    this.quad(a, d, h, e, [-1, 0, 0]);
    if (bottom) this.quad(a, b, c, d, [0, -1, 0]);
  }

  /** Box from its centre (x, z), base y and size. */
  block(cx: number, y0: number, cz: number, w: number, h: number, d: number, bottom = false): void {
    this.box(cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2, bottom);
  }

  /** Box turned by `a` about its own vertical axis. */
  tbox(cx: number, y0: number, cz: number, w: number, h: number, d: number, a: number, bottom = false): void {
    this.push().move(cx, 0, cz).turn(a);
    this.box(-w / 2, y0, -d / 2, w / 2, y0 + h, d / 2, bottom);
    this.pop();
  }

  /** Square beam of thickness `t` from a to b. */
  beam(a: P3, b: P3, t: number): void {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dy, dz);
    if (l < 1e-6) return;
    const w: P3 = [dx / l, dy / l, dz / l];
    // A side axis: horizontal when possible.
    let ux = -w[2];
    let uy = 0;
    let uz = w[0];
    let ul = Math.hypot(ux, uy, uz);
    if (ul < 1e-4) {
      ux = 1;
      uy = 0;
      uz = 0;
      ul = 1;
    }
    ux /= ul;
    uy /= ul;
    uz /= ul;
    const vx = w[1] * uz - w[2] * uy;
    const vy = w[2] * ux - w[0] * uz;
    const vz = w[0] * uy - w[1] * ux;
    const h = t / 2;
    const corner = (p: P3, su: number, sv: number): P3 => [
      p[0] + (ux * su + vx * sv) * h,
      p[1] + (uy * su + vy * sv) * h,
      p[2] + (uz * su + vz * sv) * h,
    ];
    const s = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ] as const;
    for (let i = 0; i < 4; i++) {
      const [s0, t0] = s[i]!;
      const [s1, t1] = s[(i + 1) % 4]!;
      const hint: P3 = [ux * (s0 + s1) + vx * (t0 + t1), uy * (s0 + s1) + vy * (t0 + t1), uz * (s0 + s1) + vz * (t0 + t1)];
      this.quad(corner(a, s0, t0), corner(a, s1, t1), corner(b, s1, t1), corner(b, s0, t0), hint);
    }
    const neg: P3 = [-w[0], -w[1], -w[2]];
    this.quad(corner(a, 1, 1), corner(a, -1, 1), corner(a, -1, -1), corner(a, 1, -1), neg);
    this.quad(corner(b, 1, 1), corner(b, -1, 1), corner(b, -1, -1), corner(b, 1, -1), w);
  }

  /** Vertical cylinder or frustum with `n` sides from y0 (radius r0) to y1 (radius r1). */
  cyl(cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, n: number, top = true, bottom = false, rot = 0): void {
    for (let i = 0; i < n; i++) {
      const a0 = rot + (i / n) * Math.PI * 2;
      const a1 = rot + ((i + 1) / n) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const s0 = Math.sin(a0);
      const c0 = Math.cos(a0);
      const s1 = Math.sin(a1);
      const c1 = Math.cos(a1);
      const hint: P3 = [Math.sin(am), (r0 - r1) / Math.max(1e-3, y1 - y0), Math.cos(am)];
      const p0: P3 = [cx + s0 * r0, y0, cz + c0 * r0];
      const p1: P3 = [cx + s1 * r0, y0, cz + c1 * r0];
      const q0: P3 = [cx + s0 * r1, y1, cz + c0 * r1];
      const q1: P3 = [cx + s1 * r1, y1, cz + c1 * r1];
      if (r1 < 1e-5) this.tri(p0, p1, q0, hint);
      else if (r0 < 1e-5) this.tri(p0, q1, q0, hint);
      else this.quad(p0, p1, q1, q0, hint);
      if (top && r1 > 1e-5) this.tri([cx, y1, cz], q0, q1, [0, 1, 0]);
      if (bottom && r0 > 1e-5) this.tri([cx, y0, cz], p0, p1, [0, -1, 0]);
    }
  }

  /** Cylinder of radius r along the segment a to b (logs, poles, rods). */
  rod(a: P3, b: P3, r: number, n = 6, caps = true): void {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dy, dz);
    if (l < 1e-6) return;
    const w: P3 = [dx / l, dy / l, dz / l];
    let ux = -w[2];
    let uy = 0;
    let uz = w[0];
    let ul = Math.hypot(ux, uy, uz);
    if (ul < 1e-4) {
      ux = 1;
      uy = 0;
      uz = 0;
      ul = 1;
    }
    ux /= ul;
    uy /= ul;
    uz /= ul;
    const vx = w[1] * uz - w[2] * uy;
    const vy = w[2] * ux - w[0] * uz;
    const vz = w[0] * uy - w[1] * ux;
    const ring = (p: P3, k: number): P3 => {
      const an = (k / n) * Math.PI * 2;
      const cu = Math.cos(an) * r;
      const sv = Math.sin(an) * r;
      return [p[0] + ux * cu + vx * sv, p[1] + uy * cu + vy * sv, p[2] + uz * cu + vz * sv];
    };
    for (let k = 0; k < n; k++) {
      const am = ((k + 0.5) / n) * Math.PI * 2;
      const hint: P3 = [ux * Math.cos(am) + vx * Math.sin(am), uy * Math.cos(am) + vy * Math.sin(am), uz * Math.cos(am) + vz * Math.sin(am)];
      this.quad(ring(a, k), ring(a, k + 1), ring(b, k + 1), ring(b, k), hint);
      if (caps) {
        this.tri(a, ring(a, k), ring(a, k + 1), [-w[0], -w[1], -w[2]]);
        this.tri(b, ring(b, k), ring(b, k + 1), w);
      }
    }
  }

  /** Block with sloped sides: bottom w0 by d0 at y0, top w1 by d1 at y1 (pylons, stone bases, heaps). */
  frustum(cx: number, cz: number, y0: number, y1: number, w0: number, d0: number, w1: number, d1: number, top = true): void {
    const lo = (sx: number, sz: number): P3 => [cx + (sx * w0) / 2, y0, cz + (sz * d0) / 2];
    const hi = (sx: number, sz: number): P3 => [cx + (sx * w1) / 2, y1, cz + (sz * d1) / 2];
    const h = Math.max(1e-3, y1 - y0);
    this.quad(lo(-1, 1), lo(1, 1), hi(1, 1), hi(-1, 1), [0, (d0 - d1) / (2 * h), 1]);
    this.quad(lo(-1, -1), lo(1, -1), hi(1, -1), hi(-1, -1), [0, (d0 - d1) / (2 * h), -1]);
    this.quad(lo(1, -1), lo(1, 1), hi(1, 1), hi(1, -1), [1, (w0 - w1) / (2 * h), 0]);
    this.quad(lo(-1, -1), lo(-1, 1), hi(-1, 1), hi(-1, -1), [-1, (w0 - w1) / (2 * h), 0]);
    if (top && w1 > 1e-4 && d1 > 1e-4) this.quad(hi(-1, -1), hi(1, -1), hi(1, 1), hi(-1, 1), [0, 1, 0]);
  }

  /** A slab of thickness t under the top quad a b c d (roof planes with an edge). `up` is the outer side. */
  slab(a: P3, b: P3, c: P3, d: P3, t: number, up: P3): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const vz = d[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l;
    ny /= l;
    nz /= l;
    if (nx * up[0] + ny * up[1] + nz * up[2] < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const dn = (p: P3): P3 => [p[0] - nx * t, p[1] - ny * t, p[2] - nz * t];
    const n: P3 = [nx, ny, nz];
    const ia = dn(a);
    const ib = dn(b);
    const ic = dn(c);
    const id = dn(d);
    this.quad(a, b, c, d, n);
    this.quad(ia, ib, ic, id, [-nx, -ny, -nz]);
    const cx = (a[0] + b[0] + c[0] + d[0]) / 4;
    const cy = (a[1] + b[1] + c[1] + d[1]) / 4;
    const cz = (a[2] + b[2] + c[2] + d[2]) / 4;
    const edge = (p: P3, q: P3, ip: P3, iq: P3): void => {
      const hint: P3 = [(p[0] + q[0]) / 2 - cx, (p[1] + q[1]) / 2 - cy, (p[2] + q[2]) / 2 - cz];
      this.quad(p, q, iq, ip, hint);
    };
    edge(a, b, ia, ib);
    edge(b, c, ib, ic);
    edge(c, d, ic, id);
    edge(d, a, id, ia);
  }

  /** Dome of radius r and height h on y0, `n` sides and `rings` rings, with an optional finial point. */
  dome(cx: number, cz: number, y0: number, r: number, h: number, n: number, rings: number): void {
    for (let k = 0; k < rings; k++) {
      const t0 = (k / rings) * (Math.PI / 2);
      const t1 = ((k + 1) / rings) * (Math.PI / 2);
      const r0 = Math.cos(t0) * r;
      const r1 = Math.cos(t1) * r;
      const y0k = y0 + Math.sin(t0) * h;
      const y1k = y0 + Math.sin(t1) * h;
      this.cyl(cx, cz, y0k, y1k, r0, k === rings - 1 ? 0 : r1, n, false);
    }
  }

  /** A double-sided flat panel (cloth, boards seen from both sides): quad a b c d. */
  panel(a: P3, b: P3, c: P3, d: P3, normal: P3): void {
    this.twoSided = TWO_SIDED;
    this.quad(a, b, c, d, normal);
    this.quad(a, b, c, d, [-normal[0], -normal[1], -normal[2]]);
    this.twoSided = 0;
  }

  /** A double-sided flat triangle (pennants). */
  panelTri(a: P3, b: P3, c: P3, normal: P3): void {
    this.twoSided = TWO_SIDED;
    this.tri(a, b, c, normal);
    this.tri(a, b, c, [-normal[0], -normal[1], -normal[2]]);
    this.twoSided = 0;
  }

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  /** Scale x and z about the origin (fitting a model inside its footprint). */
  scaleXZ(kx: number, kz: number): void {
    const p = this.pos;
    for (let i = 0; i < p.length; i += 3) {
      p[i] = p[i]! * kx;
      p[i + 2] = p[i + 2]! * kz;
    }
    const b = this.bodies;
    for (let i = 0; i < b.length; i += 5) {
      b[i] = b[i]! * kx;
      b[i + 1] = b[i + 1]! * kz;
      b[i + 2] = b[i + 2]! * kx;
      b[i + 3] = b[i + 3]! * kz;
    }
    const v = this.vents;
    for (let i = 0; i < v.length; i += 3) {
      v[i] = v[i]! * kx;
      v[i + 2] = v[i + 2]! * kz;
    }
    const a = this.arrowPorts;
    for (let i = 0; i < a.length; i += 5) {
      a[i] = a[i]! * kx;
      a[i + 2] = a[i + 2]! * kz;
      const nx = a[i + 3]! / kx, nz = a[i + 4]! / kz;
      const len = Math.hypot(nx, nz);
      a[i + 3] = nx / len;
      a[i + 4] = nz / len;
    }
  }

  /** Model-space bounds of everything so far. */
  bounds(min: THREE.Vector3, max: THREE.Vector3, layerMax = 2): void {
    min.set(Infinity, Infinity, Infinity);
    max.set(-Infinity, -Infinity, -Infinity);
    const p = this.pos;
    const inf = this.info;
    for (let i = 0, v = 0; i < p.length; i += 3, v++) {
      if (Math.round(inf[v * 3 + 1]!) > layerMax) continue;
      min.x = Math.min(min.x, p[i]!);
      min.y = Math.min(min.y, p[i + 1]!);
      min.z = Math.min(min.z, p[i + 2]!);
      max.x = Math.max(max.x, p[i]!);
      max.y = Math.max(max.y, p[i + 1]!);
      max.z = Math.max(max.z, p[i + 2]!);
    }
  }

  /** Buildings and wall pieces also need a stable depth order for overlapping faces. */
  buildArchitecture(): MeshOut {
    const out = this.build();
    out.geometry.setAttribute('bDepth', new THREE.BufferAttribute(faceDepth(this.pos), 1));
    return out;
  }

  /** Flat-shaded geometry: position, normal, color and bInfo (paint, layer, sway). */
  build(): MeshOut {
    const n = this.pos.length;
    const pos = new Float32Array(this.pos);
    const nor = new Float32Array(n);
    for (let i = 0; i < n; i += 9) {
      const ux = pos[i + 3]! - pos[i]!;
      const uy = pos[i + 4]! - pos[i + 1]!;
      const uz = pos[i + 5]! - pos[i + 2]!;
      const vx = pos[i + 6]! - pos[i]!;
      const vy = pos[i + 7]! - pos[i + 1]!;
      const vz = pos[i + 8]! - pos[i + 2]!;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      for (let k = 0; k < 9; k += 3) {
        nor[i + k] = nx;
        nor[i + k + 1] = ny;
        nor[i + k + 2] = nz;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('bInfo', new THREE.BufferAttribute(new Float32Array(this.info), 3));
    const min = new THREE.Vector3();
    const max = new THREE.Vector3();
    this.bounds(min, max);
    if (n === 0) {
      min.set(0, 0, 0);
      max.set(0, 0, 0);
    }
    g.boundingBox = new THREE.Box3(min.clone(), max.clone());
    g.computeBoundingSphere();
    return { geometry: g, min, max, triangles: n / 9 };
  }
}
