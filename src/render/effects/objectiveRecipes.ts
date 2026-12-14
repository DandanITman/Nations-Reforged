// Objective effect recipes (docs/TECH.md section 26.6): a signal tower's beacon catching, ruins
// explored, relics taken up, housed and dropped, coins and sparkles over a bribe, a hire and the gold
// rush, the dam bursting and its flood's spray and foam, and a wonder finished. Colours are linear
// (above 1 glows on the additive layer).

import type { Rng } from '../../core/rng';
import type { World } from '../../sim/World';
import { FRAME_DOT, FRAME_FLASH, FRAME_TWINKLE } from './atlas';
import type { Debris, DebrisKind } from './Debris';
import { EMBER, FLAME, FLAME_CORE } from './Fires';
import type { Puffs } from './Puffs';
import { puff } from './recipes';

// Dust, water and smoke (normal layer).
const RUIN_DUST = puff({ life: 3.4, size0: 0.6, size1: 3, alpha: 0.3, r: 0.6, g: 0.55, b: 0.44, drag: 2, lift: 0.08, wind: 0.6, fadeIn: 0.08, fadePow: 1.4 });
const DROP_DUST = puff({ life: 1.6, size0: 0.3, size1: 1.3, alpha: 0.35, r: 0.48, g: 0.42, b: 0.32, drag: 2.6, lift: 0, wind: 0.5, fadeIn: 0.05, fadePow: 1.7 });
export const SPRAY = puff({ life: 1.1, lifeJitter: 0.3, size0: 0.25, size1: 0.8, alpha: 0.7, r: 0.8, g: 0.86, b: 0.92, drag: 0.25, lift: -9.8, wind: 0, fadeIn: 0, fadePow: 1.1, frame: FRAME_DOT, spin: 0 });
export const MIST = puff({ life: 3.2, size0: 1.2, size1: 5.5, alpha: 0.36, r: 0.84, g: 0.88, b: 0.92, drag: 1.8, lift: 0.12, wind: 0.8, fadeIn: 0.06, fadePow: 1.4, big: true });
/** Foam on the flood's edge: white, flat, spreading and drifting a little. */
export const FOAM = puff({ life: 2.6, lifeJitter: 0.3, size0: 0.6, size1: 2.2, alpha: 0.6, r: 0.9, g: 0.93, b: 0.95, drag: 1.4, lift: 0, wind: 0.3, fadeIn: 0.1, fadePow: 1.3, spin: 0.3 });

// Light (additive layer).
const IGNITE_FLASH = puff({ life: 0.35, lifeJitter: 0.1, size0: 3, size1: 5.5, alpha: 0.85, r: 3, g: 1.8, b: 0.6, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.6, frame: FRAME_FLASH, spin: 0 });
const RUIN_TWINKLE = puff({ life: 1.6, lifeJitter: 0.3, size0: 0.6, size1: 0.2, alpha: 1, r: 2.5, g: 2.1, b: 1.2, drag: 1, lift: 0.8, wind: 0.15, fadeIn: 0.1, fadePow: 1.1, frame: FRAME_TWINKLE, spin: 2 });
const RUIN_GLOW = puff({ life: 1.2, lifeJitter: 0.1, size0: 3, size1: 6, alpha: 0.35, r: 2.2, g: 1.9, b: 1.2, drag: 0, lift: 0.3, wind: 0, fadeIn: 0.12, fadePow: 1.6, frame: FRAME_DOT, spin: 0 });
/** Relics glow a cool, pale blue-white. */
const RELIC_GLOW = puff({ life: 1.4, lifeJitter: 0.1, size0: 2.2, size1: 4.5, alpha: 0.5, r: 1.6, g: 2, b: 2.6, drag: 0, lift: 0.4, wind: 0, fadeIn: 0.1, fadePow: 1.5, frame: FRAME_DOT, spin: 0 });
const RELIC_MOTE = puff({ life: 2.2, lifeJitter: 0.3, size0: 0.5, size1: 0.18, alpha: 1, r: 1.8, g: 2.2, b: 2.8, drag: 0.8, lift: 1, wind: 0.15, fadeIn: 0.1, fadePow: 1.1, frame: FRAME_TWINKLE, spin: 1.8 });
const RELIC_DIM = { ...RELIC_GLOW, life: 0.8, alpha: 0.25, size1: 2.6 };
const GOLD_TWINKLE = puff({ life: 1.2, lifeJitter: 0.3, size0: 0.6, size1: 0.2, alpha: 1, r: 2.6, g: 1.9, b: 0.55, drag: 1.4, lift: 0.5, wind: 0.15, fadeIn: 0.12, fadePow: 1.1, frame: FRAME_TWINKLE, spin: 2.2 });
const GOLD_GLOW = puff({ life: 0.9, lifeJitter: 0.1, size0: 2, size1: 3.6, alpha: 0.32, r: 1.8, g: 1.3, b: 0.45, drag: 0, lift: 0.4, wind: 0, fadeIn: 0.1, fadePow: 1.6, frame: FRAME_DOT, spin: 0 });
/** A wonder finished: a big warm flash (kept faintly in strategic zoom), a ring of light and motes rising. */
const WONDER_FLASH = puff({ life: 1.6, lifeJitter: 0, size0: 12, size1: 26, alpha: 0.55, r: 2.3, g: 1.9, b: 1.1, drag: 0, lift: 0, wind: 0, fadeIn: 0.06, fadePow: 1.8, frame: FRAME_DOT, spin: 0, big: true });
const WONDER_RING = puff({ life: 2.4, lifeJitter: 0.15, size0: 1.6, size1: 0.7, alpha: 0.9, r: 2.4, g: 1.85, b: 0.85, drag: 1, lift: 0.5, wind: 0, fadeIn: 0.04, fadePow: 1.3, frame: FRAME_DOT, spin: 0 });
const WONDER_MOTE = puff({ life: 3.6, lifeJitter: 0.3, size0: 1, size1: 0.35, alpha: 1, r: 2.5, g: 2.05, b: 1.05, drag: 0.7, lift: 1, wind: 0.25, fadeIn: 0.1, fadePow: 1.2, frame: FRAME_TWINKLE, spin: 1.5, big: true });

