// Round shot: dark iron balls in flight (with a dark motion streak and a trail of powder smoke that
// hangs where the ball passed), dust where a rolling ball ploughs the turf, and spent balls that roll
// to a stop and lie on the field for a while.
// Play-test round 12 ("i see cannons shooting but no balls flying"): the ball, its streak and its smoke
// grow with the camera's distance so a shot reads at play zoom (a ball is about 10 px across there,
// not 2 or 3), and the smoke trail stays for a couple of seconds so the shot's path can be seen.

import * as THREE from 'three';
import type { Rng } from '../../core/rng';
import type { Projectile } from '../../sim/types';
import type { World } from '../../sim/World';
import { Instances } from './Instances';
import { writeAxisMatrix } from './math';
import type { Puffs } from './Puffs';
import { puff } from './recipes';
import type { StreakLayer } from './StreakLayer';
import { shotAge } from './structureArrows';

/**
 * A 6 pound ball is about 9 cm across; drawn larger so it reads (play-test round 8). It grows with the
 * camera's distance (play-test round 12): about 5 px of radius on a 1080 px high view at any zoom past
 * 20 m, so 0.76 m at the usual 180 m battle view.
 */
const BALL_R = 0.09;
const BALL_R_PER_M = 0.0042;
const BALL_R_MAX = 1.6;
/** An Inca boulder (round 17). */
const BOULDER_R = 0.42;
/** Spent balls on the ground grow less (they lie among the men). */
const SPENT_R_PER_M = 0.0018;
const SPENT_R_MAX = 0.4;
const SPENT_CAP = 48;
/** Rolling friction (m/s^2) and how long a spent ball lies before it sinks away. */
const ROLL_FRICTION = 4.5;
const SPENT_LIFE = 45;
const SINK = 1.5;
/** Trail: seconds of travel behind the ball, capped in meters (times the view scale). */
const TRAIL_TIME = 0.06;
const TRAIL_MAX = 8;
/** A longer, paler streak of heat haze and powder smoke behind the dark one. */
const HAZE_TIME = 0.16;
const HAZE_MAX = 18;

/** View scale: 1 up to this camera distance (m), then growing with it, at most VIEW_MAX. */
const VIEW_NEAR = 60;
const VIEW_MAX = 4;
/** Smoke trail: a puff every TRAIL_STEP m (times the view scale), at most TRAIL_BURST a ball a frame. */
const TRAIL_STEP = 0.9;
const TRAIL_BURST = 12;
/** A rolling ball kicks up dust every ROLL_STEP m (times the view scale) while faster than ROLL_DUST m/s. */
const ROLL_STEP = 1.6;
const ROLL_DUST = 4;
/** Balls whose trail is tracked at once (more in flight just draw no smoke). */
const TRACK = 64;

/** Powder smoke left hanging along the ball's path: grows, drifts and thins out over two seconds. */
const TRAIL_SMOKE = puff({ life: 2.3, lifeJitter: 0.25, size0: 0.3, size1: 1.15, alpha: 0.42, r: 0.8, g: 0.79, b: 0.76, drag: 3, lift: 0.2, wind: 0.5, fadeIn: 0.02, fadePow: 1.3, spin: 0.3 });
/** Turf thrown up by a ball rolling and bouncing along the ground. */
const ROLL_SMOKE = puff({ life: 1.4, lifeJitter: 0.2, size0: 0.25, size1: 1, alpha: 0.5, r: 0.4, g: 0.33, b: 0.24, drag: 3, lift: 0, wind: 0.4, fadeIn: 0, fadePow: 1.7 });

/** How much a shot's effects grow at distance `d` (m) from the camera: 1 near, up to VIEW_MAX far. */
export function viewScale(d: number): number {
  return Math.min(VIEW_MAX, Math.max(1, d / VIEW_NEAR));
}

