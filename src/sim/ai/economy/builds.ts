// The AI's build order (docs/TECH.md section 25.4): every think it lists what it wants built, most
// wanted first (the opening: farms, a woodcutter camp, the Library, mines on the start deposits, a
// Barracks once the Classical age is on its way, then a Stable and Siege Works; growth: more farms as
// levels open slots, markets with 2 cities, a University from the Medieval age, temples, new cities,
// wonders by personality; a Market for the first age-up or rare merchants right after the first
// woodcutter camp and mine, and border forts that take explored sites just
// outside its land), and places at most one of them. A want it cannot pay for holds its price
// back (savings) when the shortfall comes in soon, so lesser spending waits for it. It also tops up the
// builders of a new Town Hall (outside its land the governor sends nobody), keeps crews on its wall
// rings and its wonder (the governor sends only idle citizens, and a full population has none), sends
// builders to sites nobody came to and cancels them when still nobody can, and rebuilds razed
// foundations once the enemy is gone. Houses (play-test round 6) go up one at a time near the population cap.
// Play-test round 13 (Rise of Nations borders): while it wants another city it builds a Temple early (it
// pushes the border, so more sites come within founding reach), and when no site is in reach it puts a
// border fort toward the best one just past it (StepReach).

import { planBuilding } from '../../../data/ai';
import { BUILDINGS, FARMS_PER_LEVEL, type BuildingTypeId } from '../../../data/buildings';
import type { Cost } from '../../../data/resources';
import { SIGNATURES } from '../../../data/signatures';
import { TECHS } from '../../../data/techs';
import { getWonder, WONDERS } from '../../../data/wonders';
import { rebuildOffer } from '../../capture';
import { localService } from '../../../data/legacy';
import { inDanger } from '../../cities/sides';
import { checkPlacement, hostile, houseLimit, mineDepositAt, nationBuildingProblem, wonderProblem } from '../../cities';
import { squareManaged } from '../../cities/placement';
import { squareSite } from '../../cities/squareBuild';
import { cityfortOrder, cityfortSite, urbanCost } from '../../cities/urban';
import { basePriceOf, builderCapFor, countJobs, hallCost } from '../../economy';
import type { Building, Squad } from '../../types';
import { aliveCount } from '../../units/formation';
import type { EconCtx } from './ctx';
import type { Rares } from './rares';
import type { Builder, Spot } from './spots';
import {
  BUILDERS_BIG,
  BUILDERS_HALL,
  BUILDERS_SMALL,
  CREW_LOOK,
  EXPAND_TEMPLE_AGE,
  EXPAND_TEMPLE_PRIO,
  HALL_BUILDERS,
  HALL_HELP,
  MARKET_FOR_RARES,
  MARKET_FOR_RARES_EARLY,
  PLAN_PRIO,
  RARE_FORT_AGE,
  RARE_FORT_PRIO,
  RARE_FORTS,
  REBUILD_CLEAR,
  REBUILD_GAP,
  SECOND_KIND_MINE,
  SIEGE_PRIO,
  SIEGE_PRIO_LATE,
  SITE_HELP,
  STEP_FORT_PRIO,
  STEP_FORTS,
  STUCK_SITE,
  WALL_CREW,
  WALL_CREW_URGENT,
  WONDER_BUILDERS,
  WONDER_RICH,
} from './tuning';
import { MERCHANT_TRAINERS, TI, type CityView } from './view';

/** Markets train merchants (by the building data). */
const MARKET_TRAINS_MERCHANTS = MERCHANT_TRAINERS.includes('market');

type WantKind = 'build' | 'farm' | 'hall';

interface Want {
  kind: WantKind;
  type: BuildingTypeId;
  cv: CityView | null;
  prio: number;
  /** Wonder id, or null. */
  variant: string | null;
  /** Map deposit index for a mine, or -1. */
  dep: number;
  /** Rare site (map.rares index) a Market for merchants goes next to, or -1. */
  site: number;
  /** May hold its price back as savings while it cannot be paid. */
  hold: boolean;
}

const WANTS_MAX = 48;
/** Want.site of a border fort that steps toward a city site (not a rare site). */
const STEP_SITE = -2;
/** Holding savings for a want only pays when its shortfall comes in within this many seconds. */
const HOLD_WAIT = 120;
/** Seconds before a city whose farm slots were all blocked is looked at again. */
const FIELD_LOOK = 30;
/** Woodcutter camps per city, and the free timber under which another is wanted while the camps are full. */
const WOOD_MAX = 3;
const TIMBER_SHORT = 250;
/** Free stone or metal under which another mine of that kind is wanted (while its mines are full). */
const MINE_MORE = 300;
/**
 * Houses (play-test round 6): one at a time while the free population is HOUSE_ROOM or less; HOUSE_FULL
 * when there is no room at all (training waits), HOUSE_NEAR before that.
 */
