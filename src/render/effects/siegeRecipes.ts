// Siege effect recipes (docs/TECH.md section 23.4): what a hit on a wall, a collapse, a tower's shot,
// a siege stone, a fire pot, each trap, a capture and a beacon look like, built from puffs, flashes,
// sparks, debris, rolling bodies, render-only flights and lasting sources. Colours are linear.

import { clamp } from '../../core/math';
import type { Rng } from '../../core/rng';
import type { WallMaterial } from '../../data/forts';
import type { Building, City, StructureHitCause } from '../../sim/types';
import type { World } from '../../sim/World';
import { FRAME_DOT, FRAME_FLASH } from './atlas';
import type { Debris, DebrisKind } from './Debris';
import { edgePoint, type EdgePoint } from './econRecipes';
import { EMBER, type Emitters, FLAME, FLAME_CORE, STEAM } from './Fires';
import { burns, faceToward, MATERIAL_LOOK, materialOf, structureTop, type Face, type MaterialLook } from './materials';
import type { Puffs } from './Puffs';
import { puff, type Recipes } from './recipes';
import { ROLL_BOULDER, ROLL_LOG } from './rolling';
import type { Rollers } from './Rollers';
import { FAKE_BOLT, FAKE_POT, type SiegeProjectiles } from './SiegeProjectiles';
import type { Sparks } from './Sparks';
import type { TrapLook } from './trapLooks';
import { STONE_RADIUS } from './weapons';

const GRAVITY = 9.8;
const MATERIALS: readonly WallMaterial[] = ['wood', 'earth', 'mudbrick', 'stone', 'brick', 'concrete', 'sand', 'hesco'];

/** One entry per wall material, made by `make`. */
function byMaterial<T>(make: (m: MaterialLook, id: WallMaterial) => T): Readonly<Record<WallMaterial, T>> {
  const out = {} as Record<WallMaterial, T>;
  for (const id of MATERIALS) out[id] = make(MATERIAL_LOOK[id], id);
  return out;
}

// Dust off a struck face; a big rising column when a structure falls; dust rolling out low and settling.
const HIT_DUST = byMaterial((m) => puff({ life: 3.2, size0: 0.6, size1: 3.2, alpha: 0.5, r: m.dr, g: m.dg, b: m.db, drag: 2.2, lift: -0.05, wind: 0.6, fadeIn: 0.05, fadePow: 1.5 }));
const COLUMN_DUST = byMaterial((m) => puff({ life: 7.5, lifeJitter: 0.25, size0: 2, size1: 9, alpha: 0.55, r: m.dr, g: m.dg, b: m.db, drag: 1.2, lift: 0.25, wind: 0.8, fadeIn: 0.06, fadePow: 1.2, spin: 0.15, big: true }));
const SETTLE_DUST = byMaterial((m) => puff({ life: 5, size0: 1.2, size1: 5, alpha: 0.45, r: m.dr, g: m.dg, b: m.db, drag: 2.4, lift: -0.1, wind: 0.6, fadeIn: 0.05, fadePow: 1.4, big: true }));
// Chips off a hit (long splinters for timber) and rubble of a collapse (planks for timber).
const CHIP = byMaterial((m): DebrisKind =>
  m.splinters
    ? { sx: 0.03, sy: 0.03, sz: 0.34, sizeJitter: 0.45, life: 3.5, r: m.cr, g: m.cg, b: m.cb, shade: 0.2, spin: 12 }
    : { sx: m.chunk * 0.3, sy: m.chunk * 0.24, sz: m.chunk * 0.3, sizeJitter: 0.5, life: 3.5, r: m.cr, g: m.cg, b: m.cb, shade: 0.2, spin: 9 },
);
const RUBBLE = byMaterial((m): DebrisKind =>
  m.splinters
    ? { sx: 0.16, sy: 0.1, sz: 1.3, sizeJitter: 0.4, life: 6, r: m.cr, g: m.cg, b: m.cb, shade: 0.2, spin: 4 }
    : { sx: m.chunk, sy: m.chunk * 0.7, sz: m.chunk * 0.9, sizeJitter: 0.45, life: 6, r: m.cr, g: m.cg, b: m.cb, shade: 0.18, spin: 4 },
);
/** Gates are timber whatever the wall: they splinter. */
const GATE_SPLINTER = CHIP.wood;
const GATE_PLANK = RUBBLE.wood;

const EARTH_CLOD: DebrisKind = { sx: 0.12, sy: 0.09, sz: 0.12, sizeJitter: 0.45, life: 3.5, r: 0.16, g: 0.11, b: 0.07, shade: 0.3, spin: 8 };
const SAND_GRAIN: DebrisKind = { sx: 0.05, sy: 0.04, sz: 0.05, sizeJitter: 0.4, life: 2.2, r: 0.68, g: 0.56, b: 0.34, shade: 0.15, spin: 6 };
const SHARD: DebrisKind = { sx: 0.07, sy: 0.016, sz: 0.06, sizeJitter: 0.4, life: 2.5, r: 0.48, g: 0.17, b: 0.07, shade: 0.25, spin: 14 };
const DROP_STONE: DebrisKind = { sx: 0.3, sy: 0.24, sz: 0.28, sizeJitter: 0.35, life: 4.5, r: 0.36, g: 0.35, b: 0.32, shade: 0.2, spin: 5 };
const STAKE: DebrisKind = { sx: 0.04, sy: 0.04, sz: 0.6, sizeJitter: 0.3, life: 3, r: 0.4, g: 0.3, b: 0.15, shade: 0.2, spin: 9 };
const LEAF: DebrisKind = { sx: 0.13, sy: 0.012, sz: 0.1, sizeJitter: 0.4, life: 3.2, r: 0.1, g: 0.19, b: 0.05, shade: 0.3, spin: 6 };

