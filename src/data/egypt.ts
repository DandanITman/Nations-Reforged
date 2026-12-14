// Egypt's unique techs (play-test round 10b, docs/IDEAS_round10.md section 2): the nation of plenty and
// chariots. The tech rows are in data/techs.ts (TechDef.nation 'egypt'); the Arrow Storm button is in
// data/abilities.ts. This file holds their tuning. The sim side is sim/nations/egypt.ts. Times are
// seconds, distances meters.

/** Tech ids. */
export const EG = {
  nileGranaries: 'nile_granaries',
  chariotRunners: 'chariot_runners',
  taSeti: 'ta_seti',
  furusiyya: 'furusiyya',
  naftFire: 'naft_fire',
  desertHeat: 'desert_heat',
} as const;

/**
 * Nile Granaries (Farm, age 2): farms within 30 m of water (the Nile Inundation test) make `food` times
 * the food, and squads resting in a city that has its water heal `heal` times as fast.
 */
export const NILE = {
  food: 1.15,
  heal: 1.25,
} as const;

/**
 * Chariot Runners (Stable, age 2): runners beside the cars finish the men a chariot charge knocks flat:
 * the kill chance of an Egyptian chariot's knockdown (CHARGE_KILL_MOUNTED 0.3 without).
 */
export const CHARIOT_RUNNERS = {
  kill: 0.45,
} as const;

/**
 * Arrow Storm (ability 'arrowStorm', unlocked by Ta-Seti Bowmen at the Forge, age 3): Egyptian bowmen
 * shoot `rate` times as fast for the ability's 10 s, then every man takes `fatigue`.
 */
export const ARROW_STORM = {
  rate: 1.5,
  fatigue: 0.3,
  /** Auto-cast: shooting at a target in range while the squad's mean fatigue is below this. */
  autoFatigue: 0.35,
} as const;

/** Furusiyya (Stable, age 3): Mamluk Horse Archers shoot on the move, any gait, at `aim` times their chance. */
export const FURUSIYYA = {
  unit: 'eg_mamluk_horse_archer',
  aim: 0.75,
} as const;

/**
 * Naft Fire (Forge, age 4): Naffatun fire pots reach `range` m (20 without) and set the enemy men of the
 * burst alight: each living one within the splash with chance `ignite` x (1 - d / splash).
 */
export const NAFT = {
  range: 26,
  ignite: 0.35,
} as const;

/**
 * Desert Heat (Temple, age 5): enemy squads out of supply (Squad.supplyCut above 0) in the land of an
 * Egyptian player who has it tire `tire` times as fast on top of the out of supply penalty. Their own
 * supply wagon, fort or siege camp keeps them in supply, and so out of the heat.
 */
export const DESERT_HEAT = {
  tire: 1.3,
} as const;
