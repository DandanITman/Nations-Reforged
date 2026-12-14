// Painterly ground detail texture (play-test round 10, terrainMaterial.ts). One small tiling RGBA texture,
// computed in plain code (no canvas, so tests build it too), sampled at two scales in world space:
//   - R: brush strokes: short, soft-edged strokes of lighter and darker paint leaning one way (grass),
//   - G: dabs: soft round blobs of tone (dirt, sand, forest floor),
//   - B: grain: fine tiling noise with a few dark cracks (stone),
//   - A: soft tiling noise (spare: breaks edges).
// Every channel averages about 0.5, so far away (small mip levels) the detail fades to nothing.

import * as THREE from 'three';
import { rnd } from './noise';

/** Texture side in pixels. */
export const DETAIL_SIZE = 256;

/** Stable random in [0, 1) on a wrapped lattice (period `n` cells). */
function lattice(ix: number, iz: number, n: number, seed: number): number {
  const x = ((ix % n) + n) % n;
  const z = ((iz % n) + n) % n;
  return rnd(x * 4099 + z, 0, seed);
}

/** Tiling value noise over the texture, `n` cells across. */
function tileNoise(u: number, v: number, n: number, seed: number): number {
  const x = u * n;
  const z = v * n;
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = lattice(ix, iz, n, seed);
  const b = lattice(ix + 1, iz, n, seed);
  const c = lattice(ix, iz + 1, n, seed);
  const d = lattice(ix + 1, iz + 1, n, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/**
 * Paints a soft stroke into a wrapped float buffer: centre (cx, cy), direction a, half length L and half
 * width W in pixels, paint value v. The stroke fades at its ends and edges.
 */
function stroke(buf: Float32Array, cx: number, cy: number, a: number, L: number, W: number, v: number, alpha: number): void {
  const N = DETAIL_SIZE;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const r = Math.ceil(Math.max(L, W)) + 1;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const along = dx * ca + dy * sa;
      const across = -dx * sa + dy * ca;
      const fu = 1 - (along / L) ** 2;
      if (fu <= 0) continue;
      const fw = 1 - Math.min(1, Math.max(0, (Math.abs(across) - W * 0.35) / (W * 0.65)));
      if (fw <= 0) continue;
      // Brush strokes are heavier at the start and taper toward the end.
      const w = Math.min(1, fu * 1.6) * fw * alpha * (0.75 + 0.25 * (1 - along / L) * 0.5);
      const x = (((Math.round(cx) + dx) % N) + N) % N;
      const y = (((Math.round(cy) + dy) % N) + N) % N;
      const o = y * N + x;
      buf[o] = buf[o]! * (1 - w) + v * w;
    }
  }
}

/** Builds the four channels (0..1 floats each). */
export function detailChannels(): Float32Array[] {
  const N = DETAIL_SIZE;
  const strokes = new Float32Array(N * N).fill(0.5);
  const dabs = new Float32Array(N * N).fill(0.5);
  const grain = new Float32Array(N * N);
  const soft = new Float32Array(N * N);
  // Strokes: most lean one way, the rest wander; light strokes are thinner than dark ones.
  for (let i = 0; i < 1500; i++) {
    const v = rnd(i, 0, 0x91d3);
    const light = v > 0.5;
    const a = 0.4 + (rnd(i, 1, 0x91d3) - 0.5) * (rnd(i, 2, 0x91d3) < 0.8 ? 0.9 : 3);
    const L = 5 + 9 * rnd(i, 3, 0x91d3);
    const W = (light ? 1.1 : 1.6) + 1.4 * rnd(i, 4, 0x91d3);
    stroke(strokes, rnd(i, 5, 0x91d3) * N, rnd(i, 6, 0x91d3) * N, a, L, W, 0.5 + (v - 0.5) * 1.1, 0.8);
  }
  // Dabs: round soft blobs.
  for (let i = 0; i < 600; i++) {
    const r = 3 + 9 * rnd(i, 0, 0x2b77);
    stroke(dabs, rnd(i, 1, 0x2b77) * N, rnd(i, 2, 0x2b77) * N, rnd(i, 3, 0x2b77) * Math.PI, r, r, 0.5 + (rnd(i, 4, 0x2b77) - 0.5) * 0.9, 0.7);
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const v = y / N;
      const o = y * N + x;
      grain[o] = tileNoise(u, v, 64, 11) * 0.45 + tileNoise(u, v, 32, 12) * 0.3 + tileNoise(u, v, 128, 13) * 0.25;
      soft[o] = tileNoise(u, v, 8, 21) * 0.6 + tileNoise(u, v, 16, 22) * 0.4;
    }
  }
  // A few dark cracks in the grain.
  for (let i = 0; i < 40; i++) {
    stroke(grain, rnd(i, 0, 0x6c1f) * N, rnd(i, 1, 0x6c1f) * N, rnd(i, 2, 0x6c1f) * Math.PI, 8 + 14 * rnd(i, 3, 0x6c1f), 0.9, 0.12, 0.8);
  }
  return [strokes, dabs, grain, soft];
}

let tex: THREE.DataTexture | null = null;

/** The shared ground detail texture (tiling, mipmapped, linear data). */
export function terrainDetail(): THREE.DataTexture {
  if (tex !== null) return tex;
  const N = DETAIL_SIZE;
  const ch = detailChannels();
  const data = new Uint8Array(N * N * 4);
  for (let o = 0; o < N * N; o++) {
    for (let k = 0; k < 4; k++) data[o * 4 + k] = Math.round(Math.min(1, Math.max(0, ch[k]![o]!)) * 255);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  t.name = 'terrain-detail';
  t.needsUpdate = true;
  tex = t;
  return t;
}
