// Nation uniques (play-test round 10b, docs/IDEAS_round10.md section 2; data/techs.ts techs with a
// `nation`): the tuning of the ones the sim runs in sim/nations. Each unique has its own block, named
// after it. The tech effect texts in data/techs.ts quote these numbers. Times are real seconds,
// distances map meters.

import type { WallMaterial } from './forts';

/**
 * Murder Holes (England, sim/nations/murderHoles.ts): finished English gates, towers and standalone
 * forts drop stones and hot oil on enemy men at their foot.
 */
export const MURDER_HOLES = {
  /** Seconds between drops of one piece (each piece on its own phase). */
  period: 2,
  /** A man is at the foot when he stands within this distance of the piece's footprint (m). */
  reach: 3,
  /** Most men one drop falls on. */
  men: 3,
  /** Riders and chariots at the foot are hit too. */
  cavalry: true,
  /** How far a man's armour helps (as a missile's pierce: 0 full armour, 1 none). */
  pierce: 0.5,
  /**
   * Share of one man's HP each man struck loses, before his armour takes its share (play-test round 13:
   * the squad HP pool; the old 35 percent kill and 65 percent wound came to 0.675 of a man).
   */
  hit: 0.675,
};

/**
 * Network of Castles (England, sim/nations/network.ts): own squads near an English tower, fort or Town
 * Hall that has an enemy in range fight better.
 */
export const NETWORK = {
  /** A squad's edge within this distance of the structure's centre is covered (m). */
  radius: 40,
  /** Reload time multiplier of covered shooters (0.8: they shoot 20 percent faster). */
  reload: 0.8,
  /** Melee skill covered squads gain. */
  skill: 0.03,
  /** Seconds between refreshes of who is covered. */
  period: 1,
};

/**
 * Theodosian Walls (Rome, sim/nations/theodosian.ts): Roman masonry walls, gates and towers are
 * tougher, shrug off round shot, and each finished wall ring gets a free ditch.
 */
export const THEODOSIAN = {
  /** Integrity multiplier of the pieces (existing pieces gain it when the tech finishes). */
  integrity: 1.25,
  /** Damage multiplier of round shot on them. */
  roundshot: 0.5,
  /** Wall materials that count (the stone, then brick and concrete styles of Rome's eras 2 to 4). */
  materials: ['stone', 'brick', 'concrete'] as readonly WallMaterial[],
  /** Seconds between checks for a finished ring that has no ditch yet. */
  period: 1,
};

/** Bill Hooks (England, sim/nations/billHooks.ts): billmen drag riders from the saddle. */
export const BILL_HOOKS = {
  /** Chance a blow of a bill that reaches a rider (his shield, armour or flesh) pulls him down. */
  pull: 0.25,
  /**
   * Share of the rider's HP the fall takes off his squad's pool (round 13; was the chance he was killed,
   * as a rider thrown on braced spears: CHARGE_KILL_MOUNTED). He is knocked flat when he lives.
   */
  fall: 0.3,
};

/** Warwolf Siege Train (England, sim/nations/warwolf.ts): a faster Warwolf that sets up sooner. */
export const WARWOLF_TRAIN = {
  /** Run speed of the Warwolf with the tech (m/s; its type has 1.1). */
  run: 1.5,
  /** Set-up time with the tech (s; the weapon has 60). */
  setup: 35,
};

/** Viae (Rome, sim/nations/viae.ts): Roman roads. */
export const VIAE = {
  /** Speed multiplier of Roman squads on an own trade road. */
  road: 1.15,
  /** Speed multiplier elsewhere in own territory. */
  land: 1.05,
  /** A squad counts as on a trade road within this distance of the road line (m). */
  roadReach: 6,
  /** Seconds between speed checks (squads spread over the ticks). */
  every: 0.5,
};

/** Castra Aestiva (Rome, sim/nations/camps.ts): the marching camp built every night. */
export const MARCHING_CAMPS = {
  /** Pitch time of a Roman siege camp with the tech (s; the building has 15). */
  pitch: 8,
  /** Stake pieces of the free ring (one per side). */
  stakes: 4,
  /** Gap between the camp's footprint and its stakes (m). */
  gap: 2,
};

/** Cohort Drill (Rome, sim/nations/cohortDrill.ts and combat/testudo.ts). */
export const COHORT_DRILL = {
  /** A formed testudo moves at this share of its run speed (TESTUDO.pace is 0.5). */
  pace: 0.6,
  /** The testudo forms when an enemy squad is this many times TESTUDO.near away (it closes up sooner). */
  near: 1.5,
  /** Seconds the block holds after the general leaves or falls. */
  hold: 8,
  /** The shield lock blends in this many times as fast (render). */
  lockSpeed: 2,
};

/** Marian Reforms (Rome, sim/nations/marian.ts): bigger squads that carry their rations. */
export const MARIAN = {
  /** Men added to every Roman foot squad of the spear, shock and archer lines. */
  men: 2,
  /** Out of supply penalty multiplier (Logistics halves it again). */
  noSupply: 0.5,
};
