// Wonders (GDD 5.9, 13.2). Each nation has one wonder per art era and one Great Wonder (the Wonder
// victory). Era 4 wonders wait for the post-MVP ages.

import { EXPANSION_IDS, HORIZON } from './nations';
import type { NationId } from './nations';
import type { Cost } from './resources';

export type WonderBonus =
  | 'skill'
  | 'research'
  | 'trade'
  | 'vision'
  | 'priests'
  | 'ageCost'
  | 'cityDefense'
  | 'greatWall'
  | 'great';

export interface WonderDef {
  id: string;
  /** Existing model and painting for a matching footprint. */
  artId?: string;
  name: string;
  nation: NationId;
  /** Art era it belongs to (1 to 3), or 0 for the Great Wonder. */
  era: number;
  /** Earliest age. The Great Wonder can be built from the Medieval age (GDD 5.9). */
  minAge: number;
  bonus: WonderBonus;
  /** Bonus size: a fraction, or melee skill points. */
  value: number;
  help: string;
  cost: Cost;
  /** Worker-seconds to build. */
  buildTime: number;
  /** Footprint (m). */
  w: number;
  d: number;
  integrity: number;
}

/** A full wonder crew (GDD 13.2: the Great Wonder takes 10 minutes with a full crew). */
export const WONDER_CREW = 12;
/** Wonder victory countdown after the Great Wonder stands (s) (GDD 13.2: 15 minutes). */
export const WONDER_COUNTDOWN = 900;

const GREAT_TIME = 600 * WONDER_CREW;

const w = (d: WonderDef): WonderDef => d;