/** A gold coin flipping through the air. */
const COIN: DebrisKind = { sx: 0.07, sy: 0.012, sz: 0.07, sizeJitter: 0.2, life: 1.8, r: 0.95, g: 0.66, b: 0.16, shade: 0.15, spin: 16 };
/** Masonry and timber thrown out of the breach. */
const DAM_STONE: DebrisKind = { sx: 0.4, sy: 0.3, sz: 0.35, sizeJitter: 0.4, life: 5, r: 0.42, g: 0.4, b: 0.36, shade: 0.2, spin: 4 };

export class ObjectiveRecipes {
  constructor(
    private readonly world: World,
    private readonly smoke: Puffs,
    private readonly glow: Puffs,
    private readonly bits: Debris,
    private readonly rng: Rng,
  ) {}

  /** A beacon catches on a signal tower top at (x, y, z): a flash and a gout of flame. */
  ignite(x: number, y: number, z: number): void {
    const rng = this.rng;
    this.glow.emit(IGNITE_FLASH, x, y + 0.8, z, 0, 0, 0, -1e9);
    for (let k = 0; k < 12; k++) {
      this.glow.emit(FLAME, x + (rng.next() - 0.5) * 1.2, y + 0.3, z + (rng.next() - 0.5) * 1.2, (rng.next() - 0.5) * 1.5, 1.5 + rng.next() * 2, (rng.next() - 0.5) * 1.5, -1e9, 1.2 + rng.next() * 0.6);
    }
    for (let k = 0; k < 6; k++) {
      this.glow.emit(EMBER, x, y + 0.5, z, (rng.next() - 0.5) * 3, 2 + rng.next() * 2, (rng.next() - 0.5) * 3, -1e9);
    }
  }

  /** One flame, core or ember of a burning beacon at (x, y, z) (spread `r` m). */
  flame(x: number, y: number, z: number, r: number): void {
    const rng = this.rng;
    this.glow.emit(FLAME, x + (rng.next() - 0.5) * r, y + 0.25, z + (rng.next() - 0.5) * r, (rng.next() - 0.5) * 0.4, 0.5 + rng.next(), (rng.next() - 0.5) * 0.4, -1e9, 0.9 + 0.5 * rng.next());
  }

  core(x: number, y: number, z: number): void {
    this.glow.emit(FLAME_CORE, x, y + 0.15, z, 0, 0.4 + this.rng.next() * 0.6, 0, -1e9, 1.1);
  }

