// What every part of the AI economy shares during a think (docs/TECH.md section 25.4): the world, its
// player, the plan on the blackboard, the view of its own state, the bank and the command budget.

import type { DifficultyDef, PersonalityDef } from '../../../data/ai';
import type { Cost } from '../../../data/resources';
import type { Rng } from '../../../core/rng';
import { inDanger } from '../../cities/sides';
import type { Building, PlayerState, Command, Squad } from '../../types';
import type { World } from '../../World';
import type { AiBlackboard } from '../blackboard';
import { Bank, CommandBudget, SpendTracker } from './budget';
import { AGE_MARGIN, BARE_AT, BARRACKS_AT, BUILD_GAP, CITIZEN_SCALE, CITIZEN_SHARE, ECON_COMMAND_SHARE, HOLDS_MAX, LEAN_CITIZENS, REBALANCE_EVERY, STORM_CALM, STORM_R } from './tuning';
import { EconView, TI, type CityView } from './view';

/** This near a Town Hall is home (m). */
const HOME_R = 25;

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
  /** Past BARE_AT with no squad that fights (Normal and up): the next one goes first. */
  bare = false;
  /** The price of the next age while it is saved for in full, else null. */
  ageCost: Cost | null = null;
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

  /** Normal and up: the first Barracks is overdue. It goes before all else, wall rings too. */
  get barracksDue(): boolean {
    return this.difficulty.id !== 'easy' && this.time >= BARRACKS_AT && this.view.placed[TI.barracks] === 0;
  }

  /** Start a think: refill the command budget, read the own state, load the bank. */
  begin(dt: number): void {
    this.budget.refill(dt, ECON_COMMAND_SHARE[this.board.phase] ?? 0.5);
    this.spend.fade(dt);
    this.view.refresh(this.world, this.player);
    this.bank.load(this.ps);
    this.ageCost = null;
    this.bare = this.difficulty.id !== 'easy' && this.time >= BARE_AT && this.view.fighters === 0;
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

  /** An enemy army is at the city, or it was hit lately: no new works there. */
  stormed(cv: CityView): boolean {
    const { x, z } = cv.city;
    return this.time - cv.hitAt < STORM_CALM || inDanger(this.world, this.player, x, z, x, z, STORM_R);
  }

  /** Send civilians to the nearest own Town Hall (one order per hall). */
  sendHome(squads: readonly Squad[]): void {
    const homes = new Map<Building, number[]>();
    for (const sq of squads) {
      let hall: Building | null = null;
      let best = Infinity;
      for (let i = 0; i < this.view.count; i++) {
        const h = this.view.cities[i]!.hall;
        const d = h === null ? Infinity : Math.hypot(h.x - sq.anchor.x, h.z - sq.anchor.z);
        if (d < best) {
          best = d;
          hall = h;
        }
      }
      // One already home with nothing to do stays.
      if (hall === null || (sq.job === null && (sq.order.kind === 'move' || best < HOME_R))) continue;
      const ids = homes.get(hall);
      if (ids === undefined) homes.set(hall, [sq.id]);
      else ids.push(sq.id);
    }
    for (const [hall, squadIds] of homes) {
      this.issue({ kind: 'move', squadIds, target: { x: hall.x, z: hall.z }, facing: null, frontage: null });
    }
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
