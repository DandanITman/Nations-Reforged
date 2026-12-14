// Seeded map generation (docs/TECH.md sections 7 and 26.5). The same seed and options always give the
// same map. With a `kind`, generateMap builds one of the 4 maps of version 1 (GDD 16: Nile Valley,
// Mountain Passes, Golden Basin, Twin Rivers) for 2 to 4 players (kinds/). Without one (and at most
// 2 players) it builds the classic milestone 1 river map (classic.ts), which the battle sandbox and the
// milestone 1 to 4 tests use.

import { MAX_PLAYERS, type MapKind } from '../../data/maps';
import { generateClassic } from './classic';
import type { MapGenInfo } from './info';
import { generateKind } from './kinds/pipeline';
import type { MapData } from './types';

export { BRIDGE_WIDTH, SHALLOW_MAX, WATER_LEVEL } from './constants';
export type {
  BasinInfo,
  CrossingInfo,
  HubInfo,
  IslandInfo,
  MapGenInfo,
  PassInfo,
  RareSetInfo,
  RiverInfo,
  StartKitInfo,
  StartProfile,
} from './info';

export interface MapOptions {
  width?: number;
  depth?: number;
  /** Map type (data/maps.ts). Omitted: the classic milestone 1 river map (2 players only). */
  kind?: MapKind;
  /** Players with a start area (2 to MAX_PLAYERS), not counting the neutral side. */
  players?: number;
}

export function generateMap(seed: number, options: MapOptions = {}): MapData {
  return generateMapWithInfo(seed, options).map;
}

/** generateMap plus the layout behind it: rivers, fords, passes, island, hub, basin, start kits. */
export function generateMapWithInfo(seed: number, options: MapOptions = {}): { map: MapData; info: MapGenInfo } {
  const width = options.width ?? 600;
  const depth = options.depth ?? 600;
  const players = Math.max(2, Math.min(MAX_PLAYERS, Math.round(options.players ?? 2)));
  if (options.kind === undefined && players <= 2) return generateClassic(seed, width, depth);
  return generateKind(seed, { width, depth, kind: options.kind ?? 'nileValley', players });
}
