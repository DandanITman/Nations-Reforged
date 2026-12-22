// Heroes and elite squads (play-test round 4). A hero is one famous leader per nation (special 'hero'
// in data/units.ts): only one alive or queued per player, retrained after a wait once he falls. His
// aura steadies the own squads around him (they shrug off a share of the hits, like a retreat does),
// he himself shrugs off more, and his war cry (one button, on a cooldown) speeds and toughens the
// squads around him for a while. The nine expansion heroes have a cry of their own each instead (round 17,
// sim/heroes/cries.ts), so that the hero is a reason to pick the nation. Heroes give no melee skill or aim, so they never stack with a
// general's aura: a squad's shrug-off chance is the best one that applies, never a sum.
// Times are real seconds, distances map meters.

import { horizonId } from './horizonUnits';
import { EXPANSION_IDS, HORIZON, fromKits, type ExpansionId, type NationId } from './nations';

export const HERO = {
  /** Own squads (anchor) within this distance of the hero stand in his aura. */
  auraRadius: 25,
  /** Share of kills and wounds an aura squad shrugs off. */
  auraSpare: 0.1,
  /** Share of kills and wounds the hero himself shrugs off (one rider would fall in two blows). */
  selfSpare: 0.5,
  /** Seconds after a hero falls before his nation can train him again. */
  respawn: 120,
  /** Earliest age a hero can be trained (Medieval). */
  age: 3,
};

/** Each nation's hero and elite squad (unit type ids). */
export const HERO_OF = fromKits<string>({ japan: 'jp_yoshitsune', egypt: 'eg_saladin', england: 'en_lionheart', rome: 'ro_caesar' }, (id, n) => horizonId(n, id));
export const ELITE_OF = fromKits<string>({ japan: 'jp_iga_shinobi', egypt: 'eg_kushite_archer', england: 'en_templar', rome: 'ro_praetorian' }, (_, n) => HORIZON[n].code + '_elite');

/** A hero's war cry: one per nation. The first four share one mechanic; the rest have their own (sim/heroes/cries.ts). */
export interface HeroAbilityDef {
  /** The hero unit type id. */
  hero: string;
  nation: NationId;
  name: string;
  help: string;
  /** What stops it (tooltip, and the card of the player it is used on). Only on the expansion nations' own cries. */
  counter?: string;
  cooldown: number;
  /** Seconds it lasts (0: at once). */
  duration: number;
  /** Squads (anchor) within this distance of the hero take it (0: any distance). */
  radius: number;
  /** Walk and run speed multiplier while it lasts (only on squads at normal speed: never on top of Forced March). */
  speed: number;
  /** Share of kills and wounds the squads shrug off while it lasts (the best chance applies, not a sum). */
  spare: number;
  /** Fatigue added at once to every enemy soldier within the radius (Hattin's heat and thirst). */
  foeFatigue: number;
}

const coreAbilities: readonly HeroAbilityDef[] = [
  {
    hero: 'jp_yoshitsune',
    nation: 'japan',
    name: 'Hiyodori Charge',
    help: 'Squads nearby run 30 percent faster and shrug off some hits, like the ride down the cliffs at Ichi-no-Tani.',
    cooldown: 90,
    duration: 15,
    radius: 30,
    speed: 1.3,
    spare: 0.15,
    foeFatigue: 0,
  },
  {
    hero: 'eg_saladin',
    nation: 'egypt',
    name: 'Horns of Hattin',
    help: 'Squads nearby move faster and shrug off some hits; enemies nearby tire at once, as in the heat at Hattin.',
    cooldown: 90,
    duration: 15,
    radius: 30,
    speed: 1.15,
    spare: 0.2,
    foeFatigue: 0.4,
  },
  {
    hero: 'en_lionheart',
    nation: 'england',
    name: 'Lionheart',
    help: 'Squads nearby move faster and shrug off many hits, like the stand at Jaffa.',
    cooldown: 90,
    duration: 15,
    radius: 30,
    speed: 1.15,
    spare: 0.3,
    foeFatigue: 0,
  },
  {
    hero: 'ro_caesar',
    nation: 'rome',
    name: 'Veni, Vidi, Vici',
    help: 'Squads nearby march 25 percent faster and shrug off some hits, like the swift war at Zela.',
    cooldown: 90,
    duration: 15,
    radius: 30,
    speed: 1.25,
    spare: 0.2,
    foeFatigue: 0,
  },
];

