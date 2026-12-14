// Alerts tuning that is not game data (docs/TECH.md section 24.6).

/** An enemy squad this close (m) to a hit with no known shooter counts as the attacker. */
export const ENEMY_NEAR = 40;
/** A live enemy projectile this close (m) to a victim counts as what hit it (round shot ploughing a line). */
export const SHOT_NEAR = 12;
/** An enemy trap this close (m) to a victim counts as what hit it. */
export const TRAP_NEAR = 25;
/** A rider wounded this close (m) to the edge of an enemy anti-cavalry work ran into it (stakes, abatis). */
export const WORK_NEAR = 6;

/** Military squads count as idle after this long (s) with nothing to do; checked this often (s). */
export const IDLE_AFTER = 60;
export const IDLE_CHECK = 1;

/**
 * Low income: the total gather rate (per minute) is sampled every `sample` s over `window` s. It alerts
 * when the rate is below `below` and under `fall` of the best sample of the window. Nothing in the first
 * `warmup` s of a match, while rates still settle.
 */
export const LOW_INCOME = { sample: 5, window: 60, below: 60, fall: 0.5, warmup: 90 };

/** Owners of projectiles in flight, remembered by id in a ring (far more than ever fly at once). */
export const PROJ_RING = 8192;
