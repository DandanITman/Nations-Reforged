// Rolling logs and boulders from rock traps (docs/TECH.md section 23.4): the bodies of rolling.ts
// drawn as instanced logs and rocks, kicking up dust where they land and while they roll fast, and
// sinking out of sight when they roll into water.

import * as THREE from 'three';
import type { Rng } from '../../core/rng';
import type { World } from '../../sim/World';
import { Instances } from './Instances';
import { writeQuatMatrix, writeYawRollMatrix } from './math';
import type { Puffs } from './Puffs';
import { puff, type Recipes } from './recipes';
import { ROLL_BOULDER, ROLL_LOG, RollingBodies, type RollKind } from './rolling';
import { logGeometry } from './siegeMeshes';

/** Most logs and boulders rolling at once. */
export const ROLL_CAP = 24;
/** Log radius and length (m), boulder radius (m), each varied a little. */
const LOG_R = 0.24;
const LOG_LEN = 2.6;
const ROCK_R = 0.45;
/** Landings harder than this (m/s) throw dust; rolling faster than this trails it every DUST_GAP s. */
const DUST_HIT = 2.2;
const DUST_ROLL = 1.6;
const DUST_GAP = 0.16;

const ROLL_DUST = puff({ life: 2.2, size0: 0.4, size1: 2, alpha: 0.4, r: 0.46, g: 0.4, b: 0.3, drag: 2.4, lift: 0.05, wind: 0.5, fadeIn: 0.08, fadePow: 1.6 });
const LAND_DUST = puff({ life: 2.8, size0: 0.6, size1: 2.8, alpha: 0.5, r: 0.44, g: 0.37, b: 0.27, drag: 2.2, lift: 0.04, wind: 0.5, fadeIn: 0.04, fadePow: 1.5 });

export class Rollers {
  readonly bodies = new RollingBodies(ROLL_CAP);
  private readonly logs: Instances;
  private readonly rocks: Instances;
  private readonly logGeo: THREE.BufferGeometry;
  private readonly height = (x: number, z: number): number => this.world.groundY(x, z);

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly smoke: Puffs,
    private readonly recipes: Recipes,
    private readonly rng: Rng,
    rockGeo: THREE.BufferGeometry,
    material: THREE.Material,
  ) {
    this.logGeo = logGeometry();
    this.logs = new Instances(scene, this.logGeo, material, ROLL_CAP, false);
    this.rocks = new Instances(scene, rockGeo, material, ROLL_CAP, false);
  }

  /** Bodies rolling or lying now. */
  get count(): number {
    return this.bodies.count;
  }

  /** Send a log or boulder from (x, y, z) at (vx, vy, vz). */
  spawn(kind: RollKind, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const rng = this.rng;
    const j = 0.85 + 0.3 * rng.next();
    if (kind === ROLL_LOG) this.bodies.spawn(ROLL_LOG, x, y, z, vx, vy, vz, LOG_R * j, LOG_LEN * (0.85 + 0.3 * rng.next()), rng.next());
    else this.bodies.spawn(ROLL_BOULDER, x, y, z, vx, vy, vz, ROCK_R * j, 0, rng.next());
  }

  update(dt: number, emit: boolean): void {
    const b = this.bodies;
    if (b.count === 0) return;
    b.step(dt, this.height);
    const rng = this.rng;
    const water = this.world.map.waterLevel;
    for (let i = 0; i < b.count; i++) {
      if (b.isSettled(i)) continue;
      const x = b.x[i]!;
      const z = b.z[i]!;
      const r = b.r[i]!;
      if (b.y[i]! - r < water + 0.2 && this.recipes.isWater(x, z)) {
        this.recipes.splash(x, z, true);
        b.sink(i);
        continue;
      }
      if (!emit) continue;
      const gy = this.world.groundY(x, z);
      const hit = b.hit[i]!;
      if (hit > DUST_HIT) {
        const n = 2 + Math.min(4, Math.floor(hit / 2));
        for (let k = 0; k < n; k++) {
          const a = rng.next() * Math.PI * 2;
          const sp = 0.8 + rng.next() * 1.6;
          this.smoke.emit(LAND_DUST, x + Math.cos(a) * r, gy + 0.3, z + Math.sin(a) * r, Math.cos(a) * sp, 0.3 + rng.next() * 0.5, Math.sin(a) * sp, gy, 0.6 + r);
        }
      }
      const vx = b.vx[i]!;
      const vz = b.vz[i]!;
      const sp = Math.sqrt(vx * vx + vz * vz);
      if (sp > DUST_ROLL && !b.isAirborne(i)) {
        const t = b.timer[i]! - dt;
        if (t <= 0) {
          b.timer[i] = DUST_GAP;
          this.smoke.emit(ROLL_DUST, x - (vx / sp) * r, gy + 0.2, z - (vz / sp) * r, -vx * 0.15 + (rng.next() - 0.5) * 0.6, 0.3 + rng.next() * 0.3, -vz * 0.15 + (rng.next() - 0.5) * 0.6, gy, 0.6 + r);
        } else {
          b.timer[i] = t;
        }
      }
    }
  }

  write(visible: boolean): void {
    const b = this.bodies;
    if (!visible || b.count === 0) {
      this.logs.commit(0);
      this.rocks.commit(0);
      return;
    }
    const ml = this.logs.matrices;
    const mr = this.rocks.matrices;
    let nl = 0;
    let nr = 0;
    for (let i = 0; i < b.count; i++) {
      const k = b.scale(i);
      if (k <= 0) continue;
      const r = b.r[i]!;
      // Fading bodies settle into the ground as they shrink.
      const y = b.y[i]! - (1 - k) * r;
      if (b.kind[i] === ROLL_LOG) {
        writeYawRollMatrix(ml, nl * 16, b.yaw[i]!, b.spin[i]!, b.len[i]! * k, r * k, r * k, b.x[i]!, y, b.z[i]!);
        nl++;
      } else {
        writeQuatMatrix(mr, nr * 16, b.qx[i]!, b.qy[i]!, b.qz[i]!, b.qw[i]!, r * k, b.x[i]!, y, b.z[i]!);
        nr++;
      }
    }
    this.logs.commit(nl);
    this.rocks.commit(nr);
  }

  clear(): void {
    this.bodies.clear();
  }

  dispose(): void {
    this.logs.dispose();
    this.rocks.dispose();
    this.logGeo.dispose();
  }
}
