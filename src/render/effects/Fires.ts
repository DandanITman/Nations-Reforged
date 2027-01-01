// Fires and other lasting sources for sieges (docs/TECH.md section 23.4). `Emitters` keeps timed
// sources: fire patches from burst fire pots, razing fires on a destroyed capital, beacon flares on a
// signal chain and hot oil pouring from a gate. `BuildingFires` shows buildings on fire: the sim's fire
// from thrown torches (play-test round 2, sim/combat/torches.ts) or wooden structures under half
// integrity briefly flaring after damage (burning.ts burnLevel), with flames, smoke and embers sized by the
// fire and the footprint on the nearest few to the view, capped in count.
// Play-test round 12 ("make fire look more realistic"): building fires, razing fires and fire patches
// draw their flames as FlameLayer tongues (animated noise, white-yellow core to dark red tips) instead
// of round puffs, with a ground glow and a haze; buildings get a thick dark smoke column, embers and
// crackling sparks, char that the building shader shows, and a smoulder once the fire is out.
// Fixed pools, no allocations per frame.

import { smoothstep } from '../../core/math';
import type { Rng } from '../../core/rng';
import { buildingFire } from '../../sim/combat/torches';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { FRAME_DOT } from './atlas';
import type { FogFilter } from './fog';
import { burnLevel, charStep, emberRate, fireLod, fireMarksOf, fireSize, flameTongues, smokeRate, smoulderRate, smoulderTime, TONGUE_MAX } from './burning';
import { KIND_BED, KIND_GROUND, KIND_HAZE, KIND_TONGUE, type FlameSink } from './FlameLayer';
import { FIRE_STRIDE, FireSurfaces } from './fireSurface';
import { idHash } from './math';
import { Puffs, type PuffKind } from './Puffs';
import { puff } from './recipes';

/** Most timed sources at once (the one nearest its end is replaced when full). */
export const EMITTER_CAP = 64;
/** Flame layer instances the timed sources can take in one frame. */
export const EMITTER_FLAME_CAP = 96;
/** Golden angle: tongues spread over a footprint like seeds in a sunflower, from the middle out. */
const GOLDEN = 2.399963;
/** Sources farther than this from the view's ground focus age but emit nothing (m). */
const EMIT_RANGE = 340;

const SRC_NONE = 0;
const SRC_FIRE = 1;
const SRC_RAZE = 2;
const SRC_BEACON = 3;
const SRC_OIL = 4;

// Fire (additive layer): flames rise and shrink, hot cores, embers drifting up on the breeze.
export const FLAME = puff({ life: 0.6, lifeJitter: 0.3, size0: 1, size1: 0.35, alpha: 0.85, r: 2.4, g: 1.05, b: 0.28, drag: 1.2, lift: 2.6, wind: 0.35, fadeIn: 0.12, fadePow: 1.2, spin: 1.2 });
export const FLAME_CORE = puff({ life: 0.4, lifeJitter: 0.3, size0: 0.55, size1: 0.2, alpha: 0.9, r: 3, g: 2, b: 0.75, drag: 1.2, lift: 2, wind: 0.2, fadeIn: 0.1, fadePow: 1.1, frame: FRAME_DOT, spin: 0 });
export const EMBER = puff({ life: 2, lifeJitter: 0.4, size0: 0.14, size1: 0.06, alpha: 1, r: 3.2, g: 1.3, b: 0.3, drag: 0.8, lift: 1.4, wind: 0.8, fadeIn: 0.05, fadePow: 1, frame: FRAME_DOT, spin: 0 });
// Smoke (normal layer): dark, rising and leaning on the breeze; kept faintly in strategic zoom.
export const FIRE_SMOKE = puff({ life: 8, lifeJitter: 0.25, size0: 1, size1: 6, alpha: 0.42, r: 0.17, g: 0.16, b: 0.155, drag: 1, lift: 0.55, wind: 1, fadeIn: 0.08, fadePow: 1.2, spin: 0.2, big: true });
const RAZE_SMOKE: PuffKind = { ...FIRE_SMOKE, life: 11, size1: 9, alpha: 0.5 };
// Prominent beacons for objectives and powers.
export const BEACON_FLARE = puff({ life: 0.35, lifeJitter: 0.2, size0: 3.5, size1: 5, alpha: 0.55, r: 3, g: 1.9, b: 0.7, drag: 0, lift: 0, wind: 0, fadeIn: 0.2, fadePow: 1.5, frame: FRAME_DOT, spin: 0, big: true });
export const BEACON_SMOKE: PuffKind = { ...FIRE_SMOKE, life: 7, r: 0.32, g: 0.31, b: 0.3, lift: 0.8, alpha: 0.38 };
// An ordinary watch signal leaves the tower visible through a small amber pulse and a wisp of smoke.
const SIGNAL_FLARE: PuffKind = { ...BEACON_FLARE, life: 0.4, lifeJitter: 0.08, size0: 1.4, size1: 2, alpha: 0.3, r: 1.6, g: 0.3, b: 0.03, fadeIn: 0.12, fadePow: 1.35 };
const SIGNAL_SMOKE: PuffKind = { ...BEACON_SMOKE, life: 3.5, size0: 0.42, size1: 2.3, alpha: 0.23 };
// Hot oil: dark glossy drops falling in a stream (a faint highlight rides on each), steam where it lands, a dark spill.
const OIL_DROP = puff({ life: 1.7, lifeJitter: 0.1, size0: 0.28, size1: 0.2, alpha: 0.95, r: 0.045, g: 0.035, b: 0.025, drag: 0.15, lift: -9.8, wind: 0, fadeIn: 0, fadePow: 0.6, frame: FRAME_DOT, spin: 0 });
const OIL_SHINE: PuffKind = { ...OIL_DROP, size0: 0.11, size1: 0.08, alpha: 0.45, r: 0.9, g: 0.75, b: 0.5 };
export const STEAM = puff({ life: 2.4, size0: 0.4, size1: 2.6, alpha: 0.35, r: 0.86, g: 0.86, b: 0.86, drag: 1.6, lift: 0.9, wind: 0.8, fadeIn: 0.1, fadePow: 1.4 });
const OIL_SPILL = puff({ life: 4, size0: 0.5, size1: 1.9, alpha: 0.6, r: 0.05, g: 0.04, b: 0.03, drag: 3, lift: -0.2, wind: 0, fadeIn: 0.05, fadePow: 2 });

