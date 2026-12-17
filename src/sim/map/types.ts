// Map data contract (docs/TECH.md section 7). Plain data, no three.js.

import type { MapKind } from '../../data/maps';
import type { ObjectiveKind } from '../../data/objectives';
import type { RareKind } from '../../data/rares';
import type { NavGrid } from '../nav/NavGrid';

/** The lobby, preview and new skirmishes must agree. An omitted version always means 1. */
export const CURRENT_MAP_GENERATION = 3;
export type MapGeneration = 1 | 2 | typeof CURRENT_MAP_GENERATION;

export const TerrainKind = {
  Grass: 0,
  Dirt: 1,
  Sand: 2,
  Rock: 3,
  Forest: 4,
  Shallow: 5,
  Deep: 6,
  Cliff: 7,
} as const;
export type TerrainKind = (typeof TerrainKind)[keyof typeof TerrainKind];

export interface TreeInstance {
  x: number;
  z: number;
  /** Player who planted the tree during play. Map-generated trees have no planter. */
  planter?: number;
  /** Height scale, about 0.7 to 1.4. */
  scale: number;
  /** 0 = pine, 1 = broadleaf. */
  kind: 0 | 1;
  /** Yaw in radians, for variety. */
  rot: number;
}

export interface RockInstance {
  x: number;
  z: number;
  /** Rough radius in meters. */
  radius: number;
  rot: number;
}

export interface Bridge {
  /** Deck runs from (x1, z1) to (x2, z2) on the ground plane. */
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  /** Deck width in meters. */
  width: number;
  /** Deck surface height (y). */
  deckY: number;
}

/**
 * A stone, metal, gold or oil deposit (milestones 3 and 7). Mines are placed on stone, metal and gold
 * deposits; a mine on gold (the main gold mine, GDD 12.2) gathers wealth.
 */
export interface Deposit {
  id: number;
  kind: 'stone' | 'metal' | 'gold' | 'oil';
  x: number;
  z: number;
  /** Radius of the outcrop in meters. A mine's centre must be inside it. */
  radius: number;
}

/** A named region of the map (GDD 12.1). The region of a point is the nearest region centre. */
export interface Region {
  id: number;
  name: string;
  x: number;
  z: number;
}

/** A rare resource on the map (GDD 6.3). Its id is its index in MapData.rares. */
export interface RareSite {
  id: number;
  kind: RareKind;
  x: number;
  z: number;
}

/** An objective site placed by the map generator. */
export interface MapSite {
  kind: ObjectiveKind;
  x: number;
  z: number;
  /** Facing (dam across the river, fort along the pass), radians. */
  rot: number;
  /** Nation flavour of a city-state ('japan', 'egypt', 'england' or 'rome'), or ''. */
  nation: string;
}

/** The dam and its flood zone (GDD 12.2): height-grid vertices that sink below water when it breaks. */
export interface FloodZone {
  damX: number;
  damZ: number;
  damRot: number;
  /** Height-grid vertex indices (iz * hw + ix) of the valley floor that floods. */
  vertices: number[];
  /** Water depth (m) the flooded floor ends at below the water level. */
  depth: number;
}

export interface StartArea {
  x: number;
  z: number;
  radius: number;
}

export interface MapData {
  seed: number;
  /** Size in meters along x and z. */
  width: number;
  depth: number;

  /** Height grid spacing in meters (4). */
  heightRes: number;
  /** Vertices along x and z: width / heightRes + 1. */
  hw: number;
  hd: number;
  /** Row-major heights, index = iz * hw + ix. */
  heights: Float32Array;
  /** Terrain kind per height-grid vertex, same indexing. */
  kinds: Uint8Array;

  /** Water surface height (y). Ground below this is water. */
  waterLevel: number;

  trees: TreeInstance[];
  rocks: RockInstance[];
  bridges: Bridge[];
  /** Start areas in player-slot order; version 2's orientation depends on the seed. */
  starts: StartArea[];
  /** Stone, metal and (later) oil deposits. */
  deposits: Deposit[];
  /** Named regions (GDD 12.1). */
  regions: Region[];

  // ---- Milestone 7 ----
  /** Map type it was generated as (data/maps.ts). */
  kind: MapKind;
  /** Objective sites the map placed (GDD 12.2); sim/objectives turns them into objectives at the start. */
  sites: MapSite[];
  /** The dam and the valley it floods when destroyed, or null on maps without one. */
  flood: FloodZone | null;
  /** Rare resources (GDD 6.3): merchants earn wealth on them inside their owner's territory. */
  rares: RareSite[];

  nav: NavGrid;
}
