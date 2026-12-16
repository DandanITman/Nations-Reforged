// Heroes and elite squads (play-test round 4). A hero is one famous leader per nation (special 'hero'
// in data/units.ts): only one alive or queued per player, retrained after a wait once he falls. His
// aura steadies the own squads around him (they shrug off a share of the hits, like a retreat does),
// he himself shrugs off more, and his war cry (one button, on a cooldown) speeds and toughens the
// squads around him for a while. Heroes give no melee skill or aim, so they never stack with a
// general's aura: a squad's shrug-off chance is the best one that applies, never a sum.
// Times are real seconds, distances map meters.

import { horizonId } from './horizonUnits';
import { EXPANSION_IDS, HORIZON, fromKits, type NationId } from './nations';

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

/** A hero's war cry: one per nation, the same mechanics with its own numbers. */
export interface HeroAbilityDef {
  /** The hero unit type id. */
  hero: string;
  nation: NationId;
  name: string;
  help: string;
  cooldown: number;
  /** Seconds it lasts. */
  duration: number;
  /** Own squads (anchor) within this distance of the hero take it. */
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

export const HERO_ABILITIES = [...coreAbilities, ...EXPANSION_IDS.map(n => ({
  ...coreAbilities.find(a => a.nation === HORIZON[n].kit)!,
  nation: n, hero: HERO_OF[n], name: HORIZON[n].cry,
  help: HORIZON[n].kit === 'egypt'
    ? 'Nearby squads move faster and resist hits. Enemies nearby tire immediately.'
    : 'Nearby squads move faster and resist hits for 15 seconds.',
}))];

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
