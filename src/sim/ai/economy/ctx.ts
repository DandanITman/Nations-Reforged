// What every part of the AI economy shares during a think (docs/TECH.md section 25.4): the world, its
// player, the plan on the blackboard, the view of its own state, the bank and the command budget.

import type { DifficultyDef, PersonalityDef } from '../../../data/ai';
import type { Rng } from '../../../core/rng';
import type { PlayerState, Command, Squad } from '../../types';
import type { World } from '../../World';
import type { AiBlackboard } from '../blackboard';
import { Bank, CommandBudget, SpendTracker } from './budget';
import { AGE_MARGIN, BUILD_GAP, CITIZEN_SCALE, CITIZEN_SHARE, ECON_COMMAND_SHARE, HOLDS_MAX, LEAN_CITIZENS, REBALANCE_EVERY } from './tuning';
import { EconView } from './view';

export class EconCtx {
  readonly view: EconView;
  readonly bank = new Bank();
  readonly spend = new SpendTracker();
  readonly budget: CommandBudget;
  /** Planning depth (TECH 25.2): savings held at once, seconds between gatherer moves (0 never). */
  readonly holdsMax: number;
  readonly rebalanceEvery: number;
  /** Pace (TECH 25.2): least seconds between two building placements. */
  readonly buildGap: number;
  /** Planning (TECH 25.2): the bank must hold this much over an age's price before aging up. */
  readonly ageMargin: number;
  private readonly citizenScale: number;
  /** Commands issued this think (tests and debugging). */
  issued = 0;
  /**
   * True once this think ordered a building placed, cancelled or rebuilt: the city's Fortify plan
   * changes when the order applies, so no ring is ordered in the same think.
   */
  changed = false;
  /** A merchant for a free rare site waits on its price this think: citizens' repeat leaves it alone. */
  merchantWaits = false;
  /** The first age-up is available but short of wealth, with the player's actual cost modifiers. */
  needsOpeningWealth = false;

  constructor(
    readonly world: World,
    readonly player: number,
    readonly personality: PersonalityDef,
    readonly difficulty: DifficultyDef,
    readonly rng: Rng,
    readonly board: AiBlackboard,
  ) {
    this.view = new EconView(world.players[player]!.nation);
    this.budget = new CommandBudget(difficulty.commandsPerMinute);
    this.holdsMax = HOLDS_MAX[difficulty.id] ?? 2;
    this.rebalanceEvery = REBALANCE_EVERY[difficulty.id] ?? 12;
    this.buildGap = BUILD_GAP[difficulty.id] ?? 5;
    this.ageMargin = AGE_MARGIN[difficulty.id] ?? 1;
    this.citizenScale = CITIZEN_SCALE[difficulty.id] ?? 1;
  }

  get ps(): PlayerState {
    return this.world.player(this.player);
  }

  get time(): number {
    return this.world.time;
  }

  /** Start a think: refill the command budget, read the own state, load the bank. */
  begin(dt: number): void {
    this.budget.refill(dt, ECON_COMMAND_SHARE[this.board.phase] ?? 0.5);
    this.spend.fade(dt);
    this.view.refresh(this.world, this.player);
    this.bank.load(this.ps);
    this.issued = 0;
    this.changed = false;
    this.merchantWaits = false;
    this.needsOpeningWealth = false;
  }

  /** True while the command budget has room for another command. */
  get canIssue(): boolean {
    return this.budget.ready;
  }

  /** Issue a command when the budget allows (the same commands the UI sends). False when it does not. */
  issue(cmd: Command): boolean {
    if (!this.budget.ready) return false;
    this.budget.spend();
    this.issued++;
    this.world.issue(cmd);
    return true;
  }

  /** A planned step slips this think (a mistake, difficulty.slip). */
  slip(): boolean {
    const p = this.difficulty.slip;
    return p > 0 && this.rng.chance(p);
  }

  /** Citizens wanted as a share of the population cap (TECH 25.4: 40 to 60 percent, more in boom phases; fewer at Easy). */
  citizenShare(): number {
    const base = (CITIZEN_SHARE[this.board.phase] ?? 0.5) * this.citizenScale;
    return this.personality.style === 'raider' ? base - LEAN_CITIZENS : base;
  }

  /** True when the squad is the player's, alive and not retreating. */
  usable(sq: Squad | undefined): sq is Squad {
    return sq !== undefined && !sq.destroyed && sq.owner === this.player && !sq.retreating;
  }
}
