// Soft discs laid on the terrain (play-test round 8): craters and scorch marks, and the blobs under
// round shot and siege stones in flight. One mesh of fixed slots, one draw call. Every vertex of a disc
// sits on the heightfield (plus a small lift), so a disc on a slope or a bump follows the ground; the
// sim heightfield is only read. A disc is a centre and four rings with a colour and alpha each
// (alpha 0 at the rim), blended over the ground. No allocations after construction.

import * as THREE from 'three';
import { heightAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import { markRange } from './BillboardLayer';

/** Segments round a disc and rings out from its centre. */
const SEG = 12;
const RINGS = 4;
/** Vertices and indices per slot. */
export const DECAL_VERTS = 1 + SEG * RINGS;
const DECAL_INDICES = SEG * 3 + (RINGS - 1) * SEG * 6;
/** Lift (m) over the ground: with the polygon offset this keeps the disc on top of the terrain. */
const LIFT = 0.05;

const VERTEX = /* glsl */ `
attribute vec4 color;
varying vec4 vColor;
#include <fog_pars_vertex>
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vColor = color;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
varying vec4 vColor;
#include <fog_pars_fragment>
void main() {
  float a = vColor.a;
  if (a < 0.004) discard;
  #if defined(USE_FOG) && !defined(FOG_EXP2)
    a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor = vec4(vColor.rgb, a);
  #include <colorspace_fragment>
}
`;

/** Radius share of each ring (the last is the rim, alpha 0). */
const RING_AT = [0.32, 0.62, 1, 1.45];

export class GroundDecals {
  readonly mesh: THREE.Mesh;
  readonly slots: number;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  /** Alpha each vertex was written with (fades scale it). */
  private readonly base: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private dirtyFrom = Infinity;
  private dirtyTo = -1;

  constructor(
    scene: THREE.Scene,
    slots: number,
    private readonly map: MapData,
    renderOrder: number,
  ) {
    this.slots = slots;
    const verts = slots * DECAL_VERTS;
    this.pos = new Float32Array(verts * 3);
    this.col = new Float32Array(verts * 4);
    this.base = new Float32Array(verts);
    const index = new Uint32Array(slots * DECAL_INDICES);
    let o = 0;
    for (let s = 0; s < slots; s++) {
      const v0 = s * DECAL_VERTS;
      for (let k = 0; k < SEG; k++) {
        const k1 = (k + 1) % SEG;
        index[o++] = v0;
        index[o++] = v0 + 1 + k1;
        index[o++] = v0 + 1 + k;
      }
      for (let r = 0; r < RINGS - 1; r++) {
        const a0 = v0 + 1 + r * SEG;
        const b0 = a0 + SEG;
        for (let k = 0; k < SEG; k++) {
          const k1 = (k + 1) % SEG;
          index[o++] = a0 + k;
          index[o++] = a0 + k1;
          index[o++] = b0 + k;
          index[o++] = b0 + k;
          index[o++] = a0 + k1;
          index[o++] = b0 + k1;
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3);
    this.colAttr = new THREE.BufferAttribute(this.col, 4);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.colAttr);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      transparent: true,
      depthWrite: false,
      fog: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = renderOrder;
    mesh.visible = false;
    scene.add(mesh);
    this.mesh = mesh;
  }

  /**
   * Write disc `slot` at (x, z): radius `r`, stretched by `stretch` along the unit ground direction
   * (dx, dz), its edge made ragged by `seed` (0 to 1) and `ragged` (share of the radius). `inner` is the
   * colour and alpha of the middle (rings 0 and 1), `outer` of ring 2; ring 3 is the rim at alpha 0.
   */
  write(
    slot: number,
    x: number,
    z: number,
    r: number,
    stretch: number,
    dx: number,
    dz: number,
    seed: number,
    ragged: number,
    ir: number,
    ig: number,
    ib: number,
    ia: number,
    or: number,
    og: number,
    ob: number,
    oa: number,
  ): void {
    const v0 = slot * DECAL_VERTS;
    this.put(v0, x, z, ir, ig, ib, ia);
    // Side vector (perpendicular to the stretch).
    const sx = -dz;
    const sz = dx;
    for (let k = 0; k < SEG; k++) {
      const a = (k / SEG) * Math.PI * 2;
      // Cheap per-vertex noise from the seed: ragged edges, no two discs alike.
      const n = Math.sin(a * 3 + seed * 19.1) * 0.5 + Math.sin(a * 5 + seed * 41.7) * 0.3 + Math.sin(a * 2 + seed * 7.3) * 0.2;
      const rr = r * (1 + ragged * n);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ux = (dx * ca * stretch + sx * sa) * rr;
      const uz = (dz * ca * stretch + sz * sa) * rr;
      for (let ring = 0; ring < RINGS; ring++) {
        const f = RING_AT[ring]!;
        const v = v0 + 1 + ring * SEG + k;
        if (ring < 2) this.put(v, x + ux * f, z + uz * f, ir, ig, ib, ring === 0 ? ia : ia * 0.85);
        else if (ring === 2) this.put(v, x + ux * f, z + uz * f, or, og, ob, oa);
        else this.put(v, x + ux * f, z + uz * f, or, og, ob, 0);
      }
    }
    this.dirty(slot);
  }

  /** Scale disc `slot`'s alpha to `k` (0 to 1) of what it was written with. */
  fade(slot: number, k: number): void {
    const v0 = slot * DECAL_VERTS;
    const col = this.col;
    const base = this.base;
    for (let v = v0; v < v0 + DECAL_VERTS; v++) col[v * 4 + 3] = base[v]! * k;
    this.dirty(slot);
  }

  /** Hide disc `slot` (alpha 0). */
  clear(slot: number): void {
    this.fade(slot, 0);
  }

  /** Draw the first `n` slots (or none while `visible` is false) and upload what changed. */
  commit(n: number, visible: boolean): void {
    this.geometry.setDrawRange(0, n * DECAL_INDICES);
    this.mesh.visible = visible && n > 0;
    if (this.dirtyTo < this.dirtyFrom) return;
    const from = this.dirtyFrom;
    const count = this.dirtyTo + 1 - from;
    markRange(this.posAttr, from * DECAL_VERTS * 3, count * DECAL_VERTS * 3);
    markRange(this.colAttr, from * DECAL_VERTS * 4, count * DECAL_VERTS * 4);
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;
  }

  /** Alpha of vertex `v` of slot `slot` as drawn (tests). */
  alphaAt(slot: number, v: number): number {
    return this.col[(slot * DECAL_VERTS + v) * 4 + 3]!;
  }

  /** Height of vertex `v` of slot `slot` (tests). */
  vertexY(slot: number, v: number): number {
    return this.pos[(slot * DECAL_VERTS + v) * 3 + 1]!;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  private put(v: number, px: number, pz: number, cr: number, cg: number, cb: number, ca: number): void {
    const pos = this.pos;
    const col = this.col;
    pos[v * 3] = px;
    pos[v * 3 + 1] = heightAt(this.map, px, pz) + LIFT;
    pos[v * 3 + 2] = pz;
    col[v * 4] = cr;
    col[v * 4 + 1] = cg;
    col[v * 4 + 2] = cb;
    col[v * 4 + 3] = ca;
    this.base[v] = ca;
  }

  private dirty(slot: number): void {
    if (slot < this.dirtyFrom) this.dirtyFrom = slot;
    if (slot > this.dirtyTo) this.dirtyTo = slot;
  }
}
