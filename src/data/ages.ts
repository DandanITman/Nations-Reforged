// The 8 ages (GDD section 4). The first two age-ups are cheap and quick; later ones cost more (GDD 13.2).

import type { Cost } from './resources';

export interface AgeDef {
  /** 1 Ancient to 8 Information. */
  age: number;
  name: string;
  /** Art era 1 to 4 (GDD 4): buildings change look by era. */
  era: number;
  /** Price and research time (s) to reach this age from the one before. Age 1 has none. */
  cost: Cost;
  time: number;
  /** Free resources granted on arrival (GDD 13.2: age-up gives a burst). */
  bonus: Cost;
  /** Play-test round 13: metres this age adds to the territory radius of every city (ages past the first). */
  borderBonus?: number;
}

export const AGES: readonly AgeDef[] = [
  { age: 1, name: 'Ancient Age', era: 1, cost: {}, time: 0, bonus: {} },
  { age: 2, name: 'Classical Age', era: 1, cost: { food: 250, wealth: 100 }, time: 40, bonus: { food: 100, timber: 100 }, borderBonus: 5 },
  { age: 3, name: 'Medieval Age', era: 2, cost: { food: 400, timber: 200, wealth: 200 }, time: 55, bonus: { timber: 150, stone: 100 }, borderBonus: 5 },
  { age: 4, name: 'Gunpowder Age', era: 2, cost: { food: 700, timber: 400, wealth: 400, knowledge: 150 }, time: 70, bonus: { metal: 200, wealth: 150 }, borderBonus: 5 },
  { age: 5, name: 'Enlightenment Age', era: 3, cost: { food: 1000, timber: 600, wealth: 700, knowledge: 350 }, time: 85, bonus: { knowledge: 200, wealth: 200 }, borderBonus: 5 },
  { age: 6, name: 'Industrial Age', era: 3, cost: { food: 1400, timber: 800, metal: 600, wealth: 1000, knowledge: 600 }, time: 100, bonus: { metal: 300, oil: 150 }, borderBonus: 5 },
  { age: 7, name: 'Modern Age', era: 4, cost: { food: 1800, metal: 1000, wealth: 1400, knowledge: 900, oil: 400 }, time: 115, bonus: { oil: 300, metal: 300 }, borderBonus: 5 },
  { age: 8, name: 'Information Age', era: 4, cost: { food: 2200, metal: 1400, wealth: 1800, knowledge: 1300, oil: 700 }, time: 130, bonus: { knowledge: 500, wealth: 500 }, borderBonus: 5 },
];

export const ageDef = (age: number): AgeDef => AGES[Math.max(1, Math.min(8, age)) - 1]!;
export const eraOfAge = (age: number): number => ageDef(age).era;

/** Play-test round 13: territory radius every city gains from the ages reached up to `age` (m). */
export function ageBorderBonus(age: number): number {
  let m = 0;
  for (let i = 0; i < AGES.length && AGES[i]!.age <= age; i++) m += AGES[i]!.borderBonus ?? 0;
  return m;
}

/** The last age a player can reach for now (GDD 4): Enlightenment. Ages 6 to 8 are parked in Future. */
export const LAST_AGE = 5;
