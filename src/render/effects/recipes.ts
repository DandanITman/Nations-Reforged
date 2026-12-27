// Compound effects: what a musket shot, a cannon shot, a skip of round shot or a charge looks like,
// built from puffs, flashes, sparks and debris. Colours are linear (shaders tone map them).

import { clamp } from '../../core/math';
import type { Rng } from '../../core/rng';
import { RANGED } from '../../data/weapons';
import { bridgeAt, terrainAt } from '../../sim/map/heightfield';
import { TerrainKind } from '../../sim/map/types';
import type { World } from '../../sim/World';
import { FRAME_DOT, FRAME_FLASH } from './atlas';
import type { Debris, DebrisKind } from './Debris';
import type { PuffKind, Puffs } from './Puffs';
import type { Sparks } from './Sparks';

/** A puff kind from the defaults plus overrides. */
export const puff = (o: Partial<PuffKind>): PuffKind => ({
  life: 3,
  lifeJitter: 0.25,
  size0: 0.5,
  size1: 2,
  alpha: 0.5,
  r: 0.8,
  g: 0.8,
  b: 0.8,
  drag: 2,
  lift: 0.1,
  wind: 0.7,
  fadeIn: 0.04,
  fadePow: 1.4,
  frame: -1,
  spin: 0.35,
  big: false,
  ...o,
});

// Smoke: grey-white powder smoke that billows out, rises a little and drifts on the breeze.
const MUSKET_SMOKE = puff({ life: 6.5, size0: 0.55, size1: 3.4, alpha: 0.62, r: 0.86, g: 0.86, b: 0.84, drag: 2.2, lift: 0.12, wind: 0.8, fadePow: 1.25 });
/**
 * Play-test round 9: the thick white-grey bank a musket leaves hanging in front of the line. Big puffs
 * that grow slowly, linger for many seconds and drift off on the wind; a volley's overlap into one
 * cloud (Napoleon: Total War). Kept faintly in strategic zoom like cannon smoke.
 */
const MUSKET_BANK = puff({ life: 9, lifeJitter: 0.25, size0: 1.1, size1: 5.2, alpha: 0.4, r: 0.88, g: 0.88, b: 0.86, drag: 1.5, lift: 0.06, wind: 0.75, fadeIn: 0.06, fadePow: 1.1, spin: 0.12, big: true });
const CANNON_SMOKE = puff({ life: 6.8, lifeJitter: 0.15, size0: 1.4, size1: 6.8, alpha: 0.6, r: 0.8, g: 0.8, b: 0.78, drag: 1.4, lift: 0.16, wind: 0.9, fadeIn: 0.03, fadePow: 1.15, spin: 0.22, big: true });
// A big cloud that hangs over a gun long after the shot and drifts off on the wind (play-test round 8).
const HANG_SMOKE = puff({ life: 15, lifeJitter: 0.2, size0: 3, size1: 10, alpha: 0.34, r: 0.82, g: 0.82, b: 0.8, drag: 1.1, lift: 0.07, wind: 1.1, fadeIn: 0.08, fadePow: 1.05, spin: 0.08, big: true });
// Dust and dirt: earth colours, heavier, settle sooner.
const BLAST_DUST = puff({ life: 3.5, size0: 0.8, size1: 4, alpha: 0.45, r: 0.46, g: 0.39, b: 0.28, drag: 2.4, lift: 0.04, wind: 0.6, fadePow: 1.5, big: true });
const DIRT_DUST = puff({ life: 3, size0: 0.6, size1: 3.2, alpha: 0.62, r: 0.33, g: 0.26, b: 0.18, drag: 2.2, lift: -0.35, wind: 0.5, fadePow: 1.6 });
/** The muzzle blast's shock: a ring of dust racing out low over the ground round the gun. */
const SHOCK_DUST = puff({ life: 2.6, lifeJitter: 0.2, size0: 0.6, size1: 3, alpha: 0.42, r: 0.5, g: 0.43, b: 0.32, drag: 3.2, lift: 0.02, wind: 0.5, fadeIn: 0.02, fadePow: 1.6 });
const KICK_DUST = puff({ life: 1.3, size0: 0.15, size1: 0.85, alpha: 0.5, r: 0.4, g: 0.33, b: 0.24, drag: 3, lift: 0, wind: 0.4, fadePow: 1.8 });
const CONE_DUST = puff({ life: 2.6, size0: 0.4, size1: 2.4, alpha: 0.5, r: 0.42, g: 0.35, b: 0.25, drag: 2.6, lift: 0.02, wind: 0.5, fadePow: 1.6 });
const CHARGE_DUST = puff({ life: 4, size0: 0.9, size1: 3.4, alpha: 0.38, r: 0.5, g: 0.43, b: 0.32, drag: 1.6, lift: 0.14, wind: 0.7, fadeIn: 0.12, fadePow: 1.4 });
const CAV_DUST = { ...CHARGE_DUST, life: 5, size1: 4.4, alpha: 0.46, big: true };
const BODY_DUST = puff({ life: 1.6, size0: 0.3, size1: 1.4, alpha: 0.4, r: 0.45, g: 0.39, b: 0.3, drag: 2.5, lift: 0.05, fadePow: 1.7 });
// Water.
const SPRAY = puff({ life: 0.85, size0: 0.16, size1: 0.5, alpha: 0.7, r: 0.78, g: 0.84, b: 0.9, drag: 0.3, lift: -9.8, wind: 0, fadeIn: 0, fadePow: 1.1, frame: FRAME_DOT, spin: 0 });
const MIST = puff({ life: 1.8, size0: 0.6, size1: 2.6, alpha: 0.38, r: 0.82, g: 0.87, b: 0.92, drag: 2, lift: 0.08, wind: 0.6, fadePow: 1.6 });

