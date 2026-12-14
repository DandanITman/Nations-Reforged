// Plain 2D vector math on the ground plane (x, z). No three.js here.
// Facing convention (see docs/TECH.md section 4): forward = (sin f, cos f), right = (cos f, -sin f).

export interface Vec2 {
  x: number;
  z: number;
}

export const v2 = (x = 0, z = 0): Vec2 => ({ x, z });
export const copy = (a: Vec2): Vec2 => ({ x: a.x, z: a.z });
export const set = (out: Vec2, x: number, z: number): Vec2 => {
  out.x = x;
  out.z = z;
  return out;
};
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, z: a.z + b.z });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, z: a.z * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.z * b.z;
export const len = (a: Vec2): number => Math.hypot(a.x, a.z);
export const len2 = (a: Vec2): number => a.x * a.x + a.z * a.z;
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
export const dist2 = (a: Vec2, b: Vec2): number => {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
};
export const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  z: a.z + (b.z - a.z) * t,
});
export const normalize = (a: Vec2): Vec2 => {
  const l = Math.hypot(a.x, a.z);
  return l > 1e-9 ? { x: a.x / l, z: a.z / l } : { x: 0, z: 0 };
};

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Unit vector a soldier facing `f` looks along. */
export const forward = (f: number): Vec2 => ({ x: Math.sin(f), z: Math.cos(f) });
/** Unit vector to the right of facing `f`. */
export const right = (f: number): Vec2 => ({ x: Math.cos(f), z: -Math.sin(f) });

/** Facing angle that looks from `from` toward `to`. */
export const angleTo = (from: Vec2, to: Vec2): number => Math.atan2(to.x - from.x, to.z - from.z);
/** Facing angle of a direction vector. */
export const angleOf = (d: Vec2): number => Math.atan2(d.x, d.z);

/** Wrap an angle into (-PI, PI]. */
export const wrapAngle = (a: number): number => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
/** Signed shortest difference b - a. */
export const angleDiff = (a: number, b: number): number => wrapAngle(b - a);
/** Turn angle `a` toward `b` by at most `maxStep` radians. */
export const turnToward = (a: number, b: number, maxStep: number): number => {
  const d = angleDiff(a, b);
  if (Math.abs(d) <= maxStep) return b;
  return wrapAngle(a + Math.sign(d) * maxStep);
};
export const lerpAngle = (a: number, b: number, t: number): number => wrapAngle(a + angleDiff(a, b) * t);

/** Convert a formation-local offset (lx right, lz forward) to world space. */
export const localToWorld = (origin: Vec2, facing: number, lx: number, lz: number): Vec2 => {
  const s = Math.sin(facing);
  const c = Math.cos(facing);
  return { x: origin.x + lx * c + lz * s, z: origin.z - lx * s + lz * c };
};
