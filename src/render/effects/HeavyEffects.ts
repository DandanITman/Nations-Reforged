// Heavy shot (play-test round 8, "you should feel and see the cannon travel and destroy a bit of
// terrain or part of a building or wall with physics"). On top of the dust and debris of recipes.ts and
// siegeRecipes.ts: a blob under each ball and stone in flight, a blast mark in front of a gun, craters
// and gouges where shot strikes and skips with a fountain of earth and clods that bounce on the
// heightfield, chunks of masonry or timber knocked off a struck wall (with a scar left on its face),
// more falling when a piece cracks or breaches, and rubble that lies a good while round a razed piece.
// Render only: reads the world, never writes the sim, the heightfield or the nav grid. Fixed pools.

import type * as THREE from 'three';
import { clamp } from '../../core/math';
import type { Rng } from '../../core/rng';
import type { WallMaterial } from '../../data/forts';
import { terrainAt } from '../../sim/map/heightfield';
import { TerrainKind } from '../../sim/map/types';
import type { Building, Projectile, StructureHitCause } from '../../sim/types';
import type { World } from '../../sim/World';
import { type ChunkKind, Chunks, SHAPE_BLOCK, SHAPE_LUMP } from './Chunks';
import { Craters, MARK_CRATER, MARK_GOUGE, MARK_MUZZLE, MARK_SCORCH, ShotShadows } from './Craters';
import { burns, faceToward, MATERIAL_LOOK, materialOf, structureTop, type Face } from './materials';
import type { Puffs } from './Puffs';
import { puff } from './recipes';
import { Scars } from './Scars';

/** Physics chunks at once (clods, masonry, timber and rubble share the pool). */
export const CHUNK_CAP = 300;

const MATERIALS: readonly WallMaterial[] = ['wood', 'earth', 'mudbrick', 'stone', 'brick', 'concrete', 'sand', 'hesco'];

/** Hit chunks lie this long (s); clods less, rubble of a collapse much longer. */
const HIT_REST = 25;
const CLOD_REST = 14;
const RUBBLE_REST = 80;

function byMaterial<T>(make: (id: WallMaterial) => T): Readonly<Record<WallMaterial, T>> {
  const out = {} as Record<WallMaterial, T>;
  for (const id of MATERIALS) out[id] = make(id);
  return out;
}

/** A piece knocked out of a face: cut blocks for masonry, splintered planks for timber, lumps for earth. */
const HIT_CHUNK = byMaterial((id): ChunkKind => {
  const m = MATERIAL_LOOK[id];
  if (m.splinters) return { shape: SHAPE_BLOCK, sx: 0.09, sy: 0.07, sz: 0.75, sizeJitter: 0.4, r: m.cr, g: m.cg, b: m.cb, shade: 0.2, spin: 9, rest: HIT_REST };
  if (m.spray) return { shape: SHAPE_LUMP, sx: m.chunk * 0.7, sy: m.chunk * 0.55, sz: m.chunk * 0.7, sizeJitter: 0.4, r: m.cr, g: m.cg, b: m.cb, shade: 0.25, spin: 7, rest: CLOD_REST };
  return { shape: SHAPE_BLOCK, sx: m.chunk * 0.55, sy: m.chunk * 0.38, sz: m.chunk * 0.45, sizeJitter: 0.45, r: m.cr, g: m.cg, b: m.cb, shade: 0.2, spin: 7, rest: HIT_REST };
});
/** Rubble of a collapse: big blocks and beams, rough lumps for earth. */
const RUBBLE_CHUNK = byMaterial((id): ChunkKind => {
  const m = MATERIAL_LOOK[id];
  if (m.splinters) return { shape: SHAPE_BLOCK, sx: 0.2, sy: 0.16, sz: 1.7, sizeJitter: 0.35, r: m.cr, g: m.cg, b: m.cb, shade: 0.2, spin: 4, rest: RUBBLE_REST };
  if (m.spray) return { shape: SHAPE_LUMP, sx: m.chunk * 1.3, sy: m.chunk, sz: m.chunk * 1.3, sizeJitter: 0.4, r: m.cr, g: m.cg, b: m.cb, shade: 0.25, spin: 4, rest: RUBBLE_REST };
  return { shape: SHAPE_BLOCK, sx: m.chunk, sy: m.chunk * 0.7, sz: m.chunk * 0.85, sizeJitter: 0.4, r: m.cr, g: m.cg, b: m.cb, shade: 0.18, spin: 4, rest: RUBBLE_REST };
});
/** Scar colours: a dark hole and the freshly broken rim (lighter than the weathered face). */
const SCAR_LOOK = byMaterial((id): readonly number[] => {
  const m = MATERIAL_LOOK[id];
  const k = m.splinters ? 1.5 : 1.25;
  return [m.cr * 0.18, m.cg * 0.17, m.cb * 0.16, Math.min(1, m.cr * k), Math.min(1, m.cg * k), Math.min(1, m.cb * k)];
});
const GATE_HIT = HIT_CHUNK.wood;
const GATE_RUBBLE = RUBBLE_CHUNK.wood;

