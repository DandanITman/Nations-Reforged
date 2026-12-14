// What structures are made of, for siege effects and sounds (docs/TECH.md section 23.4): the material a
// hit or a collapse shows (wall pieces by their style, Town Halls and forts as stone), how it breaks
// (chips, splinters, dust, sprays, sparks), how tall a structure stands and whether it burns.
// Plain TypeScript, no three.js, so tests and audio can use it.

import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import type { WallMaterial } from '../../data/forts';
import { getWonder } from '../../data/wonders';
import { SITE_INTEGRITY } from '../../sim/economy/tuning';
import type { Building } from '../../sim/types';

/** How a material breaks. Colours are linear (shaders tone map them). */
export interface MaterialLook {
  /** Chunk colour. */
  cr: number;
  cg: number;
  cb: number;
  /** Dust colour. */
  dr: number;
  dg: number;
  db: number;
  /** Dust amount (1 = stone). Mudbrick and sand are dusty, wood is not. */
  dust: number;
  /** Typical chunk size (m) of a collapse; hit chips are about a third of it. */
  chunk: number;
  /** Chunk count factor (1 = stone). Earth and sand break into fewer, smaller lumps. */
  chunks: number;
  /** Hard faces: heavy shot strikes sparks. */
  sparks: boolean;
  /** Timber: long splinters and planks instead of blocks. */
  splinters: boolean;
  /** Soft ground: hits throw a spray of clods or sand up high. */
  spray: boolean;
}

const look = (o: MaterialLook): MaterialLook => o;

export const MATERIAL_LOOK: Readonly<Record<WallMaterial, MaterialLook>> = {
  wood: look({ cr: 0.36, cg: 0.22, cb: 0.1, dr: 0.46, dg: 0.39, db: 0.29, dust: 0.45, chunk: 0.9, chunks: 0.9, sparks: false, splinters: true, spray: false }),
  earth: look({ cr: 0.19, cg: 0.13, cb: 0.08, dr: 0.4, dg: 0.32, db: 0.22, dust: 1.2, chunk: 0.35, chunks: 0.8, sparks: false, splinters: false, spray: true }),
  mudbrick: look({ cr: 0.52, cg: 0.37, cb: 0.21, dr: 0.64, dg: 0.5, db: 0.34, dust: 1.7, chunk: 0.45, chunks: 1, sparks: false, splinters: false, spray: false }),
  stone: look({ cr: 0.4, cg: 0.39, cb: 0.36, dr: 0.6, dg: 0.58, db: 0.54, dust: 1, chunk: 0.55, chunks: 1, sparks: true, splinters: false, spray: false }),
  brick: look({ cr: 0.45, cg: 0.18, cb: 0.11, dr: 0.58, dg: 0.4, db: 0.32, dust: 1.1, chunk: 0.4, chunks: 1.1, sparks: false, splinters: false, spray: false }),
  concrete: look({ cr: 0.53, cg: 0.53, cb: 0.51, dr: 0.7, dg: 0.7, db: 0.68, dust: 1.1, chunk: 0.6, chunks: 1, sparks: true, splinters: false, spray: false }),
  sand: look({ cr: 0.68, cg: 0.56, cb: 0.34, dr: 0.76, dg: 0.66, db: 0.46, dust: 1.8, chunk: 0.18, chunks: 0.6, sparks: false, splinters: false, spray: true }),
  hesco: look({ cr: 0.44, cg: 0.41, cb: 0.29, dr: 0.7, dg: 0.62, db: 0.44, dust: 1.5, chunk: 0.3, chunks: 0.8, sparks: false, splinters: false, spray: true }),
};

/** What a structure is made of: wall pieces by their style; Town Halls, forts and the rest count as stone. */
export function materialOf(b: Building): WallMaterial {
  return b.fort !== null ? b.fort.material : 'stone';
}

/** A projectile that ended this high (m) over the ground struck a structure's face, not the ground. */
export const ON_FACE = 0.3;

/**
 * True when a siege projectile (bolt, stone, fire pot, round shot) that ended at (x, y, z) struck a
 * structure's face: the sim puts ground impacts on the ground and structure strikes where they hit.
 */
export function onFace(ground: { groundY(x: number, z: number): number }, x: number, y: number, z: number): boolean {
  return y > ground.groundY(x, z) + ON_FACE;
}

/** Rough roof or parapet height (m) of structures without fort info. */
const TOP: Partial<Record<BuildingTypeId, number>> = {
  town_hall: 8.5,
  watch_fort: 10,
  border_fort: 8,
  supply_fort: 5,
  siege_fort: 6,
  river_fort: 8,
  wall: 4,
  gate: 5.5,
  tower: 7,
  // Milestone 7: map sites and wonders (beacons burn on the signal tower's top).
  signal_tower: 11,
  landmark: 10,
  dam: 7,
  wonder: 16,
  // Play-test round 10b: signature buildings (the keep's roof, the castra's gate, the others' roofs).
  royal_keep: 12.5,
  castra: 4.3,
  relay_station: 4,
  royal_stables: 3.5,
};

/** Least share of its height a site stands at (its first course and scaffold). */
const SITE_TOP = 0.15;

/** Build time (worker-seconds) of a building: its fort piece's, its wonder's (WonderDef), or its type's. */
function buildTimeOf(b: Building): number {
  if (b.fort !== null) return b.fort.buildTime;
  if (b.type === 'wonder' && b.variant !== null) return getWonder(b.variant)?.buildTime ?? 0;
  return BUILDINGS[b.type].buildTime;
}

