// Out of supply (play-test round 10b): what Squad.supplyCut, set once a second by economy/attrition.ts,
// takes off a squad's fight. Melee skill (melee.ts), ranged hit chance (ranged.ts, artillery.ts and the
// UI label) and fatigue gain (condition.ts). Plain reads, no allocation: they run per blow and per tick.

import type { Squad } from '../types';
import { NO_SUPPLY_ACCURACY, NO_SUPPLY_FATIGUE, NO_SUPPLY_SKILL } from '../economy/tuning';

/** Melee skill points the squad loses out of supply. */
export const supplySkill = (sq: Squad): number => NO_SUPPLY_SKILL * sq.supplyCut;

/** Ranged hit chance multiplier out of supply (1 when supplied). */
export const supplyAim = (sq: Squad): number => 1 - NO_SUPPLY_ACCURACY * sq.supplyCut;

/** Fatigue gain multiplier out of supply (1 when supplied). */
export const supplyTire = (sq: Squad): number => 1 + NO_SUPPLY_FATIGUE * sq.supplyCut;
