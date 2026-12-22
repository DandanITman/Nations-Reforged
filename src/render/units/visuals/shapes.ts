// Low poly primitives placed in model space (meters, y up, facing +z). Rotations are in degrees,
// three.js 'XYZ' order. Used only at load time to author soldier parts.

import * as THREE from 'three';

export type V3 = readonly [number, number, number];

const DEG = Math.PI / 180;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

function place(g: THREE.BufferGeometry, at: V3, rot?: V3, scale?: V3): THREE.BufferGeometry {
  _e.set((rot?.[0] ?? 0) * DEG, (rot?.[1] ?? 0) * DEG, (rot?.[2] ?? 0) * DEG, 'XYZ');
  _q.setFromEuler(_e);
  _p.set(at[0], at[1], at[2]);
  _s.set(scale?.[0] ?? 1, scale?.[1] ?? 1, scale?.[2] ?? 1);
  g.applyMatrix4(_m.compose(_p, _q, _s));
  return g;
}

/** Box centred at `at`. */
export const box = (w: number, h: number, d: number, at: V3, rot?: V3): THREE.BufferGeometry =>
  place(new THREE.BoxGeometry(w, h, d), at, rot);

/** Box with a different footprint at the bottom (w0 x d0) and top (w1 x d1), centred at `at`. */
export function taper(w0: number, d0: number, w1: number, d1: number, h: number, at: V3, rot?: V3): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const top = pos.getY(i) > 0;
    pos.setXYZ(i, pos.getX(i) * (top ? w1 : w0), pos.getY(i) * h, pos.getZ(i) * (top ? d1 : d0));
  }
  return place(g, at, rot);
}

/** Vertical cylinder (or frustum) centred at `at`. */
export const cyl = (rTop: number, rBottom: number, h: number, seg: number, at: V3, rot?: V3, scale?: V3): THREE.BufferGeometry =>
  place(new THREE.CylinderGeometry(rTop, rBottom, h, seg), at, rot, scale);

/** Cone pointing up, centred at `at` (base at at.y - h / 2). */
export const cone = (r: number, h: number, seg: number, at: V3, rot?: V3, scale?: V3): THREE.BufferGeometry =>
  place(new THREE.ConeGeometry(r, h, seg), at, rot, scale);

/** Low poly sphere. */
export const ball = (r: number, at: V3, scale?: V3, wSeg = 8, hSeg = 6): THREE.BufferGeometry =>
  place(new THREE.SphereGeometry(r, wSeg, hSeg), at, undefined, scale);

/** Upper half sphere (open at the bottom), for helmets and caps. */
export const dome = (r: number, at: V3, scale?: V3, wSeg = 8, hSeg = 3, rot?: V3): THREE.BufferGeometry =>
  place(new THREE.SphereGeometry(r, wSeg, hSeg, 0, Math.PI * 2, 0, Math.PI / 2), at, rot, scale);

/** Torus lying flat (axis along y) unless rotated. */
export const ring = (radius: number, tube: number, at: V3, rot?: V3, scale?: V3, radialSeg = 4, tubularSeg = 10): THREE.BufferGeometry =>
  place(new THREE.TorusGeometry(radius, tube, radialSeg, tubularSeg), at, [90 + (rot?.[0] ?? 0), rot?.[1] ?? 0, rot?.[2] ?? 0], scale);

/** Cylinder from point a to point b (radius ra at a, rb at b). */
export function rod(a: V3, b: V3, ra: number, seg = 5, rb = ra): THREE.BufferGeometry {
  _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _dir.length();
  const g = new THREE.CylinderGeometry(rb, ra, len, seg);
  _q.setFromUnitVectors(_up, _dir.normalize());
  _p.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  _s.set(1, 1, 1);
  g.applyMatrix4(_m.compose(_p, _q, _s));
  return g;
}

