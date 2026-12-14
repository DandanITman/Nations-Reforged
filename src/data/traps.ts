// Traps and active defenses (GDD section 8.8). Traps are hidden from enemies until they fire, have a few
// charges, and cost resources and time to re-arm. Generals, siege and heroes are immune to instant kills.

import type { NationId } from './nations';
import type { Cost } from './resources';

export type TrapTrigger =
  /** Fires when enemies step on it. */
  | 'step'
  /** Part of a gate: fires on enemies at the gate (hot oil, murder holes, drawbridge drop). */
  | 'gate'
  /** Part of a tower: fires on enemies at the wall foot below it (stone drops, rock rolls). */
  | 'tower';

export interface TrapDef {
  id: string;
  name: string;
  /** null = every nation can build it (GDD 8.8 "Shared" column). */
  nation: NationId | null;
  /** Earliest age 1 to 8. */
  age: number;
  trigger: TrapTrigger;
  /** Area it hits (m). */
  radius: number;
  /** Chance per soldier in the area to die outright (GDD: a chance, never a sure kill). */
  killChance: number;
  /** Chance to wound instead. */
  woundChance: number;
  charges: number;
  /** Seconds between firings while charged. */
  cooldown: number;
  cost: Cost;
  rearmCost: Cost;
}

const t = (o: TrapDef): TrapDef => o;

