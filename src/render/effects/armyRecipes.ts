// Army effect recipes (docs/TECH.md sections 24.7 and 30): Rally's banner flourish at the general,
// Inspire's warm pulse ring, Forced March dust, digging, hammering and chopping at field works, works
// struck (splinters, dirt, sparks by what they are made of), breaking and finished, and a trap
// disarmed. Colours are linear (above 1 glows on the additive layer).

import { clamp } from '../../core/math';
import type { Rng } from '../../core/rng';
import type { FieldworkKind } from '../../data/fieldworks';
import { GENERAL_SKILLS } from '../../data/armies';
import type { StructureHitCause } from '../../sim/types';
import type { World } from '../../sim/World';
import { FRAME_DOT, FRAME_FLASH, FRAME_TWINKLE } from './atlas';
import type { Debris, DebrisKind } from './Debris';
import { type FieldStroke, worksMaterialOf } from './fieldSites';
import type { PuffKind, Puffs } from './Puffs';
import { puff } from './recipes';
import type { SiegeStroke } from './siegeWork';

// Dust and dirt (normal layer).
const MARCH_DUST = puff({ life: 3.4, lifeJitter: 0.3, size0: 0.8, size1: 3.6, alpha: 0.24, r: 0.55, g: 0.48, b: 0.36, drag: 1.8, lift: 0.1, wind: 0.8, fadeIn: 0.15, fadePow: 1.5 });
const DIG_DIRT = puff({ life: 1.5, size0: 0.25, size1: 1.2, alpha: 0.42, r: 0.36, g: 0.28, b: 0.19, drag: 2.6, lift: -0.25, wind: 0.4, fadeIn: 0.05, fadePow: 1.7 });
const WORK_DUST = puff({ life: 2, size0: 0.3, size1: 1.5, alpha: 0.26, r: 0.56, g: 0.5, b: 0.4, drag: 2.4, lift: 0.06, wind: 0.6, fadeIn: 0.1, fadePow: 1.6 });
const BREAK_DUST = puff({ life: 3, size0: 0.5, size1: 2.6, alpha: 0.42, r: 0.48, g: 0.41, b: 0.3, drag: 2.2, lift: 0, wind: 0.6, fadeIn: 0.05, fadePow: 1.5 });
const EARTH_BURST = puff({ life: 3.2, size0: 0.6, size1: 3, alpha: 0.55, r: 0.33, g: 0.26, b: 0.18, drag: 2.2, lift: -0.3, wind: 0.5, fadeIn: 0.04, fadePow: 1.6 });
const DONE_PUFF = puff({ life: 2.4, size0: 0.4, size1: 2, alpha: 0.28, r: 0.56, g: 0.5, b: 0.4, drag: 2.4, lift: 0.04, wind: 0.6, fadeIn: 0.08, fadePow: 1.5 });
/** Metsubushi (Japan, round 10b): a thick grey smoke bomb cloud that hangs low for its 8 s. */
const SMOKE_BOMB = puff({ life: 3.6, lifeJitter: 0.25, size0: 2.2, size1: 5.5, alpha: 0.62, r: 0.62, g: 0.62, b: 0.6, drag: 1.4, lift: 0.12, wind: 0.35, fadeIn: 0.25, fadePow: 1.4 });
const CAST_DUST = puff({ life: 2.6, size0: 0.6, size1: 2.8, alpha: 0.32, r: 0.55, g: 0.48, b: 0.36, drag: 2, lift: 0.08, wind: 0.6, fadeIn: 0.08, fadePow: 1.5 });

