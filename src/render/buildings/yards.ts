// The trodden ground round every building: earth that starts under the pad and fades out unevenly into the
// grass, so a pad's straight edge does not cut the lawn. One mesh for all buildings (one draw call), laid
// on the slope of the ground with the material of the deposits' beds (territory/deposits.ts).

import * as THREE from 'three';
import { heightAt, normalAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import type { GroundUniforms } from '../fog/groundShader';
import { BED_LIFT, makeBedMaterial } from '../territory/deposits';
import { DUST } from '../territory/patches';
import { rnd } from '../world/noise';
import type { StrategicUniform } from '../world/strategicTint';

/** Where a building stands and how big its footprint is. */
export interface YardSpot {
  id: number;
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
}

/** Points along the edge are about this far apart (m). */
const STEP = 1.8;
/** Rings from the inside out: distance past the footprint, how much of it is random (m), opacity. */
const RINGS = [
  [-0.4, 0, 0.95],
  [0.5, 0.8, 0.78],
  [2, 2.4, 0],
] as const;
/** Floats per vertex: position, normal, colour with opacity. */
const STRIDE = 10;

interface Yard {
  key: number;
  verts: Float32Array;
  /** Points round one ring. */
  n: number;
}

export class Yards {
  readonly mesh: THREE.Mesh;
  private readonly cache = new Map<number, Yard>();
  private readonly spots: YardSpot[] = [];
  private drawn = -1;

  constructor(parent: THREE.Object3D, private readonly map: MapData, tint: StrategicUniform, fog: GroundUniforms) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), makeBedMaterial(tint, fog));
    this.mesh.name = 'building-yards';
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  begin(): void {
    this.spots.length = 0;
  }

  add(spot: YardSpot): void {
    this.spots.push(spot);
  }

  /** Show the yards of the buildings added since begin(); the mesh is built again only when they changed. */
  end(show: boolean): void {
    this.mesh.visible = show && this.spots.length > 0;
    let sum = this.spots.length;
    for (const s of this.spots) sum = (Math.imul(sum, 31) + keyOf(s)) | 0;
    if (sum === this.drawn) return;
    this.drawn = sum;
    this.build();
  }

  /** The ground moved: lay every yard again. */
  refresh(): void {
    this.cache.clear();
    this.drawn = -1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  private build(): void {
    const old = new Map(this.cache);
    this.cache.clear();
    const yards = this.spots.map((s) => {
      const key = keyOf(s);
      const was = old.get(s.id);
      const yard = was?.key === key ? was : this.lay(s, key);
      this.cache.set(s.id, yard);
      return yard;
    });
    const count = yards.reduce((k, y) => k + y.verts.length, 0);
    const data = new Float32Array(count);
    const index: number[] = [];
    let at = 0;
    for (const { verts, n } of yards) {
      const v = at / STRIDE;
      data.set(verts, at);
      at += verts.length;
      for (let ring = 0; ring + 1 < RINGS.length; ring++) {
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const a = v + ring * n;
          index.push(a + i, a + n + i, a + n + j, a + i, a + n + j, a + j);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    const buffer = new THREE.InterleavedBuffer(data, STRIDE);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
    g.setAttribute('color', new THREE.InterleavedBufferAttribute(buffer, 4, 6));
    g.setIndex(index);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }

  /** One building's rings, from +z round by +x (counter-clockwise seen from above). */
  private lay(s: YardSpot, key: number): Yard {
    const hw = s.w / 2;
    const hd = s.d / 2;
    // Edge points with their outward direction; a corner points along the diagonal, so it comes out round.
    const edge: [number, number, number, number][] = [];
    const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
    for (let c = 0; c < 4; c++) {
      const [ax, az] = corners[c]!;
      const [bx, bz] = corners[(c + 1) % 4]!;
      const n = Math.max(2, Math.round((ax === bx ? s.d : s.w) / STEP));
      edge.push([ax * hw, az * hd, ax * Math.SQRT1_2, az * Math.SQRT1_2]);
      for (let i = 1; i < n; i++) {
        const t = i / n;
        edge.push([(ax + (bx - ax) * t) * hw, (az + (bz - az) * t) * hd, (ax + bx) / 2, (az + bz) / 2]);
      }
    }
    const cos = Math.cos(s.rot);
    const sin = Math.sin(s.rot);
    const verts = new Float32Array(edge.length * RINGS.length * STRIDE);
    let k = 0;
    RINGS.forEach(([out, wild, alpha], ring) => {
      const c = DUST[ring === 0 ? 0 : 1];
      edge.forEach(([ex, ez, nx, nz], i) => {
        const r = out + wild * (rnd(s.id, i, 5011 + ring) - 0.3);
        const lx = ex + nx * r;
        const lz = ez + nz * r;
        const x = s.x + lx * cos + lz * sin;
        const z = s.z - lx * sin + lz * cos;
        const shade = 0.88 + 0.2 * rnd(s.id, i + ring * 97, 5021);
        verts.set([x, heightAt(this.map, x, z) + BED_LIFT, z, ...normalAt(this.map, x, z), c[0] * shade, c[1] * shade, c[2] * shade, alpha], k);
        k += STRIDE;
      });
    });
    return { key, verts, n: edge.length };
  }
}

function keyOf(s: YardSpot): number {
  let h = s.id;
  for (const v of [s.x, s.z, s.rot, s.w, s.d]) h = (Math.imul(h, 16777619) ^ Math.round(v * 64)) | 0;
  return h;
}
