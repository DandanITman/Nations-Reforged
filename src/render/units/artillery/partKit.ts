// Authoring helpers shared by the gun and siege engine models (load time only). Parts use the coat
// paint with a fixed colour so a wreck can be darkened per instance; player colour goes on stripes,
// pennants and banners. Model space: meters, y up, facing +z.

import * as THREE from 'three';
import { loft, type Ring } from '../mount/loft';
import { RigidParts } from '../mount/rigidBuild';
import { RigidPaint } from '../mount/rigidMaterial';
import { box, cyl, disc, ring, rod, slab, type V3 } from '../visuals/shapes';

export const WHITE = 0xffffff;
export const IRON = 0x34363a;
export const OAK = 0x6b4a2e;
export const DARK_OAK = 0x4a3320;
export const PALE_WOOD = 0x9a7a52;
export const ROPE = 0xb39a68;
export const STONE = 0x8d8a83;
export const LEATHER = 0x5a3b24;
export const HIDE = 0x6f4b2d;
export const BRONZE = 0xb58f45;

type Geo = THREE.BufferGeometry | THREE.BufferGeometry[];

/** Fixed colour through the coat paint (white coat normally, a dark coat for wrecks). */
export function paint(p: RigidParts, bone: number, color: number, geo: Geo, shine = 0): void {
  p.add(bone, RigidPaint.Coat, color, geo, { shine });
}

/** Player colour part. */
export function player(p: RigidParts, bone: number, geo: Geo, double = false): void {
  p.add(bone, RigidPaint.Player, WHITE, geo, { double });
}

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Timber from a to b: `w` wide along `side` (made square to the beam), `h` deep across both. */
export function beam(a: V3, b: V3, w: number, h: number, side: V3 = [1, 0, 0]): THREE.BufferGeometry {
  _y.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _y.length();
  _y.multiplyScalar(1 / len);
  _x.set(side[0], side[1], side[2]);
  _x.addScaledVector(_y, -_x.dot(_y));
  if (_x.lengthSq() < 1e-8) _x.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _x.normalize();
  _z.crossVectors(_x, _y);
  const g = new THREE.BoxGeometry(w, len, h);
  _m.makeBasis(_x, _y, _z).setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  g.applyMatrix4(_m);
  return g;
}

/** Rope or cord from a to b. */
export const rope = (a: V3, b: V3, r = 0.022): THREE.BufferGeometry => rod(a, b, r, 4);

/** Spoked wheel at (x, y, z) turning about x: iron tyre, wooden felloe, spokes and hub. */
export function spokedWheel(p: RigidParts, bone: number, x: number, r: number, wood: number, hub: number, spokes = 6, y = r, z = 0): void {
  const at: V3 = [x, y, z];
  paint(p, bone, IRON, ring(r - 0.025, 0.03, at, [-90, 90, 0], undefined, 3, 12), 0.4);
  paint(p, bone, wood, ring(r - 0.075, 0.028, at, [-90, 90, 0], undefined, 3, 12));
  for (let k = 0; k < spokes / 2; k++) paint(p, bone, wood, box(0.035, 2 * r - 0.12, 0.045, at, [(k * 360) / spokes, 0, 0]));
  paint(p, bone, hub, cyl(0.075, 0.075, 0.2, 6, at, [0, 0, 90]), 0.5);
}

/** Solid plank wheel at (x, y, z) turning about x: a disc with an iron tyre, a cross batten and a hub. */
export function solidWheel(p: RigidParts, bone: number, x: number, r: number, thick: number, wood: number, hub: number, y = r, z = 0): void {
  const at: V3 = [x, y, z];
  paint(p, bone, wood, disc(r - 0.02, thick, 10, at, [0, 90, 0]));
  paint(p, bone, IRON, ring(r - 0.02, 0.03, at, [-90, 90, 0], undefined, 3, 10), 0.4);
  const s = Math.sign(x) || 1;
  paint(p, bone, DARK_OAK, box(0.03, 2 * r - 0.12, 0.09, [x + (s * thick) / 2, y, z]));
  paint(p, bone, hub, cyl(0.08, 0.08, thick + 0.12, 6, at, [0, 0, 90]), 0.5);
}

