// A short glint behind a cutting blade. Use the tip of the actual posed model, so the streak
// follows the lunge, the horse and the terrain. One streamed mesh for the whole battlefield.
import * as THREE from 'three';
import type { SoldierAnim } from './anim/SoldierAnim';
import { Bone, bonePoint, GRIP } from './rig';

const LIFE = 0.115;
const SAMPLES = 9;
const CAP = 320;

/** Circular history for a close fighter. Each sample holds time, tip and inner edge. */
export class BladePath {
  readonly points = new Float64Array(SAMPLES * 7);
  count = 0;
  last = -1;
  frame = -1;
}

export class BladeTrails {
  private readonly positions = new THREE.BufferAttribute(new Float32Array(CAP * 12), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly colors = new THREE.BufferAttribute(new Float32Array(CAP * 16), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexColors: true });
  private readonly mesh = new THREE.Mesh(this.geo, this.mat);
  private readonly end = { x: 0, y: 0, z: 0 };
  private readonly hand = { x: 0, y: 0, z: 0 };
  private count = 0;

  constructor(scene: THREE.Scene) {
    this.mat.forceSinglePass = true;
    this.mesh.name = 'units:blade-trails';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.geo.setAttribute('position', this.positions);
    this.geo.setAttribute('color', this.colors);
    const indices: number[] = [];
    for (let v = 0; v < CAP * 4; v += 4) indices.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
    this.geo.setIndex(indices);
    scene.add(this.mesh);
  }

  begin(): void {
    this.mesh.visible = false;
    this.count = 0;
  }

  /** Called only for visible nearby fighters during a swing. */
  add(a: SoldierAnim, now: number): void {
    const tip = a.batch?.tipR;
    const c = a.cur;
    if (!tip || !c.clip || c.clip.hit < 0 || c.out || this.count === CAP) return;
    const t = c.time(now) - c.clip.hit;
    if (t < -0.17 || t > 0.22) return;
    const rush = a.set?.rush?.includes(c.clip) === true;
    const path = a.blade ??= new BladePath();
    const p = path.points;
    // A return to view, a fresh attack or a skipped frame must never draw a line across the map.
    if (path.frame !== a.frame - 1 || path.last < 0 || now - p[path.last]! > LIFE) path.count = 0;
    path.frame = a.frame;
    if (path.count === 0 || now - p[path.last]! > 0.01) {
      const e = this.end;
      const h = this.hand;
      bonePoint(a.bones, Bone.ForearmR, tip, e);
      bonePoint(a.bones, Bone.ForearmR, GRIP, h);
      const k = a.scale;
      const x = a.rx + k * (e.x * a.rc + e.z * a.rs);
      const y = a.ry + k * e.y;
      const z = a.rz + k * (e.z * a.rc - e.x * a.rs);
      const width = (a.set?.kind === 'polearm' ? 0.17 : 0.36) * (rush ? 1.45 : 1);
      const dx = (h.x - e.x) * width * k;
      const dz = (h.z - e.z) * width * k;
      const i = path.last = path.count === 0 ? 0 : (path.last + 7) % p.length;
      p[i] = now;
      p[i + 1] = x;
      p[i + 2] = y;
      p[i + 3] = z;
      p[i + 4] = x + dx * a.rc + dz * a.rs;
      p[i + 5] = y + (h.y - e.y) * width * k;
      p[i + 6] = z + dz * a.rc - dx * a.rs;
      if (path.count < SAMPLES) path.count++;
    }
    let i = path.last;
    for (let n = 1; n < path.count && this.count < CAP; n++) {
      const j = i === 0 ? p.length - 7 : i - 7;
      if (now - p[i]! >= LIFE) break;
      const dx = p[i + 1]! - p[j + 1]!;
      const dy = p[i + 2]! - p[j + 2]!;
      const dz = p[i + 3]! - p[j + 3]!;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 0.001 && d2 < 4) {
        const v = this.count++ * 4;
        this.edge(v, p, i, 1 - (now - p[i]!) / LIFE, rush);
        this.edge(v + 2, p, j, Math.max(0, 1 - (now - p[j]!) / LIFE), rush);
      }
      i = j;
    }
  }

  private edge(vertex: number, p: Float64Array, i: number, w: number, rush: boolean): void {
    this.positions.setXYZ(vertex, p[i + 1]!, p[i + 2]!, p[i + 3]!);
    this.positions.setXYZ(vertex + 1, p[i + 4]!, p[i + 5]!, p[i + 6]!);
    this.colors.setXYZW(vertex, 1, 0.94, rush ? 1 : 0.78, (rush ? 0.86 : 0.52) * w);
    this.colors.setXYZW(vertex + 1, 0.7, 0.82, 1, 0);
  }

  /** Number of rendered triangles. */
  commit(opacity: number): number {
    if (this.count === 0) return 0;
    this.mesh.visible = true;
    this.mat.opacity = opacity;
    this.geo.setDrawRange(0, this.count * 6);
    this.positions.needsUpdate = true;
    this.colors.needsUpdate = true;
    return this.count * 2;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
