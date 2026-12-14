// Strategic zoom stand-ins (docs/TECH.md 12 and 22.4): each building becomes a simple block over its
// footprint in the owner's colour, so cities stay readable on the war map. One instanced draw.

import * as THREE from 'three';
import { setZoomOpacity } from '../zoomFade';

export class StrategicBlocks {
  mesh: THREE.InstancedMesh;
  private readonly parent: THREE.Object3D;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly geometry: THREE.BufferGeometry;
  private count = 0;
  private readonly color = new THREE.Color();

  constructor(parent: THREE.Object3D, capacity = 64) {
    this.parent = parent;
    // Unit block: x and z in [-0.5, 0.5], y in [0, 1]; the top is lighter than the sides.
    const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const v = nor.getY(i) > 0.5 ? 1.0 : 0.78;
      col[i * 3] = v;
      col[i * 3 + 1] = v;
      col[i * 3 + 2] = v;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    this.geometry = g;
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    setZoomOpacity(this.material, 1);
    this.mesh = this.allocate(capacity);
  }

  begin(): void {
    this.count = 0;
  }

  /**
   * A block of w by d by h at (x, y, z) facing rot, in linear colour. `dy` raises the +x end and
   * lowers the -x end by dy / 2 (wall lines following a slope); `dz` does the same along z (tilted fields).
   */
  add(x: number, y: number, z: number, cos: number, sin: number, w: number, d: number, h: number, r: number, g: number, b: number, dy = 0, dz = 0): void {
    if (this.count >= this.mesh.instanceMatrix.count) this.grow();
    const i = this.count++;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const o = i * 16;
    m[o] = cos * w;
    m[o + 1] = dy;
    m[o + 2] = -sin * w;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = h;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = sin * d;
    m[o + 9] = dz;
    m[o + 10] = cos * d;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    this.mesh.setColorAt(i, this.color.setRGB(r, g, b));
  }

  /** Upload and fade (opacity 0 hides, 1 is opaque). */
  end(opacity: number): void {
    const mesh = this.mesh;
    mesh.count = this.count;
    mesh.visible = this.count > 0 && opacity > 0.001;
    if (!mesh.visible) return;
    setZoomOpacity(this.material, opacity);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private grow(): void {
    const old = this.mesh;
    const next = this.allocate(old.instanceMatrix.count * 2);
    (next.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    if (old.instanceColor && next.instanceColor) (next.instanceColor.array as Float32Array).set(old.instanceColor.array as Float32Array);
    next.visible = old.visible;
    this.parent.remove(old);
    old.dispose();
    this.mesh = next;
  }

  private allocate(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, this.color.setRGB(1, 1, 1));
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    mesh.name = 'building-blocks';
    this.parent.add(mesh);
    return mesh;
  }

  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