// Light (additive layer).
/** Rally: twinkles in the player's colour sweeping round the standard, and a flash at its top. */
const FLOURISH = puff({ life: 1.1, lifeJitter: 0.25, size0: 0.75, size1: 0.25, alpha: 1, r: 2, g: 1.8, b: 1.2, drag: 1.6, lift: 1.2, wind: 0.1, fadeIn: 0.08, fadePow: 1.1, frame: FRAME_TWINKLE, spin: 3 });
const STANDARD_FLASH = puff({ life: 0.45, lifeJitter: 0.1, size0: 2.4, size1: 4, alpha: 0.7, r: 2.6, g: 2.2, b: 1.4, drag: 0, lift: 0, wind: 0, fadeIn: 0.05, fadePow: 1.6, frame: FRAME_FLASH, spin: 0 });
/** Inspire: a warm ring of light running out over the ground, twice, with a soft glow at the general. */
const PULSE_RING = puff({ life: 1.5, lifeJitter: 0.05, size0: 2.4, size1: 1.4, alpha: 0.75, r: 2.6, g: 1.55, b: 0.6, drag: 0, lift: 0, wind: 0, fadeIn: 0.06, fadePow: 1.3, frame: FRAME_DOT, spin: 0 });
const PULSE_CORE = puff({ life: 1.1, lifeJitter: 0.1, size0: 4, size1: 9, alpha: 0.45, r: 2.4, g: 1.5, b: 0.65, drag: 0, lift: 0.2, wind: 0, fadeIn: 0.1, fadePow: 1.6, frame: FRAME_DOT, spin: 0 });
const PULSE_MOTE = puff({ life: 1.8, lifeJitter: 0.3, size0: 0.5, size1: 0.2, alpha: 0.9, r: 2.6, g: 1.7, b: 0.75, drag: 0.8, lift: 1, wind: 0.2, fadeIn: 0.1, fadePow: 1.2, frame: FRAME_TWINKLE, spin: 1.5 });
/** Play-test round 10: a healed man, a few soft green motes rising off him. */
const HEAL_MOTE = puff({ life: 1.4, lifeJitter: 0.3, size0: 0.35, size1: 0.15, alpha: 0.8, r: 0.9, g: 2.4, b: 1.0, drag: 0.8, lift: 1, wind: 0.2, fadeIn: 0.1, fadePow: 1.2, frame: FRAME_TWINKLE, spin: 1.5 });
const DISARM_FLASH = puff({ life: 0.08, lifeJitter: 0.2, size0: 0.3, size1: 0.4, alpha: 1, r: 3, g: 2.6, b: 1.8, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.5, frame: FRAME_DOT, spin: 0 });
/** A shot ringing off wire or steel: a short white-hot flash. */
const METAL_FLASH = puff({ life: 0.1, lifeJitter: 0.2, size0: 0.5, size1: 0.8, alpha: 1, r: 3.2, g: 2.7, b: 1.9, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.5, frame: FRAME_FLASH, spin: 0 });
/** A fire pot bursting on a work: a flash of flame. */
const POT_GLOW = puff({ life: 0.45, lifeJitter: 0.2, size0: 1, size1: 2.2, alpha: 0.8, r: 2.6, g: 1.2, b: 0.3, drag: 1.5, lift: 1.4, wind: 0.2, fadeIn: 0.04, fadePow: 1.3, spin: 1 });
const POT_SMOKE = puff({ life: 3.4, size0: 0.6, size1: 2.8, alpha: 0.42, r: 0.2, g: 0.19, b: 0.18, drag: 1.6, lift: 0.5, wind: 0.8, fadeIn: 0.08, fadePow: 1.3 });

// Bits (debris).
const SPLINTER: DebrisKind = { sx: 0.03, sy: 0.03, sz: 0.3, sizeJitter: 0.45, life: 3.5, r: 0.42, g: 0.3, b: 0.16, shade: 0.2, spin: 12 };
const PLANK: DebrisKind = { sx: 0.1, sy: 0.05, sz: 0.8, sizeJitter: 0.4, life: 5, r: 0.38, g: 0.27, b: 0.14, shade: 0.2, spin: 5 };
const CLOD: DebrisKind = { sx: 0.1, sy: 0.08, sz: 0.1, sizeJitter: 0.45, life: 3, r: 0.17, g: 0.12, b: 0.08, shade: 0.3, spin: 8 };
const SACK: DebrisKind = { sx: 0.22, sy: 0.12, sz: 0.3, sizeJitter: 0.3, life: 5, r: 0.5, g: 0.42, b: 0.28, shade: 0.15, spin: 4 };
const METAL_BIT: DebrisKind = { sx: 0.03, sy: 0.03, sz: 0.25, sizeJitter: 0.5, life: 3.5, r: 0.22, g: 0.21, b: 0.2, shade: 0.2, spin: 10 };
const CHIP: DebrisKind = { sx: 0.06, sy: 0.02, sz: 0.04, sizeJitter: 0.45, life: 2.2, r: 0.7, g: 0.53, b: 0.32, shade: 0.18, spin: 12 };
/** Round 16 (siegelook): chips a sapper knocks off the foot of a stone, brick or earth wall piece, and the dust of his blow. */
const STONE_CHIP: DebrisKind = { sx: 0.07, sy: 0.05, sz: 0.06, sizeJitter: 0.5, life: 2.6, r: 0.42, g: 0.41, b: 0.38, shade: 0.2, spin: 10 };
const SAP_DUST = puff({ life: 1.8, size0: 0.25, size1: 1.3, alpha: 0.3, r: 0.6, g: 0.57, b: 0.52, drag: 2.5, lift: 0.05, wind: 0.5, fadeIn: 0.06, fadePow: 1.6 });