/** Emission per second at full strength: flames, cores, smoke, embers. */
const FIRE_RATE = [14, 8, 2.5, 1.5];
const RAZE_RATE = [18, 10, 4, 3];
const SIGNAL_FLARE_RATE = 4;
const SIGNAL_SMOKE_RATE = 1.5;
/** Hot oil: drops per second in the stream, steam and spill puffs per second. */
const OIL_RATE = 60;
const STEAM_RATE = 6;
const SPILL_RATE = 4;

/** Strength over a source's life: a quick rise, full, then a fade over the last 30 percent. */
export function sourceEnvelope(age: number, life: number): number {
  if (!(life > 0) || age <= 0 || age >= life) return 0;
  const rise = age < 0.3 ? age / 0.3 : 1;
  const left = (life - age) / (life * 0.3);
  return rise * (left < 1 ? left : 1);
}

export class Emitters {
  private readonly kind = new Uint8Array(EMITTER_CAP);
  private readonly x = new Float32Array(EMITTER_CAP);
  private readonly y = new Float32Array(EMITTER_CAP);
  private readonly z = new Float32Array(EMITTER_CAP);
  /** Ground height under the source (or the landing point of a pour). */
  private readonly gy = new Float32Array(EMITTER_CAP);
  private readonly r = new Float32Array(EMITTER_CAP);
  private readonly k = new Float32Array(EMITTER_CAP);
  private readonly dx = new Float32Array(EMITTER_CAP);
  private readonly dz = new Float32Array(EMITTER_CAP);
  private readonly age = new Float32Array(EMITTER_CAP);
  private readonly life = new Float32Array(EMITTER_CAP);
  private readonly a0 = new Float32Array(EMITTER_CAP);
  private readonly a1 = new Float32Array(EMITTER_CAP);
  private readonly a2 = new Float32Array(EMITTER_CAP);
  private readonly a3 = new Float32Array(EMITTER_CAP);
  /** Noise seed of each source's flame tongues (0 to 1). */
  private readonly seed = new Float32Array(EMITTER_CAP);
  private live = 0;
  private lastAdded = 0;
  private serial = 0;
  /** Set once writeFlames runs: fire patches and razing fires show tongues, not flame puffs. */
  private tongues = false;

  constructor(
    private readonly world: World,
    private readonly smoke: Puffs,
    private readonly glow: Puffs,
    private readonly rng: Rng,
  ) {}

  /** Sources running now. */
  get count(): number {
    return this.live;
  }

  /** A fire patch of `radius` m on the ground at (x, z) for `life` s, strength `k` (0 to 1). */
  fire(x: number, z: number, radius: number, life: number, k: number): void {
    const gy = this.world.surfaceY(x, z);
    this.add(SRC_FIRE, x, gy, z, gy, radius, life, k, 0, 0);
  }

  /** A big fire razing a building: flames over `radius` m at (x, z), up to `y` m high, heavy smoke. */
  raze(x: number, y: number, z: number, radius: number, life: number): void {
    const gy = this.world.surfaceY(x, z);
    this.add(SRC_RAZE, x, gy + y, z, gy, radius, life, 1, 0, 0);
  }

  /** A beacon lit at (x, y, z) (a tower top) `delay` s from now, burning `life` s. */
  beacon(x: number, y: number, z: number, life: number, delay: number): void {
    this.add(SRC_BEACON, x, y, z, this.world.surfaceY(x, z), 0.8, life, 1, 0, 0);
    this.delayLast(delay);
  }

  /** Hot oil pouring from (x, y, z) out along the unit vector (dx, dz) for `life` s. */
  oil(x: number, y: number, z: number, dx: number, dz: number, life: number): void {
    // Where the stream lands: it leaves the lip at about 0.9 m/s and falls the height.
    const g = this.world.surfaceY(x, z);
    const t = Math.sqrt((2 * Math.max(0.5, y - g)) / 9.8);
    const lx = x + dx * 0.9 * t;
    const lz = z + dz * 0.9 * t;
    this.add(SRC_OIL, x, y, z, this.world.surfaceY(lx, lz), 1, life, 1, dx, dz);
  }

  /**
   * Age every source and emit around the view focus (focusX, focusZ). With `emit` false (strategic
   * zoom) only beacons show, as their faint flare wherever they are, so a lit chain reads on the map.
   */
  update(dt: number, focusX: number, focusZ: number, emit: boolean): void {
    if (this.live === 0) return;
    const r2 = EMIT_RANGE * EMIT_RANGE;
    for (let i = 0; i < EMITTER_CAP; i++) {
      const kind = this.kind[i]!;
      if (kind === SRC_NONE) continue;
      const age = this.age[i]! + dt;
      this.age[i] = age;
      const life = this.life[i]!;
      if (age >= life) {
        this.kind[i] = SRC_NONE;
        this.live--;
        continue;
      }
      if (age <= 0) continue;
      if (emit) {
        const ox = this.x[i]! - focusX;
        const oz = this.z[i]! - focusZ;
        if (ox * ox + oz * oz > r2) continue;
      } else if (kind !== SRC_BEACON) {
        continue;
      }
      const env = sourceEnvelope(age, life) * this.k[i]!;
      if (kind === SRC_OIL) this.pour(i, dt, env);
      else if (kind === SRC_BEACON) this.signal(i, dt * env, emit);
      else this.burn(i, kind, dt, env);
    }
  }

