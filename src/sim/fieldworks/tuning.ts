// Field works, cover, engineers and the town bell: tuning (docs/TECH.md section 24.4). Numbers named
// in the doc keep its values; the rest are placement and feel constants.

import type { FieldworkKind } from '../../data/fieldworks';
import type { WallMaterial } from '../../data/forts';

/** Height of each field work above the ground (m): what a flat shot must clear, and the model height. */
export const FIELDWORK_HEIGHT: Record<FieldworkKind, number> = {
  stakes: 1.2,
  shieldWall: 1.6,
  palisade: 2.6,
  pavise: 1.7,
  gabion: 1.7,
  abatis: 1.4,
  trench: 0.6,
  wire: 1.0,
  sandbags: 1.2,
  tankTrap: 1.3,
  deployable: 1.3,
  umadome: 1.8,
};

/** What each work is made of, for the siege damage table (round shot, stones, fire pots, bolts). */
export const FIELDWORK_MATERIAL: Record<FieldworkKind, WallMaterial> = {
  stakes: 'wood',
  shieldWall: 'wood',
  palisade: 'wood',
  pavise: 'wood',
  gabion: 'earth',
  abatis: 'wood',
  trench: 'earth',
  wire: 'hesco',
  sandbags: 'sand',
  tankTrap: 'concrete',
  deployable: 'hesco',
  umadome: 'wood',
};

/**
 * Where a work goes in front of a digging squad: the gap (m) from its front rank to the work's near
 * face. Anti-cavalry obstacles stand out ahead so horse hits them before the line; shields and cover
 * stand right in front; blocking walls a little further so their nav cells clear the front rank; a
 * trench is dug where the front rank stands.
 */
export const FIELDWORK_GAP: Record<FieldworkKind, number> = {
  stakes: 2,
  shieldWall: 0.15,
  palisade: 1,
  pavise: 0.15,
  gabion: 1,
  abatis: 2,
  trench: -1.2,
  wire: 3,
  sandbags: 0.15,
  tankTrap: 3,
  deployable: 0.15,
  umadome: 1.5,
};

/** Lateral gap between neighbouring pieces of one squad (m): none, so no shot slips between them. */
export const PIECE_GAP = 0;
/** A site starts at this share of its integrity and gains the rest as it is built. */
export const SITE_INTEGRITY = 0.1;
/** Least share of its height a site stands at (what a shot must clear). */
export const SITE_TOP = 0.35;
/** A soldier builds a site of his squad's job within this distance of its footprint (m). */
export const BUILD_REACH = 7;
/** Worker-seconds per second: a soldier, an engineer (TECH 24.4). */
export const SOLDIER_RATE = 1;
export const ENGINEER_RATE = 3;
/**
 * An engineer squad done with its own works helps with own sites and repairs within this (m). A dig
 * job also lets go of works its squad has been taken further than this from.
 */
export const HELP_RADIUS = 25;
/** Engineers walk over to work out of reach and stand this far behind it (m), at most every WALK_RETRY s. */
export const WORK_STANDOFF = 1.5;
export const WALK_RETRY = 3;
/** An unfinished site nobody worked on for this long is cleared away (s). */
export const SITE_ABANDON = 90;
/** A razed work stays as debris this long, then leaves world.fieldworks (s). */
export const RAZED_LINGER = 15;

// ---- Cover (GDD 9.11) ----

/** A soldier within a work's footprint grown by this much (m) can be covered by it. */
export const COVER_PAD = 1.5;
/** Cover of own wall pieces and towers to soldiers on or right behind them. */
export const WALL_COVER = 0.5;
/** Seconds between refreshes of the cached wall pieces (new pieces also refresh it). */
export const PIECE_REFRESH = 1;

// ---- Anti-cavalry works (TECH 24.4) ----

/** Wound chance of each rider that runs into an anti-cavalry work. */
export const ANTICAV_WOUND = 0.25;
/** A charger counts as running into a work within its footprint grown by this plus its body (m). */
export const ANTICAV_REACH = 0.6;
/** Riders this close to the work (m, beyond the footprint and body) take the wound roll. */
export const ANTICAV_RIDERS = 3;
/** Integrity a work loses per rider that runs into it. */
export const ANTICAV_WEAR = 8;

// ---- Engineers and scouts (TECH 24.4) ----

/** Seconds of work to disarm a trap (engineers); scouts work at DISARM_SCOUT of the rate. */
export const DISARM_TIME = 8;
export const DISARM_SCOUT = 1 / 3;
/** Disarmers stand this far outside the trap's area (m), and work within DISARM_SLACK more. */
export const DISARM_STANDOFF = 1.5;
export const DISARM_SLACK = 2.5;
/** A disarmer that is not there and not moving asks for a new path this often (s). */
export const DISARM_REPATH = 3;

// ---- Town bell (GDD 7.5) ----

/** A citizen within this distance of the Town Hall's door goes in (m). */
export const BELL_ENTER = 4;
/** Citizens on their way look for new ones within the radius every so often (s). */
export const BELL_SWEEP = 1;
/** A citizen on its way that stopped short asks for a new path this often (s). */
export const BELL_REPATH = 4;
/** How far in front of the Town Hall the door is (m, beyond the footprint). */
export const DOOR_OUT = 2.5;
