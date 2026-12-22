// Soft particle pool for smoke, dust, spray and flashes. Fixed size, struct of arrays, no
// allocations after construction. Live particles stay packed at the front (swap remove).

import { smoothstep } from '../../core/math';
import type { Rng } from '../../core/rng';
import { FRAME_PUFF, FRAME_PUFF2 } from './atlas';
import type { BillboardLayer } from './BillboardLayer';
import { particleAlpha, particleGrowth } from './math';

/** A kind of puff. Sizes are quad widths in meters. */
export interface PuffKind {
  /** Seconds, varied by +-lifeJitter (a fraction). */
  life: number;
  lifeJitter: number;
  size0: number;
  size1: number;
  /** Peak alpha (or brightness for additive layers). */
  alpha: number;
  /** Colour (linear; above 1 glows on additive layers). */
  r: number;
  g: number;
  b: number;
  /** How fast velocity relaxes toward the wind, per second. */
  drag: number;
  /** Upward acceleration in m/s^2 (negative falls). */
  lift: number;
  /** Share of the wind that carries it (0 to 1). */
  wind: number;
  /** Fraction of life spent fading in. */
  fadeIn: number;
  /** Fade out power: higher fades sooner. */
  fadePow: number;
  /** Atlas frame, or -1 for a random puff frame. */
  frame: number;
  /** Max spin in radians per second. */
  spin: number;
  /** Kept faintly in strategic zoom (big cannon smoke). */
  big: boolean;
}

/** Steady breeze that carries smoke and dust (render only). */
const WIND_X = 0.55;
const WIND_Z = 0.3;
/** Strategic zoom: small puffs fade out over this range; big ones stay at BIG_FAINT. */
const SMALL_FADE_FROM = 0.3;
const SMALL_FADE_TO = 0.5;
const BIG_FAINT = 0.35;

export class Puffs {
  readonly capacity: number;
  count = 0;

  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly gy: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly s0: Float32Array;
  private readonly s1: Float32Array;
  private readonly alpha: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  private readonly drag: Float32Array;
  private readonly lift: Float32Array;
  private readonly wind: Float32Array;
  private readonly fadeIn: Float32Array;
  private readonly fadePow: Float32Array;
  private readonly rot: Float32Array;
  private readonly spin: Float32Array;
  private readonly delay: Float32Array;
  private readonly frame: Uint8Array;
  private readonly big: Uint8Array;
  /** Next slot to recycle when the pool is full. */
  private victim = 0;

  constructor(
    capacity: number,
    private readonly rng: Rng,
  ) {
    this.capacity = capacity;
    const f = (): Float32Array => new Float32Array(capacity);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.gy = f();
    this.age = f();
    this.life = f();
    this.s0 = f();
    this.s1 = f();
    this.alpha = f();
    this.cr = f();
    this.cg = f();
    this.cb = f();
    this.drag = f();
    this.lift = f();
    this.wind = f();
    this.fadeIn = f();
    this.fadePow = f();
    this.rot = f();
    this.spin = f();
    this.delay = f();
    this.frame = new Uint8Array(capacity);
    this.big = new Uint8Array(capacity);
  }

  /**
   * Start a puff of `kind` at (x, y, z) moving at (vx, vy, vz). `ground` is the surface height below
   * (puffs never sink under it), `scale` multiplies the size, `delay` holds it back (seconds).
   */
  emit(
    kind: PuffKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    ground: number,
    scale = 1,
    delay = 0,
  ): void {
    let i = this.count;
    if (i >= this.capacity) {
      i = this.victim;
      this.victim = (this.victim + 1) % this.capacity;
    } else {
      this.count = i + 1;
    }
    const rng = this.rng;
    const sj = 0.85 + 0.3 * rng.next();
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.gy[i] = ground;
    this.age[i] = 0;
    this.life[i] = kind.life * (1 + kind.lifeJitter * (rng.next() * 2 - 1));
    this.s0[i] = kind.size0 * scale * sj;
    this.s1[i] = kind.size1 * scale * sj;
    this.alpha[i] = kind.alpha;
    this.cr[i] = kind.r;
    this.cg[i] = kind.g;
    this.cb[i] = kind.b;
    this.drag[i] = kind.drag;
    this.lift[i] = kind.lift;
    this.wind[i] = kind.wind;
    this.fadeIn[i] = kind.fadeIn;
    this.fadePow[i] = kind.fadePow;
    this.rot[i] = rng.next() * Math.PI * 2;
    this.spin[i] = kind.spin * (rng.next() * 2 - 1);
    this.delay[i] = delay;
    this.frame[i] = kind.frame >= 0 ? kind.frame : rng.next() < 0.5 ? FRAME_PUFF : FRAME_PUFF2;
    this.big[i] = kind.big ? 1 : 0;
  }

