// Economy tuning (docs/TECH.md section 22.2). Numbers named in the doc keep its values; the rest are
// pacing and feel constants for the governor, workers and caravans.

import type { Resource } from '../../data/resources';
import type { GovernorFocus } from '../types';

// ---- Gathering and caps (22.2, GDD 6.5) ----
/** The cap allowance holds this many seconds of the per-minute cap (smooths lumpy income). */
export const CAP_BUCKET_S = 20;
/** A resource shows as capped this long after the cap last cut it. */
export const CAPPED_HOLD = 3;
/** Science 2 and 4: scholars gather this much more knowledge each. */
export const SCHOLAR_BONUS = 0.25;

// ---- Economy Governor (22.2, GDD 6.2) ----
/** Seconds between governor runs for each player. */
export const GOVERNOR_INTERVAL = 2;
/** The governor leaves a unit alone this long after a direct order. */
export const MANUAL_HOLD = 20;
/** Most units one governor run assigns for a player; the rest wait for the next run. */
export const GOVERNOR_MAX_ASSIGN = 12;
/** A capped resource counts this much in the governor's choice. */
export const CAPPED_WEIGHT = 0.3;
/** Distance scale of the governor score: weight / (1 + distance / GOVERNOR_DIST). */
export const GOVERNOR_DIST = 100;

/** Resource weights of each preset (custom uses the player's sliders, off assigns nothing). */
export const GOVERNOR_WEIGHTS: Record<Exclude<GovernorFocus, 'custom' | 'off'>, Record<Resource, number>> = {
  boom: { food: 1, timber: 1, stone: 0.45, metal: 0.4, wealth: 0.5, knowledge: 0.6, oil: 0.5 },
  military: { food: 1, timber: 0.5, stone: 0.4, metal: 1, wealth: 1, knowledge: 0.5, oil: 0.6 },
  balanced: { food: 1, timber: 1, stone: 1, metal: 1, wealth: 1, knowledge: 1, oil: 1 },
};

// ---- Construction and repair (22.2) ----
/** Integrity share of a fresh site; it rises with progress. */
export const SITE_INTEGRITY = 0.1;
/** Share of the cost refunded when a site is cancelled after work started (all before). */
export const SITE_REFUND_STARTED = 0.5;
/** Repair: integrity per worker-second. */
export const REPAIR_RATE = 10;
/**
 * Seconds after a hit before a structure can be repaired (a siege must be able to breach it). Play-test
 * round 13 (conquer): 90 (was 45), so a slow engine train between shots does not lose its progress.
 */
export const REPAIR_AFTER_HIT = 90;
/**
 * Seconds after a torch lands before repairs start (play-test round 15): a torch squad at work keeps
 * builders off, but once it stops they save the building. The fire's burn ticks hold nothing.
 */
export const REPAIR_AFTER_TORCH = 10;
/** Builders the governor sends to one site: buildTime / BUILDER_SECONDS, clamped. */
export const BUILDER_SECONDS = 15;
export const BUILDERS_MIN = 2;
export const BUILDERS_MAX = 8;
/** Work spots around a building, enough for a manual crew. */
export const MIN_SPOTS = 8;

// ---- Wall rings (TECH 31) ----
/** Most builders the governor puts on the piece sites of one ring (spread over its pieces). */
export const RING_BUILDERS = 8;
/** Governor: each builder already on a piece site counts as this many meters farther (spreads the crew). */
export const RING_SPREAD = 1000;
/** A builder moving on to the next piece of its ring counts each builder already there as this many meters. */
export const CHAIN_SHARE = 8;

// ---- Workers walking to work ----
/** A worker this close to its spot (and not travelling) is at work. */
export const WORK_R = 2.5;
/** Spots stand this far outside a solid footprint's edge. */
export const SPOT_MARGIN = 1.2;
/** Path searches the economy may start per tick (work trips, homecomings). */
export const PATHS_PER_TICK = 4;
/** Seconds before a worker that did not arrive tries a new path, and how many tries it gets. */
export const PATH_RETRY = 2;
export const PATH_TRIES = 3;
/** After giving up on a building, the governor keeps the unit away from it this long. */
export const AVOID_TIME = 30;
/** A homeless worker walks home only when farther than this from the Town Hall. */
export const HOME_NEAR = 15;

// ---- Training (22.2, GDD 6.6) ----
export const TRAIN_QUEUE_MAX = 10;
/** Military 2: units train this share of their time. */
export const DRILLED_TRAIN = 0.85;
/** New units without a rally point walk this far out of the door. */
export const DOOR_WALK = 6;

