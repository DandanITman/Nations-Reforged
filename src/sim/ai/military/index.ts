// The AI's military and strategy (docs/TECH.md sections 25.1, 25.3, 25.5, 25.6). Each think:
// perception (what its player sees and remembers: perception.ts), a census of its own forces
// (forces.ts), the Strategist writing the blackboard (strategist.ts, composition.ts), the General
// running its armies (armies.ts, waves.ts, detachments.ts), its scouts (scouting.ts) and its messages
// (messages.ts). It acts only through world.issue, within its share of the difficulty's command cap
// (budget.ts), and only on what its player can see. Deterministic: the AI's own seeded Rng only.

import type { DifficultyDef, PersonalityDef } from '../../../data/ai';
import type { NationId } from '../../../data/nations';
import type { Rng } from '../../../core/rng';
import type { Command, SimEvent } from '../../types';
import type { World } from '../../World';
import { atPeace } from '../../peace';
import type { AiBlackboard } from '../blackboard';
import { ArmyManager } from './armies';
import { CommandBudget } from './budget';
import type { Mil } from './ctx';
import { Forces } from './forces';
import { useHeroes } from './heroes';
import { ringLastBell } from './lastBell';
import { useSignature } from './signature';
import { useThieves } from './thieves';
import { Messenger } from './messages';
import { Perception } from './perception';
import { Scouting } from './scouting';
import { Strategist } from './strategist';
import { COMMAND_BURST, COMMAND_BURST_S, COMMAND_SHARE } from './tuning';

export type { KnownCity, Sighting, ThreatPoint } from './perception';

export class AiMilitary implements Mil {
  readonly me: number;
  readonly nation: NationId;
  readonly budget: CommandBudget;
  readonly seen: Perception;
  readonly forces: Forces;
  readonly strat: Strategist;
  readonly armies: ArmyManager;
  readonly scouting: Scouting;
  readonly messages: Messenger;
  /** Thinks so far (tests, debug). */
  thinks = 0;

  private seq: number;
  private readonly onEvent = (e: SimEvent): void => {
    this.seen.onEvent(e);
    this.messages.onEvent(e);
  };

  constructor(
    readonly world: World,
    player: number,
    readonly personality: PersonalityDef,
    readonly difficulty: DifficultyDef,
    readonly rng: Rng,
    readonly board: AiBlackboard,
  ) {
    this.me = player;
    this.nation = world.players[player]?.nation ?? personality.nation;
    this.budget = new CommandBudget(difficulty.commandsPerMinute, COMMAND_BURST_S, COMMAND_BURST);
    this.seen = new Perception(this);
    this.forces = new Forces(this);
    this.strat = new Strategist(this);
    this.messages = new Messenger(this);
    this.armies = new ArmyManager(this, this.strat, this.messages);
    this.scouting = new Scouting(this);
    // Events from before this AI was made (a loaded save) are not its business.
    this.seq = world.events.lastSeq;
  }

  /** One think (every difficulty.think seconds). */
  think(dt: number): void {
    this.thinks++;
    this.budget.refill(dt, COMMAND_SHARE[this.board.phase]);
    this.seq = this.world.events.forEachSince(this.seq, this.onEvent);
    this.forces.update();
    // Without a city (a sandbox, or the very end) there is nothing to plan for.
    if (this.forces.capital !== null) {
      this.seen.update();
      this.strat.update(this.armies);
      this.armies.update();
      if (!atPeace(this.world)) useHeroes(this);
      // Play-test round 10b: the signature building's power (signature.ts).
      useSignature(this);
      ringLastBell(this);
      useThieves(this);
      this.scouting.update();
    }
    this.messages.flush();
  }

  /** After its defeat the AI plans nothing; its last message still goes out when the gap allows. */
  farewell(): void {
    this.seq = this.world.events.forEachSince(this.seq, this.onEvent);
    this.messages.flush();
  }

  issue(cmd: Command, reserve = 0): boolean {
    if (!this.budget.take(reserve)) return false;
    this.world.issue(cmd);
    return true;
  }

  slips(): boolean {
    return this.difficulty.slip > 0 && this.rng.chance(this.difficulty.slip);
  }
}