/** A small pennant in the player colour on a staff standing at (x, y, z). Size 1 is 0.34 m long. */
export function pennant(p: RigidParts, bone: number, x: number, y: number, z: number, staff: number, wood: number, size = 1): void {
  const top = y + staff;
  paint(p, bone, wood, rod([x, y, z], [x, top, z], 0.014 * Math.max(1, size * 0.8), 4));
  const flag: [number, number][] = [
    [0, 0],
    [0.34 * size, -0.03 * size],
    [0.26 * size, -0.1 * size],
    [0.34 * size, -0.17 * size],
    [0, -0.2 * size],
  ];
  player(p, bone, slab(flag, 0.008, [x, top - 0.01, z - 0.01], [0, 90, 0]), true);
}

/** A tall banner (nobori style): a cloth hanging from a crossbar at the top of a pole. */
export function banner(p: RigidParts, bone: number, x: number, y: number, z: number, pole: number, w: number, h: number, wood: number): void {
  const top = y + pole;
  paint(p, bone, wood, rod([x, y, z], [x, top, z], 0.02, 4));
  paint(p, bone, wood, rod([x, top - 0.04, z], [x, top - 0.04, z - w], 0.012, 4));
  const cloth: [number, number][] = [
    [0, 0],
    [w, 0],
    [w, -h],
    [0, -h],
  ];
  // Hangs behind the pole (along -z); the slab outline x runs along -z after a 90 degree turn.
  player(p, bone, slab(cloth, 0.01, [x, top - 0.06, z], [0, 90, 0]), true);
}

/** Two cheeks (side planks) at x = +-x with the given (y, z) profile, on `bone`. */
export function cheeks(p: RigidParts, bone: number, x: number, profile: readonly (readonly [number, number])[], color: number, thick = 0.07): void {
  // slab outlines are (x, y) in their own plane; turned 90 degrees about y the outline x runs along -z.
  const outline = profile.map(([y, z]) => [-z, y] as [number, number]);
  for (const s of [1, -1]) paint(p, bone, color, slab(outline, thick, [x * s, 0, 0], [0, 90, 0]));
}

/** Player colour stripe along each side at x = +-x from (z0, y0) to (z1, y1). */
export function stripes(p: RigidParts, bone: number, x: number, z0: number, y0: number, z1: number, y1: number, r = 0.045): void {
  for (const s of [1, -1]) player(p, bone, rod([x * s, y0, z0], [x * s, y1, z1], r, 4));
}

/** Round barrel along +z at height y through rings of (z, radius). */
export function barrel(p: RigidParts, bone: number, color: number, y: number, rings: readonly (readonly [number, number])[], shine: number, seg = 8): void {
  const rs: Ring[] = rings.map(([z, r]) => ({ c: [0, y, z], w: 2 * r, h: 2 * r }));
  paint(p, bone, color, loft(rs, { seg }), shine);
}

/** A band (torus) round a part lying along z, at (0, y, z). */
export const band = (r: number, tube: number, y: number, z: number, seg = 10): THREE.BufferGeometry => ring(r, tube, [0, y, z], [-90, 0, 0], undefined, 3, seg);

/** Joints of every engine bone: `frame` unless given. */
export function engineJoints(count: number, frame: V3, set: Readonly<Partial<Record<number, V3>>>): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < count; i++) out.push(set[i] ?? frame);
  return out;
}

/** Box with its corners trimmed by iron straps: a crate, a counterweight, a bed end. */
export function strappedBox(p: RigidParts, bone: number, w: number, h: number, d: number, at: V3, wood: number): void {
  paint(p, bone, wood, box(w, h, d, at));
  for (const s of [-1, 1]) {
    paint(p, bone, IRON, box(0.05, h + 0.02, 0.05, [at[0] + (s * w) / 2, at[1], at[2] + d / 2]), 0.4);
    paint(p, bone, IRON, box(0.05, h + 0.02, 0.05, [at[0] + (s * w) / 2, at[1], at[2] - d / 2]), 0.4);
  }
  paint(p, bone, IRON, box(w + 0.03, 0.06, d + 0.03, [at[0], at[1] + h / 2 - 0.08, at[2]]), 0.4);
  paint(p, bone, IRON, box(w + 0.03, 0.06, d + 0.03, [at[0], at[1] - h / 2 + 0.08, at[2]]), 0.4);
}
