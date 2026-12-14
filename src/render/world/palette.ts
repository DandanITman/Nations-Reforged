// World colour palette. Authored as sRGB hex, stored as linear RGB (the renderer's working space).

import * as THREE from 'three';
import type { MapKind } from '../../data/maps';
import { TerrainKind } from '../../sim/map/types';

/** Linear RGB triple. */
export type RGB = readonly [number, number, number];

const tmp = new THREE.Color();

/** sRGB hex to linear RGB. */
export function lin(hex: number): RGB {
  tmp.setHex(hex);
  return [tmp.r, tmp.g, tmp.b];
}

/** Display (sRGB) components of a hex colour, for unlit shaders that skip colour conversion. */
export function srgb(hex: number): THREE.Vector3 {
  return new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
}

/** Terrain, close view. */
export const GROUND = {
  grassLush: lin(0x6a9844),
  grassDry: lin(0x8fa24f),
  grassDeep: lin(0x557f3a),
  /** Lighter yellow-green of the broad grass patches (feedback round 8). */
  grassLight: lin(0x86a84a),
  forest: lin(0x3c5a2d),
  forestAlt: lin(0x4d6433),
  /** Leaf litter flecks on the forest floor. */
  forestLitter: lin(0x6a6036),
  dirt: lin(0x8a7a5e),
  dirtAlt: lin(0x7d6c52),
  sand: lin(0xc4b189),
  sandAlt: lin(0xb5a27c),
  rock: lin(0x8e877b),
  /** Darker rock strata on steep faces. */
  rockDark: lin(0x6c665d),
  /** Pale cliff stone with vertical strata, its darker seams and cracks (feedback round 8). */
  stonePale: lin(0xc2bdb2),
  stoneMid: lin(0x8f8b82),
  stoneCrack: lin(0x5e5b56),
  /** Moss on cliff tops and rock flats, and the scree at a cliff's foot. */
  moss: lin(0x6f8a3c),
  scree: lin(0xa39d90),
  cliff: lin(0x7a7268),
  bedShallow: lin(0x63736b),
  bedDeep: lin(0x2e4954),
  outer: lin(0x55663e),
};

/** Terrain, strategic (map-like) view: paler, flatter, slightly warm. */
export const MAP = {
  grass: lin(0xa8b482),
  forest: lin(0x7f9568),
  dirt: lin(0xb4a27e),
  sand: lin(0xd8caa3),
  rock: lin(0xa29d94),
  cliff: lin(0x8d877d),
  shallow: lin(0x9bb3b6),
  deep: lin(0x87a2ad),
  outer: lin(0x8c9276),
};

/** A full set of close-view terrain colours (GROUND, or a biome's own) and of strategic ones (MAP). */
export type GroundSet = { readonly [K in keyof typeof GROUND]: RGB };
export type MapSet = { readonly [K in keyof typeof MAP]: RGB };

/** Map colour per terrain kind of a strategic colour set, indexed by TerrainKind. */
export function kindMapColours(m: MapSet): readonly RGB[] {
  const out: RGB[] = [];
  out[TerrainKind.Grass] = m.grass;
  out[TerrainKind.Dirt] = m.dirt;
  out[TerrainKind.Sand] = m.sand;
  out[TerrainKind.Rock] = m.rock;
  out[TerrainKind.Forest] = m.forest;
  out[TerrainKind.Shallow] = m.shallow;
  out[TerrainKind.Deep] = m.deep;
  out[TerrainKind.Cliff] = m.cliff;
  return out;
}

/** Map colour per terrain kind, indexed by TerrainKind. */
export const KIND_MAP: readonly RGB[] = kindMapColours(MAP);

/** Water: colour by depth (shore, about 1 m, deep), shore foam, glints and the sky seen at a grazing angle. */
export const WATER = {
  shore: lin(0x62c0ae),
  shallow: lin(0x2e9a98),
  deep: lin(0x145a70),
  foam: lin(0xf4f1e4),
  glint: lin(0xfff4dc),
  sky: lin(0xc8dbe6),
  specular: 0x6a7a80,
};

/** Ground cover of a biome that is not temperate grassland (the Desert: sparse dry scrub). sRGB hex colours. */
export interface CoverLook {
  /** Scale on the flower patches. */
  flowers: number;
  /** Scale on the tufts on sand and dirt, and their colours (dry straw). */
  sandTufts: number;
  tufts: readonly number[];
  /** Odds of a dry scrub bush on open sand and dirt, and the bush colours (everywhere on the map). */
  scrub: number;
  bushes: readonly number[];
}

/** Colours of the distant hills and mountains (horizon.ts). sRGB hex. */
export interface HorizonLook {
  meadow: number;
  grass: number;
  forest: number;
  rock: number;
  rockDark: number;
  snow: number;
  haze: number;
}

