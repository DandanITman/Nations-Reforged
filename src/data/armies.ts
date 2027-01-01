// Armies, generals and orders (GDD section 10, docs/TECH.md section 24). Times are real seconds,
// distances map meters.

/** Army orders (GDD 10.3). Smart orders need a general in the army; basic ones work without. */
export type ArmyOrderKind =
  | 'none'
  | 'attackRegion'
  | 'defendRegion'
  | 'conquer'
  | 'chainConquest'
  | 'captureObjective'
  | 'siege'
  | 'holdArea'
  | 'defendCity'
  | 'digIn'
  | 'frontLine'
  | 'patrol'
  | 'raid'
  | 'escort'
  | 'retreat'
  | 'autoScout';

/** Orders confirmed by crossed swords and the corresponding sound. */
export function isAttackOrder(order: { kind: ArmyOrderKind; push?: boolean }): boolean {
  return order.kind === 'conquer' || order.kind === 'chainConquest' || order.kind === 'siege'
    || order.kind === 'attackRegion' || order.kind === 'raid' || (order.kind === 'frontLine' && order.push === true);
}

export interface ArmyOrderDef {
  kind: ArmyOrderKind;
  name: string;
  /** One line for the order menu tooltip. */
  help: string;
  /** Needs a general in the army (GDD 10.2: Conquer, Siege, Front Line and their kin). */
  needsGeneral: boolean;
}

const o = (d: ArmyOrderDef): ArmyOrderDef => d;

export const ARMY_ORDERS: Record<ArmyOrderKind, ArmyOrderDef> = {
  none: o({ kind: 'none', name: 'Idle', help: 'No order: the army holds where it stands.', needsGeneral: false }),
  attackRegion: o({ kind: 'attackRegion', name: 'Attack Area', help: 'Fight through to the marked circle. Clear enemy troops, workers, buildings and defenses, then hold the ground. Order Retreat to break off.', needsGeneral: false }),
  defendRegion: o({ kind: 'defendRegion', name: 'Defend Region', help: 'Hold a region and drive out enemies that enter it.', needsGeneral: false }),
  conquer: o({ kind: 'conquer', name: 'Conquer City', help: 'Gather, breach the walls and fight through to capture the city. Order Retreat to break off.', needsGeneral: true }),
  chainConquest: o({ kind: 'chainConquest', name: 'Chain Conquest', help: 'Conquer each city on the list in turn.', needsGeneral: true }),
  captureObjective: o({ kind: 'captureObjective', name: 'Capture Objective', help: 'Take and hold a map objective.', needsGeneral: false }),
  siege: o({ kind: 'siege', name: 'Siege', help: 'Pitch a camp for siege crews if supplies allow (100 food, 50 timber). Cut off water, torch an unbroken gate and rush the breach. Some infantry burn buildings as the rest take the square. Order Retreat to break off.', needsGeneral: true }),
  holdArea: o({ kind: 'holdArea', name: 'Hold Area', help: 'Stay inside a circle; come back after a chase.', needsGeneral: false }),
  defendCity: o({ kind: 'defendCity', name: 'Defend City', help: 'Guard a city, its walls and its square.', needsGeneral: false }),
  digIn: o({ kind: 'digIn', name: 'Dig In', help: 'Build field defenses of your age and hold behind them.', needsGeneral: false }),
  frontLine: o({ kind: 'frontLine', name: 'Front Line', help: 'Hold or push along a line you draw.', needsGeneral: true }),
  patrol: o({ kind: 'patrol', name: 'Patrol', help: 'Walk a route and fight what you meet.', needsGeneral: false }),
  raid: o({ kind: 'raid', name: 'Raid', help: 'Hit workers and caravans. Torch exposed farms and buildings, then move on once the fire takes hold. Avoid stronger armies.', needsGeneral: false }),
  escort: o({ kind: 'escort', name: 'Escort', help: 'Guard a squad (siege, supply, caravans) on the move.', needsGeneral: false }),
  retreat: o({ kind: 'retreat', name: 'Retreat', help: 'Run to the nearest own city: 25% less damage, no fighting back, no orders until it gets there. Then it defends that city.', needsGeneral: false }),
  autoScout: o({ kind: 'autoScout', name: 'Auto Scout', help: 'Explore, find ruins and traps, avoid fights.', needsGeneral: false }),
};

/** Army doctrines (GDD 10.2). */
export type Doctrine = 'bold' | 'methodical' | 'raider';

export interface DoctrineDef {
  id: Doctrine;
  name: string;
  help: string;
  /** Strength ratio (own / enemy, near the target) the army needs before it engages. */
  engageRatio: number;
  /** Share of the army lost at which the AI General calls it back (players retreat by hand). */
  fallBackAt: number;
  /** Waits for siege to breach before storming a walled city. */
  waitForBreach: boolean;
}