// Flashes (additive layer): bright and gone in a few frames.
const MUSKET_FLASH = puff({ life: 0.09, lifeJitter: 0.2, size0: 1.15, size1: 1.4, alpha: 1, r: 3.4, g: 2.4, b: 1.1, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.6, frame: FRAME_FLASH, spin: 0 });
/** The soft orange light round a musket's flash (play-test round 9: a volley lights up the line). */
const MUSKET_GLOW = puff({ life: 0.18, lifeJitter: 0.15, size0: 1.8, size1: 2.6, alpha: 0.4, r: 1.7, g: 0.95, b: 0.35, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 2, frame: FRAME_DOT, spin: 0 });
const CANNON_FLASH = { ...MUSKET_FLASH, life: 0.12, size0: 3.6, size1: 4.6 };
const CANNON_GLOW = puff({ life: 0.4, lifeJitter: 0.1, size0: 5, size1: 7.5, alpha: 0.45, r: 1.7, g: 0.95, b: 0.35, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 2, frame: FRAME_DOT, spin: 0 });
/** Round 18 (combat): a blow that bites. A short pale flash at the chest and dust knocked out of the man, away from the blow (no gore). */
const HIT_FLASH = puff({ life: 0.11, lifeJitter: 0.2, size0: 0.5, size1: 0.95, alpha: 0.85, r: 2.6, g: 2.3, b: 1.7, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.5, frame: FRAME_FLASH, spin: 0 });
const HIT_DUST = puff({ life: 0.8, lifeJitter: 0.25, size0: 0.3, size1: 1.15, alpha: 0.6, r: 0.62, g: 0.55, b: 0.43, drag: 3.2, lift: 0.05, wind: 0.3, fadePow: 1.6 });
/** Dust that bursts from the ground where two lines crash together. */
const CLASH_DUST = puff({ life: 1.7, lifeJitter: 0.25, size0: 0.8, size1: 2.8, alpha: 0.72, r: 0.6, g: 0.52, b: 0.39, drag: 2.6, lift: 0.08, wind: 0.5, fadeIn: 0.03, fadePow: 1.5 });
const SPARK_FLASH = puff({ life: 0.06, lifeJitter: 0.2, size0: 0.28, size1: 0.34, alpha: 1, r: 3, g: 2.6, b: 1.8, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.5, frame: FRAME_DOT, spin: 0 });

const SPLINTER: DebrisKind = { sx: 0.013, sy: 0.013, sz: 0.11, sizeJitter: 0.4, life: 3, r: 0.6, g: 0.42, b: 0.24, shade: 0.2, spin: 14 };
const CLOD: DebrisKind = { sx: 0.09, sy: 0.07, sz: 0.09, sizeJitter: 0.45, life: 3.5, r: 0.16, g: 0.11, b: 0.07, shade: 0.3, spin: 8 };
const PEBBLE: DebrisKind = { ...CLOD, sx: 0.04, sy: 0.035, sz: 0.04, life: 2 };

