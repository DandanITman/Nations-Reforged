// 3x4 affine matrices in flat float arrays (12 floats, row-major: r00 r01 r02 tx, r10 ... , r20 ...),
// the layout the rigid unit shader reads. Allocation free; used by horse and gun posing every frame.

/** Floats per matrix. */
export const M34 = 12;

type Arr = Float32Array | Float64Array;

/** out[o..] = Euler XYZ rotation (radians, as three.js and the soldier rig) plus translation. */
export function compose(out: Arr, o: number, ex: number, ey: number, ez: number, tx: number, ty: number, tz: number): void {
  const a = ex === 0 ? 1 : Math.cos(ex);
  const b = ex === 0 ? 0 : Math.sin(ex);
  const c = ey === 0 ? 1 : Math.cos(ey);
  const d = ey === 0 ? 0 : Math.sin(ey);
  const e = ez === 0 ? 1 : Math.cos(ez);
  const f = ez === 0 ? 0 : Math.sin(ez);
  const ae = a * e;
  const af = a * f;
  const be = b * e;
  const bf = b * f;
  out[o] = c * e;
  out[o + 1] = -c * f;
  out[o + 2] = d;
  out[o + 3] = tx;
  out[o + 4] = af + be * d;
  out[o + 5] = ae - bf * d;
  out[o + 6] = -b * c;
  out[o + 7] = ty;
  out[o + 8] = bf - ae * d;
  out[o + 9] = be + af * d;
  out[o + 10] = a * c;
  out[o + 11] = tz;
}

/** compose() with its six numbers read from v: (ex, ey, ez, tx, ty, tz). For hot paths. */
export function composeV(out: Arr, o: number, v: Float64Array): void {
  const ex = v[0]!;
  const ey = v[1]!;
  const ez = v[2]!;
  const a = ex === 0 ? 1 : Math.cos(ex);
  const b = ex === 0 ? 0 : Math.sin(ex);
  const c = ey === 0 ? 1 : Math.cos(ey);
  const d = ey === 0 ? 0 : Math.sin(ey);
  const e = ez === 0 ? 1 : Math.cos(ez);
  const f = ez === 0 ? 0 : Math.sin(ez);
  out[o] = c * e;
  out[o + 1] = -c * f;
  out[o + 2] = d;
  out[o + 3] = v[3]!;
  out[o + 4] = a * f + b * e * d;
  out[o + 5] = a * e - b * f * d;
  out[o + 6] = -b * c;
  out[o + 7] = v[4]!;
  out[o + 8] = b * f - a * e * d;
  out[o + 9] = b * e + a * f * d;
  out[o + 10] = a * c;
  out[o + 11] = v[5]!;
}

/** out[o..] = rotation about x by `angle` plus translation: the fast path for legs and barrels. */
export function rotX(out: Arr, o: number, angle: number, tx: number, ty: number, tz: number): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  out[o] = 1;
  out[o + 1] = 0;
  out[o + 2] = 0;
  out[o + 3] = tx;
  out[o + 4] = 0;
  out[o + 5] = c;
  out[o + 6] = -s;
  out[o + 7] = ty;
  out[o + 8] = 0;
  out[o + 9] = s;
  out[o + 10] = c;
  out[o + 11] = tz;
}

/** out[o..] = rotation about x given its cosine and sine, plus translation (no trig). */
export function rotXcs(out: Arr, o: number, c: number, s: number, tx: number, ty: number, tz: number): void {
  out[o] = 1;
  out[o + 1] = 0;
  out[o + 2] = 0;
  out[o + 3] = tx;
  out[o + 4] = 0;
  out[o + 5] = c;
  out[o + 6] = -s;
  out[o + 7] = ty;
  out[o + 8] = 0;
  out[o + 9] = s;
  out[o + 10] = c;
  out[o + 11] = tz;
}

/** out[o..] = a[ao..] * b[bo..]. `out` must not overlap a or b at those offsets. */
export function mul(out: Arr, o: number, a: Arr, ao: number, b: Arr, bo: number): void {
  const a00 = a[ao]!;
  const a01 = a[ao + 1]!;
  const a02 = a[ao + 2]!;
  const a03 = a[ao + 3]!;
  const a10 = a[ao + 4]!;
  const a11 = a[ao + 5]!;
  const a12 = a[ao + 6]!;
  const a13 = a[ao + 7]!;
  const a20 = a[ao + 8]!;
  const a21 = a[ao + 9]!;
  const a22 = a[ao + 10]!;
  const a23 = a[ao + 11]!;
  for (let r = 0; r < 3; r++) {
    const b0 = b[bo + r]!;
    const b1 = b[bo + 4 + r]!;
    const b2 = b[bo + 8 + r]!;
    out[o + r] = a00 * b0 + a01 * b1 + a02 * b2;
    out[o + 4 + r] = a10 * b0 + a11 * b1 + a12 * b2;
    out[o + 8 + r] = a20 * b0 + a21 * b1 + a22 * b2;
  }
  const b3 = b[bo + 3]!;
  const b7 = b[bo + 7]!;
  const b11 = b[bo + 11]!;
  out[o + 3] = a00 * b3 + a01 * b7 + a02 * b11 + a03;
  out[o + 7] = a10 * b3 + a11 * b7 + a12 * b11 + a13;
  out[o + 11] = a20 * b3 + a21 * b7 + a22 * b11 + a23;
}

/** Point scratch for `apply`. */
export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** v = m[o..] applied to point (x, y, z). */
export function apply(m: Arr, o: number, x: number, y: number, z: number, v: P3): void {
  v.x = m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]!;
  v.y = m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]!;
  v.z = m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]!;
}

/** Copy one matrix. */
export function copy34(out: Arr, o: number, a: Arr, ao: number): void {
  for (let i = 0; i < M34; i++) out[o + i] = a[ao + i]!;
}
