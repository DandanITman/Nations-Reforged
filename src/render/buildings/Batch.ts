// One instanced draw for every visible copy of one building model: the instance matrix holds the
// placement (position, facing, scale), iData holds the owner's colour and the clip height. Instances
// are rewritten each frame (a few hundred floats); the batch grows on demand and never shrinks.

import * as THREE from 'three';
import { indexBuildingFaces } from './finish';

/** Clip height that never clips (the shader treats clips above 9000 as a finished building). */
export const NO_CLIP = 1e4;

export class ModelBatch {
  mesh: THREE.InstancedMesh;
  count = 0;
  capacity = 0;

  private readonly parent: THREE.Object3D;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.Material;
  private readonly depth: THREE.Material | null;
  private readonly name: string;
  private readonly castShadow: boolean;
  private iData!: THREE.InstancedBufferAttribute;
  private matrices!: Float32Array;
  private data!: Float32Array;
  /** Reused upload ranges (no per-frame allocations). */
  private readonly matrixRange = { start: 0, count: 0 };
  private readonly dataRange = { start: 0, count: 0 };

  constructor(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, depth: THREE.Material | null, name: string, capacity = 8, castShadow = true) {
    this.parent = parent;
    indexBuildingFaces(geometry);
    this.geometry = geometry;
    this.material = material;
    this.depth = depth;
    this.name = name;
    this.castShadow = castShadow;
    this.mesh = this.allocate(capacity, null);
  }

  /**
   * Add an instance: position, facing (cos, sin), uniform scale k and extra height scale ky,
   * colour (linear rgb) and clip height in model space.
   */
  add(x: number, y: number, z: number, cos: number, sin: number, k: number, ky: number, r: number, g: number, b: number, clip: number): void {
    if (this.count >= this.capacity) this.grow();
    const i = this.count++;
    const m = this.matrices;
    const o = i * 16;
    m[o] = cos * k;
    m[o + 1] = 0;
    m[o + 2] = -sin * k;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = k * ky;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = sin * k;
    m[o + 9] = 0;
    m[o + 10] = cos * k;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    const d = this.data;
    const p = i * 4;
    d[p] = r;
    d[p + 1] = g;
    d[p + 2] = b;
    d[p + 3] = clip;
  }

  /**
   * Add an instance with its own scale per axis: x (sx), y (sy) and z (sz) before turning. Buildings
   * whose footprint differs from their type's size stretch their model to it.
   */
  addScaled(x: number, y: number, z: number, cos: number, sin: number, sx: number, sy: number, sz: number, r: number, g: number, b: number, clip: number): void {
    if (this.count >= this.capacity) this.grow();
    const i = this.count++;
    const m = this.matrices;
    const o = i * 16;
    m[o] = cos * sx;
    m[o + 1] = 0;
    m[o + 2] = -sin * sx;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = sy;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = sin * sz;
    m[o + 9] = 0;
    m[o + 10] = cos * sz;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    this.data4(i, r, g, b, clip);
  }

  /**
   * Add an instance like addScaled, sheared so its ground plane follows a slope: local (lx, 0, lz)
   * lands gx lx + gz lz higher (gx, gz in rise per meter of footprint, after the scale). Farm fields.
   */
  addTilted(x: number, y: number, z: number, cos: number, sin: number, sx: number, sy: number, sz: number, gx: number, gz: number, r: number, g: number, b: number, clip: number): void {
    if (this.count >= this.capacity) this.grow();
    const i = this.count++;
    const m = this.matrices;
    const o = i * 16;
    m[o] = cos * sx;
    m[o + 1] = gx * sx;
    m[o + 2] = -sin * sx;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = sy;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = sin * sz;
    m[o + 9] = gz * sz;
    m[o + 10] = cos * sz;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    this.data4(i, r, g, b, clip);
  }

  /**
   * Add an instance from a full matrix (column-major, like three.js), its axes scaled by k about the
   * origin (a pop). Wall pieces use this for their per-axis scale and ground-following shear.
   */
  addMatrix(src: ArrayLike<number>, k: number, r: number, g: number, b: number, clip: number): void {
    if (this.count >= this.capacity) this.grow();
    const i = this.count++;
    const m = this.matrices;
    const o = i * 16;
    for (let j = 0; j < 12; j++) m[o + j] = src[j]! * k;
    m[o + 12] = src[12]!;
    m[o + 13] = src[13]!;
    m[o + 14] = src[14]!;
    m[o + 15] = 1;
    this.data4(i, r, g, b, clip);
  }

  private data4(i: number, r: number, g: number, b: number, clip: number): void {
    const d = this.data;
    const p = i * 4;
    d[p] = r;
    d[p + 1] = g;
    d[p + 2] = b;
    d[p + 3] = clip;
  }

  /** Upload this frame's instances and show or hide the mesh. */
  commit(): void {
    const mesh = this.mesh;
    mesh.count = this.count;
    mesh.visible = this.count > 0;
    if (this.count === 0) return;
    const im = mesh.instanceMatrix;
    im.updateRanges.length = 0;
    this.matrixRange.count = this.count * 16;
    im.updateRanges.push(this.matrixRange);
    im.needsUpdate = true;
    const id = this.iData;
    id.updateRanges.length = 0;
    this.dataRange.count = this.count * 4;
    id.updateRanges.push(this.dataRange);
    id.needsUpdate = true;
  }

  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.deleteAttribute('iData');
  }

  private grow(): void {
    const old = this.mesh;
    const keepM = this.matrices;
    const keepD = this.data;
    // Free the old GPU buffers of this geometry (they are re-uploaded with the new instance data).
    this.geometry.dispose();
    this.mesh = this.allocate(this.capacity * 2, old);
    this.matrices.set(keepM.subarray(0, this.count * 16));
    this.data.set(keepD.subarray(0, this.count * 4));
    this.parent.remove(old);
    old.dispose();
  }

  private allocate(capacity: number, old: THREE.InstancedMesh | null): THREE.InstancedMesh {
    const data = new Float32Array(capacity * 4);
    const attr = new THREE.InstancedBufferAttribute(data, 4);
    attr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('iData', attr);
    this.iData = attr;
    this.data = data;
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.matrices = mesh.instanceMatrix.array as Float32Array;
    if (this.depth) mesh.customDepthMaterial = this.depth;
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = true;
    // Culling is per building on the CPU.
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = old?.visible ?? false;
    mesh.name = this.name;
    this.parent.add(mesh);
    this.capacity = capacity;
    return mesh;
  }
}
