// The AI's economy (docs/TECH.md sections 25.4 and 31): build orders, citizens and the governor, farms,
// markets and caravans, merchants on rare sites, research and ages, more cities, walls and traps, the
// town bell, wonders and relic priests by personality. It thinks every difficulty.think seconds, reads
// the shared blackboard (the military writes the phase, its share of spending, the threat, the cities to
// fortify and the units it wants) and acts only through world.issue, within its share of
// difficulty.commandsPerMinute. It reads its own state in full and other players only through
// world.vision. Expert's bonuses are the sim's (gathering and age costs); this adds none. The parts
// live beside this file:
//   ctx.ts      what a think shares: the view, the bank, the command budget, slips
//   view.ts     the player's own state, read once per think
//   budget.ts   command bucket, bank with savings, the military's share of spending
//   builds.ts   the build order, new city halls, stuck sites, rebuilds
//   spots.ts    placement searches (ring, forest, deposits), sites.ts new city sites, reach.ts border
//               forts that take rare sites
//   rares.ts    rare sites it knows, merchants trained and sent to them
//   people.ts   citizens, military training, extras, upgrades, caravans, scholars
//   workers.ts  the governor's shares: more gatherers on what is short
//   learn.ts    ages and research
//   defense.ts  Fortify (on sim/forts estimates), wall upgrades, traps, the town bell
//   errands.ts  relic priests, idle scouts to seen ruins
//   camps.ts    the Mongol camp on the move: worn pastures, a much stronger army
//   opening.ts  its nation's start: the Mongol wagon, the Qullqa, the first shop
//   market.ts   sells for the first age-up, plus ongoing trade on Normal and up

import type { DifficultyDef, PersonalityDef } from '../../../data/ai';
import type { Rng } from '../../../core/rng';
import type { SimEvent } from '../../types';
import type { World } from '../../World';
import type { AiBlackboard } from '../blackboard';
import { costValue } from './budget';
import { BuildPlanner, placedCost } from './builds';
import { Camps } from './camps';
import { EconCtx } from './ctx';
import { Defense } from './defense';
import { Errands } from './errands';
import { Learning } from './learn';
import { Trading } from './market';
import { Opening } from './opening';
import { People } from './people';
import { Rares } from './rares';
import { Builder } from './spots';
import { Workers } from './workers';

export class AiEconomy {
  private readonly ctx: EconCtx;
  private readonly builder = new Builder();
  /** Rare sites and merchants (tests read it). */
  readonly rares = new Rares();
  private readonly builds: BuildPlanner;
  private readonly people = new People();
  private readonly learning = new Learning();
  private readonly defense = new Defense();
  private readonly errands = new Errands();
  private readonly workers = new Workers();
  private readonly opening = new Opening();
  private readonly camps = new Camps();
  /** Market buys and sells (tests read it). */
  readonly trading = new Trading();
  /** Newest event seq handled. */
  private lastSeq: number;
  /** Orders the sim refused this player since the start (tests and debugging). */
  refusals = 0;
  /** Commands issued since the start. */
  commands = 0;

  constructor(world: World, player: number, personality: PersonalityDef, difficulty: DifficultyDef, rng: Rng, board: AiBlackboard) {
    this.ctx = new EconCtx(world, player, personality, difficulty, rng, board);
    this.builds = new BuildPlanner(this.builder, this.rares);
    // Events from before this AI existed (a save replay) are not its business.
    this.lastSeq = world.events.lastSeq;
  }

  /** One think (every difficulty.think seconds). */
  think(dt: number): void {
    const ctx = this.ctx;
    ctx.begin(dt);
    this.builder.begin(ctx);
    this.readEvents();
    this.opening.run(ctx);
    const view = ctx.view;
    if (view.count === 0 && view.hallSites.length === 0) return;
    this.rares.read(ctx);
    // Urgent first, then savings for the next age, then spending in order of worth.
    this.defense.bell(ctx);
    this.people.muster(ctx);
    this.learning.ownTech(ctx);
    this.learning.ages(ctx);
    // A ring the military asks for saves up before the build order spends.
    this.defense.save(ctx);
    // Merchants are cheap and the steady wealth (ages, cities and caravans wait on it): before more
    // citizens, whose repeat leaves a merchant's price alone.
    this.rares.run(ctx);
    this.people.citizens(ctx);
    this.people.caravans(ctx);
    this.people.reserve(ctx);
    if (!this.camps.run(ctx, this.builder)) this.builds.run(ctx);
    this.builds.upkeep(ctx);
    this.defense.walls(ctx);
    this.people.military(ctx);
    this.people.extras(ctx);
    this.people.upgrades(ctx);
    this.people.scholars(ctx);
    this.learning.techs(ctx);
    this.people.districts(ctx);
    this.defense.traps(ctx);
    this.errands.run(ctx);
    // Savings and wishes are all known now: the Market may cover a shortfall.
    this.trading.run(ctx);
    // Last: the governor's shares follow what this think found short.
    this.workers.run(ctx);
    this.commands += ctx.issued;
  }

  private readEvents(): void {
    this.lastSeq = this.ctx.world.events.forEachSince(this.lastSeq, this.onEvent);
  }

  private readonly onEvent = (e: SimEvent): void => {
    const ctx = this.ctx;
    const world = ctx.world;
    const p = ctx.player;
    switch (e.kind) {
      case 'unitTrained': {
        if (e.owner !== p) return;
        const sq = world.getSquad(e.squad);
        if (sq === undefined) return;
        const v = costValue(sq.type.cost);
        if (sq.type.role === 'military') ctx.spend.mil += v;
        else ctx.spend.econ += v;
        return;
      }
      case 'buildingPlaced': {
        if (e.owner !== p) return;
        const b = world.getBuilding(e.building);
        if (b === undefined) return;
        ctx.spend.econ += costValue(placedCost(b));
        this.builds.notePlaced(b.id, world.time);
        return;
      }
      case 'wound':
      case 'death': {
        if (e.cause === 'attrition') return;
        const sq = world.squadOfSoldier(e.soldier);
        if (sq === undefined || sq.owner !== p || sq.type.role !== 'citizen') return;
        const so = world.soldier(e.soldier);
        if (so !== undefined) this.defense.noteHit(ctx, so.pos.x, so.pos.z);
        return;
      }
      case 'cityFounded':
        if (e.owner === p) this.builder.sites.reset();
        return;
      case 'cityCaptured':
        if (e.from === p || e.to === p) {
          this.builder.forgetCity(e.city);
          this.builder.sites.reset();
        }
        return;
      case 'refused':
        if (e.owner === p) this.refusals++;
        return;
      default:
        return;
    }
  };
}