/**
 * Tree and ground look per map biome (feedback round 8, AOE4-like). The lead tunes this table: colours are
 * sRGB hex, `leaves` pairs are [colour, relative odds].
 *   - leaves: deciduous canopy colours. Neighbouring trees lean to the same colour (a slow patch noise
 *     shifts the odds), so groves read as a mix with a local family.
 *   - conifers: needle colours, dark to light.
 *   - keepPines: share of the map's pines drawn as conifers; the rest are drawn as deciduous trees.
 *   - dead: share of deciduous trees drawn bare and dead.
 *   - litter: fallen leaf colours on the ground under trees.
 *   - dry: amount of dry golden grass patches (0 none, 1 a lot); dryGrass and bracken their colours.
 */
export interface Biome {
  leaves: readonly (readonly [number, number])[];
  conifers: readonly number[];
  keepPines: number;
  dead: number;
  litter: readonly number[];
  dry: number;
  dryGrass: number;
  bracken: number;
  /**
   * Only where a biome leaves the temperate look (play-test round 14, the Desert): its own terrain colours
   * (close and strategic), the outer ground past the map edge laid as sand, rock tones and the dust on their
   * tops (sRGB hex), ground cover and the distant hills.
   */
  ground?: GroundSet;
  map?: MapSet;
  outerSand?: boolean;
  rocks?: readonly number[];
  rockMoss?: number;
  cover?: CoverLook;
  horizon?: HorizonLook;
}

/** Temperate autumn: mostly red, orange and gold with some green and dark conifers (the reference shot). */
const AUTUMN: Biome = {
  leaves: [
    [0x8c2c1d, 1.5],
    [0xa5431f, 1.7],
    [0xbb6526, 2.0],
    [0xc78c30, 1.9],
    [0xc2a23c, 1.3],
    [0x979239, 0.9],
    [0x648733, 1.6],
    [0x4a7330, 1.2],
  ],
  conifers: [0x284633, 0x2e4f38, 0x35593d, 0x3c6343],
  keepPines: 0.45,
  dead: 0.06,
  litter: [0x8a4a26, 0xa45a2a, 0x7a3a22, 0x9a6a30],
  dry: 0.55,
  dryGrass: 0xa99a48,
  bracken: 0x9c6436,
};

/** The Desert's ground (play-test round 14): warm sand, gravel flats, sandstone cliffs with dust on their rims, green only by the oases. */
const DESERT_GROUND: GroundSet = {
  ...GROUND,
  grassLush: lin(0x7d8c3e),
  grassDry: lin(0xa69a58),
  grassDeep: lin(0x5c7a32),
  grassLight: lin(0x92a24a),
  forest: lin(0x6e6538),
  forestAlt: lin(0x7e7243),
  forestLitter: lin(0x8c7a4a),
  dirt: lin(0xb08f62),
  dirtAlt: lin(0x9e7d55),
  sand: lin(0xe2c58f),
  sandAlt: lin(0xd4b27a),
  rock: lin(0xb88c62),
  rockDark: lin(0x8d6446),
  stonePale: lin(0xd6ad7c),
  stoneMid: lin(0xab744c),
  stoneCrack: lin(0x6f4632),
  moss: lin(0xd2b07a),
  scree: lin(0xc9a578),
  cliff: lin(0xa77350),
  outer: lin(0xcfb184),
};

const DESERT_MAP: MapSet = {
  ...MAP,
  grass: lin(0xb3b07c),
  forest: lin(0x9a9566),
  dirt: lin(0xcdb488),
  sand: lin(0xe6d3a6),
  rock: lin(0xc2a385),
  cliff: lin(0xad8a6c),
  outer: lin(0xd8c69c),
};

/** The Desert: dusty palm greens and dark cypress by the oases, some dead trees, sandstone rocks, sparse dry scrub. */
const DESERT: Biome = {
  leaves: [
    [0x4f6e2a, 0.8],
    [0x5d7a2e, 1.2],
    [0x6b8634, 1.4],
    [0x7a8f3a, 1.2],
    [0x889440, 1],
    [0x9a9a4c, 0.6],
  ],
  conifers: [0x2f4a2c, 0x38532f, 0x415c33],
  keepPines: 0.3,
  dead: 0.12,
  litter: [0x9a8452, 0xa8905c, 0x8a7444],
  dry: 0.35,
  dryGrass: 0xc2aa62,
  bracken: 0xa8804a,
  ground: DESERT_GROUND,
  map: DESERT_MAP,
  outerSand: true,
  rocks: [0xc49a6c, 0xb0835a, 0xd2ae80, 0xa77a55, 0xbf9670, 0x9c7454, 0xcfa577, 0xb58c66],
  rockMoss: 0xe8d2a2,
  cover: {
    flowers: 0.15,
    sandTufts: 0.8,
    tufts: [0xbfa964, 0xa99a58, 0xcdb878, 0x9c9050],
    scrub: 0.006,
    bushes: [0x7d7a4a, 0x6f6e44, 0x8a8350, 0x5f6640],
  },
  horizon: { meadow: 0xd3b688, grass: 0xdcc196, forest: 0xc49e70, rock: 0xb07a52, rockDark: 0x8f5f40, snow: 0xe0c9a0, haze: 0xd8cfc0 },
};

