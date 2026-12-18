// Arrows: in flight (from world.projectiles), stuck in the ground, stuck in shields, and falling.
// Instanced (see arrowMesh.ts); stuck arrows only touch their instance on insert and expiry.
// Javelins and pila (round 10b) take the same paths with their own mesh, caps and rings; a pilum in a
// shield is drawn bent and stays while the sim says the shield is stripped (shieldStripUntil).

import * as THREE from 'three';
import { lerpAngle } from '../../core/math';
import type { Rng } from '../../core/rng';
import { shieldStripUntil } from '../../sim/abilities/hooks';
import type { Projectile } from '../../sim/types';
import { SIM_DT, type World } from '../../sim/World';
import { ARROW_LEN, arrowGeometry, arrowMaterial, JAVELIN_LEN, javelinGeometry, PILUM_BEND } from './arrowMesh';
import type { FogFilter } from './fog';
import { Instances } from './Instances';
import { writeAxisMatrix, writeZeroMatrix } from './math';
import type { StreakLayer } from './StreakLayer';
import { shaftWake, structureArrowPose, type ArrowPose } from './structureArrows';

const arrowPose: ArrowPose = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

/** Ground and lying arrows (static instances). With LOOSE_CAP this makes the 1,500 cap. */
const STUCK_CAP = 1200;
/** Arrows in shields and falling arrows (moved every frame). */
const LOOSE_CAP = 300;
/** Seconds a stuck arrow stays, and how long it takes to sink away at the end. */
export const STUCK_LIFE = 60;
const SINK = 1;
/** Seconds an arrow stays in a shield before it falls away. */
const SHIELD_LIFE = 20;
const GRAVITY = 9.8;
/** Javelins standing in the ground or lying straight, and bent pila lying. */
const JAV_STUCK_CAP = 240;
const BENT_STUCK_CAP = 80;
/** Bent pila in shields and falling javelins (slots after the arrows' LOOSE_CAP). */
const JAV_LOOSE_CAP = 120;
const LOOSE_ALL = LOOSE_CAP + JAV_LOOSE_CAP;

const LOOSE_FREE = 0;
const LOOSE_SHIELD = 1;
const LOOSE_FALLING = 2;

/** What a stuck or loose shaft is drawn as. */
export const SHAFT_ARROW = 0;
export const SHAFT_JAVELIN = 1;
/** A pilum bent in a shield (and when it falls away and lies). */
export const SHAFT_BENT = 2;

export class Arrows {
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly jGeometry: THREE.BufferGeometry;
  private readonly bentMaterial: THREE.MeshStandardMaterial;
  /** Arrows in flight plus loose ones (shields, falling), rewritten every frame. */
  private readonly flight: Instances;
  /** The same for javelins, and for bent pila. */
  private readonly jFlight: Instances;
  private readonly bentFlight: Instances;
  /** Ground and lying arrows, javelins and bent pila. */
  private readonly stuck: StuckRing;
  private readonly jStuck: StuckRing;
  private readonly bentStuck: StuckRing;