  clear(): void {
    this.kind.fill(SRC_NONE);
    this.live = 0;
  }

  /** Hold back the source added last by `delay` s (it waits, then runs its full life). */
  private delayLast(delay: number): void {
    if (!(delay > 0)) return;
    this.age[this.lastAdded] = -delay;
  }

  private add(kind: number, x: number, y: number, z: number, gy: number, r: number, life: number, k: number, dx: number, dz: number): void {
    let i = -1;
    let soonest = Infinity;
    let soonestAt = 0;
    for (let j = 0; j < EMITTER_CAP; j++) {
      if (this.kind[j] === SRC_NONE) {
        i = j;
        break;
      }
      const left = this.life[j]! - this.age[j]!;
      if (left < soonest) {
        soonest = left;
        soonestAt = j;
      }
    }
    if (i < 0) i = soonestAt;
    else this.live++;
    this.lastAdded = i;
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.gy[i] = gy;
    this.r[i] = r;
    this.k[i] = k;
    this.dx[i] = dx;
    this.dz[i] = dz;
    this.age[i] = 0;
    this.life[i] = life;
    this.a0[i] = 0;
    this.a1[i] = 0;
    this.a2[i] = 0;
    this.a3[i] = 0;
    this.seed[i] = idHash(++this.serial, 11);
  }

  /**
   * Flame tongues and ground glows of fire patches and razing fires into `layer` (most
   * EMITTER_FLAME_CAP a frame), detail by distance from the camera at (camX, camY, camZ); none in
   * strategic zoom (strategicT at or above 0.5). From the first call on, those sources stop emitting
   * flame puffs: the tongues are their flames.
   */
  writeFlames(layer: FlameSink, camX: number, camY: number, camZ: number, strategicT: number): void {
    this.tongues = true;
    const flameK = 1 - smoothstep(0.3, 0.5, strategicT);
    if (this.live === 0 || flameK <= 0) return;
    let left = EMITTER_FLAME_CAP;
    for (let i = 0; i < EMITTER_CAP && left > 0; i++) {
      const kind = this.kind[i]!;
      if (kind !== SRC_FIRE && kind !== SRC_RAZE) continue;
      const age = this.age[i]!;
      if (age <= 0) continue;
      const env = sourceEnvelope(age, this.life[i]!) * this.k[i]!;
      if (env <= 0.01) continue;
      const x = this.x[i]!;
      const y = this.y[i]!;
      const z = this.z[i]!;
      const ox = x - camX;
      const oy = y - camY;
      const oz = z - camZ;
      const d = Math.sqrt(ox * ox + oy * oy + oz * oz);
      if (d > EMIT_RANGE + 60) continue;
      const r = this.r[i]!;
      const raze = kind === SRC_RAZE;
      const seed = this.seed[i]!;
      const max = Math.min(left - 1, raze ? 10 : 6);
      const n = Math.min(max, flameTongues(env, Math.PI * r * r, fireLod(d), max));
      const hBase = raze ? 2.8 * (0.6 + 0.6 * env) : (0.8 + 1.6 * env) * (0.6 + 0.5 * Math.min(1, r / 2));
      for (let t = 0; t < n; t++) {
        const s = seed * 977 + t;
        const rr = r * 0.9 * Math.sqrt((t + 0.5) / max);
        const a = seed * Math.PI * 2 + t * GOLDEN;
        const h = hBase * (0.7 + 0.6 * idHash(s, 50)) * (1 - 0.3 * (rr / Math.max(0.1, r)));
        const tx = x + Math.cos(a) * rr;
        const tz = z + Math.sin(a) * rr;
        // Fire patches and rubble follow the terrain at each source, even on a hillside.
        const ty = this.world.surfaceY(tx, tz) + (y - this.gy[i]!);
        layer.push(KIND_TONGUE, tx, ty, tz, h * (0.6 + 0.25 * idHash(s, 70)), h, idHash(s, 90), flameK * (0.6 + 0.3 * env));
      }
      left -= n;
      if (left <= 0) break;
      layer.push(KIND_GROUND, x, this.gy[i]! + 0.3, z, (r * 2 + (raze ? 8 : 3)) * (0.8 + 0.4 * env), 0, seed, flameK * env * (raze ? 0.45 : 0.3));
      left--;
    }
  }