/** Tuning of the expansion nations' own cries (sim/heroes/cries.ts). Seconds, meters. */
export const CRY = {
  /** Pachacuti: what rolling costs his Rolling Stones on the flat (HIGHLAND.drag without him). */
  stoneDrag: 2.2,
  /** Jayavarman: share of the squad's full health it gets back. */
  heal: 0.25,
  /** Theodora: how far out of her circle a squad may step before it loses her. */
  slack: 5,
  /** Olga: buildings set on fire, how hard (0 to 1), and the birds' flight: time to rise, then speed (m/s). */
  birds: 3,
  fire: 0.9,
  rise: 0.8,
  birdSpeed: 16,
  /** Cyrus: most men the enemy squad has left, and the most of its full strength. */
  men: 4,
  left: 0.5,
  /** Wu Zetian: a squad with less than this left to train is left alone. */
  train: 1,
} as const;

type OwnCry = Pick<HeroAbilityDef, 'help' | 'cooldown' | 'duration' | 'radius'> & { counter: string; spare?: number };
const ownCries: Readonly<Record<ExpansionId, OwnCry>> = {
  inca: {
    help: 'Flat ground counts as high ground for his foot nearby: they hit harder and take less. Rolling Stones need no slope.',
    counter: 'Stay out of reach until it ends, or fight from a hill of your own.',
    cooldown: 90, duration: 15, radius: 18,
  },
  mexica: {
    help: 'Each enemy squad of soldiers that falls near him pays one prestige.',
    counter: 'Pull weak squads back before they fall.',
    cooldown: 90, duration: 15, radius: 35,
  },
  mongols: {
    help: 'Fresh horses: every rider nearby is rested and can use Feigned Retreat again now.',
    counter: 'Do not chase, the second time either. Spears that stand still stop the charge.',
    cooldown: 90, duration: 0, radius: 40,
  },
  haudenosaunee: {
    help: 'Nobody nearby strikes, friend or enemy. Walk a beaten army out.',
    counter: 'Shoot from outside the circle, or wait: it is short.',
    cooldown: 120, duration: 6, radius: 30,
  },
  khmer: {
    help: 'Squads nearby get a quarter of their health back at once, in the middle of a fight.',
    counter: 'Finish hurt squads before he comes, or draw them away from him.',
    cooldown: 120, duration: 0, radius: 16,
  },
  byzantines: {
    help: 'Squads nearby take half damage, but they cannot retreat. A squad that walks out of the circle loses it.',
    counter: 'Step back and wait. They cannot follow and stay safe.',
    cooldown: 120, duration: 15, radius: 25, spare: 0.5,
  },
  kievan_rus: {
    help: 'Birds with burning threads set the three nearest enemy buildings on fire. Walls do not burn.',
    counter: 'Builders and farmers put the fire out. Stone burns slowly.',
    cooldown: 120, duration: 0, radius: 70,
  },
  chinese: {
    help: 'The squad in training at your nearest Barracks is ready now.',
    counter: 'Burn the Barracks: she needs a squad in training there.',
    cooldown: 60, duration: 0, radius: 0,
  },
  persians: {
    help: 'An enemy squad nearby with four men or fewer, at half strength or less, joins you. Not heroes, generals or siege.',
    counter: 'Send small, beaten squads home before he comes near.',
    cooldown: 60, duration: 0, radius: 30,
  },
};

export const HERO_ABILITIES: readonly HeroAbilityDef[] = [
  ...coreAbilities,
  ...EXPANSION_IDS.map((n) => ({ speed: 1, spare: 0, foeFatigue: 0, ...ownCries[n], nation: n, hero: HERO_OF[n], name: HORIZON[n].cry })),
];

const byHero = new Map(HERO_ABILITIES.map((a) => [a.hero, a]));

/** The war cry of a hero unit type id, or undefined. */
export const heroAbilityOf = (typeId: string): HeroAbilityDef | undefined => byHero.get(typeId);

/**
 * Elite squads with a shrug-off chance of their own (the best chance that applies wins): the Knights
 * Templar's discipline.
 */
export const ELITE_SPARE: Readonly<Record<string, number>> = { en_templar: 0.15 };

/**
 * Hidden squads (Iga Shinobi): enemies see them only within `spot` m of one of their squads or
 * buildings, or for `hold` s after they fought (engaged or shot at). Hidden squads are also left out
 * of enemy auto targeting. Rechecked every `every` s.
 */
export const STEALTH = {
  units: new Set<string>(['jp_iga_shinobi', 'ha_elite']) as ReadonlySet<string>,
  spot: 18,
  hold: 6,
  every: 0.25,
};
