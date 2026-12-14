// An InstancedMesh whose matrices (and colours) the owner writes in place. It grows by doubling
// when asked for more room (rare: a rebuild), and uploads only the instances in use.

import * as THREE from 'three';
import { markRange } from './BillboardLayer';

export class Instances {
  mesh: THREE.InstancedMesh;
  private cap: number;
  /**
   * Instances written but not yet uploaded. three.js uploads only meshes it draws, so while the mesh
   * is hidden the dirty ranges of several commits must add up instead of replacing each other.
   */
  private pendFrom = 0;
  private pendTo = 0;
  private readonly onUpload = (): void => {
    this.pendFrom = 0;
    this.pendTo = 0;
  };

  constructor(
    private readonly scene: THREE.Scene,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    capacity: number,
    private readonly colored: boolean,
    private readonly renderOrder = 0,
  ) {
    this.cap = Math.max(8, capacity);
    this.mesh = this.build(this.cap);
  }

  get capacity(): number {
    return this.cap;
  }

  get matrices(): Float32Array {
    return this.mesh.instanceMatrix.array as Float32Array;
  }

  get colors(): Float32Array {
    return this.mesh.instanceColor!.array as Float32Array;
  }

  /** Make room for `n` instances. Existing contents are lost when it grows. */
  ensure(n: number): void {
    if (n <= this.cap) return;
    let cap = this.cap;
    while (cap < n) cap *= 2;
    const visible = this.mesh.visible;
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.cap = cap;
    this.mesh = this.build(cap);
    this.mesh.visible = visible;
  }

  /** Draw the first `n` instances and upload all of them. */
  commit(n: number): void {
    this.commitRange(n, 0, n);
  }

  /** Draw the first `n` instances; upload instances [from, to) plus any not uploaded yet. */
  commitRange(n: number, from: number, to: number): void {
    const m = this.mesh;
    m.count = n;
    m.visible = n > 0;
    if (to > from) {
      if (this.pendTo > this.pendFrom) {
        if (this.pendFrom < from) from = this.pendFrom;
        if (this.pendTo > to) to = this.pendTo;
      }
      this.pendFrom = from;
      this.pendTo = to;
    } else if (this.pendTo > this.pendFrom) {
      from = this.pendFrom;
      to = this.pendTo;
    } else {
      return;
    }
    markRange(m.instanceMatrix, from * 16, (to - from) * 16);
    if (this.colored) markRange(m.instanceColor!, from * 3, (to - from) * 3);
  }

  /** True while written instances wait for an upload (the mesh was not drawn since). */
  get pending(): boolean {
    return this.pendTo > this.pendFrom;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.dispose();
  }

  private build(cap: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(this.geometry, this.material, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceMatrix.onUpload(this.onUpload);
    if (this.colored) {
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    this.pendFrom = 0;
    this.pendTo = 0;
    m.count = 0;
    m.visible = false;
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.renderOrder = this.renderOrder;
    this.scene.add(m);
    return m;
  }
}