const HOUSE_ROOM = 8;
const HOUSE_FULL = 86;
const HOUSE_NEAR = 70;

/** Seconds until the stock covers `cost` at the current gather rates (Infinity when a missing resource has no income). */
export function waitFor(ctx: EconCtx, cost: Cost): number {
  const ps = ctx.ps;
  const res = ctx.bank.res;
  let wait = 0;
  for (const r in cost) {
    const c = cost[r as keyof Cost];
    if (c === undefined || c <= 0) continue;
    const short = c + ctx.bank.keep[r as keyof Cost] - res[r as keyof Cost];
    if (short <= 0) continue;
    const perS = ps.rates[r as keyof Cost] / 60;
    if (!(perS > 0.01)) return Infinity;
    wait = Math.max(wait, short / perS);
  }
  return wait;
}

export class BuildPlanner {
  private readonly wants: Want[] = [];
  private n = 0;
  /** Map deposit index: 1 when a mine stands on it (this think). */
  private mined = new Uint8Array(0);
  /** The player's mines on stone and on metal (this think). */
  private readonly ownMines = { stone: 0, metal: 0 };
  /** Own sites by building id: the sim time they were placed. */
  private readonly placedAt = new Map<number, number>();
  /** Town Hall sites: when builders were last sent. */
  private readonly helpedAt = new Map<number, number>();
  /** Own sites found at the first think (a loaded game) are tracked too. */
  private adopted = false;
  /** Sim time of the last placement. */
  private lastPlaced = -Infinity;
  /** Cities whose free farm slots were all blocked: when to look again. */
  private readonly fieldsAt = new Map<number, number>();
  /** Cities: when Rebuild was last pressed. */
  private readonly rebuiltAt = new Map<number, number>();
  /** Sim time of the next look at the wall and wonder crews. */
  private crewAt = 0;
  /** Finished border forts at the last think: a new one moves the land, so city sites are scanned again. */
  private fortsDone = -1;
  /** Own land cells at the last think (-1 before the first): more land (a Temple, an age) brings new city sites in. */
  private land = -1;

  constructor(
    private readonly builder: Builder,
    private readonly rares: Rares,
  ) {
    for (let i = 0; i < WANTS_MAX; i++) this.wants.push({ kind: 'build', type: 'farm', cv: null, prio: 0, variant: null, dep: -1, site: -1, hold: false });
  }

  /** A site of the player was placed (from the event log). */
  notePlaced(building: number, time: number): void {
    this.placedAt.set(building, time);
  }

  /** One think: place at most one wanted building, hold savings for the top ones. */
  run(ctx: EconCtx): void {
    this.collect(ctx);
    this.sort();
    const bank = ctx.bank;
    // Lower levels play slower: a least gap between placements (savings are still held meanwhile).
    const paced = ctx.time - this.lastPlaced < ctx.buildGap;
    let wished = 0;
    for (let i = 0; i < this.n; i++) {
      if (!ctx.canIssue) return;
      const w = this.wants[i]!;
      const cost = costOf(ctx, w);
      if (localService(ctx.world.players[ctx.player]!.nation, w.type)) {
        // Opened at its host building (nations/traditions.ts): keep the price of the first Market, Barracks
        // and Stable for it.
        if ((w.type === 'market' || w.type === 'barracks' || w.type === 'stable') && ctx.view.placed[TI[w.type]] === 0 && bank.holds < ctx.holdsMax) {
          bank.hold(cost);
          if (!bank.has(cost)) bank.wishFor(cost);
        }
        continue;
      }
      const spot = w.kind === 'farm' ? null : this.spotFor(ctx, w);
      // The first camp's spot is still looked for, or was refused at the last check: keep its price, or a
      // Library takes the last timber and nothing can ever be built again.
      const firstCamp = w.type === 'woodcutter' && ctx.view.placed[TI.woodcutter] === 0;
      if (w.kind !== 'farm' && spot === null) {
        if (firstCamp) bank.hold(cost);
        continue;
      }
      // Play-test round 16: a new city may dip into savings that are far off anyway. A wall ring the
      // military asked for held 1700 stone back for good, so the England AI found a city site and never
      // placed its Town Hall (Desert seed 43, Open Plains seed 44).
      // Saving for Gunpowder cannot block the very first source of Knowledge.
      // Nor the first Stable and Siege Works, nor the Khmer Temple whose courtyards host their Barracks and
      // University; what a plan is built round never waits.
      const placed = ctx.view.placed;
      const first =
        w.type === 'temple'
          ? localService(ctx.view.nation, 'barracks') && (placed[TI.barracks] === 0 || (ctx.ps.age >= 3 && placed[TI.university] === 0))
          : placed[TI[w.type]] === 0 && (w.type === 'university' || w.type === 'stable' || w.type === 'siege_works');
      const through = (w.kind === 'hall' || first) && bank.has(cost) && (w.prio === PLAN_PRIO || waitFor(ctx, cost) > HOLD_WAIT);
      if (!through && !bank.fits(cost)) {
        if (wished < ctx.holdsMax) {
          bank.wishFor(cost);
          wished++;
        }
        if (w.hold && bank.holds < ctx.holdsMax) {
          if (waitFor(ctx, cost) < HOLD_WAIT) bank.hold(cost);
          else bank.holdScarce(cost);
        }
        continue;
      }
      if (paced) continue;
      // A mistake: nothing is placed this think (difficulty.slip). Never the next want instead: it may
      // take the last timber the first Woodcutter waits for.
      if (ctx.slip()) return;
      if (this.place(ctx, w, spot)) {
        bank.take(cost);
        this.lastPlaced = ctx.time;
        ctx.changed = true;
        return;
      }
      if (firstCamp) bank.hold(cost);
    }
  }

