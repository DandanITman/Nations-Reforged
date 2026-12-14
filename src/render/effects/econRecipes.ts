// Economy effect recipes (docs/TECH.md sections 22.4 and 30): dust at construction sites, dirt off the
// spades at earthworks, the dust burst of a finished building, chimney smoke, wood chips, golden trade
// sparkles and the age-up burst of light.
// Colours are linear (shaders tone map them; above 1 glows on the additive layer).

import { clamp } from '../../core/math';
import type { Rng } from '../../core/rng';
import { BUILDINGS } from '../../data/buildings';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { fieldSurface } from '../buildings/looks';
import { FRAME_DOT, FRAME_TWINKLE } from './atlas';
import type { Debris, DebrisKind } from './Debris';
import type { Puffs } from './Puffs';
import { puff } from './recipes';

// Dust: pale building-site earth and lime, lighter than battle dirt.
const SITE_DUST = puff({ life: 2.6, size0: 0.4, size1: 2.1, alpha: 0.3, r: 0.56, g: 0.5, b: 0.4, drag: 2.2, lift: 0.08, wind: 0.6, fadeIn: 0.1, fadePow: 1.6 });
const DONE_DUST = puff({ life: 4.2, lifeJitter: 0.2, size0: 0.9, size1: 4.6, alpha: 0.42, r: 0.58, g: 0.52, b: 0.42, drag: 1.8, lift: 0.1, wind: 0.7, fadeIn: 0.05, fadePow: 1.4 });
/** A spadeful of earth thrown up at an earthwork: dark, it falls back. */
const SPADE_DIRT = puff({ life: 1.5, size0: 0.25, size1: 1.2, alpha: 0.4, r: 0.36, g: 0.28, b: 0.19, drag: 2.6, lift: -0.25, wind: 0.4, fadeIn: 0.05, fadePow: 1.7 });
/** Dust shaken off the scaffolding as it comes down: it sinks. */
const FALL_DUST = { ...DONE_DUST, life: 3.4, size0: 0.7, size1: 3.4, alpha: 0.32, lift: -0.25 };
// Chimney smoke: soft, thin, slow to rise and carried off on the breeze.
const CHIMNEY_SMOKE = puff({ life: 7.5, lifeJitter: 0.25, size0: 0.45, size1: 3.4, alpha: 0.22, r: 0.76, g: 0.76, b: 0.78, drag: 0.9, lift: 0.28, wind: 1, fadeIn: 0.12, fadePow: 1.25, spin: 0.25 });

// Light (additive layer).
const GOLD_TWINKLE = puff({ life: 1.2, lifeJitter: 0.3, size0: 0.55, size1: 0.2, alpha: 1, r: 2.6, g: 1.9, b: 0.55, drag: 1.4, lift: 0.5, wind: 0.15, fadeIn: 0.12, fadePow: 1.1, frame: FRAME_TWINKLE, spin: 2.2 });
const GOLD_GLOW = puff({ life: 0.8, lifeJitter: 0.1, size0: 1.6, size1: 2.8, alpha: 0.3, r: 1.7, g: 1.25, b: 0.45, drag: 0, lift: 0.4, wind: 0, fadeIn: 0.1, fadePow: 1.6, frame: FRAME_DOT, spin: 0 });
/** Age up: a big soft flash over the capital, a ring of light rushing out and motes rising. Kept faintly in strategic zoom. */
const AGE_FLASH = puff({ life: 1.4, lifeJitter: 0, size0: 9, size1: 20, alpha: 0.55, r: 2.2, g: 1.85, b: 1.1, drag: 0, lift: 0, wind: 0, fadeIn: 0.06, fadePow: 1.8, frame: FRAME_DOT, spin: 0, big: true });
const AGE_RING = puff({ life: 2.2, lifeJitter: 0.15, size0: 1.4, size1: 0.6, alpha: 0.9, r: 2.3, g: 1.8, b: 0.8, drag: 1.1, lift: 0.5, wind: 0, fadeIn: 0.04, fadePow: 1.3, frame: FRAME_DOT, spin: 0 });
const AGE_MOTE = puff({ life: 3.2, lifeJitter: 0.3, size0: 1, size1: 0.35, alpha: 1, r: 2.4, g: 2, b: 1, drag: 0.7, lift: 0.9, wind: 0.25, fadeIn: 0.1, fadePow: 1.2, frame: FRAME_TWINKLE, spin: 1.5, big: true });

/** Fresh pale wood. */
const CHIP: DebrisKind = { sx: 0.07, sy: 0.022, sz: 0.045, sizeJitter: 0.45, life: 2.4, r: 0.74, g: 0.56, b: 0.33, shade: 0.18, spin: 12 };
/** A clod of earth off a spade. */
const CLOD: DebrisKind = { sx: 0.09, sy: 0.07, sz: 0.09, sizeJitter: 0.45, life: 2.6, r: 0.2, g: 0.15, b: 0.1, shade: 0.3, spin: 8 };

