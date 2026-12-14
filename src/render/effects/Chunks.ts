// Heavy chunks (play-test round 8): masonry blocks and timber knocked out of walls and buildings,
// rubble of a collapse and clods thrown by round shot and siege stones. Simple custom physics at a fixed
// small step: gravity, a spin about a random axis, bounces off the heightfield (its slope turns the
// bounce) with most of the energy lost, then the chunk lies still a while, sinks into the ground as it
// shrinks, and is gone. Ground from the sim heightfield (read only). Chunks over water sink at once.
// Fixed pool with a hard cap, two instanced draws (blocks and lumps), no allocations per frame.

import * as THREE from 'three';
import type { Rng } from '../../core/rng';
import { bridgeAt, heightAt, surfaceAt, terrainAt } from '../../sim/map/heightfield';
import { TerrainKind, type MapData } from '../../sim/map/types';
import { Instances } from './Instances';
import { writeSpinMatrix } from './math';

const GRAVITY = 9.8;
/** Physics step (s) and the most steps run in one frame (a long frame drops the rest). */
export const CHUNK_STEP = 1 / 120;
const MAX_STEPS = 8;
/** Bounce: share of the speed into the ground kept, and of the speed along it. */
const RESTITUTION = 0.32;
const FRICTION = 0.55;
/** Slower than this (m/s) into the ground, or after this many bounces, a chunk comes to rest. */
const SETTLE_SPEED = 1.4;
const MAX_BOUNCES = 3;
/** Seconds a chunk takes to sink away at the end, and how deep it goes (share of its size). */
export const CHUNK_SINK = 2.5;
const SINK_DEPTH = 1.4;
/** A chunk in flight longer than this (s) is put to rest (off the map, stuck on a cliff). */
const MAX_FLIGHT = 8;

export const SHAPE_BLOCK = 0;
export const SHAPE_LUMP = 1;

export interface ChunkKind {
  /** SHAPE_BLOCK (cut stone, brick, planks) or SHAPE_LUMP (clods, rough rubble). */
  shape: number;
  /** Size (x, y, z) in meters, varied by +-sizeJitter. */
  sx: number;
  sy: number;
  sz: number;
  sizeJitter: number;
  /** Linear colour and its variation (fraction). */
  r: number;
  g: number;
  b: number;
  shade: number;
  /** Max tumble in radians per second. */
  spin: number;
  /** Seconds it lies still before sinking away (varied by +-20 percent). */
  rest: number;
}

const enum St {
  Fly = 0,
  Rest = 1,
  Sink = 2,
}

export class Chunks {
  readonly capacity: number;
  count = 0;
  private readonly blocks: Instances;
  private readonly lumps: Instances;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly ax: Float32Array;
  private readonly ay: Float32Array;
  private readonly az: Float32Array;
  private readonly ang: Float32Array;
  private readonly angV: Float32Array;
  private readonly sx: Float32Array;
  private readonly sy: Float32Array;
  private readonly sz: Float32Array;
  /** Half height used against the ground (the mean half size: the chunk tumbles). */
  private readonly half: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  /** Seconds in the current state, and how long it rests. */
  private readonly age: Float32Array;
  private readonly rest: Float32Array;
  private readonly state: Uint8Array;
  private readonly shape: Uint8Array;
  private readonly bounces: Uint8Array;
  private readonly birth: Float64Array;
  private acc = 0;
  private clock = 0;