  /** Builders for new Town Halls, wall rings and the wonder, stuck sites, razed foundations. */
  upkeep(ctx: EconCtx): void {
    this.helpHalls(ctx);
    this.crew(ctx);
    this.dropStuck(ctx);
    this.rebuild(ctx);
  }

  // ---- What to build ----

  private add(kind: WantKind, type: BuildingTypeId, cv: CityView | null, prio: number, hold: boolean, variant: string | null = null, dep = -1, site = -1): void {
    if (this.n >= WANTS_MAX) return;
    const w = this.wants[this.n++]!;
    w.kind = kind;
    w.type = type;
    w.cv = cv;
    w.prio = prio;
    w.hold = hold;
    w.variant = variant;
    w.dep = dep;
    w.site = site;
  }

  private collect(ctx: EconCtx): void {
    this.n = 0;
    const view = ctx.view;
    const cap = view.capital;
    if (cap === null) return;
    const ps = ctx.ps;
    const age = ps.age;
    const style = ctx.personality.style;
    const phase = ctx.board.phase;
    const barracks = view.placed[TI.barracks]!;
    const barracksDone = view.done[TI.barracks]! > 0;
    const war = phase === 'attack' || phase === 'defend';
    // Every early building waits on timber: more camps while it is short and the camps are full.
    const timberShort = ctx.bank.res.timber - ctx.bank.keep.timber < TIMBER_SHORT;
    this.markMines(ctx);
    // Houses: one site at a time, in the first city with room, while the population nears its cap.
    const room = ps.popCap - ps.pop;
    let house = room <= HOUSE_ROOM && view.placed[TI.house] === view.done[TI.house];
    // A new city (TECH 25.4): up to the city limit and the personality's extra cities.
    const cities = view.count + view.hallSites.length;
    const want = Math.min(ps.cityLimit, 1 + ctx.personality.extraCities);
    // Raiders found it once they can train; the others as soon as the Classical age is in.
    const expand = age >= 2 && (barracks > 0 || style !== 'raider') && cities < want;
    // Round 13: a Temple pushes the border while cities are still to be founded (a Town Hall site counts as not yet).
    const growing = age >= EXPAND_TEMPLE_AGE && view.count < want;
    for (let i = 0; i < view.count; i++) {
      const cv = view.cities[i]!;
      const isCap = cv === cap;
      // Specialist districts start at the same host a player would select.
      const nation = ctx.world.players[ctx.player]!.nation;
      if (nation === 'khmer' && !cv.has('temple') && cv.has('woodcutter')) this.add('build','temple',cv,82,true);
      if ((nation === 'byzantines' || nation === 'chinese' || nation === 'haudenosaunee') &&
          !cv.has('house') && cv.has('woodcutter')) this.add('build','house',cv,78,true);
      const hall = cv.hall;
      if (hall === null || hall.state !== 'done' || cv.city.bell) continue;
      if (cv.freeSlots > 0 && this.fieldFree(ctx, cv)) {
        const farms = cv.has('farm');
        if (isCap) this.add('farm', 'farm', cv, farms < 2 ? 96 : farms < 4 ? 74 : 63, true);
        else this.add('farm', 'farm', cv, farms < 2 ? 68 : 55, true);
      }
      const wood = cv.has('woodcutter');
      if (wood === 0) this.add('build', 'woodcutter', cv, isCap ? 92 : 70, true);
      // Above the first mines: every early building waits on timber, stone and metal far less.
      else if (wood < WOOD_MAX && timberShort && view.roomFor('timber') === 0) this.add('build', 'woodcutter', cv, isCap ? 82 : 56, true);
      if (cv.has('library') === 0 && (isCap || age >= 2)) this.add('build', 'library', cv, isCap ? 88 : 44, true);
      this.addMines(ctx, cv, isCap);
      if (isCap) {
        const due = ctx.barracksDue;
        if ((age >= 2 || view.aging || due) && barracks === 0) this.add('build', 'barracks', cv, due ? 97 : style === 'raider' ? 80 : 76, true);
        if (age >= 2 && barracks > 0 && !view.simpleRoster) {
          const plan = planBuilding(ctx.personality);
          const engines = style === 'legion' || (ctx.personality.lines.siege ?? 1) > 1;
          if (view.placed[TI.stable] === 0) this.add('build', 'stable', cv, plan === 'stable' ? PLAN_PRIO : style === 'raider' ? 74 : 60, true);
          if (view.placed[TI.siege_works] === 0) this.add('build', 'siege_works', cv, engines ? SIEGE_PRIO : SIEGE_PRIO_LATE, true);
        }
        // Play-test round 10b: the Forge (gear tiers for the whole nation) once the army has a home. Early
        // when the nation has a tech of its own there (round 17: learn.ts buys those first).
        if (age >= 2 && barracksDone && view.placed[TI.forge] === 0) {
          const own = TECHS.some((t) => t.at === 'forge' && t.nation === nation && t.minAge <= age);
          this.add('build', 'forge', cv, own ? 77 : style === 'raider' || style === 'legion' ? 56 : 48, true);
        }
        if (age >= 3 && cv.has('university') === 0) this.add('build', 'university', cv, 79, true);
        // Play-test round 10b: the nation's signature building (one per player) once the Medieval age is in.
        const sig = SIGNATURES[ctx.world.players[ctx.player]!.nation].id;
        if (age >= 3 && barracksDone && nationBuildingProblem(ctx.world, ctx.player, sig) === '') this.add('build', sig, cv, 57, true);
        // Leave a second queue for infantry once the only siege trainer is busy.
        const reserveQueue = view.simpleRoster && age >= 2 && view.trainers.some(b => b.type === 'barracks' && (b.repeat || b.queue.length));
        if (barracksDone && barracks < 2 && (war || reserveQueue) && ctx.bank.total > 1500) this.add('build', 'barracks', cv, 34, false);
      }
      if (isCap && wood > 0 && cv.has('market') === 0 && (ctx.needsOpeningWealth || (MARKET_TRAINS_MERCHANTS && this.rares.wantTrainer))) {
        // With no local rare site, sales at the first Market can still fund the Classical age.
        const mined = this.ownMines.stone + this.ownMines.metal > 0;
        const site = this.rares.nearestFree(ctx.world.map, hall.x, hall.z);
        this.add('build', 'market', cv, mined ? MARKET_FOR_RARES : MARKET_FOR_RARES_EARLY, true, null, -1, site);
      } else if (view.count >= 2 && cv.has('market') === 0 && (isCap || style === 'trader')) {
        this.add('build', 'market', cv, isCap ? (style === 'trader' ? 84 : 66) : 62, true);
      }
      if (cv.has('temple') === 0) {
        if (ctx.personality.relics && !isCap) this.add('build', 'temple', cv, 64, true);
        // Round 13: a Temple pushes the border out, so more city sites come within founding reach.
        else if (isCap && growing) this.add('build', 'temple', cv, EXPAND_TEMPLE_PRIO, true);
        else if (age >= 3 || (ctx.personality.relics && age >= 2)) this.add('build', 'temple', cv, isCap ? 34 : 30, false);
      }
      if (house && cv.has('house') < houseLimit(cv.city) && !this.builder.ringResting(cv, 'house', null)) {
        this.add('build', 'house', cv, room <= 0 ? HOUSE_FULL : HOUSE_NEAR, true);
        house = false;
      }
    }
    const forts = view.placed[TI.border_fort]!;
    const fortsDone = view.done[TI.border_fort]!;
    const land = ctx.world.territory.landOf(ctx.player);
    if (fortsDone !== this.fortsDone || land > this.land) {
      // A border fort finished or fell, or the border grew (Temple, University, Wonder, age, research): the
      // land moved, so city sites are scanned again rather than after SITE_RESCAN.
      if (this.fortsDone >= 0 && this.land >= 0) this.builder.sites.reset();
      this.fortsDone = fortsDone;
    }
    this.land = land;
    if (expand && view.hallSites.length === 0) {
      this.add('hall', 'town_hall', null, style === 'trader' ? 70 : 60, true);
      // No site within founding reach: a border fort steps the land toward the best one past it.
      if (forts === fortsDone && forts < RARE_FORTS + STEP_FORTS && this.builder.sites.stepTarget() !== null) {
        this.add('build', 'border_fort', cap, STEP_FORT_PRIO, true, null, -1, STEP_SITE);
      }
    }
    // Land toward explored rare sites just outside it: a border fort pushes territory (once merchants can be trained).
    if (age >= RARE_FORT_AGE && this.rares.reachable > 0 && view.merchantTrainersPlaced > 0 && forts < RARE_FORTS && forts === view.done[TI.border_fort]!) {
      this.add('build', 'border_fort', cap, RARE_FORT_PRIO, true);
    }
    if (ctx.personality.wonders) this.addWonders(ctx);
  }