/** Disc facing +z (a short cylinder lying along z), centred at `at`. */
export const disc = (r: number, thick: number, seg: number, at: V3, rot?: V3, scale?: V3): THREE.BufferGeometry =>
  place(
    new THREE.CylinderGeometry(r, r, thick, seg).rotateX(Math.PI / 2).rotateZ(Math.PI / seg),
    at,
    rot,
    scale,
  );

/** Flat shape from a 2D outline in the x/y plane, `depth` thick along z, centred on z = 0 before placing. */
export function slab(outline: readonly (readonly [number, number])[], depth: number, at: V3, rot?: V3, scale?: V3): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  outline.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return place(g, at, rot, scale);
}

/**
 * Open curved sheet: part of a cylinder wall from angle `start` to `start + span` (degrees,
 * 0 = +z front, 90 = +x). Mark it double sided when used as a part.
 */
export const sheet = (rTop: number, rBottom: number, h: number, seg: number, start: number, span: number, at: V3, rot?: V3, scale?: V3): THREE.BufferGeometry =>
  place(new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, true, start * DEG, span * DEG), at, rot, scale);

/**
 * Cloth worn across the body: a tilted band round the torso, from the left shoulder to the right hip,
 * `width` broad with a soft fold along its middle. `pad` lifts it clear of thicker clothes.
 */
export function sash(width: number, pad = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, 12, 2, true);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  // Squarer than an ellipse, as the torso is.
  const soft = (v: number): number => Math.sign(v) * Math.sqrt(Math.abs(v));
  for (let i = 0; i < pos.count; i++) {
    const k = Math.abs(pos.getY(i)) < 0.01 ? 1.09 : 1;
    pos.setXYZ(i, soft(pos.getX(i)) * (0.275 + pad) * k, pos.getY(i) * width, soft(pos.getZ(i)) * (0.132 + pad) * k);
  }
  return place(g, [-0.01, 1.235, 0], [0, 0, 53]);
}

/** Chain of rods through a polyline (bow staves, curved blades). Radius can taper from r0 to r1. */
export function chain(points: readonly V3[], r0: number, r1 = r0, seg = 4): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const n = points.length - 1;
  for (let i = 0; i < n; i++) {
    const ra = r0 + ((r1 - r0) * i) / n;
    const rb = r0 + ((r1 - r0) * (i + 1)) / n;
    out.push(rod(points[i]!, points[i + 1]!, ra, seg, rb));
  }
  return out;
}

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();

/**
 * Flat strip through a polyline (blades, flags on poles). Width per point runs along `side`
 * (made perpendicular to each segment); `thick` is the other cross axis. A width of 0 makes a point.
 */
export function strip(points: readonly V3[], widths: readonly number[], thick: number, side: V3): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    _y.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _y.length();
    _y.multiplyScalar(1 / len);
    _x.set(side[0], side[1], side[2]);
    _x.addScaledVector(_y, -_x.dot(_y)).normalize();
    _z.crossVectors(_x, _y);
    const g = taper(widths[i]!, thick, widths[i + 1]!, thick, len, [0, 0, 0]);
    _m.makeBasis(_x, _y, _z).setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    g.applyMatrix4(_m);
    out.push(g);
  }
  return out;
}

/** Point at `t` meters along direction `d` (unit) from `from`. */
export const along = (from: V3, d: V3, t: number): V3 => [from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t];

/** Unit vector. */
export function unit(x: number, y: number, z: number): V3 {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/** Unit vector from a to b. */
export const dirOf = (a: V3, b: V3): V3 => unit(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Unit vector perpendicular to `d` (unit), as close to `ref` as possible. */
export function perp(d: V3, ref: V3): V3 {
  const k = ref[0] * d[0] + ref[1] * d[1] + ref[2] * d[2];
  return unit(ref[0] - d[0] * k, ref[1] - d[1] * k, ref[2] - d[2] * k);
}

/** a + b * s. */
export const offset = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