  /** Fire and razing fire: flames, cores, smoke and embers at their rates. */
  private burn(i: number, kind: number, dt: number, env: number): void {
    const rates = kind === SRC_RAZE ? RAZE_RATE : FIRE_RATE;
    const rng = this.rng;
    const x = this.x[i]!;
    const y = this.y[i]!;
    const z = this.z[i]!;
    const r = this.r[i]!;
    const gy = this.gy[i]!;
    const scale = kind === SRC_FIRE ? 0.6 + 0.5 * Math.min(1, r / 2) : 1.4;
    // Tongues drawn by writeFlames are the flames of fire patches and razing fires: no flame puffs then.
    const puffs = this.tongues ? 0 : 1;
    let acc = this.a0[i]! + dt * rates[0]! * env * puffs;
    while (acc >= 1) {
      acc -= 1;
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * r;
      this.glow.emit(FLAME, x + Math.cos(a) * d, y + 0.25, z + Math.sin(a) * d, (rng.next() - 0.5) * 0.4, 0.5 + rng.next(), (rng.next() - 0.5) * 0.4, -1e9, scale * (0.7 + 0.6 * rng.next()));
    }
    this.a0[i] = acc;
    acc = this.a1[i]! + dt * rates[1]! * env * puffs;
    while (acc >= 1) {
      acc -= 1;
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * r * 0.7;
      this.glow.emit(FLAME_CORE, x + Math.cos(a) * d, y + 0.15, z + Math.sin(a) * d, 0, 0.4 + rng.next() * 0.6, 0, -1e9, scale);
    }
    this.a1[i] = acc;
    acc = this.a2[i]! + dt * rates[2]! * env;
    while (acc >= 1) {
      acc -= 1;
      const kindSmoke = kind === SRC_RAZE ? RAZE_SMOKE : FIRE_SMOKE;
      this.smoke.emit(kindSmoke, x + (rng.next() - 0.5) * r, y + 1.2, z + (rng.next() - 0.5) * r, 0, 0.8 + rng.next() * 0.8, 0, gy, 0.5 + 0.4 * scale);
    }
    this.a2[i] = acc;
    acc = this.a3[i]! + dt * rates[3]! * env;
    while (acc >= 1) {
      acc -= 1;
      this.glow.emit(EMBER, x + (rng.next() - 0.5) * r, y + 0.6, z + (rng.next() - 0.5) * r, (rng.next() - 0.5) * 1.2, 1.5 + rng.next() * 2, (rng.next() - 0.5) * 1.2, -1e9);
    }
    this.a3[i] = acc;
  }

  /** Skip missed pulses after a slow frame. Stacking additive sprites here washes out the tower. */
  private signal(i: number, elapsed: number, smoke: boolean): void {
    const pulses = this.a0[i]! + elapsed * SIGNAL_FLARE_RATE;
    if (pulses >= 1) {
      this.glow.emit(SIGNAL_FLARE, this.x[i]!, this.y[i]! + 0.45, this.z[i]!, 0, 0, 0, -1e9, 0.85 + 0.25 * this.rng.next());
    }
    this.a0[i] = pulses % 1;
    if (!smoke) return;
    const wisps = this.a1[i]! + elapsed * SIGNAL_SMOKE_RATE;
    if (wisps >= 1) {
      this.smoke.emit(SIGNAL_SMOKE, this.x[i]!, this.y[i]! + 0.7, this.z[i]!, 0, 0.8, 0, this.gy[i]!);
    }
    this.a1[i] = wisps % 1;
  }

  /** Hot oil: a stream of drops off the gate top, steam and a dark spill where it lands. */
  private pour(i: number, dt: number, env: number): void {
    const rng = this.rng;
    const x = this.x[i]!;
    const y = this.y[i]!;
    const z = this.z[i]!;
    const dx = this.dx[i]!;
    const dz = this.dz[i]!;
    const gy = this.gy[i]!;
    // Sideways across the lip.
    const sx = -dz;
    const sz = dx;
    let acc = this.a0[i]! + dt * OIL_RATE * env;
    while (acc >= 1) {
      acc -= 1;
      const s = (rng.next() - 0.5) * 0.7;
      const out = 0.75 + rng.next() * 0.35;
      const px = x + sx * s;
      const pz = z + sz * s;
      const vx = dx * out + (rng.next() - 0.5) * 0.15;
      const vz = dz * out + (rng.next() - 0.5) * 0.15;
      const vy = -0.4 - rng.next() * 0.5;
      this.smoke.emit(OIL_DROP, px, y, pz, vx, vy, vz, gy);
      this.glow.emit(OIL_SHINE, px, y + 0.04, pz, vx, vy, vz, gy);
    }
    this.a0[i] = acc;
    const t = Math.sqrt((2 * Math.max(0.5, y - gy)) / 9.8);
    const lx = x + dx * 0.9 * t;
    const lz = z + dz * 0.9 * t;
    acc = this.a1[i]! + dt * STEAM_RATE * env;
    while (acc >= 1) {
      acc -= 1;
      this.smoke.emit(STEAM, lx + (rng.next() - 0.5) * 1.6, gy + 0.3, lz + (rng.next() - 0.5) * 1.6, (rng.next() - 0.5) * 0.6, 0.6 + rng.next() * 0.6, (rng.next() - 0.5) * 0.6, gy);
    }
    this.a1[i] = acc;
    acc = this.a2[i]! + dt * SPILL_RATE * env;
    while (acc >= 1) {
      acc -= 1;
      const a = rng.next() * Math.PI * 2;
      const sp = 0.6 + rng.next() * 1.4;
      this.smoke.emit(OIL_SPILL, lx, gy + 0.15, lz, Math.cos(a) * sp, 0, Math.sin(a) * sp, gy);
    }
    this.a2[i] = acc;
  }
}


/** Most burning structures shown at once (the nearest to the view). */
export const MAX_BURNING = 12;
/** Structures burn visibly within this distance of the view's ground focus (m). */
const BURN_RANGE = 300;
/** Seconds between picks of the burning structures (integrity changes slowly). */
const BURN_REFRESH = 0.5;
/** Most smouldering ruins and put-out fires at once (the one nearest its end is replaced). */
export const SMOULDER_CAP = 24;
/** Flame layer instances one frame of building fires can take: tongues, a ground glow and a haze each, and smoulders. */
export const BUILDING_FLAME_CAP = MAX_BURNING * (TONGUE_MAX + 3) + SMOULDER_CAP;
/** Smoke puffs of the building fires' columns and smoulders (their own pool). */
export const COLUMN_CAP = 1400;
/** A building counts as repaired (its char fades) at this share of its integrity. */
const REPAIRED = 0.98;