  /**
   * True when one of the city's free unlocked farm slots can take a farm now (what Auto Farms will
   * use). A city with none is not asked again for FIELD_LOOK seconds.
   */
  private fieldFree(ctx: EconCtx, cv: CityView): boolean {
    const id = cv.city.id;
    if (ctx.time < (this.fieldsAt.get(id) ?? -Infinity)) return false;
    const c = cv.city;
    if (c.fortLayout === 'squareFort') return typeof squareSite(ctx.world, ctx.player, c.id, 'farm') !== 'string';
    const open = Math.min(c.farmSlots.length, FARMS_PER_LEVEL[Math.max(1, Math.min(5, c.level))] ?? 0);
    for (let k = 0; k < open; k++) {
      const s = c.farmSlots[k]!;
      if (s.building !== -1 && ctx.world.getBuilding(s.building) !== undefined) continue;
      if (checkPlacement(ctx.world, ctx.player, 'farm', s.x, s.z, s.rot).ok) return true;
    }
    this.fieldsAt.set(id, ctx.time + FIELD_LOOK);
    return false;
  }

  /** Mines on the free deposits in a city's land (gold first: it is the steady wealth). */
  private addMines(ctx: EconCtx, cv: CityView, isCap: boolean): void {
    const deps = ctx.world.map.deposits;
    const territory = ctx.world.territory;
    // The woodcutter camp goes first: timber is what every early building waits for.
    if (isCap && cv.has('woodcutter') === 0 && ctx.ps.age < 2) return;
    const bank = ctx.bank;
    for (let k = 0; k < deps.length; k++) {
      const d = deps[k]!;
      if (d.kind === 'oil' || this.mined[k] === 1) continue;
      if (territory.cityAt(d.x, d.z) !== cv.city.id) continue;
      if (d.kind === 'gold') {
        this.add('build', 'mine', cv, 90, true, null, k);
        continue;
      }
      // The first mine of each kind (the start deposits); more only while that stone or metal runs short
      // and its mines are full.
      const r = d.kind;
      let prio: number;
      // The other kind's first mine goes after the Barracks (and the Market for merchants): timber is
      // short in the opening, and the start's stone and metal last a while.
      const first = this.ownMines.stone + this.ownMines.metal === 0;
      if (this.ownMines[r] === 0) prio = isCap ? (first ? 80 : SECOND_KIND_MINE) : 62;
      else if (bank.res[r] - bank.keep[r] < MINE_MORE && ctx.view.roomFor(r) === 0) prio = isCap ? 66 : 58;
      else continue;
      this.add('build', 'mine', cv, prio, isCap, null, k);
    }
  }