export const TRAPS: readonly TrapDef[] = [
  // Shared.
  t({ id: 'spike_pit', name: 'Spike Pit', nation: null, age: 1, trigger: 'step', radius: 2.5, killChance: 0.35, woundChance: 0.3, charges: 2, cooldown: 1, cost: { timber: 30 }, rearmCost: { timber: 15 } }),
  t({ id: 'caltrops', name: 'Caltrops', nation: null, age: 2, trigger: 'step', radius: 4, killChance: 0.05, woundChance: 0.45, charges: 3, cooldown: 1, cost: { metal: 20 }, rearmCost: { metal: 10 } }),
  t({ id: 'fire_pots', name: 'Fire Pots', nation: null, age: 2, trigger: 'tower', radius: 4, killChance: 0.2, woundChance: 0.3, charges: 3, cooldown: 15, cost: { timber: 40, wealth: 20 }, rearmCost: { wealth: 20 } }),
  t({ id: 'hot_oil', name: 'Hot Oil', nation: null, age: 3, trigger: 'gate', radius: 4, killChance: 0.4, woundChance: 0.3, charges: 3, cooldown: 20, cost: { wealth: 60, timber: 30 }, rearmCost: { wealth: 30 } }),
  t({ id: 'murder_holes', name: 'Murder Holes', nation: null, age: 3, trigger: 'gate', radius: 3, killChance: 0.25, woundChance: 0.25, charges: 6, cooldown: 8, cost: { stone: 60 }, rearmCost: { stone: 10 } }),
  t({ id: 'grapeshot', name: 'Grapeshot Cannon', nation: null, age: 4, trigger: 'gate', radius: 8, killChance: 0.3, woundChance: 0.3, charges: 4, cooldown: 25, cost: { metal: 80, wealth: 40 }, rearmCost: { metal: 30 } }),
  t({ id: 'chevaux', name: 'Chevaux-de-frise', nation: null, age: 5, trigger: 'step', radius: 3, killChance: 0.25, woundChance: 0.3, charges: 3, cooldown: 1, cost: { timber: 50, metal: 20 }, rearmCost: { timber: 20 } }),
  t({ id: 'barbed_wire', name: 'Barbed Wire', nation: null, age: 6, trigger: 'step', radius: 5, killChance: 0.05, woundChance: 0.35, charges: 6, cooldown: 1, cost: { metal: 40 }, rearmCost: { metal: 15 } }),
  t({ id: 'tripwire_mine', name: 'Tripwire Mine', nation: null, age: 6, trigger: 'step', radius: 4, killChance: 0.45, woundChance: 0.3, charges: 1, cooldown: 1, cost: { metal: 50, oil: 10 }, rearmCost: { metal: 30 } }),
  t({ id: 'minefield', name: 'Minefield', nation: null, age: 7, trigger: 'step', radius: 6, killChance: 0.4, woundChance: 0.3, charges: 3, cooldown: 2, cost: { metal: 90, oil: 30 }, rearmCost: { metal: 40 } }),
  t({ id: 'drone_mine', name: 'Drone Mines', nation: null, age: 8, trigger: 'step', radius: 7, killChance: 0.45, woundChance: 0.3, charges: 3, cooldown: 3, cost: { metal: 120, oil: 40 }, rearmCost: { metal: 50 } }),

  // Japan.
  t({ id: 'bamboo_stakes', name: 'Bamboo Stake Pit', nation: 'japan', age: 1, trigger: 'step', radius: 3, killChance: 0.4, woundChance: 0.3, charges: 2, cooldown: 1, cost: { timber: 30 }, rearmCost: { timber: 15 } }),
  t({ id: 'rock_drop', name: 'Rock Drop', nation: 'japan', age: 2, trigger: 'tower', radius: 4, killChance: 0.35, woundChance: 0.3, charges: 3, cooldown: 12, cost: { stone: 40 }, rearmCost: { stone: 20 } }),
  t({ id: 'hand_cannon_loopholes', name: 'Hand-Cannon Loopholes', nation: 'japan', age: 4, trigger: 'tower', radius: 6, killChance: 0.3, woundChance: 0.3, charges: 5, cooldown: 12, cost: { metal: 60, wealth: 30 }, rearmCost: { metal: 20 } }),
  t({ id: 'ishi_otoshi', name: 'Ishi-otoshi Stone Drops', nation: 'japan', age: 3, trigger: 'tower', radius: 4, killChance: 0.4, woundChance: 0.3, charges: 4, cooldown: 10, cost: { stone: 70 }, rearmCost: { stone: 25 } }),

  // Egypt.
  t({ id: 'sand_pit', name: 'Sand Pit', nation: 'egypt', age: 1, trigger: 'step', radius: 3.5, killChance: 0.3, woundChance: 0.35, charges: 2, cooldown: 1, cost: { timber: 20, stone: 10 }, rearmCost: { timber: 10 } }),
  t({ id: 'tunnel_collapse', name: 'Collapsing Tunnel', nation: 'egypt', age: 2, trigger: 'step', radius: 5, killChance: 0.45, woundChance: 0.2, charges: 1, cooldown: 1, cost: { timber: 60, stone: 30 }, rearmCost: { timber: 40 } }),
  t({ id: 'powder_kegs', name: 'Powder Kegs in the Sand', nation: 'egypt', age: 4, trigger: 'step', radius: 6, killChance: 0.45, woundChance: 0.3, charges: 1, cooldown: 1, cost: { metal: 30, wealth: 30 }, rearmCost: { metal: 25 } }),
  t({ id: 'scorpion_nest', name: 'Scorpion Bolt Nest', nation: 'egypt', age: 3, trigger: 'tower', radius: 3, killChance: 0.35, woundChance: 0.3, charges: 6, cooldown: 8, cost: { timber: 60, metal: 20 }, rearmCost: { timber: 15 } }),

  // England.
  t({ id: 'rolling_logs', name: 'Rolling Logs', nation: 'england', age: 1, trigger: 'tower', radius: 4, killChance: 0.3, woundChance: 0.35, charges: 2, cooldown: 15, cost: { timber: 50 }, rearmCost: { timber: 25 } }),
  t({ id: 'drawbridge_drop', name: 'Drawbridge Drop', nation: 'england', age: 3, trigger: 'gate', radius: 5, killChance: 0.45, woundChance: 0.2, charges: 1, cooldown: 1, cost: { timber: 80, metal: 20 }, rearmCost: { timber: 50 } }),
  t({ id: 'fougasse', name: 'Fougasse', nation: 'england', age: 4, trigger: 'step', radius: 7, killChance: 0.45, woundChance: 0.3, charges: 1, cooldown: 1, cost: { metal: 40, wealth: 30 }, rearmCost: { metal: 30 } }),

  // Rome (play-test round 8): Caesar's works at Alesia, then the Byzantine siphon of Greek fire.
  t({ id: 'lilia', name: 'Lilia', nation: 'rome', age: 1, trigger: 'step', radius: 3, killChance: 0.4, woundChance: 0.3, charges: 2, cooldown: 1, cost: { timber: 30 }, rearmCost: { timber: 15 } }),
  t({ id: 'stimuli', name: 'Stimuli', nation: 'rome', age: 2, trigger: 'step', radius: 4, killChance: 0.1, woundChance: 0.45, charges: 3, cooldown: 1, cost: { timber: 10, metal: 20 }, rearmCost: { metal: 10 } }),
  t({ id: 'greek_fire', name: 'Greek Fire Siphon', nation: 'rome', age: 3, trigger: 'tower', radius: 5, killChance: 0.45, woundChance: 0.3, charges: 3, cooldown: 18, cost: { wealth: 60, metal: 20 }, rearmCost: { wealth: 30 } }),
  t({ id: 'ericius', name: 'Ericius', nation: 'rome', age: 4, trigger: 'gate', radius: 4, killChance: 0.35, woundChance: 0.3, charges: 2, cooldown: 10, cost: { timber: 60, metal: 30 }, rearmCost: { timber: 30 } }),
];

const byId = new Map(TRAPS.map((x) => [x.id, x]));
export const getTrap = (id: string): TrapDef | undefined => byId.get(id);

/** Traps a nation may build at an age (shared plus its own). */
export const trapsFor = (nation: NationId, age: number): TrapDef[] =>
  TRAPS.filter((x) => (x.nation === null || x.nation === nation) && x.age <= age);

/** Seconds a new or re-armed trap takes to arm (TECH 23.3). */
export const TRAP_ARM_TIME = 20;
/** Enemy scouts (and engineers, milestone 5) reveal hidden traps within this distance (m). */
export const TRAP_REVEAL_RADIUS = 15;
/** Most traps per city by city level 1 to 5. */
export const TRAP_LIMIT: readonly number[] = [0, 6, 8, 10, 12, 14];
