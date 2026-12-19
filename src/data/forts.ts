// Fortifications (GDD section 8): the Fortify menu layouts, and the wall style of each nation in each art era.
// Wall costs are per meter of wall; towers and gates are per piece. Integrity is structure points.
// Wall timber was cut to about a third in every era after the 2026-10-24 play-test.
// Round 13b (siegetune): Egypt's era 1 mudbrick tower 700 (was 800), so a stone thrower (352 a hit) breaks it in two hits like the era 1 wood and earth towers.

import { fromKits } from './nations';
import type { NationId } from './nations';
import type { Cost } from './resources';
import { RANGED, type RangedWeaponDef } from './weapons';

/** Fortify menu layouts (GDD 8.2): Tight, Roomy, and each nation's specials. */
export type FortLayout = 'tight' | 'roomy' | 'teikaku' | 'renkaku' | 'cataract' | 'castleTown' | 'squareFort';

export interface LayoutDef {
  id: FortLayout;
  name: string;
  /** Short help text for the Fortify menu. */
  help: string;
  /** Terrain the special needs, checked by the planner. 'none' for Tight and Roomy. */
  needs: 'none' | 'edge' | 'water';
  /** Earliest art era (GDD 8.4 to 8.6). */
  minEra: number;
}

export const LAYOUTS: Record<FortLayout, LayoutDef> = {
  tight: { id: 'tight', name: 'Tight', help: 'A cheaper, close ring around the buildings. No room to grow inside.', needs: 'none', minEra: 1 },
  roomy: { id: 'roomy', name: 'Roomy', help: 'A wider ring with room to grow and a muster yard. Costs more.', needs: 'none', minEra: 1 },
  teikaku: { id: 'teikaku', name: 'Teikaku Ladder', help: 'The keep backs onto a cliff or river; the edge is a free wall.', needs: 'edge', minEra: 2 },
  renkaku: { id: 'renkaku', name: 'Renkaku Line', help: 'Builds a ridge with one approach on flat ground. Cross walls divide the enclosures.', needs: 'none', minEra: 2 },
  cataract: { id: 'cataract', name: 'Cataract Fort', help: 'Builds a hill with one approach if needed. Spur walls guard the nearby water.', needs: 'water', minEra: 1 },
  squareFort: { id: 'squareFort', name: 'Square Fort', help: 'Encloses the Town Hall with four corner towers. The first tower fills the moat for free.', needs: 'none', minEra: 1 },
  castleTown: { id: 'castleTown', name: 'Castle-and-Town', help: 'The castle is built into one corner of the town wall.', needs: 'none', minEra: 2 },
};

/** Which specials each nation has (GDD 8.2: some have none, some more than one). */
export const NATION_SPECIALS: Record<NationId, readonly FortLayout[]> = fromKits<readonly FortLayout[]>({
  japan: ['teikaku', 'renkaku'],
  egypt: ['cataract'],
  england: ['squareFort', 'castleTown'],
  // Rome builds no special layout: its strength is the field army (play-test round 8).
  rome: [],
}, () => []);

/** Fortify walls, gates and towers take a third less labor, including fixed-price rings. */
export const WALL_WORK_SCALE = 2 / 3;

/** England's compact city upgrade includes every wall, tower, gate and the moat. */
export const SQUARE_FORT = { cost: { timber: 40, stone: 20 }, buildPerMeter: 0.5 * WALL_WORK_SCALE } as const;

/** Japan pays for the capital keep once, plus a fixed price for a new perimeter. */
export const RENKAKU_PALACE = {
  name: 'Castle Palace', age: 2, integrity: 600, cost: { timber: 40, stone: 40 },
  walls: { cost: { timber: 40, stone: 60 }, buildPerMeter: .85 * WALL_WORK_SCALE },
} as const;

/** Ring distance beyond the city's buildings (m): Tight close, Roomy with room to grow (GDD 8.3). */
export const RING_MARGIN: Record<'tight' | 'roomy', number> = { tight: 6, roomy: 28 };