const coreWonders: readonly WonderDef[] = [
  // Japan.
  w({ id: 'great_shrine', name: 'Great Shrine', nation: 'japan', era: 1, minAge: 1, bonus: 'skill', value: 0.05, help: '+0.05 melee skill for every squad.', cost: { timber: 600, stone: 400, wealth: 300 }, buildTime: 1800, w: 16, d: 16, integrity: 5000 }),
  w({ id: 'great_buddha_hall', name: 'Great Buddha Hall', nation: 'japan', era: 2, minAge: 3, bonus: 'research', value: 0.2, help: 'Research is 20 percent faster.', cost: { timber: 900, stone: 700, wealth: 600 }, buildTime: 2600, w: 20, d: 18, integrity: 7000 }),
  w({ id: 'dejima', name: 'Dejima Trade Post', nation: 'japan', era: 3, minAge: 5, bonus: 'trade', value: 0.3, help: '+30 percent trade income.', cost: { timber: 1000, stone: 800, wealth: 1000 }, buildTime: 3000, w: 20, d: 16, integrity: 7000 }),
  w({ id: 'white_heron', name: 'White Heron Castle', nation: 'japan', era: 0, minAge: 3, bonus: 'great', value: 0, help: 'The Great Wonder: when it stands, the Wonder victory countdown starts.', cost: { timber: 1500, stone: 2000, wealth: 1500, knowledge: 500 }, buildTime: GREAT_TIME, w: 24, d: 24, integrity: 12000 }),
  // Egypt.
  w({ id: 'lighthouse', name: 'Lighthouse of Alexandria', nation: 'egypt', era: 1, minAge: 1, bonus: 'vision', value: 0.3, help: '+30 percent sight for every unit and building.', cost: { timber: 500, stone: 600, wealth: 300 }, buildTime: 1800, w: 14, d: 14, integrity: 5000 }),
  w({ id: 'karnak', name: 'Karnak Temple', nation: 'egypt', era: 2, minAge: 3, bonus: 'priests', value: 0.5, help: 'Priests train 50 percent faster and heal twice as fast; relics give 50 percent more.', cost: { timber: 700, stone: 1000, wealth: 600 }, buildTime: 2600, w: 22, d: 18, integrity: 7000 }),
  w({ id: 'suez', name: 'Suez Canal Works', nation: 'egypt', era: 3, minAge: 5, bonus: 'trade', value: 0.3, help: '+30 percent trade income.', cost: { timber: 800, stone: 1000, wealth: 1000 }, buildTime: 3000, w: 22, d: 16, integrity: 7000 }),
  w({ id: 'great_pyramid', name: 'Great Pyramid', nation: 'egypt', era: 0, minAge: 3, bonus: 'great', value: 0, help: 'The Great Wonder: when it stands, the Wonder victory countdown starts.', cost: { timber: 1000, stone: 2600, wealth: 1500, knowledge: 500 }, buildTime: GREAT_TIME, w: 26, d: 26, integrity: 12000 }),
  // England.
  w({ id: 'stonehenge', name: 'Stonehenge', nation: 'england', era: 1, minAge: 1, bonus: 'ageCost', value: 0.15, help: 'Age-ups cost 15 percent less.', cost: { timber: 400, stone: 700, wealth: 300 }, buildTime: 1800, w: 18, d: 18, integrity: 5000 }),
  w({ id: 'tower_of_london', name: 'Tower of London', nation: 'england', era: 2, minAge: 3, bonus: 'cityDefense', value: 0.25, help: 'Walls, towers and Town Halls have 25 percent more integrity.', cost: { timber: 700, stone: 1100, wealth: 600 }, buildTime: 2600, w: 20, d: 20, integrity: 9000 }),
  w({ id: 'crystal_palace', name: 'Crystal Palace', nation: 'england', era: 3, minAge: 5, bonus: 'research', value: 0.2, help: 'Research is 20 percent faster.', cost: { timber: 900, stone: 700, metal: 400, wealth: 1000 }, buildTime: 3000, w: 24, d: 14, integrity: 6000 }),
  w({ id: 'westminster', name: 'Palace of Westminster', nation: 'england', era: 0, minAge: 3, bonus: 'great', value: 0, help: 'The Great Wonder: when it stands, the Wonder victory countdown starts.', cost: { timber: 1500, stone: 2200, wealth: 1500, knowledge: 500 }, buildTime: GREAT_TIME, w: 26, d: 16, integrity: 12000 }),
  // Rome (play-test round 8).
  w({ id: 'pantheon', name: 'Pantheon', nation: 'rome', era: 1, minAge: 1, bonus: 'skill', value: 0.05, help: '+0.05 melee skill for every squad.', cost: { timber: 500, stone: 600, wealth: 300 }, buildTime: 1800, w: 16, d: 18, integrity: 5000 }),
  w({ id: 'theodosian_walls', name: 'Theodosian Walls', nation: 'rome', era: 2, minAge: 3, bonus: 'cityDefense', value: 0.25, help: 'Walls, towers and Town Halls have 25 percent more integrity.', cost: { timber: 600, stone: 1200, wealth: 600 }, buildTime: 2600, w: 24, d: 14, integrity: 7000 }),
  w({ id: 'st_peters', name: "St. Peter's Basilica", nation: 'rome', era: 3, minAge: 5, bonus: 'research', value: 0.2, help: 'Research is 20 percent faster.', cost: { timber: 800, stone: 1000, wealth: 1000 }, buildTime: 3000, w: 22, d: 22, integrity: 7000 }),
  w({ id: 'colosseum', name: 'Colosseum', nation: 'rome', era: 0, minAge: 3, bonus: 'great', value: 0, help: 'The Great Wonder: when it stands, the Wonder victory countdown starts.', cost: { timber: 1200, stone: 2500, wealth: 1500, knowledge: 500 }, buildTime: GREAT_TIME, w: 28, d: 24, integrity: 12000 }),
];

/** A linear project rather than a standard building. Paid in sections, never a victory countdown. */
export const GREAT_WALL: WonderDef = {
  id: 'cn_wonder_1', nation: 'chinese', name: 'Great Wall', era: 1, minAge: 3, bonus: 'greatWall', value: 0,
  help: 'Click to pin a map-wide route. Q/E rotate. Click again to build. Select a funded section to steer with Q/E. Shift-click to draw by hand. Infantry march at 2× speed on the wall.',
  cost: { timber: 120, stone: 300, wealth: 100 }, buildTime: 120, w: 24, d: 14, integrity: 7000, artId: 'theodosian_walls',
};

export const WONDERS: readonly WonderDef[] = [...coreWonders, ...EXPANSION_IDS.flatMap(nation => {
  const f = HORIZON[nation];
  return coreWonders.filter(w => w.nation === f.kit).map(w => nation === 'chinese' && w.era === 1 ? GREAT_WALL : ({
    ...w, nation, artId: w.id, id: f.code + '_wonder_' + w.era, name: f.wonders[w.era === 0 ? 3 : w.era - 1]!,
  }));
})];
const byId = new Map(WONDERS.map((x) => [x.id, x]));
export const getWonder = (id: string): WonderDef | undefined => byId.get(id);

/** Wonders a nation can build at an age (each at most once per player). */
export const wondersFor = (nation: NationId, age: number): WonderDef[] => WONDERS.filter((x) => x.nation === nation && x.minAge <= age);