/** Age-up burst sizes. */
const AGE_RING_COUNT = 48;
const AGE_MOTE_COUNT = 56;
const AGE_MOTE_RADIUS = 16;
/** Dust puffs per meter of a finished building's outline. */
const DONE_DUST_SPACING = 2.2;

/** A point on a building outline with its outward normal (local frame), written by `edgePoint`. */
export interface EdgePoint {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

/**
 * The point `s` meters along the outline of a `w` by `d` rectangle centred on 0 (starting at its
 * corner (-w/2, +d/2), front right in the building's frame, going round), and the outward normal there.
 */
export function edgePoint(w: number, d: number, s: number, out: EdgePoint): EdgePoint {
  const hw = w / 2;
  const hd = d / 2;
  const per = 2 * (w + d);
  s = ((s % per) + per) % per;
  if (s < w) {
    out.x = -hw + s;
    out.z = hd;
    out.nx = 0;
    out.nz = 1;
  } else if ((s -= w) < d) {
    out.x = hw;
    out.z = hd - s;
    out.nx = 1;
    out.nz = 0;
  } else if ((s -= d) < w) {
    out.x = hw - s;
    out.z = -hd;
    out.nx = 0;
    out.nz = -1;
  } else {
    s -= w;
    out.x = -hw;
    out.z = -hd + s;
    out.nx = -1;
    out.nz = 0;
  }
  return out;
}

export class EconomyRecipes {
  private readonly edge: EdgePoint = { x: 0, z: 0, nx: 0, nz: 0 };

  constructor(
    private readonly world: World,
    private readonly smoke: Puffs,
    private readonly glow: Puffs,
    private readonly chipsPool: Debris,
    private readonly rng: Rng,
  ) {}

  /** A builder's blow at (x, z), struck along (dx, dz): a little dust at his feet. */
  siteDust(b: Building, x: number, z: number, dx: number, dz: number): void {
    const rng = this.rng;
    const gy = (b.type === 'farm' ? fieldSurface(this.world, b, x, z) : undefined) ?? this.world.surfaceY(x, z);
    this.smoke.emit(
      SITE_DUST,
      x,
      gy + 0.25,
      z,
      dx * 0.4 + (rng.next() - 0.5) * 0.6,
      0.3 + rng.next() * 0.4,
      dz * 0.4 + (rng.next() - 0.5) * 0.6,
      gy,
      0.8 + rng.next() * 0.4,
    );
  }

  /** A spade's blow at an earthwork at (x, z), struck along (dx, dz): dirt thrown up and a clod or two. */
  dirt(x: number, z: number, dx: number, dz: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.smoke.emit(SPADE_DIRT, x, gy + 0.2, z, dx * 0.7 + (rng.next() - 0.5) * 0.4, 0.9 + rng.next() * 0.5, dz * 0.7 + (rng.next() - 0.5) * 0.4, gy, 0.8 + rng.next() * 0.4);
    const n = rng.next() < 0.5 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      this.chipsPool.emit(CLOD, x, gy + 0.3, z, dx * (0.8 + rng.next()) + (rng.next() - 0.5), 2 + rng.next() * 1.2, dz * (0.8 + rng.next()) + (rng.next() - 0.5), gy);
    }
  }

  /** Dust off the rising frame of site `b`, somewhere over its footprint, higher as it grows. */
  scaffoldDust(b: Building): void {
    const rng = this.rng;
    const def = BUILDINGS[b.type];
    // Sizes come from the building (wall pieces have their own), never from its type.
    const lx = (rng.next() - 0.5) * b.w * 0.85;
    const lz = (rng.next() - 0.5) * b.d * 0.85;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const x = b.x + lx * c + lz * s;
    const z = b.z - lx * s + lz * c;
    const gy = this.world.surfaceY(x, z);
    const buildTime = b.fort !== null ? b.fort.buildTime : def.buildTime;
    const grown = def.solid || b.fort !== null ? clamp(b.progress / Math.max(1, buildTime), 0, 1) : 0;
    const tall = b.fort !== null ? b.fort.height : 5;
    const y = gy + 0.4 + rng.next() * (0.8 + tall * grown);
    this.smoke.emit(SITE_DUST, x, y, z, (rng.next() - 0.5) * 0.5, 0.1 + rng.next() * 0.3, (rng.next() - 0.5) * 0.5, gy, 0.9 + rng.next() * 0.5);
  }