  // Loose arrows and javelins (by lKind). Shield arrows hold soldier-local offsets (l*) and direction
  // (ld*); all hold their latest world tip (w*) and direction (wd*).
  private readonly lState = new Uint8Array(LOOSE_ALL);
  private readonly lKind = new Uint8Array(LOOSE_ALL);
  private readonly lSquad = new Int32Array(LOOSE_ALL);
  private readonly lIndex = new Int32Array(LOOSE_ALL);
  private readonly lSoldier = new Int32Array(LOOSE_ALL);
  private readonly lx = new Float32Array(LOOSE_ALL);
  private readonly ly = new Float32Array(LOOSE_ALL);
  private readonly lz = new Float32Array(LOOSE_ALL);
  private readonly ldx = new Float32Array(LOOSE_ALL);
  private readonly ldy = new Float32Array(LOOSE_ALL);
  private readonly ldz = new Float32Array(LOOSE_ALL);
  private readonly wx = new Float32Array(LOOSE_ALL);
  private readonly wy = new Float32Array(LOOSE_ALL);
  private readonly wz = new Float32Array(LOOSE_ALL);
  private readonly wdx = new Float32Array(LOOSE_ALL);
  private readonly wdy = new Float32Array(LOOSE_ALL);
  private readonly wdz = new Float32Array(LOOSE_ALL);
  private readonly vx = new Float32Array(LOOSE_ALL);
  private readonly vy = new Float32Array(LOOSE_ALL);
  private readonly vz = new Float32Array(LOOSE_ALL);
  private readonly ax = new Float32Array(LOOSE_ALL);
  private readonly az = new Float32Array(LOOSE_ALL);
  private readonly spin = new Float32Array(LOOSE_ALL);
  private readonly gy = new Float32Array(LOOSE_ALL);
  private readonly born = new Float32Array(LOOSE_ALL);
  private looseNext = 0;
  private jLooseNext = LOOSE_CAP;
  private looseLive = 0;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly rng: Rng,
  ) {
    this.geometry = arrowGeometry();
    this.material = arrowMaterial();
    this.jGeometry = javelinGeometry();
    this.bentMaterial = arrowMaterial(PILUM_BEND);
    this.flight = new Instances(scene, this.geometry, this.material, 512, false);
    this.jFlight = new Instances(scene, this.jGeometry, this.material, 128, false);
    this.bentFlight = new Instances(scene, this.jGeometry, this.bentMaterial, JAV_LOOSE_CAP, false);
    this.stuck = new StuckRing(scene, this.geometry, this.material, STUCK_CAP);
    this.jStuck = new StuckRing(scene, this.jGeometry, this.material, JAV_STUCK_CAP);
    this.bentStuck = new StuckRing(scene, this.jGeometry, this.bentMaterial, BENT_STUCK_CAP);
  }

  /** Arrows stuck in the ground or lying, for tests and debug. */
  get stuckCount(): number {
    return this.stuck.count;
  }

  /** Javelins and pila stuck in the ground or lying (straight or bent). */
  get javelinStuckCount(): number {
    return this.jStuck.count + this.bentStuck.count;
  }

  /** Arrows and javelins in shields or falling. */
  get looseCount(): number {
    return this.looseLive;
  }

  /** Bent pila in shields or falling. */
  get bentCount(): number {
    let n = 0;
    for (let i = LOOSE_CAP; i < LOOSE_ALL; i++) if (this.lState[i] !== LOOSE_FREE && this.lKind[i] === SHAFT_BENT) n++;
    return n;
  }

  /** Instances drawn by the last `write`: arrows, javelins, bent pila (in flight and loose). */
  get drawnArrows(): number {
    return this.flight.mesh.count;
  }

  get drawnJavelins(): number {
    return this.jFlight.mesh.count;
  }

  get drawnBent(): number {
    return this.bentFlight.mesh.count;
  }

  /**
   * Stick an arrow in the ground with its tip at (x, gy, z), flying along the unit vector (dx, dy, dz).
   * It goes in a little deeper than the tip and stays STUCK_LIFE seconds from `born`. `kind` SHAFT_JAVELIN
   * sticks a javelin (deeper).
   */
  stickGround(x: number, gy: number, z: number, dx: number, dy: number, dz: number, now: number, born = now, kind = SHAFT_ARROW): void {
    // Too flat an angle would skid: steepen it.
    if (dy > -0.3) {
      const h = Math.sqrt(dx * dx + dz * dz) || 1;
      const k = Math.sqrt(1 - 0.09) / h;
      dx *= k;
      dz *= k;
      dy = -0.3;
    }
    // A little wobble so a volley does not land in perfect parallel.
    const rng = this.rng;
    dx += (rng.next() - 0.5) * 0.16;
    dy += (rng.next() - 0.5) * 0.1;
    dz += (rng.next() - 0.5) * 0.16;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    const javelin = kind !== SHAFT_ARROW;
    const depth = javelin ? 0.2 + rng.next() * 0.2 : 0.12 + rng.next() * 0.16;
    const ring = javelin ? this.jStuck : this.stuck;
    ring.insert(x + dx * depth, gy + dy * depth, z + dz * depth, dx, dy, dz, Math.max(now + 5, born + STUCK_LIFE));
  }

  /**
   * Stick an arrow in the shield of soldier `soldierId` (index `index` in squad `squadId`). The
   * offset (ox, oy, oz) and direction (odx, ody, odz) are soldier-local: x to local +x, z forward.
   * A SHAFT_BENT pilum stays while his shield is stripped (sim time) instead of SHIELD_LIFE.
   */
  stickShield(
    squadId: number,
    index: number,
    soldierId: number,
    ox: number,
    oy: number,
    oz: number,
    odx: number,
    ody: number,
    odz: number,
    now: number,
    kind = SHAFT_ARROW,
  ): void {
    const i = this.allocLoose(kind);
    this.lState[i] = LOOSE_SHIELD;
    this.lSquad[i] = squadId;
    this.lIndex[i] = index;
    this.lSoldier[i] = soldierId;
    this.lx[i] = ox;
    this.ly[i] = oy;
    this.lz[i] = oz;
    this.ldx[i] = odx;
    this.ldy[i] = ody;
    this.ldz[i] = odz;
    this.born[i] = now;
    // World pose is filled on the next update; until then park it at the soldier.
    this.wx[i] = 0;
    this.wy[i] = -1e4;
    this.wz[i] = 0;
    this.wdx[i] = 0;
    this.wdy[i] = 0;
    this.wdz[i] = 1;
    this.update(0, now, 1, i);
  }

  /**
   * A loose arrow tumbling down from tip (x, y, z) along (dx, dy, dz) with velocity (vx, vy, vz), for
   * shield arrows falling away and arrows glancing off armour. It lies where it lands. `kind` says
   * what it is drawn as (SHAFT_ARROW, SHAFT_JAVELIN or SHAFT_BENT).
   */
  drop(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    vx: number,
    vy: number,
    vz: number,
    now: number,
    born = now,
    kind = SHAFT_ARROW,
  ): void {
    const i = this.allocLoose(kind);
    this.startFall(i, x, y, z, dx, dy, dz, vx, vy, vz);
    this.born[i] = born;
  }

  /**
   * Move loose arrows: shield arrows follow their soldier, falling ones tumble and land.
   * `only` limits the pass to one slot (used right after sticking).
   */
  update(dt: number, now: number, alpha: number, only = -1): void {
    const from = only >= 0 ? only : 0;
    const to = only >= 0 ? only + 1 : LOOSE_ALL;
    for (let i = from; i < to; i++) {
      const state = this.lState[i]!;
      if (state === LOOSE_SHIELD) this.followShield(i, now, alpha);
      else if (state === LOOSE_FALLING && dt > 0) this.fall(i, dt, now);
    }
  }

  /**
   * Write in-flight and loose arrows, maintain the stuck ring, and upload. `mask` (per projectile index,
   * 0 = hidden by the fog of war) and `fog` (arrows in the shields of squads the viewer cannot see) are optional.
   */
  write(
    projectiles: readonly Projectile[], alpha: number, now: number, visible: boolean,
    mask: Uint8Array | null = null, fog: FogFilter | null = null, trails?: StreakLayer, eye?: THREE.Vector3,
  ): void {
    this.stuck.update(now);
    this.jStuck.update(now);
    this.bentStuck.update(now);

    const flight = this.flight;
    flight.ensure(projectiles.length + this.looseLive);
    this.jFlight.ensure(projectiles.length + this.looseLive);
    const m = flight.matrices;
    const jm = this.jFlight.matrices;
    const bm = this.bentFlight.matrices;
    let n = 0;
    let nj = 0;
    let nb = 0;
    if (visible) {
      for (let p = 0; p < projectiles.length; p++) {
        const pr = projectiles[p]!;
        if (pr.kind !== 'arrow' || (mask !== null && mask[p] === 0)) continue;
        const sx = pr.x - pr.px;
        const sy = pr.y - pr.py;
        const sz = pr.z - pr.pz;
        // Direction: blend last tick's velocity (estimated) into this tick's, so the arc turns smoothly.
        let dx = pr.vx;
        let dy = pr.vy;
        let dz = pr.vz;
        if (sx * sx + sy * sy + sz * sz > 1e-6) {
          const ex = (2 * sx) / SIM_DT - pr.vx;
          const ey = (2 * sy) / SIM_DT - pr.vy;
          const ez = (2 * sz) / SIM_DT - pr.vz;
          if (ex * pr.vx + ey * pr.vy + ez * pr.vz > 0) {
            dx = ex + (pr.vx - ex) * alpha;
            dy = ey + (pr.vy - ey) * alpha;
            dz = ez + (pr.vz - ez) * alpha;
          }
        }
        const fromSlit = structureArrowPose(pr, alpha, arrowPose);
        if (fromSlit) { dx = arrowPose.vx; dy = arrowPose.vy; dz = arrowPose.vz; }
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (l < 1e-6) continue;
        // Javelins and pila (round 10b) fly as javelins.
        const jav = pr.javelin === true;
        const x = fromSlit ? arrowPose.x : pr.px + sx * alpha;
        const y = fromSlit ? arrowPose.y : pr.py + sy * alpha;
        const z = fromSlit ? arrowPose.z : pr.pz + sz * alpha;
        const scale = pr.building >= 0 && trails && eye
          ? shaftWake(trails, pr, alpha, Math.hypot(x - eye.x, y - eye.y, z - eye.z), x, y, z, dx, dy, dz, l)
          : 1;
        writeAxisMatrix(jav ? jm : m, (jav ? nj++ : n++) * 16, dx / l, dy / l, dz / l, scale, scale, scale, x, y, z);
      }
      for (let i = 0; i < LOOSE_ALL; i++) {
        if (this.lState[i] === LOOSE_FREE || this.wy[i]! < -1e3) continue;
        if (fog !== null && this.lState[i] === LOOSE_SHIELD && !fog.squadId(this.lSquad[i]!)) continue;
        const kind = this.lKind[i]!;
        const out = kind === SHAFT_ARROW ? m : kind === SHAFT_JAVELIN ? jm : bm;
        const k = kind === SHAFT_ARROW ? n++ : kind === SHAFT_JAVELIN ? nj++ : nb++;
        writeAxisMatrix(out, k * 16, this.wdx[i]!, this.wdy[i]!, this.wdz[i]!, 1, 1, 1, this.wx[i]!, this.wy[i]!, this.wz[i]!);
      }
    }
    flight.commit(n);
    this.jFlight.commit(nj);
    this.bentFlight.commit(nb);

    this.stuck.commit(visible);
    this.jStuck.commit(visible);
    this.bentStuck.commit(visible);
  }

  clear(): void {
    this.lState.fill(LOOSE_FREE);
    this.looseLive = 0;
    this.stuck.clear();
    this.jStuck.clear();
    this.bentStuck.clear();
  }

  dispose(): void {
    this.flight.dispose();
    this.jFlight.dispose();
    this.bentFlight.dispose();
    this.stuck.dispose();
    this.jStuck.dispose();
    this.bentStuck.dispose();
    this.geometry.dispose();
    this.jGeometry.dispose();
    this.material.dispose();
    this.bentMaterial.dispose();
  }

  // ---- Loose arrows ----

  /** A free loose slot in the pool for `kind` (arrows or javelins); when full, the oldest one goes. */
  private allocLoose(kind: number): number {
    const jav = kind !== SHAFT_ARROW;
    const lo = jav ? LOOSE_CAP : 0;
    const cap = jav ? JAV_LOOSE_CAP : LOOSE_CAP;
    const next = jav ? this.jLooseNext : this.looseNext;
    let slot = -1;
    for (let k = 0; k < cap; k++) {
      const i = lo + ((next - lo + k) % cap);
      if (this.lState[i] === LOOSE_FREE) {
        if (jav) this.jLooseNext = lo + ((i - lo + 1) % cap);
        else this.looseNext = (i + 1) % cap;
        this.looseLive++;
        slot = i;
        break;
      }
    }
    if (slot < 0) {
      slot = lo;
      for (let i = lo + 1; i < lo + cap; i++) if (this.born[i]! < this.born[slot]!) slot = i;
    }
    this.lKind[slot] = kind;
    return slot;
  }

  private freeLoose(i: number): void {
    this.lState[i] = LOOSE_FREE;
    this.looseLive--;
  }

  /** The ring a shaft of `kind` lies in. */
  private ringOf(kind: number): StuckRing {
    return kind === SHAFT_ARROW ? this.stuck : kind === SHAFT_JAVELIN ? this.jStuck : this.bentStuck;
  }

  private followShield(i: number, now: number, alpha: number): void {
    const sq = this.world.getSquad(this.lSquad[i]!);
    const so = sq?.soldiers[this.lIndex[i]!];
    // A bent pilum stays while the sim says his shield is stripped; anything else SHIELD_LIFE seconds.
    const ok =
      sq !== undefined &&
      so !== undefined &&
      so.id === this.lSoldier[i] &&
      so.alive &&
      so.action !== 'knockdown' &&
      (this.lKind[i] === SHAFT_BENT ? this.world.time < shieldStripUntil(sq, so) : now - this.born[i]! < SHIELD_LIFE);
    if (!ok) {
      // Fall away from where it was last drawn (or drop it if it was never placed).
      if (this.wy[i]! < -1e3) {
        this.freeLoose(i);
        return;
      }
      const r = this.rng;
      this.startFall(
        i,
        this.wx[i]!,
        this.wy[i]!,
        this.wz[i]!,
        this.wdx[i]!,
        this.wdy[i]!,
        this.wdz[i]!,
        (r.next() - 0.5) * 1.2,
        0.6 + r.next() * 0.8,
        (r.next() - 0.5) * 1.2,
      );
      return;
    }
    const x = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
    const z = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
    const f = lerpAngle(so.prevFacing, so.facing, alpha);
    const s = Math.sin(f);
    const c = Math.cos(f);
    // Local +x is (cos f, -sin f); forward is (sin f, cos f).
    const ox = this.lx[i]!;
    const oz = this.lz[i]!;
    this.wx[i] = x + ox * c + oz * s;
    this.wz[i] = z - ox * s + oz * c;
    this.wy[i] = this.world.surfaceY(x, z) + this.ly[i]!;
    const dx = this.ldx[i]!;
    const dz = this.ldz[i]!;
    this.wdx[i] = dx * c + dz * s;
    this.wdz[i] = -dx * s + dz * c;
    this.wdy[i] = this.ldy[i]!;
  }

  private startFall(
    i: number,
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    vx: number,
    vy: number,
    vz: number,
  ): void {
    this.lState[i] = LOOSE_FALLING;
    // Callers may pass any direction (a glance throws a rough one): the matrix needs a unit vector.
    const dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dl > 1e-6) {
      dx /= dl;
      dy /= dl;
      dz /= dl;
    } else {
      dx = 0;
      dy = -1;
      dz = 0;
    }
    this.wx[i] = x;
    this.wy[i] = y;
    this.wz[i] = z;
    this.wdx[i] = dx;
    this.wdy[i] = dy;
    this.wdz[i] = dz;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    // Tumble about a level axis across the shaft.
    let ax = dz;
    let az = -dx;
    const l = Math.sqrt(ax * ax + az * az);
    if (l < 1e-3) {
      ax = 1;
      az = 0;
    } else {
      ax /= l;
      az /= l;
    }
    this.ax[i] = ax;
    this.az[i] = az;
    this.spin[i] = (4 + this.rng.next() * 6) * (this.rng.next() < 0.5 ? -1 : 1);
    this.gy[i] = this.world.surfaceY(x, z);
  }

  private fall(i: number, dt: number, now: number): void {
    const vy = this.vy[i]! - GRAVITY * dt;
    this.vy[i] = vy;
    let x = this.wx[i]! + this.vx[i]! * dt;
    let y = this.wy[i]! + vy * dt;
    let z = this.wz[i]! + this.vz[i]! * dt;
    // Rotate the direction about the level axis (ax, 0, az) (Rodrigues).
    const a = this.spin[i]! * dt;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const ax = this.ax[i]!;
    const az = this.az[i]!;
    let dx = this.wdx[i]!;
    let dy = this.wdy[i]!;
    let dz = this.wdz[i]!;
    const dot = ax * dx + az * dz;
    // axis x d = (ay*dz - az*dy, az*dx - ax*dz, ax*dy - ay*dx) with ay = 0.
    const cx = -az * dy;
    const cy = az * dx - ax * dz;
    const cz = ax * dy;
    dx = dx * c + cx * s + ax * dot * (1 - c);
    dy = dy * c + cy * s;
    dz = dz * c + cz * s + az * dot * (1 - c);
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    // Lowest end of the shaft: the tip or the nock.
    const kind = this.lKind[i]!;
    const len = kind === SHAFT_ARROW ? ARROW_LEN : JAVELIN_LEN;
    const low = Math.min(y, y - dy * len);
    const gy = this.gy[i]!;
    if (low <= gy + 0.02) {
      // Land: lie flat around the shaft's middle.
      const mx = x - dx * len * 0.5;
      const mz = z - dz * len * 0.5;
      let hx = dx;
      let hz = dz;
      const h = Math.sqrt(hx * hx + hz * hz);
      if (h < 1e-3) {
        hx = az;
        hz = -ax;
      } else {
        hx /= h;
        hz /= h;
      }
      x = mx + hx * len * 0.5;
      z = mz + hz * len * 0.5;
      y = this.world.surfaceY(mx, mz) + 0.014;
      // A bent pilum lies on its side, the bend flat on the ground.
      this.ringOf(kind).insert(x, y, z, hx, 0, hz, Math.max(now + 8, this.born[i]! + STUCK_LIFE), kind === SHAFT_BENT);
      this.freeLoose(i);
      return;
    }
    this.wx[i] = x;
    this.wy[i] = y;
    this.wz[i] = z;
    this.wdx[i] = dx;
    this.wdy[i] = dy;
    this.wdz[i] = dz;
  }
}