export type WallMaterial = 'wood' | 'earth' | 'mudbrick' | 'stone' | 'brick' | 'concrete' | 'sand' | 'hesco';
export type TowerWeapon = 'arrows' | 'guns' | 'cannon' | 'mg' | 'missiles';

/** Medieval and Gunpowder share wall models, but crews need Gunpowder to fire guns. */
export function towerWeaponAtAge(weapon: TowerWeapon, age: number): TowerWeapon {
  return age < 4 ? 'arrows' : weapon;
}

export interface FortStyle {
  /** What the Tight and Roomy rings are called in this nation and era (GDD 8.4 to 8.6). */
  tightName: string;
  roomyName: string;
  material: WallMaterial;
  wallHeight: number;
  wallThickness: number;
  towerHeight: number;
  /** Tower spacing along the wall (m); Tight packs them closer (x 0.7). */
  towerSpacing: number;
  costPerMeter: Cost;
  towerCost: Cost;
  gateCost: Cost;
  integrityPerMeter: number;
  towerIntegrity: number;
  gateIntegrity: number;
  /** Armament available after upgrading towers, subject to the owner's age. */
  towerWeapon: TowerWeapon;
  /** Worker-seconds per meter of wall (towers and gates count as 12 m). */
  buildPerMeter: number;
}

/** Play-test round 10: walls, towers and gates cost half the listed numbers below. */
export const WALL_COST_SCALE = 0.5;

const scaleCost = (c: Cost, whole: boolean): Cost => {
  const out: Cost = {};
  for (const [r, v] of Object.entries(c)) out[r as keyof Cost] = whole ? Math.round(v * WALL_COST_SCALE) : Math.round(v * WALL_COST_SCALE * 100) / 100;
  return out;
};

// Wall spans and gates give way before the emplacements covering them.
const s = (o: FortStyle): FortStyle => ({
  ...o,
  buildPerMeter: o.buildPerMeter * WALL_WORK_SCALE,
  costPerMeter: scaleCost(o.costPerMeter, false),
  towerCost: scaleCost(o.towerCost, true),
  gateCost: scaleCost(o.gateCost, true),
  integrityPerMeter: Math.round(o.integrityPerMeter * 0.72),
  gateIntegrity: Math.round(o.gateIntegrity * 0.8),
});