  /** Egypt builds wonders: its era wonders when rich, the Great Wonder when Wonder victory is on. */
  private addWonders(ctx: EconCtx): void {
    const view = ctx.view;
    if (view.placed[TI.wonder]! > view.done[TI.wonder]!) return;
    const world = ctx.world;
    const nation = world.players[ctx.player]!.nation;
    const age = ctx.ps.age;
    const calm = ctx.board.phase === 'boom' || ctx.board.phase === 'build';
    for (let i = 0; i < WONDERS.length; i++) {
      const w = WONDERS[i]!;
      if (w.nation !== nation || w.minAge > age) continue;
      const great = w.era === 0;
      if (great ? !world.rules.wonderVictory : !calm || !ctx.bank.has(w.cost, WONDER_RICH)) continue;
      if (wonderProblem(world, ctx.player, w.id) !== '') continue;
      // In the capital (the safest city); in the next city whose land has room when the capital has none.
      let at: CityView | null = null;
      for (let k = 0; k < view.count && at === null; k++) {
        const cv = view.cities[k]!;
        if (cv.hall !== null && cv.hall.state === 'done' && !this.builder.ringResting(cv, 'wonder', w.id)) at = cv;
      }
      if (at !== null) this.add('build', 'wonder', at, great ? 70 : 36, great, w.id);
    }
  }

