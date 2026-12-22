// Map objectives (GDD 12.2, docs/TECH.md section 26.2). Times are real seconds, distances map meters.

import type { NationId } from './nations';
import type { Cost } from './resources';

export type ObjectiveKind =
  | 'cityState'
  | 'neutralFort'
  | 'signalTower'
  | 'landmark'
  | 'ruins'
  | 'goldMine'
  | 'dam'
  | 'mercenaryCamp'
  | 'supplyDepot'
  | 'sacredGrove'
  | 'relicSite'
  | 'thievesCamp';

export interface ObjectiveDef {
  kind: ObjectiveKind;
  name: string;
  help: string;
  /** Radius of the square that is held to take it (m); 0 = not held (ruins, relic sites). */
  holdRadius: number;
  /** Seconds a player's soldiers must hold the square alone to take it (cities use CAPTURE). */
  holdTime: number;
  /** Radius of its effect (m), where it has one. */
  effectRadius: number;
}

const o = (d: ObjectiveDef): ObjectiveDef => d;

export const OBJECTIVES: Record<ObjectiveKind, ObjectiveDef> = {
  cityState: o({ kind: 'cityState', name: 'City-State', help: 'A neutral city. Siege it, bribe it, or finish its quest. Yours, it trains its unique unit.', holdRadius: 22, holdTime: 30, effectRadius: 0 }),
  neutralFort: o({ kind: 'neutralFort', name: 'Pass Fort', help: 'A neutral fort on a pass. Take it to hold the route: it shoots, gives vision and supply.', holdRadius: 16, holdTime: 20, effectRadius: 40 }),
  signalTower: o({ kind: 'signalTower', name: 'Signal Tower', help: 'A high point. Hold it for wide vision: beacon fire, later telegraph.', holdRadius: 12, holdTime: 15, effectRadius: 160 }),
  landmark: o({ kind: 'landmark', name: 'Evolving Landmark', help: 'Changes with each age of its holder and gives that age\'s bonus.', holdRadius: 16, holdTime: 20, effectRadius: 60 }),
  ruins: o({ kind: 'ruins', name: 'Ruins', help: 'A scout explores them once for a reward.', holdRadius: 0, holdTime: 0, effectRadius: 0 }),
  goldMine: o({ kind: 'goldMine', name: 'Main Gold Mine', help: 'The big gold site. A mine on it gives wealth; its holder gets the gold rush.', holdRadius: 0, holdTime: 0, effectRadius: 0 }),
  dam: o({ kind: 'dam', name: 'The Dam', help: 'Destroy it and the valley below floods: paths change and farms there are lost.', holdRadius: 0, holdTime: 0, effectRadius: 0 }),
  mercenaryCamp: o({ kind: 'mercenaryCamp', name: 'Mercenary Camp', help: 'Pay wealth for a strong squad now.', holdRadius: 0, holdTime: 0, effectRadius: 30 }),
  supplyDepot: o({ kind: 'supplyDepot', name: 'Supply Depot', help: 'A neutral cache: heals and resupplies squads near it.', holdRadius: 0, holdTime: 0, effectRadius: 35 }),
  sacredGrove: o({ kind: 'sacredGrove', name: 'Sacred Grove', help: 'Hold it: your squads near it rest and shake off fatigue.', holdRadius: 14, holdTime: 20, effectRadius: 50 }),
  relicSite: o({ kind: 'relicSite', name: 'Relic', help: 'An artifact. A priest carries it to a temple outside your capital.', holdRadius: 0, holdTime: 0, effectRadius: 0 }),
  thievesCamp: o({ kind: 'thievesCamp', name: "Thieves' Camp", help: 'A few thieves with a stolen cart. Beat them early and choose a prize. They leave after a while.', holdRadius: 0, holdTime: 0, effectRadius: 30 }),
};

/** City-state bribe price by the briber's age 1 to 5 (GDD 12.2: more each age). */
export const BRIBE_COST: readonly Cost[] = [{}, { wealth: 300 }, { wealth: 450 }, { wealth: 650 }, { wealth: 900 }, { wealth: 1200 }];

/** City-state quests: defend the town against raiders for this long (GDD 12.2). */
export const QUEST = { defendTime: 180, raiderSquads: 3, cooldown: 300 };

/**
 * Unique units city-states train once yours (one per map, picked from this list by the map seed).
 * They are existing unit types of other nations, so any player can field them.
 */