/** Stuck shafts of one mesh: a ring, oldest replaced first; matrices change only on insert and expiry. */
class StuckRing {
  private readonly inst: Instances;
  private readonly base: Float32Array;
  private readonly end: Float32Array;
  private head = 0;
  private used = 0;
  private dirtyMin: number;
  private dirtyMax = -1;

  constructor(
    scene: THREE.Scene,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    private readonly cap: number,
  ) {
    this.inst = new Instances(scene, geometry, material, cap, false);
    this.base = new Float32Array(cap * 12);
    this.end = new Float32Array(cap);
    this.dirtyMin = cap;
  }

  get count(): number {
    let n = 0;
    for (let i = 0; i < this.used; i++) if (this.end[i]! > 0) n++;
    return n;
  }

  /**
   * A shaft with its tip at (tx, ty, tz) along the unit vector (dx, dy, dz), gone at `end`. `roll` turns
   * it a quarter about its own axis (a bent pilum lying on its side).
   */
  insert(tx: number, ty: number, tz: number, dx: number, dy: number, dz: number, end: number, roll = false): void {
    const i = this.head;
    this.head = (i + 1) % this.cap;
    if (i + 1 > this.used) this.used = i + 1;
    const m = this.inst.matrices;
    const o = i * 16;
    writeAxisMatrix(m, o, dx, dy, dz, 1, 1, 1, tx, ty, tz);
    if (roll) {
      // x takes y and y takes -x: a quarter turn about the shaft.
      for (let k = 0; k < 3; k++) {
        const x = m[o + k]!;
        m[o + k] = m[o + 4 + k]!;
        m[o + 4 + k] = -x;
      }
    }
    const b = this.base;
    const q = i * 12;
    b[q] = m[o]!;
    b[q + 1] = m[o + 1]!;
    b[q + 2] = m[o + 2]!;
    b[q + 3] = m[o + 4]!;
    b[q + 4] = m[o + 5]!;
    b[q + 5] = m[o + 6]!;
    b[q + 6] = dx;
    b[q + 7] = dy;
    b[q + 8] = dz;
    b[q + 9] = tx;
    b[q + 10] = ty;
    b[q + 11] = tz;
    this.end[i] = end;
    this.markDirty(i);
  }