// Building fire particles (play-test round 12): the flames themselves are FlameLayer tongues.
/**
 * A thick dark grey column: leaves the flames at about 3 m/s, keeps rising (lift over drag about 2.6 m/s)
 * to 20 to 30 m, widens from 2 to 10 m and leans on the breeze; nearly opaque at its heart, fading late
 * (columnThin makes it see-through from above).
 * Kept faintly in strategic zoom.
 */
export const BUILDING_SMOKE = puff({ life: 11, lifeJitter: 0.2, size0: 2, size1: 10, alpha: 0.92, r: 0.085, g: 0.08, b: 0.075, drag: 0.5, lift: 1.3, wind: 1, fadeIn: 0.05, fadePow: 0.8, spin: 0.2, big: true });
/**
 * Alpha factor of the smoke columns, by the sine of the camera's angle down. From the side a column is a
 * thick dark plume; from above the eye looks along it through every puff, so each must be far thinner
 * for the building and the fight under it to show.
 */
export function columnThin(down: number): number {
  return 1 - 0.87 * smoothstep(0.45, 0.75, down);
}
/** Thin pale smoke of a smouldering ruin or a put-out fire. */
export const SMOULDER_SMOKE = puff({ life: 7, lifeJitter: 0.3, size0: 0.7, size1: 4.2, alpha: 0.3, r: 0.3, g: 0.29, b: 0.28, drag: 0.8, lift: 0.9, wind: 1, fadeIn: 0.1, fadePow: 1.3, spin: 0.2, big: false });
/** Embers and sparks: tiny, hot, swept up and drifting with the wind before they wink out. */
export const BUILDING_EMBER = puff({ life: 2.2, lifeJitter: 0.45, size0: 0.15, size1: 0.045, alpha: 1, r: 3.5, g: 0.83, b: 0.13, drag: 0.55, lift: 1.6, wind: 0.9, fadeIn: 0.04, fadePow: 0.9, frame: FRAME_DOT, spin: 0 });

/**
 * Buildings on fire (torches, or timber under half integrity), the nearest MAX_BURNING to the view;
 * enemy ones only where the viewer sees them. Each shows flame tongues over its roof and footprint (more
 * as the fire grows, fewer far from the camera), a ground glow and a warm haze (writeFlames), a thick dark
 * smoke column, embers and crackling bursts of sparks (update). It also keeps the fire marks the building
 * shader reads (burning.ts fireMarksOf: char that stays until repaired, and the fire's heat), and lets a
 * fire that went out or a building that burned down smoulder with thin smoke for a while.
 */
export class BuildingFires {
  /** Burning structures shown now. */
  count = 0;
  /** Smouldering ruins and put-out fires now. */
  smoulders = 0;
  /**
   * The smoke columns and smoulders: their own pool (COLUMN_CAP), so a burning town does not crowd out
   * siege smoke. Effects.ts writes it into its smoke layer.
   */
  readonly column: Puffs;
  private readonly ids = new Int32Array(MAX_BURNING);
  private readonly level = new Float32Array(MAX_BURNING);
  /** Flame and smoke size for the footprint (burning.ts fireSize). */
  private readonly size = new Float32Array(MAX_BURNING);
  private readonly cx = new Float32Array(MAX_BURNING);
  /** Primary fire source on the roof or field (world height). */
  private readonly cy = new Float32Array(MAX_BURNING);
  private readonly cz = new Float32Array(MAX_BURNING);
  private readonly gy = new Float32Array(MAX_BURNING);
  /** Footprint and fire points (one x,y,z triple per tongue). */
  private readonly w = new Float32Array(MAX_BURNING);
  private readonly d = new Float32Array(MAX_BURNING);
  private readonly field = new Uint8Array(MAX_BURNING);
  private readonly points = new Float32Array(MAX_BURNING * FIRE_STRIDE);
  private readonly surfaces: FireSurfaces;
  /** Detail by camera distance (burning.ts fireLod), from the last writeFlames. */
  private readonly lod = new Float32Array(MAX_BURNING).fill(1);
  private readonly accSmoke = new Float32Array(MAX_BURNING);
  private readonly accEmber = new Float32Array(MAX_BURNING);
  /** Seconds to the next crackle (a burst of sparks). */
  private readonly burstT = new Float32Array(MAX_BURNING);
  private readonly dist = new Float32Array(MAX_BURNING);
  // The slots of the previous pick: a fire gone from them since may have gone out.
  private prevCount = 0;
  private readonly pIds = new Int32Array(MAX_BURNING);
  private readonly pLevel = new Float32Array(MAX_BURNING);
  private readonly pSize = new Float32Array(MAX_BURNING);
  private readonly pX = new Float32Array(MAX_BURNING);
  private readonly pZ = new Float32Array(MAX_BURNING);
  private readonly pGy = new Float32Array(MAX_BURNING);
  private readonly pTop = new Float32Array(MAX_BURNING);
  // Smoulders: id (-1 for a free slot), place, size, seconds left of the total, peak fire and emission debt.
  private readonly sId = new Int32Array(SMOULDER_CAP).fill(-1);
  private readonly sX = new Float32Array(SMOULDER_CAP);
  private readonly sY = new Float32Array(SMOULDER_CAP);
  private readonly sZ = new Float32Array(SMOULDER_CAP);
  private readonly sGy = new Float32Array(SMOULDER_CAP);
  private readonly sSize = new Float32Array(SMOULDER_CAP);
  private readonly sLeft = new Float32Array(SMOULDER_CAP);
  private readonly sTotal = new Float32Array(SMOULDER_CAP);
  private readonly sPeak = new Float32Array(SMOULDER_CAP);
  private readonly sAcc = new Float32Array(SMOULDER_CAP);
  private refreshIn = 0;
  private fireTick = -1;
  /** Seconds since the last pick (char grows by it). */
  private sincePick = 0;
  /** Drops fire marks of buildings that are gone (bound once: no allocation per pick). */
  private readonly sweep = (_v: number, id: number, map: Map<number, number>): void => {
    if (this.world.getBuilding(id) === undefined) map.delete(id);
  };