/** A rally's twinkles, the standard's height on a horse (m), and Inspire's rings. */
const FLOURISH_COUNT = 26;
const STANDARD_Y = 4.4;
const RING_DOTS = 44;
const RING_DELAY = 0.28;

/** Linear 0 to 1 channels of a 0xrrggbb colour, sRGB to linear, into `out`. */
function linear(c: number, out: { r: number; g: number; b: number }): void {
  const f = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  out.r = f((c >> 16) & 255);
  out.g = f((c >> 8) & 255);
  out.b = f(c & 255);
}

export class ArmyRecipes {
  /** Rally flourish twinkles per player, in the player's colour (built once). */
  private readonly flourish: PuffKind[] = [];

  constructor(
    private readonly world: World,
    private readonly smoke: Puffs,
    private readonly glow: Puffs,
    private readonly bits: Debris,
    private readonly rng: Rng,
  ) {
    const c = { r: 1, g: 1, b: 1 };
    for (let p = 0; p < world.players.length; p++) {
      linear(world.players[p]!.color, c);
      // The player's colour, lifted toward warm white so it glows on the additive layer.
      this.flourish.push({ ...FLOURISH, r: 0.6 + 2.2 * c.r, g: 0.55 + 2.2 * c.g, b: 0.4 + 2.2 * c.b });
    }
  }

  /** Rally at (x, z) by `owner`'s general: twinkles in the player's colour sweep round the standard and rise; a flash at its top. */
  rally(owner: number, x: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    const top = gy + STANDARD_Y;
    const kind = this.flourish[owner] ?? FLOURISH;
    this.glow.emit(STANDARD_FLASH, x, top + 0.4, z, 0, 0, 0, -1e9);
    const a0 = rng.next() * Math.PI * 2;
    for (let k = 0; k < FLOURISH_COUNT; k++) {
      // One and a half turns of a rising spiral, like a banner swept round overhead.
      const u = k / FLOURISH_COUNT;
      const a = a0 + u * Math.PI * 3;
      const r = 0.6 + 1.4 * u;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const sp = 1.2 + rng.next() * 1.2;
      this.glow.emit(
        kind,
        x + ca * r,
        top - 0.8 + u * 1.6,
        z + sa * r,
        ca * sp - sa * 1.5,
        0.8 + rng.next() * 1.2,
        sa * sp + ca * 1.5,
        -1e9,
        0.8 + rng.next() * 0.5,
        u * 0.35,
      );
    }
    // A little dust kicked up by the horse rearing.
    for (let k = 0; k < 5; k++) {
      const a = rng.next() * Math.PI * 2;
      this.smoke.emit(CAST_DUST, x + Math.cos(a) * 0.8, gy + 0.3, z + Math.sin(a) * 0.8, Math.cos(a) * 1.2, 0.3, Math.sin(a) * 1.2, gy);
    }
  }

  /** Inspire at (x, z): a warm glow at the general and a ring of light running out over the skill's radius, twice. */
  inspire(x: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    const radius = GENERAL_SKILLS.inspire.radius;
    this.glow.emit(PULSE_CORE, x, gy + 2.2, z, 0, 0, 0, -1e9);
    this.glow.emit(PULSE_CORE, x, gy + 2.2, z, 0, 0, 0, -1e9, 0.8, RING_DELAY);
    for (let pulse = 0; pulse < 2; pulse++) {
      const life = PULSE_RING.life;
      // Constant speed (no drag): the ring reaches the radius as it fades.
      const reach = radius * (pulse === 0 ? 1 : 0.8);
      const sp = reach / life;
      for (let k = 0; k < RING_DOTS; k++) {
        const a = ((k + rng.next() * 0.4) / RING_DOTS) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const x0 = x + ca * 1.5;
        const z0 = z + sa * 1.5;
        // Climb or sink at a steady rate toward the ground at the rim, so the ring keeps to the slope.
        const y0 = this.world.surfaceY(x0, z0) + 0.7;
        const y1 = this.world.surfaceY(x0 + ca * reach, z0 + sa * reach) + 0.7;
        this.glow.emit(PULSE_RING, x0, y0, z0, ca * sp, (y1 - y0) / life, sa * sp, -1e9, pulse === 0 ? 1 : 0.8, pulse * RING_DELAY);
      }
    }
    for (let k = 0; k < 14; k++) {
      const a = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * radius * 0.6;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      this.glow.emit(PULSE_MOTE, px, this.world.surfaceY(px, pz) + 1 + rng.next(), pz, 0, 1 + rng.next(), 0, -1e9, 0.8 + rng.next() * 0.4, 0.15 + rng.next() * 0.6);
    }
  }

