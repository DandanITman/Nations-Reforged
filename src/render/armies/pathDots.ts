// Dotted planned paths of armies (docs/TECH.md section 24.7, GDD 10.1): flat discs laid on the walking
// surface along a polyline, tilted to the slope, flowing toward the goal, with a larger disc at the goal.
// One instanced draw for every army; colour and alpha per dot. Buffers are written in place.

import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { surfaceAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import type { Vec2 } from '../../core/math';

/** Slope sample step (m) for tilting a dot. */
const SLOPE_STEP = 0.5;

/** Per-instance alpha for MeshBasicMaterial. */
const VERT_PARS = 'attribute float aDotAlpha;\nvarying float vDotAlpha;\n';
const FRAG_PARS = 'varying float vDotAlpha;\n';

export class DotLayer {
  readonly mesh: THREE.InstancedMesh;
  readonly capacity: number;
  /** Dots written since begin(). */
  count = 0;
  private readonly matrices: Float32Array;
  private readonly colors: Float32Array;
  private readonly alphas: Float32Array;
  private readonly alphaAttr: THREE.InstancedBufferAttribute;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, capacity: number, name: string, renderOrder: number) {
    this.capacity = capacity;
    const geometry = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
    geometry.deleteAttribute('uv');
    geometry.deleteAttribute('normal');
    this.alphas = new Float32Array(capacity);
    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphas, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aDotAlpha', this.alphaAttr);

    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = VERT_PARS + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvDotAlpha = aDotAlpha;');
      shader.fragmentShader = FRAG_PARS + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.a *= vDotAlpha;');
    };
    material.customProgramCacheKey = () => 'row-path-dots';
    this.material = material;

    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = renderOrder;
    mesh.name = name;
    this.matrices = mesh.instanceMatrix.array as Float32Array;
    this.colors = mesh.instanceColor.array as Float32Array;
    this.mesh = mesh;
    scene.add(mesh);
  }

  begin(): void {
    this.count = 0;
  }

  /** Add a dot of `radius` (m) on the surface at (x, z), lifted `lift`. False when full. */
  push(map: MapData, x: number, z: number, radius: number, lift: number, r: number, g: number, b: number, a: number): boolean {
    const i = this.count;
    if (i >= this.capacity) return false;
    this.count = i + 1;
    const h = surfaceAt(map, x, z);
    const gx = (surfaceAt(map, x + SLOPE_STEP, z) - h) / SLOPE_STEP;
    const gz = (surfaceAt(map, x, z + SLOPE_STEP) - h) / SLOPE_STEP;
    // Up = the surface normal; local x = the slope tangent along x; local z = x cross up.
    let l = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
    const nx = -gx * l;
    const ny = l;
    const nz = -gz * l;
    l = 1 / Math.sqrt(1 + gx * gx);
    const tx = l;
    const ty = gx * l;
    const zx = ty * nz;
    const zy = -tx * nz;
    const zz = tx * ny - ty * nx;
    const m = this.matrices;
    const o = i * 16;
    m[o] = tx * radius;
    m[o + 1] = ty * radius;
    m[o + 2] = 0;
    m[o + 3] = 0;
    m[o + 4] = nx;
    m[o + 5] = ny;
    m[o + 6] = nz;
    m[o + 7] = 0;
    m[o + 8] = zx * radius;
    m[o + 9] = zy * radius;
    m[o + 10] = zz * radius;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = h + lift;
    m[o + 14] = z;
    m[o + 15] = 1;
    const c = i * 3;
    this.colors[c] = r;
    this.colors[c + 1] = g;
    this.colors[c + 2] = b;
    this.alphas[i] = a;
    return true;
  }

  /** Show this frame's dots and upload just their range. */
  commit(): void {
    const mesh = this.mesh;
    const n = this.count;
    mesh.count = n;
    mesh.visible = n > 0;
    if (n === 0) return;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, n * 16);
    mesh.instanceMatrix.needsUpdate = true;
    const col = mesh.instanceColor!;
    col.clearUpdateRanges();
    col.addUpdateRange(0, n * 3);
    col.needsUpdate = true;
    this.alphaAttr.clearUpdateRanges();
    this.alphaAttr.addUpdateRange(0, n);
    this.alphaAttr.needsUpdate = true;
  }

  /** Alpha of dot `i` (tests). */
  alphaAt(i: number): number {
    return this.alphas[i]!;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.material.dispose();
  }
}

