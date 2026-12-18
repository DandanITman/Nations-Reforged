// Siege projectiles (docs/TECH.md section 23.4): sling stones, fire pots, bolts and siege stones in
// flight (from world.projectiles), render-only flights that traps throw (fire pots off a tower, bolts
// from a hidden nest), bolts stuck in the ground and in walls, and spent stones lying on the field.
// Stones are scaled by the weapon that threw them (from the 'shot' event). Fixed pools, no allocations
// per frame; one instanced draw per mesh.

import * as THREE from 'three';
import type { Projectile } from '../../sim/types';
import { SIM_DT, type World } from '../../sim/World';
import { mountShots } from '../forts/mountShots';
import { arrowMaterial, boltGeometry } from './arrowMesh';
import { FRAME_DOT, FRAME_PUFF } from './atlas';
import type { BillboardLayer } from './BillboardLayer';
import { Instances } from './Instances';
import { idHash, writeAxisMatrix, writeSpinMatrix } from './math';
import type { Puffs } from './Puffs';
import { puff } from './recipes';
import { potGeometry, rockGeometry, siegeMaterial, slingMaterial, slingStoneGeometry } from './siegeMeshes';
import type { StreakLayer } from './StreakLayer';
import { shaftWake } from './structureArrows';
import { STONE_RADIUS, stoneRadiusOf } from './weapons';

const GRAVITY = 9.8;
/** Per-projectile notes (stone size, smoke trail timing), keyed by id: ids are handed out in order. */
const TABLE = 4096;
const MASK = TABLE - 1;
/** Sling stone radius (m); far stones grow so they stay visible. */
const SLING_R = 0.035;
const SLING_R_PER_M = 0.0011;
const SLING_R_MAX = 0.12;
/** Fire pot height (m) and how it grows far away. */
const POT_SIZE = 0.26;
const POT_GROW_FROM = 70;
const POT_GROW_MAX = 2.2;
/** Siege stones grow far away, up to this many times their size. */
const STONE_R_PER_M = 0.0016;
const STONE_GROW_MAX = 2.2;
/** Smoke trail puffs per second behind a burning pot. */
const POT_SMOKE_RATE = 16;
/** Bolts stuck in the ground or walls: how many, how long they stay, and the sink at the end (s). */
const STUCK_BOLT_CAP = 96;
const BOLT_LIFE = 50;
const BOLT_SINK = 1;
/** Spent stones: how many lie at once, how long, rolling friction (m/s^2) and the sink at the end. */
const SPENT_CAP = 32;
const SPENT_LIFE = 60;
const ROLL_FRICTION = 3.5;
const SPENT_SINK = 1.5;
/** Render-only flights (trap pots and bolts). */
const FAKE_CAP = 32;
export const FAKE_POT = 1;
export const FAKE_BOLT = 2;
/** Stone and sling trails: seconds of travel behind, capped (m). */
const TRAIL_TIME = 0.04;
const TRAIL_MAX = 5;

const POT_SMOKE = puff({ life: 1.5, lifeJitter: 0.3, size0: 0.22, size1: 1.2, alpha: 0.34, r: 0.27, g: 0.26, b: 0.25, drag: 2.2, lift: 0.45, wind: 0.6, fadeIn: 0.1, fadePow: 1.4 });

/** Called when a render-only flight lands: its kind, where, and its unit flight direction. */
export type LandFn = (kind: number, x: number, y: number, z: number, dx: number, dy: number, dz: number) => void;

export class SiegeProjectiles {
  private readonly sling: Instances;
  private readonly pots: Instances;
  private readonly bolts: Instances;
  private readonly rocks: Instances;
  private readonly slingGeo: THREE.BufferGeometry;
  private readonly slingMat: THREE.MeshStandardMaterial;
  private readonly potGeo: THREE.BufferGeometry;
  private readonly boltGeo: THREE.BufferGeometry;
  private readonly boltMat: THREE.MeshStandardMaterial;
  readonly rockGeo: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;

  private readonly ids = new Int32Array(TABLE).fill(-1);
  private readonly stoneR = new Float32Array(TABLE);
  private readonly smokeAcc = new Float32Array(TABLE);

