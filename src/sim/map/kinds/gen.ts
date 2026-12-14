// The working state of one attempt at a version 1 map (docs/TECH.md section 26.5): the seeded streams,
// the height grid being shaped, and every feature the map kind planned (starts, rivers, ranges, pads,
// sites). The pipeline (pipeline.ts) runs the stages; the map kinds fill the plan.

import { Noise2D } from '../../../core/noise';
import { hash32, Rng } from '../../../core/rng';
import type { MapKind, MapSize } from '../../../data/maps';
import { HEIGHT_RES } from '../constants';
import type { BasinInfo, CrossingInfo, HubInfo, IslandInfo, PassInfo, StartProfile } from '../info';
import type { RiverField, RiverInfo } from '../river';
import type { MapGeneration, MapSite } from '../types';
import type { Pt, StartFrame } from './layout';

export type { Pt } from './layout';

export interface Circle {
  x: number;
  z: number;
  r: number;
}

/** A river of a kind map: its centreline, field, carve settings and fords. */
export interface RiverFeature {
  info: RiverInfo;
  /** Banded distance field (filled by the pipeline before shaping). */
  field: RiverField | null;
  /** Width (m) over which the land beside it eases down to the banks. */
  valley: number;
  /** Channel depth below the water (m). */
  depth: number;
  fords: CrossingInfo[];
}

/** A mountain range arm (Mountain Passes): a massif along a centreline. */
export interface RangeArm {
  /** Centreline; halfWidth holds the massif's half width. */
  info: RiverInfo;
  field: RiverField | null;
  /** Massif height above the plains (m). */
  height: number;
}

/** A cut through a range: the pass corridor and the fort's niche beside its middle. */
export interface PassCut extends PassInfo {
  /** The cut runs this far each way along its axis (past the range's faces). */
  reach: number;
}

/** A flat pad (city-state ground, site pads, dam ends): flattened to its mean plus `lift`. */
export interface Pad {
  x: number;
  z: number;
  r: number;
  blend: number;
  lift: number;
}

/** A round hill with a flat top (signal towers on high points). */
export interface Peak {
  x: number;
  z: number;
  top: number;
  height: number;
  radius: number;
}

/** The river island with its channel ring (Nile Valley). */
export interface Island extends IslandInfo {
  /** Angles (from the centre) of the shallow crossings, and their half extent along the ring (m). */
  fordAngles: number[];
  fordHalf: number;
}

/** The high valley where ranges meet (Mountain Passes). */
export interface Hub extends HubInfo {
  /** Width of the massif ring around the valley floor (m). */
  ring: number;
  rampAngles: number[];
  rampHalf: number;
}

/** The central basin (Golden Basin). */
export interface Basin extends BasinInfo {
  depth: number;
  /** Half width of each entrance along the rim (m). */
  entranceHalf: number;
}

/** Floodable valley of the dam (Nile Valley): an ellipse along one river beside both banks. */
export interface Floodplain {
  river: number;
  /** Middle arc length and half length along the river (m). */
  s: number;
  halfLen: number;
  /** How far from the water edge it reaches (m). */
  lat: number;
}

/** One start's plan. */
export interface StartPlan {
  frame: StartFrame;
  /** The woodcutter clearing in the start forest. */
  wood: Pt;
  stone: Circle;
  metal: Circle;
  /** Water beside a dome start (Cataract), or null. */
  pond: Circle | null;
}

/** A site with the ground it needs: `radius` m of clear flat walkable ground. */
export interface SitePlan {
  site: MapSite;
  radius: number;
}

/**
 * A planned site for a player's second or third city (play-test round 16): flat open ground `r` m round
 * it, in founding reach of the capital (kinds/cities.ts).
 */
export interface CityPlan {
  x: number;
  z: number;
  r: number;
  /** Index of the start (player) it belongs to. */
  start: number;
}

/** Vertex flags of the reserve mask. */
export const NO_TREES = 1;
export const NO_ROCKS = 2;
export const NO_SITES = 4;