  /** Which deposits already carry a mine (own, or others' the player has seen). */
  private markMines(ctx: EconCtx): void {
    const map = ctx.world.map;
    const deps = map.deposits;
    if (this.mined.length !== deps.length) this.mined = new Uint8Array(deps.length);
    this.mined.fill(0);
    this.ownMines.stone = 0;
    this.ownMines.metal = 0;
    const list = ctx.world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'mine' || b.state === 'razed') continue;
      // Others' mines are known only once seen (a deposit with an unseen mine is found out by checkPlacement).
      if (b.owner !== ctx.player && !ctx.world.vision.buildingSeen(ctx.player, b)) continue;
      const d = mineDepositAt(map, b.x, b.z);
      if (d === null) continue;
      for (let k = 0; k < deps.length; k++) if (deps[k] === d) this.mined[k] = 1;
      if (b.owner === ctx.player && (d.kind === 'stone' || d.kind === 'metal')) this.ownMines[d.kind]++;
    }
  }

  /** Most wanted first (insertion sort: no allocation). */
  private sort(): void {
    const a = this.wants;
    for (let i = 1; i < this.n; i++) {
      const w = a[i]!;
      let j = i - 1;
      while (j >= 0 && a[j]!.prio < w.prio) {
        a[j + 1] = a[j]!;
        j--;
      }
      a[j + 1] = w;
    }
  }

  // ---- Placing ----

  private spotFor(ctx: EconCtx, w: Want): Spot | null {
    const b = this.builder;
    if (w.kind === 'hall') return b.hall(ctx);
    if (w.type === 'border_fort') return w.site === STEP_SITE ? b.stepFort(ctx) : b.rareFort(ctx, this.rares);
    const cv = w.cv!;
    if ((cv.city.fortLayout === 'squareFort' && squareManaged(w.type)) || cityfortOrder(ctx.world, ctx.player, w.type)) {
      const spot = squareSite(ctx.world, ctx.player, cv.city.id, w.type);
      return typeof spot === 'string' ? null : spot;
    }
    if (w.type === 'woodcutter') return b.forest(ctx, cv);
    if (w.type === 'mine') return b.mine(ctx, cv, ctx.world.map.deposits[w.dep]!, w.dep);
    // A Market for merchants goes next to the site they will work, when there is room there.
    if (w.site >= 0 && !b.nearResting(w.site, w.type)) return b.nearSite(ctx, cv, w.type, w.site);
    return b.ring(ctx, cv, w.type, w.variant);
  }

  private place(ctx: EconCtx, w: Want, spot: Spot | null): boolean {
    const p = ctx.player;
    if (w.kind === 'farm') return ctx.issue({ kind: 'autoFarms', player: p, city: w.cv!.city.id });
    if (spot === null) return false;
    if (w.cv && ((w.cv.city.fortLayout === 'squareFort' && squareManaged(w.type)) || cityfortOrder(ctx.world, p, w.type))) {
      return ctx.issue({ kind: 'build', player: p, squadIds: [], building: w.type, autoCity: w.cv.city.id, x: spot.x, z: spot.z, rot: spot.rot });
    }
    if (!this.builder.confirm(ctx, w.type, spot, w.variant)) return false;
    const crew = w.kind === 'hall' ? BUILDERS_HALL : BUILDINGS[w.type].buildTime >= 70 || w.type === 'wonder' ? BUILDERS_BIG : BUILDERS_SMALL;
    const squadIds = pickCitizens(ctx, spot.x, spot.z, crew, null);
    const cmd =
      w.variant !== null
        ? { kind: 'build' as const, player: p, squadIds, building: w.type, x: spot.x, z: spot.z, rot: spot.rot, variant: w.variant }
        : { kind: 'build' as const, player: p, squadIds, building: w.type, x: spot.x, z: spot.z, rot: spot.rot };
    if (!ctx.issue(cmd)) return false;
    this.builder.drop(spot);
    if (w.kind === 'hall') this.builder.sites.reset();
    return true;
  }

  // ---- Upkeep ----

  /** A new Town Hall stands outside the player's land: send it builders now and then (the governor will not). */
  private helpHalls(ctx: EconCtx): void {
    const sites = ctx.view.hallSites;
    for (let i = 0; i < sites.length; i++) {
      const b = sites[i]!;
      const have = countJobs(ctx.world, b, 'build');
      if (have >= HALL_BUILDERS || inDanger(ctx.world, ctx.player, b.x, b.z)) continue;
      const last = this.helpedAt.get(b.id) ?? -Infinity;
      if (ctx.time - last < HALL_HELP || !ctx.canIssue) continue;
      const squadIds = pickCitizens(ctx, b.x, b.z, HALL_BUILDERS + 1 - have, b);
      if (squadIds.length === 0) continue;
      if (ctx.issue({ kind: 'work', player: ctx.player, squadIds, building: b.id })) this.helpedAt.set(b.id, ctx.time);
    }
  }

  /**
   * Keep a crew on the unfinished wall rings (towers first, then gates, then walls, as the governor
   * orders them) and on the wonder. Builders come from idle citizens, then from gatherers of anything
   * but food; when a piece is done the governor sends them on to the next site.
   */
  private crew(ctx: EconCtx): void {
    // Builders in reach of an enemy army drop the job. Under a bell they shelter by themselves.
    const { world: w, player } = ctx;
    ctx.sendHome(ctx.view.citizenSquads.filter((sq) => {
      if (sq.job?.kind !== 'build' || !ctx.usable(sq) || sq.garrison >= 0) return false;
      const b = w.getBuilding(sq.job.building);
      return b !== undefined && !w.getCity(b.city)?.bell && inDanger(w, player, b.x, b.z);
    }));
    const view = ctx.view;
    if (view.pieceSites === 0 && view.wonderSites === 0) return;
    if (ctx.time < this.crewAt || !ctx.canIssue) return;
    this.crewAt = ctx.time + CREW_LOOK;
    const world = ctx.world;
    const list = world.buildings;
    let ring = 0;
    let piece: Building | null = null;
    let pieceScore = Infinity;
    let pieceRoom = 0;
    let wonder: Building | null = null;
    let wonderHave = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner !== ctx.player || b.state !== 'site' || cityfortSite(b)) continue;
      const isPiece = b.fort !== null;
      if (!isPiece && b.type !== 'wonder') continue;
      // Not while its city shelters from a raid.
      const cv = view.cityOf(b.city);
      if (cv === null || cv.city.bell) continue;
      const jobs = countJobs(world, b, 'build');
      if (!isPiece) {
        wonder = b;
        wonderHave = jobs;
        continue;
      }
      ring += jobs;
      const room = builderCapFor(b) - jobs;
      if (room <= 0 || inDanger(world, ctx.player, b.x, b.z)) continue;
      const hall = cv.hall;
      const d = hall === null ? 0 : Math.hypot(b.x - hall.x, b.z - hall.z);
      const score = (b.type === 'tower' ? 0 : b.type === 'gate' ? 1e6 : 2e6) + d;
      if (score < pieceScore) {
        pieceScore = score;
        piece = b;
        pieceRoom = room;
      }
    }
    const board = ctx.board;
    const want = board.threat !== null || board.fortify.length > 0 ? WALL_CREW_URGENT : WALL_CREW;
    if (piece !== null && ring < want && this.sendBuilders(ctx, piece, Math.min(pieceRoom, want - ring))) return;
    if (wonder !== null) {
      const crew = Math.min(builderCapFor(wonder), WONDER_BUILDERS);
      if (wonderHave < crew) this.sendBuilders(ctx, wonder, crew - wonderHave);
    }
  }

  /** Send up to `n` citizens to build `b` (one `work` order). True when ordered. */
  private sendBuilders(ctx: EconCtx, b: Building, n: number): boolean {
    if (n <= 0 || !ctx.canIssue || inDanger(ctx.world, ctx.player, b.x, b.z)) return false;
    const squadIds = pickCitizens(ctx, b.x, b.z, n, null);
    if (squadIds.length === 0) return false;
    return ctx.issue({ kind: 'work', player: ctx.player, squadIds, building: b.id });
  }

  /**
   * Own sites nobody started or works on: builders are sent after SITE_HELP (no idle citizen came), and
   * a site still untouched after STUCK_SITE is cancelled (full refund); its search has moved on.
   */
  private dropStuck(ctx: EconCtx): void {
    const world = ctx.world;
    if (!this.adopted) {
      // After a load the AI starts fresh: sites it finds count from now.
      this.adopted = true;
      for (const b of world.buildings) {
        if (b.owner === ctx.player && b.state === 'site' && b.fort === null && !this.placedAt.has(b.id)) this.placedAt.set(b.id, ctx.time);
      }
    }
    // Not while a bell rings: the builders are sheltering.
    for (let i = 0; i < ctx.view.count; i++) if (ctx.view.cities[i]!.city.bell) return;
    for (const [id, at] of this.placedAt) {
      const b = world.getBuilding(id);
      if (b === undefined || b.state !== 'site' || b.owner !== ctx.player || cityfortSite(b)) {
        this.placedAt.delete(id);
        this.helpedAt.delete(id);
        continue;
      }
      // Builders on their way (a far Town Hall) or sheltering from a raid keep the site.
      const age = ctx.time - at;
      if (b.progress > 0 || age < SITE_HELP || b.fort !== null || countJobs(world, b, 'build') > 0) continue;
      if (!ctx.canIssue) return;
      if (age < STUCK_SITE) {
        if (ctx.time - (this.helpedAt.get(id) ?? -Infinity) < SITE_HELP) continue;
        this.helpedAt.set(id, ctx.time);
        if (this.sendBuilders(ctx, b, BUILDERS_SMALL)) return;
        continue;
      }
      if (ctx.issue({ kind: 'cancelSite', player: ctx.player, building: id })) {
        ctx.changed = true;
        this.placedAt.delete(id);
        this.helpedAt.delete(id);
        if (b.type === 'town_hall') this.builder.sites.reset();
      }
      return;
    }
  }

  /** Rebuild razed foundations of a city once no enemy is near (one Rebuild order, half price). */
  private rebuild(ctx: EconCtx): void {
    const view = ctx.view;
    for (let i = 0; i < view.count; i++) {
      const cv = view.cities[i]!;
      if (cv.razed === 0 || cv.city.bell || !ctx.canIssue) continue;
      const id = cv.city.id;
      if (ctx.time - (this.rebuiltAt.get(id) ?? -Infinity) < REBUILD_GAP) continue;
      if (ctx.stormed(cv) || enemyNear(ctx, cv.city.x, cv.city.z, REBUILD_CLEAR) > 0) continue;
      this.rebuiltAt.set(id, ctx.time);
      const offer = rebuildOffer(ctx.world, id);
      if (offer === null || offer.problem !== null || !ctx.bank.fits(offer.cost)) continue;
      // Each reopened site comes back as a buildingPlaced event: the spending log counts it there.
      if (ctx.issue({ kind: 'rebuild', player: ctx.player, city: id })) {
        ctx.bank.take(offer.cost);
        ctx.changed = true;
        return;
      }
    }
  }
}

