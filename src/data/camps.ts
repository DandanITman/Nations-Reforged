// Siege camps (play-test round 5): a general pitches one with the Siege Camp skill (data/armies
// GENERAL_SKILLS.siegeCamp). Own squads resting in it heal like in a city (a little slower), shake
// off fatigue faster and stay in supply. The camp is a 'siege_camp' building (data/buildings:
// size, integrity, pitch time); sim/camps runs it.

import type { Cost } from './resources';

export const SIEGE_CAMP = {
  /** Paid when the general pitches it. */
  cost: { food: 100, timber: 50 } as Cost,
  /** Own squads whose anchor is within this of the camp's centre rest in it (m). */
  radius: 30,
  /** No hostile military squad and no hostile tower, fort or Town Hall this close to the general (m). */
  clear: 40,
  /** The general took no hit for this long (s). */
  quiet: 5,
  /** Room kept from other buildings' footprints (m). */
  room: 3,
  /** The camp packs up when its general is further than this from it (m). */
  leash: 60,
  /** Healing and refill speed against a city (cityHeal.ts). */
  heal: 0.75,
  /** Extra fatigue off each resting soldier per second, on top of normal rest (combat FATIGUE_REST 0.04). */
  rest: 0.04,
  /** A burned camp's ashes stay this long before it leaves the world (s). */
  ashTime: 4,
  /** Sight of a pitched camp (m), a little short of a fort's. */
  sight: 60,
};

/** AI use (sim/ai/military/camp.ts): a wave's general pitches a camp near its target, out of tower reach. */
export const AI_CAMP = {
  /** Only this close to the target city's centre (m). */
  near: 220,
  /** At least this far from every known enemy tower, Town Hall and the city's centre (m). */
  towerClear: 110,
  /** Looked at once this often (s). */
  every: 5,
};