export const CITY_STATE_UNITS: readonly string[] = ['jp_sohei', 'en_longbowman', 'eg_mamluk_horse_archer', 'jp_samurai', 'en_huscarl', 'eg_medjay'];

/** Ruins rewards (GDD 12.2): one of these, picked by the seed. */
export type RuinReward = 'resources' | 'squad' | 'reveal' | 'tech';
export const RUIN_EXPLORE_TIME = 10;
export const RUIN_RESOURCES: Cost = { food: 200, timber: 200, wealth: 150 };

/** Mercenary camp: a squad of the age's best shock or cavalry unit for wealth; once per camp per cooldown. */
export const MERCENARY = { cost: { wealth: 250, food: 100 } as Cost, cooldown: 180 };

/** Evolving landmark bonuses by its holder's age 1 to 5 (GDD 12.2). */
export type LandmarkBonus = 'vision' | 'restAura' | 'defenders' | 'battery' | 'research';
export const LANDMARK: readonly { name: string; bonus: LandmarkBonus }[] = [
  { name: '', bonus: 'vision' },
  { name: 'Stone Circle', bonus: 'vision' },
  { name: 'Hill Temple', bonus: 'restAura' },
  { name: 'Castle', bonus: 'defenders' },
  { name: 'Star Fort', bonus: 'battery' },
  { name: 'Observatory', bonus: 'research' },
];

/** Gold mine: wealth per minute per worker on top of normal mining, and gold rush numbers (GDD 12.3). */
export const GOLD = { wealthMul: 1.6, rushPayout: 600, rushDuration: 60 };

/** Dam: integrity, and the share of the flood zone's cells that become water. */
export const DAM = { integrity: 4000, floodDelay: 6 };

/** Signal tower vision radius by its holder's age (beacon fire, telegraph later). */
export const SIGNAL_SIGHT: readonly number[] = [0, 140, 150, 170, 190, 220];

/** What the winner of a thieves' camp takes: one of these, his choice. */
export type ThiefPrize = 'cart' | 'join' | 'enemy';
export const THIEF_PRIZES: readonly ThiefPrize[] = ['cart', 'join', 'enemy'];

/** The three kinds of camp (one kind per match). The keys are their unit types (data/units.ts CAMP_UNITS). */
export type ThiefKind = 'thief_club' | 'thief_bow' | 'thief_rider';
export interface ThiefCampDef {
  name: string;
  /** Ten men on foot with clubs, ten bowmen on a rise, six riders. */
  men: number;
  /** They fight soldiers who come this near the camp (m), and any who hurt them. */
  notice: number;
  /** They go home once they are this far from the camp (m). */
  leash: number;
}
export const THIEF_CAMPS: Record<ThiefKind, ThiefCampDef> = {
  thief_club: { name: 'Thieves with clubs', men: 10, notice: 20, leash: 40 },
  thief_bow: { name: 'Thieves with bows', men: 10, notice: 34, leash: 24 },
  thief_rider: { name: 'Thieves on horses', men: 6, notice: 36, leash: 62 },
};

/** Thieves on the Hill (play-test round 17): one small camp near every start. Every prize is worth about 150 resources. */
export const THIEVES = {
  /** Share of matches with no camps at all. */
  none: 0.25,
  /** Distance from the start (m): one distance per match, give or take `slack`. */
  near: 104,
  far: 122,
  slack: 3,
  /** Sim time an unbeaten camp packs up (s). */
  leaveAt: 600,
  /** So few men left give up. */
  giveUp: 2,
  /** Seconds to choose a prize; after that the winner gets the cart. */
  choose: 120,
  cart: { food: 60, timber: 60, stone: 30 } as Cost,
  /** They show the nearest enemy's town (m, s), and rob his next caravans of this much wealth in all. */
  showRadius: 80,
  showTime: 60,
  rob: 75,
  /** What they ask to go in peace (nations with `pay`). */
  pay: { food: 80 } as Cost,
};

/** What a nation gets out of thieves: raiders find more in the cart, traders may pay them to go. */
export const THIEF_NATIONS: Partial<Record<NationId, { cart?: number; pay?: true }>> = {
  mongols: { cart: 1.3 },
  mexica: { cart: 1.3 },
  japan: { cart: 1.3 },
  kievan_rus: { pay: true },
  persians: { pay: true },
  byzantines: { pay: true },
  egypt: { pay: true },
  haudenosaunee: { pay: true },
};
