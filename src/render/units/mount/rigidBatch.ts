// One instanced draw for every visible copy of a rigid model (a horse with its tack, a gun): root
// transforms in the instance matrix, bone matrices and paint in a float data texture. Grows on
// demand, also in the middle of a frame (what was written this frame is kept).

import * as THREE from 'three';
import { setZoomOpacity } from '../../zoomFade';
import { M34 } from './mat34';
import { createRigidMaterials, rigidLayout, type RigidLayout, type RigidMaterials } from './rigidMaterial';

export class RigidBatch {
  readonly layout: RigidLayout;
  /** Floats per instance in `data`; bone b of instance i starts at i * stride + b * 12. */
  readonly stride: number;
  /** Instances written this frame. */
  count = 0;
  capacity = 0;
  mesh: THREE.InstancedMesh;
  /** Bone and paint floats, written directly by posing code. Replaced when the batch grows. */
  data: Float32Array;

  private readonly scene: THREE.Object3D;
  private readonly name: string;
  private readonly geometry: THREE.BufferGeometry;
  private readonly materials: RigidMaterials;
  private readonly bones: THREE.IUniform<THREE.DataTexture>;
  private matrices: Float32Array;
  private rows = 0;
  private readonly rowRanges: { start: number; count: number }[] = [];
  private castShadow = true;

  constructor(scene: THREE.Object3D, name: string, geometry: THREE.BufferGeometry, bones: number, capacity: number) {
    this.scene = scene;
    this.name = name;
    this.geometry = geometry;
    this.layout = rigidLayout(bones);
    this.stride = this.layout.texels * 4;
    this.bones = { value: new THREE.DataTexture() };
    this.materials = createRigidMaterials(this.bones, this.layout);
    setZoomOpacity(this.materials.main, 1);
    this.data = new Float32Array(0);
    this.matrices = new Float32Array(0);
    this.mesh = this.allocate(capacity);
  }

  /** Make room for at least `n` instances. Rare: keeps the instances already written. */
  ensure(n: number): void {
    if (n <= this.capacity) return;
    const old = this.mesh;
    this.mesh = this.allocate(Math.max(n, Math.ceil(this.capacity * 1.5)));
    this.mesh.visible = old.visible;
    this.scene.remove(old);
    old.dispose();
  }

  /** Claim the next instance slot this frame (grows when full). Returns its index. */
  next(): number {
    if (this.count >= this.capacity) this.ensure(this.count + 1);
    return this.count++;
  }

  /** Root transform of instance `i`: position, facing (cos, sin) and uniform scale. */
  root(i: number, x: number, y: number, z: number, cos: number, sin: number, k: number): void {
    const m = this.matrices;
    const o = i * 16;
    m[o] = cos * k;
    m[o + 1] = 0;
    m[o + 2] = -sin * k;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = k;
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
  }

  /** Root transform of instance `i` from v: (x, y, z, cos facing, sin facing, scale). For hot paths. */
  rootFrom(i: number, v: Float64Array): void {
    const m = this.matrices;
    const o = i * 16;
    const k = v[5]!;
    const cos = v[3]! * k;
    const sin = v[4]! * k;
    m[o] = cos;
    m[o + 1] = 0;
    m[o + 2] = -sin;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = k;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = sin;
    m[o + 9] = 0;
    m[o + 10] = cos;
    m[o + 11] = 0;
    m[o + 12] = v[0]!;
    m[o + 13] = v[1]!;
    m[o + 14] = v[2]!;
    m[o + 15] = 1;
  }

  /** Paint texels of instance `i` copied from 12 floats (player, variation, coat, points). */
  paintFrom(i: number, paint: Float32Array): void {
    this.data.set(paint, i * this.stride + this.layout.bones * M34);
  }

  /** Float offset of bone 0 of instance `i` in `data`. */
  bonesAt(i: number): number {
    return i * this.stride;
  }

  /** Paint of instance `i`: player colour and variation, then coat and points colours (linear rgb). */
  paint(i: number, pr: number, pg: number, pb: number, tone: number, cr: number, cg: number, cb: number, mr: number, mg: number, mb: number): void {
    const d = this.data;
    const p = i * this.stride + this.layout.bones * M34;
    d[p] = pr;
    d[p + 1] = pg;
    d[p + 2] = pb;
    d[p + 3] = tone;
    d[p + 4] = cr;
    d[p + 5] = cg;
    d[p + 6] = cb;
    d[p + 7] = 0;
    d[p + 8] = mr;
    d[p + 9] = mg;
    d[p + 10] = mb;
    d[p + 11] = 0;
  }

  /** Upload this frame's instances and show or hide the mesh. */
  commit(): void {
    const mesh = this.mesh;
    mesh.count = this.count;
    mesh.visible = this.count > 0;
    if (this.count === 0) return;
    mesh.instanceMatrix.needsUpdate = true;
    const tex = this.bones.value;
    const ranges = tex.updateRanges;
    ranges.length = 0;
    const rowFloats = this.layout.width * 4;
    const used = Math.ceil(this.count / this.layout.perRow);
    if (used < this.rows) {
      for (let r = 0; r < used; r++) {
        const range = this.rowRanges[r]!;
        range.start = r * rowFloats;
        range.count = rowFloats;
        ranges.push(range);
      }
    }
    tex.needsUpdate = true;
  }

  /** Strategic zoom fade. Transparent only while partly faded; shadows drop out once mostly faded. */
  setOpacity(opacity: number): void {
    setZoomOpacity(this.materials.main, opacity);
    const cast = opacity > 0.35;
    if (cast !== this.castShadow) {
      this.castShadow = cast;
      this.mesh.castShadow = cast;
    }
  }

  hide(): void {
    this.mesh.visible = false;
    this.count = 0;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.bones.value.dispose();
    this.geometry.dispose();
    this.materials.main.dispose();
    this.materials.depth.dispose();
    this.materials.distance.dispose();
  }

  private allocate(want: number): THREE.InstancedMesh {
    const l = this.layout;
    const rows = Math.max(1, Math.ceil(want / l.perRow));
    const capacity = rows * l.perRow;

    const data = new Float32Array(rows * l.width * 4);
    data.set(this.data.subarray(0, Math.min(this.data.length, data.length)));
    const tex = new THREE.DataTexture(data, l.width, rows, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    this.bones.value.dispose();
    this.bones.value = tex;
    this.data = data;
    this.rows = rows;
    while (this.rowRanges.length < rows) this.rowRanges.push({ start: 0, count: 0 });

    const mesh = new THREE.InstancedMesh(this.geometry, this.materials.main, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const matrices = mesh.instanceMatrix.array as Float32Array;
    matrices.set(this.matrices.subarray(0, Math.min(this.matrices.length, matrices.length)));
    this.matrices = matrices;
    mesh.customDepthMaterial = this.materials.depth;
    mesh.customDistanceMaterial = this.materials.distance;
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = true;
    // The shader moves vertices, so three.js bounds would be wrong; callers cull on the CPU.
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.name = this.name;
    this.scene.add(mesh);
    this.capacity = capacity;
    return mesh;
  }
}