/** FORT_STYLES[nation][era - 1]. */
export const FORT_STYLES: Record<NationId, readonly FortStyle[]> = fromKits<readonly FortStyle[]>({
  japan: [
    s({ tightName: 'Hilltop Stockade', roomyName: 'Moated Village', material: 'wood', wallHeight: 3, wallThickness: 0.6, towerHeight: 6, towerSpacing: 30, costPerMeter: { timber: 1.3 }, towerCost: { timber: 20 }, gateCost: { timber: 17 }, integrityPerMeter: 40, towerIntegrity: 500, gateIntegrity: 450, towerWeapon: 'arrows', buildPerMeter: 2 }),
    s({ tightName: 'Mountain Castle', roomyName: 'Rinkaku Rings', material: 'stone', wallHeight: 6, wallThickness: 2.5, towerHeight: 11, towerSpacing: 34, costPerMeter: { stone: 6, timber: 0.7 }, towerCost: { stone: 90, timber: 13 }, gateCost: { stone: 80, timber: 13 }, integrityPerMeter: 110, towerIntegrity: 1400, gateIntegrity: 1100, towerWeapon: 'guns', buildPerMeter: 4 }),
    s({ tightName: 'Star Fort', roomyName: 'Sogamae Outer Wall', material: 'earth', wallHeight: 6, wallThickness: 6, towerHeight: 7, towerSpacing: 40, costPerMeter: { stone: 5, timber: 1 }, towerCost: { stone: 120, metal: 40 }, gateCost: { stone: 90, metal: 20 }, integrityPerMeter: 160, towerIntegrity: 1800, gateIntegrity: 1300, towerWeapon: 'cannon', buildPerMeter: 4 }),
    s({ tightName: 'Tunnel Strongpoint', roomyName: 'Tunnel Network', material: 'concrete', wallHeight: 2.2, wallThickness: 2, towerHeight: 2.6, towerSpacing: 30, costPerMeter: { stone: 4, metal: 3 }, towerCost: { metal: 120, stone: 80 }, gateCost: { metal: 60 }, integrityPerMeter: 200, towerIntegrity: 2400, gateIntegrity: 1200, towerWeapon: 'mg', buildPerMeter: 3 }),
  ],
  egypt: [
    s({ tightName: 'Square Mudbrick Fort', roomyName: 'Buhen Plan', material: 'mudbrick', wallHeight: 5, wallThickness: 3, towerHeight: 8, towerSpacing: 28, costPerMeter: { stone: 2, timber: 0.7 }, towerCost: { stone: 40, timber: 10 }, gateCost: { stone: 50, timber: 10 }, integrityPerMeter: 70, towerIntegrity: 700, gateIntegrity: 700, towerWeapon: 'arrows', buildPerMeter: 1.4 }),
    s({ tightName: 'Hill Citadel', roomyName: 'Town Wall with Great Gates', material: 'stone', wallHeight: 7, wallThickness: 3, towerHeight: 11, towerSpacing: 34, costPerMeter: { stone: 6, timber: 0.7 }, towerCost: { stone: 90, timber: 13 }, gateCost: { stone: 100, timber: 10 }, integrityPerMeter: 110, towerIntegrity: 1400, gateIntegrity: 1300, towerWeapon: 'guns', buildPerMeter: 4 }),
    s({ tightName: 'Nile Battery Fort', roomyName: 'Ring of Earth Forts', material: 'earth', wallHeight: 5, wallThickness: 6, towerHeight: 6, towerSpacing: 40, costPerMeter: { stone: 4, timber: 1 }, towerCost: { stone: 110, metal: 40 }, gateCost: { stone: 80, metal: 20 }, integrityPerMeter: 160, towerIntegrity: 1800, gateIntegrity: 1300, towerWeapon: 'cannon', buildPerMeter: 3 }),
    s({ tightName: 'Sand Berm Strongpoint', roomyName: 'Sand Rampart Ring', material: 'sand', wallHeight: 3, wallThickness: 6, towerHeight: 3, towerSpacing: 32, costPerMeter: { stone: 2, metal: 2 }, towerCost: { metal: 100, stone: 60 }, gateCost: { metal: 40 }, integrityPerMeter: 190, towerIntegrity: 2200, gateIntegrity: 1100, towerWeapon: 'mg', buildPerMeter: 1.5 }),
  ],
  england: [
    s({ tightName: 'Ringwork', roomyName: 'Hillfort Ramparts', material: 'earth', wallHeight: 3, wallThickness: 4, towerHeight: 6, towerSpacing: 32, costPerMeter: { timber: 1, stone: 1 }, towerCost: { timber: 20 }, gateCost: { timber: 20 }, integrityPerMeter: 55, towerIntegrity: 600, gateIntegrity: 500, towerWeapon: 'arrows', buildPerMeter: 2 }),
    s({ tightName: 'Motte and Stone Keep', roomyName: 'Concentric Walls', material: 'stone', wallHeight: 8, wallThickness: 2.8, towerHeight: 13, towerSpacing: 30, costPerMeter: { stone: 7, timber: 0.7 }, towerCost: { stone: 110, timber: 13 }, gateCost: { stone: 110, timber: 13 }, integrityPerMeter: 125, towerIntegrity: 1600, gateIntegrity: 1400, towerWeapon: 'guns', buildPerMeter: 4.5 }),
    s({ tightName: 'Polygon Fort', roomyName: 'Ring of Detached Forts', material: 'brick', wallHeight: 6, wallThickness: 5, towerHeight: 8, towerSpacing: 40, costPerMeter: { stone: 5, timber: 0.7, metal: 1 }, towerCost: { stone: 120, metal: 50 }, gateCost: { stone: 90, metal: 30 }, integrityPerMeter: 170, towerIntegrity: 1900, gateIntegrity: 1400, towerWeapon: 'cannon', buildPerMeter: 4 }),
    s({ tightName: 'Pillbox Hedgehog', roomyName: 'Stop-Line Ring', material: 'hesco', wallHeight: 2.4, wallThickness: 1.5, towerHeight: 2.6, towerSpacing: 28, costPerMeter: { stone: 3, metal: 2 }, towerCost: { metal: 110, stone: 70 }, gateCost: { metal: 50 }, integrityPerMeter: 180, towerIntegrity: 2300, gateIntegrity: 1100, towerWeapon: 'mg', buildPerMeter: 1.2 }),
  ],
  // Rome (play-test round 8): the earth and timber rampart of a legion camp, then the stone and brick
  // land walls of Constantinople. Same wall forms as England (data/wallWalk.ts), numbers between Egypt's and England's.
  rome: [
    s({ tightName: 'Castra', roomyName: 'Agger and Fossa', material: 'earth', wallHeight: 3, wallThickness: 4, towerHeight: 6, towerSpacing: 30, costPerMeter: { timber: 1, stone: 1 }, towerCost: { timber: 20 }, gateCost: { timber: 20 }, integrityPerMeter: 55, towerIntegrity: 600, gateIntegrity: 500, towerWeapon: 'arrows', buildPerMeter: 1.8 }),
    s({ tightName: 'Kastron', roomyName: 'Theodosian Walls', material: 'stone', wallHeight: 7, wallThickness: 3, towerHeight: 12, towerSpacing: 32, costPerMeter: { stone: 6, timber: 0.7 }, towerCost: { stone: 100, timber: 13 }, gateCost: { stone: 100, timber: 13 }, integrityPerMeter: 115, towerIntegrity: 1500, gateIntegrity: 1300, towerWeapon: 'guns', buildPerMeter: 4 }),
    s({ tightName: 'Bastion Fort', roomyName: 'Ring of Ravelins', material: 'brick', wallHeight: 6, wallThickness: 5, towerHeight: 8, towerSpacing: 40, costPerMeter: { stone: 5, timber: 0.7, metal: 1 }, towerCost: { stone: 120, metal: 50 }, gateCost: { stone: 90, metal: 30 }, integrityPerMeter: 165, towerIntegrity: 1850, gateIntegrity: 1350, towerWeapon: 'cannon', buildPerMeter: 4 }),
    s({ tightName: 'Bunker Line', roomyName: 'Fortified Line', material: 'concrete', wallHeight: 2.2, wallThickness: 2, towerHeight: 2.6, towerSpacing: 28, costPerMeter: { stone: 3, metal: 2 }, towerCost: { metal: 110, stone: 70 }, gateCost: { metal: 50 }, integrityPerMeter: 180, towerIntegrity: 2300, gateIntegrity: 1100, towerWeapon: 'mg', buildPerMeter: 1.2 }),
  ],
});