const CANISTER_RANGE = RANGED.cannon.canisterRange;
/** Canister cone half angle (TECH 15.3: a 20 degree cone). */
const CANISTER_HALF = (10 * Math.PI) / 180;
/** Canister balls cross the cone at about this speed (m/s): far dust kicks up a moment later. */
const CANISTER_SPEED = 420;
/** Musket muzzle distance in front of the shooter, and a gun's muzzle-to-trail length (m). */
const MUSKET_REACH = 0.85;
/** Bank puffs per musket shot: a 6-man volley leaves a dozen big puffs hanging along the line. */
const MUSKET_BANK_PUFFS = 2;
const GUN_LENGTH = 1.6;

export class Recipes {
  constructor(
    private readonly world: World,
    private readonly smoke: Puffs,
    private readonly glow: Puffs,
    private readonly sparks: Sparks,
    private readonly debris: Debris,
    private readonly rng: Rng,
  ) {}

  /** True over open water (no bridge deck). */
  isWater(x: number, z: number): boolean {
    const map = this.world.map;
    const k = terrainAt(map, x, z);
    return (k === TerrainKind.Shallow || k === TerrainKind.Deep) && bridgeAt(map, x, z) === null;
  }

  /** Water surface or ground height at (x, z). */
  surface(x: number, z: number): number {
    const gy = this.world.surfaceY(x, z);
    return this.isWater(x, z) ? Math.max(gy, this.world.map.waterLevel) : gy;
  }

