// Rolling logs and boulders of rock traps (GDD 8.8 and 9.12: "rock traps roll boulders down slopes").
// Render-only bodies: they drop from a tower or trap point, bounce, roll down the terrain under gravity
// along the slope, slow on rolling resistance, settle, lie a while and fade. The sim already decided
// who they hit. Plain TypeScript (no three.js), fixed pools, no allocations after construction.

/** Terrain height under (x, z). */
export type HeightFn = (x: number, z: number) => number;

export const ROLL_LOG = 0;
export const ROLL_BOULDER = 1;
export type RollKind = typeof ROLL_LOG | typeof ROLL_BOULDER;

const GRAVITY = 9.8;
/** Share of the slope's pull that speeds a rolling body: a solid cylinder 2/3, a solid ball 5/7. */
const ROLL_K: readonly number[] = [2 / 3, 5 / 7];
/** Rolling resistance as a share of gravity (grass and stones): logs and boulders run a long way downhill. */
const RESIST: readonly number[] = [0.05, 0.04];
/** Bounce: share of the downward speed kept, the least landing speed that bounces, horizontal loss. */
const BOUNCE = 0.32;
const BOUNCE_MIN = 1.6;
const BOUNCE_KEEP = 0.85;
const MAX_SPEED = 16;
/** A body this slow (m/s) on a slope too gentle to keep it going comes to rest after REST_TIME s. */
const STOP_SPEED = 0.2;
const REST_TIME = 0.3;
/** Seconds a body may roll before it stops anyway (keeps the effect short). */
export const ROLL_TIME = 7;
/** Seconds a stopped body lies, then the seconds it takes to fade. */
export const LIE_TIME = 4;
export const FADE_TIME = 1.5;
/** Finite difference step for the slope (m). */
const SLOPE_STEP = 0.5;
/** Longest physics step (s): longer frames are split. */
const MAX_STEP = 1 / 40;
/** A log turns its axis across its motion at this rate (1/s). */
const LOG_TURN = 4;