export class RoundShot {
  private readonly inst: Instances;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly sx = new Float32Array(SPENT_CAP);
  private readonly sz = new Float32Array(SPENT_CAP);
  private readonly svx = new Float32Array(SPENT_CAP);
  private readonly svz = new Float32Array(SPENT_CAP);
  private readonly send = new Float32Array(SPENT_CAP);
  private spentNext = 0;
  /** Trail state per tracked ball: its projectile id, the last smoke point and the frame last seen. */
  private readonly tId = new Int32Array(TRACK).fill(-1);
  private readonly tX = new Float32Array(TRACK);
  private readonly tY = new Float32Array(TRACK);
  private readonly tZ = new Float32Array(TRACK);
  private readonly tSeen = new Uint32Array(TRACK);
  private frame = 1;
  /** Inca boulders (round 17): the same ball in grey stone. */
  private readonly boulders: Instances;
  private readonly rock = new THREE.MeshStandardMaterial({ color: 0x8a8276, roughness: 0.95, metalness: 0, flatShading: true });
  /** Smoke puffs emitted (for tests). */
  puffs = 0;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly smoke: Puffs | null = null,
    private readonly rng: Rng | null = null,
  ) {
    this.geometry = new THREE.IcosahedronGeometry(1, 1);
    this.material = new THREE.MeshStandardMaterial({ color: 0x2a2a2d, roughness: 0.45, metalness: 0.55, flatShading: true });
    // Room for every spent ball plus a few in flight, so the first write does not rebuild the mesh.
    this.inst = new Instances(scene, this.geometry, this.material, SPENT_CAP + 16, false);
    this.boulders = new Instances(scene, this.geometry, this.rock, 24, false);
  }

  /** A spent ball at (x, z) rolling on at (vx, vz) m/s. */
  addSpent(x: number, z: number, vx: number, vz: number, now: number): void {
    const i = this.spentNext;
    this.spentNext = (i + 1) % SPENT_CAP;
    this.sx[i] = x;
    this.sz[i] = z;
    this.svx[i] = vx;
    this.svz[i] = vz;
    this.send[i] = now + SPENT_LIFE;
  }

  update(dt: number): void {
    for (let i = 0; i < SPENT_CAP; i++) {
      const vx = this.svx[i]!;
      const vz = this.svz[i]!;
      const sp = Math.sqrt(vx * vx + vz * vz);
      if (sp < 1e-3) continue;
      const k = Math.max(0, sp - ROLL_FRICTION * dt) / sp;
      this.svx[i] = vx * k;
      this.svz[i] = vz * k;
      this.sx[i] = this.sx[i]! + this.svx[i]! * dt;
      this.sz[i] = this.sz[i]! + this.svz[i]! * dt;
    }
  }

  /** Write balls in flight and spent balls; push flight trails into `trails`. `mask` (per projectile index, 0 = hidden by the fog) is optional. */
  write(
    projectiles: readonly Projectile[],
    alpha: number,
    now: number,
    camX: number,
    camY: number,
    camZ: number,
    trails: StreakLayer,
    visible: boolean,
    mask: Uint8Array | null = null,
  ): void {
    if (!visible) {
      this.inst.commit(0);
      this.boulders.commit(0);
      return;
    }
    const frame = ++this.frame;
    let balls = 0;
    for (let p = 0; p < projectiles.length; p++) if (projectiles[p]!.kind === 'roundshot') balls++;
    this.inst.ensure(balls + SPENT_CAP);
    this.boulders.ensure(balls);
    const m = this.inst.matrices;
    let stones = 0;
    const world = this.world;
    let n = 0;
    for (let p = 0; p < projectiles.length; p++) {
      const pr = projectiles[p]!;
      if (pr.kind !== 'roundshot' || (mask !== null && mask[p] === 0)) continue;
      const x = pr.px + (pr.x - pr.px) * alpha;
      const z = pr.pz + (pr.z - pr.pz) * alpha;
      const dist = camDistance(x - camX, pr.y - camY, z - camZ);
      const r = Math.max(pr.roll === undefined ? 0 : BOULDER_R, ballRadius(x - camX, pr.y - camY, z - camZ));
      const gy = world.surfaceY(x, z);
      // A ball drawn large still sits on the ground, not in it.
      const y = Math.max(pr.py + (pr.y - pr.py) * alpha, gy + r * 0.9);
      if (pr.roll === undefined) writeAxisMatrix(m, n++ * 16, 0, 0, 1, r, r, r, x, y, z);
      else writeAxisMatrix(this.boulders.matrices, stones++ * 16, Math.sin(x), Math.cos(z), 0.5, r, r * 0.85, r, x, y, z);
      const vs = viewScale(dist);
      const sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy + pr.vz * pr.vz);
      if (sp > 1) {
        const tower = pr.building >= 0;
        const age = tower ? shotAge(pr, alpha) : Infinity;
        const len = Math.min(age, Math.min(TRAIL_MAX * vs, sp * TRAIL_TIME) / sp);
        trails.push(x - pr.vx * len, y - pr.vy * len, z - pr.vz * len, r * 0.35, x, y, z, r * 0.95, 0.09, 0.09, 0.1, tower ? 0.85 : 0.55);
        const haze = Math.min(age, Math.min(HAZE_MAX * vs, sp * HAZE_TIME) / sp);
        const near = len * 0.4;
        trails.push(x - pr.vx * haze, y - pr.vy * haze, z - pr.vz * haze, r * 0.5, x - pr.vx * near, y - pr.vy * near, z - pr.vz * near, r * 1.8, 0.66, 0.64, 0.6, tower ? 0.43 : 0.2);
      }
      this.trail(pr.id, x, y, z, gy, r, sp, pr.vy === 0, vs, frame);
    }
    for (let i = 0; i < SPENT_CAP; i++) {
      const end = this.send[i]!;
      if (end <= now) continue;
      const left = end - now;
      const x = this.sx[i]!;
      const z = this.sz[i]!;
      const gy = world.surfaceY(x, z);
      const r = spentRadius(x - camX, gy - camY, z - camZ);
      // Sinks into the ground at the end.
      const sink = left < SINK ? (1 - left / SINK) * r * 2.2 : 0;
      writeAxisMatrix(m, n * 16, 0, 0, 1, r, r, r, x, gy + r * 0.85 - sink, z);
      n++;
    }
    this.inst.commit(n);
    this.boulders.commit(stones);
  }

  /**
   * Leave smoke along ball `id`'s path from where its last puff was to (x, y, z): powder smoke while it
   * flies, turf while it rolls (`rolling`) fast enough. Puffs are spaced by the view scale `vs`.
   */
  private trail(id: number, x: number, y: number, z: number, gy: number, r: number, speed: number, rolling: boolean, vs: number, frame: number): void {
    const smoke = this.smoke;
    const rng = this.rng;
    if (smoke === null || rng === null) return;
    let slot = -1;
    let free = -1;
    for (let i = 0; i < TRACK; i++) {
      if (this.tId[i] === id) {
        slot = i;
        break;
      }
      if (free < 0 && this.tSeen[i]! + 1 < frame) free = i;
    }
    if (slot < 0) {
      // A new ball: its trail starts here (the gun's own smoke covers the muzzle).
      if (free < 0) return;
      this.tId[free] = id;
      this.tX[free] = x;
      this.tY[free] = y;
      this.tZ[free] = z;
      this.tSeen[free] = frame;
      return;
    }
    this.tSeen[slot] = frame;
    if (rolling && speed < ROLL_DUST) {
      this.tX[slot] = x;
      this.tY[slot] = y;
      this.tZ[slot] = z;
      return;
    }
    const lx = this.tX[slot]!;
    const ly = this.tY[slot]!;
    const lz = this.tZ[slot]!;
    const dx = x - lx;
    const dy = y - ly;
    const dz = z - lz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const step = (rolling ? ROLL_STEP : TRAIL_STEP) * vs;
    if (d < step) return;
    const k = Math.floor(d / step);
    // More puffs than one frame may show: spread them over the whole stretch.
    const emit = Math.min(TRAIL_BURST, k);
    const gap = k > TRAIL_BURST ? d / TRAIL_BURST : step;
    const ux = dx / d;
    const uy = dy / d;
    const uz = dz / d;
    for (let j = 1; j <= emit; j++) {
      const s = gap * j;
      const px = lx + ux * s;
      const pz = lz + uz * s;
      if (rolling) {
        smoke.emit(ROLL_SMOKE, px, gy + 0.15 * vs, pz, (rng.next() - 0.5) * 1.2 + ux * 1.5, 0.6 + rng.next() * 0.9, (rng.next() - 0.5) * 1.2 + uz * 1.5, gy, vs);
      } else {
        // Puffs sit a little behind the ball's centre height (the drawn ball sits above the ground).
        smoke.emit(TRAIL_SMOKE, px, ly + uy * s - r * 0.2, pz, (rng.next() - 0.5) * 0.5, 0.15 + rng.next() * 0.2, (rng.next() - 0.5) * 0.5, gy, vs * (0.85 + rng.next() * 0.3));
      }
      this.puffs++;
    }
    if (k > TRAIL_BURST) {
      this.tX[slot] = x;
      this.tY[slot] = y;
      this.tZ[slot] = z;
    } else {
      this.tX[slot] = lx + ux * gap * emit;
      this.tY[slot] = ly + uy * gap * emit;
      this.tZ[slot] = lz + uz * gap * emit;
    }
  }

  clear(): void {
    this.send.fill(0);
    this.tId.fill(-1);
  }

  dispose(): void {
    this.inst.dispose();
    this.boulders.dispose();
    this.rock.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

function camDistance(dx: number, dy: number, dz: number): number {
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Drawn radius of a ball at offset (dx, dy, dz) from the camera. */
export function ballRadius(dx: number, dy: number, dz: number): number {
  const d = camDistance(dx, dy, dz);
  return Math.min(BALL_R_MAX, Math.max(BALL_R, d * BALL_R_PER_M));
}

/** Drawn radius of a spent ball lying at offset (dx, dy, dz) from the camera. */
export function spentRadius(dx: number, dy: number, dz: number): number {
  const d = camDistance(dx, dy, dz);
  return Math.min(SPENT_R_MAX, Math.max(BALL_R, d * SPENT_R_PER_M));
}
