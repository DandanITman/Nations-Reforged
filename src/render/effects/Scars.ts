// Shot scars on walls, gates and towers (play-test round 8): where round shot, a siege stone or a bolt
// struck a piece, a dark hole ringed with freshly broken material stays on its face. Hits close to an
// old scar widen it, so a battered stretch of wall shows one big wound. Scars stay while the piece
// stands; they go when it is razed, gone, or repaired well past the integrity it had when struck. The
// piece's own cracked and broken models (FortRenderer) show the damage as a whole. Fixed pool, one
// instanced draw (two instances per scar), no allocations per frame.

import * as THREE from 'three';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { Instances } from './Instances';
import { idHash, writeAxisMatrix } from './math';

/** Scars at once (oldest replaced first). */
export const SCAR_CAP = 160;
/** A hit this close (share of the scar's size) to a scar on the same piece widens it instead. */
const MERGE = 0.6;
/** A widened scar grows by this share of the new hit's size, up to this many times its first size. */
const GROW = 0.35;
const GROW_MAX = 1.9;
/** Repaired this far (share of max integrity) above the integrity it had when struck, a scar goes. */
const HEALED = 0.25;
/** Seconds between checks of every scar against its piece. */
const CHECK_EVERY = 0.5;
/** Depth of the hole and of the broken rim (m) and how far out of the face each sits. */
const HOLE_DEPTH = 0.08;
const RIM_DEPTH = 0.05;
const HOLE_OUT = 0.035;

