// Render-only hashing and value noise for colour and shape variety. Never used by the sim.

import { hash32 } from '../../core/rng';

/** Stable random in [0, 1) for item `i`, channel `k` and a seed. */
export const rnd = (i: number, k: number, seed: number): number =>
  hash32(Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca6b) ^ seed) / 4294967296;

/** Hash of a 2D lattice point to [0, 1). */
const lattice = (ix: number, iz: number, seed: number): number =>
  hash32(Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1) ^ seed) / 4294967296;

/** Smooth value noise in [0, 1). One lattice cell per unit. */
export function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = lattice(ix, iz, seed);
  const b = lattice(ix + 1, iz, seed);
  const c = lattice(ix, iz + 1, seed);
  const d = lattice(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Two octaves of value noise in [0, 1). */
export function fbm2(x: number, z: number, seed: number): number {
  return valueNoise(x, z, seed) * 0.65 + valueNoise(x * 2.03 + 17.1, z * 2.03 - 9.7, seed ^ 0x5bd1e995) * 0.35;
}

/** Stable random in [0, 1) for a 3D point (rounded to 0.1 mm), so shared mesh vertices move together. */
export function pointHash(x: number, y: number, z: number, seed: number): number {
  const kx = Math.round(x * 1e4);
  const ky = Math.round(y * 1e4);
  const kz = Math.round(z * 1e4);
  return hash32(Math.imul(kx, 73856093) ^ Math.imul(ky, 19349663) ^ Math.imul(kz, 83492791) ^ seed) / 4294967296;
}