export interface Gen {
  seed: number;
  rng: Rng;
  /** Independent stream for the generation 3 terrain choices. Old saves use the fixed plans. */
  geography: Rng | null;
  kind: MapKind;
  size: MapSize;
  players: number;
  width: number;
  depth: number;
  res: number;
  hw: number;
  hd: number;
  cx: number;
  cz: number;
  heights: Float32Array;

  hillsN: Noise2D;
  detailN: Noise2D;
  shapeN: Noise2D;
  riverN: Noise2D;
  forestN: Noise2D;
  dirtN: Noise2D;
  kindN: Noise2D;

  /** Base hills: level and amplitude (m). */
  baseLevel: number;
  baseAmp: number;
  /** Scale on the tree count. */
  treeScale: number;
  /** Version 2 varies broad geography without changing the legacy random stream. */
  landscape: { insetX: number; insetZ: number; radius: number; hills: number; forest: number; detail: number; startCore: number };

  frames: StartFrame[];
  profile: StartProfile;
  starts: StartPlan[];

  rivers: RiverFeature[];
  arms: RangeArm[];
  passes: PassCut[];
  hub: Hub | null;
  island: Island | null;
  basin: Basin | null;
  floodplain: Floodplain | null;
  ponds: Circle[];
  pads: Pad[];
  peaks: Peak[];
  /** Forest rings (the sacred grove): trees between r and r + 22 m. */
  groves: Circle[];
  /** Round obstacles later features keep clear of (the Desert's mesas, out to their skirt). */
  obstacles: Circle[];
  /** The open maps' heart (Open Plains, Rolling Hills, Lakelands): a disc round the middle where contested rare sites go first. */
  heart: Circle | null;
  /** The band between two rivers (Twin Rivers): a point on its centre line, along and across units. */
  band: { ox: number; oz: number; ux: number; uz: number; nx: number; nz: number } | null;

  sites: SitePlan[];
  /** Planned second and third city sites, per player (kinds/cities.ts). */
  cities: CityPlan[];
  /** Planned forests beside the starts and the city sites: a ring of trees round each, laid out in its start's frame (kinds/cities.ts). */
  woods: CityPlan[];
  /** Points that should get a region of their own (passes, the island, the basin...). */
  regionSeeds: Pt[];

  /** Per vertex: massif share 0..1 (mountain rock) and distance to the nearest water edge (m). */
  massif: Float32Array;
  wet: Float32Array;
  /** Per vertex: NO_TREES, NO_ROCKS, NO_SITES flags. */
  reserve: Uint8Array;
}

/** Map size class of a side length (520 small, 640 normal, 800 large; between: the nearest). */
export function sizeOf(side: number): MapSize {
  if (side < 580) return 'small';
  if (side < 720) return 'normal';
  return 'large';
}

export function newGen(seed: number, subSeed: number, width: number, depth: number, kind: MapKind, players: number, generation: MapGeneration = 1): Gen {
  const rng = new Rng(subSeed);
  const nextSeed = (): number => Math.floor(rng.next() * 4294967296);
  const res = HEIGHT_RES;
  const hw = Math.round(width / res) + 1;
  const hd = Math.round(depth / res) + 1;
  const n = hw * hd;
  const variety = new Rng(hash32(subSeed ^ 0x6c616e64));
  const side = Math.min(width, depth);
  const landscape = generation >= 2
    ? { insetX: variety.range(-0.018, 0.018) * side, insetZ: variety.range(-0.018, 0.018) * side,
        radius: variety.range(0.98, 1.03), hills: variety.range(200, 290), forest: variety.range(85, 155), detail: 0.65,
        startCore: kind === 'mountainPasses' ? (generation >= 3 ? 80 : 74) : 66 }
    : { insetX: 0, insetZ: 0, radius: 1, hills: 200, forest: 110, detail: 1.2, startCore: 66 };
  return {
    seed,
    rng,
    geography: generation >= 3 ? new Rng(hash32(subSeed ^ 0x67656f33)) : null,
    kind,
    size: sizeOf(Math.min(width, depth)),
    players,
    width,
    depth,
    res,
    hw,
    hd,
    cx: width / 2,
    cz: depth / 2,
    heights: new Float32Array(n),
    hillsN: new Noise2D(nextSeed()),
    detailN: new Noise2D(nextSeed()),
    shapeN: new Noise2D(nextSeed()),
    riverN: new Noise2D(nextSeed()),
    forestN: new Noise2D(nextSeed()),
    dirtN: new Noise2D(nextSeed()),
    kindN: new Noise2D(nextSeed()),
    baseLevel: 12.5,
    baseAmp: 13,
    treeScale: 1,
    landscape,
    frames: [],
    profile: 'flat',
    starts: [],
    rivers: [],
    arms: [],
    passes: [],
    hub: null,
    island: null,
    basin: null,
    floodplain: null,
    ponds: [],
    pads: [],
    peaks: [],
    groves: [],
    obstacles: [],
    heart: null,
    band: null,
    sites: [],
    cities: [],
    woods: [],
    regionSeeds: [],
    massif: new Float32Array(n),
    wet: new Float32Array(n).fill(1e6),
    reserve: new Uint8Array(n),
  };
}

