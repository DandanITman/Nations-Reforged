// Small tumbling bits: wood splinters from shields and clods of earth from round shot and charges.
// Instanced boxes with a colour each; they fly, bounce once or twice, settle, then shrink away.

import * as THREE from 'three';
import type { Rng } from '../../core/rng';
import { Instances } from './Instances';
import { writeSpinMatrix } from './math';

const GRAVITY = 9.8;
/** Seconds a settled bit shrinks before it is gone. */
const SHRINK = 0.5;

export interface DebrisKind {
  /** Box size (x, y, z) in meters, varied by +-sizeJitter. */
  sx: number;
  sy: number;
  sz: number;
  sizeJitter: number;
  life: number;
  r: number;
  g: number;
  b: number;
  /** Colour variation (fraction). */
  shade: number;
  /** Max tumble in radians per second. */
  spin: number;
}

export class Debris {
  readonly capacity: number;
  count = 0;
  private readonly inst: Instances;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly gy: Float32Array;
  private readonly ax: Float32Array;
  private readonly ay: Float32Array;
  private readonly az: Float32Array;
  private readonly ang: Float32Array;
  private readonly angV: Float32Array;
  private readonly sx: Float32Array;
  private readonly sy: Float32Array;
  private readonly sz: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly rest: Uint8Array;
  private victim = 0;

  constructor(
    scene: THREE.Scene,
    capacity: number,
    private readonly rng: Rng,
  ) {
    this.capacity = capacity;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, flatShading: true });
    this.inst = new Instances(scene, geo, mat, capacity, true, 0);
    const f = (): Float32Array => new Float32Array(capacity);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.gy = f();
    this.ax = f();
    this.ay = f();
    this.az = f();
    this.ang = f();
    this.angV = f();
    this.sx = f();
    this.sy = f();
    this.sz = f();
    this.cr = f();
    this.cg = f();
    this.cb = f();
    this.age = f();
    this.life = f();
    this.rest = new Uint8Array(capacity);
  }

  /** Throw one bit of `kind` from (x, y, z) at (vx, vy, vz). `ground` is the surface height there. */
  emit(kind: DebrisKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, ground: number): void {
    let i = this.count;
    if (i >= this.capacity) {
      i = this.victim;
      this.victim = (this.victim + 1) % this.capacity;
    } else {
      this.count = i + 1;
    }
    const rng = this.rng;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.gy[i] = ground;
    // Random unit axis.
    let ax = rng.next() * 2 - 1;
    let ay = rng.next() * 2 - 1;
    let az = rng.next() * 2 - 1;
    const l = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
    ax /= l;
    ay /= l;
    az /= l;
    this.ax[i] = ax;
    this.ay[i] = ay;
    this.az[i] = az;
    this.ang[i] = rng.next() * Math.PI * 2;
    this.angV[i] = kind.spin * (0.4 + 0.6 * rng.next()) * (rng.next() < 0.5 ? -1 : 1);
    const j = kind.sizeJitter;
    this.sx[i] = kind.sx * (1 + j * (rng.next() * 2 - 1));
    this.sy[i] = kind.sy * (1 + j * (rng.next() * 2 - 1));
    this.sz[i] = kind.sz * (1 + j * (rng.next() * 2 - 1));
    const sh = 1 + kind.shade * (rng.next() * 2 - 1);
    this.cr[i] = kind.r * sh;
    this.cg[i] = kind.g * sh;
    this.cb[i] = kind.b * sh;
    this.age[i] = 0;
    this.life[i] = kind.life * (0.8 + 0.4 * rng.next());
    this.rest[i] = 0;
  }

  update(dt: number): void {
    let i = 0;
    while (i < this.count) {
      const age = this.age[i]! + dt;
      if (age >= this.life[i]!) {
        this.remove(i);
        continue;
      }
      this.age[i] = age;
      if (this.rest[i] === 0) {
        let vy = this.vy[i]! - GRAVITY * dt;
        const x = this.px[i]! + this.vx[i]! * dt;
        let y = this.py[i]! + vy * dt;
        const z = this.pz[i]! + this.vz[i]! * dt;
        const floor = this.gy[i]! + this.sy[i]! * 0.5;
        if (y < floor) {
          y = floor;
          if (vy < -1.2) {
            // Bounce: lose most of the energy.
            vy = -vy * 0.28;
            this.vx[i] = this.vx[i]! * 0.45;
            this.vz[i] = this.vz[i]! * 0.45;
            this.angV[i] = this.angV[i]! * 0.5;
          } else {
            vy = 0;
            this.rest[i] = 1;
          }
        }
        this.vy[i] = vy;
        this.px[i] = x;
        this.py[i] = y;
        this.pz[i] = z;
        if (this.rest[i] === 0) this.ang[i] = this.ang[i]! + this.angV[i]! * dt;
      }
      i++;
    }
  }

  /** Write instances. Hidden when `visible` is false. */
  write(visible: boolean): void {
    const n = visible ? this.count : 0;
    if (n === 0) {
      this.inst.commit(0);
      return;
    }
    const m = this.inst.matrices;
    const c = this.inst.colors;
    for (let i = 0; i < n; i++) {
      const left = this.life[i]! - this.age[i]!;
      const k = left < SHRINK ? left / SHRINK : 1;
      writeSpinMatrix(
        m,
        i * 16,
        this.ax[i]!,
        this.ay[i]!,
        this.az[i]!,
        this.ang[i]!,
        this.sx[i]! * k,
        this.sy[i]! * k,
        this.sz[i]! * k,
        this.px[i]!,
        this.py[i]!,
        this.pz[i]!,
      );
      c[i * 3] = this.cr[i]!;
      c[i * 3 + 1] = this.cg[i]!;
      c[i * 3 + 2] = this.cb[i]!;
    }
    this.inst.commit(n);
  }

  clear(): void {
    this.count = 0;
  }

  dispose(): void {
    this.inst.dispose();
    this.inst.mesh.geometry.dispose();
    (this.inst.mesh.material as THREE.Material).dispose();
  }

  private remove(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.px[i] = this.px[last]!;
    this.py[i] = this.py[last]!;
    this.pz[i] = this.pz[last]!;
    this.vx[i] = this.vx[last]!;
    this.vy[i] = this.vy[last]!;
    this.vz[i] = this.vz[last]!;
    this.gy[i] = this.gy[last]!;
    this.ax[i] = this.ax[last]!;
    this.ay[i] = this.ay[last]!;
    this.az[i] = this.az[last]!;
    this.ang[i] = this.ang[last]!;
    this.angV[i] = this.angV[last]!;
    this.sx[i] = this.sx[last]!;
    this.sy[i] = this.sy[last]!;
    this.sz[i] = this.sz[last]!;
    this.cr[i] = this.cr[last]!;
    this.cg[i] = this.cg[last]!;
    this.cb[i] = this.cb[last]!;
    this.age[i] = this.age[last]!;
    this.life[i] = this.life[last]!;
    this.rest[i] = this.rest[last]!;
  }
}
