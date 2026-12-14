// Torches in flight (play-test round 2, docs/TECH.md section 33.x). The sim keeps no projectile for a
// torch: each 'torchThrown' event gives its start, landing point and flight time, and this draws a
// small burning stick spinning end over end along that ballistic arc (sim gravity), a flame on its
// head, a thin smoke and ember trail behind it, and a tiny ember puff where it lands. The landing on
// a building also shows through its 'structureHit' ('torch'); the fire it lights through Fires.ts.
// Fixed pools, one instanced draw; no allocations per frame.

import * as THREE from 'three';
import type { Rng } from '../../core/rng';
import type { World } from '../../sim/World';
import { FRAME_DOT, FRAME_PUFF } from './atlas';
import type { BillboardLayer } from './BillboardLayer';
import { arcY, torchHeadDir, torchVy } from './burning';
import { EMBER, FLAME, FLAME_CORE } from './Fires';
import { Instances } from './Instances';
import { idHash, writeSpinMatrix } from './math';
import type { Puffs } from './Puffs';
import { puff } from './recipes';
import { siegeMaterial } from './siegeMeshes';

/** Torches in the air at once (a new one replaces the one nearest landing when full). */
export const TORCH_CAP = 96;
/** Flame quads written into the glow layer: two per torch, for at most half the pool. */
export const TORCH_FLAME_CAP = TORCH_CAP;
/** Torch length (m) and its head's distance from the middle. */
const TORCH_LEN = 0.62;
const HEAD = TORCH_LEN * 0.42;
/** End over end spin (rad/s), varied per torch. */
const SPIN = 13;
/** Far torches grow so they stay visible: from this distance (m), up to this many times. */
const GROW_FROM = 60;
const GROW_MAX = 2.2;
const torchScale = (dx: number, dy: number, dz: number): number =>
  Math.min(GROW_MAX, Math.max(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / GROW_FROM));
/** Trail puffs per second: smoke and embers. */
const SMOKE_RATE = 14;
const EMBER_RATE = 7;

const TORCH_SMOKE = puff({ life: 1.1, lifeJitter: 0.3, size0: 0.14, size1: 0.8, alpha: 0.3, r: 0.22, g: 0.21, b: 0.2, drag: 2.4, lift: 0.5, wind: 0.6, fadeIn: 0.1, fadePow: 1.4 });
const LAND_FLASH = puff({ life: 0.18, lifeJitter: 0.2, size0: 0.7, size1: 1.1, alpha: 0.75, r: 3, g: 1.7, b: 0.55, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.6, frame: FRAME_DOT, spin: 0 });

/** A torch about 0.62 m long along +y: a pale wooden haft and a thicker charred, rag wrapped head. */
export function torchGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.03, 0.022, TORCH_LEN, 5, 4);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const headFrom = TORCH_LEN * 0.22;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const head = y > headFrom;
    if (head) {
      pos.setX(i, pos.getX(i) * 1.7);
      pos.setZ(i, pos.getZ(i) * 1.7);
    }
    col[i * 3] = head ? 0.07 : 0.42;
    col[i * 3 + 1] = head ? 0.045 : 0.3;
    col[i * 3 + 2] = head ? 0.03 : 0.17;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

const dir = { x: 0, y: 0, z: 0 };

