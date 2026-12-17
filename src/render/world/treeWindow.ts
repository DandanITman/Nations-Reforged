import * as THREE from 'three';

// The full forest keeps its original instance slots for chopping, saplings and
// flooding. Only the visible subset is sent to WebGL, still one draw per type.
interface Batch {
  source: THREE.InstancedMesh;
  draw: THREE.InstancedMesh;
  version: number;
  colorVersion: number;
  count: number;
  /** Source index to packed draw slot plus one, zero outside the window. */
  slots: Uint32Array;
}

// Include crowns outside the frame, the full length of a falling tree and its
// low sun shadow. Also allows a small camera motion before the next refill.
const MARGIN = 32;
// Bound the number of scattered GPU writes before switching to one packed upload.
const MAX_RANGES = 64;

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
    this.batches.push({ source, draw, version: -1, colorVersion: -1, count: -1, slots: new Uint32Array(source.instanceMatrix.count) });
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
      const matrices = batch.version !== source.instanceMatrix.version || batch.count !== source.count;
      const colors = batch.colorVersion !== colorVersion || batch.count !== source.count;
      if (!changed && !matrices && !colors) continue;
      const patched = !changed && !colors && this.patchTransforms(batch);
      batch.version = source.instanceMatrix.version;
      batch.colorVersion = colorVersion;
      batch.count = source.count;
      source.instanceMatrix.clearUpdateRanges();
      source.instanceColor?.clearUpdateRanges();
      if (patched) continue;
      const m = source.instanceMatrix.array;
      const d = draw.instanceMatrix.array;
      const c = source.instanceColor?.array;
      const tint = draw.instanceColor?.array;
      let n = 0;
      let repacked = false;
      for (let i = 0; i < source.count; i++) {
        const offset = i * 16;
        this.sphere.center.fromArray(m, offset + 12);
        if (this.hasView && !this.frustum.intersectsSphere(this.sphere)) {
          slots[i] = 0;
          continue;
        }
        // A wide pan often keeps every tree of a type in the same slot.
        // Reuse their packed transforms and colours instead of uploading
        // an identical buffer merely because the camera moved.
        const moved = slots[i] !== n + 1;
        if (moved) {
          slots[i] = n + 1;
          repacked = true;
        }
        if (moved || matrices) for (let j = 0; j < 16; j++) d[n * 16 + j] = m[offset + j]!;
        if ((moved || colors) && c && tint) {
          tint[n * 3] = c[i * 3]!;
          tint[n * 3 + 1] = c[i * 3 + 1]!;
          tint[n * 3 + 2] = c[i * 3 + 2]!;
        }
        n++;
      }
      draw.count = n;
      draw.visible = n > 0;
      if (n && (repacked || matrices)) this.upload(draw.instanceMatrix, n);
      if (n && (repacked || colors) && draw.instanceColor) this.upload(draw.instanceColor, n);
    }
  }

  /** A static view usually keeps the same slots while saplings grow or trees
   * topple. Repack only if a changed tree crosses the culling boundary. */
  private patchTransforms({ source, draw, slots }: Batch): boolean {
    const { array: m, updateRanges } = source.instanceMatrix;
    if (!updateRanges.length) return false;
    const target = draw.instanceMatrix;
    const d = target.array;
    let dirty = false;
    for (const { start, count } of updateRanges) {
      const end = Math.min(source.count, Math.ceil((start + count) / 16));
      for (let i = Math.floor(start / 16); i < end; i++) {
        const offset = i * 16, slot = slots[i]! - 1;
        this.sphere.center.fromArray(m, offset + 12);
        const visible = !this.hasView || this.frustum.intersectsSphere(this.sphere);
        if (visible !== (slot >= 0)) return false;
        if (!visible) continue;
        const dest = slot * 16;
        let j = 0;
        while (j < 16 && d[dest + j] === m[offset + j]) j++;
        if (j === 16) continue;
        for (; j < 16; j++) d[dest + j] = m[offset + j]!;
        // Ground and forest updates can both run before the next WebGL draw.
        // Append so the second sync never loses the first one's pending ranges.
        if (target.updateRanges.length <= MAX_RANGES) target.addUpdateRange(dest, 16);
        dirty = true;
      }
    }
    if (dirty) {
      if (target.updateRanges.length > MAX_RANGES) this.upload(target, draw.count);
      else target.needsUpdate = true;
    }
    return true;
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
