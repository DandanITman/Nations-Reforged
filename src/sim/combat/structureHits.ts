// Structure damage and geometry for sieges (docs/TECH.md section 23.2): how hard each kind of hit
// is on each wall material, the old wall cannon rule, melee and ram rules, the nearest point of a
// footprint, and where a projectile's path enters a structure. Damage goes through damageBuilding
// (src/sim/structures.ts), which pushes `structureHit` and razes at 0.

import { BUILDINGS } from '../../data/buildings';
import { OLD_WALL_CANNON_MULT, type WallMaterial } from '../../data/forts';
import type { ProjectileKind, RangedWeaponDef } from '../../data/weapons';
import { damageBuilding, isPiece } from '../structures';
import { theodosianShot } from '../nations/theodosian';
import { suppressTower, TOWER_ENGINE } from './siegeCover';
import type { Building, DeathCause, StructureHitCause } from '../types';
import type { World } from '../World';

/** Hit kinds the material table covers (arrows, bullets and sling stones never hurt walls). */
type TableCause = 'ram' | 'roundshot' | 'firepot' | 'bolt' | 'stone';

/** A rotated rectangle on the ground: a building's or a field work's footprint (local +x is w). */
export interface Footprint {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
}

/**
 * Material factor per hit kind (TECH 23.2): wood is weak to fire pots and rams, earth and sand soak
 * round shot and stones, stone and brick shrug off bolts and fire. Town Halls and forts count as stone.
 */
const MATERIAL: Record<TableCause, Record<WallMaterial, number>> = {
  ram: { wood: 1.5, earth: 0.5, mudbrick: 1.1, stone: 1, brick: 0.9, concrete: 0.4, sand: 0.5, hesco: 0.5 },
  roundshot: { wood: 1, earth: 0.4, mudbrick: 1.1, stone: 1, brick: 0.9, concrete: 0.6, sand: 0.35, hesco: 0.4 },
  firepot: { wood: 2.5, earth: 0.3, mudbrick: 0.4, stone: 0.15, brick: 0.15, concrete: 0.05, sand: 0.1, hesco: 0.1 },
  bolt: { wood: 1, earth: 0.5, mudbrick: 0.6, stone: 0.25, brick: 0.25, concrete: 0.1, sand: 0.3, hesco: 0.3 },
  stone: { wood: 1.2, earth: 0.6, mudbrick: 1.1, stone: 1, brick: 0.9, concrete: 0.5, sand: 0.5, hesco: 0.5 },
};

/** A ram hits gates at full rate and everything else (walls, towers, forts, Town Halls) at half. */
const RAM_WALL = 0.5;
/** Melee blows hurt gates of any material at a quarter of their rate (wooden pieces take it all). */
const MELEE_GATE = 0.25;

/** Wall material of a structure: a piece's style; Town Halls and standalone forts count as stone, siege camps as wood. */
export const materialOf = (b: Building): WallMaterial =>
  b.fort !== null && isPiece(b) ? b.fort.material : b.type === 'siege_camp' ? 'wood' : 'stone';

/**
 * Material factor of a projectile or ram hit of `cause` on `material` (0 for causes that never hurt
 * walls: arrows, bullets, sling stones, melee). Field works use it too.
 */
export function materialFactor(cause: StructureHitCause, material: WallMaterial): number {
  switch (cause) {
    case 'ram':
    case 'roundshot':
    case 'firepot':
    case 'bolt':
    case 'stone':
      return MATERIAL[cause][material];
    default:
      return 0;
  }
}

/** Share of a weapon's `structure` value a hit of `cause` does to `b` (0 when it cannot hurt it). */
export function structureFactor(b: Building, cause: StructureHitCause): number {
  switch (cause) {
    case 'melee':
      if (isPiece(b) && materialOf(b) === 'wood') return 1;
      return b.type === 'gate' ? MELEE_GATE : 0;
    case 'ram':
      return (b.type === 'gate' ? 1 : RAM_WALL) * MATERIAL.ram[materialOf(b)];
    case 'roundshot':
    case 'firepot':
    case 'bolt':
    case 'stone':
      return MATERIAL[cause][materialOf(b)];
    default:
      return 0;
  }
}

/**
 * Integrity a hit of `cause` with a weapon of `structure` points takes off `b`, for an attacker
 * owned by `owner`. GDD 8.1: from the Gunpowder age (4), round shot does OLD_WALL_CANNON_MULT x damage
 * to pieces built in art eras 1 and 2.
 */