export const DOCTRINES: Record<Doctrine, DoctrineDef> = {
  bold: { id: 'bold', name: 'Bold', help: 'Pushes hard: engages early and storms walls as soon as there is a gap.', engageRatio: 0.8, fallBackAt: 0.7, waitForBreach: false },
  methodical: { id: 'methodical', name: 'Methodical', help: 'Slow and safe: masses up, lets the siege work, then attacks.', engageRatio: 1.4, fallBackAt: 0.45, waitForBreach: true },
  raider: { id: 'raider', name: 'Raider', help: 'Fast: hits weak targets and avoids big fights.', engageRatio: 2.0, fallBackAt: 0.35, waitForBreach: true },
};

/** Generals a player may have alive at once, by age 1 to 8 (GDD 10.2). Play-test round 11: none in the Ancient age. */
export const GENERAL_LIMIT: readonly number[] = [0, 0, 1, 2, 2, 3, 3, 4, 4];

/** General aura (GDD 9.10): squads of its army within the radius fight better. Inspire gives the same for its duration. */
export const GENERAL_AURA = {
  radius: 35,
  /** Melee skill added. */
  skill: 0.05,
  /** Ranged hit chance multiplier. */
  accuracy: 1.1,
};

/**
 * Play-test round 10b: a general (special 'general', not a hero) takes this many killing or wounding
 * hits for one to count (combat/damage.ts). The others are a flinch.
 */
export const GENERAL_TOUGHNESS = 4;

/**
 * Play-test round 10b: no enemy may pick a general as a target while an own military squad (not a
 * general) has a living man within this distance (m) of him (combat/screen.ts). Stray shots and splash
 * still reach him.
 */
export const GENERAL_SCREEN_RADIUS = 25;

/**
 * General skills (GDD 10.2), each with a cooldown. Rally, Inspire and Forced March have an auto-cast
 * toggle; Siege Camp (play-test round 5, data/camps) is pitched by hand or by the AI and has none.
 */
export type GeneralSkill = 'rally' | 'inspire' | 'forcedMarch' | 'siegeCamp' | 'nagashino';
/** The skills with an auto-cast toggle (Army.autoSkills). Nagashino Volley has none: the AI casts it, players by hand. */
export type AutoSkill = Exclude<GeneralSkill, 'siegeCamp' | 'nagashino'>;
export const AUTO_SKILLS: readonly AutoSkill[] = ['rally', 'inspire', 'forcedMarch'];

export interface GeneralSkillDef {
  id: GeneralSkill;
  name: string;
  help: string;
  cooldown: number;
  /** Seconds it lasts (0 = instant). */
  duration: number;
  /** Radius around the general (m). */
  radius: number;
}

export const GENERAL_SKILLS: Record<GeneralSkill, GeneralSkillDef> = {
  rally: { id: 'rally', name: 'Rally', help: 'Squads nearby shake off their fatigue at once.', cooldown: 90, duration: 0, radius: 45 },
  inspire: { id: 'inspire', name: 'Inspire', help: 'Squads nearby fight as if their general stood beside them and ignore suppression for a while.', cooldown: 75, duration: 20, radius: 35 },
  forcedMarch: { id: 'forcedMarch', name: 'Forced March', help: 'The army moves 20 percent faster for a while, then tires.', cooldown: 120, duration: 40, radius: 0 },
  // The cooldown starts when the camp is pitched; Strike Camp is free at any time (sim/camps).
  siegeCamp: { id: 'siegeCamp', name: 'Siege Camp', help: 'Train ladder crews, rams and siege engines. Resting squads heal, refill and stay in supply. Costs 100 food and 50 timber. Packs up beyond 60 m unless the commander pitched it for an active siege.', cooldown: 60, duration: 0, radius: 30 },
  // Play-test round 10b: Japan's signature tech (data/japan.ts NAGASHINO, sim/nations/nagashino.ts). Only a
  // Japanese general whose nation researched Nagashino Volley has it.
  nagashino: { id: 'nagashino', name: 'Nagashino Volley', help: 'The general raises his arm: every gun squad in his aura fires its next volley together when it drops, 15 percent more accurate. Then they reload 20 percent faster for 20 s.', cooldown: 75, duration: 20, radius: 35 },
};

/** Army brain timing and rules (TECH 24). */
export const ARMY = {
  /** Seconds between brain runs per army (spread across armies). */
  think: 1,
  /** A squad the player orders directly is left alone this long, then the army takes it back (GDD 10.1). */
  overrideHold: 20,
  /** Hold Area default radius (m). */
  holdRadius: 40,
  /** Gather point: squads within this distance of the army centre count as gathered (m). */
  gatherRadius: 30,
  /** Most armies per player. */
  maxArmies: 9,
  /** Escort distance (m). */
  escortRange: 25,
  /** Raid: avoid enemy groups stronger than this share of the raiding army. */
  raidAvoid: 0.8,
  /** Auto Scout: steer clear of enemy squads within this distance (m). */
  scoutAvoid: 50,
};

