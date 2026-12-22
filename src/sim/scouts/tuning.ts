// Auto Scout tuning (docs/TECH.md section 32, scouts). Values follow the AI's scouts
// (ai/military/tuning.ts) and the army Auto Scout order (ARMY.scoutAvoid).

/** Seconds between thinks of one scout (staggered by squad id). */
export const THINK = 1;
/** Side of a cell of the candidate grid (m). */
export const GRID = 40;
/** A goal snaps to walkable ground this far at most (m). */
export const SNAP = 14;
/** The scout counts as there within this of its path end (m). */
export const NEAR = 12;

/** Visible enemy soldiers this close make the scout run (m). */
export const FLEE_R = 45;
/** How far it runs (m). */
export const FLEE = 60;
/** A run is kept this long before the scout looks again (s). */
export const FLEE_KEEP = 6;
/** After this many runs with no new ground seen, or with no safe way left, it rides past soldiers and Free Cities for DASH s. */
export const SCARES = 3;
export const DASH = 30;
/** But never a road that goes deeper than this into a Free City's kept distance (m): its arrows kill a lone scout. */
export const DEEP = 16;

/** Goals and ruins stay this far from visible enemy soldiers (m). */
export const AVOID = 50;
/** Kept beyond a seen hostile shooter's range (m): a Town Hall's 80 m gives 95 m. */
export const SHY_PAD = 15;
/** A scout runs when it is this much inside a shooter's kept distance (m). */
export const SHY_SLACK = 10;
/** Goals of a player's auto scouts stay this far apart (m). */
export const SPREAD = 90;

/** Give up after this long without making progress along the actual path (s). */
export const STALL = 8;
/** A new goal no sooner than this after the last (s): it caps path searches. */
export const MIN_LEG = 3;
/** A complete search that ends this far short of the goal means the cell cannot be reached (m). */
export const GIVE_UP = 60;

/** Known ruins this close are explored (m). */
export const RUIN_REACH = 160;
/** Enemy soldiers this close to ruins keep the scout away (m). */
export const RUIN_SAFE = 50;
/** Ruins tried once wait this long before another try (s). */
export const RUIN_RETRY = 120;

/** Refresh mode (all explored): ground not seen this long is worth a look (s). */
export const STALE_MIN = 90;
/** Ages above this count the same (s). */
export const STALE_CAP = 600;
/** Seconds of age worth 1 m of travel. */
export const STALE_DIST = 0.25;

/** Forward bias: a cell straight ahead scores this share nearer, one behind this share farther. */
export const FORWARD = 0.3;
/** A scout that found nothing to do waits this long (s). */
export const RETRY = 10;

/** Goal picks (grid scans) per tick, for all scouts. */
export const PICKS_PER_TICK = 2;
/** Path searches per tick, for all scouts (a run from danger may go over). */
export const PATHS_PER_TICK = 1;
