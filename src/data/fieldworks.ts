// Field defenses for Dig In (GDD 10.4, docs/TECH.md section 24). Squads (or engineers, faster) build
// them where they stand. Cover cuts incoming ranged hits for soldiers in or behind them (GDD 9.11).

import type { Cost } from './resources';

export type FieldworkKind =
  | 'stakes'
  | 'shieldWall'
  | 'palisade'
  | 'pavise'
  | 'gabion'
  | 'abatis'
  | 'trench'
  | 'wire'
  | 'sandbags'
  | 'tankTrap'
  | 'deployable'
  /** Play-test round 10b: Japan's Umadome bamboo fence (the Teppo's Fence button, data/japan.ts UMADOME). */
  | 'umadome';

export interface FieldworkDef {
  kind: FieldworkKind;
  name: string;
  /** Earliest age 1 to 8. */
  age: number;
  /** Footprint along the line and depth (m). */
  w: number;
  d: number;
  /** Share of ranged hits on soldiers in or right behind it that become misses (0 to 1). */
  cover: number;
  /** Blocks movement (a solid nav obstacle). */
  blocks: boolean;
  /** Charging cavalry that runs into it is stopped and takes casualties (stakes, abatis, tank traps). */
  antiCav: boolean;
  /** Worker-seconds to build (a soldier counts as 1, an engineer as 3). */
  buildTime: number;
  integrity: number;
  cost: Cost;
}

const f = (d: FieldworkDef): FieldworkDef => d;

export const FIELDWORKS: Record<FieldworkKind, FieldworkDef> = {
  stakes: f({ kind: 'stakes', name: 'Sharp Stakes', age: 1, w: 4, d: 1.2, cover: 0, blocks: false, antiCav: true, buildTime: 20, integrity: 120, cost: { timber: 10 } }),
  shieldWall: f({ kind: 'shieldWall', name: 'Shield Wall', age: 2, w: 4, d: 0.6, cover: 0.3, blocks: false, antiCav: false, buildTime: 10, integrity: 150, cost: {} }),
  palisade: f({ kind: 'palisade', name: 'Field Palisade', age: 3, w: 4, d: 0.6, cover: 0.4, blocks: true, antiCav: true, buildTime: 30, integrity: 300, cost: { timber: 20 } }),
  pavise: f({ kind: 'pavise', name: 'Pavises', age: 3, w: 3, d: 0.5, cover: 0.5, blocks: false, antiCav: false, buildTime: 12, integrity: 160, cost: { timber: 10 } }),
  gabion: f({ kind: 'gabion', name: 'Gabions', age: 4, w: 4, d: 1.2, cover: 0.55, blocks: true, antiCav: false, buildTime: 30, integrity: 600, cost: { timber: 15 } }),
  abatis: f({ kind: 'abatis', name: 'Abatis', age: 5, w: 5, d: 2, cover: 0.2, blocks: true, antiCav: true, buildTime: 25, integrity: 300, cost: { timber: 20 } }),
  trench: f({ kind: 'trench', name: 'Shallow Trench', age: 6, w: 5, d: 1.5, cover: 0.6, blocks: false, antiCav: false, buildTime: 40, integrity: 900, cost: {} }),
  wire: f({ kind: 'wire', name: 'Barbed Wire', age: 6, w: 6, d: 1.2, cover: 0, blocks: false, antiCav: true, buildTime: 20, integrity: 200, cost: { metal: 15 } }),
  sandbags: f({ kind: 'sandbags', name: 'Sandbags', age: 7, w: 4, d: 1, cover: 0.65, blocks: false, antiCav: false, buildTime: 25, integrity: 800, cost: { timber: 5, metal: 5 } }),
  tankTrap: f({ kind: 'tankTrap', name: 'Tank Traps', age: 7, w: 4, d: 1.5, cover: 0.1, blocks: true, antiCav: true, buildTime: 30, integrity: 1200, cost: { metal: 25 } }),
  deployable: f({ kind: 'deployable', name: 'Deployable Cover', age: 8, w: 4, d: 0.8, cover: 0.7, blocks: false, antiCav: false, buildTime: 8, integrity: 700, cost: { metal: 15, oil: 5 } }),
  // Play-test round 10b (Japan): planted by the Fence button only, never by Dig In. Palisade-like against horse,
  // with light cover; it does not block, so the gunners step through its gaps.
  umadome: f({ kind: 'umadome', name: 'Bamboo Fences', age: 4, w: 4, d: 0.8, cover: 0.2, blocks: false, antiCav: true, buildTime: 20, integrity: 220, cost: { timber: 10 } }),
};

/** The Dig In set of an age (GDD 10.4): what a dug-in squad builds in front and around it. */
export const DIG_IN: readonly (readonly FieldworkKind[])[] = [
  [],
  ['stakes'],
  ['shieldWall', 'stakes'],
  ['palisade', 'pavise'],
  ['gabion', 'stakes'],
  ['abatis', 'gabion'],
  ['trench', 'wire'],
  ['sandbags', 'tankTrap'],
  ['deployable', 'sandbags'],
];

/** Fieldworks a dug-in army may have per squad, and the most per player. */
export const FIELDWORKS_PER_SQUAD = 3;
export const FIELDWORK_LIMIT = 120;