  // Stuck bolts: a ring, oldest replaced first.
  private readonly bx = new Float32Array(STUCK_BOLT_CAP);
  private readonly by = new Float32Array(STUCK_BOLT_CAP);
  private readonly bz = new Float32Array(STUCK_BOLT_CAP);
  private readonly bdx = new Float32Array(STUCK_BOLT_CAP);
  private readonly bdy = new Float32Array(STUCK_BOLT_CAP);
  private readonly bdz = new Float32Array(STUCK_BOLT_CAP);
  private readonly bEnd = new Float32Array(STUCK_BOLT_CAP);
  private boltNext = 0;

  // Spent stones.
  private readonly sx = new Float32Array(SPENT_CAP);
  private readonly sz = new Float32Array(SPENT_CAP);
  private readonly svx = new Float32Array(SPENT_CAP);
  private readonly svz = new Float32Array(SPENT_CAP);
  private readonly sr = new Float32Array(SPENT_CAP);
  private readonly sAng = new Float32Array(SPENT_CAP);
  private readonly sAxis = new Float32Array(SPENT_CAP);
  private readonly sEnd = new Float32Array(SPENT_CAP);
  private spentNext = 0;

  // Render-only flights.
  private readonly fKind = new Uint8Array(FAKE_CAP);
  private readonly fx = new Float32Array(FAKE_CAP);
  private readonly fy = new Float32Array(FAKE_CAP);
  private readonly fz = new Float32Array(FAKE_CAP);
  private readonly fvx = new Float32Array(FAKE_CAP);
  private readonly fvy = new Float32Array(FAKE_CAP);
  private readonly fvz = new Float32Array(FAKE_CAP);
  private readonly ft = new Float32Array(FAKE_CAP);
  private readonly fT = new Float32Array(FAKE_CAP);
  private readonly fAcc = new Float32Array(FAKE_CAP);
  private fakeNext = 0;
  private fakeLive = 0;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly smoke: Puffs,
    private readonly onLand: LandFn,
  ) {
    this.slingGeo = slingStoneGeometry();
    this.slingMat = slingMaterial();
    this.potGeo = potGeometry();
    this.boltGeo = boltGeometry();
    this.boltMat = arrowMaterial();
    this.rockGeo = rockGeometry();
    this.material = siegeMaterial();
    this.sling = new Instances(scene, this.slingGeo, this.slingMat, 64, false);
    this.pots = new Instances(scene, this.potGeo, this.material, 32, false);
    this.bolts = new Instances(scene, this.boltGeo, this.boltMat, STUCK_BOLT_CAP + 32, false);
    this.rocks = new Instances(scene, this.rockGeo, this.material, SPENT_CAP + 16, false);
  }

  /** Remember which weapon fired projectile `id` (stones are sized by it). */
  noteShot(id: number, weapon: string): void {
    if (id < 0) return;
    const k = id & MASK;
    this.ids[k] = id;
    this.stoneR[k] = stoneRadiusOf(weapon);
    this.smokeAcc[k] = 0;
  }

  /** Radius (m) of the stone projectile `id` (a trebuchet's when its weapon is unknown). */
  stoneRadius(id: number): number {
    const k = id & MASK;
    return this.ids[k] === id && this.stoneR[k]! > 0 ? this.stoneR[k]! : STONE_RADIUS;
  }

  /** Bolts stuck in the ground or walls, for tests and debug. */
  get stuckBolts(): number {
    let n = 0;
    for (let i = 0; i < STUCK_BOLT_CAP; i++) if (this.bEnd[i]! > 0) n++;
    return n;
  }

  /** Render-only flights in the air. */
  get fakeFlights(): number {
    return this.fakeLive;
  }

  /** Spent stones still lying on the field at render time `now`. */
  spentCount(now: number): number {
    let n = 0;
    for (let i = 0; i < SPENT_CAP; i++) if (this.sEnd[i]! > now) n++;
    return n;
  }

  /** Stick a bolt with its tip at (x, y, z), flying along the unit vector (dx, dy, dz). */
  stickBolt(x: number, y: number, z: number, dx: number, dy: number, dz: number, now: number): void {
    const i = this.boltNext;
    this.boltNext = (i + 1) % STUCK_BOLT_CAP;
    const depth = 0.18;
    this.bx[i] = x + dx * depth;
    this.by[i] = y + dy * depth;
    this.bz[i] = z + dz * depth;
    this.bdx[i] = dx;
    this.bdy[i] = dy;
    this.bdz[i] = dz;
    this.bEnd[i] = now + BOLT_LIFE;
  }

  /** A spent stone of radius `r` at (x, z), rolling on at (vx, vz) m/s. */
  addSpent(x: number, z: number, vx: number, vz: number, r: number, now: number): void {
    const i = this.spentNext;
    this.spentNext = (i + 1) % SPENT_CAP;
    this.sx[i] = x;
    this.sz[i] = z;
    this.svx[i] = vx;
    this.svz[i] = vz;
    this.sr[i] = r;
    this.sAng[i] = idHash(i + Math.floor(now * 10), 11) * Math.PI * 2;
    this.sAxis[i] = idHash(i + Math.floor(now * 10), 12) * Math.PI * 2;
    this.sEnd[i] = now + SPENT_LIFE;
  }

  /**
   * A render-only flight of `kind` (FAKE_POT or FAKE_BOLT) from (x0, y0, z0) landing at (x1, y1, z1)
   * after `T` seconds, starting `delay` seconds from now.
   */
  launch(kind: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, T: number, delay: number): void {
    let i = -1;
    for (let k = 0; k < FAKE_CAP; k++) {
      const j = (this.fakeNext + k) % FAKE_CAP;
      if (this.fKind[j] === 0) {
        i = j;
        break;
      }
    }
    if (i < 0) return;
    this.fakeNext = (i + 1) % FAKE_CAP;
    this.fakeLive++;
    T = Math.max(0.05, T);
    this.fKind[i] = kind;
    this.fx[i] = x0;
    this.fy[i] = y0;
    this.fz[i] = z0;
    this.fvx[i] = (x1 - x0) / T;
    this.fvz[i] = (z1 - z0) / T;
    this.fvy[i] = (y1 - y0 + 0.5 * GRAVITY * T * T) / T;
    this.ft[i] = -Math.max(0, delay);
    this.fT[i] = T;
    this.fAcc[i] = 0;
  }

  /** Move render-only flights, roll spent stones and trail smoke behind burning pots (not those `mask` hides: 0 per projectile index). */
  update(dt: number, alpha: number, emit: boolean, mask: Uint8Array | null = null): void {
    // Render-only flights.
    if (this.fakeLive > 0) {
      for (let i = 0; i < FAKE_CAP; i++) {
        const kind = this.fKind[i]!;
        if (kind === 0) continue;
        const t = this.ft[i]! + dt;
        this.ft[i] = t;
        if (t < 0) continue;
        const T = this.fT[i]!;
        if (t >= T) {
          this.fKind[i] = 0;
          this.fakeLive--;
          const vy = this.fvy[i]! - GRAVITY * T;
          const l = Math.sqrt(this.fvx[i]! * this.fvx[i]! + vy * vy + this.fvz[i]! * this.fvz[i]!) || 1;
          this.onLand(
            kind,
            this.fx[i]! + this.fvx[i]! * T,
            this.fy[i]! + this.fvy[i]! * T - 0.5 * GRAVITY * T * T,
            this.fz[i]! + this.fvz[i]! * T,
            this.fvx[i]! / l,
            vy / l,
            this.fvz[i]! / l,
          );
          continue;
        }
        if (kind === FAKE_POT && emit) {
          let acc = this.fAcc[i]! + dt * POT_SMOKE_RATE;
          while (acc >= 1) {
            acc -= 1;
            this.potSmoke(this.fx[i]! + this.fvx[i]! * t, this.fy[i]! + this.fvy[i]! * t - 0.5 * GRAVITY * t * t, this.fz[i]! + this.fvz[i]! * t);
          }
          this.fAcc[i] = acc;
        }
      }
    }
    // Spent stones roll to a stop.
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
      this.sAng[i] = this.sAng[i]! + (sp * dt) / Math.max(0.05, this.sr[i]!);
    }
    if (!emit) return;
    // Smoke behind pots in flight.
    const list = this.world.projectiles;
    for (let p = 0; p < list.length; p++) {
      const pr = list[p]!;
      if (pr.kind !== 'firepot' || (mask !== null && mask[p] === 0)) continue;
      const k = pr.id & MASK;
      if (this.ids[k] !== pr.id) {
        this.ids[k] = pr.id;
        this.stoneR[k] = 0;
        this.smokeAcc[k] = 0;
      }
      let acc = this.smokeAcc[k]! + dt * POT_SMOKE_RATE;
      while (acc >= 1) {
        acc -= 1;
        this.potSmoke(pr.px + (pr.x - pr.px) * alpha, pr.py + (pr.y - pr.py) * alpha, pr.pz + (pr.z - pr.pz) * alpha);
      }
      this.smokeAcc[k] = acc;
    }
  }

  /**
   * Draw everything in flight, stuck and spent; push stone and sling trails into `trails`. Hidden
   * (and nothing pushed) when `visible` is false. `mask` (per projectile index) hides those the fog of war hides.
   */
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
      this.sling.commit(0);
      this.pots.commit(0);
      this.bolts.commit(0);
      this.rocks.commit(0);
      return;
    }
    let nSling = 0;
    let nPot = 0;
    let nBolt = 0;
    let nStone = 0;
    for (let p = 0; p < projectiles.length; p++) {
      const k = projectiles[p]!.kind;
      if (k === 'sling') nSling++;
      else if (k === 'firepot') nPot++;
      else if (k === 'bolt') nBolt++;
      else if (k === 'stone') nStone++;
    }
    this.sling.ensure(nSling);
    this.pots.ensure(nPot + FAKE_CAP);
    this.bolts.ensure(nBolt + FAKE_CAP + STUCK_BOLT_CAP);
    this.rocks.ensure(nStone + SPENT_CAP);
    const ms = this.sling.matrices;
    const mp = this.pots.matrices;
    const mb = this.bolts.matrices;
    const mr = this.rocks.matrices;
    let is = 0;
    let ip = 0;
    let ib = 0;
    let ir = 0;
    for (let p = 0; p < projectiles.length; p++) {
      const pr = projectiles[p]!;
      const kind = pr.kind;
      if (kind !== 'sling' && kind !== 'firepot' && kind !== 'bolt' && kind !== 'stone') continue;
      if (mask !== null && mask[p] === 0) continue;
      const x = pr.px + (pr.x - pr.px) * alpha;
      const y = pr.py + (pr.y - pr.py) * alpha;
      const z = pr.pz + (pr.z - pr.pz) * alpha;
      const ddx = x - camX;
      const ddy = y - camY;
      const ddz = z - camZ;
      const d = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
      if (kind === 'sling') {
        const r = Math.min(SLING_R_MAX, Math.max(SLING_R, d * SLING_R_PER_M));
        writeAxisMatrix(ms, is * 16, 0, 0, 1, r, r, r, x, y, z);
        is++;
        this.trail(pr, x, y, z, r * 0.5, trails, 0.22, 0.21, 0.2, 0.28);
      } else if (kind === 'firepot') {
        const s = POT_SIZE * Math.min(POT_GROW_MAX, Math.max(1, d / POT_GROW_FROM));
        this.writePot(mp, ip * 16, pr.id, now, s, x, y, z);
        ip++;
      } else if (kind === 'bolt') {
        const start = pr.building >= 0 ? mountShots.get(pr) : undefined;
        const f = start ? Math.max(0, 1 - Math.hypot(x - start.x, z - start.z) / 8) : 0;
        const bx = start ? x + start.dx * f : x;
        const by = start ? y + start.dy * f : y;
        const bz = start ? z + start.dz * f : z;
        if (this.writeBolt(mb, ib * 16, pr, alpha, bx, by, bz, d, trails)) ib++;
      } else {
        const base = this.stoneRadius(pr.id);
        const r = Math.min(base * STONE_GROW_MAX, Math.max(base, d * STONE_R_PER_M));
        const h1 = idHash(pr.id, 21);
        const h2 = idHash(pr.id, 22);
        // Tumble about a fixed random axis.
        const ay = h1 * 2 - 1;
        const ah = Math.sqrt(Math.max(0, 1 - ay * ay));
        writeSpinMatrix(mr, ir * 16, ah * Math.cos(h2 * 6.283), ay, ah * Math.sin(h2 * 6.283), now * (1.5 + 3 * h2) + h1 * 6, r, r, r, x, y, z);
        ir++;
        this.trail(pr, x, y, z, r * 0.6, trails, 0.1, 0.095, 0.09, 0.3);
      }
    }
    // Render-only flights.
    if (this.fakeLive > 0) {
      for (let i = 0; i < FAKE_CAP; i++) {
        const kind = this.fKind[i]!;
        const t = this.ft[i]!;
        if (kind === 0 || t < 0) continue;
        const x = this.fx[i]! + this.fvx[i]! * t;
        const y = this.fy[i]! + this.fvy[i]! * t - 0.5 * GRAVITY * t * t;
        const z = this.fz[i]! + this.fvz[i]! * t;
        if (kind === FAKE_POT) {
          this.writePot(mp, ip * 16, i + 7919, now, POT_SIZE, x, y, z);
          ip++;
        } else {
          const vy = this.fvy[i]! - GRAVITY * t;
          const l = Math.sqrt(this.fvx[i]! * this.fvx[i]! + vy * vy + this.fvz[i]! * this.fvz[i]!) || 1;
          writeAxisMatrix(mb, ib * 16, this.fvx[i]! / l, vy / l, this.fvz[i]! / l, 1, 1, 1, x, y, z);
          ib++;
        }
      }
    }
    // Stuck bolts, sinking at the end.
    for (let i = 0; i < STUCK_BOLT_CAP; i++) {
      const end = this.bEnd[i]!;
      if (end <= 0) continue;
      const left = end - now;
      if (left <= 0) {
        this.bEnd[i] = 0;
        continue;
      }
      const k = left < BOLT_SINK ? left / BOLT_SINK : 1;
      writeAxisMatrix(mb, ib * 16, this.bdx[i]!, this.bdy[i]!, this.bdz[i]!, k, k, k, this.bx[i]!, this.by[i]!, this.bz[i]!);
      ib++;
    }
    // Spent stones lie where they stopped, then sink away.
    const world = this.world;
    for (let i = 0; i < SPENT_CAP; i++) {
      const end = this.sEnd[i]!;
      if (end <= now) continue;
      const left = end - now;
      const x = this.sx[i]!;
      const z = this.sz[i]!;
      const r = this.sr[i]!;
      const sink = left < SPENT_SINK ? (1 - left / SPENT_SINK) * r * 2.2 : 0;
      const a = this.sAxis[i]!;
      writeSpinMatrix(mr, ir * 16, Math.cos(a), 0, Math.sin(a), this.sAng[i]!, r, r, r, x, world.groundY(x, z) + r * 0.72 - sink, z);
      ir++;
    }
    this.sling.commit(is);
    this.pots.commit(ip);
    this.bolts.commit(ib);
    this.rocks.commit(ir);
  }

  /** Flames on pots in flight (additive layer, between its begin and end): two quads a pot, at most `maxPots` pots, none that `mask` hides. */
  writeFlames(layer: BillboardLayer, projectiles: readonly Projectile[], alpha: number, now: number, maxPots: number, mask: Uint8Array | null = null): void {
    let n = 0;
    for (let p = 0; p < projectiles.length && n < maxPots; p++) {
      const pr = projectiles[p]!;
      if (pr.kind !== 'firepot' || (mask !== null && mask[p] === 0)) continue;
      this.flame(layer, pr.id, now, pr.px + (pr.x - pr.px) * alpha, pr.py + (pr.y - pr.py) * alpha, pr.pz + (pr.z - pr.pz) * alpha);
      n++;
    }
    if (this.fakeLive === 0) return;
    for (let i = 0; i < FAKE_CAP && n < maxPots; i++) {
      const t = this.ft[i]!;
      if (this.fKind[i] !== FAKE_POT || t < 0) continue;
      n++;
      this.flame(
        layer,
        i + 7919,
        now,
        this.fx[i]! + this.fvx[i]! * t,
        this.fy[i]! + this.fvy[i]! * t - 0.5 * GRAVITY * t * t,
        this.fz[i]! + this.fvz[i]! * t,
      );
    }
  }

  clear(): void {
    this.bEnd.fill(0);
    this.sEnd.fill(0);
    this.fKind.fill(0);
    this.fakeLive = 0;
  }

  dispose(): void {
    this.sling.dispose();
    this.pots.dispose();
    this.bolts.dispose();
    this.rocks.dispose();
    this.slingGeo.dispose();
    this.slingMat.dispose();
    this.potGeo.dispose();
    this.boltGeo.dispose();
    this.boltMat.dispose();
    this.rockGeo.dispose();
    this.material.dispose();
  }

  private potSmoke(x: number, y: number, z: number): void {
    this.smoke.emit(POT_SMOKE, x, y + 0.1, z, 0, 0.2, 0, -1e9);
  }

  private flame(layer: BillboardLayer, id: number, now: number, x: number, y: number, z: number): void {
    const h = idHash(id, 31);
    const flick = 0.8 + 0.25 * Math.sin(now * 31 + h * 20) + 0.15 * Math.sin(now * 17.3 + h * 7);
    layer.push(x, y + 0.14, z, 0.62 * flick, now * 3 + h * 6, FRAME_PUFF, 2.3, 0.95, 0.25, 0.7);
    layer.push(x, y + 0.1, z, 0.3 * flick, 0, FRAME_DOT, 3, 2.1, 0.9, 0.9);
  }

  private writePot(m: Float32Array, o: number, id: number, now: number, s: number, x: number, y: number, z: number): void {
    const h = idHash(id, 41);
    const a = h * 6.283;
    writeSpinMatrix(m, o, Math.cos(a), 0, Math.sin(a), now * (5 + 3 * h) + h * 9, s, s, s, x, y, z);
  }

  /** Bolt matrix along its smoothed flight direction. False when it has no direction yet. */
  private writeBolt(m: Float32Array, o: number, pr: Projectile, alpha: number, x: number, y: number, z: number, d: number, trails: StreakLayer): boolean {
    const sx = pr.x - pr.px;
    const sy = pr.y - pr.py;
    const sz = pr.z - pr.pz;
    let dx = pr.vx;
    let dy = pr.vy;
    let dz = pr.vz;
    if (sx * sx + sy * sy + sz * sz > 1e-6) {
      // Blend last tick's velocity (estimated) into this tick's, so the arc turns smoothly.
      const ex = (2 * sx) / SIM_DT - pr.vx;
      const ey = (2 * sy) / SIM_DT - pr.vy;
      const ez = (2 * sz) / SIM_DT - pr.vz;
      if (ex * pr.vx + ey * pr.vy + ez * pr.vz > 0) {
        dx = ex + (pr.vx - ex) * alpha;
        dy = ey + (pr.vy - ey) * alpha;
        dz = ez + (pr.vz - ez) * alpha;
      }
    }
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l < 1e-6) return false;
    const scale = pr.building >= 0 ? shaftWake(trails, pr, alpha, d, x, y, z, dx, dy, dz, l) : 1;
    writeAxisMatrix(m, o, dx / l, dy / l, dz / l, scale, scale, scale, x, y, z);
    return true;
  }

  private trail(pr: Projectile, x: number, y: number, z: number, w: number, trails: StreakLayer, r: number, g: number, b: number, a: number): void {
    const sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy + pr.vz * pr.vz);
    if (sp < 1) return;
    const len = Math.min(TRAIL_MAX, sp * TRAIL_TIME) / sp;
    trails.push(x - pr.vx * len, y - pr.vy * len, z - pr.vz * len, w * 0.3, x, y, z, w, r, g, b, a);
  }
}