// ---- Research and ages (22.2) ----
/** Science 1 and 3: research takes this much less time each. */
export const RESEARCH_SPEEDUP = 0.15;
/** Science 3 and 4: age-ups cost this much less each. */
export const AGE_DISCOUNT = 0.1;
/** Most research items a Library or Temple holds: the one in progress and the queue behind it. */
export const RESEARCH_QUEUE_MAX = 5;

// ---- Line upgrades (22.2, GDD 4) ----
/** Upgrade price = this x the new unit's cost (3 x half). */
export const LINE_UPGRADE_FACTOR = 1.5;
/**
 * Play-test round 12: a line upgrade is researched at a building that trains the line. Its time (s) by the
 * new unit's age (index = age - 1; later ages take the last), shortened by research speed like any tech.
 */
export const LINE_UPGRADE_TIME: readonly number[] = [30, 30, 40, 50, 60];

// ---- Tech effects (data/techs.ts) ----
export const CIVIC_POP = 10;
export const COMMERCE_CARAVAN = 0.15;
export const DRILL_SKILL = 0.03;
/** Military 1, 2 and 4: melee skill each adds (Drill adds DRILL_SKILL on top). */
export const TECH_SKILL = 0.02;
export const ACCURACY_BOOST = 0.1;

// ---- Library upgrades and Temple techs (data/techs.ts; the effect texts quote these) ----
export const UPGRADE_FX = {
  /** Wheelbarrow: food and timber gather rate. */
  wheelbarrow: 0.1,
  /** Masonry: walls, gates, towers and Town Halls integrity. */
  masonry: 0.15,
  /** Husbandry: cavalry train time cut. */
  husbandry: 0.2,
  /** Herbal Medicine: city rest (heal and refill) speed. */
  herbalMedicine: 0.3,
  /** Shaft Mining: stone and metal gather rate. */
  shaftMining: 0.15,
  /** Architecture: build and repair speed. */
  architecture: 0.25,
  /** Ballistics: ranged accuracy. */
  ballistics: 0.05,
  /** Guilds: caravan income. */
  guilds: 0.1,
  /** Conscription: train time cut. */
  conscription: 0.1,
  /** Hoardings: towers and Town Halls integrity. */
  hoardings: 0.2,
  /** Sanitation: population per city. */
  sanitation: 5,
  /** Fervor: priest speed. */
  fervor: 0.15,
  /** Illumination: priest healing speed. */
  illumination: 0.4,
  /** Benediction: priest healing reach (m). */
  benediction: 4,
  /** Theocracy: priest train time cut. */
  theocracy: 0.3,
  /** Reliquary: housed relic value. */
  reliquary: 0.2,
  // Forge tiers (play-test round 10b, data/techs.ts FORGE_TECHS; sim/combat/gear.ts reads them).
  /** Bronze Edges, Iron and Steel Weapons: melee kill chance, each (relative). */
  forgeKill: 0.05,
  /** Iron and Steel Weapons: melee skill, each. */
  forgeSkill: 0.02,
  /** Padded Coats, Mail and Plate: armour deflect chance of foot soldiers, each (blows and missiles). */
  footArmor: 0.04,
  /** Fletching: bow range (m). */
  fletching: 2,
  /** Bodkin Points: arrow pierce. */
  bodkin: 0.1,
  /** Paper Cartridges and Flintlocks: gun reload time cut, each. */
  gunReload: 0.15,
  /** Flintlocks: gun accuracy. */
  flintlockAim: 0.05,
  /** Horseshoes: cavalry run speed. */
  horseshoes: 0.05,
  /** Barding: armour deflect chance of riders and chariots. */
  barding: 0.05,
  /** Couched Lances: kill chance of a lance charge on each man it knocks down (0.5 without). */
  couchedLance: 0.6,
  /** Plug Bayonets: hand gunners brace against charges at this (spears 0.9). */
  plugBayonet: 0.6,
} as const;

/** Gather upgrade lines (data/techs.ts GATHER_UPGRADES): gather rate added by each researched step at that building type. */
export const GATHER_LINE = { woodcutter: 0.2, mine: 0.2, farm: 0.2 } as const;

// ---- Trade (22.2, GDD 6.4) ----
export const TRADE_RATE = 0.035;
export const ROUTES_PER_MARKET = 2;
/**
 * Play-test round 12 (caravan): once a player has this tech (Commerce 1, Trade Routes), each own Market
 * also gets routes to the ALLY_ROUTES_PER_MARKET nearest allied cities, and idle caravans take them first.
 */