const wrapPi = (a: number): number => {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export class RollingBodies {
  readonly capacity: number;
  count = 0;

  readonly kind: Uint8Array;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  /** Radius (m), and a log's length. */
  readonly r: Float32Array;
  readonly len: Float32Array;
  /** Logs: heading of the roll (the axis is across it) and the roll angle about the axis. */
  readonly yaw: Float32Array;
  readonly spin: Float32Array;
  /** Boulders: orientation quaternion. */
  readonly qx: Float32Array;
  readonly qy: Float32Array;
  readonly qz: Float32Array;
  readonly qw: Float32Array;
  /** Angular speed (rad/s) and, for boulders, the level spin axis (kept while airborne). */
  readonly w: Float32Array;
  readonly ax: Float32Array;
  readonly az: Float32Array;
  readonly age: Float32Array;
  /** Downward speed of the hardest landing this step (0 when none): dust and thumps. */
  readonly hit: Float32Array;
  /** Free for the owner (dust timers); moves with its body. */
  readonly timer: Float32Array;
  private readonly rest: Float32Array;
  private readonly settledAt: Float32Array;
  private readonly air: Uint8Array;
  private readonly settled: Uint8Array;
  private victim = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    const f = (): Float32Array => new Float32Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.x = f();
    this.y = f();
    this.z = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.r = f();
    this.len = f();
    this.yaw = f();
    this.spin = f();
    this.qx = f();
    this.qy = f();
    this.qz = f();
    this.qw = f();
    this.w = f();
    this.ax = f();
    this.az = f();
    this.age = f();
    this.hit = f();
    this.timer = f();
    this.rest = f();
    this.settledAt = f();
    this.air = new Uint8Array(capacity);
    this.settled = new Uint8Array(capacity);
  }

  /**
   * Start a body of `kind` (radius `r`, a log `len` long) at (x, y, z) moving at (vx, vy, vz).
   * `turn` (0 to 1) sets its starting orientation. When the pool is full the oldest slot is reused.
   */
  spawn(kind: RollKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, len: number, turn: number): number {
    let i = this.count;
    if (i >= this.capacity) {
      i = this.victim;
      this.victim = (this.victim + 1) % this.capacity;
    } else {
      this.count = i + 1;
    }
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.r[i] = r;
    this.len[i] = len;
    const sp = Math.sqrt(vx * vx + vz * vz);
    this.yaw[i] = sp > 1e-3 ? Math.atan2(vx, vz) : turn * Math.PI * 2;
    this.spin[i] = turn * Math.PI * 2;
    // A random-ish start orientation: a turn about the vertical.
    const h = turn * Math.PI;
    this.qx[i] = 0;
    this.qy[i] = Math.sin(h);
    this.qz[i] = 0;
    this.qw[i] = Math.cos(h);
    this.w[i] = 0;
    this.ax[i] = sp > 1e-3 ? vz / sp : 1;
    this.az[i] = sp > 1e-3 ? -vx / sp : 0;
    this.age[i] = 0;
    this.hit[i] = 0;
    this.timer[i] = 0;
    this.rest[i] = 0;
    this.settledAt[i] = 0;
    this.air[i] = 1;
    this.settled[i] = 0;
    return i;
  }

  /** True once body `i` has stopped for good. */
  isSettled(i: number): boolean {
    return this.settled[i] === 1;
  }

  /** True while body `i` is in the air. */
  isAirborne(i: number): boolean {
    return this.air[i] === 1 && this.settled[i] === 0;
  }

  /** Size factor of body `i`: 1, shrinking to 0 as it fades at the end. */
  scale(i: number): number {
    if (this.settled[i] === 0) return 1;
    const t = this.age[i]! - this.settledAt[i]! - LIE_TIME;
    return t <= 0 ? 1 : Math.max(0, 1 - t / FADE_TIME);
  }

  /** Stop body `i` now and fade it at once (it fell into water). */
  sink(i: number): void {
    this.stop(i);
    this.settledAt[i] = this.age[i]! - LIE_TIME;
  }

  /** Advance every body by `dt` seconds over the terrain `height`. */
  step(dt: number, height: HeightFn): void {
    if (!(dt > 0)) return;
    for (let i = 0; i < this.count; i++) this.hit[i] = 0;
    let left = dt;
    while (left > 1e-6) {
      const h = left > MAX_STEP ? MAX_STEP : left;
      left -= h;
      let i = 0;
      while (i < this.count) {
        if (this.stepOne(i, h, height)) i++;
        else this.remove(i);
      }
    }
  }

  clear(): void {
    this.count = 0;
  }

  /** One step of body `i`. Returns false when it has faded out. */
  private stepOne(i: number, dt: number, height: HeightFn): boolean {
    const age = this.age[i]! + dt;
    this.age[i] = age;
    if (this.settled[i] === 1) return age - this.settledAt[i]! < LIE_TIME + FADE_TIME;
    const kind = this.kind[i]!;
    const r = this.r[i]!;
    let x = this.x[i]!;
    let y = this.y[i]!;
    let z = this.z[i]!;
    let vx = this.vx[i]!;
    let vy = this.vy[i]!;
    let vz = this.vz[i]!;
    const g0 = height(x, z) + r;
    if (y < g0) y = g0;
    if (this.air[i] === 1 || y > g0 + 0.05) {
      // Flying: plain ballistics until it meets the ground.
      vy -= GRAVITY * dt;
      x += vx * dt;
      y += vy * dt;
      z += vz * dt;
      const g1 = height(x, z) + r;
      if (y <= g1) {
        y = g1;
        // Meet the ground along its own normal: landing on a slope sends a body on downhill.
        const hx = (height(x + SLOPE_STEP, z) - height(x - SLOPE_STEP, z)) / (2 * SLOPE_STEP);
        const hz = (height(x, z + SLOPE_STEP) - height(x, z - SLOPE_STEP)) / (2 * SLOPE_STEP);
        const nl = Math.sqrt(hx * hx + 1 + hz * hz);
        const nx = -hx / nl;
        const ny = 1 / nl;
        const nz = -hz / nl;
        const vn = vx * nx + vy * ny + vz * nz;
        if (vn < 0) {
          const down = -vn;
          vx -= vn * nx;
          vy -= vn * ny;
          vz -= vn * nz;
          if (down > BOUNCE_MIN) {
            const k = down * BOUNCE;
            vx = vx * BOUNCE_KEEP + nx * k;
            vy = vy * BOUNCE_KEEP + ny * k;
            vz = vz * BOUNCE_KEEP + nz * k;
            this.air[i] = 1;
          } else {
            this.air[i] = 0;
          }
          if (down > this.hit[i]!) this.hit[i] = down;
        } else {
          this.air[i] = 0;
        }
      } else {
        this.air[i] = 1;
      }
    } else {
      // Rolling: the slope pulls it downhill, rolling resistance slows it.
      const hx = (height(x + SLOPE_STEP, z) - height(x - SLOPE_STEP, z)) / (2 * SLOPE_STEP);
      const hz = (height(x, z + SLOPE_STEP) - height(x, z - SLOPE_STEP)) / (2 * SLOPE_STEP);
      const pull = (ROLL_K[kind]! * GRAVITY) / (1 + hx * hx + hz * hz);
      const ax = -pull * hx;
      const az = -pull * hz;
      const res = RESIST[kind]! * GRAVITY;
      const sp0 = Math.sqrt(vx * vx + vz * vz);
      let nvx = vx + ax * dt;
      let nvz = vz + az * dt;
      if (sp0 > 1e-4) {
        nvx -= (res * vx * dt) / sp0;
        nvz -= (res * vz * dt) / sp0;
        // Resistance never reverses the motion by itself.
        if (nvx * vx + nvz * vz < 0 && pull * Math.sqrt(hx * hx + hz * hz) <= res) {
          nvx = 0;
          nvz = 0;
        }
      }
      vx = nvx;
      vz = nvz;
      const sp = Math.sqrt(vx * vx + vz * vz);
      if (sp > MAX_SPEED) {
        vx *= MAX_SPEED / sp;
        vz *= MAX_SPEED / sp;
      }
      const nx = x + vx * dt;
      const nz = z + vz * dt;
      const g1 = height(nx, nz) + r;
      // Where it would be in free fall: if the ground drops away faster, it leaves the ground.
      const yf = y + vy * dt - 0.5 * GRAVITY * dt * dt;
      if (g1 < yf - 0.02) {
        y = yf;
        vy -= GRAVITY * dt;
        this.air[i] = 1;
      } else {
        vy = (g1 - y) / dt;
        y = g1;
      }
      x = nx;
      z = nz;
      // Rest: slow, on a slope too gentle to keep it going.
      const slopePull = pull * Math.sqrt(hx * hx + hz * hz);
      if (sp < STOP_SPEED && slopePull <= res * 1.05) this.rest[i] = this.rest[i]! + dt;
      else this.rest[i] = 0;
    }
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.turn(i, dt);
    if (this.rest[i]! > REST_TIME || (age > ROLL_TIME && this.air[i] === 0) || age > ROLL_TIME + 3) {
      if (this.air[i] === 1) this.y[i] = height(x, z) + r;
      this.stop(i);
    }
    return true;
  }

  /** Spin body `i` with its motion: logs about their axis, boulders about the level axis across it. */
  private turn(i: number, dt: number): void {
    const vx = this.vx[i]!;
    const vz = this.vz[i]!;
    const sp = Math.sqrt(vx * vx + vz * vz);
    const r = this.r[i]!;
    const onGround = this.air[i] === 0;
    if (this.kind[i] === ROLL_LOG) {
      if (sp > 0.3) {
        // The axis lies across the motion; a heading half a turn away is the same axis.
        let d = wrapPi(Math.atan2(vx, vz) - this.yaw[i]!);
        if (d > Math.PI / 2) d -= Math.PI;
        else if (d < -Math.PI / 2) d += Math.PI;
        this.yaw[i] = this.yaw[i]! + d * Math.min(1, LOG_TURN * dt);
      }
      if (onGround) {
        const yaw = this.yaw[i]!;
        this.w[i] = (vx * Math.sin(yaw) + vz * Math.cos(yaw)) / r;
      }
      this.spin[i] = wrapPi(this.spin[i]! + this.w[i]! * dt);
      return;
    }
    if (onGround) {
      if (sp > 1e-3) {
        this.ax[i] = vz / sp;
        this.az[i] = -vx / sp;
      }
      this.w[i] = sp / r;
    }
    const a = this.w[i]! * dt;
    if (a === 0) return;
    // q = rotation(axis (ax, 0, az), a) * q.
    const s = Math.sin(a * 0.5);
    const c = Math.cos(a * 0.5);
    const rx = this.ax[i]! * s;
    const rz = this.az[i]! * s;
    const qx = this.qx[i]!;
    const qy = this.qy[i]!;
    const qz = this.qz[i]!;
    const qw = this.qw[i]!;
    let nx = c * qx + rx * qw - rz * qy;
    let ny = c * qy + rz * qx - rx * qz;
    let nz = c * qz + rz * qw + rx * qy;
    let nw = c * qw - rx * qx - rz * qz;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    nw /= l;
    this.qx[i] = nx;
    this.qy[i] = ny;
    this.qz[i] = nz;
    this.qw[i] = nw;
  }

  private stop(i: number): void {
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.vz[i] = 0;
    this.w[i] = 0;
    this.air[i] = 0;
    this.settled[i] = 1;
    this.settledAt[i] = this.age[i]!;
  }

  private remove(i: number): void {
    const last = --this.count;
    if (this.victim > last) this.victim = 0;
    if (i === last) return;
    this.kind[i] = this.kind[last]!;
    this.x[i] = this.x[last]!;
    this.y[i] = this.y[last]!;
    this.z[i] = this.z[last]!;
    this.vx[i] = this.vx[last]!;
    this.vy[i] = this.vy[last]!;
    this.vz[i] = this.vz[last]!;
    this.r[i] = this.r[last]!;
    this.len[i] = this.len[last]!;
    this.yaw[i] = this.yaw[last]!;
    this.spin[i] = this.spin[last]!;
    this.qx[i] = this.qx[last]!;
    this.qy[i] = this.qy[last]!;
    this.qz[i] = this.qz[last]!;
    this.qw[i] = this.qw[last]!;
    this.w[i] = this.w[last]!;
    this.ax[i] = this.ax[last]!;
    this.az[i] = this.az[last]!;
    this.age[i] = this.age[last]!;
    this.hit[i] = this.hit[last]!;
    this.timer[i] = this.timer[last]!;
    this.rest[i] = this.rest[last]!;
    this.settledAt[i] = this.settledAt[last]!;
    this.air[i] = this.air[last]!;
    this.settled[i] = this.settled[last]!;
  }
}