const STONE_DUST = puff({ life: 4.5, size0: 1, size1: 5, alpha: 0.55, r: 0.44, g: 0.37, b: 0.27, drag: 2, lift: 0.05, wind: 0.6, fadeIn: 0.04, fadePow: 1.4, big: true });
const CRATER_DUST = puff({ life: 5, size0: 0.8, size1: 4, alpha: 0.45, r: 0.42, g: 0.35, b: 0.26, drag: 1.5, lift: 0.35, wind: 0.7, fadeIn: 0.06, fadePow: 1.3 });
const SMALL_PUFF = puff({ life: 1.6, size0: 0.3, size1: 1.4, alpha: 0.42, r: 0.45, g: 0.39, b: 0.3, drag: 2.6, lift: 0.05, wind: 0.5, fadeIn: 0.05, fadePow: 1.7 });
const SAND_DUST = puff({ life: 3, size0: 0.6, size1: 2.6, alpha: 0.5, r: 0.74, g: 0.64, b: 0.44, drag: 2.2, lift: -0.3, wind: 0.5, fadeIn: 0.05, fadePow: 1.5 });
const POT_SMOKE = puff({ life: 4, size0: 0.8, size1: 3.5, alpha: 0.45, r: 0.2, g: 0.19, b: 0.18, drag: 1.6, lift: 0.5, wind: 0.8, fadeIn: 0.08, fadePow: 1.3 });
const BOW_RELEASE = puff({ life: 0.16, size0: 0.95, size1: 0.25, alpha: 0.65, r: 1, g: 0.92, b: 0.69, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.2, frame: FRAME_DOT });
const TOWER_PUFF = puff({ life: 1.4, size0: 0.3, size1: 1.2, alpha: 0.26, r: 0.66, g: 0.64, b: 0.6, drag: 2.5, lift: 0.1, wind: 0.6, fadeIn: 0.05, fadePow: 1.6 });
const TOWER_FLASH = puff({ life: 0.12, lifeJitter: 0.1, size0: 1.3, size1: 1.7, alpha: 0.55, r: 2, g: 0.46, b: 0.045, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.7, frame: FRAME_FLASH, spin: 0 });
const RING_SMOKE = puff({ life: 3, lifeJitter: 0.15, size0: 0.7, size1: 2.8, alpha: 0.32, r: 0.8, g: 0.8, b: 0.78, drag: 1.6, lift: 0.15, wind: 0.9, fadeIn: 0.03, fadePow: 1.2, spin: 0.2, big: true });
const BLAST_COLUMN = puff({ life: 8, lifeJitter: 0.2, size0: 2, size1: 8, alpha: 0.55, r: 0.3, g: 0.26, b: 0.2, drag: 1.4, lift: 0.6, wind: 0.8, fadeIn: 0.04, fadePow: 1.2, spin: 0.15, big: true });
const CITY_SMOKE = puff({ life: 10, lifeJitter: 0.2, size0: 3, size1: 10, alpha: 0.5, r: 0.2, g: 0.19, b: 0.18, drag: 1.2, lift: 0.7, wind: 1, fadeIn: 0.08, fadePow: 1.2, spin: 0.15, big: true });
const TREE_DUST = puff({ life: 4, size0: 1, size1: 4.5, alpha: 0.45, r: 0.38, g: 0.36, b: 0.25, drag: 2, lift: 0.1, wind: 0.7, fadeIn: 0.06, fadePow: 1.4 });
const LOOP_SMOKE = puff({ life: 5, size0: 0.45, size1: 2.6, alpha: 0.5, r: 0.84, g: 0.84, b: 0.82, drag: 2.2, lift: 0.12, wind: 0.8, fadeIn: 0.04, fadePow: 1.25 });

// Light (additive layer).
const POT_FLASH = puff({ life: 0.25, lifeJitter: 0.1, size0: 2.5, size1: 4, alpha: 0.9, r: 3, g: 1.6, b: 0.5, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.6, frame: FRAME_DOT, spin: 0 });
const FIREBALL = puff({ life: 0.55, lifeJitter: 0.2, size0: 1.2, size1: 2.8, alpha: 0.8, r: 2.6, g: 1.2, b: 0.3, drag: 1.5, lift: 1.5, wind: 0.2, fadeIn: 0.05, fadePow: 1.3, spin: 1 });
const BLAST_FLASH = puff({ life: 0.15, lifeJitter: 0.1, size0: 6, size1: 9, alpha: 1, r: 3.4, g: 2.6, b: 1.4, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.6, frame: FRAME_FLASH, spin: 0, big: true });
const BLAST_GLOW = puff({ life: 0.6, lifeJitter: 0.1, size0: 8, size1: 12, alpha: 0.5, r: 2, g: 1, b: 0.35, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 2, frame: FRAME_DOT, spin: 0, big: true });
const LOOP_FLASH = puff({ life: 0.07, lifeJitter: 0.2, size0: 0.9, size1: 1.1, alpha: 1, r: 3.2, g: 2.3, b: 1.1, drag: 0, lift: 0, wind: 0, fadeIn: 0, fadePow: 1.6, frame: FRAME_FLASH, spin: 0 });
const RELEASE_GLOW = puff({ life: 0.3, size0: 0.8, size1: 1.4, alpha: 0.7, r: 2.6, g: 1.3, b: 0.35, drag: 0, lift: 0.5, wind: 0, fadeIn: 0, fadePow: 1.5, frame: FRAME_DOT, spin: 0 });

/** Siege stone sizes relative to a trebuchet's. */
const scaleOfStone = (r: number): number => r / STONE_RADIUS;

export class SiegeRecipes {
  private readonly face: Face = { px: 0, pz: 0, nx: 0, nz: 1, half: 1, depth: 1, tx: 1, tz: 0 };
  private readonly edge: EdgePoint = { x: 0, z: 0, nx: 0, nz: 0 };

  constructor(
    private readonly world: World,
    private readonly smoke: Puffs,
    private readonly glow: Puffs,
    private readonly debris: Debris,
    private readonly sparks: Sparks,
    private readonly combat: Recipes,
    private readonly emitters: Emitters,
    private readonly shots: SiegeProjectiles,
    private readonly rollers: Rollers,
    private readonly rng: Rng,
  ) {}

  // ---- Structures ----

  /**
   * Structure `b` struck at (x, y, z) by `cause` for `damage` integrity: chips, dust, sparks, sprays
   * or splinters by material, off the face nearest (x, z) (a splash reports where it burst).
   * `light` shows a smaller version (a splash neighbour, or a busy frame).
   */
  structureHit(b: Building, cause: StructureHitCause, x: number, y: number, z: number, damage: number, light: boolean, now: number): void {
    const rng = this.rng;
    const mat = materialOf(b);
    const m = MATERIAL_LOOK[mat];
    const f = faceToward(b, x, z, this.face);
    const px = f.px + f.nx * 0.25;
    const pz = f.pz + f.nz * 0.25;
    const gy = this.world.surfaceY(px, pz);
    const top = structureTop(b);
    let hy = y;
    if (!(hy > gy + 0.4 && hy < gy + top + 1)) hy = gy + top * (0.3 + 0.5 * rng.next());
    const gate = b.type === 'gate';
    switch (cause) {
      case 'stone':
      case 'roundshot': {
        const scale = clamp(damage / 150, 0.6, 2.2) * (light ? 0.5 : 1);
        this.heavyHit(mat, m, gate, px, hy, pz, gy, f, scale);
        break;
      }
      case 'ram':
        this.ramHit(mat, gate, px, pz, gy, top, f, light);
        break;
      case 'firepot':
        this.firepotOnWall(b, px, hy, pz, gy, f, light);
        break;
      case 'torch':
        this.torchOnWall(px, hy, pz, f, light, gate || b.type === 'wall' || b.type === 'tower');
        break;
      // A burn tick (play-test round 2): the building's flames show it (Fires.ts).
      case 'fire':
        break;
      case 'bolt': {
        const kind = gate ? GATE_SPLINTER : CHIP[mat];
        this.chips(kind, px, hy, pz, gy, f, gate || m.splinters ? 4 : 3, 1.5);
        this.smoke.emit(HIT_DUST[mat], px, hy, pz, f.nx * 0.8, 0.2, f.nz * 0.8, gy, 0.5);
        // The bolt stays in the face, pointing in and a little down.
        this.shots.stickBolt(px - f.nx * 0.2, hy, pz - f.nz * 0.2, -f.nx * 0.96, -0.28, -f.nz * 0.96, now);
        break;
      }
      default: {
        // Blows and small shot: a chip or two and a little dust.
        const kind = gate ? GATE_SPLINTER : CHIP[mat];
        this.chips(kind, px, cause === 'melee' ? gy + 1 + rng.next() * 0.6 : hy, pz, gy, f, 1 + Math.floor(rng.next() * 2), 1);
        this.smoke.emit(HIT_DUST[mat], px, cause === 'melee' ? gy + 1.1 : hy, pz, f.nx * 0.5, 0.2, f.nz * 0.5, gy, 0.35);
        break;
      }
    }
  }

