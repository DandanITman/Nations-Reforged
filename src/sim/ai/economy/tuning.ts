// AI economy tuning (docs/TECH.md section 25.4): pacing and feel numbers for the economy half of the
// AI. The game rules live in src/data; these only shape how the AI plays them.

import type { Difficulty } from '../../../data/players';
import type { GovernorFocus } from '../../types';
import type { AiPhase } from '../blackboard';
import { COMMAND_SHARE } from '../military/tuning';

// ---- Commands (TECH 25.2) ----
/**
 * Share of difficulty.commandsPerMinute the economy uses in each phase: the rest of the military's
 * COMMAND_SHARE (more in boom, less in attack and defend), so the two never pass the cap together.
 */
export const ECON_COMMAND_SHARE: Record<AiPhase, number> = {
  boom: 1 - COMMAND_SHARE.boom,
  build: 1 - COMMAND_SHARE.build,
  attack: 1 - COMMAND_SHARE.attack,
  defend: 1 - COMMAND_SHARE.defend,
  regroup: 1 - COMMAND_SHARE.regroup,
};
/** The command bucket holds this many seconds of the economy's allowance (at least COMMAND_BURST_MIN). */
export const COMMAND_BURST_S = 8;
export const COMMAND_BURST_MIN = 2;

// ---- Spending (TECH 25.4: the military's share of spending) ----
/** Spending sums fade with this time constant (s), so the share follows the recent minutes. */
export const SPEND_TAU = 240;
/** Economy spending counted at the start, so the first military squads are not over the share at once. */
export const SPEND_SEED = 300;
/** Above its share by this much, military repeat training stops. */
export const MILITARY_OVER = 0.12;
/** At this military share or more (an attack or a defense), training goes before the economy's savings. */
export const MILITARY_FIRST = 0.6;
/** Squads of the first wanted line whose price is held back while the military is under its share. */
export const MILITARY_RESERVE = 2;
/** Wealth and knowledge are scarce: they count this much in spending values. */
export const SCARCE_VALUE = 1.5;

// ---- Citizens and the governor (TECH 25.4) ----
/** Citizens as a share of the population cap by phase (40 to 60 percent, more in boom phases). */
export const CITIZEN_SHARE: Record<AiPhase, number> = { boom: 0.6, build: 0.5, attack: 0.42, defend: 0.4, regroup: 0.5 };
/** Japan keeps a lean economy: this much lower share. */
export const LEAN_CITIZENS = 0.08;
export const CITIZENS_MIN = 8;
/** Citizens trained before savings (an age-up, a building) hold them back; twice as many from the Classical age on. */
export const CITIZENS_EARLY = 12;
/** Citizens wanted beyond the open work slots (builders). */
export const SPARE_CITIZENS = 3;
/** Citizens' repeat starts with this much food to spare beyond the savings (and stops when it dips into them). */
export const CITIZEN_FOOD_MARGIN = 100;
/** Governor preset per phase. */
export const GOVERNOR_BY_PHASE: Record<AiPhase, GovernorFocus> = { boom: 'boom', build: 'balanced', attack: 'military', defend: 'military', regroup: 'balanced' };

// ---- Savings ----
/** Hold resources back for an age-up only when its shortfall is gathered within this many seconds. */
export const AGE_SAVE_S = 150;
/** Planning depth by difficulty (TECH 25.2): unaffordable wants that hold their price back at once. */
export const HOLDS_MAX: Record<Difficulty, number> = { easy: 1, normal: 2, hard: 2, expert: 3 };
/** Planning depth: seconds between moves of gatherers to where they are needed (0: Easy never moves them). */
export const REBALANCE_EVERY: Record<Difficulty, number> = { easy: 0, normal: 12, hard: 8, expert: 6 };
/** Planning by difficulty: the citizens it keeps (a share of CITIZEN_SHARE), and how much over an age's price the bank must hold before it ages up. */
export const CITIZEN_SCALE: Record<Difficulty, number> = { easy: 0.65, normal: 1, hard: 1, expert: 1.05 };
export const AGE_MARGIN: Record<Difficulty, number> = { easy: 1.25, normal: 1, hard: 1, expert: 1 };
/** Pace by difficulty: least seconds between two building placements (lower levels play slower). */
export const BUILD_GAP: Record<Difficulty, number> = { easy: 15, normal: 5, hard: 2, expert: 0 };
/** Techs leave at least this much of each resource they use beyond the savings. */
export const TECH_KEEP = 100;

