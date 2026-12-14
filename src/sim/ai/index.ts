// AI opponents (docs/TECH.md section 25): one AiPlayer per AI slot (not human, not neutral, with a
// difficulty: the lobby gives every AI one; sandboxes and scripted players without one get no AI),
// made on first use. Each thinks on its difficulty's schedule (players staggered): the military first
// (its Strategist writes the blackboard), then the economy (it reads it). Both act only through
// world.issue, like the human's UI; they split the difficulty's command cap by phase (the military's
// COMMAND_SHARE, the economy the rest). World.step calls stepAi after the objectives unless a save
// is being replayed. A defeated AI plans nothing more (its farewell message still goes out), and
// nobody plans once the match is decided. Each AI has its own seeded Rng (map seed and player id),
// never Math.random.

import { DIFFICULTY, PERSONALITY } from '../../data/ai';
import { hash32, Rng } from '../../core/rng';
import type { World } from '../World';
import { newBlackboard, type AiBlackboard } from './blackboard';
import { AiEconomy } from './economy';
import { AiMilitary } from './military';

export { COMMAND_SHARE as MILITARY_COMMAND_SHARE } from './military/tuning';

export class AiPlayer {
  readonly board: AiBlackboard = newBlackboard();
  readonly economy: AiEconomy;
  readonly military: AiMilitary;
  private timer: number;
  private readonly period: number;

  constructor(world: World, readonly player: number) {
    const info = world.players[player]!;
    const difficulty = DIFFICULTY[info.difficulty ?? 'normal'];
    const personality = PERSONALITY[info.nation];
    const rng = new Rng(hash32((world.map.seed ^ Math.imul(player + 1, 0x9e3779b1)) >>> 0));
    this.military = new AiMilitary(world, player, personality, difficulty, rng, this.board);
    this.economy = new AiEconomy(world, player, personality, difficulty, rng, this.board);
    this.period = difficulty.think;
    // Stagger the players over the first think period.
    this.timer = (player * 0.37) % this.period;
  }

  step(dt: number): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer += this.period;
    this.military.think(this.period);
    this.economy.think(this.period);
  }

  /** A defeated AI (or one whose match is over) only sends its last message. */
  stepIdle(dt: number): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer += this.period;
    this.military.farewell();
  }
}

const ais = new WeakMap<World, (AiPlayer | null)[]>();

/** True when the player slot is played by an AI: not human, not the neutral side, with a difficulty. */
function isAiSlot(world: World, player: number): boolean {
  const info = world.players[player];
  return info !== undefined && !info.isHuman && info.neutral !== true && info.difficulty !== undefined;
}

/** The AiPlayer of a player, or null for humans, the neutral side, players without a difficulty and defeated players. */
export function aiOf(world: World, player: number): AiPlayer | null {
  if (world.playerStates[player]?.defeated) return null;
  return made(world, player);
}

/** The AiPlayer of an AI slot, made on first use (also for a defeated player). */
function made(world: World, player: number): AiPlayer | null {
  let list = ais.get(world);
  if (list === undefined) {
    list = [];
    ais.set(world, list);
  }
  if (list[player] === undefined) list[player] = isAiSlot(world, player) ? new AiPlayer(world, player) : null;
  return list[player]!;
}

/** One sim tick of every AI. */
export function stepAi(world: World, dt: number): void {
  const over = world.outcome !== null;
  for (let p = 0; p < world.players.length; p++) {
    if (over || world.playerStates[p]?.defeated) {
      // Only AIs that played on say goodbye; a defeated slot never made gets no AI.
      ais.get(world)?.[p]?.stepIdle(dt);
      continue;
    }
    made(world, p)?.step(dt);
  }
}
