// Small geometry helpers for flat-shaded, vertex-coloured low poly parts.

import * as THREE from 'three';
import type { RGB } from './palette';

export type V3 = [number, number, number];

/** Non-indexed copy of a primitive with uv and normal removed, ready for paintPart and mergeParts. */
export function flatPart(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  out.deleteAttribute('uv');
  out.deleteAttribute('normal');
  return out;
}

/** Writes a grey colour attribute from a function of each vertex position. */
export function paintPart(g: THREE.BufferGeometry, grey: (x: number, y: number, z: number) => number): void {
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = grey(pos.getX(i), pos.getY(i), pos.getZ(i));
    col[i * 3] = v;
    col[i * 3 + 1] = v;
    col[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** Moves every vertex through `fn` (x, y, z in, written back through the out array). */
export function deformPart(g: THREE.BufferGeometry, fn: (p: V3) => void): void {
  const pos = g.getAttribute('position');
  const p: V3 = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    p[0] = pos.getX(i);
    p[1] = pos.getY(i);
    p[2] = pos.getZ(i);
    fn(p);
    pos.setXYZ(i, p[0], p[1], p[2]);
  }
  pos.needsUpdate = true;
}

/** Merges non-indexed parts (position and color) into one geometry with flat face normals. Disposes the parts. */
export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let count = 0;
  for (const p of parts) count += p.getAttribute('position').count;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  let o = 0;
  for (const p of parts) {
    const pa = p.getAttribute('position');
    const ca = p.getAttribute('color');
    for (let i = 0; i < pa.count; i++, o += 3) {
      pos[o] = pa.getX(i);
      pos[o + 1] = pa.getY(i);
      pos[o + 2] = pa.getZ(i);
      col[o] = ca ? ca.getX(i) : 1;
      col[o + 1] = ca ? ca.getY(i) : 1;
      col[o + 2] = ca ? ca.getZ(i) : 1;
    }
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * Builds flat-shaded triangle soup with per-face colours. Winding is fixed per face from a hint
 * direction, so callers can list corners in any order.
 */
export class GeoBuilder {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly c: number[] = [];

  tri(a: V3, b: V3, c: V3, hint: V3, col: RGB, shade = 1): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    let first = b;
    let second = c;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
      first = c;
      second = b;
    }
    nx /= l;
    ny /= l;
    nz /= l;
    this.p.push(a[0], a[1], a[2], first[0], first[1], first[2], second[0], second[1], second[2]);
    const r = col[0] * shade;
    const g = col[1] * shade;
    const bl = col[2] * shade;
    for (let k = 0; k < 3; k++) {
      this.n.push(nx, ny, nz);
      this.c.push(r, g, bl);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, hint: V3, col: RGB, shade = 1): void {
    this.tri(a, b, c, hint, col, shade);
    this.tri(a, c, d, hint, col, shade);
  }

  /** Oriented box: centre, unit axes u, v, w and half sizes along them. */
  box(ctr: V3, u: V3, v: V3, w: V3, hu: number, hv: number, hw: number, col: RGB, shade = 1): void {
    const k: V3[] = [];
    for (let i = 0; i < 8; i++) {
      const su = i & 1 ? hu : -hu;
      const sv = i & 2 ? hv : -hv;
      const sw = i & 4 ? hw : -hw;
      k.push([
        ctr[0] + u[0] * su + v[0] * sv + w[0] * sw,
        ctr[1] + u[1] * su + v[1] * sv + w[1] * sw,
        ctr[2] + u[2] * su + v[2] * sv + w[2] * sw,
      ]);
    }
    const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
    this.quad(k[1]!, k[3]!, k[7]!, k[5]!, u, col, shade);
    this.quad(k[0]!, k[2]!, k[6]!, k[4]!, neg(u), col, shade);
    this.quad(k[2]!, k[3]!, k[7]!, k[6]!, v, col, shade * 1.06);
    this.quad(k[0]!, k[1]!, k[5]!, k[4]!, neg(v), col, shade * 0.8);
    this.quad(k[4]!, k[5]!, k[7]!, k[6]!, w, col, shade);
    this.quad(k[0]!, k[1]!, k[3]!, k[2]!, neg(w), col, shade);
  }

  get vertexCount(): number {
    return this.p.length / 3;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}