  /**
   * A torch lands on a face (play-test round 2): a burst of embers and a lick of flame off it, no
   * chips, dust or shake (the fire it lights shows through Fires.ts). `light` throws fewer embers.
   */
  private torchOnWall(px: number, hy: number, pz: number, f: Face, light: boolean, fortification: boolean): void {
    const rng = this.rng;
    this.glow.emit(FLAME, px, hy, pz, f.nx * 0.4, 0.6, f.nz * 0.4, -1e9, light ? 0.5 : fortification ? 1.4 : 0.7);
    if (fortification && !light) {
      // A bright impact splits into two rising tongues along the face of the gate or wall.
      this.glow.emit(FLAME_CORE, px, hy, pz, 0, 0.5, 0, -1e9, 1.8);
      for (let side = -1; side <= 1; side += 2) {
        this.glow.emit(FLAME, px, hy, pz, side * f.tx, 1.5, side * f.tz, -1e9, 1.15, 0.12);
      }
    }
    const n = light ? 3 : 6;
    for (let k = 0; k < n; k++) {
      const out = 0.6 + rng.next() * 1.4;
      const side = (rng.next() - 0.5) * 1.6;
      this.glow.emit(
        EMBER,
        px,
        hy,
        pz,
        f.nx * out + f.tx * side,
        0.8 + rng.next() * 2,
        f.nz * out + f.tz * side,
        -1e9,
        0.8,
      );
    }
  }

  /**
   * Structure `b` falls: a dust column, dust rolling out round its base, rubble in its material's
   * colours (planks for timber), and a fire on what was timber. `light` shows a thinner version (many
   * falling at once). Returns its size factor (shake).
   */
  collapse(b: Building, light: boolean, cause?: StructureHitCause): number {
    const rng = this.rng;
    const mat = materialOf(b);
    const m = MATERIAL_LOOK[mat];
    const gate = b.type === 'gate';
    const w = Math.max(1, b.w);
    const d = Math.max(1, b.d);
    const top = structureTop(b);
    const gy = this.world.surfaceY(b.x, b.z);
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const size = 0.7 + 0.5 * Math.min(1, Math.max(w, d, top) / 12);
    const share = light ? 0.4 : 1;
    // A column of dust over the footprint, a little late as the mass comes down.
    const nCol = Math.round(clamp(Math.round((w + d) * 0.9 * Math.min(1.5, m.dust)), 8, 30) * share);
    for (let k = 0; k < nCol; k++) {
      const lx = (rng.next() - 0.5) * w;
      const lz = (rng.next() - 0.5) * d;
      const x = b.x + lx * c + lz * s;
      const z = b.z - lx * s + lz * c;
      const vx = (lx * c + lz * s) * 0.3 + (rng.next() - 0.5) * 1.2;
      const vz = (-lx * s + lz * c) * 0.3 + (rng.next() - 0.5) * 1.2;
      this.smoke.emit(COLUMN_DUST[mat], x, gy + top * (0.2 + 0.7 * rng.next()), z, vx, 1 + rng.next() * 2.5, vz, gy, size * (0.7 + 0.5 * rng.next()), rng.next() * 0.4);
    }
    // Dust rolling out low round the base.
    const e = this.edge;
    const ew = w + 1;
    const ed = d + 1;
    const per = 2 * (ew + ed);
    const nRing = Math.round(clamp(Math.round(per / 2.5), 8, 26) * share);
    for (let k = 0; k < nRing; k++) {
      edgePoint(ew, ed, ((k + rng.next() * 0.6) / nRing) * per, e);
      const x = b.x + e.x * c + e.z * s;
      const z = b.z - e.x * s + e.z * c;
      const nx = e.nx * c + e.nz * s;
      const nz = -e.nx * s + e.nz * c;
      const sp = 2 + rng.next() * 2.5;
      this.smoke.emit(SETTLE_DUST[mat], x, gy + 0.6, z, nx * sp, 0.3 + rng.next() * 0.4, nz * sp, gy, size, 0.15 + rng.next() * 0.3);
    }
    // Rubble tumbling down and out (a field has none).
    const rubble = gate ? GATE_PLANK : RUBBLE[mat];
    const nRub = b.type === 'farm' ? 0 : Math.round(clamp(Math.round(((w * d * top) / 10) * m.chunks), 12, 48) * share);
    for (let k = 0; k < nRub; k++) {
      const lx = (rng.next() - 0.5) * w;
      const lz = (rng.next() - 0.5) * d;
      const x = b.x + lx * c + lz * s;
      const z = b.z - lx * s + lz * c;
      const ox = lx * c + lz * s;
      const oz = -lx * s + lz * c;
      const ol = Math.sqrt(ox * ox + oz * oz) || 1;
      const out = 0.5 + rng.next() * 2.5;
      this.debris.emit(rubble, x, gy + top * (0.3 + 0.65 * rng.next()), z, (ox / ol) * out + (rng.next() - 0.5), rng.next() * 2.5, (oz / ol) * out + (rng.next() - 0.5), this.world.surfaceY(x, z));
    }
    if (gate) {
      for (let k = 0; k < 10 * share; k++) {
        const a = rng.next() * Math.PI * 2;
        const sp = 1 + rng.next() * 3;
        this.debris.emit(GATE_SPLINTER, b.x, gy + 1 + rng.next() * top * 0.6, b.z, Math.cos(a) * sp, 1 + rng.next() * 3, Math.sin(a) * sp, gy);
      }
    }
    if (cause === 'torch' || cause === 'fire') {
      // Show a burn-down even on stone. Keep the residual fire short and inside the rubble footprint.
      this.emitters.raze(b.x, 0.2, b.z, Math.min(w, d) * 0.35, light ? 3 : 5);
    } else if (burns(b) && b.type !== 'farm') {
      this.emitters.fire(b.x, b.z, Math.max(w, d) * 0.4, 14 + rng.next() * 6, 0.9);
    }
    return size;
  }

