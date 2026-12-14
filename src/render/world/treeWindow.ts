import * as THREE from 'three';

// The full forest keeps its original instance slots for chopping, saplings and
// flooding. Only the visible subset is sent to WebGL, still one draw per type.
interface Batch {
  source: THREE.InstancedMesh;
  draw: THREE.InstancedMesh;
  version: number;
  colorVersion: number;
  slots: Uint32Array;
}

// Include crowns outside the frame, the full length of a falling tree and its
// low sun shadow. Also allows a small camera motion before the next refill.
const MARGIN = 32;

export class TreeWindow {
  private readonly batches: Batch[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly pv = new THREE.Matrix4();
  private readonly projection = new THREE.Matrix4();
  private hasView = false;
  private readonly last = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), MARGIN);

  /** The source remains unmodified. Only the copy is attached to the scene. */
  add(source: THREE.InstancedMesh): THREE.InstancedMesh {
    const draw = source.clone();
    draw.customDepthMaterial = source.customDepthMaterial;
    draw.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    draw.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    // The tree bounds were computed for the whole map, before compaction.
    draw.frustumCulled = false;
    this.batches.push({ source, draw, version: -1, colorVersion: -1, slots: new Uint32Array(source.instanceMatrix.count) });
    return draw;
  }

  receiveShadows(enabled: boolean): void {
    for (const { source, draw } of this.batches) draw.receiveShadow = enabled && source.receiveShadow;
  }

  view(camera: THREE.Camera): void {
    if (!this.batches.length) return;
    const e = camera.matrixWorld.elements;
    const prev = this.last.elements;
    const delta = (e[12]! - prev[12]!) ** 2 + (e[13]! - prev[13]!) ** 2 + (e[14]! - prev[14]!) ** 2;
    // A rotation can reveal distant trees much faster than a pan.
    const changed = !this.hasView || delta >= 16 || !this.projection.equals(camera.projectionMatrix) ||
      Math.abs(e[8]! - prev[8]!) > 0.002 || Math.abs(e[9]! - prev[9]!) > 0.002 || Math.abs(e[10]! - prev[10]!) > 0.002;
    if (changed) {
      this.projection.copy(camera.projectionMatrix);
      this.last.copy(camera.matrixWorld);
      this.hasView = true;
      this.pv.multiplyMatrices(this.projection, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.pv, camera.coordinateSystem, camera.reversedDepth);
    }
    this.sync(changed);
  }

  /** When the ground moves, update even a static scene with no active camera. */
  sync(changed = false): void {
    for (const batch of this.batches) {
      const { source, draw, slots } = batch;
      const colorVersion = source.instanceColor?.version ?? 0;
      const modified = batch.version !== source.instanceMatrix.version || batch.colorVersion !== colorVersion;
      if (!changed && !modified) continue;
      batch.version = source.instanceMatrix.version;
      batch.colorVersion = colorVersion;
      source.instanceMatrix.clearUpdateRanges();
      source.instanceColor?.clearUpdateRanges();
      const m = source.instanceMatrix.array;
      const d = draw.instanceMatrix.array;
      const c = source.instanceColor?.array;
      const tint = draw.instanceColor?.array;
      let n = 0;
      let dirty = false;
      for (let i = 0; i < source.count; i++) {
        const offset = i * 16;
        this.sphere.center.fromArray(m, offset + 12);
        if (this.hasView && !this.frustum.intersectsSphere(this.sphere)) continue;
        // A wide pan often keeps every tree of a type in the same slot.
        // Reuse their packed transforms and colours instead of uploading
        // an identical buffer merely because the camera moved.
        if (!modified && n < draw.count && slots[n] === i) {
          n++;
          continue;
        }
        dirty = true;
        slots[n] = i;
        for (let j = 0; j < 16; j++) d[n * 16 + j] = m[offset + j]!;
        if (c && tint) {
          tint[n * 3] = c[i * 3]!;
          tint[n * 3 + 1] = c[i * 3 + 1]!;
          tint[n * 3 + 2] = c[i * 3 + 2]!;
        }
        n++;
      }
      draw.count = n;
      draw.visible = n > 0;
      if (!dirty) continue;
      this.upload(draw.instanceMatrix, n);
      if (draw.instanceColor) this.upload(draw.instanceColor, n);
    }
  }

  private upload(attribute: THREE.BufferAttribute, n: number): void {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, n * attribute.itemSize);
    attribute.needsUpdate = true;
  }

  clear(): void {
    for (const { draw } of this.batches) {
      draw.removeFromParent();
      draw.dispose();
      draw.geometry.dispose();
    }
    this.batches.length = 0;
  }
}