  constructor(
    scene: THREE.Scene,
    capacity: number,
    private readonly map: MapData,
    private readonly rng: Rng,
  ) {
    this.capacity = capacity;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, flatShading: true });
    this.blocks = new Instances(scene, new THREE.BoxGeometry(1, 1, 1), mat, capacity, true, 0);
    this.lumps = new Instances(scene, new THREE.IcosahedronGeometry(0.62, 0), mat, capacity, true, 0);
    const f = (): Float32Array => new Float32Array(capacity);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.ax = f();
    this.ay = f();
    this.az = f();
    this.ang = f();
    this.angV = f();
    this.sx = f();
    this.sy = f();
    this.sz = f();
    this.half = f();
    this.cr = f();
    this.cg = f();
    this.cb = f();
    this.age = f();
    this.rest = f();
    this.state = new Uint8Array(capacity);
    this.shape = new Uint8Array(capacity);
    this.bounces = new Uint8Array(capacity);
    this.birth = new Float64Array(capacity);
  }

  /** Chunks in flight (tests). */
  get flying(): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.state[i] === St.Fly) n++;
    return n;
  }

  /**
   * Throw a chunk of `kind` from (x, y, z) at (vx, vy, vz) m/s, `scale` times its size; `restScale`
   * multiplies how long it lies (rubble of a collapse stays longer). A full pool replaces its oldest chunk.
   */
  emit(kind: ChunkKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, scale = 1, restScale = 1): void {
    let i = this.count;
    if (i >= this.capacity) i = this.oldest();
    else this.count = i + 1;
    const rng = this.rng;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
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
    const s = scale;
    this.sx[i] = kind.sx * s * (1 + j * (rng.next() * 2 - 1));
    this.sy[i] = kind.sy * s * (1 + j * (rng.next() * 2 - 1));
    this.sz[i] = kind.sz * s * (1 + j * (rng.next() * 2 - 1));
    this.half[i] = (this.sx[i]! + this.sy[i]! + this.sz[i]!) / 6;
    const sh = 1 + kind.shade * (rng.next() * 2 - 1);
    this.cr[i] = kind.r * sh;
    this.cg[i] = kind.g * sh;
    this.cb[i] = kind.b * sh;
    this.age[i] = 0;
    this.rest[i] = kind.rest * restScale * (0.8 + 0.4 * rng.next());
    this.state[i] = St.Fly;
    this.shape[i] = kind.shape;
    this.bounces[i] = 0;
    this.birth[i] = this.clock;
  }

  /** Advance by `dt` seconds in fixed steps. */
  update(dt: number): void {
    this.clock += dt;
    this.acc = Math.min(this.acc + dt, CHUNK_STEP * MAX_STEPS);
    let steps = 0;
    while (this.acc >= CHUNK_STEP) {
      this.acc -= CHUNK_STEP;
      steps++;
    }
    const h = CHUNK_STEP;
    let i = 0;
    while (i < this.count) {
      const st = this.state[i]!;
      if (st === St.Fly) {
        for (let s = 0; s < steps && this.state[i] === St.Fly; s++) this.step(i, h);
        this.age[i] = this.age[i]! + steps * h;
        if (this.state[i] === St.Fly && this.age[i]! > MAX_FLIGHT) this.settle(i);
      } else {
        const age = this.age[i]! + dt;
        this.age[i] = age;
        if (st === St.Rest && age >= this.rest[i]!) {
          this.state[i] = St.Sink;
          this.age[i] = 0;
        } else if (st === St.Sink && age >= CHUNK_SINK) {
          this.remove(i);
          continue;
        }
      }
      i++;
    }
  }

  /** Write instances (none while `visible` is false). */
  write(visible: boolean): void {
    if (!visible || this.count === 0) {
      this.blocks.commit(0);
      this.lumps.commit(0);
      return;
    }
    let nb = 0;
    let nl = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.shape[i] === SHAPE_BLOCK) nb++;
      else nl++;
    }
    this.blocks.ensure(nb);
    this.lumps.ensure(nl);
    const mb = this.blocks.matrices;
    const cb = this.blocks.colors;
    const ml = this.lumps.matrices;
    const cl = this.lumps.colors;
    let ib = 0;
    let il = 0;
    for (let i = 0; i < this.count; i++) {
      let k = 1;
      let y = this.py[i]!;
      if (this.state[i] === St.Sink) {
        const t = this.age[i]! / CHUNK_SINK;
        k = 1 - 0.5 * t;
        y -= this.half[i]! * SINK_DEPTH * t;
      }
      const block = this.shape[i] === SHAPE_BLOCK;
      const m = block ? mb : ml;
      const c = block ? cb : cl;
      const o = block ? ib++ : il++;
      writeSpinMatrix(m, o * 16, this.ax[i]!, this.ay[i]!, this.az[i]!, this.ang[i]!, this.sx[i]! * k, this.sy[i]! * k, this.sz[i]! * k, this.px[i]!, y, this.pz[i]!);
      c[o * 3] = this.cr[i]!;
      c[o * 3 + 1] = this.cg[i]!;
      c[o * 3 + 2] = this.cb[i]!;
    }
    this.blocks.commit(ib);
    this.lumps.commit(il);
  }

  /** Position of chunk `i` (tests). */
  positionOf(i: number): { x: number; y: number; z: number; resting: boolean; bounces: number } {
    return { x: this.px[i]!, y: this.py[i]!, z: this.pz[i]!, resting: this.state[i] !== St.Fly, bounces: this.bounces[i]! };
  }

  clear(): void {
    this.count = 0;
  }

  dispose(): void {
    this.blocks.dispose();
    this.lumps.dispose();
    this.blocks.mesh.geometry.dispose();
    this.lumps.mesh.geometry.dispose();
    (this.blocks.mesh.material as THREE.Material).dispose();
  }

  // ---- Physics ----

  private step(i: number, h: number): void {
    const map = this.map;
    let vx = this.vx[i]!;
    let vy = this.vy[i]! - GRAVITY * h;
    let vz = this.vz[i]!;
    const x = this.px[i]! + vx * h;
    let y = this.py[i]! + vy * h;
    const z = this.pz[i]! + vz * h;
    this.ang[i] = this.ang[i]! + this.angV[i]! * h;
    const half = this.half[i]!;
    const ground = surfaceAt(map, x, z);
    if (y - half < ground) {
      y = ground + half;
      const kind = terrainAt(map, x, z);
      if ((kind === TerrainKind.Shallow || kind === TerrainKind.Deep) && bridgeAt(map, x, z) === null) {
        // Into the water: it goes straight under.
        this.px[i] = x;
        this.py[i] = Math.max(ground, map.waterLevel - half);
        this.pz[i] = z;
        this.state[i] = St.Sink;
        this.age[i] = CHUNK_SINK * 0.5;
        return;
      }
      // The slope turns the bounce: normal from the heightfield.
      const e = 0.4;
      const gx = (heightAt(map, x + e, z) - heightAt(map, x - e, z)) / (2 * e);
      const gz = (heightAt(map, x, z + e) - heightAt(map, x, z - e)) / (2 * e);
      const inv = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
      const nx = -gx * inv;
      const ny = inv;
      const nz = -gz * inv;
      const vn = vx * nx + vy * ny + vz * nz;
      if (vn < 0) {
        const tx = vx - vn * nx;
        const ty = vy - vn * ny;
        const tz = vz - vn * nz;
        const out = -vn * RESTITUTION;
        vx = tx * FRICTION + nx * out;
        vy = ty * FRICTION + ny * out;
        vz = tz * FRICTION + nz * out;
        this.angV[i] = this.angV[i]! * 0.55;
        const b = this.bounces[i]! + 1;
        this.bounces[i] = b;
        if (-vn < SETTLE_SPEED || b >= MAX_BOUNCES) {
          this.px[i] = x;
          this.py[i] = y;
          this.pz[i] = z;
          this.settle(i);
          return;
        }
      }
    }
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
  }

  /** Come to rest where it is, bedded a little into the ground. */
  private settle(i: number): void {
    const g = surfaceAt(this.map, this.px[i]!, this.pz[i]!);
    this.py[i] = Math.max(g, this.map.waterLevel - 1) + this.half[i]! * 0.7;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.vz[i] = 0;
    this.state[i] = St.Rest;
    this.age[i] = 0;
  }

  /** Slot of the oldest chunk (a full pool replaces it). */
  private oldest(): number {
    let best = 0;
    let t = Infinity;
    for (let i = 0; i < this.count; i++) {
      const b = this.birth[i]!;
      if (b < t) {
        t = b;
        best = i;
      }
    }
    return best;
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
    this.ax[i] = this.ax[last]!;
    this.ay[i] = this.ay[last]!;
    this.az[i] = this.az[last]!;
    this.ang[i] = this.ang[last]!;
    this.angV[i] = this.angV[last]!;
    this.sx[i] = this.sx[last]!;
    this.sy[i] = this.sy[last]!;
    this.sz[i] = this.sz[last]!;
    this.half[i] = this.half[last]!;
    this.cr[i] = this.cr[last]!;
    this.cg[i] = this.cg[last]!;
    this.cb[i] = this.cb[last]!;
    this.age[i] = this.age[last]!;
    this.rest[i] = this.rest[last]!;
    this.state[i] = this.state[last]!;
    this.shape[i] = this.shape[last]!;
    this.bounces[i] = this.bounces[last]!;
    this.birth[i] = this.birth[last]!;
  }
}