/** GDD 8.1: from the Gunpowder age, walls of an older era take this much extra cannon damage. */
export const OLD_WALL_CANNON_MULT = 2;

/** GDD 8.1: wall upkeep in wealth per minute per 100 m of wall, and per tower. */
export const UPKEEP_PER_100M = 4;
export const UPKEEP_PER_TOWER = 1;

/** GDD 8.1 wall limit: the most wall a city may have (m) by city level 1 to 5. */
export const WALL_LIMIT: readonly number[] = [0, 320, 420, 520, 620, 720];

/** Capture rules (GDD 7.3, 7.4, 13.1). */
export const CAPTURE = {
  /** City square radius around the Town Hall where the capture bar fills (m). */
  squareRadius: 22,
  /** Seconds to capture with a full company of infantry in the square. */
  time: 30,
  /** Infantry soldiers in the square for the fastest capture. */
  fullCompany: 24,
  /** Unrest and capture shield after a capture (s). */
  unrest: 120,
  shield: 120,
  /** Output share during unrest. */
  unrestOutput: 0.5,
  /** Rush protection (GDD 13.4): capital Town Hall arrows x3 for the first minutes (s). */
  rushGuard: 480,
  /**
   * Play-test round 2 (TECH 33.x, broken Town Hall): a Town Hall at or below this share of integrity is broken; damage holds it there.
   * Play-test round 12: a capital can be captured only once its Town Hall is burnt down to this floor.
   */
  hallBreakShare: 0.1,
  /** A broken Town Hall cannot be repaired for this long after it broke (s). */
  hallRepairLock: 180,
  /** Seconds from the break until the city falls to the capturer (paused while contested). */
  hallCountdown: 30,
  /** The capturer's military must stand within this distance of the Town Hall for the countdown to run (m). */
  hallReach: 60,
  /** The countdown is cancelled after the capturer has nobody within reach for this long in a row (s). */
  hallLeaveGrace: 10,
};