  /** Sink shafts near the end of their life and clear expired ones. */
  update(now: number): void {
    const m = this.inst.matrices;
    const b = this.base;
    for (let i = 0; i < this.used; i++) {
      const end = this.end[i]!;
      if (end <= 0) continue;
      const left = end - now;
      if (left > SINK) continue;
      const o = i * 16;
      if (left <= 0) {
        this.end[i] = 0;
        writeZeroMatrix(m, o);
      } else {
        // Shrink toward the tip: it slides into the ground.
        const k = left / SINK;
        const q = i * 12;
        m[o] = b[q]! * k;
        m[o + 1] = b[q + 1]! * k;
        m[o + 2] = b[q + 2]! * k;
        m[o + 4] = b[q + 3]! * k;
        m[o + 5] = b[q + 4]! * k;
        m[o + 6] = b[q + 5]! * k;
        m[o + 8] = b[q + 6]! * k;
        m[o + 9] = b[q + 7]! * k;
        m[o + 10] = b[q + 8]! * k;
      }
      this.markDirty(i);
    }
  }

  /** Draw the ring and upload what changed since the last commit. */
  commit(visible: boolean): void {
    this.inst.commitRange(this.used, this.dirtyMin, this.dirtyMax + 1);
    this.dirtyMin = this.cap;
    this.dirtyMax = -1;
    if (!visible) this.inst.hide();
  }

  clear(): void {
    const m = this.inst.matrices;
    for (let i = 0; i < this.used; i++) {
      this.end[i] = 0;
      writeZeroMatrix(m, i * 16);
    }
    this.markDirty(0);
    this.markDirty(Math.max(0, this.used - 1));
  }

  dispose(): void {
    this.inst.dispose();
  }

  private markDirty(i: number): void {
    if (i < this.dirtyMin) this.dirtyMin = i;
    if (i > this.dirtyMax) this.dirtyMax = i;
  }
}
