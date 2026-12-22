// Tuning of the AI's military (docs/TECH.md sections 25.1, 25.3, 25.5, 25.6). Times are sim seconds,
// distances map meters, strengths soldiers weighted by line (sim/armies strength).

// ---- Commands ----

/**
 * Share of the difficulty's command cap the military may use in each phase; the economy plans with the
 * rest (its ECON_COMMAND_SHARE is the complement).
 */
export const COMMAND_SHARE: Readonly<Record<'boom' | 'build' | 'attack' | 'defend' | 'regroup', number>> = {
  boom: 0.4,
  build: 0.5,
  attack: 0.6,
  defend: 0.6,
  regroup: 0.5,
};
/** The military may save up this many seconds of its command rate for a burst, and at least COMMAND_BURST. */
export const COMMAND_BURST_S = 8;
export const COMMAND_BURST = 4;

// ---- Perception ----

/** Enemy squads are remembered this long after they were last seen (where they were, what they are). */
export const SQUAD_MEMORY = 180;
/** A sighting this fresh counts toward the strength near a point (threats, defenders). */
export const FRESH = 40;
/** Enemy squads within this distance of each other count as one army sighting. */
export const ARMY_CLUSTER = 60;
/** Enemy army sightings are kept this long. */
export const ARMY_SIGHT_MEMORY = 180;
/** Defenders count toward a city within its walls (or this radius without walls) plus this margin. */
export const CITY_DEFENCE_R = 70;
/** A known city's reachability is checked again after this long. */
export const REACH_RECHECK = 120;
/** Nodes one reachability search may expand (about a millisecond; the result is cached per city). */
export const REACH_NODES = 4000;
/** A reachability path that ends this close to the goal reaches it. */
export const REACH_NEAR = 45;

// ---- Strategist ----

/** The boom phase lasts this share of the difficulty's first attack time (personality scales it). */
export const BOOM_SHARE = 0.33;
/** Military share of spending by phase, before personality and threat. */
export const SHARE: Readonly<Record<'boom' | 'build' | 'attack' | 'defend' | 'regroup', number>> = {
  boom: 0.15,
  build: 0.4,
  attack: 0.5,
  defend: 0.7,
  regroup: 0.55,
};
/** A threat stronger than the home army adds this to the military share. */
export const THREAT_SHARE = 0.12;
/** Enemy military seen this close to an own city (recently) puts it on the fortify list. */
export const FORTIFY_SEEN_R = 150;
/** Own cities this close to a known enemy city want walls. */
export const FORTIFY_NEAR = 280;
/** Personality timing: a city wants walls from FORTIFY_LATE - FORTIFY_EAGER x wallEagerness seconds. */
export const FORTIFY_LATE = 900;
export const FORTIFY_EAGER = 680;
/** A defence incident ends after this long without a threat on own land. */
export const DEFEND_CLEAR = 15;
/** Enemy military inside own territory with at least this strength is a threat even before it strikes. */
export const INTRUDER_STRENGTH = 12;

// ---- Waves ----