  /**
   * Muzzle flash and a puff of powder smoke from a musket held by a man at (x, y, z), firing along
   * (dx, dz). `bank` (men in the field, play-test round 9) also leaves MUSKET_BANK smoke hanging a few
   * metres in front of him, so a volley leaves a smoke bank before the line.
   */
  musketShot(x: number, y: number, z: number, dx: number, dz: number, bank = false): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    const mx = x + dx * MUSKET_REACH;
    const mz = z + dz * MUSKET_REACH;
    this.glow.emit(MUSKET_FLASH, mx + dx * 0.25, y, mz + dz * 0.25, 0, 0, 0, -1e9);
    this.glow.emit(MUSKET_GLOW, mx + dx * 0.4, y, mz + dz * 0.4, 0, 0, 0, -1e9);
    if (bank) {
      for (let k = 0; k < MUSKET_BANK_PUFFS; k++) {
        const f = 1.2 + k * 1.6 + rng.next() * 1.2;
        const side = (rng.next() - 0.5) * 1.4;
        this.smoke.emit(
          MUSKET_BANK,
          mx + dx * f - dz * side,
          y - 0.25 + rng.next() * 0.4,
          mz + dz * f + dx * side,
          dx * (0.9 + rng.next() * 0.8),
          0.1 + rng.next() * 0.15,
          dz * (0.9 + rng.next() * 0.8),
          gy,
          0.85 + 0.3 * rng.next(),
          0.04 + k * 0.06,
        );
      }
    }
    for (let k = 0; k < 3; k++) {
      const sp = 1.8 + k * 1.7 + rng.next() * 1.4;
      this.smoke.emit(
        MUSKET_SMOKE,
        mx + dx * k * 0.25,
        y + (rng.next() - 0.3) * 0.12,
        mz + dz * k * 0.25,
        dx * sp + (rng.next() - 0.5) * 0.8,
        0.15 + rng.next() * 0.35,
        dz * sp + (rng.next() - 0.5) * 0.8,
        gy,
        0.75 + k * 0.18,
      );
    }
    // A wisp from the lock, at the shooter's shoulder.
    this.smoke.emit(MUSKET_SMOKE, x + dx * 0.2, y + 0.08, z + dz * 0.2, (rng.next() - 0.5) * 0.4, 0.35, (rng.next() - 0.5) * 0.4, gy, 0.45);
  }

  /**
   * Big flash and a rolling cloud of smoke from a cannon muzzle at (x, y, z) firing along (dx, dz); a
   * cloud that hangs over the gun and drifts, and (from a gun on the ground) a ring of dust thrown out
   * by the blast. `big` (a bombard) makes it all larger.
   */
  cannonShot(x: number, y: number, z: number, dx: number, dz: number, big = false): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(CANNON_FLASH, x + dx * 0.9, y, z + dz * 0.9, 0, 0, 0, -1e9);
    this.glow.emit(CANNON_GLOW, x + dx * 1.6, y + 0.3, z + dz * 1.6, 0, 0, 0, -1e9);
    for (let k = 0; k < 14; k++) {
      const a = (rng.next() - 0.5) * 0.75;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const ex = dx * c - dz * s;
      const ez = dx * s + dz * c;
      const sp = 3 + rng.next() * rng.next() * 16;
      this.smoke.emit(
        CANNON_SMOKE,
        x + ex * rng.next() * 1.5,
        y + (rng.next() - 0.3) * 0.5,
        z + ez * rng.next() * 1.5,
        ex * sp,
        0.4 + rng.next() * 2.2,
        ez * sp,
        gy,
        0.65 + rng.next() * 0.6,
      );
    }
    // Smoke rolling back over the gun and crew.
    for (let k = 0; k < 4; k++) {
      this.smoke.emit(
        CANNON_SMOKE,
        x - dx * GUN_LENGTH + (rng.next() - 0.5) * 1.6,
        y + 0.2,
        z - dz * GUN_LENGTH + (rng.next() - 0.5) * 1.6,
        -dx * (0.8 + rng.next()) + (rng.next() - 0.5),
        0.5 + rng.next() * 0.5,
        -dz * (0.8 + rng.next()) + (rng.next() - 0.5),
        gy,
        0.55,
      );
    }
    // The cloud that hangs on, a little in front of the gun, and drifts away on the wind.
    const hang = big ? 1.35 : 1;
    for (let k = 0; k < 3; k++) {
      const f = 1.5 + k * 2.2 + rng.next();
      this.smoke.emit(
        HANG_SMOKE,
        x + dx * f + (rng.next() - 0.5) * 1.2,
        y + 0.4 + rng.next() * 0.6,
        z + dz * f + (rng.next() - 0.5) * 1.2,
        dx * (0.6 + rng.next() * 0.6),
        0.15 + rng.next() * 0.2,
        dz * (0.6 + rng.next() * 0.6),
        gy,
        hang * (0.8 + 0.3 * rng.next()),
        0.1 + k * 0.08,
      );
    }
    // The shock of the blast: dust racing out low over the ground all round the muzzle.
    if (y - gy < 3) {
      const n = big ? 18 : 14;
      for (let k = 0; k < n; k++) {
        const a = ((k + rng.next() * 0.7) / n) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        // Strongest ahead of the muzzle.
        const fwd = Math.max(0, ca * dx + sa * dz);
        const sp = (5 + rng.next() * 3 + 5 * fwd) * (big ? 1.25 : 1);
        this.smoke.emit(SHOCK_DUST, x + dx * 0.8 + ca * 0.6, gy + 0.25, z + dz * 0.8 + sa * 0.6, ca * sp, 0.15 + rng.next() * 0.3, sa * sp, gy, big ? 1.2 : 1);
      }
    }
    // The blast lifts dust off the ground in front of the muzzle.
    for (let k = 0; k < 8; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 2.5 + rng.next() * 4;
      this.smoke.emit(
        BLAST_DUST,
        x + dx * 2 + Math.cos(a) * 0.8,
        gy + 0.3,
        z + dz * 2 + Math.sin(a) * 0.8,
        Math.cos(a) * sp + dx * 3,
        0.3 + rng.next() * 0.6,
        Math.sin(a) * sp + dz * 3,
        gy,
      );
    }
  }

  /** Canister: a cone of dust and grit kicked up along facing `dir` from (x, z). */
  canisterCone(x: number, z: number, dir: number): void {
    const rng = this.rng;
    const fx = Math.sin(dir);
    const fz = Math.cos(dir);
    for (let k = 0; k < 28; k++) {
      const r = 4 + Math.pow(rng.next(), 0.75) * CANISTER_RANGE * 0.85;
      const a = (rng.next() * 2 - 1) * CANISTER_HALF;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const ex = fx * c - fz * s;
      const ez = fx * s + fz * c;
      const px = x + ex * r;
      const pz = z + ez * r;
      if (this.isWater(px, pz)) continue;
      const gy = this.world.surfaceY(px, pz);
      const delay = r / CANISTER_SPEED;
      this.smoke.emit(CONE_DUST, px, gy + 0.2, pz, ex * 2.5, 0.5 + rng.next() * 0.8, ez * 2.5, gy, 0.8 + r / 40, delay);
      if (k % 2 === 0) {
        this.debris.emit(PEBBLE, px, gy + 0.05, pz, ex * 2 + (rng.next() - 0.5) * 2, 2 + rng.next() * 3, ez * 2 + (rng.next() - 0.5) * 2, gy);
      }
    }
  }

  /**
   * Round shot hitting the ground at (x, z), travelling along (dx, dz): dirt, clods and dust (or a
   * splash). `scale` grows the dust (a far hit, play-test round 12).
   */
  dirtBurst(x: number, z: number, dx: number, dz: number, big: boolean, scale = 1): void {
    if (this.isWater(x, z)) {
      this.splash(x, z, true);
      return;
    }
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    const clods = big ? 12 : 8;
    for (let k = 0; k < clods; k++) {
      this.debris.emit(
        CLOD,
        x + (rng.next() - 0.5) * 0.5,
        gy + 0.1,
        z + (rng.next() - 0.5) * 0.5,
        dx * (1.5 + rng.next() * 4) + (rng.next() - 0.5) * 4,
        3 + rng.next() * 5,
        dz * (1.5 + rng.next() * 4) + (rng.next() - 0.5) * 4,
        gy,
      );
    }
    for (let k = 0; k < 5; k++) {
      this.smoke.emit(
        DIRT_DUST,
        x + (rng.next() - 0.5) * 0.8,
        gy + 0.3,
        z + (rng.next() - 0.5) * 0.8,
        dx * (1 + rng.next() * 3) + (rng.next() - 0.5) * 1.5,
        0.8 + rng.next() * 1.8,
        dz * (1 + rng.next() * 3) + (rng.next() - 0.5) * 1.5,
        gy,
        (big ? 1.2 : 1) * scale,
      );
    }
  }

  /** A bullet striking the ground: a small kick of dust and grit. */
  kick(x: number, z: number): void {
    if (this.isWater(x, z)) {
      this.splash(x, z, false);
      return;
    }
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    for (let k = 0; k < 2; k++) {
      this.smoke.emit(KICK_DUST, x, gy + 0.1, z, (rng.next() - 0.5) * 0.8, 0.8 + rng.next() * 0.8, (rng.next() - 0.5) * 0.8, gy);
    }
    this.debris.emit(PEBBLE, x, gy + 0.05, z, (rng.next() - 0.5) * 1.5, 2 + rng.next() * 2, (rng.next() - 0.5) * 1.5, gy);
  }

  /** Water spray (and mist for a big one). */
  splash(x: number, z: number, big: boolean): void {
    const rng = this.rng;
    const wy = this.surface(x, z);
    const n = big ? 18 : 5;
    const out = big ? 2.4 : 1;
    const up = big ? 5.5 : 2.6;
    for (let k = 0; k < n; k++) {
      this.smoke.emit(
        SPRAY,
        x,
        wy + 0.05,
        z,
        (rng.next() - 0.5) * out,
        up * (0.6 + rng.next() * 0.6),
        (rng.next() - 0.5) * out,
        wy - 0.3,
        big ? 1.6 : 1,
      );
    }
    if (big) {
      for (let k = 0; k < 3; k++) {
        this.smoke.emit(MIST, x + (rng.next() - 0.5), wy + 0.4, z + (rng.next() - 0.5), 0, 0.6, 0, wy);
      }
    }
  }

  /** Dust thrown up where a charge hits home; `force` is the charge force (infantry about 0.4, cavalry about 6). */
  chargeDust(x: number, z: number, force: number, cavalry: boolean): void {
    const rng = this.rng;
    const f = clamp(force, 0.2, 8);
    const n = Math.min(24, 5 + Math.round(f * 2.4));
    const radius = 1.2 + f * 0.6;
    const scale = 0.8 + f * 0.1;
    const kind = cavalry ? CAV_DUST : CHARGE_DUST;
    for (let k = 0; k < n; k++) {
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * radius;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = x + ca * d;
      const pz = z + sa * d;
      if (this.isWater(px, pz)) continue;
      const gy = this.world.surfaceY(px, pz);
      const sp = 0.8 + rng.next() * 1.8;
      this.smoke.emit(kind, px, gy + 0.4, pz, ca * sp, 0.3 + rng.next() * 0.5, sa * sp, gy, scale);
    }
    if (cavalry) {
      const clods = 6 + Math.round(f);
      for (let k = 0; k < clods; k++) {
        const a = rng.next() * Math.PI * 2;
        const d = rng.next() * radius;
        const px = x + Math.cos(a) * d;
        const pz = z + Math.sin(a) * d;
        const gy = this.world.surfaceY(px, pz);
        this.debris.emit(CLOD, px, gy + 0.1, pz, Math.cos(a) * 2, 2 + rng.next() * 3, Math.sin(a) * 2, gy);
      }
    }
  }

  /** Wood splinters off a shield at (x, y, z), flying mostly along (dx, dz). */
  splinters(x: number, y: number, z: number, dx: number, dz: number, count: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    for (let k = 0; k < count; k++) {
      const sp = 0.8 + rng.next() * 2;
      this.debris.emit(
        SPLINTER,
        x + (rng.next() - 0.5) * 0.2,
        y + (rng.next() - 0.5) * 0.2,
        z + (rng.next() - 0.5) * 0.2,
        dx * sp + (rng.next() - 0.5) * 1.4,
        1.2 + rng.next() * 2.4,
        dz * sp + (rng.next() - 0.5) * 1.4,
        gy,
      );
    }
  }

  /** A small spark where a blow or a shot glances off armour; (dx, dz) is the way it bounces. */
  spark(x: number, y: number, z: number, dx: number, dz: number): void {
    const rng = this.rng;
    this.glow.emit(SPARK_FLASH, x, y, z, 0, 0, 0, -1e9);
    const n = 5 + Math.floor(rng.next() * 4);
    for (let k = 0; k < n; k++) {
      const sp = 2 + rng.next() * 3.5;
      this.sparks.emit(
        x,
        y,
        z,
        dx * sp + (rng.next() - 0.5) * 3,
        0.8 + rng.next() * 2.5,
        dz * sp + (rng.next() - 0.5) * 3,
        0.12 + rng.next() * 0.2,
      );
    }
  }

  /** A blow that wounds or fells a man at (x, y, z), struck along the unit vector (dx, dz). */
  blowLanded(x: number, y: number, z: number, dx: number, dz: number, kill: boolean): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(HIT_FLASH, x, y, z, 0, 0, 0, -1e9, kill ? 1.5 : 1);
    for (let k = kill ? 4 : 2; k > 0; k--) {
      const sp = (kill ? 2 : 1.2) + rng.next() * 1.8;
      this.smoke.emit(HIT_DUST, x, y, z, dx * sp + (rng.next() - 0.5) * 1.4, 0.3 + rng.next() * 0.9, dz * sp + (rng.next() - 0.5) * 1.4, gy, kill ? 1.35 : 0.9);
    }
  }

  /** A charger's crash at (x, z), running along the unit vector (dx, dz), `delay` s from now: dust thrown on and a flash of steel. */
  clash(x: number, z: number, dx: number, dz: number, delay: number, heavy: boolean): void {
    if (this.isWater(x, z)) return;
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(HIT_FLASH, x, gy + (heavy ? 1.7 : 1.2), z, 0, 0, 0, -1e9, heavy ? 1.8 : 1.3, delay);
    for (let k = 0; k < 3; k++) {
      const side = (rng.next() - 0.5) * 3;
      const sp = 1 + rng.next() * 2;
      this.smoke.emit(CLASH_DUST, x, gy + 0.3, z, dx * sp - dz * side, 0.5 + rng.next() * 0.8, dz * sp + dx * side, gy, heavy ? 1.3 : 0.9, delay);
    }
  }

  /** Dust off a man struck by round shot, or thrown down by a charge (no gore). */
  bodyPuff(x: number, y: number, z: number, delay = 0): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    for (let k = 0; k < 2; k++) {
      this.smoke.emit(BODY_DUST, x, y, z, (rng.next() - 0.5) * 1.2, 0.4 + rng.next() * 0.6, (rng.next() - 0.5) * 1.2, gy, 1, delay);
    }
  }
}
