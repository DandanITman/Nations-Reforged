// Objectives tuning (docs/TECH.md sections 26.2 to 26.4). Numbers the data files name keep their
// values there; these are the pacing and feel constants of the module.

// ---- Schedule ----
/** Hold squares and city-state upkeep run every this many ticks (4 Hz) with the time gathered since. */
export const HOLD_TICKS = 5;
/** Effects (auras, landmark grants, priests, the gold mine holder, countdowns) run once a second on EFFECT_PHASE. */
export const EFFECT_TICKS = 20;
export const EFFECT_PHASE = 3;
/** Raiders and garrisons think once a second on BRAIN_PHASE. */
export const BRAIN_PHASE = 13;
/** Path searches objectives may start per tick (priests, scouts, raiders, garrisons). */
export const PATHS_PER_TICK = 2;
/** A walk whose path ends farther than this from its goal counts as blocked (walls, water) (m). */
export const SHORT_PATH = 6;
/** A squad whose last walk was blocked searches again after this long at the soonest (s). */
export const BLOCKED_RETRY = 8;
/** Squads whose anchor is farther than this beyond a square are not looked at more closely (m). */
export const SQUAD_REACH = 30;

// ---- Neutral sites ----
/** A site building may move this far from its map site to find ground it fits on (m). */
export const SITE_SEARCH = 40;
/** City-states: buildings besides the Town Hall, and garrison squads. */
export const CITY_STATE_BUILDINGS = { min: 3, max: 5 };
export const CITY_STATE_GARRISON = { min: 3, max: 4 };
/** City-state buildings stand this far from the Town Hall (m). */
export const CITY_RING_MIN = 18;
export const CITY_RING_MAX = 50;
/** Garrison posts stand this far from the Town Hall or the fort (m), inside the square. */
export const POST_RADIUS = 11;
/**
 * A walled city-state's posts come in toward the Town Hall (down to POST_MIN m) until they stand inside
 * its walls with POST_ROOM m of ground inside round them (a walled square counts only soldiers inside).
 */
export const POST_MIN = 4;
export const POST_ROOM = 3;
/** Neutral fort garrison squads (GDD 12.2). */
export const FORT_GARRISON = 2;
/** A garrison squad farther than this from its post, and not fighting, walks back (m). */
export const GUARD_LEASH = 45;

// ---- City-state quests ----
/** A player who has had no military squad near the city for this long loses the quest (s). */
export const QUEST_GRACE = 10;

// ---- Effects ----
/** The landmark's vision age (Stone Circle): sight it gives its holder (m). */
export const LANDMARK_SIGHT = 220;
/** Rest auras (sacred grove, Hill Temple): fatigue each holder's soldier loses per second. */
export const AURA_REST = 0.1;
/** The landmark's Castle age gives this many free defender squads, once per age of its holder. */
export const DEFENDER_SQUADS = 2;

// ---- Ruins and relics ----
/** A scout explores ruins standing within this distance (m). */
export const RUIN_REACH = 8;
/** The ruins' map reveal: radius (m) and how long its holder sees it (s). */
export const REVEAL_RADIUS = 140;
export const REVEAL_TIME = 20;
/** A priest picks a relic up within this distance (m). */
export const RELIC_REACH = 4;
/** A priest at a temple stands within this distance of its footprint (m). */
export const TEMPLE_REACH = 6;
/** A walking priest or scout that has stopped short tries a new path this often (s). */
export const TASK_REPATH = 2;
/** A task gives up ('Cannot reach it') after this many path searches in a row that found no way nearer (TECH 30). */
export const TASK_FAILS = 2;
/** A task's path counts as a way nearer when it ends at least this much closer to the goal than every earlier path of the task (m). */
export const TASK_PROGRESS = 2;

// ---- Raiders ----
/** Raiders spawn and leave this far inside the map edge (m). */
export const EDGE_INSET = 14;
/** Raiders hunt civil units this close to them (m), and buildings this close to their target (m). */
export const RAID_SEEK = 60;
export const BUILDING_SEEK = 100;
/** Integrity raiders standing in a field take off its farm per second. */
export const PILLAGE_DAMAGE = 25;
/** Raiders this close to their way out leave the map (m). */
export const LEAVE_REACH = 12;
/** Raider squads spawn this far apart along the edge (m). */
export const RAIDER_GAP = 12;
/** A path from the edge must end this close to the raid's target to count (m). */
export const RAID_REACH = 40;

// ---- The dam ----
/** The player named as breaking the dam: the nearest one with soldiers within this distance (m). */
export const DAM_BY_RADIUS = 180;
/** Soldiers caught on flooded cells are pushed this far at most (m). */
export const FLOOD_PUSH = 60;