/** Share (0 to 1) of its build time a site has had; 1 for a finished or razed building. */
export function builtShare(b: Building): number {
  if (b.state !== 'site') return 1;
  const time = buildTimeOf(b);
  return time > 0 ? Math.max(0, Math.min(1, b.progress / time)) : 1;
}

/** Height (m) of a structure's top over its base: the wall or tower height for pieces. A site stands lower as it rises. */
export function structureTop(b: Building): number {
  const full = b.fort !== null && b.fort.height > 0 ? b.fort.height : (TOP[b.type] ?? 5);
  return b.state === 'site' ? full * Math.max(SITE_TOP, builtShare(b)) : full;
}

/** Timber that catches fire when battered: wooden pieces (palisades) and era 1 Town Halls and forts. */
export function burns(b: Building): boolean {
  if (b.fort !== null) return b.fort.material === 'wood';
  // Map sites (signal towers, the landmark, the dam) and wonders are stone and earth.
  const kind = BUILDINGS[b.type].kind;
  if (kind === 'site' || kind === 'wonder') return false;
  return b.era <= 1;
}

/** Below this share of integrity a burnable structure is on fire. */
export const FIRE_BELOW = 0.5;

/**
 * How hard a structure burns, 0 (not burning) to 1 (nearly gone). A site's integrity rises from
 * SITE_INTEGRITY of its maximum as it is built, so a site counts its integrity against what it would
 * have unhit at its progress: a fresh or rebuilt site is not on fire, a battered one is.
 */
export function fireLevel(b: Building): number {
  if (b.state === 'razed' || !(b.maxIntegrity > 0) || !burns(b)) return 0;
  let whole = b.maxIntegrity;
  if (b.state === 'site') {
    if (b.hitAt === -Infinity) return 0;
    whole *= SITE_INTEGRITY + (1 - SITE_INTEGRITY) * builtShare(b);
  }
  const share = b.integrity / whole;
  if (share >= FIRE_BELOW) return 0;
  return Math.min(1, 0.25 + 0.75 * (1 - share / FIRE_BELOW));
}

/** Distance (m) on the ground from (x, z) to building `b`'s footprint, 0 inside it. */
export function footprintGap(b: Building, x: number, z: number): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const ox = x - b.x;
  const oz = z - b.z;
  const ex = Math.abs(ox * c - oz * s) - b.w * 0.5;
  const ez = Math.abs(ox * s + oz * c) - b.d * 0.5;
  const ax = ex > 0 ? ex : 0;
  const az = ez > 0 ? ez : 0;
  return Math.sqrt(ax * ax + az * az);
}

/** How far (m) from (x, z) along the unit vector (dx, dz) the edge of `b`'s footprint lies; 0 from outside it. */
export function exitDistance(b: Building, x: number, z: number, dx: number, dz: number): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const ox = x - b.x;
  const oz = z - b.z;
  const lx = ox * c - oz * s;
  const lz = ox * s + oz * c;
  const hw = b.w * 0.5;
  const hd = b.d * 0.5;
  if (!(Math.abs(lx) < hw && Math.abs(lz) < hd)) return 0;
  const ldx = dx * c - dz * s;
  const ldz = dx * s + dz * c;
  let t = Infinity;
  if (ldx > 1e-6) t = (hw - lx) / ldx;
  else if (ldx < -1e-6) t = (-hw - lx) / ldx;
  if (ldz > 1e-6) t = Math.min(t, (hd - lz) / ldz);
  else if (ldz < -1e-6) t = Math.min(t, (-hd - lz) / ldz);
  return t < Infinity ? Math.max(0, t) : 0;
}

/** A face of a structure, written by `faceToward`: the point on it nearest a spot, and its outward normal. */
export interface Face {
  /** The point on the face nearest the spot asked about. */
  px: number;
  pz: number;
  /** Outward unit normal on the ground plane. */
  nx: number;
  nz: number;
  /** Half extent of the face along its length (m), and the distance from the centre to the face (m). */
  half: number;
  depth: number;
  /** Unit vector along the face. */
  tx: number;
  tz: number;
}

/**
 * The face of building `b` (a `w` by `d` box turned by `rot`) that looks toward (x, z): the point on it
 * nearest (x, z), its outward normal, the direction along it and its half length. Local +x is
 * (cos f, -sin f) and forward is (sin f, cos f) (TECH section 4); `w` runs along local x, `d` along local z.
 */
export function faceToward(b: Building, x: number, z: number, out: Face): Face {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const ox = x - b.x;
  const oz = z - b.z;
  // Offset in the local frame.
  const lx = ox * c - oz * s;
  const lz = ox * s + oz * c;
  const hw = Math.max(0.1, b.w * 0.5);
  const hd = Math.max(0.1, b.d * 0.5);
  let fx: number;
  let fz: number;
  if (Math.abs(lx) / hw > Math.abs(lz) / hd) {
    const sign = lx >= 0 ? 1 : -1;
    out.nx = c * sign;
    out.nz = -s * sign;
    out.tx = s;
    out.tz = c;
    out.half = hd;
    out.depth = hw;
    fx = sign * hw;
    fz = lz < -hd ? -hd : lz > hd ? hd : lz;
  } else {
    const sign = lz >= 0 ? 1 : -1;
    out.nx = s * sign;
    out.nz = c * sign;
    out.tx = c;
    out.tz = -s;
    out.half = hw;
    out.depth = hd;
    fx = lx < -hw ? -hw : lx > hw ? hw : lx;
    fz = sign * hd;
  }
  out.px = b.x + fx * c + fz * s;
  out.pz = b.z - fx * s + fz * c;
  return out;
}
