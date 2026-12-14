// Map events (GDD 12.3): only barbarian raiders and the gold rush. Every event is announced
// 30 to 60 seconds before it starts.

export const EVENT_ANNOUNCE = { min: 30, max: 60 };

/** Barbarian raiders: a neutral wave that hits one player's outlying city or farms. */
export const RAIDERS = {
  /** No raids before this sim time (s). */
  first: 360,
  /** Seconds between raids: a random value in [min, max]. */
  min: 480,
  max: 720,
  /** Squads per wave by the target's age 1 to 5. */
  squads: [0, 2, 3, 3, 4, 4] as readonly number[],
  /** Mild comeback help (GDD 7.4): the leading player is picked this many times more often. */
  leaderWeight: 2,
  /** Raiders give up and leave after this long (s). */
  stay: 150,
};

/** Gold rush: the holder of the main gold mine gets a payout now and then. */
export const GOLD_RUSH = {
  first: 420,
  min: 360,
  max: 600,
};