/** Clods of earth (and sand) thrown by shot striking the ground. */
const CLOD: ChunkKind = { shape: SHAPE_LUMP, sx: 0.17, sy: 0.12, sz: 0.16, sizeJitter: 0.45, r: 0.15, g: 0.1, b: 0.06, shade: 0.3, spin: 8, rest: CLOD_REST };
const SAND_CLOD: ChunkKind = { ...CLOD, sx: 0.1, sy: 0.07, sz: 0.1, r: 0.6, g: 0.49, b: 0.3, shade: 0.15 };
const ROCK_CHIP: ChunkKind = { ...CLOD, shape: SHAPE_BLOCK, sx: 0.12, sy: 0.08, sz: 0.1, r: 0.33, g: 0.32, b: 0.3, shade: 0.2 };

/** Earth thrown up in a fountain that falls back (lift is gravity), and a low dust skirt. */
const DIRT_FOUNTAIN = puff({ life: 1.7, lifeJitter: 0.3, size0: 0.3, size1: 1.1, alpha: 0.8, r: 0.19, g: 0.14, b: 0.09, drag: 0.5, lift: -8.5, wind: 0.1, fadeIn: 0, fadePow: 1.5, spin: 1 });
const SAND_FOUNTAIN = { ...DIRT_FOUNTAIN, r: 0.62, g: 0.53, b: 0.36, alpha: 0.65 };
const DUST_SKIRT = puff({ life: 4.5, size0: 0.8, size1: 4.2, alpha: 0.42, r: 0.42, g: 0.35, b: 0.26, drag: 2.8, lift: 0.03, wind: 0.6, fadeIn: 0.04, fadePow: 1.4, big: true });

/** Ground hit kinds. */
export const HIT_BALL = 0;
export const HIT_SKIP = 1;

export class HeavyEffects {
  readonly chunks: Chunks;
  readonly craters: Craters;
  readonly shadows: ShotShadows;
  readonly scars: Scars;
  /** Radius (m) of a siege stone in flight, by projectile id (set by the owner; trebuchet size by default). */
  stoneRadius: (id: number) => number = () => 0.3;