  /** Move, age and expire. */
  update(dt: number): void {
    let i = 0;
    while (i < this.count) {
      if (this.delay[i]! > 0) {
        this.delay[i] = this.delay[i]! - dt;
        i++;
        continue;
      }
      const age = this.age[i]! + dt;
      if (age >= this.life[i]!) {
        this.remove(i);
        continue;
      }
      this.age[i] = age;
      const k = Math.min(1, this.drag[i]! * dt);
      const w = this.wind[i]!;
      let vx = this.vx[i]!;
      let vy = this.vy[i]!;
      let vz = this.vz[i]!;
      vx += (WIND_X * w - vx) * k;
      vz += (WIND_Z * w - vz) * k;
      vy += this.lift[i]! * dt - vy * k;
      this.vx[i] = vx;
      this.vy[i] = vy;
      this.vz[i] = vz;
      this.px[i] = this.px[i]! + vx * dt;
      this.pz[i] = this.pz[i]! + vz * dt;
      this.py[i] = this.py[i]! + vy * dt;
      this.rot[i] = this.rot[i]! + this.spin[i]! * dt;
      i++;
    }
  }

  /** Write live puffs into `layer` (between its begin and end), their alpha times `thin`. */
  write(layer: BillboardLayer, strategicT: number, thin = 1): void {
    const smallK = 1 - smoothstep(SMALL_FADE_FROM, SMALL_FADE_TO, strategicT);
    const bigK = 1 - (1 - BIG_FAINT) * smoothstep(SMALL_FADE_FROM, SMALL_FADE_TO, strategicT);
    for (let i = 0; i < this.count; i++) {
      if (this.delay[i]! > 0) continue;
      const k = this.big[i] === 1 ? bigK : smallK;
      if (k <= 0.002) continue;
      const t = this.age[i]! / this.life[i]!;
      const a = this.alpha[i]! * particleAlpha(t, this.fadeIn[i]!, this.fadePow[i]!) * k * thin;
      if (a < 0.004) continue;
      const s0 = this.s0[i]!;
      const size = s0 + (this.s1[i]! - s0) * particleGrowth(t);
      // Keep the puff's lower part above the ground it started on.
      const floor = this.gy[i]! + size * 0.28;
      let y = this.py[i]!;
      if (y < floor) {
        y = floor;
        this.py[i] = y;
        if (this.vy[i]! < 0) this.vy[i] = 0;
      }
      layer.push(this.px[i]!, y, this.pz[i]!, size, this.rot[i]!, this.frame[i]!, this.cr[i]!, this.cg[i]!, this.cb[i]!, a);
    }
  }

  clear(): void {
    this.count = 0;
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
    this.age[i] = this.age[last]!;
    this.life[i] = this.life[last]!;
    this.s0[i] = this.s0[last]!;
    this.s1[i] = this.s1[last]!;
    this.alpha[i] = this.alpha[last]!;
    this.cr[i] = this.cr[last]!;
    this.cg[i] = this.cg[last]!;
    this.cb[i] = this.cb[last]!;
    this.drag[i] = this.drag[last]!;
    this.lift[i] = this.lift[last]!;
    this.wind[i] = this.wind[last]!;
    this.fadeIn[i] = this.fadeIn[last]!;
    this.fadePow[i] = this.fadePow[last]!;
    this.rot[i] = this.rot[last]!;
    this.spin[i] = this.spin[last]!;
    this.delay[i] = this.delay[last]!;
    this.frame[i] = this.frame[last]!;
    this.big[i] = this.big[last]!;
  }
}
