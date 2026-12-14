// Lofted low poly tubes: elliptical rings along a path, joined into a closed, flat-shaded hull.
// Used at load time for horse bodies, necks, heads, legs and gun barrels. Model space, meters.

import * as THREE from 'three';
import type { V3 } from '../visuals/shapes';

/** One cross-section: centre, width (along the side axis) and height (perpendicular to it). */
export interface Ring {
  c: V3;
  w: number;
  h: number;
}

export interface LoftOptions {
  /** Corners around a ring. */
  seg?: number;
  /** Angle of the first corner in degrees from the side axis toward the up axis. Default: half a step (flat sides). */
  phase?: number;
  /** Close the first and last rings with flat caps. Default true. */
  caps?: boolean;
  /** Side axis reference (default +x); must not run along the path. */
  side?: V3;
}

const _t = new THREE.Vector3();
const _s = new THREE.Vector3();
const _u = new THREE.Vector3();
const _r = new THREE.Vector3();

/**
 * Tube through `rings`. Each ring lies across the path (its local tangent); its width runs along
 * the side axis and its height along tangent x side, so for a path along +z the height is +y and
 * for a path pointing down it is +z. Faces wind outward.
 */
export function loft(rings: readonly Ring[], opts: LoftOptions = {}): THREE.BufferGeometry {
  const seg = opts.seg ?? 8;
  const phase = ((opts.phase ?? 180 / seg) * Math.PI) / 180;
  const caps = opts.caps ?? true;
  const side = opts.side ?? [1, 0, 0];
  const n = rings.length;
  if (n < 2) throw new Error('loft needs at least 2 rings');

  // Ring corners.
  const pts: number[][] = [];
  for (let i = 0; i < n; i++) {
    const prev = rings[Math.max(0, i - 1)]!.c;
    const next = rings[Math.min(n - 1, i + 1)]!.c;
    _t.set(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]).normalize();
    _s.set(side[0], side[1], side[2]);
    _s.addScaledVector(_t, -_s.dot(_t)).normalize();
    _u.crossVectors(_t, _s);
    const r = rings[i]!;
    const ring: number[] = [];
    for (let k = 0; k < seg; k++) {
      const a = phase + (k / seg) * Math.PI * 2;
      _r.set(r.c[0], r.c[1], r.c[2]);
      _r.addScaledVector(_s, (r.w / 2) * Math.cos(a));
      _r.addScaledVector(_u, (r.h / 2) * Math.sin(a));
      ring.push(_r.x, _r.y, _r.z);
    }
    pts.push(ring);
  }

  const out: number[] = [];
  const tri = (p: number[], i: number, q: number[], j: number, w: number[], k: number): void => {
    out.push(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, q[j * 3]!, q[j * 3 + 1]!, q[j * 3 + 2]!, w[k * 3]!, w[k * 3 + 1]!, w[k * 3 + 2]!);
  };
  for (let i = 0; i + 1 < n; i++) {
    const A = pts[i]!;
    const B = pts[i + 1]!;
    for (let k = 0; k < seg; k++) {
      const k1 = (k + 1) % seg;
      tri(A, k, A, k1, B, k1);
      tri(A, k, B, k1, B, k);
    }
  }
  if (caps) {
    for (const [ring, flip] of [
      [pts[0]!, true],
      [pts[n - 1]!, false],
    ] as const) {
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let k = 0; k < seg; k++) {
        cx += ring[k * 3]!;
        cy += ring[k * 3 + 1]!;
        cz += ring[k * 3 + 2]!;
      }
      const centre = [cx / seg, cy / seg, cz / seg];
      for (let k = 0; k < seg; k++) {
        const k1 = (k + 1) % seg;
        if (flip) tri(centre, 0, ring, k1, ring, k);
        else tri(centre, 0, ring, k, ring, k1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _w = new THREE.Vector3();

/**
 * Flat quad strip through a polyline (cloths, manes, flags): one surface, so draw it double sided.
 * Width per point runs along `side`, made perpendicular to each segment.
 */
export function ribbon(points: readonly V3[], widths: readonly number[], side: V3): THREE.BufferGeometry {
  const out: number[] = [];
  const edge = (i: number, j: number, sign: number): number[] => {
    // Point i, offset along the side axis made perpendicular to segment j.
    const a = points[j]!;
    const b = points[j + 1]!;
    _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    _w.set(side[0], side[1], side[2]);
    _w.addScaledVector(_d, -_w.dot(_d)).normalize();
    const p = points[i]!;
    const h = (widths[i]! / 2) * sign;
    return [p[0] + _w.x * h, p[1] + _w.y * h, p[2] + _w.z * h];
  };
  for (let j = 0; j + 1 < points.length; j++) {
    const a0 = edge(j, j, -1);
    const a1 = edge(j, j, 1);
    const b0 = edge(j + 1, j, -1);
    const b1 = edge(j + 1, j, 1);
    out.push(...a0, ...b0, ...b1, ...a0, ...b1, ...a1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

/** Open-ended thin tube from a to b (cords, straps, rods whose ends are hidden or too small to see). */
export function tube(a: V3, b: V3, r: number, seg = 3): THREE.BufferGeometry {
  _a.set(a[0], a[1], a[2]);
  _b.set(b[0], b[1], b[2]);
  _d.subVectors(_b, _a);
  const len = _d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), _d.normalize());
  g.applyQuaternion(q);
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/** Open tubes through a polyline. */
export function cordPath(points: readonly V3[], r: number, seg = 3): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i + 1 < points.length; i++) out.push(tube(points[i]!, points[i + 1]!, r, seg));
  return out;
}