  /** A bow leaves a brief non-additive glint at the slit. Only firearms leave smoke and a flash. */
  towerShot(kind: 'arrow' | 'bullet' | 'roundshot', x: number, y: number, z: number, dx: number, dz: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    if (kind === 'arrow') {
      this.smoke.emit(BOW_RELEASE, x, y, z, dx * 6, 0, dz * 6, gy);
      return;
    }
    // Keep the tower readable even when its watch signal and shot overlap.
    this.glow.emit(TOWER_FLASH, x, y, z, 0, 0, 0, -1e9, kind === 'bullet' ? 1 : 1.3);
    if (kind === 'bullet') {
      this.smoke.emit(TOWER_PUFF, x, y, z, dx * 1.5, 0.5, dz * 1.5, gy, 1.8);
      return;
    }
    // A ring of smoke blown out of the embrasure.
    const sx = -dz;
    const sz = dx;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + rng.next() * 0.3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const rx = sx * ca;
      const ry = sa;
      const rz = sz * ca;
      this.smoke.emit(RING_SMOKE, x + dx * 2 + rx * 0.6, y + ry * 0.6, z + dz * 2 + rz * 0.6, rx * 2.4 + dx * 3, ry * 2.4 + 0.3, rz * 2.4 + dz * 3, gy, 0.8);
    }
  }

  // ---- Siege projectiles ----

  /** A siege engine lets fly from (x, z) along (dx, dz): dust off the base of a thrower, a puff in front of a bolt thrower, a glow off a lit pot. */
  engineRelease(kind: 'stone' | 'bolt' | 'firepot', x: number, y: number, z: number, dx: number, dz: number, r: number, baseY = this.world.surfaceY(x, z)): void {
    const rng = this.rng;
    if (kind === 'firepot') {
      this.glow.emit(RELEASE_GLOW, x, y, z, 0, 0, 0, -1e9, 0.7);
      return;
    }
    if (kind === 'bolt') {
      for (let k = 0; k < 2; k++) {
        this.smoke.emit(SMALL_PUFF, x + dx * 0.6, baseY + 0.5, z + dz * 0.6, dx * 1.2 + (rng.next() - 0.5) * 0.6, 0.3, dz * 1.2 + (rng.next() - 0.5) * 0.6, baseY);
      }
      return;
    }
    // The counterweight or the crew's pull drops the frame: dust round the base.
    const scale = scaleOfStone(r);
    const n = 4 + Math.round(3 * scale);
    for (let k = 0; k < n; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 1 + rng.next() * 1.5;
      this.smoke.emit(HIT_DUST.earth, x - dx * 1.5 + Math.cos(a) * 1.5, baseY + 0.4, z - dz * 1.5 + Math.sin(a) * 1.5, Math.cos(a) * sp, 0.3, Math.sin(a) * sp, baseY, 0.6 + 0.3 * scale);
    }
  }

  /** A sling stone striking the ground: a small puff. */
  slingPuff(x: number, z: number): void {
    if (this.combat.isWater(x, z)) {
      this.combat.splash(x, z, false);
      return;
    }
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    for (let k = 0; k < 2; k++) {
      this.smoke.emit(SMALL_PUFF, x, gy + 0.15, z, (rng.next() - 0.5) * 0.9, 0.5 + rng.next() * 0.5, (rng.next() - 0.5) * 0.9, gy, 0.6);
    }
  }

  /** A fire pot bursts at (x, z): a flash, shards, flames splashing out and a short fire patch (steam on water). */
  firepotBurst(x: number, z: number, splash: number): void {
    const rng = this.rng;
    if (this.combat.isWater(x, z)) {
      this.combat.splash(x, z, false);
      const wy = this.combat.surface(x, z);
      for (let k = 0; k < 4; k++) this.smoke.emit(STEAM, x + (rng.next() - 0.5), wy + 0.3, z + (rng.next() - 0.5), 0, 0.8, 0, wy);
      return;
    }
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(POT_FLASH, x, gy + 0.6, z, 0, 0, 0, -1e9);
    for (let k = 0; k < 2; k++) this.glow.emit(FIREBALL, x + (rng.next() - 0.5) * 0.6, gy + 0.5, z + (rng.next() - 0.5) * 0.6, 0, 1, 0, -1e9);
    for (let k = 0; k < 7; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 1.5 + rng.next() * 3;
      this.debris.emit(SHARD, x, gy + 0.3, z, Math.cos(a) * sp, 1.5 + rng.next() * 2.5, Math.sin(a) * sp, gy);
    }
    for (let k = 0; k < 10; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 1.5 + rng.next() * 1.5;
      this.glow.emit(FLAME, x, gy + 0.3, z, Math.cos(a) * sp, 0.5 + rng.next(), Math.sin(a) * sp, -1e9, 0.8 + rng.next() * 0.5);
    }
    for (let k = 0; k < 4; k++) {
      this.smoke.emit(POT_SMOKE, x + (rng.next() - 0.5) * 1.5, gy + 0.8, z + (rng.next() - 0.5) * 1.5, 0, 0.6 + rng.next() * 0.6, 0, gy, 1, 0.1 + rng.next() * 0.3);
    }
    this.emitters.fire(x, z, Math.max(1.2, splash * 0.75), 5.5 + rng.next() * 2.5, 1);
  }

  /**
   * A siege stone of radius `r` lands on open ground at (x, z), flying along (hx, hz) at ground speed
   * `speed`: earth sprays, a dust ring, a rising cloud and the boulder rolling to a stop (a splash on
   * water). Returns its size factor (shake).
   */
  stoneGround(x: number, z: number, r: number, hx: number, hz: number, speed: number, now: number): number {
    const rng = this.rng;
    const scale = scaleOfStone(r);
    if (this.combat.isWater(x, z)) {
      this.combat.splash(x, z, true);
      if (scale > 1.2) this.combat.splash(x + hx, z + hz, true);
      return scale * 0.5;
    }
    const gy = this.world.surfaceY(x, z);
    const root = Math.sqrt(scale);
    const nClod = Math.round(12 + 12 * scale);
    for (let k = 0; k < nClod; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = (1.5 + rng.next() * 3.5) * root;
      this.debris.emit(
        EARTH_CLOD,
        x + (rng.next() - 0.5) * r * 2,
        gy + 0.1,
        z + (rng.next() - 0.5) * r * 2,
        Math.cos(a) * sp + hx * 2,
        (3 + rng.next() * 5) * root,
        Math.sin(a) * sp + hz * 2,
        gy,
      );
    }
    const nDust = Math.round(6 + 5 * scale);
    for (let k = 0; k < nDust; k++) {
      const a = ((k + rng.next()) / nDust) * Math.PI * 2;
      const sp = (2 + rng.next() * 2.5) * root;
      this.smoke.emit(STONE_DUST, x + Math.cos(a) * r, gy + 0.4, z + Math.sin(a) * r, Math.cos(a) * sp, 0.3 + rng.next() * 0.4, Math.sin(a) * sp, gy, 0.7 + 0.35 * scale);
    }
    for (let k = 0; k < 3; k++) {
      this.smoke.emit(CRATER_DUST, x + (rng.next() - 0.5), gy + 0.6, z + (rng.next() - 0.5), hx * 0.6, 1.5 + rng.next() * 2 * root, hz * 0.6, gy, 0.8 + 0.3 * scale, 0.05 * k);
    }
    const roll = Math.min(5, speed * 0.12);
    this.shots.addSpent(x + hx * r, z + hz * r, hx * roll, hz * roll, r, now);
    return scale;
  }

  /** A siege stone that hit a structure drops at its foot (x, z) in a little dust. */
  stoneAtWall(x: number, z: number, r: number, now: number): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    for (let k = 0; k < 3; k++) {
      const a = rng.next() * Math.PI * 2;
      this.smoke.emit(STONE_DUST, x, gy + 0.3, z, Math.cos(a) * 1.5, 0.2, Math.sin(a) * 1.5, gy, 0.5, 0.3);
    }
    if (!this.combat.isWater(x, z)) this.shots.addSpent(x, z, 0, 0, r, now);
  }

  /** A bolt into the ground at (x, z) along (dx, dy, dz): it sticks, with a kick of dirt (or a splash). */
  boltGround(x: number, z: number, dx: number, dy: number, dz: number, now: number): void {
    if (this.combat.isWater(x, z)) {
      this.combat.splash(x, z, false);
      return;
    }
    // Too flat an angle would skid: steepen it.
    if (dy > -0.25) {
      const h = Math.sqrt(dx * dx + dz * dz) || 1;
      const k = Math.sqrt(1 - 0.0625) / h;
      dx *= k;
      dz *= k;
      dy = -0.25;
    }
    this.shots.stickBolt(x, this.world.surfaceY(x, z), z, dx, dy, dz, now);
    this.combat.kick(x, z);
  }

  // ---- Traps ----

  /**
   * Trap of `look` fires at (x, z). `host` is its gate or tower (or null); (ox, oz) points from the
   * defenders out toward the enemies. Returns a shake strength for the blast kinds (else 0).
   */
  trap(look: TrapLook, x: number, z: number, host: Building | null, ox: number, oz: number): number {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    switch (look) {
      case 'pit': {
        for (let k = 0; k < 6; k++) {
          const a = rng.next() * Math.PI * 2;
          const sp = 1 + rng.next() * 2;
          this.smoke.emit(HIT_DUST.earth, x + Math.cos(a) * 0.8, gy + 0.3, z + Math.sin(a) * 0.8, Math.cos(a) * sp, 0.4 + rng.next() * 0.6, Math.sin(a) * sp, gy, 0.8);
        }
        for (let k = 0; k < 5; k++) {
          const a = rng.next() * Math.PI * 2;
          this.debris.emit(STAKE, x + Math.cos(a) * 0.6, gy + 0.3, z + Math.sin(a) * 0.6, Math.cos(a) * 1.5, 2 + rng.next() * 2, Math.sin(a) * 1.5, gy);
        }
        // The cover falls in.
        for (let k = 0; k < 6; k++) {
          const a = rng.next() * Math.PI * 2;
          const d = 1 + rng.next();
          this.debris.emit(EARTH_CLOD, x + Math.cos(a) * d, gy + 0.2, z + Math.sin(a) * d, -Math.cos(a) * 1.2, 0.8, -Math.sin(a) * 1.2, gy - 0.3);
        }
        return 0;
      }
      case 'barrier': {
        for (let k = 0; k < 8; k++) {
          const a = rng.next() * Math.PI * 2;
          const sp = 1 + rng.next() * 2.5;
          this.debris.emit(CHIP.wood, x, gy + 0.8, z, Math.cos(a) * sp, 1.5 + rng.next() * 2, Math.sin(a) * sp, gy);
        }
        for (let k = 0; k < 4; k++) this.smoke.emit(SMALL_PUFF, x + (rng.next() - 0.5) * 2, gy + 0.3, z + (rng.next() - 0.5) * 2, 0, 0.4, 0, gy);
        return 0;
      }
      case 'small': {
        for (let k = 0; k < 3; k++) {
          const px = x + (rng.next() - 0.5) * 3;
          const pz = z + (rng.next() - 0.5) * 3;
          const g = this.world.surfaceY(px, pz);
          this.smoke.emit(SMALL_PUFF, px, g + 0.2, pz, (rng.next() - 0.5) * 0.8, 0.5, (rng.next() - 0.5) * 0.8, g, 0.7, rng.next() * 0.2);
        }
        return 0;
      }
      case 'sand': {
        for (let k = 0; k < 10; k++) {
          const a = ((k + rng.next()) / 10) * Math.PI * 2;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          this.smoke.emit(SAND_DUST, x + ca * 2.2, gy + 0.4, z + sa * 2.2, -ca * 1.2, 0.2, -sa * 1.2, gy - 0.5, 1);
        }
        for (let k = 0; k < 4; k++) this.smoke.emit(SAND_DUST, x + (rng.next() - 0.5), gy + 0.5, z + (rng.next() - 0.5), 0, 1 + rng.next(), 0, gy, 1.2, 0.2);
        for (let k = 0; k < 8; k++) {
          const a = rng.next() * Math.PI * 2;
          this.debris.emit(SAND_GRAIN, x + Math.cos(a) * 1.8, gy + 0.3, z + Math.sin(a) * 1.8, -Math.cos(a) * 1.4, 0.6, -Math.sin(a) * 1.4, gy - 0.4);
        }
        return 0;
      }
      case 'tunnel': {
        for (let k = 0; k < 14; k++) {
          const a = rng.next() * Math.PI * 2;
          const d = 2.5 + rng.next() * 1.5;
          this.debris.emit(EARTH_CLOD, x + Math.cos(a) * d, gy + 0.3, z + Math.sin(a) * d, -Math.cos(a) * 2, 1, -Math.sin(a) * 2, gy - 0.6);
        }
        for (let k = 0; k < 10; k++) {
          const a = rng.next() * Math.PI * 2;
          const d = Math.sqrt(rng.next()) * 3;
          this.smoke.emit(COLUMN_DUST.earth, x + Math.cos(a) * d, gy + 0.8, z + Math.sin(a) * d, Math.cos(a) * 0.6, 1 + rng.next() * 2, Math.sin(a) * 0.6, gy, 0.7, rng.next() * 0.3);
        }
        for (let k = 0; k < 6; k++) {
          const a = ((k + rng.next()) / 6) * Math.PI * 2;
          this.smoke.emit(SETTLE_DUST.earth, x + Math.cos(a) * 3, gy + 0.5, z + Math.sin(a) * 3, Math.cos(a) * 2.5, 0.2, Math.sin(a) * 2.5, gy, 0.8, 0.2);
        }
        return 0.35;
      }
      case 'oil': {
        // From the gate top, over its outer face.
        let px = x - ox * 1.5;
        let pz = z - oz * 1.5;
        let py = gy + 6;
        if (host !== null) {
          const f = faceToward(host, x, z, this.face);
          px = host.x + f.nx * (f.depth + 0.3);
          pz = host.z + f.nz * (f.depth + 0.3);
          py = this.world.surfaceY(host.x, host.z) + structureTop(host) - 0.3;
          ox = f.nx;
          oz = f.nz;
        }
        this.emitters.oil(px, py, pz, ox, oz, 2.6);
        return 0;
      }
      case 'holes': {
        // Through the holes in the gate arch, across the passage.
        const f = this.hostFace(host, x, z, ox, oz);
        const hx = host !== null ? host.x : x - ox;
        const hz = host !== null ? host.z : z - oz;
        const top = host !== null ? structureTop(host) * 0.8 : 5;
        const span = host !== null ? Math.max(1, f.half) * 0.7 : 1.5;
        this.dropStones(6, hx + f.nx * 0.8, this.world.surfaceY(hx, hz) + top, hz + f.nz * 0.8, f.tx, f.tz, span);
        return 0;
      }
      case 'drop': {
        // Tipped over the parapet, along the wall either side of the tower.
        const f = this.hostFace(host, x, z, ox, oz);
        const half = host !== null ? f.depth : 1;
        const hx = host !== null ? host.x : x - ox * 2;
        const hz = host !== null ? host.z : z - oz * 2;
        const top = (host !== null ? structureTop(host) : 7) + this.world.surfaceY(hx, hz);
        this.dropStones(7, hx + f.nx * (half + 0.5), top, hz + f.nz * (half + 0.5), f.tx, f.tz, 3.5);
        for (let k = 0; k < 2; k++) this.smoke.emit(TOWER_PUFF, hx + f.nx * half, top, hz + f.nz * half, f.nx * 0.5, 0.2, f.nz * 0.5, top - 2);
        return 0;
      }
      case 'logs':
      case 'rocks': {
        // Rolled off the tower top (or the trap point) out and down the slope.
        const f = this.hostFace(host, x, z, ox, oz);
        const n = 2 + (rng.next() < 0.5 ? 1 : 0);
        let sx = x - f.nx * 1.5;
        let sz = z - f.nz * 1.5;
        let sy = gy + 1.5;
        if (host !== null) {
          sx = host.x + f.nx * (f.depth + 0.6);
          sz = host.z + f.nz * (f.depth + 0.6);
          sy = this.world.surfaceY(host.x, host.z) + structureTop(host) + 0.3;
        }
        for (let k = 0; k < n; k++) {
          const s = (k - (n - 1) / 2) * 1.6 + (rng.next() - 0.5) * 0.6;
          const out = 2 + rng.next() * 1.5;
          this.rollers.spawn(
            look === 'logs' ? ROLL_LOG : ROLL_BOULDER,
            sx + f.tx * s,
            sy + rng.next() * 0.3,
            sz + f.tz * s,
            f.nx * out + f.tx * (rng.next() - 0.5),
            0.5 + rng.next(),
            f.nz * out + f.tz * (rng.next() - 0.5),
          );
        }
        return 0;
      }
      case 'firepots':
      case 'bolts': {
        let sx = x - ox * 4;
        let sz = z - oz * 4;
        let sy = gy + 2;
        if (host !== null) {
          const half = faceToward(host, x, z, this.face).depth;
          sx = host.x + this.face.nx * half;
          sz = host.z + this.face.nz * half;
          sy = this.world.surfaceY(host.x, host.z) + structureTop(host) * (look === 'bolts' ? 0.7 : 1);
        }
        const pots = look === 'firepots';
        for (let k = 0; k < 3; k++) {
          const a = rng.next() * Math.PI * 2;
          const d = Math.sqrt(rng.next()) * (pots ? 3 : 2);
          const tx = x + Math.cos(a) * d;
          const tz = z + Math.sin(a) * d;
          const ty = this.world.surfaceY(tx, tz);
          const T = pots ? 0.9 + rng.next() * 0.4 : 0.25 + rng.next() * 0.15;
          this.shots.launch(pots ? FAKE_POT : FAKE_BOLT, sx, sy, sz, tx, pots ? ty : ty + 0.05, tz, T, k * (pots ? 0.25 : 0.35));
        }
        return 0;
      }
      case 'grape': {
        let mx = x - ox * 6;
        let mz = z - oz * 6;
        if (host !== null) {
          const half = faceToward(host, x, z, this.face).depth;
          mx = host.x + this.face.nx * (half + 0.5);
          mz = host.z + this.face.nz * (half + 0.5);
          ox = this.face.nx;
          oz = this.face.nz;
        }
        const my = this.world.surfaceY(mx, mz) + 1.6;
        this.combat.cannonShot(mx, my, mz, ox, oz);
        this.combat.canisterCone(mx, mz, Math.atan2(ox, oz));
        return 0.55;
      }
      case 'loopholes': {
        let fx = x - ox * 4;
        let fz = z - oz * 4;
        let base = gy;
        let top = 5;
        let half = 1.5;
        if (host !== null) {
          const f = faceToward(host, x, z, this.face);
          fx = host.x + f.nx * (f.depth + 0.1);
          fz = host.z + f.nz * (f.depth + 0.1);
          base = this.world.surfaceY(host.x, host.z);
          top = structureTop(host);
          half = f.half;
          ox = f.nx;
          oz = f.nz;
        }
        const tx = -oz;
        const tz = ox;
        for (let k = 0; k < 4; k++) {
          const s = (rng.next() - 0.5) * 1.6 * half;
          const py = base + top * (0.45 + 0.4 * rng.next());
          this.muzzle(fx + tx * s, py, fz + tz * s, ox, oz, k * 0.18 + rng.next() * 0.1, base);
        }
        return 0;
      }
      case 'blast':
        return this.explosion(x, z, 1.2);
      case 'drawbridge': {
        const tx = -oz;
        const tz = ox;
        for (let k = 0; k < 8; k++) {
          const s = (rng.next() - 0.5) * 5;
          this.smoke.emit(HIT_DUST.earth, x + tx * s, gy + 0.4, z + tz * s, ox * (1.5 + rng.next() * 2), 0.4, oz * (1.5 + rng.next() * 2), gy, 1);
        }
        for (let k = 0; k < 10; k++) {
          const s = (rng.next() - 0.5) * 4;
          this.debris.emit(GATE_SPLINTER, x + tx * s, gy + 0.5, z + tz * s, ox * 2 + (rng.next() - 0.5) * 2, 2 + rng.next() * 3, oz * 2 + (rng.next() - 0.5) * 2, gy);
        }
        return 0.2;
      }
    }
  }

  /** A powder blast at (x, z): a flash, a fireball, a dark column, a ring of dust, clods and sparks. Returns a shake strength. */
  explosion(x: number, z: number, scale: number): number {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    this.glow.emit(BLAST_FLASH, x, gy + 1.2, z, 0, 0, 0, -1e9, scale);
    this.glow.emit(BLAST_GLOW, x, gy + 2, z, 0, 0, 0, -1e9, scale);
    for (let k = 0; k < 4; k++) this.glow.emit(FIREBALL, x + (rng.next() - 0.5) * 1.5, gy + 1, z + (rng.next() - 0.5) * 1.5, (rng.next() - 0.5) * 2, 2 + rng.next() * 2, (rng.next() - 0.5) * 2, -1e9, 1.4 * scale);
    for (let k = 0; k < 10; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 0.5 + rng.next();
      this.smoke.emit(BLAST_COLUMN, x + Math.cos(a), gy + 1, z + Math.sin(a), Math.cos(a) * sp, 3 + rng.next() * 4, Math.sin(a) * sp, gy, scale * (0.7 + 0.4 * rng.next()), rng.next() * 0.15);
    }
    for (let k = 0; k < 10; k++) {
      const a = ((k + rng.next()) / 10) * Math.PI * 2;
      const sp = 3 + rng.next() * 3;
      this.smoke.emit(STONE_DUST, x + Math.cos(a) * 1.5, gy + 0.4, z + Math.sin(a) * 1.5, Math.cos(a) * sp, 0.3, Math.sin(a) * sp, gy, scale);
    }
    for (let k = 0; k < 18; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 2 + rng.next() * 4;
      this.debris.emit(EARTH_CLOD, x, gy + 0.3, z, Math.cos(a) * sp, 5 + rng.next() * 5, Math.sin(a) * sp, gy);
    }
    for (let k = 0; k < 10; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = 4 + rng.next() * 6;
      this.sparks.emit(x, gy + 0.8, z, Math.cos(a) * sp, 3 + rng.next() * 5, Math.sin(a) * sp, 0.3 + rng.next() * 0.4);
    }
    return 0.6 * scale;
  }

  // ---- Capture, victory and signals ----

  /** A city taken or destroyed at its Town Hall (x, z): a burst of smoke and embers over it. */
  cityBurst(x: number, z: number, big: boolean): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    const n = big ? 16 : 10;
    for (let k = 0; k < n; k++) {
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * 5;
      this.smoke.emit(CITY_SMOKE, x + Math.cos(a) * d, gy + 6 + rng.next() * 4, z + Math.sin(a) * d, Math.cos(a) * 0.8, 1.5 + rng.next() * 2, Math.sin(a) * 0.8, gy, big ? 1.2 : 0.9, rng.next() * 0.6);
    }
    const m = big ? 40 : 24;
    for (let k = 0; k < m; k++) {
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * 6;
      this.glow.emit(EMBER, x + Math.cos(a) * d, gy + 4 + rng.next() * 5, z + Math.sin(a) * d, (rng.next() - 0.5) * 2, 2 + rng.next() * 3, (rng.next() - 0.5) * 2, -1e9, 1.2, rng.next() * 1.2);
    }
  }

  /** A destroyed capital burns for a while: razing fires on its Town Hall and the buildings nearest it. */
  razeCity(city: City): void {
    const rng = this.rng;
    const list = this.world.buildings;
    let lit = 0;
    const th = this.world.getBuilding(city.townHall);
    if (th !== undefined) {
      this.emitters.raze(th.x, 0.25, th.z, Math.max(th.w, th.d) * 0.35, 12 + rng.next() * 6);
      lit++;
    }
    // Then up to 7 more of its buildings, the first ones found within 60 m of the hall.
    for (let i = 0; i < list.length && lit < 8; i++) {
      const b = list[i]!;
      if (b.city !== city.id || b.id === city.townHall) continue;
      const dx = b.x - city.x;
      const dz = b.z - city.z;
      if (dx * dx + dz * dz > 3600) continue;
      this.emitters.raze(b.x, 0.12, b.z, Math.max(b.w, b.d) * 0.3, 6 + rng.next() * 4);
      lit++;
    }
  }

  /** A hidden castle is revealed: dust and leaves as the screening trees round it fall. */
  castleDust(b: Building): void {
    const rng = this.rng;
    const trees = this.world.map.trees;
    const r = Math.max(b.w, b.d) * 0.5 + 18;
    const r2 = r * r;
    let n = 0;
    for (let i = 0; i < trees.length && n < 16; i++) {
      const t = trees[i]!;
      const dx = t.x - b.x;
      const dz = t.z - b.z;
      if (dx * dx + dz * dz > r2) continue;
      n++;
      const gy = this.world.surfaceY(t.x, t.z);
      const delay = rng.next() * 1.5;
      for (let k = 0; k < 3; k++) {
        this.smoke.emit(TREE_DUST, t.x + (rng.next() - 0.5) * 2, gy + 0.6, t.z + (rng.next() - 0.5) * 2, (rng.next() - 0.5) * 1.5, 0.5 + rng.next() * 0.5, (rng.next() - 0.5) * 1.5, gy, 1, delay + k * 0.1);
      }
      for (let k = 0; k < 3; k++) {
        this.debris.emit(LEAF, t.x + (rng.next() - 0.5) * 2, gy + 4 + rng.next() * 3 * t.scale, t.z + (rng.next() - 0.5) * 2, (rng.next() - 0.5) * 1.5, rng.next(), (rng.next() - 0.5) * 1.5, gy);
      }
    }
    if (n > 0) return;
    // No trees left near it: a ring of dust round the castle.
    const gy = this.world.surfaceY(b.x, b.z);
    const ring = Math.max(b.w, b.d) * 0.8 + 3;
    for (let k = 0; k < 12; k++) {
      const a = ((k + rng.next()) / 12) * Math.PI * 2;
      this.smoke.emit(TREE_DUST, b.x + Math.cos(a) * ring, gy + 0.6, b.z + Math.sin(a) * ring, Math.cos(a), 0.5, Math.sin(a), gy, 1.2, rng.next() * 0.8);
    }
  }

  /** A beacon flares on top of watch fort or tower `b` for a few seconds. */
  beacon(b: Building, delay: number): void {
    const gy = this.world.surfaceY(b.x, b.z);
    // Each further fort lights a moment later: the alarm runs down the chain.
    this.emitters.beacon(b.x, gy + structureTop(b) + 0.5, b.z, 5, delay);
  }

  // ---- Helpers ----

  private heavyHit(mat: WallMaterial, m: MaterialLook, gate: boolean, x: number, y: number, z: number, gy: number, f: Face, scale: number): void {
    const rng = this.rng;
    const chips = Math.round((6 + 6 * scale) * m.chunks);
    this.chips(gate ? GATE_SPLINTER : CHIP[mat], x, y, z, gy, f, chips, 1 + scale);
    const dust = Math.round((4 + 3 * scale) * m.dust);
    for (let k = 0; k < dust; k++) {
      const sp = 1 + rng.next() * 2;
      const s = (rng.next() - 0.5) * 2.5;
      this.smoke.emit(
        HIT_DUST[mat],
        x + f.tx * s * 0.4,
        y + (rng.next() - 0.5) * 0.8,
        z + f.tz * s * 0.4,
        f.nx * sp + f.tx * s,
        0.2 + rng.next() * 0.6,
        f.nz * sp + f.tz * s,
        gy,
        0.7 + 0.3 * scale,
      );
    }
    // Dust sliding down the face and settling at the foot.
    for (let k = 0; k < 2; k++) {
      this.smoke.emit(SETTLE_DUST[mat], x + f.tx * (rng.next() - 0.5) * 2, gy + 0.6, z + f.tz * (rng.next() - 0.5) * 2, f.nx * 1.2, 0.1, f.nz * 1.2, gy, 0.5 + 0.2 * scale, 0.3 + rng.next() * 0.3);
    }
    if (m.sparks && !gate) this.combat.spark(x, y, z, f.nx, f.nz);
    if (m.spray) {
      const grain = mat === 'sand' ? SAND_GRAIN : EARTH_CLOD;
      const n = Math.round(6 + 4 * scale);
      for (let k = 0; k < n; k++) {
        this.debris.emit(grain, x, y, z, f.nx * (1 + rng.next() * 2) + (rng.next() - 0.5) * 2, 4 + rng.next() * 4, f.nz * (1 + rng.next() * 2) + (rng.next() - 0.5) * 2, gy);
      }
    }
  }

  private ramHit(mat: WallMaterial, gate: boolean, x: number, z: number, gy: number, top: number, f: Face, light: boolean): void {
    const rng = this.rng;
    const n = light ? 3 : 6;
    for (let k = 0; k < n; k++) {
      const s = (rng.next() - 0.5) * 2;
      this.smoke.emit(HIT_DUST[mat], x + f.tx * s, gy + 0.6, z + f.tz * s, f.nx * (0.8 + rng.next() * 1.5) + f.tx * s, 0.3 + rng.next() * 0.4, f.nz * (0.8 + rng.next() * 1.5) + f.tz * s, gy, 0.8);
    }
    this.chips(gate ? GATE_SPLINTER : CHIP[mat], x, gy + 1.2, z, gy, f, gate ? 6 : 4, 1.5);
    // Shaken loose from above.
    for (let k = 0; k < 2; k++) {
      this.debris.emit(gate ? GATE_SPLINTER : CHIP[mat], x + f.tx * (rng.next() - 0.5) * 2, gy + top * 0.9, z + f.tz * (rng.next() - 0.5) * 2, f.nx * 0.3, 0, f.nz * 0.3, gy);
    }
  }

  private firepotOnWall(b: Building, x: number, y: number, z: number, gy: number, f: Face, light: boolean): void {
    const rng = this.rng;
    this.glow.emit(POT_FLASH, x, y, z, 0, 0, 0, -1e9, light ? 0.6 : 1);
    const n = light ? 4 : 8;
    for (let k = 0; k < n; k++) {
      const s = (rng.next() - 0.5) * 2;
      this.glow.emit(FLAME, x + f.tx * s * 0.5, y, z + f.tz * s * 0.5, f.tx * s * 1.5 + f.nx * 0.5, 0.5 + rng.next(), f.tz * s * 1.5 + f.nz * 0.5, -1e9, 0.8);
    }
    for (let k = 0; k < 5; k++) {
      this.debris.emit(SHARD, x, y, z, f.nx * (1 + rng.next() * 2) + (rng.next() - 0.5) * 2, 1 + rng.next() * 2, f.nz * (1 + rng.next() * 2) + (rng.next() - 0.5) * 2, gy);
    }
    for (let k = 0; k < 3; k++) this.smoke.emit(POT_SMOKE, x, y + 0.5, z, f.nx * 0.5, 0.6, f.nz * 0.5, gy, 0.8, rng.next() * 0.2);
    if (light) return;
    // Burning oil runs down to the foot of the wall; timber catches for longer.
    const long = burns(b);
    this.emitters.fire(x + f.nx * 0.8, z + f.nz * 0.8, 1.2, long ? 9 : 5, long ? 1 : 0.8);
  }

  /** `n` chips of `kind` off a face at (x, y, z), thrown out along its normal at about `speed` m/s. */
  private chips(kind: DebrisKind, x: number, y: number, z: number, gy: number, f: Face, n: number, speed: number): void {
    const rng = this.rng;
    for (let k = 0; k < n; k++) {
      const out = speed * (1 + rng.next() * 2.5);
      const side = (rng.next() - 0.5) * 3;
      this.debris.emit(
        kind,
        x + f.tx * (rng.next() - 0.5) * 0.6,
        y + (rng.next() - 0.5) * 0.5,
        z + f.tz * (rng.next() - 0.5) * 0.6,
        f.nx * out + f.tx * side,
        1 + rng.next() * 3,
        f.nz * out + f.tz * side,
        gy,
      );
    }
  }

  /** `n` stones dropped from (x, y, z), spread `span` m either way along (tx, tz), with dust where they land. */
  private dropStones(n: number, x: number, y: number, z: number, tx: number, tz: number, span: number): void {
    const rng = this.rng;
    for (let k = 0; k < n; k++) {
      const s = (rng.next() * 2 - 1) * span;
      const px = x + tx * s;
      const pz = z + tz * s;
      const gy = this.world.surfaceY(px, pz);
      this.debris.emit(DROP_STONE, px, y, pz, (rng.next() - 0.5) * 0.6, -0.5 - rng.next(), (rng.next() - 0.5) * 0.6, gy);
      // Dust where it lands, after the fall.
      const fall = Math.sqrt((2 * Math.max(0.2, y - gy)) / GRAVITY);
      this.smoke.emit(HIT_DUST.stone, px, gy + 0.3, pz, (rng.next() - 0.5) * 1.5, 0.3, (rng.next() - 0.5) * 1.5, gy, 0.7, fall * 0.85);
    }
  }

  /** A hand gun's flash and smoke at (x, y, z) firing along (dx, dz), `delay` s from now. */
  private muzzle(x: number, y: number, z: number, dx: number, dz: number, delay: number, gy: number): void {
    const rng = this.rng;
    this.glow.emit(LOOP_FLASH, x + dx * 0.3, y, z + dz * 0.3, 0, 0, 0, -1e9, 1, delay);
    for (let k = 0; k < 3; k++) {
      const sp = 1.6 + k * 1.5 + rng.next();
      this.smoke.emit(LOOP_SMOKE, x + dx * k * 0.2, y, z + dz * k * 0.2, dx * sp + (rng.next() - 0.5) * 0.6, 0.2 + rng.next() * 0.3, dz * sp + (rng.next() - 0.5) * 0.6, gy, 0.8, delay);
    }
  }

  /** The face of `host` toward (x, z), or (without a host) a face looking out along (ox, oz). */
  private hostFace(host: Building | null, x: number, z: number, ox: number, oz: number): Face {
    const f = this.face;
    if (host !== null) return faceToward(host, x, z, f);
    f.px = x;
    f.pz = z;
    f.nx = ox;
    f.nz = oz;
    f.tx = -oz;
    f.tz = ox;
    f.half = 1;
    f.depth = 1;
    return f;
  }
}
