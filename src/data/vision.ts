// Vision and fog of war (docs/TECH.md section 24). Each player sees what their units and buildings see;
// the rest of the map is explored (seen before: terrain and old buildings shown dim) or unexplored (dark).

/** Vision grid cell size (m). 600 m maps give 150 by 150 cells. */
export const VISION_CELL = 4;

/** Seconds between vision updates (spread across players). */
export const VISION_PERIOD = 0.25;

/** Sight radius by unit role or line (m). Scouts see far, siege crews little. */
export const UNIT_SIGHT = {
  infantry: 45,
  cavalry: 55,
  siege: 35,
  citizen: 30,
  scout: 80,
  general: 60,
  priest: 35,
} as const;

/** Sight radius of buildings (m): Town Halls and towers see far, forts further, watch forts furthest. */
export const BUILDING_SIGHT = {
  normal: 30,
  town_hall: 60,
  tower: 70,
  fort: 70,
  watch_fort: 120,
} as const;

/** Sight bonus from height: +1 m of sight per meter of ground above the average of the map (capped). */
export const HEIGHT_SIGHT_PER_M = 1;
export const HEIGHT_SIGHT_MAX = 30;