export function structureDamage(world: World, b: Building, structure: number, cause: StructureHitCause, owner: number): number {
  if (!(structure > 0)) return 0;
  let dmg = structure * structureFactor(b, cause);
  if (cause === 'roundshot' && isPiece(b) && (b.fort?.era ?? b.era) <= 2 && (world.playerStates[owner]?.age ?? 0) >= 4) {
    dmg *= OLD_WALL_CANNON_MULT;
  }
  // Play-test round 10b: Rome's Theodosian Walls take less from round shot (sim/nations/theodosian.ts).
  if (cause === 'roundshot') dmg *= theodosianShot(world, b);
  // Play-test round 16 (siege pass 2): engines break towers faster (siegeCover.ts TOWER_ENGINE).
  if (b.type === 'tower' && (cause === 'roundshot' || cause === 'stone' || cause === 'bolt' || cause === 'firepot')) dmg *= TOWER_ENGINE;
  return dmg;
}

/** Structure points of a hit by `w` on `b`: its `buildings` value on a building that is not a wall piece (round 10b, B2), else `structure`. */
export const weaponStructure = (w: RangedWeaponDef, b: Building): number =>
  w.buildings !== undefined && !isPiece(b) ? w.buildings : w.structure;

/** Hit `b` and report it (structureHit; razed at 0). Returns true when this hit razed it. */
export function hitStructure(
  world: World,
  b: Building,
  structure: number,
  cause: StructureHitCause,
  owner: number,
  x: number,
  y: number,
  z: number,
): boolean {
  const dmg = structureDamage(world, b, structure, cause, owner);
  // Round 13b (siegetune): an engine's crew watches its shot strike: the owner sees around the strike for
  // a moment (the walls, the gate and the men on them by its breach; from the stage they saw only towers).
  if (owner >= 0 && (cause === 'roundshot' || cause === 'stone' || cause === 'bolt')) world.vision.reveal(owner, x, z, SPOT_R, SPOT_T);
  // Round 16 (siege pass 2): arrows, sling stones and bullets striking a tower suppress it.
  if (cause === 'arrow' || cause === 'sling' || cause === 'bullet') suppressTower(world, b, cause);
  return dmg > 0 && damageBuilding(world, b, dmg, cause, x, y, z, owner);
}

/**
 * Round 13b (siegetune): a shot striking a structure shows its owner this far around the strike (m), for this
 * long (s). Round 13c (siege2): 24 m (was 16), so a tower struck shows the next one along a tight ring
 * (towers 14 to 22 m apart): the engines find the ring tower by tower.
 */
const SPOT_R = 24;
const SPOT_T = 4;

/** What a projectile of `kind` counts as when it strikes a structure. */
export const hitCauseOf = (kind: ProjectileKind): StructureHitCause => kind;

/** Death cause of a projectile of `kind`. */
export function deathCauseOf(kind: ProjectileKind): DeathCause {
  switch (kind) {
    case 'firepot':
      return 'fire';
    default:
      return kind;
  }
}

/** Default heights (m) of structures without a fort style height. */
const TOP: Partial<Record<Building['type'], number>> = {
  wall: 3,
  gate: 4,
  tower: 6,
  town_hall: 8,
  watch_fort: 9,
  border_fort: 9,
  supply_fort: 5,
  siege_fort: 6,
  river_fort: 8,
};

/** Least share of its height a site stands at (the scaffold). */
const SITE_TOP = 0.35;

/** Height of a structure's top above its ground (m): what a projectile must clear. Sites rise with progress. */
export function structureTop(b: Building): number {
  if (b.drawbridge) return 0.6 + (b.d - 1) * Math.sin(b.drawbridge.lift * Math.PI / 2);
  const full = b.fort !== null && b.fort.height > 0 ? b.fort.height : (TOP[b.type] ?? 6);
  if (b.state !== 'site') return full;
  const time = b.fort !== null ? b.fort.buildTime : BUILDINGS[b.type].buildTime;
  const k = time > 0 ? b.progress / time : 1;
  return full * Math.max(SITE_TOP, Math.min(1, k));
}

/** Radius of the circle around a footprint. */
export const boundRadius = (b: Footprint): number => Math.sqrt(b.w * b.w + b.d * b.d) * 0.5;

