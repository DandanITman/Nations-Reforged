// What an AI's parts share (docs/TECH.md section 25.1): the Strategist (in the military part) writes the
// plan; the economy part reads it to balance building, training and defenses. Plain data.

import type { Vec2 } from '../../core/math';

export type AiPhase = 'boom' | 'build' | 'attack' | 'defend' | 'regroup';

export interface AiBlackboard {
  phase: AiPhase;
  /** Share of spending the military wants now (0 to 1). */
  militaryShare: number;
  /** Where the AI's land is under attack now (from alerts it can see), or null. */
  threat: Vec2 | null;
  /** The enemy city the next wave goes for, or -1. */
  target: number;
  /** The economy should fortify these own cities next (city ids, most urgent first). */
  fortify: number[];
  /** Unit lines the military wants trained next (data/units UnitLine values), most wanted first. */
  wantLines: string[];
  /** Extra units wanted (unit type ids: generals, rams, engineers, priests, supply wagons). */
  wantUnits: string[];
}

export function newBlackboard(): AiBlackboard {
  return { phase: 'boom', militaryShare: 0.2, threat: null, target: -1, fortify: [], wantLines: [], wantUnits: [] };
}