// ---- Milestone 4 build numbers (TECH 23) ----

/** Wall pieces: longest wall segment (m), gate opening width (m) and tower footprint side by era 1 to 4 (m). */
export const MAX_SEGMENT = 10;
export const GATE_WIDTH = 6;
export const TOWER_SIZE: readonly number[] = [0, 5, 7, 8, 5];

/** Gates per ring (GDD 8.3): Tight 1 to 2, Roomy 3 to 4. */
export const GATES: Record<'tight' | 'roomy', { min: number; max: number }> = { tight: { min: 1, max: 2 }, roomy: { min: 3, max: 4 } };

/** Upgrading walls to the current era's style costs this share of a new ring (GDD 8.1). */
export const UPGRADE_SHARE = 0.5;

/** England's Medieval perk (GDD 8.6): 2 extra wall steps inside era 2, each +20 percent integrity. */
export const ENGLAND_STEPS = 2;
export const STEP_INTEGRITY = 0.2;

/** A tower covers a local stretch of wall. Only mobile field guns get canister. */
const BATTERY: RangedWeaponDef = { ...RANGED.cannon, range: 44, canisterRange: 0 };
export const TOWER_WEAPONS: Record<TowerWeapon, RangedWeaponDef> = {
  arrows: RANGED.tower_bow,
  guns: RANGED.tower_gun,
  cannon: BATTERY,
  mg: RANGED.tower_gun,
  missiles: BATTERY,
};

/** Leave gaps between cannon towers even when upgrading a very dense early ring. */
export const BATTERY_SPACING = 48;

/**
 * Structures that shoot (TECH 23.2): `shots` projectiles every `period` seconds at enemies within the
 * weapon's range. Towers take their weapon from their wall style (Building.fort.weapon). For a Town
 * Hall, `shots` is the volley with nobody inside, fired as one quick burst; citizens sheltering inside
 * add arrows to it (TOWN_BELL.citizensPerArrow). Citizens sheltering in a fort add arrows to its volley
 * the same way (play-test round 10); a fort with `shots: 0` shoots only while citizens shelter in it.
 */
export const STRUCTURE_FIRE: Partial<
  Record<'town_hall' | 'tower' | 'border_fort' | 'river_fort' | 'siege_fort' | 'watch_fort' | 'supply_fort' | 'royal_keep', { shots: number; period: number }>
> = {
  town_hall: { shots: 1, period: 3 },
  tower: { shots: 4, period: 6 },
  border_fort: { shots: 6, period: 7 },
  river_fort: { shots: 6, period: 7 },
  siege_fort: { shots: 4, period: 8 },
  watch_fort: { shots: 0, period: 6 },
  supply_fort: { shots: 0, period: 7 },
  // Play-test round 10b: England's signature Royal Keep (data/signatures.ts) shoots heavy volleys.
  royal_keep: { shots: 8, period: 6 },
};
/** Towers fire by their weapon (overrides STRUCTURE_FIRE.tower). */
export const TOWER_FIRE: Record<TowerWeapon, { shots: number; period: number }> = {
  arrows: { shots: 4, period: 6 },
  guns: { shots: 3, period: 8 },
  cannon: { shots: 1, period: 20 },
  mg: { shots: 6, period: 6 },
  missiles: { shots: 1, period: 20 },
};