// ---- Placement searches (TECH 25.1: spread over thinks) ----
/** checkPlacement calls per think by difficulty (slower planning at Easy). */
export const CHECKS_PER_THINK: Record<Difficulty, number> = { easy: 4, normal: 6, hard: 8, expert: 10 };
/** Cheap candidate tests per think (pre-filters before checkPlacement). */
export const SCANS_PER_THINK = 240;
/** Ring searches step out this far per ring and along each ring (m). */
export const RING_STEP = 5;
export const ARC_STEP = 5;
/** Forest searches use a finer step (m). */
export const FOREST_STEP = 4;
/** First ring beyond the Town Hall's half size (m). */
export const RING_START = 10;
/** An exhausted search waits this long before it starts again (s). */
export const SEARCH_RETRY = 45;
/** City site search: grid spacing (m), map edge margin (m), candidates kept, re-scan period (s). */
export const SITE_GRID = 16;
export const SITE_EDGE = 40;
export const SITE_KEEP = 8;
export const SITE_RESCAN = 150;
export const SITE_SCANS_PER_THINK = 60;
/** City sites: preferred distance from the capital (m), and the farthest allowed. */
export const SITE_HOME = 200;
export const SITE_FAR = 380;
/**
 * Play-test round 13: a city site at most this far past founding reach (FOUND_REACH) is a target a border
 * fort steps toward when no site in reach is left (a fort a little inside the land pushes it about this far, m).
 */
export const SITE_STEP_GAP = 32;
/** Border forts placed to step toward a city site (on top of RARE_FORTS), and their priority. */
export const STEP_FORTS = 2;
export const STEP_FORT_PRIO = 58;
/** The AI wants a Temple (it pushes the border) from this age while it wants another city (round 13). */
export const EXPAND_TEMPLE_AGE = 2;
export const EXPAND_TEMPLE_PRIO = 54;
/** City sites closer than this to a seen enemy building are penalised (m). */
export const SITE_DANGER = 220;

// ---- Construction ----
/** Builders sent with a new site (a Town Hall away from home gets more). */
export const BUILDERS_SMALL = 2;
export const BUILDERS_BIG = 3;
export const BUILDERS_HALL = 4;
/** A site still at 0 progress after this long is cancelled (full refund) and its spot avoided (s). */
export const STUCK_SITE = 150;
/** A site nobody came to build gets BUILDERS_SMALL citizens sent after this long, and again this often (s). */
export const SITE_HELP = 30;
/**
 * Builders kept on an unfinished wall ring (more while the military names a city or an attack is on)
 * and on a wonder: the governor sends only idle citizens, and once the population is full there are none.
 */
export const WALL_CREW = 6;
export const WALL_CREW_URGENT = 9;
export const WONDER_BUILDERS = 8;
/** Seconds between looks at those crews. */
export const CREW_LOOK = 6;
/** A new Town Hall site is topped up to this many builders, at most once per HALL_HELP seconds. */
export const HALL_BUILDERS = 3;
export const HALL_HELP = 15;
/** Rebuild razed foundations at most this often per city (s), with no enemy within REBUILD_CLEAR m. */
export const REBUILD_GAP = 90;
export const REBUILD_CLEAR = 120;

// ---- Training ----
/** Normal and up: a Barracks goes before every other building from this time (s), and with no soldiers from BARE_AT on, the next squad goes before ages, citizens and savings. */
export const BARRACKS_AT = 180;
export const BARE_AT = 300;
/** Other trainers wait for the price of the line wanted most when it comes in within this many seconds. */
export const TOP_WAIT = 45;
/** In the Classical age, training leaves the next age's price alone once this many squads stand (no threat, and that age is close). */
export const AGE_SQUADS = 5;
/** Siege Works priority: nations of engines, and the rest. */
export const SIEGE_PRIO = 78;
export const SIEGE_PRIO_LATE = 65;
/** The building that trains the line a nation's plan is built round (data/ai.ts planBuilding). */
export const PLAN_PRIO = 80;
/** Seconds between repeat toggles of one building (no flapping). */
export const TOGGLE_GAP = 10;
/** Most items an extra (generals, rams, priests) may wait behind in a queue. */
export const EXTRA_QUEUE = 2;

// ---- Defense (TECH 25.4) ----
/** Personality wall timing: a capital is fortified from WALL_TIME_BASE + (1 - wallEagerness) x WALL_TIME_SPAN seconds. */
export const WALL_TIME_BASE = 300;
export const WALL_TIME_SPAN = 1500;
/** Personalities at or above this eagerness upgrade their walls on new eras. */
export const WALL_UPGRADE_EAGER = 0.5;
/** A Fortify estimate (sim/forts fortifyEstimate) is made again at most this often per city and layout (s). */
export const ESTIMATE_AGAIN = 60;
/** A layout the land refused is looked at again after this long (s). */
export const PLAN_AGAIN = 90;
/** The ring is ordered on an estimate at most this old (s); an older one is made again first. */
export const ESTIMATE_FRESH = 3;
/**
 * The bank must hold this much over the estimated price (estimates are within a few percent of the
 * plan; the sim plans the ring when the order applies).
 */
export const FORTIFY_MARGIN = 1.05;
/** A city whose ring was ordered gets no other ring order for this long (s): the order applies, or was refused. */
export const FORTIFY_WAIT = 60;
/** Skip estimating while the bank holds less than this share of a rough ring price. */
export const PLAN_ROUGH = 0.5;
/** Traps per city the AI places, as a share of the city's trap limit. */
export const TRAP_SHARE = 0.5;
/** No new walls, towers, traps or ditches for a city with an enemy army this near (m), or hit this lately (s). */
export const STORM_R = 150;
export const STORM_CALM = 30;
/** Town bell: reaction delay as a share of difficulty.reaction, own soldiers counted within ARMY_NEAR m. */
export const BELL_REACTION = 0.3;
export const ARMY_NEAR = 110;
/** Hits on citizens older than this end an attack episode (s). */
export const BELL_EPISODE = 20;
/** The bell is released after this long with no enemy near (s). */
export const BELL_CALM = 20;
/** Enemies counted near a city within the bell radius plus this (m). */
export const BELL_PAD = 30;