/**
 * Attack Area (play-test round 11, order kind 'attackRegion'): the army attacks everything hostile in a
 * circle on the ground. The circle grows a little with the army: `radius` m, plus `perSquad` m for each
 * squad beyond `base` squads, up to `max` m. The AI attacks a wider circle (`ai`) around a region centre
 * or a threat. Distances are meters.
 */
export const ATTACK_AREA = {
  radius: 30,
  base: 2,
  perSquad: 1,
  max: 40,
  ai: 60,
  /** In the circle, squads chase what they fight out to this far beyond its edge (m). */
  leash: 25,
};

/** The Attack Area circle radius (m) for an army of `squads` squads. */
export function attackAreaRadius(squads: number): number {
  const n = Number.isFinite(squads) ? Math.max(0, squads - ATTACK_AREA.base) : 0;
  return Math.min(ATTACK_AREA.max, ATTACK_AREA.radius + n * ATTACK_AREA.perSquad);
}

/** Retreat (GDD 10.3): a button, not a rule (TECH 32). */
export const RETREAT = {
  /** Share of the damage a retreating squad still takes: each hit takes this share of its HP off the squad pool (round 13, combat/damage.ts takenShare). */
  damage: 0.75,
  /** There once inside the city core and this close to the end of its run (m), or stopped in the core. */
  arrive: 15,
  /** Plan the run again after this long without 3 m of progress (s), or this long after a run ended short. */
  stuck: 12,
  repath: 2,
  /** Runs planned again before the squad gives up and holds where it stands. */
  replans: 3,
  /** Retreat path searches per tick, all squads together. */
  searches: 6,
} as const;

/** Why an army or squad that is retreating takes no order. */
export const RETREATING = 'Retreating: no orders until it reaches the city';

/**
 * The general's pre-battle rally (TECH 33.x): before an order's first attack the general rides along
 * the front, each squad cheers as he passes, he stops in front of the army and points his sword, and
 * the army advances. Times are seconds, distances meters.
 */
export const RALLY = {
  /** No ceremony, or it stops at once, with a seen enemy this close to any squad of the army. */
  clear: 60,
  /** The ride lane runs this far in front of the foremost squad centres. */
  ahead: 8,
  /** The general stops this far in front of the front line's middle to point. */
  pointAhead: 12,
  /** The ride (to the lane, along it, to the point spot) is paced to take about this long... */
  ride: 8,
  /** ...at a canter of at most this many times the general's run speed (faster swings wide on turns). */
  maxSpeed: 1.6,
  /** The ride leaves the lane for the point spot after this long at the latest (squads not yet passed
   * cheer at the point)... */
  rideMax: 8,
  /** ...and points after this long on the way there at the latest. */
  toPointMax: 2.5,
  /** The point: how long it lasts, and when in it the whole army cheers (and Inspire is cast). */
  point: 2,
  pointCheer: 0.6,
  /** A squad cheers when the general passes within half its frontage plus this of its pass point. */
  pass: 5,
  /** One soldier's cheer, and the most a soldier starts after his squad. */
  cheer: 1.4,
  stagger: 0.5,
  /** Squads still walking stop where they are and are waited for this long, then the ride starts anyway. */
  formWait: 4,
};

/** A general in a hand-ordered attack follows its group from behind instead of charging (TECH 33.x). */
export const GENERAL_FOLLOW = {
  /** Distance behind the group's centre, away from its targets. */
  behind: 20,
  /** A new move is given when the general is this far from its follow point. */
  slack: 6,
  /** Seconds between follow updates. */
  every: 1,
};

/**
 * Man the walls (TECH 33.x, play-test round 3): archers, crossbows and gunners climb onto a city's
 * finished wall pieces (Defend City, or a right click on an own wall) and shoot from the top. Times
 * are seconds, distances meters.
 */
export const WALL_MEN = {
  /** The climb from the inside foot onto the wall top. */
  climb: 2,
  /** The foot point stands this far inside the wall's inner face... */
  foot: 1.5,
  /** ...and the squad starts its climb once its walk ends within this distance of it. */
  arrive: 6,
  /** Soldiers stand this far apart along the wall top, and keep this far from a piece's ends. */
  spacing: 1.1,
  end: 0.5,
  /** Men beyond the pieces' room stand in another line this far inward. */
  row: 0.9,
  /** Range grows by this share per meter of wall height, up to `rangeMax` (round 13, conquer: 0.1, was 0.2). */
  rangePerMeter: 0.03,
  rangeMax: 0.1,
  /** Hit chance multiplier of a man shooting from a wall (on top of the hit table's height bonus). */
  aim: 1,
  /** HP multiplier while posted on the walk. The men are exposed to incoming fire. */
  health: 1.1,
  /** A man whose wall is razed under him falls: killed with chance `fallKill`, else wounded with chance `fallWound`. */
  fallKill: 0.05,
  fallWound: 0.2,
  /** An enemy within this distance of a laddered piece's footprint came over by ladder: he can fight the men on the wall. */
  ladderPad: 1.5,
  /** Defend City: seen enemies within this distance beyond the walls mark the sides to man first. */
  threat: 150,
};