  private readonly face: Face = { px: 0, pz: 0, nx: 0, nz: 1, half: 1, depth: 1, tx: 1, tz: 0 };
  private readonly stoneR = (id: number): number => this.stoneRadius(id);

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly rng: Rng,
    private readonly smoke: Puffs,
  ) {
    this.chunks = new Chunks(scene, CHUNK_CAP, world.map, rng);
    this.craters = new Craters(scene, world);
    this.shadows = new ShotShadows(scene, world);
    this.scars = new Scars(scene, world);
  }

  update(dt: number): void {
    this.chunks.update(dt);
    this.craters.update(dt);
    this.scars.update(dt);
  }

  /** Draw everything (none of it while `visible` is false: strategic zoom). */
  write(visible: boolean, projectiles: readonly Projectile[], alpha: number, camX: number, camY: number, camZ: number, mask: Uint8Array | null): void {
    this.chunks.write(visible);
    this.craters.write(visible);
    this.scars.write(visible);
    this.shadows.write(projectiles, alpha, camX, camY, camZ, this.stoneR, visible, mask);
  }

  dispose(): void {
    this.chunks.dispose();
    this.craters.dispose();
    this.shadows.dispose();
    this.scars.dispose();
  }

  // ---- Ground ----

  /** A gun fired from (x, z) along (dx, dz): a flattened, singed patch in front of the muzzle. */
  muzzleBlast(x: number, z: number, dx: number, dz: number, big: boolean): void {
    const r = big ? 2.4 : 1.7;
    this.craters.add(MARK_MUZZLE, x + dx * (r + 0.6), z + dz * (r + 0.6), r, dx, dz);
  }

  /**
   * Round shot strikes the ground at (x, z) flying along the unit (hx, hz): a crater where it ends
   * (HIT_BALL) or a gouge where it skips on (HIT_SKIP), a fountain of earth and clods that bounce and lie.
   * `view` (1 near, more from far off: RoundShot viewScale) grows the earth and dust so a far hit reads
   * (play-test round 12); the crater grows a little with it.
   */
  shotGround(kind: number, x: number, z: number, hx: number, hz: number, view = 1): void {
    if (this.wet(x, z)) return;
    const skip = kind === HIT_SKIP;
    const mark = Math.sqrt(view);
    this.craters.add(skip ? MARK_GOUGE : MARK_CRATER, x, z, (skip ? 0.7 : 1.1) * mark, hx, hz);
    this.earth(x, z, hx, hz, skip ? 0.8 : 1.2, skip ? 1.4 : 0.6, view);
  }

  /** A siege stone of radius `r` lands on open ground at (x, z) flying along (hx, hz). */
  stoneGround(x: number, z: number, r: number, hx: number, hz: number): void {
    if (this.wet(x, z)) return;
    const scale = clamp(r / 0.3, 0.4, 2.5);
    this.craters.add(MARK_CRATER, x, z, 0.9 + 1.5 * r * Math.sqrt(scale), hx, hz);
    this.earth(x, z, hx, hz, 0.8 + 0.6 * scale, 0.5);
  }

  /** Fire or powder burst at (x, z): a scorch mark `r` m across. */
  scorch(x: number, z: number, r: number): void {
    this.craters.add(MARK_SCORCH, x, z, r, 0, 0);
  }

  // ---- Structures ----

  /**
   * Structure `b` struck at (x, y, z) by `cause` for `damage`: chunks knocked off the face toward the
   * shooter, a scar on wall pieces, and more masonry falling when the piece cracks or breaches. `light`
   * throws fewer (a splash neighbour, a busy frame).
   */
  structureHit(b: Building, cause: StructureHitCause, x: number, y: number, z: number, damage: number, light: boolean): void {
    const heavy = cause === 'roundshot' || cause === 'stone';
    if (!heavy && cause !== 'bolt' && cause !== 'ram') return;
    const rng = this.rng;
    const mat = materialOf(b);
    const gate = b.type === 'gate';
    const f = faceToward(b, x, z, this.face);
    const gy = this.world.surfaceY(f.px, f.pz);
    const top = structureTop(b);
    let hy = y;
    if (!(hy > gy + 0.4 && hy < gy + top + 1)) hy = gy + top * (0.3 + 0.5 * rng.next());
    hy = Math.min(hy, gy + Math.max(0.5, top - 0.2));
    const kind = gate ? GATE_HIT : HIT_CHUNK[mat];
    const scale = heavy ? clamp(damage / 150, 0.6, 2.2) : cause === 'ram' ? 0.8 : 0.35;
    let n: number;
    if (heavy) n = Math.round((3 + 3 * scale) * MATERIAL_LOOK[mat].chunks);
    else n = cause === 'ram' ? 2 : 1;
    if (light) n = Math.ceil(n * 0.4);
    const px = f.px + f.nx * 0.2;
    const pz = f.pz + f.nz * 0.2;
    for (let k = 0; k < n; k++) {
      const out = (heavy ? 2 + rng.next() * 4 : 0.8 + rng.next() * 1.5) * (cause === 'ram' ? 0.5 : 1);
      const side = (rng.next() - 0.5) * 3;
      const s = (heavy ? 0.7 + 0.5 * Math.min(1.5, scale) : 0.5) * (0.7 + 0.6 * rng.next());
      this.chunks.emit(
        kind,
        px + f.tx * (rng.next() - 0.5) * 0.7,
        (cause === 'ram' ? gy + 1.2 : hy) + (rng.next() - 0.5) * 0.4,
        pz + f.tz * (rng.next() - 0.5) * 0.7,
        f.nx * out + f.tx * side,
        0.5 + rng.next() * 3.5,
        f.nz * out + f.tz * side,
        s,
      );
    }
    if (b.fort === null || b.state !== 'done') return;
    // A scar where it struck (a ram's work shows on the gate's own damaged models).
    if (cause !== 'ram') {
      const look = SCAR_LOOK[gate ? 'wood' : mat];
      const size = heavy ? 0.55 + 0.3 * scale : 0.22;
      const sy = clamp(hy, gy + 0.3 + size * 0.3, gy + Math.max(0.6, top - size * 0.4));
      this.scars.add(b, f.px, sy, f.pz, f.nx, f.nz, size, look[0]!, look[1]!, look[2]!, look[3]!, look[4]!, look[5]!);
    }
    // Cracked or breached by this hit: the parapet over the hit comes down.
    const lvl = damageLevel(b.integrity, b.maxIntegrity);
    if (lvl > damageLevel(b.integrity + damage, b.maxIntegrity)) this.breach(f, gy, top, gate ? GATE_HIT : HIT_CHUNK[mat], lvl);
  }

  /** Building `b` falls: rubble over its footprint that tumbles out and lies a good while. Its scars go. */
  razed(b: Building, light: boolean): void {
    this.scars.drop(b.id);
    const rng = this.rng;
    const mat = materialOf(b);
    const gate = b.type === 'gate';
    const timber = gate || (b.fort === null && burns(b));
    const kind = timber ? GATE_RUBBLE : RUBBLE_CHUNK[mat];
    const w = Math.max(1, b.w);
    const d = Math.max(1, b.d);
    const top = structureTop(b);
    const gy = this.world.surfaceY(b.x, b.z);
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const n = b.type === 'farm' ? 0 : Math.round(clamp(((w * d * top) / 14) * MATERIAL_LOOK[mat].chunks, 10, 36) * (light ? 0.35 : 1));
    for (let k = 0; k < n; k++) {
      const lx = (rng.next() - 0.5) * w;
      const lz = (rng.next() - 0.5) * d;
      const x = b.x + lx * c + lz * s;
      const z = b.z - lx * s + lz * c;
      const ox = lx * c + lz * s;
      const oz = -lx * s + lz * c;
      const ol = Math.sqrt(ox * ox + oz * oz) || 1;
      const out = 0.8 + rng.next() * 3;
      // Timber buildings mix their stone footings into the heap.
      const kk = timber && b.fort === null && k % 3 === 0 ? RUBBLE_CHUNK.stone : kind;
      this.chunks.emit(kk, x, gy + top * (0.25 + 0.7 * rng.next()), z, (ox / ol) * out + (rng.next() - 0.5), rng.next() * 2.5, (oz / ol) * out + (rng.next() - 0.5), 0.7 + 0.6 * rng.next(), 1);
    }
  }

  // ---- Helpers ----

  /** Masonry falling from the top of face `f` over the hit: more for a breach (`lvl` 2) than a crack. */
  private breach(f: Face, gy: number, top: number, kind: ChunkKind, lvl: number): void {
    const rng = this.rng;
    const n = lvl >= 2 ? 10 + Math.floor(rng.next() * 5) : 5 + Math.floor(rng.next() * 3);
    const span = Math.min(f.half, 3);
    for (let k = 0; k < n; k++) {
      const t = (rng.next() * 2 - 1) * span;
      const out = 0.4 + rng.next() * 1.6;
      this.chunks.emit(
        kind,
        f.px + f.tx * t + f.nx * 0.3,
        gy + top * (0.75 + 0.25 * rng.next()),
        f.pz + f.tz * t + f.nz * 0.3,
        f.nx * out + (rng.next() - 0.5) * 0.6,
        rng.next() * 1.2,
        f.nz * out + (rng.next() - 0.5) * 0.6,
        0.9 + 0.5 * rng.next(),
        1.6,
      );
    }
    for (let k = 0; k < (lvl >= 2 ? 5 : 3); k++) {
      const t = (rng.next() * 2 - 1) * span;
      const x = f.px + f.tx * t + f.nx * 0.8;
      const z = f.pz + f.tz * t + f.nz * 0.8;
      this.smoke.emit(DUST_SKIRT, x, gy + top * 0.6, z, f.nx * (0.6 + rng.next()), -0.2, f.nz * (0.6 + rng.next()), gy, 0.8, 0.25 + rng.next() * 0.3);
    }
  }

  /**
   * Earth thrown up at (x, z) by shot flying along (hx, hz): a fountain that falls back, clods (sand
   * or rock chips by the ground) bouncing out mostly ahead, a skirt of dust. `size` scales it; `ahead`
   * is how much the spray leans along the flight (a skip throws it forward).
   */
  private earth(x: number, z: number, hx: number, hz: number, size: number, ahead: number, view = 1): void {
    const rng = this.rng;
    const gy = this.world.surfaceY(x, z);
    const ground = terrainAt(this.world.map, x, z);
    const sand = ground === TerrainKind.Sand;
    const rock = ground === TerrainKind.Rock || ground === TerrainKind.Cliff;
    const fountain = sand ? SAND_FOUNTAIN : DIRT_FOUNTAIN;
    const clod = sand ? SAND_CLOD : rock ? ROCK_CHIP : CLOD;
    const root = Math.sqrt(size);
    const nf = Math.round(7 * root);
    for (let k = 0; k < nf; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = (0.8 + rng.next() * 2) * root;
      this.smoke.emit(
        fountain,
        x + (rng.next() - 0.5) * 0.4,
        gy + 0.2,
        z + (rng.next() - 0.5) * 0.4,
        Math.cos(a) * sp + hx * ahead * 3 * rng.next(),
        (5 + rng.next() * 4.5) * root,
        Math.sin(a) * sp + hz * ahead * 3 * rng.next(),
        gy,
        root * view,
      );
    }
    const nc = Math.round(8 * size);
    for (let k = 0; k < nc; k++) {
      const a = rng.next() * Math.PI * 2;
      const sp = (1 + rng.next() * 3) * root;
      this.chunks.emit(
        clod,
        x + (rng.next() - 0.5) * 0.5,
        gy + 0.15,
        z + (rng.next() - 0.5) * 0.5,
        Math.cos(a) * sp + hx * ahead * (2 + rng.next() * 4),
        (3.5 + rng.next() * 5) * root,
        Math.sin(a) * sp + hz * ahead * (2 + rng.next() * 4),
        0.7 + 0.6 * rng.next(),
      );
    }
    const ns = Math.round(4 * root);
    for (let k = 0; k < ns; k++) {
      const a = ((k + rng.next()) / ns) * Math.PI * 2;
      const sp = (2.5 + rng.next() * 2) * root;
      this.smoke.emit(DUST_SKIRT, x + Math.cos(a) * 0.5, gy + 0.3, z + Math.sin(a) * 0.5, Math.cos(a) * sp + hx, 0.25, Math.sin(a) * sp + hz, gy, 0.6 * root * view, 0.05);
    }
  }

  private wet(x: number, z: number): boolean {
    const k = terrainAt(this.world.map, x, z);
    return k === TerrainKind.Shallow || k === TerrainKind.Deep;
  }
}

/** Damage level of a piece at `integrity` of `max`, as FortRenderer shows it: 0 whole, 1 cracked, 2 breached. */
export function damageLevel(integrity: number, max: number): number {
  const f = max > 0 ? integrity / max : 1;
  return f < 0.4 ? 2 : f < 0.7 ? 1 : 0;
}