export class TorchFlights {
  private readonly mesh: Instances;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly x0 = new Float32Array(TORCH_CAP);
  private readonly y0 = new Float32Array(TORCH_CAP);
  private readonly z0 = new Float32Array(TORCH_CAP);
  private readonly vx = new Float32Array(TORCH_CAP);
  private readonly vy = new Float32Array(TORCH_CAP);
  private readonly vz = new Float32Array(TORCH_CAP);
  /** Spin axis (level, across the flight) and the spin's start angle and speed. */
  private readonly ax = new Float32Array(TORCH_CAP);
  private readonly az = new Float32Array(TORCH_CAP);
  private readonly a0 = new Float32Array(TORCH_CAP);
  private readonly spin = new Float32Array(TORCH_CAP);
  /** Seconds flown and the flight time; T = 0 marks a free slot. */
  private readonly t = new Float32Array(TORCH_CAP);
  private readonly T = new Float32Array(TORCH_CAP);
  private readonly accSmoke = new Float32Array(TORCH_CAP);
  private readonly accEmber = new Float32Array(TORCH_CAP);
  private live = 0;
  private next = 0;
  private serial = 0;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly smoke: Puffs,
    private readonly glow: Puffs,
    private readonly rng: Rng,
  ) {
    this.geo = torchGeometry();
    this.mat = siegeMaterial();
    this.mesh = new Instances(scene, this.geo, this.mat, TORCH_CAP, false);
  }

  /** Torches in the air now. */
  get count(): number {
    return this.live;
  }

  /** A torch thrown from (x, y, z) to land at (tx, ty, tz) after `t` seconds. */
  launch(x: number, y: number, z: number, tx: number, ty: number, tz: number, t: number): void {
    if (!(t > 0)) return;
    let i = -1;
    let soonest = Infinity;
    let soonestAt = 0;
    for (let k = 0; k < TORCH_CAP; k++) {
      const j = (this.next + k) % TORCH_CAP;
      if (this.T[j] === 0) {
        i = j;
        break;
      }
      const left = this.T[j]! - this.t[j]!;
      if (left < soonest) {
        soonest = left;
        soonestAt = j;
      }
    }
    if (i < 0) i = soonestAt;
    else this.live++;
    this.next = (i + 1) % TORCH_CAP;
    this.x0[i] = x;
    this.y0[i] = y;
    this.z0[i] = z;
    const hx = (tx - x) / t;
    const hz = (tz - z) / t;
    this.vx[i] = hx;
    this.vz[i] = hz;
    this.vy[i] = torchVy(y, ty, t);
    const h = Math.sqrt(hx * hx + hz * hz);
    // Spin about the level axis across the flight, so the head turns over forward.
    this.ax[i] = h > 1e-4 ? hz / h : 1;
    this.az[i] = h > 1e-4 ? -hx / h : 0;
    const id = this.serial++;
    this.a0[i] = -0.6 + idHash(id, 3) * 0.5;
    this.spin[i] = SPIN * (0.75 + 0.5 * idHash(id, 5));
    this.t[i] = 0;
    this.T[i] = t;
    this.accSmoke[i] = 0;
    this.accEmber[i] = 0;
  }

  /** Fly every torch `dt` s: trail smoke and embers (when `emit`), and a small ember puff where each lands. */
  update(dt: number, emit: boolean): void {
    if (this.live === 0) return;
    const rng = this.rng;
    for (let i = 0; i < TORCH_CAP; i++) {
      const T = this.T[i]!;
      if (T === 0) continue;
      const t = this.t[i]! + dt;
      if (t >= T) {
        this.T[i] = 0;
        this.live--;
        if (emit) this.land(this.x0[i]! + this.vx[i]! * T, arcY(this.y0[i]!, this.vy[i]!, T), this.z0[i]! + this.vz[i]! * T);
        continue;
      }
      this.t[i] = t;
      if (!emit) continue;
      this.head(i, t);
      const hx = this.x0[i]! + this.vx[i]! * t + dir.x * HEAD;
      const hy = arcY(this.y0[i]!, this.vy[i]!, t) + dir.y * HEAD;
      const hz = this.z0[i]! + this.vz[i]! * t + dir.z * HEAD;
      let acc = this.accSmoke[i]! + dt * SMOKE_RATE;
      while (acc >= 1) {
        acc -= 1;
        this.smoke.emit(TORCH_SMOKE, hx, hy + 0.08, hz, 0, 0.3, 0, -1e9);
      }
      this.accSmoke[i] = acc;
      acc = this.accEmber[i]! + dt * EMBER_RATE;
      while (acc >= 1) {
        acc -= 1;
        this.glow.emit(EMBER, hx, hy, hz, (rng.next() - 0.5) * 0.8, 0.3 + rng.next() * 0.6, (rng.next() - 0.5) * 0.8, -1e9, 0.7);
      }
      this.accEmber[i] = acc;
    }
  }

  /** Flames on the torch heads (additive layer, between its begin and end): two quads a torch, at most `max` torches. */
  writeFlames(layer: BillboardLayer, now: number, max: number, camX: number, camY: number, camZ: number): void {
    if (this.live === 0) return;
    let n = 0;
    for (let i = 0; i < TORCH_CAP && n < max; i++) {
      if (this.T[i] === 0) continue;
      n++;
      const t = this.t[i]!;
      this.head(i, t);
      const cx = this.x0[i]! + this.vx[i]! * t;
      const cy = arcY(this.y0[i]!, this.vy[i]!, t);
      const cz = this.z0[i]! + this.vz[i]! * t;
      const g = torchScale(cx - camX, cy - camY, cz - camZ);
      const x = cx + dir.x * HEAD * g;
      const y = cy + dir.y * HEAD * g;
      const z = cz + dir.z * HEAD * g;
      const h = idHash(i, 37);
      const flick = 0.8 + 0.25 * Math.sin(now * 29 + h * 20) + 0.15 * Math.sin(now * 15.7 + h * 7);
      layer.push(x, y + 0.1 * g, z, 0.55 * flick * g, now * 3 + h * 6, FRAME_PUFF, 2.4, 1.0, 0.26, 0.75);
      layer.push(x, y + 0.05 * g, z, 0.26 * flick * g, 0, FRAME_DOT, 3, 2.1, 0.9, 0.9);
    }
  }

  /** Draw the torches (none when `visible` is false); far ones grow, seen from the camera at (camX, camY, camZ). */
  write(visible: boolean, camX: number, camY: number, camZ: number): void {
    if (!visible || this.live === 0) {
      this.mesh.commit(0);
      return;
    }
    const m = this.mesh.matrices;
    let n = 0;
    for (let i = 0; i < TORCH_CAP; i++) {
      if (this.T[i] === 0) continue;
      const t = this.t[i]!;
      const x = this.x0[i]! + this.vx[i]! * t;
      const y = arcY(this.y0[i]!, this.vy[i]!, t);
      const z = this.z0[i]! + this.vz[i]! * t;
      const g = torchScale(x - camX, y - camY, z - camZ);
      writeSpinMatrix(m, n * 16, this.ax[i]!, 0, this.az[i]!, this.a0[i]! + this.spin[i]! * t, g, g, g, x, y, z);
      n++;
    }
    this.mesh.commit(n);
  }

  clear(): void {
    this.T.fill(0);
    this.live = 0;
  }

  dispose(): void {
    this.mesh.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }

  /** Head direction of torch `i` at flight time `t`, into `dir`. */
  private head(i: number, t: number): void {
    torchHeadDir(this.ax[i]!, this.az[i]!, this.a0[i]! + this.spin[i]! * t, dir);
  }

  /** A torch came down at (x, y, z): a tiny flash, a few embers and a lick of flame. */
  private land(x: number, y: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    const py = y > gy ? y : gy + 0.1;
    this.glow.emit(LAND_FLASH, x, py + 0.1, z, 0, 0, 0, -1e9);
    this.glow.emit(FLAME, x, py + 0.1, z, 0, 0.6, 0, -1e9, 0.55);
    this.glow.emit(FLAME_CORE, x, py + 0.05, z, 0, 0.4, 0, -1e9, 0.5);
    for (let k = 0; k < 4; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 0.6 + rng.next() * 1.2;
      this.glow.emit(EMBER, x, py + 0.1, z, Math.cos(a) * sp, 1 + rng.next() * 1.5, Math.sin(a) * sp, -1e9, 0.8);
    }
  }
}