  ember(x: number, y: number, z: number): void {
    const rng = this.rng;
    this.glow.emit(EMBER, x + (rng.next() - 0.5) * 0.8, y + 0.6, z + (rng.next() - 0.5) * 0.8, (rng.next() - 0.5) * 1.2, 1.5 + rng.next() * 2, (rng.next() - 0.5) * 1.2, -1e9);
  }

  /** Ruins explored at (x, z): a soft glow, twinkles spiralling up out of the stones and old dust rolling out. */
  ruins(x: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(RUIN_GLOW, x, gy + 1.5, z, 0, 0.3, 0, -1e9);
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 4 + rng.next() * 0.3;
      const r = 0.8 + 3 * rng.next();
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      this.glow.emit(RUIN_TWINKLE, x + ca * r, gy + 0.5 + rng.next(), z + sa * r, -sa * 1.2, 1 + rng.next() * 1.8, ca * 1.2, -1e9, 0.7 + rng.next() * 0.6, rng.next() * 0.5);
    }
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const px = x + Math.cos(a) * 2.5;
      const pz = z + Math.sin(a) * 2.5;
      const g = this.world.surfaceY(px, pz);
      this.smoke.emit(RUIN_DUST, px, g + 0.3, pz, Math.cos(a) * 1.4, 0.2, Math.sin(a) * 1.4, g);
    }
  }

  /** A relic lifted at (x, y, z) (y the ground or its pedestal): a cool glow and motes rising round it. */
  relic(x: number, y: number, z: number, big: boolean): void {
    const rng = this.rng;
    this.glow.emit(RELIC_GLOW, x, y + 1.4, z, 0, 0.4, 0, -1e9, big ? 1.4 : 1);
    const n = big ? 26 : 16;
    for (let k = 0; k < n; k++) {
      const a = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * (big ? 2.4 : 1.4);
      this.glow.emit(RELIC_MOTE, x + Math.cos(a) * r, y + 0.4 + rng.next() * 1.2, z + Math.sin(a) * r, (rng.next() - 0.5) * 0.5, 0.8 + rng.next() * (big ? 2.4 : 1.4), (rng.next() - 0.5) * 0.5, -1e9, 0.7 + rng.next() * 0.6, rng.next() * 0.4);
    }
    if (big) {
      // Housed: a column of light rising over the temple.
      for (let k = 0; k < 6; k++) this.glow.emit(RELIC_GLOW, x, y + 2 + k * 1.6, z, 0, 0.6, 0, -1e9, 1.2 - k * 0.12, k * 0.1);
    }
  }

  /** A relic dropped at (x, z) by a fallen carrier: a dull puff of dust and a dim glow. */
  relicDrop(x: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(RELIC_DIM, x, gy + 0.6, z, 0, 0.2, 0, -1e9);
    for (let k = 0; k < 4; k++) {
      this.smoke.emit(DROP_DUST, x, gy + 0.2, z, (rng.next() - 0.5) * 1.4, 0.3, (rng.next() - 0.5) * 1.4, gy);
    }
  }

  /** Coins and golden twinkles over (x, z): `n` coins flipping up and falling, a warm glow. */
  coins(x: number, z: number, n: number, height = 1.4): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(GOLD_GLOW, x, gy + height + 0.6, z, 0, 0.3, 0, -1e9);
    for (let k = 0; k < n; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 0.6 + rng.next() * 1.4;
      this.bits.emit(COIN, x + Math.cos(a) * 0.3, gy + height, z + Math.sin(a) * 0.3, Math.cos(a) * sp, 2.5 + rng.next() * 2.5, Math.sin(a) * sp, gy);
    }
    for (let k = 0; k < n + 6; k++) {
      const a = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * 1.6;
      this.glow.emit(GOLD_TWINKLE, x + Math.cos(a) * r, gy + height + rng.next() * 1.4, z + Math.sin(a) * r, (rng.next() - 0.5) * 0.8, 0.6 + rng.next() * 1.4, (rng.next() - 0.5) * 0.8, -1e9, 0.7 + rng.next() * 0.6, rng.next() * 0.35);
    }
  }

  /** The gold rush begins over the mine at (x, z): a fountain of coins and a burst of sparkle. */
  goldShower(x: number, z: number): void {
    this.coins(x, z, 18, 2);
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    for (let k = 0; k < 30; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 2 + rng.next() * 3;
      this.glow.emit(GOLD_TWINKLE, x, gy + 2.5, z, Math.cos(a) * sp, 2 + rng.next() * 3, Math.sin(a) * sp, -1e9, 1 + rng.next() * 0.5, rng.next() * 0.3);
    }
  }

  /** The dam bursts at (x, z), the water breaking out along (dx, dz): stones, a wall of spray and mist. */
  damBurst(x: number, z: number, dx: number, dz: number, waterY: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    for (let k = 0; k < 16; k++) {
      const s = (rng.next() - 0.5) * 10;
      const sp = 3 + rng.next() * 5;
      this.bits.emit(DAM_STONE, x - dz * s, gy + 2 + rng.next() * 3, z + dx * s, dx * sp + (rng.next() - 0.5) * 3, 3 + rng.next() * 4, dz * sp + (rng.next() - 0.5) * 3, gy);
    }
    for (let k = 0; k < 40; k++) this.breachSpray(x, z, dx, dz, waterY, 1.6);
    for (let k = 0; k < 8; k++) {
      const s = (rng.next() - 0.5) * 12;
      this.smoke.emit(MIST, x - dz * s + dx * 3, waterY + 1, z + dx * s + dz * 3, dx * 3, 1, dz * 3, waterY, 1.3);
    }
  }

  /** One gout of spray out of the breach at (x, z) along (dx, dz), `k` times the normal size. */
  breachSpray(x: number, z: number, dx: number, dz: number, waterY: number, k: number): void {
    const rng = this.rng;
    const s = (rng.next() - 0.5) * 8;
    const sp = (4 + rng.next() * 6) * k;
    this.smoke.emit(
      SPRAY,
      x - dz * s + dx * 2,
      waterY + 0.6 + rng.next() * 2,
      z + dx * s + dz * 2,
      dx * sp + (rng.next() - 0.5) * 2,
      (2.5 + rng.next() * 4) * k,
      dz * sp + (rng.next() - 0.5) * 2,
      waterY - 0.2,
      k,
    );
  }

  /** Mist rolling off the torrent at (x, z). */
  breachMist(x: number, z: number, dx: number, dz: number, waterY: number): void {
    const rng = this.rng;
    const s = (rng.next() - 0.5) * 10;
    this.smoke.emit(MIST, x - dz * s + dx * (4 + rng.next() * 8), waterY + 0.6, z + dx * s + dz * (4 + rng.next() * 8), dx * 2, 0.6, dz * 2, waterY);
  }

  /** Foam (and now and then spray) where the flood meets dry ground at (x, z), the water surface at `waterY`. */
  floodEdge(x: number, z: number, waterY: number): void {
    const rng = this.rng;
    const a = rng.next() * Math.PI * 2;
    this.smoke.emit(FOAM, x, waterY + 0.12, z, Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5, waterY + 0.05, 0.8 + rng.next() * 0.6);
    if (rng.next() < 0.35) {
      this.smoke.emit(SPRAY, x, waterY + 0.1, z, Math.cos(a) * 0.8, 1.5 + rng.next() * 1.5, Math.sin(a) * 0.8, waterY - 0.2, 0.7);
    }
  }

  /** A wonder finished, centred at (x, z), `size` m across and `top` m tall: a flash, a ring of light rushing out and motes rising over it. */
  wonder(x: number, z: number, size: number, top: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(WONDER_FLASH, x, gy + top * 0.8, z, 0, 0, 0, -1e9);
    this.glow.emit(WONDER_FLASH, x, gy + top * 0.4, z, 0, 0, 0, -1e9, 0.7, 0.2);
    const ring = 56;
    for (let k = 0; k < ring; k++) {
      const a = ((k + rng.next() * 0.5) / ring) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const sp = 9 + rng.next() * 4;
      this.glow.emit(WONDER_RING, x + ca * size * 0.5, gy + 1.2 + rng.next() * 0.6, z + sa * size * 0.5, ca * sp, 0.6 + rng.next() * 0.8, sa * sp, -1e9);
    }
    for (let k = 0; k < 60; k++) {
      const a = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * size * 0.8;
      this.glow.emit(WONDER_MOTE, x + Math.cos(a) * r, gy + 1 + rng.next() * top, z + Math.sin(a) * r, (rng.next() - 0.5) * 0.6, 1.5 + rng.next() * 3, (rng.next() - 0.5) * 0.6, -1e9, 0.7 + rng.next() * 0.6, rng.next() * 1.4);
    }
  }
}