/** Mark every vertex within r of (x, z) with `flags`. */
export function reserveCircle(g: Gen, x: number, z: number, r: number, flags: number): void {
  const res = g.res;
  const ix0 = Math.max(0, Math.floor((x - r) / res));
  const ix1 = Math.min(g.hw - 1, Math.ceil((x + r) / res));
  const iz0 = Math.max(0, Math.floor((z - r) / res));
  const iz1 = Math.min(g.hd - 1, Math.ceil((z + r) / res));
  const r2 = r * r;
  for (let iz = iz0; iz <= iz1; iz++) {
    const dz = iz * res - z;
    for (let ix = ix0; ix <= ix1; ix++) {
      const dx = ix * res - x;
      if (dx * dx + dz * dz <= r2) g.reserve[iz * g.hw + ix]! |= flags;
    }
  }
}

/** Mark every vertex within r of the segment (ax, az) to (bx, bz) with `flags`. */
export function reserveSegment(g: Gen, ax: number, az: number, bx: number, bz: number, r: number, flags: number): void {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(len / 2));
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    reserveCircle(g, ax + (bx - ax) * t, az + (bz - az) * t, r, flags);
  }
}

/** True when any vertex within r of (x, z) carries one of `flags`. */
export function reserved(g: Gen, x: number, z: number, r: number, flags: number): boolean {
  const res = g.res;
  const ix0 = Math.max(0, Math.floor((x - r) / res));
  const ix1 = Math.min(g.hw - 1, Math.ceil((x + r) / res));
  const iz0 = Math.max(0, Math.floor((z - r) / res));
  const iz1 = Math.min(g.hd - 1, Math.ceil((z + r) / res));
  const r2 = r * r;
  for (let iz = iz0; iz <= iz1; iz++) {
    const dz = iz * res - z;
    for (let ix = ix0; ix <= ix1; ix++) {
      const dx = ix * res - x;
      if (dx * dx + dz * dz <= r2 && (g.reserve[iz * g.hw + ix]! & flags) !== 0) return true;
    }
  }
  return false;
}

/** Nearest vertex index of (x, z). */
export function vertexOf(g: Gen, x: number, z: number): number {
  const ix = Math.min(g.hw - 1, Math.max(0, Math.round(x / g.res)));
  const iz = Math.min(g.hd - 1, Math.max(0, Math.round(z / g.res)));
  return iz * g.hw + ix;
}

/** Distance from (x, z) to the nearest start centre. */
export function startDist(g: Gen, x: number, z: number): number {
  let best = Infinity;
  for (const f of g.frames) best = Math.min(best, Math.hypot(f.x - x, f.z - z));
  return best;
}

/** True when (x, z) lies at least `m` m inside the map. */
export const insideMap = (g: Gen, x: number, z: number, m: number): boolean =>
  x >= m && z >= m && x <= g.width - m && z <= g.depth - m;