/** Nearest point on a footprint and the outward direction there (from nearestOnFootprint). */
export interface RectPoint {
  x: number;
  z: number;
  /** Unit vector pointing out of the footprint at the point. */
  nx: number;
  nz: number;
}

/**
 * Nearest point of `b`'s footprint edge to (px, pz), written into `out` with the outward normal.
 * A point inside goes to the nearest edge. Returns the distance from (px, pz) to the footprint (0 inside).
 */
export function nearestOnFootprint(b: Footprint, px: number, pz: number, out: RectPoint): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const hw = b.w * 0.5;
  const hd = b.d * 0.5;
  const dx = px - b.x;
  const dz = pz - b.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  let qx = lx < -hw ? -hw : lx > hw ? hw : lx;
  let qz = lz < -hd ? -hd : lz > hd ? hd : lz;
  let nlx: number;
  let nlz: number;
  let dist: number;
  if (qx === lx && qz === lz) {
    // Inside: out through the nearest edge.
    const ex = hw - Math.abs(lx);
    const ez = hd - Math.abs(lz);
    if (ex < ez) {
      qx = lx < 0 ? -hw : hw;
      nlx = lx < 0 ? -1 : 1;
      nlz = 0;
    } else {
      qz = lz < 0 ? -hd : hd;
      nlx = 0;
      nlz = lz < 0 ? -1 : 1;
    }
    dist = 0;
  } else {
    const ox = lx - qx;
    const oz = lz - qz;
    dist = Math.sqrt(ox * ox + oz * oz);
    nlx = ox / dist;
    nlz = oz / dist;
  }
  // Local to world: x = lx c + lz s, z = -lx s + lz c.
  out.x = b.x + qx * c + qz * s;
  out.z = b.z - qx * s + qz * c;
  out.nx = nlx * c + nlz * s;
  out.nz = -nlx * s + nlz * c;
  return dist;
}

/** Distance from (px, pz) to `b`'s footprint (0 inside). */
export function footprintDistance(b: Footprint, px: number, pz: number): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = px - b.x;
  const dz = pz - b.z;
  const ox = Math.abs(dx * c - dz * s) - b.w * 0.5;
  const oz = Math.abs(dx * s + dz * c) - b.d * 0.5;
  const ax = ox > 0 ? ox : 0;
  const az = oz > 0 ? oz : 0;
  return Math.sqrt(ax * ax + az * az);
}

/** Clip interval of the current segmentEntry call (module scratch, so the clip allocates nothing). */
let clipT0 = 0;
let clipT1 = 1;

/** One Liang-Barsky boundary: keeps the part of [clipT0, clipT1] where p t <= q. False when empty. */
function clip(p: number, q: number): boolean {
  if (p === 0) return q >= 0;
  const r = q / p;
  if (p < 0) {
    if (r > clipT1) return false;
    if (r > clipT0) clipT0 = r;
  } else {
    if (r < clipT0) return false;
    if (r < clipT1) clipT1 = r;
  }
  return clipT0 <= clipT1;
}

/**
 * Where the segment (ax, ay, az) to (bx, by, bz) first meets the solid of `b`: inside the footprint in
 * plan and no higher than `top` (absolute height). Returns t in [0, 1] along the segment, or -1.
 */
export function segmentEntry(
  b: Footprint,
  top: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const hw = b.w * 0.5;
  const hd = b.d * 0.5;
  // Segment in footprint-local coordinates.
  const x0 = (ax - b.x) * c - (az - b.z) * s;
  const z0 = (ax - b.x) * s + (az - b.z) * c;
  const x1 = (bx - b.x) * c - (bz - b.z) * s;
  const z1 = (bx - b.x) * s + (bz - b.z) * c;
  // Liang-Barsky clip against the rectangle.
  const dx = x1 - x0;
  const dz = z1 - z0;
  clipT0 = 0;
  clipT1 = 1;
  if (!clip(-dx, x0 + hw) || !clip(dx, hw - x0) || !clip(-dz, z0 + hd) || !clip(dz, hd - z0)) return -1;
  const t0 = clipT0;
  const t1 = clipT1;
  // Height is linear along the segment: the first t in [t0, t1] at or below the top.
  const y0 = ay + (by - ay) * t0;
  if (y0 <= top) return t0;
  const y1 = ay + (by - ay) * t1;
  if (y1 > top) return -1;
  return t0 + ((y0 - top) / (y0 - y1)) * (t1 - t0);
}