/** Standalone forts (GDD 8.7). */
export const STANDALONE = {
  /** Watch forts and towers link into a signal chain when within this distance (m). */
  signalLink: 140,
  /** A watch fort spots enemies within this distance (m). */
  watchSight: 120,
  /** A border fort pushes territory this far around it (m). */
  borderTerritory: 50,
  /** Supply fort and siege fort supply radius (m). */
  supplyRadius: 40,
  /** River fort: must stand within this distance of a ford (m). */
  riverFordDistance: 40,
  /** Siege fort: must stand within this distance of an enemy Town Hall (m), on any ground. */
  siegeReach: 160,
  /** Siege fort: and at least this far from every enemy Town Hall (m). */
  siegeMin: 60,
  /** One-night castle (GDD 8.9): Japanese siege fort with at least this many trees within 20 m stays hidden while built. */
  forestTrees: 6,
  /** Radius the one-night castle counts its trees in (m). */
  forestRadius: 20,
  /** Fatigue (0 to 1) the enemy city's squads near a revealed hidden siege fort are left with at least. */
  revealFatigue: 0.75,
  /** Reveal radius around the castle for the fatigue shock (m). */
  revealRadius: 200,
};

/** Water access (GDD 8.9). */
export const WATER = {
  /** A city has a water point if water is within this distance of its Town Hall (m). */
  reach: 90,
  /** Enemies within this distance of the water point hold it. */
  holdRadius: 15,
  /** Seconds they must hold it before the water is cut. */
  holdTime: 30,
  /** Fatigue per second defending squads gain while the water is cut; they cannot rest below it. */
  thirst: 0.02,
  /** Most fatigue thirst alone brings. */
  thirstMax: 0.8,
};

/**
 * Castle ditch and moat (docs/TECH.md section 33.x, play-test round 3): a trench dug round a city's
 * outermost wall ring, with causeways of undug ground before the gates; near water it can be flooded.
 */
export const DITCH = {
  /** Earliest age to dig a ditch (1 Ancient) and to flood it into a moat (3 Medieval). */
  minAge: 1,
  moatAge: 3,
  /** Clear ground between the wall's outer face and the ditch's near edge (m). */
  gap: 6,
  /** Trench width across (m) and depth (m, for render). */
  width: 4,
  depth: 2,
  /** Longest ditch piece along the ring (m), like MAX_SEGMENT for walls. */
  maxPiece: 10,
  /** Undug ground left before each gate of the ring (m wide). */
  causeway: 8,
  /** Price per meter of ditch (Wealth) and worker-seconds per meter. */
  costPerMeter: { wealth: 0.5 } as Cost,
  buildPerMeter: 1.5,
  /** Integrity (fill points) per meter of a dry ditch; a moat piece has `moatMult` times as much. */
  integrityPerMeter: 30,
  moatMult: 3,
  /** Foot soldiers move at this share of their speed in a dry ditch's cells. */
  footSpeed: 0.35,
  /** Extra path cost per dry ditch cell a foot soldier steps into (m): paths prefer the causeways. */
  navPenalty: 12,
  /** Most share of a ditch's ground that may be water, cliff or buildings before Dig ditch is refused. */
  maxBadShare: 0.5,
  /** Fill points one foot soldier within `fillReach` of a ditch piece shovels in per second. */
  fillRate: 2,
  /** A soldier fills from within this distance of the piece's footprint (m): the front ranks at the edge (TORCH.standoff out). */
  fillReach: 4.5,
  /** Flood moat: price, seconds to fill with water, and how near to river or lake water a ditch piece must lie (m). */
  floodCost: { stone: 100 } as Cost,
  floodTime: 30,
  waterReach: 40,
};

/** Patriots (GDD 7.4): squads of the loser's current spear line that spawn at their nearest city. */
export const PATRIOT_SQUADS = 2;
