// Maps for version 1 (GDD 16, docs/TECH.md section 26.5) and the match rules the lobby sets (GDD 15).

/**
 * The 8 map types: the 4 of version 1, 3 open maps without hard chokepoints (play-test round 8) and the
 * Desert (play-test round 14).
 */
export type MapKind = 'nileValley' | 'mountainPasses' | 'goldenBasin' | 'twinRivers' | 'openPlains' | 'rollingHills' | 'lakelands' | 'desert';

export interface MapDef {
  kind: MapKind;
  name: string;
  /** One line for the lobby. */
  hook: string;
}

export const MAPS: Record<MapKind, MapDef> = {
  nileValley: { kind: 'nileValley', name: 'Nile Valley', hook: 'A great river splits the map. Fords, the dam and floodable farmland.' },
  mountainPasses: { kind: 'mountainPasses', name: 'Mountain Passes', hook: 'Ranges cut the map; neutral forts hold the passes; signal towers on the peaks.' },
  goldenBasin: { kind: 'goldenBasin', name: 'Golden Basin', hook: 'The main gold mine sits in the central basin, ringed by ruins.' },
  twinRivers: { kind: 'twinRivers', name: 'Twin Rivers', hook: 'Two rivers, many fords and 2 neutral city-states.' },
  openPlains: { kind: 'openPlains', name: 'Open Plains', hook: 'Wide rolling grassland with groves and ponds: room to march anywhere.' },
  rollingHills: { kind: 'rollingHills', name: 'Rolling Hills', hook: 'Gentle hills with many ways round, forest patches and streams with wide fords.' },
  lakelands: { kind: 'lakelands', name: 'Lakelands', hook: 'Lakes with broad land between them and lake-town city-states. No river to cross.' },
  desert: { kind: 'desert', name: 'Desert', hook: 'Dunes and mesas with dry wadis between. Oases hold the farms; wood is scarce.' },
};

export const MAP_KINDS: readonly MapKind[] = ['nileValley', 'mountainPasses', 'goldenBasin', 'twinRivers', 'openPlains', 'rollingHills', 'lakelands', 'desert'];

/** Map size (GDD 15): side length in meters. Large suits 3 and 4 players. */
export type MapSize = 'small' | 'normal' | 'large';
export const MAP_SIDE: Record<MapSize, number> = { small: 520, normal: 640, large: 800 };

/** Most players on a map (humans and AIs, not counting the neutral side). */
export const MAX_PLAYERS = 4;

/** Starting resources (GDD 15): a scale on START_RESOURCES. */
export type StartResources = 'low' | 'normal' | 'high';
export const START_RESOURCE_SCALE: Record<StartResources, number> = { low: 0.5, normal: 1, high: 2.5 };

/** Match setup offers these lengths in game minutes. Zero starts play without a truce. */
export const PEACE_MINUTES: readonly number[] = [0, 5, 10, 15, 20, 30, 45, 60];
export interface CombatRules {
  peaceMinutes?: number;
  /** Neutral raiding parties only. Gold rushes and rival armies have their own rules. */
  raiders?: boolean;
}
export const DEFAULT_COMBAT_RULES = { peaceMinutes: 0, raiders: true };

/** Fields can be absent in older saves and rooms. Reject strings, nulls and unsupported durations. */
export function validCombatRules(rules: CombatRules): boolean {
  return (rules.peaceMinutes === undefined || PEACE_MINUTES.includes(rules.peaceMinutes)) &&
    (rules.raiders === undefined || typeof rules.raiders === 'boolean');
}

/** Match rules from the lobby, kept on the World (World.rules). */
export interface GameRules extends CombatRules {
  map: MapKind;
  size: MapSize;
  /** Age everyone starts in (1 to the last age). */
  startAge: number;
  /** The last age anyone can reach (at most LAST_AGE in data/ages.ts). */
  lastAge: number;
  resources: StartResources;
  /** Optional victories (GDD 13.2); the capital win is always on. */
  relicVictory: boolean;
  wonderVictory: boolean;
  /** Random map events (raiders, gold rushes); false turns them off (tutorials). Default true. */
  events?: boolean;
}

export const DEFAULT_RULES: GameRules = {
  ...DEFAULT_COMBAT_RULES,
  map: 'nileValley',
  size: 'normal',
  startAge: 1,
  lastAge: 5,
  resources: 'normal',
  relicVictory: false,
  wonderVictory: false,
};
