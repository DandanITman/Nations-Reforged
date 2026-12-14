// Instanced draws of the rare resources (docs/TECH.md section 31): the merchants' stalls and the strategic
// markers (one instanced draw per model, the building material's instance data: owner colour and an
// open clip) and the gems' glints (camera-facing sparkles in one additive draw). The buffers are small
// (a few dozen instances at most) and are uploaded whole when they change, without update ranges, so a
// frame allocates nothing; they grow on demand and never shrink.

import * as THREE from 'three';
import { NO_CLIP } from '../buildings/Batch';

export class RareBatch {
  mesh: THREE.InstancedMesh;
  count = 0;
  capacity = 0;

  private readonly parent: THREE.Object3D;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.Material;
  private readonly depth: THREE.Material | null;
  private readonly name: string;
  private iData!: THREE.InstancedBufferAttribute;
  private matrices!: Float32Array;
  private data!: Float32Array;

  constructor(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, depth: THREE.Material | null, name: string, capacity = 8) {
    this.parent = parent;
    this.geometry = geometry;
    this.material = material;
    this.depth = depth;
    this.name = name;
    this.mesh = this.allocate(Math.max(1, capacity), null);
  }

  /**
   * The next instance: x, y, z, facing cos and sin, scale, colour r, g, b (linear). Fill it, then add():
   * numbers handed over in a typed array are never boxed, so adding allocates nothing.
   */
  readonly next = new Float32Array(9);

  /** Add the instance in `next`. */
  add(): void {
    if (this.count >= this.capacity) this.grow();
    const n = this.next;
    const x = n[0]!;
    const y = n[1]!;
    const z = n[2]!;
    const cos = n[3]!;
    const sin = n[4]!;
    const k = n[5]!;
    const i = this.count++;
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
    const d = this.data;
    const p = i * 4;
    d[p] = n[6]!;
    d[p + 1] = n[7]!;
    d[p + 2] = n[8]!;
    d[p + 3] = NO_CLIP;
  }

  /** Show this frame's instances (uploaded whole) or hide the mesh. */
  commit(): void {
    const mesh = this.mesh;
    mesh.count = this.count;
    mesh.visible = this.count > 0;
    if (this.count === 0) return;
    mesh.instanceMatrix.needsUpdate = true;
    this.iData.needsUpdate = true;
  }

  /**
   * Drop the mesh. The geometry stays with its owner, iData included: disposing the geometry then
   * frees iData's GPU buffer too (three only frees the attributes a geometry still has).
   */
  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
  }

  private grow(): void {
    const old = this.mesh;
    const keepM = this.matrices;
    const keepD = this.data;
    // The GPU buffers of this geometry are made again with the bigger instance data.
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
    if (this.depth !== null) {
      mesh.customDepthMaterial = this.depth;
      mesh.castShadow = true;
    }
    mesh.receiveShadow = true;
    // Culling is per instance on the CPU.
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

const GLINT_VERT = /* glsl */ `
attribute vec4 iPos;
attribute vec3 iCol;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vUv = position.xy;
  vCol = iCol;
  vec4 mv = modelViewMatrix * vec4( iPos.xyz, 1.0 );
  mv.xy += position.xy * iPos.w;
  gl_Position = projectionMatrix * mv;
}
`;

// A four-pointed star with a bright core, like the objectives' glints.
const GLINT_FRAG = /* glsl */ `
uniform float uFade;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  float r = length( vUv );
  float sx = max( 0.0, 1.0 - abs( vUv.x ) * 9.0 ) * max( 0.0, 1.0 - abs( vUv.y ) );
  float sy = max( 0.0, 1.0 - abs( vUv.y ) * 9.0 ) * max( 0.0, 1.0 - abs( vUv.x ) );
  float a = ( max( sx, sy ) + pow( max( 0.0, 1.0 - r * 2.6 ), 2.0 ) ) * uFade;
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( vCol * a, 1.0 );
  #include <colorspace_fragment>
}
`;

/** Camera-facing sparkles in one additive draw. */
export class RareGlints {
  readonly mesh: THREE.Mesh;
  count = 0;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly fade: THREE.IUniform<number> = { value: 1 };
  private pos!: THREE.InstancedBufferAttribute;
  private col!: THREE.InstancedBufferAttribute;
  private capacity = 0;

  constructor(parent: THREE.Object3D, capacity = 16) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.allocate(Math.max(1, capacity));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uFade: this.fade },
      vertexShader: GLINT_VERT,
      fragmentShader: GLINT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'rares:glints';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  begin(): void {
    this.count = 0;
  }

  /** The next sparkle: x, y, z, world radius, linear colour r, g, b scaled by its brightness. Fill it, then add(). */
  readonly next = new Float32Array(7);

  /** Add the sparkle in `next`. */
  add(): void {
    const n = this.next;
    if (!(n[3]! > 0) || n[4]! + n[5]! + n[6]! <= 0) return;
    if (this.count >= this.capacity) this.allocate(this.capacity * 2);
    const i = this.count++;
    const p = this.pos.array as Float32Array;
    const c = this.col.array as Float32Array;
    p[i * 4] = n[0]!;
    p[i * 4 + 1] = n[1]!;
    p[i * 4 + 2] = n[2]!;
    p[i * 4 + 3] = n[3]!;
    c[i * 3] = n[4]!;
    c[i * 3 + 1] = n[5]!;
    c[i * 3 + 2] = n[6]!;
  }

  /** Fade the whole layer (strategic zoom); set only when it changes. */
  setFade(fade: number): void {
    if (this.fade.value !== fade) this.fade.value = fade;
  }

  /** Upload this frame's sparkles. */
  end(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0 && this.fade.value > 0.001;
    if (!this.mesh.visible) return;
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  private allocate(capacity: number): void {
    const pos = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    const col = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    col.setUsage(THREE.DynamicDrawUsage);
    if (this.pos) {
      (pos.array as Float32Array).set(this.pos.array as Float32Array);
      (col.array as Float32Array).set(this.col.array as Float32Array);
      // New buffers replace the old ones on the GPU too.
      this.geometry.dispose();
    }
    this.geometry.setAttribute('iPos', pos);
    this.geometry.setAttribute('iCol', col);
    this.pos = pos;
    this.col = col;
    this.capacity = capacity;
  }
}
