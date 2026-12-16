// Wonder models (GDD 5.9, docs/TECH.md 26.6): one authored model per WonderDef, in the style of its
// own nation and art era (the Great Wonders in the era their monument belongs to). Each stays inside
// its WonderDef footprint, reads at RTS distance and flies the owner's colour.

import { nationKit } from '../../../data/nations';
import { getWonder, type WonderDef } from '../../../data/wonders';
import type { Mesher } from './Mesher';
import { styleOf, type Style } from './style';
import { dejima, greatBuddhaHall, greatShrine, whiteHeron } from './wondersJapan';
import { greatPyramid, karnak, lighthouse, suez } from './wondersEgypt';
import { crystalPalace, stonehenge, towerOfLondon, westminster } from './wondersEngland';
import { colosseum, pantheon, stPeters, theodosianWalls } from './wondersRome';

type WonderGen = (m: Mesher, s: Style, w: number, d: number) => void;

/** Generator and art era of each wonder id. */
const KIT: Record<string, { gen: WonderGen; era: number }> = {
  great_shrine: { gen: greatShrine, era: 1 },
  great_buddha_hall: { gen: greatBuddhaHall, era: 2 },
  dejima: { gen: dejima, era: 3 },
  white_heron: { gen: whiteHeron, era: 3 },
  lighthouse: { gen: lighthouse, era: 1 },
  karnak: { gen: karnak, era: 2 },
  suez: { gen: suez, era: 3 },
  great_pyramid: { gen: greatPyramid, era: 1 },
  stonehenge: { gen: stonehenge, era: 1 },
  tower_of_london: { gen: towerOfLondon, era: 2 },
  crystal_palace: { gen: crystalPalace, era: 3 },
  westminster: { gen: westminster, era: 3 },
  pantheon: { gen: pantheon, era: 2 },
  theodosian_walls: { gen: theodosianWalls, era: 2 },
  st_peters: { gen: stPeters, era: 3 },
  colosseum: { gen: colosseum, era: 2 },
};

/** True when the wonder id has an authored model. */
export const hasWonderModel = (id: string): boolean => KIT[getWonder(id)?.artId ?? id] !== undefined;

/** The building style a wonder is drawn in: its nation, in its monument's art era. */
export function wonderStyle(def: WonderDef): Style {
  const k = KIT[def.artId ?? def.id];
  return styleOf(nationKit(def.nation), k ? k.era : def.era >= 1 ? def.era : 2);
}

/** Build a wonder's model for its footprint (w by d, the WonderDef size). */
export function wonder(m: Mesher, def: WonderDef, w: number, d: number): void {
  const k = KIT[def.artId ?? def.id];
  const s = wonderStyle(def);
  if (k) {
    k.gen(m, s, w, d);
    return;
  }
  // A wonder without an authored model (new data): its nation's Great Wonder look at this size.
  const fallback = def.nation === 'japan' ? whiteHeron : def.nation === 'egypt' ? greatPyramid : def.nation === 'rome' ? colosseum : westminster;
  fallback(m, s, w, d);
}