/** Look of one path. */
export interface PathStyle {
  /** Dot spacing and radius (m), already scaled for the view. */
  step: number;
  radius: number;
  lift: number;
  /** Flow offset 0..1 of one step (moves the dots toward the goal). */
  phase: number;
  /** Goal disc size as a multiple of the dot radius. */
  endScale: number;
  /** Most dots along the path; a longer path stretches its spacing. */
  maxDots: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
}

/**
 * Lays out paths as dots. Holds the polyline scratch, so writing a path every frame allocates nothing.
 */
export class PathWriter {
  /** x, z pairs of the polyline being written (grows rarely). */
  private pts = new Float64Array(128);

  /**
   * Write the dots of `path` from the point nearest (fromX, fromZ) to its end, then the goal disc. A
   * path of one point runs from (fromX, fromZ) to it. Dots sit at fixed arc lengths (plus the flow), so
   * they stay put on the ground while the army walks past them. Returns the dots written.
   */
  write(layer: DotLayer, map: MapData, path: readonly Vec2[], fromX: number, fromZ: number, s: PathStyle): number {
    const n = path.length;
    if (n === 0) return 0;
    const before = layer.count;
    const count = n === 1 ? 2 : n;
    if (count * 2 > this.pts.length) this.pts = new Float64Array(count * 4);
    const p = this.pts;
    if (n === 1) {
      p[0] = fromX;
      p[1] = fromZ;
      p[2] = path[0]!.x;
      p[3] = path[0]!.z;
    } else {
      for (let k = 0; k < n; k++) {
        p[k * 2] = path[k]!.x;
        p[k * 2 + 1] = path[k]!.z;
      }
    }

    // Total length, and the arc length of the point nearest the army.
    let total = 0;
    let best = Infinity;
    let s0 = 0;
    for (let k = 0; k < count - 1; k++) {
      const ax = p[k * 2]!;
      const az = p[k * 2 + 1]!;
      const dx = p[k * 2 + 2]! - ax;
      const dz = p[k * 2 + 3]! - az;
      const len2 = dx * dx + dz * dz;
      const len = Math.sqrt(len2);
      let t = len2 > 1e-9 ? ((fromX - ax) * dx + (fromZ - az) * dz) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - fromX;
      const ez = az + dz * t - fromZ;
      const d2 = ex * ex + ez * ez;
      if (d2 < best) {
        best = d2;
        s0 = total + len * t;
      }
      total += len;
    }
    const endX = p[(count - 1) * 2]!;
    const endZ = p[(count - 1) * 2 + 1]!;
    const left = total - s0;
    if (left < s.step * 0.5) {
      // At the goal: only the goal disc, while the army is not standing on it.
      if (left > 0.01) pushEnd(layer, map, endX, endZ, s);
      return layer.count - before;
    }
    const step = left / s.step > s.maxDots ? left / s.maxDots : s.step;
    const endGap = Math.max(step * 0.6, s.radius * s.endScale * 1.4);
    // First dot at or after s0 on the flowing grid of arc lengths.
    const off = s.phase * step;
    let at = off + Math.ceil((s0 - off) / step) * step;
    let k = 0;
    let segStart = 0;
    let segLen = Math.hypot(p[2]! - p[0]!, p[3]! - p[1]!);
    const ramp = step * 1.5;
    for (; at < total - endGap; at += step) {
      while (k < count - 2 && at > segStart + segLen) {
        segStart += segLen;
        k++;
        segLen = Math.hypot(p[k * 2 + 2]! - p[k * 2]!, p[k * 2 + 3]! - p[k * 2 + 1]!);
      }
      const t = segLen > 1e-6 ? (at - segStart) / segLen : 0;
      const x = p[k * 2]! + (p[k * 2 + 2]! - p[k * 2]!) * t;
      const z = p[k * 2 + 1]! + (p[k * 2 + 3]! - p[k * 2 + 1]!) * t;
      const a = s.alpha * smoothstep(s0, s0 + ramp, at);
      if (a <= 0.01) continue;
      if (!layer.push(map, x, z, s.radius, s.lift, s.r, s.g, s.b, a)) return layer.count - before;
    }
    pushEnd(layer, map, endX, endZ, s);
    return layer.count - before;
  }
}

function pushEnd(layer: DotLayer, map: MapData, x: number, z: number, s: PathStyle): void {
  layer.push(map, x, z, s.radius * s.endScale, s.lift, s.r, s.g, s.b, s.alpha * 0.95);
}
