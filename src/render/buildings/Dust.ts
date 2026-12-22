// Dust puffs for buildings (docs/TECH.md 22.4): when a site is placed, a building is finished, razed, or
// pops into a new era. Soft puffs that swell, drift up and thin out (the dust mode of objectives/glows.ts).
// One instanced draw, a fixed pool, no per-frame allocations.

import type * as THREE from 'three';
import { Glows } from '../objectives/glows';
import { lin } from '../world/palette';

const POOL = 256;
const DUST = lin(0xc9b48f);
const DUST_DARK = lin(0x9c8a6c);
/** Opacity of a fresh puff at its heart. */
const ALPHA = 0.85;

export class Dust {
  readonly mesh: THREE.Mesh;
  private readonly puffs: Glows;
  private readonly px = new Float32Array(POOL);
  private readonly py = new Float32Array(POOL);
  private readonly pz = new Float32Array(POOL);
  private readonly vx = new Float32Array(POOL);
  private readonly vy = new Float32Array(POOL);
  private readonly vz = new Float32Array(POOL);
  private readonly age = new Float32Array(POOL);
  private readonly life = new Float32Array(POOL);
  private readonly size = new Float32Array(POOL);
  /** Shade of each puff, 0 (light) to 1 (dark): it travels with the puff into its draw slot. */
  private readonly shade = new Float32Array(POOL);
  private next = 0;
  private live = 0;
  private seed = 1;

  constructor(parent: THREE.Object3D) {
    this.puffs = new Glows(parent, POOL, true);
    this.mesh = this.puffs.mesh;
    this.mesh.name = 'building-dust';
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
      this.shade[i] = this.rand();
    }
    this.live = Math.min(POOL, this.live + n);
  }

  update(dt: number): void {
    if (this.live === 0) return;
    this.puffs.begin();
    for (let i = 0; i < POOL; i++) {
      const life = this.life[i]!;
      if (life <= 0) continue;
      const a = this.age[i]! + dt;
      if (a >= life) {
        this.life[i] = 0;
        continue;
      }
      this.age[i] = a;
      const drag = Math.exp(-2.2 * dt);
      this.vx[i] = this.vx[i]! * drag;
      this.vz[i] = this.vz[i]! * drag;
      this.vy[i] = this.vy[i]! * Math.exp(-1.2 * dt);
      this.px[i] = this.px[i]! + this.vx[i]! * dt;
      this.py[i] = this.py[i]! + this.vy[i]! * dt;
      this.pz[i] = this.pz[i]! + this.vz[i]! * dt;
      const f = a / life;
      const k = 1.5 * this.size[i]! * Math.min(1, 0.4 + f * 4) * (1 + 1.2 * f);
      const t = this.shade[i]!;
      this.puffs.add(
        this.px[i]!,
        this.py[i]! + k * 0.3,
        this.pz[i]!,
        k,
        DUST[0] + (DUST_DARK[0] - DUST[0]) * t,
        DUST[1] + (DUST_DARK[1] - DUST[1]) * t,
        DUST[2] + (DUST_DARK[2] - DUST[2]) * t,
        ALPHA * Math.min(1, f * 10) * (1 - f) * (1 - f * 0.5),
      );
    }
    this.live = this.puffs.count;
    this.puffs.end(1);
  }

  /** Live puffs (tests and stats). */
  get active(): number {
    return this.live;
  }

  dispose(): void {
    this.puffs.dispose();
  }
}