  constructor(
    private readonly world: World,
    // The siege smoke pool: building smoke now has its own (column); kept so SiegeEffects need not change.
    _smoke: Puffs,
    private readonly glow: Puffs,
    private readonly rng: Rng,
    private readonly fog: FogFilter | null = null,
  ) {
    this.column = new Puffs(COLUMN_CAP, rng);
    this.surfaces = new FireSurfaces(world);
  }

  /** Pick the burning structures nearest (focusX, focusZ) (every BURN_REFRESH s), then emit their smoke and embers. */
  update(dt: number, focusX: number, focusZ: number, emit: boolean): void {
    this.column.update(dt);
    this.refreshIn -= dt;
    this.sincePick += dt;
    // Track the few visible fires at sim speed, so a water crew's last splash cuts the
    // flames immediately. Only scan all structures on a refresh or when one goes out.
    if (this.refreshIn > 0 && this.fireTick !== this.world.tick) {
      for (let k = 0; k < this.count; k++) {
        const b = this.world.getBuilding(this.ids[k]!);
        const level = b ? burnLevel(this.world, b) : 0;
        if (level <= 0) {
          this.refreshIn = 0;
          break;
        }
        this.level[k] = level;
      }
    }
    this.fireTick = this.world.tick;
    if (this.refreshIn <= 0) {
      this.refreshIn = BURN_REFRESH;
      this.pick(focusX, focusZ, this.sincePick);
      this.sincePick = 0;
    }
    this.stepSmoulders(dt, focusX, focusZ, emit);
    if (!emit || this.count === 0) return;
    const rng = this.rng;
    for (let b = 0; b < this.count; b++) {
      const lv = this.level[b]!;
      const sz = this.size[b]!;
      const lod = this.lod[b]!;
      const nTongues = flameTongues(lv, this.w[b]! * this.d[b]!, lod, TONGUE_MAX);
      // Smoke and sparks use the same active points as the visible flames.
      let acc = this.accSmoke[b]! + dt * smokeRate(lv, sz, lod);
      while (acc >= 1) {
        acc -= 1;
        const p = b * FIRE_STRIDE + 3 * Math.floor(rng.next() * nTongues);
        this.column.emit(BUILDING_SMOKE, this.points[p]!, this.points[p + 1]! + (0.5 + lv) * sz, this.points[p + 2]!, (rng.next() - 0.5) * 0.4, 2.4 + rng.next() * 1.2, (rng.next() - 0.5) * 0.4, this.gy[b]!, (0.55 + 0.45 * lv) * sz);
      }
      this.accSmoke[b] = acc;
      acc = this.accEmber[b]! + dt * emberRate(lv, sz, lod);
      while (acc >= 1) {
        acc -= 1;
        const p = b * FIRE_STRIDE + 3 * Math.floor(rng.next() * nTongues);
        this.glow.emit(BUILDING_EMBER, this.points[p]!, this.points[p + 1]!, this.points[p + 2]!, (rng.next() - 0.5) * 1.4, 1.8 + rng.next() * 2.5, (rng.next() - 0.5) * 1.4, -1e9);
      }
      this.accEmber[b] = acc;
      // A crackle now and then: a beam gives way and throws a fountain of sparks.
      let t = this.burstT[b]! - dt;
      if (t <= 0) {
        t = (0.8 + 3 * rng.next()) / (0.3 + lv);
        const p = b * FIRE_STRIDE + 3 * Math.floor(rng.next() * nTongues);
        const n = Math.round((3 + 6 * lv) * (0.5 + 0.5 * lod));
        for (let k = 0; k < n; k++) {
          this.glow.emit(BUILDING_EMBER, this.points[p]!, this.points[p + 1]!, this.points[p + 2]!, (rng.next() - 0.5) * 3, 3 + rng.next() * 4, (rng.next() - 0.5) * 3, -1e9, 0.8 + 0.8 * rng.next());
        }
      }
      this.burstT[b] = t;
    }
  }