  /** A finished building: dust rolls out all round its base and sinks off the scaffold as it comes down. */
  buildingDone(b: Building): void {
    const rng = this.rng;
    const def = BUILDINGS[b.type];
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const w = b.w + 0.6;
    const d = b.d + 0.6;
    const per = 2 * (w + d);
    const n = clamp(Math.round(per / DONE_DUST_SPACING), 10, 30);
    const scale = 0.8 + 0.6 * Math.min(1, Math.max(b.w, b.d) / 14);
    const e = this.edge;
    for (let k = 0; k < n; k++) {
      edgePoint(w, d, ((k + rng.next() * 0.6) / n) * per, e);
      // Local +x is (cos f, -sin f), forward is (sin f, cos f) (TECH section 4).
      const x = b.x + e.x * c + e.z * s;
      const z = b.z - e.x * s + e.z * c;
      const nx = e.nx * c + e.nz * s;
      const nz = -e.nx * s + e.nz * c;
      const gy = this.world.surfaceY(x, z);
      const sp = 1.2 + rng.next() * 2.2;
      this.smoke.emit(
        DONE_DUST,
        x,
        gy + 0.5,
        z,
        nx * sp + (rng.next() - 0.5) * 0.8,
        0.4 + rng.next() * 0.6,
        nz * sp + (rng.next() - 0.5) * 0.8,
        gy,
        scale * (0.85 + rng.next() * 0.3),
      );
    }
    // Farms are open fields: no scaffold to come down. Gates are pieces built with scaffolds too.
    if (!def.solid && b.fort === null) return;
    const high = b.fort !== null ? b.fort.height : 2.5 + 3 * Math.min(1, Math.max(b.w, b.d) / 12);
    for (let k = 0; k < 6; k++) {
      const lx = (rng.next() - 0.5) * b.w * 0.9;
      const lz = (rng.next() - 0.5) * b.d * 0.9;
      const x = b.x + lx * c + lz * s;
      const z = b.z - lx * s + lz * c;
      const gy = this.world.surfaceY(x, z);
      this.smoke.emit(FALL_DUST, x, gy + high * (0.6 + rng.next() * 0.4), z, (rng.next() - 0.5) * 0.6, -0.2, (rng.next() - 0.5) * 0.6, gy, scale, rng.next() * 0.3);
    }
  }

  /** One soft puff from a chimney top at (x, y, z). */
  chimney(x: number, y: number, z: number): void {
    const rng = this.rng;
    this.smoke.emit(
      CHIMNEY_SMOKE,
      x + (rng.next() - 0.5) * 0.3,
      y,
      z + (rng.next() - 0.5) * 0.3,
      (rng.next() - 0.5) * 0.3,
      0.5 + rng.next() * 0.3,
      (rng.next() - 0.5) * 0.3,
      y - 0.4,
      0.85 + rng.next() * 0.3,
    );
  }

  /** An axe blow at (x, z) along (dx, dz): a couple of pale chips fly off the cut. */
  chips(x: number, z: number, dx: number, dz: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    const n = rng.next() < 0.3 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      // Off to the side of the cut and a little back toward the woodcutter.
      const side = (rng.next() * 2 - 1) * 1.6;
      const back = 0.2 + rng.next();
      this.chipsPool.emit(
        CHIP,
        x + (rng.next() - 0.5) * 0.15,
        gy + 0.7 + rng.next() * 0.3,
        z + (rng.next() - 0.5) * 0.15,
        -dx * back + dz * side,
        1.6 + rng.next() * 1.8,
        -dz * back - dx * side,
        gy,
      );
    }
  }

  /** A caravan's takings at (x, z): a small cloud of golden twinkles and a warm glow. */
  tradeSparkle(x: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(GOLD_GLOW, x, gy + 1.8, z, 0, 0.3, 0, -1e9);
    for (let k = 0; k < 14; k++) {
      const a = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * 1.2;
      this.glow.emit(
        GOLD_TWINKLE,
        x + Math.cos(a) * r,
        gy + 1 + rng.next() * 1.4,
        z + Math.sin(a) * r,
        (rng.next() - 0.5) * 0.8,
        0.6 + rng.next() * 1.4,
        (rng.next() - 0.5) * 0.8,
        -1e9,
        0.7 + rng.next() * 0.6,
        rng.next() * 0.35,
      );
    }
  }

  /** A new age at the capital (x, z): a flash, a ring of light rushing out, and motes rising over the city. */
  ageUpBurst(x: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(AGE_FLASH, x, gy + 9, z, 0, 0, 0, -1e9);
    this.glow.emit(AGE_FLASH, x, gy + 5, z, 0, 0, 0, -1e9, 0.7, 0.18);
    for (let k = 0; k < AGE_RING_COUNT; k++) {
      const a = ((k + rng.next() * 0.5) / AGE_RING_COUNT) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const sp = 8 + rng.next() * 4;
      this.glow.emit(AGE_RING, x + ca * 2.5, gy + 1.2 + rng.next() * 0.6, z + sa * 2.5, ca * sp, 0.6 + rng.next() * 0.8, sa * sp, -1e9);
    }
    for (let k = 0; k < AGE_MOTE_COUNT; k++) {
      const a = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * AGE_MOTE_RADIUS;
      this.glow.emit(
        AGE_MOTE,
        x + Math.cos(a) * r,
        gy + 0.8 + rng.next() * 3,
        z + Math.sin(a) * r,
        (rng.next() - 0.5) * 0.6,
        1.5 + rng.next() * 3,
        (rng.next() - 0.5) * 0.6,
        -1e9,
        0.7 + rng.next() * 0.6,
        rng.next() * 1.4,
      );
    }
  }
}
