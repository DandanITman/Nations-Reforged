// Fortify tuning (docs/TECH.md section 23.3). Numbers named in the doc live in data/forts.ts and
// data/traps.ts; these are the planner's geometry rules and the pacing of traps, signals and upkeep.

const DEG = Math.PI / 180;

// ---- Ring geometry ----
/** The ring is sampled every this many meters (TECH 23.3). */
export const SAMPLE = 2;
/** Densified points lie at most this far apart, so neighbours always sit in touching nav cells. */
export const DENSE = 1.9;
/** Pieces keep this much clear ground to other buildings and deposits (m); they may run along a field's edge. */
export const CLEAR = 1;
/** How far past its base shape a ring may grow to take obstacles in (m): obstacles that far out are gathered. */
export const MAX_PUSH = 45;
/** Extra growth of the obstacles on the raster (m): tried in turn until every wall keeps clear. */
export const RING_SLACK: readonly number[] = [0, 0.5, 1, 1.6];
/** A wall piece may come this much closer to an obstacle than its clearance (never onto it). */
export const WALL_SLACK = 0.5;
/** Offsets a wall piece may sit off its line (m, along its front) to clear an obstacle the raster grazed. */
export const WALL_NUDGE: readonly number[] = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75];
/** Hull vertices closer than this merge, and turns flatter than HULL_FLAT drop out. */
export const HULL_MERGE = 3;
export const HULL_FLAT = 8 * DEG;
/** Offset corners turning more than this are cut into two (a chamfer instead of a long spike); square corners stay square. */
export const MITRE_MAX_TURN = 95 * DEG;
/** A base shape corner turning at least this much is a hull corner (it gets a tower). */
export const CORNER_TURN = 25 * DEG;
/** Bends of the traced outline this sharp also get towers (spikes; plain bends round obstacles only get spacing towers). */
export const SHARP_TURN = 100 * DEG;
/** Corner towers keep this far apart along the ring (m); a base corner snaps to the ring within CORNER_SNAP. */
export const CORNER_GAP = 12;
export const CORNER_SNAP = 8;
/** A wall chord may stray this far from the ring line it replaces (m). */
export const CHORD_DEV = 0.5;
/** Wall pieces shorter than this are left out; the neighbours' seals cover the gap (m). */
export const MIN_PIECE = 1;

/** Buildings within this distance of a city can shape its ring (the plan cache watches them) (m). */
export const PLAN_REACH = 260;

// ---- Gates and towers ----
/** Gate directions closer than this angle count as one side. */
export const GATE_MERGE = 50 * DEG;
/** How far along the ring a gate may move from its ideal spot (m), and the least arc between gates. */
export const GATE_SEARCH = 40;
export const GATE_MIN_GAP = 24;
/** A gatehouse is at least this deep, and 1 m deeper than the wall. */
export const GATE_DEPTH_MIN = 4;
/** A gatehouse stands this many times the wall's height (at least 1 m taller). */
export const GATE_HEIGHT = 1.3;
/** A tower that does not fit may slide this far along the ring (m). */
export const TOWER_SHIFT = 6;
/** Tight rings pack towers closer; the side facing the nearest enemy city closer still (GDD 8.3). */
export const TIGHT_SPACING = 0.7;
export const ENEMY_SPACING = 0.8;
/** Half angle of the side that faces the enemy. */
export const ENEMY_SIDE = 60 * DEG;
/** Tight rings (TECH 30): no two towers closer than this share of the style's towerSpacing. */
export const TIGHT_TOWER_GAP = 0.5;
/** Tight rings: at most one tower per this many meters of ring (cliffs and deep water left open not counted). */
export const TIGHT_TOWER_METERS = 14;
/** A gate's flanking tower may slide this far further from the gate when its spot is taken (m). */
export const FLANK_SHIFT = 4;
/** Towers and gates count as this many meters of wall for build time (data/forts). */
export const PIECE_METERS = 12;
/** Integrity share of a fresh site (like economy sites); it rises as citizens build. */
export const SITE_SHARE = 0.1;

// ---- Specials ----
/** Teikaku: the edge must lie within EDGE_REACH of the Town Hall and at most EDGE_EXTEND past the ring. */
export const EDGE_REACH = 80;
export const EDGE_EXTEND = 30;
/** Teikaku: the edge must cover at least this much of the ring's angle. */
export const EDGE_MIN_SPAN = 50 * DEG;
/** Renkaku: the ridge line stands RIDGE_RISE above ground RIDGE_SIDE m to both sides, sampled every RIDGE_STEP m. */
export const RIDGE_SIDE = 28;
export const RIDGE_STEP = 12;
export const RIDGE_RISE = 2.5;
/** Renkaku: the ridge runs at least this far each way from the city, never dropping more than RIDGE_DROP. */
export const RIDGE_MIN_HALF = 36;
export const RIDGE_MAX_HALF = 72;
export const RIDGE_DROP = 6;
/** Cataract: the Town Hall stands HILL_RISE above the ground HILL_RADIUS around it, with water within WATER_NEAR. */
export const HILL_RADIUS = 50;
export const HILL_RISE = 4;
export const WATER_NEAR = 110;
/** Cataract: the ring follows the brow up to BROW_REACH beyond the tight ring; spurs run at most SPUR_MAX. */
export const BROW_REACH = 30;
export const SPUR_MAX = 90;
/** Cataract: the second spur starts about this far along the ring from the first (m). */
export const SPUR_GAP = 36;
/** Castle-and-Town: the keep takes this much of each ring side from the corner (m), at least KEEP_MIN. */
export const KEEP_SIDE = 24;
export const KEEP_MIN = 15;

// ---- Border walls ----
export const BORDER_WALL_MAX = 400;

// ---- Traps ----
/** Armed traps look for enemies every this many ticks (4 times a second), staggered by id. */
export const TRAP_SCAN_TICKS = 5;
/** Scouts look for hidden traps every this many ticks. */
export const REVEAL_TICKS = 10;
/** Ragdoll push of a trap death. */
export const TRAP_FORCE = 0.6;
/** Step traps keep this far apart (m); a host takes at most HOST_TRAPS traps, one of each kind. */
export const TRAP_SPACING = 3;
export const HOST_TRAPS = 2;
/** A tower trap hits the wall foot this far out from the tower's face (m). */
export const TOWER_FOOT = 1.5;

// ---- Signals and upkeep ----
/** A chain signals at most once per this many seconds (TECH 23.3). */
export const SIGNAL_COOLDOWN = 20;
/** Each chain member looks out once per this many ticks, staggered by id. */
export const SIGNAL_TICKS = 20;
/** Chains are checked for changes once per this many ticks. */
export const CHAIN_TICKS = 20;
/** Upkeep is paid once per this many seconds (a minute, GDD 8.1). */
export const UPKEEP_PERIOD = 60;
/** PlayerState.upkeep is refreshed once per this many ticks. */
export const UPKEEP_TICKS = 20;