// ---- Rare resources (TECH 31, GDD 6.3) ----
/**
 * While free rare sites wait for merchants, the Market (merchant trainer) comes right after the first
 * woodcutter camp and mine (above the Barracks' 76), and just below that mine (80) before it is placed.
 */
export const MARKET_FOR_RARES = 81;
export const MARKET_FOR_RARES_EARLY = 79;
/** The capital's first mine on the other deposit kind: after the Barracks, the Market and the first farms (timber is short). */
export const SECOND_KIND_MINE = 73;
/** Most merchants sent to sites per think. */
export const RARE_SENDS = 2;
/** A merchant sent to a site that still has no job this long after had its order refused (s). */
export const RARE_PENDING = 4;
/** A site sent to this many times within RARE_RETRY_S seconds is left alone for RARE_REST seconds. */
export const RARE_RETRIES = 3;
export const RARE_RETRY_S = 90;
export const RARE_REST = 120;
/**
 * With no free site in its land, an idle merchant joins a shared site (or one outside its land) that would
 * pay it at least this (wealth per minute, data/rares.ts rareMerchantWealth): one merchant of its own per site.
 */
export const RARE_SHARE_MIN = 30;
/** Merchants are trained for shared sites (not on enemy land) only while it has fewer than this many. */
export const RARE_SHARE_TRAIN = 4;
/** Border forts (they push territory) placed to take explored rare sites, at most this many, from this age. */
export const RARE_FORTS = 2;
export const RARE_FORT_AGE = 2;
export const RARE_FORT_PRIO = 62;
/** A border fort's centre stays this far inside its city's radius (half its diagonal and a cell, m). */
export const RARE_FORT_INSET = 14;
/** Distances from the site to try a border fort at (its push is STANDALONE.borderTerritory), and side offsets (m). */
export const RARE_FORT_BACK: readonly number[] = [40, 36, 32, 28, 24];
export const RARE_FORT_SIDE: readonly number[] = [0, 7, -7, 14, -14];
/** A site no border fort spot was found for waits this long before it is looked at again (s). */
export const RARE_FORT_REST = 120;
/** City sites: bonus per explored free rare site within RARE_CITY_R of the Town Hall; none closer than RARE_HALL_CLEAR (m). */
export const RARE_CITY_BONUS = 40;
export const RARE_CITY_R = 58;
export const RARE_HALL_CLEAR = 16;

// ---- Relics, ruins and wonders ----
/** Priests and scouts are looked at once per this many seconds. */
export const ERRAND_GAP = 4;
/** A treaty with a Free City needs this much to spare: an embassy pays only with the guarantee after it. */
export const TREATY_SPARE = { wealth: 150 };
/** And this many squads in the field first. */
export const TREATY_SQUADS = 2;
/** Mongol camps (camps.ts): the least time between two moves (s), and the mean grass of worked pastures that starts one. */
export const CAMP_GAP = 300;
export const CAMP_WORN = 0.3;
/** No place would do: look again after this long (s). */
export const CAMP_RETRY = 60;
/** Directions looked at round the camp, how far fresh pasture is looked for, and how far it flees (m). */
export const CAMP_STEPS = 12;
export const CAMP_NEAR = 50;
export const CAMP_FAR = 80;
export const CAMP_FLEE = 120;
/** An enemy army seen this near (m), of this many men and twice the camp's own, is fled from while none is within PACK_ROOM (m). */
export const CAMP_SEEN = 220;
export const CAMP_MIN_FOE = 30;
export const PACK_ROOM = 100;
/** Most priests sent after relics. */
export const RELIC_PRIESTS = 3;
/** A scout counts as idle after this long without a direct order (s). */
export const SCOUT_IDLE = 25;
/** Era wonders go up only while the bank holds this share over their price. */
export const WONDER_RICH = 1.2;

// ---- Market trading (TECH 32) ----
/** Seconds per Market check. Easy checks half as often and only to fund the first age-up. */
export const TRADE_LOOK = 10;
/** Sell a good only while its free stock (stock less savings and wishes) is over this... */
export const TRADE_SELL_SURPLUS = 600;
/** ...or over this while that good is at its gather cap. */
export const TRADE_SELL_CAPPED = 300;
/** Sell only at or above this price level, buy only at or below this one. */
export const TRADE_SELL_LEVEL = 0.7;
export const TRADE_BUY_LEVEL = 1.3;
/** Buy only with this much free wealth left over after the price. */
export const TRADE_BUY_SPARE = 200;
/** Buy only when gatherers would take longer than this to bring the shortfall in (s). */
export const TRADE_BUY_WAIT = 60;