  /** A man healed at (x, z): three green motes drift up off him. */
  healed(x: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    for (let k = 0; k < 3; k++) {
      const px = x + (rng.next() - 0.5) * 0.6;
      const pz = z + (rng.next() - 0.5) * 0.6;
      this.glow.emit(HEAL_MOTE, px, gy + 1 + rng.next() * 0.6, pz, 0, 0.8 + rng.next() * 0.5, 0, -1e9, 0.8 + rng.next() * 0.4, k * 0.15);
    }
  }

  /**
   * Metsubushi smoke bomb at (x, z), `radius` m wide, standing about `seconds` s: a burst of grey puffs
   * at once, then puffs fed in over its time so the cloud holds its shape until it is gone.
   */
  smokeBomb(x: number, z: number, radius: number, seconds: number): void {
    const rng = this.rng;
    const n = 48;
    const feed = Math.max(0, seconds - 2.5);
    for (let k = 0; k < n; k++) {
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * radius * 0.8;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      const gy = this.world.surfaceY(px, pz);
      const delay = k < 12 ? rng.next() * 0.3 : (k / n) * feed;
      this.smoke.emit(SMOKE_BOMB, px, gy + 0.6 + rng.next() * 1.2, pz, Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9, gy, 0.8 + rng.next() * 0.5, delay);
    }
  }