/** Price of a want (the first new Town Hall skips its wealth). */
function costOf(ctx: EconCtx, w: Want): Cost {
  if (w.variant !== null) return getWonder(w.variant)?.cost ?? {};
  if (w.type === 'town_hall') return hallCost(ctx.world, ctx.player);
  return urbanCost(ctx.world, ctx.player, w.type);
}

/** Price of a placed building (spending log). */
export function placedCost(b: Building): Cost {
  return basePriceOf(b);
}

/**
 * Up to `n` own citizens for a job at (x, z), nearest first: idle ones, then those gathering anything
 * but food (farms feed the army and the next age). Builders of `skip` and sheltered citizens are left alone.
 */
export function pickCitizens(ctx: EconCtx, x: number, z: number, n: number, skip: Building | null): number[] {
  const out: number[] = [];
  const list = ctx.view.citizenSquads;
  const world = ctx.world;
  for (let pass = 0; pass < 2 && out.length < n; pass++) {
    while (out.length < n) {
      let best: Squad | null = null;
      let bestD = Infinity;
      for (let i = 0; i < list.length; i++) {
        const sq = list[i]!;
        if (!ctx.usable(sq) || sq.garrison >= 0 || out.includes(sq.id)) continue;
        const job = sq.job;
        if (pass === 0 && job !== null) continue;
        if (pass === 1) {
          if (job === null || job.kind !== 'gather') continue;
          const b = world.getBuilding(job.building);
          if (b === undefined || b.resource === 'food' || b === skip) continue;
        }
        const d = (sq.anchor.x - x) ** 2 + (sq.anchor.z - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = sq;
        }
      }
      if (best === null) break;
      out.push(best.id);
    }
  }
  return out;
}

/** Soldiers of visible hostile military squads within `r` of (x, z) (only what the player sees). */
export function enemyNear(ctx: EconCtx, x: number, z: number, r: number): number {
  const world = ctx.world;
  const p = ctx.player;
  const r2 = r * r;
  let n = 0;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.destroyed || sq.owner === p || sq.type.role !== 'military' || sq.garrison >= 0) continue;
    const dx = sq.anchor.x - x;
    const dz = sq.anchor.z - z;
    if (dx * dx + dz * dz > r2 || !hostile(world, p, sq.owner) || !world.vision.squadVisible(p, sq)) continue;
    n += aliveCount(sq);
  }
  return n;
}

/** Soldiers of own military squads within `r` of (x, z). */
export function ownNear(ctx: EconCtx, x: number, z: number, r: number): number {
  const squads = ctx.world.squads;
  const r2 = r * r;
  let n = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.destroyed || sq.owner !== ctx.player || sq.type.role !== 'military') continue;
    const dx = sq.anchor.x - x;
    const dz = sq.anchor.z - z;
    if (dx * dx + dz * dz > r2) continue;
    n += aliveCount(sq);
  }
  return n;
}