export const BIOMES: Record<MapKind, Biome> = {
  openPlains: AUTUMN,
  rollingHills: AUTUMN,
  lakelands: { ...AUTUMN, keepPines: 0.5, leaves: [...AUTUMN.leaves.slice(0, 6), [0x6c8d33, 1.8], [0x4f7a2e, 1.4]] },
  twinRivers: AUTUMN,
  goldenBasin: {
    ...AUTUMN,
    leaves: [
      [0xa5431f, 1.2],
      [0xbb6526, 1.8],
      [0xc78c30, 2.6],
      [0xc9a63e, 2.2],
      [0xb3a644, 1.2],
      [0x6f8a35, 1.2],
    ],
    dry: 0.75,
  },
  mountainPasses: { ...AUTUMN, keepPines: 0.8, dead: 0.09 },
  // Nile Valley keeps its dry, warm green look: olive and sun-bleached greens, no autumn colour.
  nileValley: {
    leaves: [
      [0x55752c, 1],
      [0x5f7f2e, 1.2],
      [0x6b8a35, 1.4],
      [0x7a8f3a, 1.2],
      [0x8a9640, 0.9],
      [0x98974a, 0.5],
    ],
    conifers: [0x2b442b, 0x314d30, 0x3a5634],
    keepPines: 0.7,
    dead: 0.03,
    litter: [0x8a7a42, 0x9a8a50, 0x7a6a3a],
    dry: 0.75,
    dryGrass: 0xb0a052,
    bracken: 0x9c7a3e,
  },
  desert: DESERT,
};

/** The biome of a map kind (Open Plains for anything unknown). */
export function biomeOf(kind: string | undefined): Biome {
  return (kind !== undefined ? (BIOMES as Record<string, Biome>)[kind] : undefined) ?? BIOMES.openPlains;
}

/** Close-view terrain colours of a map kind (GROUND unless its biome has its own). */
export const groundOf = (kind: string | undefined): GroundSet => biomeOf(kind).ground ?? GROUND;
/** Strategic terrain colours of a map kind (MAP unless its biome has its own). */
export const mapTonesOf = (kind: string | undefined): MapSet => biomeOf(kind).map ?? MAP;

/** Bark: slender dark trunks and branches, pale birch, grey dead wood. */
export const BARK = {
  broad: lin(0x3e3026),
  pine: lin(0x4a3729),
  birch: lin(0xcfc8b8),
  dead: lin(0x6b6157),
};

/** Leaf and bark colours. Ordered dark to light within each list (trees.ts picks by patch noise). */
export const TREES = {
  pine: [0x24432f, 0x2a4a35, 0x2c5040, 0x2f5638, 0x36603b, 0x3b6743, 0x456f45].map(lin),
  broad: [0x45722f, 0x4a7a3c, 0x4f7d33, 0x587f2f, 0x5c8a36, 0x6b933a, 0x7d9b3c, 0x8a9c40].map(lin),
  /** Birch leaves: lighter and yellower. */
  birch: [0x77983f, 0x83a046, 0x8fa64c].map(lin),
  pineTrunk: lin(0x5b4232),
  broadTrunk: lin(0x6a5039),
  birchTrunk: lin(0xd9d3c4),
};

/** Rock tones: greys with a little warm, cool and green. */
export const ROCKS = [0x8e8b85, 0x7b7975, 0x9b968d, 0x858079, 0x7a7f80, 0x7f8669, 0x9a8f7f, 0x6f7477, 0xa7a299].map(lin);
/** Moss on the tops of some rocks (multiplied by the rock tone). */
export const ROCK_MOSS = lin(0xa6c27a);

/** Ground cover (groundCover.ts): grass tufts, flowers, bushes and pebbles. */
export const COVER = {
  grass: [0x5f8f3c, 0x6a9a42, 0x77a44a, 0x587f37].map(lin),
  dryGrass: [0x86984a, 0x93a052, 0x7c9045].map(lin),
  forestGrass: [0x4a6e35, 0x557a3a].map(lin),
  stem: lin(0x4d7a33),
  flowers: [0xf4f1e6, 0xf2d24e, 0xb88ad8, 0xe2685c, 0x92b4ec, 0xf3a6c8].map(lin),
  bush: [0x3f6a34, 0x4a7638, 0x55803c, 0x3b5f33, 0x617f3a].map(lin),
  pebble: [0x9a958c, 0x86827b, 0xa8a094, 0x8f8a80].map(lin),
};

export const WOOD = {
  plank: lin(0x8d6c47),
  beam: lin(0x5c4430),
  post: lin(0x4f3c2b),
  rail: lin(0x7a5b3b),
};