  /**
   * Flame tongues, ground glows and hazes of the shown fires and smoulders into `layer`, detail by the
   * distance from the camera at (camX, camY, camZ). Tongues fade out into strategic zoom (strategicT 0.3
   * to 0.5); a faint haze stays so a burning town still shows on the map.
   */
  writeFlames(layer: FlameSink, camX: number, camY: number, camZ: number, strategicT: number): void {
    const fade = smoothstep(0.3, 0.5, strategicT);
    const flameK = 1 - fade;
    const hazeK = 1 - 0.75 * fade;
    for (let b = 0; b < this.count; b++) {
      const id = this.ids[b]!;
      const lv = this.level[b]!;
      const sz = this.size[b]!;
      const x = this.cx[b]!;
      const z = this.cz[b]!;
      const gy = this.gy[b]!;
      const y = this.cy[b]!;
      const ox = x - camX;
      const oy = y - camY;
      const oz = z - camZ;
      const lod = fireLod(Math.sqrt(ox * ox + oy * oy + oz * oz));
      this.lod[b] = lod;
      if (flameK > 0) {
        const n = flameTongues(lv, this.w[b]! * this.d[b]!, lod, TONGUE_MAX);
        const span = Math.max(this.w[b]!, this.d[b]!);
        // Keep the central tongue narrow. The billboard shader also uses its width as a
        // minimum screen height, so one field-wide tongue used to tower over the crops.
        const width = Math.min(span, this.field[b] ? 3.4 : 6);
        layer.push(KIND_BED, x, y, z, width * (0.6 + 0.4 * lv), 0, idHash(id, 9), flameK * (0.35 + 0.35 * lv));
        const heat = flameK * (0.7 + 0.25 * lv);
        for (let i = 0; i < n; i++) {
          if (i === 0) {
            // The fire's body: one wide, low tongue across the roof that the others rise out of.
            const h = sz * (1 + 2.2 * lv);
            layer.push(KIND_TONGUE, x, y, z, Math.max(h * 0.9, width * (0.45 + 0.35 * lv)), h, idHash(id, 90), heat);
            continue;
          }
          // Keep the eaves and posts visible between individual licks of flame.
          const p = b * FIRE_STRIDE + i * 3;
          const h = sz * (1.2 + 2.45 * lv) * (0.72 + 0.51 * idHash(id, 50 + i));
          const fw = h * ((this.field[b] ? 0.86 : 0.48) + 0.23 * idHash(id, 70 + i));
          layer.push(KIND_TONGUE, this.points[p]!, this.points[p + 1]!, this.points[p + 2]!, fw, h, idHash(id, 90 + i), heat);
        }
        layer.push(KIND_GROUND, x, gy + 0.3, z, (span + 7) * (0.9 + 0.5 * lv), 0, idHash(id, 5), flameK * (0.1 + 0.17 * lv));
      }
      layer.push(KIND_HAZE, x, y + 1.5 * sz, z, sz * (6 + 6 * lv), 0, idHash(id, 7), hazeK * (0.1 + 0.16 * lv));
    }
    if (flameK <= 0) return;
    for (let s = 0; s < SMOULDER_CAP; s++) {
      if (this.sId[s]! < 0) continue;
      const k = this.sLeft[s]! / this.sTotal[s]!;
      // Embers in the ashes glow on for the first part of a smoulder.
      const heat = flameK * 0.3 * this.sPeak[s]! * k * k;
      if (heat < 0.01) continue;
      const ox = this.sX[s]! - camX;
      const oz = this.sZ[s]! - camZ;
      if (ox * ox + oz * oz > BURN_RANGE * BURN_RANGE) continue;
      layer.push(KIND_GROUND, this.sX[s]!, this.sGy[s]! + 0.3, this.sZ[s]!, 3 + 5 * this.sSize[s]!, 0, idHash(this.sId[s]!, 5), heat);
    }
  }

  /** Flame tongues building slot `k` shows at full detail (for tests and debug). */
  tonguesAt(k: number): number {
    if (k < 0 || k >= this.count) return 0;
    return flameTongues(this.level[k]!, this.w[k]! * this.d[k]!, 1, TONGUE_MAX);
  }

  clear(): void {
    this.count = 0;
    this.prevCount = 0;
    this.refreshIn = 0;
    this.sId.fill(-1);
    this.smoulders = 0;
  }

