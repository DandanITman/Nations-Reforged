// Generator side data (docs/TECH.md section 26.5): the layout behind a generated map, for tests,
// debug views and later map features. The map itself is MapData (types.ts).

import type { RiverInfo } from './river';

export type { RiverInfo } from './river';

export interface CrossingInfo {
  kind: 'ford' | 'bridge';
  x: number;
  z: number;
  /** Arc length along its river. */
  s: number;
  /** Half extent of the crossing along the river in meters. */
  halfLength: number;
  /** Index of its river in MapGenInfo.rivers. */
  river: number;
}

/** A pass through a mountain range (Mountain Passes). */
export interface PassInfo {
  /** Middle of the pass, on the range's centreline. */
  x: number;
  z: number;
  /** Unit direction through the pass, from one side of the range to the other. */
  ax: number;
  az: number;
  /** Half width of the corridor (m) and half its length through the range (m). */
  halfWidth: number;
  halfLength: number;
  /** The neutral fort's niche beside the corridor: its centre and radius (m). */
  fortX: number;
  fortZ: number;
  niche: number;
}

/** The island in the middle of the great river (Nile Valley), with the main gold mine and the landmark on it. */
export interface IslandInfo {
  x: number;
  z: number;
  /** Radius of the dry island (m). */
  radius: number;
  /** Outer radius of the channel ring around it (m). */
  outer: number;
  /** Middle of each shallow crossing from a bank to the island. */
  fords: { x: number; z: number }[];
}

/** The high valley where mountain ranges meet (Mountain Passes), with the main gold mine and the landmark in it. */
export interface HubInfo {
  x: number;
  z: number;
  /** Radius of the flat valley floor (m) and its height. */
  radius: number;
  floor: number;
  /** Lower end of each ramp up into the valley, and its unit direction outward. */
  ramps: { x: number; z: number; ax: number; az: number }[];
}

/** The central basin of Golden Basin. */
export interface BasinInfo {
  x: number;
  z: number;
  /** Radius of the rim (m) and the floor height. */
  radius: number;
  floor: number;
  /** Angles of the gentle entrances through the steep rim (direction (sin a, cos a) from the centre). */
  entrances: number[];
}

/** Ground a start was shaped with, for the Fortify specials (GDD 8.4, 8.5). */
export type StartProfile = 'flat' | 'dome' | 'ridge' | 'wall';

/** A start area's planned layout. */
export interface StartKitInfo {
  x: number;
  z: number;
  /** Facing of the capital (toward the map centre). */
  rot: number;
  /** Handedness of the start frame: -1 where the layout mirrors this start (kinds/layout.ts). */
  hand: 1 | -1;
  /** The spot planned for the first woodcutter camp, inside the start forest. */
  woodcutter: { x: number; z: number };
  profile: StartProfile;
  /** The pond beside a dome start (water for the Cataract fort), or null. */
  pond: { x: number; z: number; r: number } | null;
}

/** A set of rare sites placed together (docs/TECH.md section 31), by their map.rares ids. */
export interface RareSetInfo {
  /**
   * 'start': one per start inside its level 1 territory; 'near': one per player 90 to 160 m out on its
   * side (in both, ids[k] is player k's); 'contested': the middle third's sites, one or more.
   */
  role: 'start' | 'near' | 'contested';
  ids: number[];
}

export interface MapGenInfo {
  /** The main river (empty on maps without one). */
  river: RiverInfo;
  /** Every river centreline (river arms on the river maps). */
  rivers: RiverInfo[];
  /** Fords along the rivers (the island crossing of Nile Valley is in `island`). */
  crossings: CrossingInfo[];
  passes: PassInfo[];
  island: IslandInfo | null;
  hub: HubInfo | null;
  basin: BasinInfo | null;
  starts: StartKitInfo[];
  /** The rare sites as placed: start, near and contested sets (map.rares ids). */
  rares: RareSetInfo[];
  /**
   * Planned sites for each player's second and third city (play-test round 16): flat open ground round
   * each, in founding reach of the capital, the same local offset from every start. `start` is the player.
   */
  cities: { x: number; z: number; start: number }[];
  /** Attempt that produced the map: 0 normally, higher when a check forced a re-roll. */
  attempt: number;
  /** Why each earlier attempt was re-rolled (debug). */
  rerolls: string[];
}