export class Scars {
  count = 0;
  private readonly inst: Instances;
  private readonly building = new Int32Array(SCAR_CAP);
  private readonly x = new Float32Array(SCAR_CAP);
  private readonly y = new Float32Array(SCAR_CAP);
  private readonly z = new Float32Array(SCAR_CAP);
  private readonly nx = new Float32Array(SCAR_CAP);
  private readonly nz = new Float32Array(SCAR_CAP);
  private readonly w = new Float32Array(SCAR_CAP);
  private readonly h = new Float32Array(SCAR_CAP);
  private readonly first = new Float32Array(SCAR_CAP);
  private readonly share = new Float32Array(SCAR_CAP);
  private readonly hr = new Float32Array(SCAR_CAP);
  private readonly hg = new Float32Array(SCAR_CAP);
  private readonly hb = new Float32Array(SCAR_CAP);
  private readonly rr = new Float32Array(SCAR_CAP);
  private readonly rg = new Float32Array(SCAR_CAP);
  private readonly rb = new Float32Array(SCAR_CAP);
  private readonly born = new Float64Array(SCAR_CAP);
  private clock = 0;
  private checkAt = 0;
  private serial = 0;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
  ) {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const mat = new THREE.MeshStandardMaterial({
      roughness: 1,
      metalness: 0,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    this.inst = new Instances(scene, geo, mat, SCAR_CAP * 2, true, 0);
  }

  /**
   * A scar of size `size` (m across) on building `b` at (x, y, z) on its face with outward normal (nx, nz).
   * (hr, hg, hb) is the hole's colour, (rr, rg, rb) the broken rim's.
   */
  add(b: Building, x: number, y: number, z: number, nx: number, nz: number, size: number, hr: number, hg: number, hb: number, rr: number, rg: number, rb: number): void {
    const share = b.maxIntegrity > 0 ? b.integrity / b.maxIntegrity : 1;
    // Widen a scar this hit lands on.
    for (let i = 0; i < this.count; i++) {
      if (this.building[i] !== b.id) continue;
      const dx = this.x[i]! - x;
      const dy = this.y[i]! - y;
      const dz = this.z[i]! - z;
      const reach = (this.w[i]! + size) * 0.5 * MERGE;
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      const cap = this.first[i]! * GROW_MAX;
      this.w[i] = Math.min(cap, this.w[i]! + size * GROW);
      this.h[i] = Math.min(cap * 0.85, this.h[i]! + size * GROW * 0.8);
      this.share[i] = Math.min(this.share[i]!, share);
      return;
    }
    let i = this.count;
    if (i >= SCAR_CAP) i = this.oldest();
    else this.count = i + 1;
    const s = this.serial++;
    this.building[i] = b.id;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.nx[i] = nx;
    this.nz[i] = nz;
    // Ragged: a little wider than tall, or the other way, by a hash of the serial.
    const a = idHash(s, 3);
    this.w[i] = size * (0.85 + 0.35 * a);
    this.h[i] = size * (1.05 - 0.3 * a);
    this.first[i] = size;
    this.share[i] = share;
    this.hr[i] = hr;
    this.hg[i] = hg;
    this.hb[i] = hb;
    this.rr[i] = rr;
    this.rg[i] = rg;
    this.rb[i] = rb;
    this.born[i] = this.clock;
  }

  /** Scars on building `id` (tests). */
  on(id: number): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.building[i] === id) n++;
    return n;
  }

  /** Size (m across) of the widest scar on building `id`, 0 for none (tests). */
  widest(id: number): number {
    let w = 0;
    for (let i = 0; i < this.count; i++) if (this.building[i] === id && this.w[i]! > w) w = this.w[i]!;
    return w;
  }

  /** Drop every scar on building `id` (razed). */
  drop(id: number): void {
    let i = 0;
    while (i < this.count) {
      if (this.building[i] === id) this.remove(i);
      else i++;
    }
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.clock < this.checkAt) return;
    this.checkAt = this.clock + CHECK_EVERY;
    const world = this.world;
    let i = 0;
    while (i < this.count) {
      const b = world.getBuilding(this.building[i]!);
      let keep = b !== undefined && b.state === 'done';
      if (keep && b!.maxIntegrity > 0) {
        const share = b!.integrity / b!.maxIntegrity;
        if (share >= 0.999 || share > this.share[i]! + HEALED) keep = false;
      }
      if (keep) i++;
      else this.remove(i);
    }
  }

  write(visible: boolean): void {
    const n = visible ? this.count : 0;
    if (n === 0) {
      this.inst.commit(0);
      return;
    }
    const m = this.inst.matrices;
    const c = this.inst.colors;
    let o = 0;
    for (let i = 0; i < n; i++) {
      const nx = this.nx[i]!;
      const nz = this.nz[i]!;
      const w = this.w[i]! * 0.5;
      const h = this.h[i]! * 0.5;
      // The broken rim: a wider, shallow blot of fresh material.
      writeAxisMatrix(m, o * 16, nx, 0, nz, w * 1.35, h * 1.3, RIM_DEPTH, this.x[i]!, this.y[i]!, this.z[i]!);
      c[o * 3] = this.rr[i]!;
      c[o * 3 + 1] = this.rg[i]!;
      c[o * 3 + 2] = this.rb[i]!;
      o++;
      // The hole: dark, standing a little proud of the rim so it always shows over it.
      writeAxisMatrix(m, o * 16, nx, 0, nz, w, h, HOLE_DEPTH, this.x[i]! + nx * HOLE_OUT, this.y[i]!, this.z[i]! + nz * HOLE_OUT);
      c[o * 3] = this.hr[i]!;
      c[o * 3 + 1] = this.hg[i]!;
      c[o * 3 + 2] = this.hb[i]!;
      o++;
    }
    this.inst.commit(o);
  }

  clear(): void {
    this.count = 0;
  }

  dispose(): void {
    this.inst.dispose();
    this.inst.mesh.geometry.dispose();
    (this.inst.mesh.material as THREE.Material).dispose();
  }

  private oldest(): number {
    let best = 0;
    let t = Infinity;
    for (let i = 0; i < this.count; i++) {
      if (this.born[i]! < t) {
        t = this.born[i]!;
        best = i;
      }
    }
    return best;
  }

  private remove(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.building[i] = this.building[last]!;
    this.x[i] = this.x[last]!;
    this.y[i] = this.y[last]!;
    this.z[i] = this.z[last]!;
    this.nx[i] = this.nx[last]!;
    this.nz[i] = this.nz[last]!;
    this.w[i] = this.w[last]!;
    this.h[i] = this.h[last]!;
    this.first[i] = this.first[last]!;
    this.share[i] = this.share[last]!;
    this.hr[i] = this.hr[last]!;
    this.hg[i] = this.hg[last]!;
    this.hb[i] = this.hb[last]!;
    this.rr[i] = this.rr[last]!;
    this.rg[i] = this.rg[last]!;
    this.rb[i] = this.rb[last]!;
    this.born[i] = this.born[last]!;
  }
}
