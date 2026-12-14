// One instanced draw for every visible soldier of one visual: root transforms in the instance
// matrix, bone matrices and paint in a float data texture. Grows when more soldiers appear.

import * as THREE from 'three';
import type { VisualId } from '../../data/units';
import { setZoomOpacity } from '../zoomFade';
import type { Carry } from './anim/carry';
import type { CombatSet } from './anim/combatSet';
import type { BuiltVisual } from './build';
import { createUnitMaterials, SOLDIER_FLOATS, SOLDIERS_PER_ROW, TEX_WIDTH, type UnitMaterials } from './material';
import { BONES_SIZE } from './rig';

/** Floats in one texture row. */
const ROW_FLOATS = TEX_WIDTH * 4;
/** Items reaching farther than this from the fist (m) get a ragdoll tip, so they lie on the ground. */
const LONG_ITEM = 0.6;

export class VisualBatch {
  readonly visual: VisualId;
  readonly carry: Carry;
  /** Culling sphere in model space: centre (0, centerY, 0). */
  readonly centerY: number;
  readonly radius: number;
  private readonly detail: BuiltVisual['detail'];
  private nearestSq = Infinity;
  /** Triangles actually submitted per person this frame (also used for shadows). */
  triangles: number;
  /** Combat clips of this visual (set by the renderer once the unit's mount is known). */
  combat: CombatSet | null = null;
  /** Tips of long items in the right and left hands (forearm bone space), for ragdolls, or null. */
  readonly tipR: readonly [number, number, number] | null;
  readonly tipL: readonly [number, number, number] | null;

  mesh: THREE.InstancedMesh;
  capacity = 0;
  /** Instances written this frame. */
  count = 0;

  private readonly scene: THREE.Scene;
  private readonly geometry: THREE.BufferGeometry;
  private readonly materials: UnitMaterials;
  private readonly bones: THREE.IUniform<THREE.DataTexture>;
  private data: Float32Array;
  private matrices: Float32Array;
  /** Texture rows (SOLDIERS_PER_ROW soldiers each) and one reusable upload range per row. */
  private rows = 0;
  private readonly rowRanges: { start: number; count: number }[] = [];

  constructor(scene: THREE.Scene, visual: VisualId, built: BuiltVisual, carry: Carry, capacity: number) {
    this.scene = scene;
    this.visual = visual;
    this.carry = carry;
    this.centerY = built.centerY;
    this.radius = built.radius;
    this.triangles = built.triangles;
    this.tipR = built.heldR !== null && built.heldR.reach > LONG_ITEM ? built.heldR.tip : null;
    this.tipL = built.heldL !== null && built.heldL.reach > LONG_ITEM ? built.heldL.tip : null;
    this.geometry = built.geometry;
    this.detail = built.detail;
    this.geometry.setIndex(new THREE.BufferAttribute(this.detail.indices, 1));
    this.bones = { value: new THREE.DataTexture() };
    this.materials = createUnitMaterials(this.bones);
    setZoomOpacity(this.materials.main, 1);
    this.data = new Float32Array(0);
    this.matrices = new Float32Array(0);
    this.mesh = this.allocate(capacity);
  }

  /** Make room for at least `n` soldiers. Rare: only when squads appear. */
  ensure(n: number): void {
    if (n <= this.capacity) return;
    const old = this.mesh;
    this.mesh = this.allocate(Math.max(n, Math.ceil(this.capacity * 1.5)));
    this.mesh.visible = old.visible;
    this.scene.remove(old);
    old.dispose();
  }

  /** Write instance `i`: root transform, cached model-space bones and paint. */
  write(
    i: number,
    bones: Float32Array,
    x: number,
    y: number,
    z: number,
    cos: number,
    sin: number,
    k: number,
    pr: number,
    pg: number,
    pb: number,
    tone: number,
    distanceSq = 0,
  ): void {
    // One draw per visual. The closest person in the batch sets its detail.
    const d2 = distanceSq / (k * k);
    this.nearestSq = i === 0 ? d2 : Math.min(this.nearestSq, d2);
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
    const p = i * SOLDIER_FLOATS;
    d.set(bones, p);
    d[p + BONES_SIZE] = pr;
    d[p + BONES_SIZE + 1] = pg;
    d[p + BONES_SIZE + 2] = pb;
    d[p + BONES_SIZE + 3] = tone;
  }

  /** Upload this frame's instances and show or hide the mesh. */
  commit(lodScale = 1): void {
    const mesh = this.mesh;
    mesh.count = this.count;
    mesh.visible = this.count > 0;
    if (this.count === 0) return;
    // Small dead bands keep an advancing rank from flickering at a boundary.
    const detail = this.detail;
    const d2 = this.nearestSq / (lodScale * lodScale);
    const prev = this.triangles * 3;
    const far = prev === detail.far ? 95 : 105;
    const mid = prev <= detail.mid ? 52 : 59;
    const count = d2 >= far * far ? detail.far : d2 >= mid * mid ? detail.mid : detail.indices.length;
    this.geometry.setDrawRange(0, count);
    this.triangles = count / 3;
    // The matrix buffer is small: upload it whole. The bone texture uploads only the rows in use
    // (one range per row, as three.js expects), or whole when every row is in use.
    mesh.instanceMatrix.needsUpdate = true;
    const tex = this.bones.value;
    const ranges = tex.updateRanges;
    ranges.length = 0;
    const used = Math.ceil(this.count / SOLDIERS_PER_ROW);
    if (used < this.rows) {
      for (let r = 0; r < used; r++) {
        const range = this.rowRanges[r]!;
        range.start = r * ROW_FLOATS;
        range.count = ROW_FLOATS;
        ranges.push(range);
      }
    }
    tex.needsUpdate = true;
  }

  /** Strategic zoom fade. Transparent only while partly faded. */
  setOpacity(opacity: number): void {
    setZoomOpacity(this.materials.main, opacity);
    // Once the badge dominates, skip the shadow pass just as for mounts.
    this.mesh.castShadow = opacity > 0.35;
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
    const rows = Math.max(1, Math.ceil(want / SOLDIERS_PER_ROW));
    const capacity = rows * SOLDIERS_PER_ROW;

    const data = new Float32Array(rows * ROW_FLOATS);
    data.set(this.data.subarray(0, Math.min(this.data.length, data.length)));
    const tex = new THREE.DataTexture(data, TEX_WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    this.bones.value.dispose();
    this.bones.value = tex;
    this.data = data;
    this.rows = rows;
    while (this.rowRanges.length < rows) this.rowRanges.push({ start: 0, count: 0 });

    const mesh = new THREE.InstancedMesh(this.geometry, this.materials.main, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.matrices = mesh.instanceMatrix.array as Float32Array;
    mesh.customDepthMaterial = this.materials.depth;
    mesh.customDistanceMaterial = this.materials.distance;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Culling is per soldier on the CPU; the shader moves vertices, so three.js bounds would be wrong.
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.name = `units:${this.visual}`;
    this.scene.add(mesh);
    this.capacity = capacity;
    return mesh;
  }
}