  /** Forced March cast at (x, z): a stamp of dust round the general. */
  marchCast(x: number, z: number): void {
    const rng = this.rng;
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + rng.next() * 0.4;
      const px = x + Math.cos(a) * 2;
      const pz = z + Math.sin(a) * 2;
      const gy = this.world.surfaceY(px, pz);
      this.smoke.emit(CAST_DUST, px, gy + 0.3, pz, Math.cos(a) * 2, 0.25, Math.sin(a) * 2, gy);
    }
  }

  /** Dust off the feet of a soldier on a forced march at (x, z), heading along (hx, hz). */
  marchDust(x: number, z: number, hx: number, hz: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.smoke.emit(MARCH_DUST, x - hx * 0.4, gy + 0.25, z - hz * 0.4, -hx * 0.6 + (rng.next() - 0.5) * 0.6, 0.15 + rng.next() * 0.25, -hz * 0.6 + (rng.next() - 0.5) * 0.6, gy, 0.8 + rng.next() * 0.5);
  }

  /** A stroke of `stroke` at a field work at (x, z): spade dirt, mallet dust or axe chips. */
  fieldStroke(stroke: FieldStroke, x: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    if (stroke === 'hoe') {
      // A spadeful thrown up and over.
      const a = rng.next() * Math.PI * 2;
      this.smoke.emit(DIG_DIRT, x, gy + 0.2, z, Math.cos(a) * 0.8, 0.9 + rng.next() * 0.6, Math.sin(a) * 0.8, gy);
      for (let k = 0; k < 2; k++) {
        this.bits.emit(CLOD, x, gy + 0.3, z, Math.cos(a) * (0.8 + rng.next()), 2 + rng.next() * 1.5, Math.sin(a) * (0.8 + rng.next()), gy);
      }
    } else if (stroke === 'chop') {
      const a = rng.next() * Math.PI * 2;
      for (let k = 0; k < 2; k++) {
        this.bits.emit(CHIP, x, gy + 0.6, z, Math.cos(a) * (1 + rng.next()), 1.6 + rng.next() * 1.4, Math.sin(a) * (1 + rng.next()), gy);
      }
    } else if (rng.next() < 0.6) {
      this.smoke.emit(WORK_DUST, x, gy + 0.2, z, (rng.next() - 0.5) * 0.6, 0.3 + rng.next() * 0.3, (rng.next() - 0.5) * 0.6, gy, 0.8 + rng.next() * 0.4);
    }
  }

  /**
   * Round 16 (siegelook): a blow of siege work at (x, z), struck along the unit vector (dx, dz). A sapper at
   * the foot of a stone piece knocks chips and dust off it, at a wooden one chips of wood; a ladder maker's
   * mallet raises a little dust and a chip now and then.
   */
  siegeStroke(stroke: SiegeStroke, x: number, z: number, dx: number, dz: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    if (stroke === 'ladder') {
      if (rng.next() < 0.45) this.smoke.emit(WORK_DUST, x, gy + 0.2, z, (rng.next() - 0.5) * 0.6, 0.3 + rng.next() * 0.3, (rng.next() - 0.5) * 0.6, gy, 0.7 + rng.next() * 0.3);
      if (rng.next() < 0.35) this.bits.emit(CHIP, x, gy + 0.35, z, (rng.next() - 0.5) * 2, 1.2 + rng.next(), (rng.next() - 0.5) * 2, gy);
      return;
    }
    // Off the face, back toward the man and to the sides.
    const kind = stroke === 'wood' ? CHIP : STONE_CHIP;
    const n = 1 + (rng.next() < 0.5 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const side = (rng.next() - 0.5) * 2.4;
      const back = 0.6 + rng.next() * 1.2;
      this.bits.emit(kind, x, gy + 0.25 + rng.next() * 0.5, z, -dx * back - dz * side, 1.2 + rng.next() * 1.6, -dz * back + dx * side, gy);
    }
    if (stroke === 'stone' || rng.next() < 0.4) this.smoke.emit(SAP_DUST, x - dx * 0.15, gy + 0.3, z - dz * 0.15, -dx * 0.5 + (rng.next() - 0.5) * 0.4, 0.3 + rng.next() * 0.3, -dz * 0.5 + (rng.next() - 0.5) * 0.4, gy, 0.8 + rng.next() * 0.4);
  }

  /**
   * Round 16 (siegelook): arrows and bullets rattle on the top of a suppressed tower at (x, z), `top` m
   * tall and `size` m wide, of timber (`wood`) or stone: a puff of dust and a chip or a splinter off its
   * parapet, on the side `a` (rad).
   */
  towerPelted(x: number, z: number, top: number, size: number, wood: boolean, a: number): void {
    const rng = this.rng;
    const nx = Math.sin(a);
    const nz = Math.cos(a);
    const r = size * 0.42;
    const px = x + nx * r;
    const pz = z + nz * r;
    const gy = this.world.surfaceY(px, pz);
    const y = this.world.surfaceY(x, z) + top * (0.72 + rng.next() * 0.26);
    this.smoke.emit(SAP_DUST, px, y, pz, nx * 0.6, 0.2 + rng.next() * 0.3, nz * 0.6, gy, 0.7 + rng.next() * 0.5);
    const side = (rng.next() - 0.5) * 2;
    this.bits.emit(wood ? SPLINTER : STONE_CHIP, px, y, pz, nx * (0.8 + rng.next()) - nz * side, 0.6 + rng.next() * 1.2, nz * (0.8 + rng.next()) + nx * side, gy);
  }

  /**
   * A field work of `kind` (null when unknown: timber) struck by `cause` at (x, y, z) for `damage`
   * integrity: splinters and planks off timber, clods and dirt (and burst sacks) off earth, bits and a
   * flash off wire and steel; heavy shot throws a lot, a bolt or a blow a little, arrows and bullets a
   * chip now and then (Effects thins those out). A fire pot adds flame and smoke.
   */
  worksHit(kind: FieldworkKind | null, cause: StructureHitCause, x: number, y: number, z: number, damage: number): void {
    const rng = this.rng;
    const m = kind === null ? 'wood' : worksMaterialOf(kind);
    const gy = this.world.surfaceY(x, z);
    const hy = y > gy + 0.1 && y < gy + 3 ? y : gy + 0.5 + rng.next() * 0.6;
    const heavy = cause === 'stone' || cause === 'roundshot';
    const n = heavy ? Math.round(clamp(damage / 40, 4, 9)) : cause === 'bolt' || cause === 'ram' ? 3 : cause === 'melee' ? 2 : 1;
    const sp = heavy ? 3 : 1.6;
    for (let k = 0; k < n; k++) {
      const a = rng.next() * Math.PI * 2;
      const v = sp * (0.5 + rng.next());
      const vx = Math.cos(a) * v;
      const vz = Math.sin(a) * v;
      const vy = (heavy ? 2.5 : 1.4) + rng.next() * (heavy ? 3 : 1.5);
      if (m === 'wood') this.bits.emit(heavy && k === 0 ? PLANK : SPLINTER, x, hy, z, vx, vy, vz, gy);
      else if (m === 'earth') this.bits.emit(heavy && k === 0 && kind === 'sandbags' ? SACK : CLOD, x, hy, z, vx, vy, vz, gy);
      else this.bits.emit(METAL_BIT, x, hy, z, vx * 0.7, vy * 0.7, vz * 0.7, gy);
    }
    if (m === 'metal') this.glow.emit(METAL_FLASH, x, hy, z, 0, 0, 0, -1e9, heavy ? 1.6 : 1);
    if (heavy) {
      this.smoke.emit(m === 'earth' ? EARTH_BURST : BREAK_DUST, x, hy, z, 0, 0.6, 0, gy, 1.2);
      this.smoke.emit(m === 'earth' ? EARTH_BURST : BREAK_DUST, x + (rng.next() - 0.5), gy + 0.3, z + (rng.next() - 0.5), 0, 0.3, 0, gy, 0.9, 0.08);
    } else if (cause !== 'arrow' && cause !== 'bullet' && cause !== 'sling') {
      this.smoke.emit(m === 'earth' ? DIG_DIRT : WORK_DUST, x, hy, z, (rng.next() - 0.5) * 0.6, 0.4, (rng.next() - 0.5) * 0.6, gy, 0.8);
    }
    if (cause === 'firepot') {
      this.glow.emit(POT_GLOW, x, hy, z, 0, 0.6, 0, -1e9);
      this.smoke.emit(POT_SMOKE, x, hy + 0.3, z, 0, 0.5, 0, gy);
    }
  }

  /** A field work `w` m long, facing `rot`, finished at (x, z): a little dust along it. */
  worksDone(x: number, z: number, w: number, rot: number): void {
    const rng = this.rng;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const n = Math.max(3, Math.min(8, Math.round(w / 1.2)));
    for (let k = 0; k < n; k++) {
      const lx = ((k + 0.5) / n - 0.5) * w;
      const px = x + lx * c;
      const pz = z - lx * s;
      const gy = this.world.surfaceY(px, pz);
      this.smoke.emit(DONE_PUFF, px, gy + 0.3, pz, (rng.next() - 0.5) * 0.8, 0.3, (rng.next() - 0.5) * 0.8, gy);
    }
  }

  /** A field work of `kind` (null when unknown) broke at (x, z), `w` m long, facing `rot`: splinters and planks, clods and sacks, or bent metal. */
  worksBroken(kind: FieldworkKind | null, x: number, z: number, w: number, rot: number): void {
    const rng = this.rng;
    const m = kind === null ? 'wood' : worksMaterialOf(kind);
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const n = Math.max(4, Math.min(12, Math.round(w * 2)));
    for (let k = 0; k < n; k++) {
      const lx = (rng.next() - 0.5) * w;
      const px = x + lx * c;
      const pz = z - lx * s;
      const gy = this.world.surfaceY(px, pz);
      const a = rng.next() * Math.PI * 2;
      const sp = 1 + rng.next() * 2.5;
      const vx = Math.cos(a) * sp;
      const vz = Math.sin(a) * sp;
      const vy = 2 + rng.next() * 3;
      if (m === 'wood') {
        this.bits.emit(k % 4 === 0 ? PLANK : SPLINTER, px, gy + 0.6, pz, vx, vy, vz, gy);
      } else if (m === 'earth') {
        this.bits.emit(k % 3 === 0 && kind === 'sandbags' ? SACK : CLOD, px, gy + 0.4, pz, vx, vy, vz, gy);
      } else {
        this.bits.emit(METAL_BIT, px, gy + 0.4, pz, vx * 0.7, vy * 0.7, vz * 0.7, gy);
      }
      if (k % 2 === 0) this.smoke.emit(m === 'earth' ? EARTH_BURST : BREAK_DUST, px, gy + 0.4, pz, vx * 0.3, 0.4, vz * 0.3, gy);
    }
  }

  /** A trap disarmed at (x, z): the catch sparks and a puff of dust as it is pulled apart. */
  disarm(x: number, z: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(DISARM_FLASH, x, gy + 0.3, z, 0, 0, 0, -1e9);
    this.glow.emit(DISARM_FLASH, x + 0.2, gy + 0.25, z - 0.1, 0, 0, 0, -1e9, 0.8, 0.12);
    for (let k = 0; k < 3; k++) {
      this.smoke.emit(WORK_DUST, x + (rng.next() - 0.5), gy + 0.2, z + (rng.next() - 0.5), (rng.next() - 0.5) * 0.6, 0.3, (rng.next() - 0.5) * 0.6, gy, 1, 0.3);
    }
  }
}
