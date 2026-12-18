// Render-only visitors to city buildings. Each nation shares one unit batch, including
// the carried goods and occupational clothing selected by the unit shader's item group.
import * as THREE from 'three';
import { hash01 } from '../../core/rng';
import type { NationId } from '../../data/nations';
import type { VisualId } from '../../data/units';
import { carryFor } from '../units/anim/carry';
import { buildVisual, encodeTone } from '../units/build';
import { BONES_SIZE, POSE_SIZE } from '../units/rig';
import { VisualBatch } from '../units/VisualBatch';
import { townCostume, townGoods, type TownRole } from './townspeopleKit';
import { poseVisitor } from './townspeoplePose';

export type { TownRole } from './townspeopleKit';

/** One soft oval per visitor, drawn in one pass instead of casting sun shadows. */
function contacts(): THREE.InstancedMesh<THREE.CircleGeometry, THREE.MeshBasicMaterial> {
  const geometry = new THREE.CircleGeometry(0.5, 12).rotateX(-Math.PI / 2).scale(0.82, 1, 1.16).translate(0, 0.025, 0);
  const rgba = new Float32Array(geometry.attributes.position.count * 4).fill(1);
  // CircleGeometry has a centre vertex followed by its rim.
  for (let i = 7; i < rgba.length; i += 4) rgba[i] = 0;
  geometry.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, color: 0x160f08, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, 64);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.name = 'townspeople-contact';
  mesh.count = 0;
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export class Townspeople {
  // VisualBatch owns its meshes in a scene. Keep them all under a single, lazy child.
  private readonly scene = new THREE.Scene();
  private readonly byNation = new Map<NationId, VisualBatch>();
  private readonly batches: VisualBatch[] = [];
  private readonly pose = new Float32Array(POSE_SIZE);
  private readonly bones = new Float32Array(BONES_SIZE);
  private readonly tint = new THREE.Color();
  private readonly shade = contacts();
  private now = 0;
  private lastColor = -1;
  visible = 0;
  drawCalls = 0;
  triangles = 0;

  constructor(private readonly parent: THREE.Group) {
    this.scene.name = 'townspeople';
    this.scene.add(this.shade);
  }

  /** Interpolated game time in seconds. Stopping the game also freezes the gestures. */
  begin(now: number): void {
    this.now = now;
    this.visible = this.drawCalls = this.triangles = 0;
    for (const batch of this.batches) batch.count = 0;
  }

  /** Feet at x/y/z, facing from +Z towards +X. Stride is distance in metres and
   * moving may blend from 0 to 1 when starting or stopping a walk. */
  add(x: number, y: number, z: number, facing: number, nation: NationId, color: number, seed: number,
      role: TownRole, stride: number, moving: boolean | number, distanceSq = 0): void {
    let batch = this.byNation.get(nation);
    if (!batch) {
      const built = buildVisual(townCostume(nation));
      batch = new VisualBatch(this.scene, `visitor_${nation}` as VisualId, built, carryFor('staff', false), 1);
      this.byNation.set(nation, batch);
      this.batches.push(batch);
      if (!this.scene.parent) this.parent.add(this.scene);
    }
    // VisualBatch grows its bone texture with the existing data. Preserve the roots
    // too, as visitors are streamed in one pass without an upfront crowd count.
    if (batch.count === batch.capacity) {
      const roots = batch.mesh.instanceMatrix.array;
      batch.ensure(batch.count + 1);
      batch.mesh.instanceMatrix.array.set(roots);
    }
    if (color !== this.lastColor) {
      this.tint.setHex(color);
      this.lastColor = color;
    }
    const size = 0.94 + 0.12 * hash01(seed * 73 + 11);
    const tone = encodeTone(hash01(seed * 31 + 7), townGoods[role]);
    poseVisitor(this.pose, this.bones, role, this.now, hash01(seed * 47 + 23), stride / size, Number(moving));
    batch.write(batch.count++, this.bones, x, y, z, Math.cos(facing), Math.sin(facing), size,
      this.tint.r, this.tint.g, this.tint.b, tone, distanceSq);
    this.visible++;
  }

  end(opacity = 1): void {
    if (!this.visible || opacity <= 0) {
      this.hide();
      return;
    }
    this.scene.visible = true;
    const shade = this.shade;
    if (shade.instanceMatrix.count < this.visible) {
      // Release the old instance buffer before replacing it. Geometry and material stay shared.
      shade.dispose();
      shade.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(this.visible * 2 * 16), 16)
        .setUsage(THREE.DynamicDrawUsage);
    }
    shade.count = 0;
    for (const batch of this.batches) {
      batch.setOpacity(opacity);
      batch.mesh.castShadow = false;
      batch.commit();
      if (!batch.count) continue;
      const roots = batch.mesh.instanceMatrix.array;
      shade.instanceMatrix.array.set(roots.subarray(0, batch.count * 16), shade.count * 16);
      shade.count += batch.count;
      this.triangles += batch.triangles * batch.count;
      this.drawCalls++;
    }
    shade.material.opacity = 0.42 * opacity;
    shade.instanceMatrix.needsUpdate = true;
    this.drawCalls++;
    this.triangles += 12 * shade.count;
  }

  hide(): void {
    this.scene.visible = false;
    this.visible = this.drawCalls = this.triangles = this.shade.count = 0;
    for (const batch of this.batches) batch.hide();
  }

  dispose(): void {
    this.scene.removeFromParent();
    for (const batch of this.batches) batch.dispose();
    this.batches.length = 0;
    this.byNation.clear();
    this.shade.dispose();
    this.shade.geometry.dispose();
    this.shade.material.dispose();
  }
}
