// Dust puffs for buildings (docs/TECH.md 22.4): when a site is placed, a building is finished, razed, or
// pops into a new era. Low poly puffs that swell, drift up and shrink away. One instanced draw, a fixed
// pool, no per-frame allocations.

import * as THREE from 'three';
import { lin } from '../world/palette';

const POOL = 256;
const DUST = lin(0xc9b48f);
const DUST_DARK = lin(0x9c8a6c);

export class Dust {
  readonly mesh: THREE.InstancedMesh;
  private readonly px = new Float32Array(POOL);
  private readonly py = new Float32Array(POOL);
  private readonly pz = new Float32Array(POOL);
  private readonly vx = new Float32Array(POOL);
  private readonly vy = new Float32Array(POOL);
  private readonly vz = new Float32Array(POOL);
  private readonly age = new Float32Array(POOL);
  private readonly life = new Float32Array(POOL);
  private readonly size = new Float32Array(POOL);
  private readonly spin = new Float32Array(POOL);
  /** Shade of each puff, 0 (light) to 1 (dark): it travels with the puff into its draw slot. */
  private readonly shade = new Float32Array(POOL);
  private next = 0;
  private live = 0;
  private seed = 1;
  private readonly color = new THREE.Color();

  constructor(parent: THREE.Object3D) {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const mat = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.8, depthWrite: false, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, POOL);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.name = 'building-dust';
    this.mesh.renderOrder = 5;
    this.mesh.setColorAt(0, this.color.setRGB(DUST[0], DUST[1], DUST[2]));
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    parent.add(this.mesh);
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /**
   * Puffs around a footprint: `n` puffs on the edge of a w by d rectangle centred at (x, z) facing
   * `rot`, at ground height y, of about `size` meters.
   */
  burst(x: number, y: number, z: number, rot: number, w: number, d: number, n: number, size: number): void {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % POOL;
      // A point on the rectangle's edge.
      const t = this.rand() * 2 * (w + d);
      let lx: number;
      let lz: number;
      if (t < w) {
        lx = t - w / 2;
        lz = d / 2;
      } else if (t < 2 * w) {
        lx = t - w * 1.5;
        lz = -d / 2;
      } else if (t < 2 * w + d) {
        lx = w / 2;
        lz = t - 2 * w - d / 2;
      } else {
        lx = -w / 2;
        lz = t - 2 * w - d * 1.5;
      }
      const ox = lx * c + lz * s;
      const oz = -lx * s + lz * c;
      const len = Math.hypot(ox, oz) || 1;
      const out = 0.6 + this.rand() * 1.2;
      this.px[i] = x + ox;
      this.py[i] = y + 0.2 + this.rand() * 0.6;
      this.pz[i] = z + oz;
      this.vx[i] = (ox / len) * out;
      this.vy[i] = 0.4 + this.rand() * 0.7;
      this.vz[i] = (oz / len) * out;
      this.age[i] = 0;
      this.life[i] = 1.1 + this.rand() * 0.9;
      this.size[i] = size * (0.6 + this.rand() * 0.7);
      this.spin[i] = this.rand() * 6.28;
      this.shade[i] = this.rand();
    }
    this.live = Math.min(POOL, this.live + n);
  }

  update(dt: number): void {
    if (this.live === 0) return;
    const arr = this.mesh.instanceMatrix.array as Float32Array;
    const col = this.mesh.instanceColor!.array as Float32Array;
    let n = 0;
    let alive = 0;
    for (let i = 0; i < POOL; i++) {
      const life = this.life[i]!;
      if (life <= 0) continue;
      const a = this.age[i]! + dt;
      if (a >= life) {
        this.life[i] = 0;
        continue;
      }
      alive++;
      this.age[i] = a;
      const drag = Math.exp(-2.2 * dt);
      this.vx[i] = this.vx[i]! * drag;
      this.vz[i] = this.vz[i]! * drag;
      this.vy[i] = this.vy[i]! * Math.exp(-1.2 * dt);
      this.px[i] = this.px[i]! + this.vx[i]! * dt;
      this.py[i] = this.py[i]! + this.vy[i]! * dt;
      this.pz[i] = this.pz[i]! + this.vz[i]! * dt;
      const f = a / life;
      const k = this.size[i]! * Math.min(1, f * 6) * (1 - f * f * f) * (0.7 + 0.6 * f);
      const sp = this.spin[i]! + f * 1.5;
      const cs = Math.cos(sp) * k;
      const sn = Math.sin(sp) * k;
      const o = n * 16;
      arr[o] = cs;
      arr[o + 1] = 0;
      arr[o + 2] = -sn;
      arr[o + 3] = 0;
      arr[o + 4] = 0;
      arr[o + 5] = k * 0.8;
      arr[o + 6] = 0;
      arr[o + 7] = 0;
      arr[o + 8] = sn;
      arr[o + 9] = 0;
      arr[o + 10] = cs;
      arr[o + 11] = 0;
      arr[o + 12] = this.px[i]!;
      arr[o + 13] = this.py[i]!;
      arr[o + 14] = this.pz[i]!;
      arr[o + 15] = 1;
      const t = this.shade[i]!;
      col[n * 3] = DUST[0] + (DUST_DARK[0] - DUST[0]) * t;
      col[n * 3 + 1] = DUST[1] + (DUST_DARK[1] - DUST[1]) * t;
      col[n * 3 + 2] = DUST[2] + (DUST_DARK[2] - DUST[2]) * t;
      n++;
    }
    this.live = alive;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** Live puffs (tests and stats). */
  get active(): number {
    return this.live;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