  /**
   * Keep the MAX_BURNING burning structures nearest the focus (insertion into a short sorted list), grow
   * or fade every seen structure's char by `dt` s, and start a smoulder where a shown fire went out.
   */
  private pick(focusX: number, focusZ: number, dt: number): void {
    this.prevCount = this.count;
    for (let k = 0; k < this.count; k++) {
      this.pIds[k] = this.ids[k]!;
      this.pLevel[k] = this.level[k]!;
      this.pSize[k] = this.size[k]!;
      this.pX[k] = this.cx[k]!;
      this.pZ[k] = this.cz[k]!;
      this.pGy[k] = this.gy[k]!;
      this.pTop[k] = this.cy[k]! - this.gy[k]!;
    }
    const world = this.world;
    const marks = fireMarksOf(world);
    const list = world.buildings;
    const r2 = BURN_RANGE * BURN_RANGE;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      const lv = burnLevel(world, b);
      if (lv <= 0) {
        if (marks.heat.size > 0) marks.heat.delete(b.id);
        const c = marks.char.get(b.id);
        if (c !== undefined) {
          const next = charStep(c, 0, dt, b.state !== 'razed' && b.integrity >= REPAIRED * b.maxIntegrity);
          if (next > 0) marks.char.set(b.id, next);
          else marks.char.delete(b.id);
        }
        continue;
      }
      if (this.fog !== null && !this.fog.building(b)) {
        marks.heat.delete(b.id);
        continue;
      }
      // A fast-forward or returning to a burning town should show the damage
      // already done, even if the camera missed most of the burn.
      const loss = b.state === 'done' && buildingFire(world, b) > 0 ? 1 - b.integrity / b.maxIntegrity : 0;
      marks.char.set(b.id, Math.max(loss, charStep(marks.char.get(b.id) ?? 0, lv, dt, false)));
      marks.heat.set(b.id, lv);
      const ox = b.x - focusX;
      const oz = b.z - focusZ;
      const d = ox * ox + oz * oz;
      if (d > r2) continue;
      if (n === MAX_BURNING && d >= this.dist[n - 1]!) continue;
      let k = n < MAX_BURNING ? n++ : n - 1;
      while (k > 0 && this.dist[k - 1]! > d) {
        this.copySlot(k - 1, k);
        k--;
      }
      this.setSlot(k, b, lv, d);
    }
    this.count = n;
    // Only sample surfaces for the final visible list, after all insertions and evictions.
    for (let k = 0; k < n; k++) {
      const b = world.getBuilding(this.ids[k]!)!;
      const p = k * FIRE_STRIDE;
      this.gy[k] = this.surfaces.place(b, this.points, p);
      this.cx[k] = this.points[p]!;
      this.cy[k] = this.points[p + 1]!;
      this.cz[k] = this.points[p + 2]!;
      this.field[k] = b.type === 'farm' ? 1 : 0;
    }
    if (marks.char.size > 0) marks.char.forEach(this.sweep);
    if (marks.heat.size > 0) marks.heat.forEach(this.sweep);
    // Fires shown last time and gone now: smoulder where they went out or burned the building down.
    for (let p = 0; p < this.prevCount; p++) {
      const id = this.pIds[p]!;
      if (this.shown(id)) continue;
      const b = world.getBuilding(id);
      const down = b === undefined || b.state === 'razed';
      if (!down && burnLevel(world, b) > 0) continue;
      const top = this.pTop[p]!;
      this.smoulder(id, this.pX[p]!, this.pGy[p]! + (down ? Math.min(0.35, top * 0.25) : top), this.pZ[p]!, this.pGy[p]!, this.pSize[p]!, this.pLevel[p]!);
    }
    // A ruin's ashes glow on in the building shader while it smoulders.
    for (let s = 0; s < SMOULDER_CAP; s++) {
      const id = this.sId[s]!;
      if (id < 0 || marks.heat.get(id) !== undefined || world.getBuilding(id) === undefined) continue;
      const k = this.sLeft[s]! / this.sTotal[s]!;
      const h = 0.45 * this.sPeak[s]! * k * Math.sqrt(k);
      if (h > 0.02) marks.heat.set(id, h);
    }
  }

  /** True when building `id` is in a shown slot. */
  private shown(id: number): boolean {
    for (let k = 0; k < this.count; k++) if (this.ids[k] === id) return true;
    return false;
  }

  /** Start (or restart) a smoulder for building `id` at (x, y, z) after a fire at `peak`: a free slot, else the one nearest its end. */
  private smoulder(id: number, x: number, y: number, z: number, gy: number, size: number, peak: number): void {
    let i = -1;
    let free = -1;
    let soonest = Infinity;
    for (let s = 0; s < SMOULDER_CAP; s++) {
      const sid = this.sId[s]!;
      if (sid === id) {
        i = s;
        break;
      }
      if (sid < 0) {
        if (free < 0) free = s;
      } else if (this.sLeft[s]! < soonest) {
        soonest = this.sLeft[s]!;
        i = s;
      }
    }
    if (i < 0 || this.sId[i] !== id) i = free >= 0 ? free : i;
    if (i < 0) return;
    if (this.sId[i]! < 0) this.smoulders++;
    const total = smoulderTime(peak);
    this.sId[i] = id;
    this.sX[i] = x;
    this.sY[i] = y;
    this.sZ[i] = z;
    this.sGy[i] = gy;
    this.sSize[i] = size;
    this.sLeft[i] = total;
    this.sTotal[i] = total;
    this.sPeak[i] = peak;
    this.sAcc[i] = 0;
  }

  /** Age the smoulders; thin smoke from those near the focus when `emit`. A fire that flares up again ends its smoulder. */
  private stepSmoulders(dt: number, focusX: number, focusZ: number, emit: boolean): void {
    if (this.smoulders === 0) return;
    const rng = this.rng;
    const r2 = BURN_RANGE * BURN_RANGE;
    for (let s = 0; s < SMOULDER_CAP; s++) {
      const id = this.sId[s]!;
      if (id < 0) continue;
      const left = this.sLeft[s]! - dt;
      if (left <= 0 || this.shown(id)) {
        this.sId[s] = -1;
        this.smoulders--;
        continue;
      }
      this.sLeft[s] = left;
      if (!emit) continue;
      const ox = this.sX[s]! - focusX;
      const oz = this.sZ[s]! - focusZ;
      if (ox * ox + oz * oz > r2) continue;
      const sz = this.sSize[s]!;
      let acc = this.sAcc[s]! + dt * smoulderRate(left, this.sTotal[s]!) * (0.6 + 0.4 * sz);
      while (acc >= 1) {
        acc -= 1;
        this.column.emit(SMOULDER_SMOKE, this.sX[s]! + (rng.next() - 0.5) * 2.5 * sz, this.sY[s]!, this.sZ[s]! + (rng.next() - 0.5) * 2.5 * sz, 0, 0.5 + rng.next() * 0.5, 0, this.sGy[s]!, 0.7 + 0.5 * sz);
      }
      this.sAcc[s] = acc;
    }
  }

  private copySlot(from: number, to: number): void {
    this.ids[to] = this.ids[from]!;
    this.level[to] = this.level[from]!;
    this.size[to] = this.size[from]!;
    this.dist[to] = this.dist[from]!;
    this.w[to] = this.w[from]!;
    this.d[to] = this.d[from]!;
    this.lod[to] = this.lod[from]!;
    this.accSmoke[to] = this.accSmoke[from]!;
    this.accEmber[to] = this.accEmber[from]!;
    this.burstT[to] = this.burstT[from]!;
  }

  /** Fill slot `k` with building `b` (its emission debts and camera detail stay until the next frame). */
  private setSlot(k: number, b: Building, lv: number, d: number): void {
    if (this.ids[k] !== b.id) this.burstT[k] = 0.5 + this.rng.next() * 2;
    this.ids[k] = b.id;
    this.level[k] = lv;
    this.size[k] = b.type === 'farm' ? 0.66 : fireSize(b);
    this.dist[k] = d;
    this.w[k] = b.w;
    this.d[k] = b.d;
  }
}
