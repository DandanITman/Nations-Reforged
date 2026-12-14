// What the parts of the AI's military share (docs/TECH.md section 25.1): the world, who the AI is, its
// personality and difficulty, its seeded Rng, the blackboard, the command budget and the parts
// themselves. AiMilitary implements it and hands itself to each part.

import type { Rng } from '../../../core/rng';
import type { DifficultyDef, PersonalityDef } from '../../../data/ai';
import type { NationId } from '../../../data/nations';
import type { Command } from '../../types';
import type { World } from '../../World';
import type { AiBlackboard } from '../blackboard';
import type { CommandBudget } from './budget';
import type { Forces } from './forces';
import type { Perception } from './perception';

export interface Mil {
  readonly world: World;
  /** The AI's player id. */
  readonly me: number;
  readonly nation: NationId;
  readonly personality: PersonalityDef;
  readonly difficulty: DifficultyDef;
  readonly rng: Rng;
  readonly board: AiBlackboard;
  readonly budget: CommandBudget;
  readonly seen: Perception;
  readonly forces: Forces;
  /**
   * Issue a command through world.issue when the budget allows (keeping `reserve` commands for more
   * urgent parts). Returns false, and issues nothing, when it does not.
   */
  issue(cmd: Command, reserve?: number): boolean;
  /** A planned step is skipped this time (the difficulty's slip chance). */
  slips(): boolean;
}

/** Distance on the ground plane. */
export const dist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