/** Each wave after the first waits for this much more strength (share of the first wave), up to WAVE_MAX_GROW. */
export const WAVE_GROW = 0.25;
export const WAVE_MAX_GROW = 1.5;
/** After the first attack time, a wave may leave with this share of the wave size. */
export const WAVE_MIN_SHARE = 0.6;
/** ...and later waves leave on a timer: this long after the last wave ended (scaled by difficulty think). */
export const WAVE_INTERVAL = 210;
/** The home guard keeps this share of the army's strength (plus a share by wall eagerness). */
export const GUARD_SHARE = 0.15;
export const GUARD_WALL_SHARE = 0.15;
/** A seen tower counts as this much defending strength. */
export const TOWER_WORTH = 6;
/** After a failed wave the AI regroups at least this long. */
export const REGROUP_MIN = 60;
/** A wave gives up (comes home) after this long without progress (closer, walls or hall breaking, fighting, capturing). */
export const WAVE_STALL = 240;
/** A sack (Attack Area on a city it cannot take) comes home after this long without progress. */
export const WAVE_PRESSURE = 120;
/** A wave goes on to its next target when it kept at least this share of its soldiers. */
export const WAVE_GO_ON = 0.45;
/** A wave called home to defend goes back to its attack when it kept at least this share. */
export const WAVE_RESUME = 0.7;
/** A returning wave joins the home army within this distance of an own city (or after RETURN_MAX). */
export const RETURN_NEAR = 90;
export const RETURN_MAX = 150;
/** The wave waits this long at most for a general or siege that is being trained. */
export const WAVE_WAIT = 90;
/** A siege engine whose shot takes at least this much off a structure can breach a capital's Town Hall. */
export const BREACH_STRUCTURE = 50;
/** Breachers a wave on a capital wants. */
export const BREACHERS_WANTED = 3;
/** Towers seen (or seen wall integrity) that make a city's walls strong: Siege rather than storm. */
export const STRONG_TOWERS = 3;
export const STRONG_WALL_HP = 6000;
/** Cities on a Chain Conquest list (Hard and Expert). */
export const CHAIN_MAX = 3;
/** The home army holds this far out from the capital's Town Hall, toward the enemy, in a circle of HOME_R. */
export const RALLY_OUT = 42;
export const HOME_R = 35;
/** The rally point is set again when it moved this far. */
export const RALLY_MOVE = 15;

// ---- Raids, scouts and objectives ----

/** Raids last this long at most, then the raiders come home; the next raid waits RAID_COOLDOWN. */
export const RAID_MAX = 240;
export const RAID_COOLDOWN = 90;
/** Raider personalities raid once they have this many fast squads at home. */
export const RAID_SQUADS = 2;
/** Auto Scout army: formed this long into the match (x the difficulty's think, relative to Normal) when no enemy city is known. */
export const SCOUT_ARMY_AT = 200;
/** The Auto Scout army comes home after this long at most. */
export const SCOUT_ARMY_MAX = 300;
/** Civil scouts run from enemy military this close, this far. */
export const SCOUT_FLEE_R = 45;
export const SCOUT_FLEE = 60;
/** Civil scouts pick a new spot after this long on one, or when this close to it. */
export const SCOUT_KEEP = 25;
export const SCOUT_NEAR = 12;
/** Candidate spots for civil scouts lie on a grid of this step. */
export const SCOUT_GRID = 40;
/** While no enemy city is known, scouts favour ground far from home by this weight. */
export const SCOUT_FAR = 0.6;
/** Scouts keep this far from known enemy Town Halls and towers. */
export const SCOUT_SHY = 95;
/** Scouts explore known ruins within this distance. */
export const RUIN_REACH = 160;
/**
 * Once an enemy city is known, scouts explore the land within SCOUT_HOME_R of an own city first (rare
 * and city sites count once explored, TECH 31): other spots score this much worse (m).
 */
export const SCOUT_HOME_R = 220;
export const SCOUT_HOME_FIRST = 400;
/** Raids are drawn this much more to regions where enemy merchants (rare sites) were seen than other workers. */
export const RAID_MERCHANT = 2;
/** Objectives (signal towers, the landmark, groves, pass forts) within this distance of an own city are taken. */
export const OBJECTIVE_REACH = 230;
/** Strength the home army needs before it sends a detachment, and what the detachment takes. */
export const OBJECTIVE_HOME = 40;
export const OBJECTIVE_PARTY = 24;
/** A detachment comes home after this long, or once the objective is held. */
export const OBJECTIVE_MAX = 200;
/** An objective that could not be taken is tried again after this long. */
export const OBJECTIVE_RETRY = 300;

// ---- Messages ----

/** A message that could not be sent yet (the gap) is dropped after this long. */
export const MESSAGE_KEEP = 30;
/** The defeat message waits longer. */
export const MESSAGE_KEEP_DEFEAT = 90;
