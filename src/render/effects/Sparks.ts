// Hot sparks from armour glances: fast specks that fall and cool, drawn as short additive streaks.

import type { StreakLayer } from './StreakLayer';

const GRAVITY = 9.8;
/** Streak length as seconds of travel (motion blur). */
const BLUR = 0.028;
const HEAD_WIDTH = 0.011;

export class Sparks {
  readonly capacity: number;
  count = 0;

  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private victim = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.px = new Float32Array(capacity);
    this.py = new Float32Array(capacity);
    this.pz = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.vz = new Float32Array(capacity);
    this.age = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    let i = this.count;
    if (i >= this.capacity) {
      i = this.victim;
      this.victim = (this.victim + 1) % this.capacity;
    } else {
      this.count = i + 1;
    }
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = life;
  }

  update(dt: number): void {
    const keep = Math.max(0, 1 - 1.5 * dt);
    let i = 0;
    while (i < this.count) {
      const age = this.age[i]! + dt;
      if (age >= this.life[i]!) {
        const last = --this.count;
        this.px[i] = this.px[last]!;
        this.py[i] = this.py[last]!;
        this.pz[i] = this.pz[last]!;
        this.vx[i] = this.vx[last]!;
        this.vy[i] = this.vy[last]!;
        this.vz[i] = this.vz[last]!;
        this.age[i] = this.age[last]!;
        this.life[i] = this.life[last]!;
        continue;
      }
      this.age[i] = age;
      this.vx[i] = this.vx[i]! * keep;
      this.vz[i] = this.vz[i]! * keep;
      this.vy[i] = this.vy[i]! * keep - GRAVITY * dt;
      this.px[i] = this.px[i]! + this.vx[i]! * dt;
      this.py[i] = this.py[i]! + this.vy[i]! * dt;
      this.pz[i] = this.pz[i]! + this.vz[i]! * dt;
      i++;
    }
  }

  write(layer: StreakLayer): void {
    for (let i = 0; i < this.count; i++) {
      const heat = 1 - this.age[i]! / this.life[i]!;
      const x = this.px[i]!;
      const y = this.py[i]!;
      const z = this.pz[i]!;
      layer.push(
        x - this.vx[i]! * BLUR,
        y - this.vy[i]! * BLUR,
        z - this.vz[i]! * BLUR,
        HEAD_WIDTH * 0.4,
        x,
        y,
        z,
        HEAD_WIDTH,
        // White-yellow when fresh, cooling to orange.
        2.2 + 2.6 * heat,
        0.9 + 2.2 * heat * heat,
        0.25 + 1.2 * heat * heat * heat,
        Math.min(1, heat * 1.6),
      );
    }
  }

  clear(): void {
    this.count = 0;
  }
}
