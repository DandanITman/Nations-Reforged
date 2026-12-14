// Small pure helpers for combat effects. No three.js, so unit tests can use them directly.

/**
 * Camera shake from a blast of `strength` (0 to 1) seen from `d` meters away.
 * Half strength at `half` meters, falling off with the square of the distance beyond.
 */
export function shakeAt(strength: number, d: number, half: number): number {
  const k = d / half;
  return strength / (1 + k * k);
}

/**
 * Write a column-major 4x4 matrix into `out` at `o`: local +z along the unit vector (dx, dy, dz),
 * local +x level (perpendicular to world up where possible), scaled by (sx, sy, sz), at (x, y, z).
 */
export function writeAxisMatrix(
  out: Float32Array,
  o: number,
  dx: number,
  dy: number,
  dz: number,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
): void {
  // x axis = up cross d (level), or (1, 0, 0) cross d when d is nearly vertical.
  let ax = dz;
  let ay = 0;
  let az = -dx;
  let l = Math.sqrt(ax * ax + az * az);
  if (l < 1e-4) {
    ax = 0;
    ay = -dz;
    az = dy;
    l = Math.sqrt(ay * ay + az * az) || 1;
  }
  ax /= l;
  ay /= l;
  az /= l;
  // y axis = d cross x.
  const bx = dy * az - dz * ay;
  const by = dz * ax - dx * az;
  const bz = dx * ay - dy * ax;
  out[o] = ax * sx;
  out[o + 1] = ay * sx;
  out[o + 2] = az * sx;
  out[o + 3] = 0;
  out[o + 4] = bx * sy;
  out[o + 5] = by * sy;
  out[o + 6] = bz * sy;
  out[o + 7] = 0;
  out[o + 8] = dx * sz;
  out[o + 9] = dy * sz;
  out[o + 10] = dz * sz;
  out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = y;
  out[o + 14] = z;
  out[o + 15] = 1;
}

/**
 * Write a column-major 4x4 matrix into `out` at `o`: rotation of `angle` about the unit axis
 * (ax, ay, az), then non-uniform scale (sx, sy, sz), at (x, y, z).
 */
export function writeSpinMatrix(
  out: Float32Array,
  o: number,
  ax: number,
  ay: number,
  az: number,
  angle: number,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  out[o] = (t * ax * ax + c) * sx;
  out[o + 1] = (t * ax * ay + s * az) * sx;
  out[o + 2] = (t * ax * az - s * ay) * sx;
  out[o + 3] = 0;
  out[o + 4] = (t * ax * ay - s * az) * sy;
  out[o + 5] = (t * ay * ay + c) * sy;
  out[o + 6] = (t * ay * az + s * ax) * sy;
  out[o + 7] = 0;
  out[o + 8] = (t * ax * az + s * ay) * sz;
  out[o + 9] = (t * ay * az - s * ax) * sz;
  out[o + 10] = (t * az * az + c) * sz;
  out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = y;
  out[o + 14] = z;
  out[o + 15] = 1;
}

/**
 * Write a column-major 4x4 matrix into `out` at `o`: a turn of `yaw` about world up (local +z then faces
 * (sin yaw, cos yaw), TECH section 4), after a roll of `roll` about local +x, then non-uniform scale
 * (sx, sy, sz), at (x, y, z). A rolling log: its axis is local x, across its heading.
 */
export function writeYawRollMatrix(
  out: Float32Array,
  o: number,
  yaw: number,
  roll: number,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const ca = Math.cos(roll);
  const sa = Math.sin(roll);
  out[o] = c * sx;
  out[o + 1] = 0;
  out[o + 2] = -s * sx;
  out[o + 3] = 0;
  out[o + 4] = s * sa * sy;
  out[o + 5] = ca * sy;
  out[o + 6] = c * sa * sy;
  out[o + 7] = 0;
  out[o + 8] = s * ca * sz;
  out[o + 9] = -sa * sz;
  out[o + 10] = c * ca * sz;
  out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = y;
  out[o + 14] = z;
  out[o + 15] = 1;
}

/** Write a column-major 4x4 matrix into `out` at `o`: the unit quaternion (qx, qy, qz, qw), uniform scale `k`, at (x, y, z). */
export function writeQuatMatrix(
  out: Float32Array,
  o: number,
  qx: number,
  qy: number,
  qz: number,
  qw: number,
  k: number,
  x: number,
  y: number,
  z: number,
): void {
  const xx = qx * qx;
  const yy = qy * qy;
  const zz = qz * qz;
  const xy = qx * qy;
  const xz = qx * qz;
  const yz = qy * qz;
  const wx = qw * qx;
  const wy = qw * qy;
  const wz = qw * qz;
  out[o] = (1 - 2 * (yy + zz)) * k;
  out[o + 1] = 2 * (xy + wz) * k;
  out[o + 2] = 2 * (xz - wy) * k;
  out[o + 3] = 0;
  out[o + 4] = 2 * (xy - wz) * k;
  out[o + 5] = (1 - 2 * (xx + zz)) * k;
  out[o + 6] = 2 * (yz + wx) * k;
  out[o + 7] = 0;
  out[o + 8] = 2 * (xz + wy) * k;
  out[o + 9] = 2 * (yz - wx) * k;
  out[o + 10] = (1 - 2 * (xx + yy)) * k;
  out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = y;
  out[o + 14] = z;
  out[o + 15] = 1;
}

/** Hash of an integer to [0, 1) (render-only variety: tumble axes, flicker phases). */
export function idHash(id: number, salt: number): number {
  let h = Math.imul((id | 0) ^ Math.imul(salt | 0, 0x27d4eb2d), 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca77);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Zero a 4x4 matrix slot (an instance that draws nothing). */
export function writeZeroMatrix(out: Float32Array, o: number): void {
  for (let i = 0; i < 16; i++) out[o + i] = 0;
}

/** Alpha envelope of a particle at life fraction `t`: rise over `fadeIn`, then fall with power `pow`. */
export function particleAlpha(t: number, fadeIn: number, pow: number): number {
  if (t >= 1) return 0;
  const rise = fadeIn > 0 && t < fadeIn ? t / fadeIn : 1;
  return rise * Math.pow(1 - t, pow);
}

/** Size growth at life fraction `t`: fast at first, then slow (smoke billows out and hangs). */
export function particleGrowth(t: number): number {
  const u = 1 - (t > 1 ? 1 : t);
  return 1 - u * u * u;
}