export const ALLY_TRADE_TECH = 'commerce_1';
export const ALLY_ROUTES_PER_MARKET = 2;
/** An allied route counts only when its path ends this close (m) to the far Town Hall's door (walls may stop it short). */
export const ALLY_REACH = 100;
/** routeMissing repeats this often while a route has no caravan; the first comes after ROUTE_FIRST_ALERT. */
export const ROUTE_ALERT = 30;
export const ROUTE_FIRST_ALERT = 10;
/** A caravan this close to a route end has arrived. */
export const CARAVAN_ARRIVE = 4;
/** A leg pays only when the caravan started it this close to the other end. */
export const CARAVAN_START = 20;

// ---- Supply (22.2, GDD 7.1) ----
/**
 * Round 10b: no attrition deaths. A military squad in enemy or unowned land out of supply for
 * SUPPLY_GRACE seconds fights worse until it is supplied again: melee skill -NO_SUPPLY_SKILL, ranged
 * hit chance x (1 - NO_SUPPLY_ACCURACY), fatigue builds NO_SUPPLY_FATIGUE faster (Squad.supplyCut).
 */
export const SUPPLY_GRACE = 20;
export const NO_SUPPLY_SKILL = 0.06;
export const NO_SUPPLY_ACCURACY = 0.15;
export const NO_SUPPLY_FATIGUE = 0.3;
export const SUPPLY_RANGE = 30;
/** Military 3 (Logistics): supply range and the share of the out of supply penalty a squad takes. */
export const SUPPLY_RANGE_LOGISTICS = 45;
export const LOGISTICS_PENALTY = 0.5;
/** A wounded soldier this close to an own supply wagon for HEAL_TIME seconds loses his wound. */
export const HEAL_RANGE = 15;
export const HEAL_TIME = 20;
/** Supply and healing visit each squad once per this many ticks (1 s at 20 Hz). */
export const SUPPLY_TICKS = 20;

// ---- Healing in own cities (play-test round 1) ----
/** A military squad rests in an own city when its anchor is this close to the Town Hall (m), or inside the city's wall rings. */
export const CITY_HEAL_RADIUS = 50;
/** A squad rests in a siege camp only with no enemy squad this close, edge to edge (m) (cities: play-test round 10, no longer). */
export const CITY_HEAL_CLEAR = 40;
/**
 * ... and it did not fight for this long (s): nothing hit, swung or shot at it, it struck or shot at
 * nobody, and no man of it stood in a melee. Play-test round 10: was 10 s, and a city squad also had to
 * stand still with no enemy within CITY_HEAL_CLEAR, so defenders on Defend City (who walk their beats,
 * man the walls or stand near the enemy) never healed.
 */
export const CITY_HEAL_QUIET = 5;
/** Resting: one wounded soldier recovers per this many seconds (one at a time). */
export const CITY_WOUND_EVERY = 4;
/** Then one missing soldier joins per this many seconds, for 1 / squadSize of the unit's price. */
export const CITY_REFILL_EVERY = 10;
/** Inside a Roomy ring (its muster yard, GDD 8.3) refills come this many times faster. */
export const MUSTER_REFILL = 2;
/**
 * Healing buildings (play-test round 10): an own finished Temple or Supply Fort within HEAL_SITE_RADIUS
 * (m) of a squad healing in its city makes its wounds heal and its refills come HEAL_SITE_MULT times faster.
 */
export const HEAL_SITE_RADIUS = 30;
export const HEAL_SITE_MULT = 3;

// ---- Rare resources (TECH 31, GDD 6.3) ----
/** An idle merchant standing this far beyond the edge (RARE_RADIUS) of a site with room takes it on its own. */
export const RARE_TAKE_MARGIN = 3;
/** Idle merchants look for a site to take once per this many ticks (1 s), staggered by squad id. */
export const RARE_TAKE_TICKS = 20;

// ---- Map objectives, relics and wonders (TECH 26.2 to 26.4) ----
/** Relic, wonder and landmark bonuses are worked out again once per this many ticks (1 s), on this phase. */
export const BONUS_TICKS = 20;
export const BONUS_PHASE = 7;
/** The Observatory landmark (holder in the Enlightenment age): research this much faster. */
export const LANDMARK_RESEARCH = 0.2;
/** Heal time in own territory with the Healing Spring Stone: HEAL_TIME x (1 - bonus), never below this share. */
export const HOME_HEAL_MIN = 0.1;
/** The Iron Crown's damage cut is capped here (a structure always takes some damage). */
export const KEEP_CUT_MAX = 0.8;
