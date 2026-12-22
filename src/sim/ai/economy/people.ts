// Who the AI trains (docs/TECH.md section 25.4): citizens on repeat at
// the capital (40 to 60 percent of the population, held to the work there is), the military's wanted
// lines on repeat at the training buildings within the military's share of spending, the extra units
// it asks for (generals, rams, engineers, priests, supply wagons), line upgrades, caravans for routes
// that have none, and scholars at each university. Before the Medieval age, repeat training leaves out
// units that cost wealth while the next age still waits for it (the military's rule for extras), as
// repeat would drain it unit by unit.

import { ageDef, LAST_AGE } from '../../../data/ages';
import { PLAN_LINE, planBuilding } from '../../../data/ai';
import { BUILDINGS } from '../../../data/buildings';
import { SCHOLAR } from '../../../data/scholars';
import type { Cost, Resource } from '../../../data/resources';
import type { UnitLine } from '../../../data/units';
import { trainingLines } from '../../../data/roster';
import { CHARTER_COST, CITY_TIERS, isImperial, isRus, tierCost } from '../../cities/urban';
import { improveProblem, SICH_COST, sichProblem } from '../../economy/urban';
import { lineUpgradeFor, lineUpgradeSite, scholarsOfBuilding, trainProblem, unitsAliveOrQueued } from '../../economy';
import type { Building } from '../../types';
import { costValue } from './budget';
import { waitFor } from './builds';
import type { EconCtx } from './ctx';
import {
  AGE_SQUADS,
  CITIZEN_FOOD_MARGIN,
  CITIZENS_EARLY,
  CITIZENS_MIN,
  EXTRA_QUEUE,
  MILITARY_FIRST,
  MILITARY_RESERVE,
  MILITARY_OVER,
  SPARE_CITIZENS,
  TOGGLE_GAP,
  TOP_WAIT,
  WALL_CREW,
  WONDER_BUILDERS,
} from './tuning';
import { roleOf, TI, unitDef as unitType } from './view';

/** Every military line, for upgrades of lines the military did not name. */
const LINES: readonly UnitLine[] = ['spear', 'shock', 'archers', 'gunpowder', 'lightCav', 'heavyCav', 'siege', 'artillery'];
/** Line upgrades: squads of the line in the field, and bank totals (spending value) for the first wish and for any line. */
const UPGRADE_SQUADS = 2;
const UPGRADE_FIRST = 1200;
const UPGRADE_RICH = 2500;
/** Wealth kept over the next age's price before repeat trains units that cost wealth (before the Medieval age). */
const AGE_WEALTH_MARGIN = 100;

export class People {
  /** Building id: sim time its repeat was last changed (no flapping). */
  private readonly toggled = new Map<number, number>();

  /** With no soldiers left, keep back the price of the next squad before ages, citizens and buildings spend. */
  muster(ctx: EconCtx): void {
    if (!ctx.bare) return;
    for (const b of ctx.view.trainers) {
      const typeId = this.lineFor(ctx, b, true);
      if (typeId === null) continue;
      const cost = unitType(typeId)!.cost;
      ctx.bank.hold(cost);
      if (!ctx.bank.has(cost)) ctx.bank.wishFor(cost);
      return;
    }
  }

  /** Citizens on repeat at the capital (or the first other Town Hall) while below the wanted count. */
  citizens(ctx: EconCtx): void {
    const view = ctx.view;
    // The capital's Town Hall, or the first other one standing.
    let hall: Building | null = null;
    for (let i = 0; i < view.count && hall === null; i++) {
      const h = view.cities[i]!.hall;
      if (h !== null && h.state === 'done') hall = h;
    }
    if (hall === null) return;
    const ps = ctx.ps;
    // Work there is: gather slots, builders for sites, and the crews of a wall ring and a wonder.
    const jobs = view.gatherSlots + SPARE_CITIZENS + 2 * view.sites + (view.pieceSites > 0 ? WALL_CREW : 0) + (view.wonderSites > 0 ? WONDER_BUILDERS : 0);
    const target = Math.max(CITIZENS_MIN, Math.min(Math.round(ps.popCap * ctx.citizenShare()), jobs));
    const have = view.citizens + view.queuedCitizens;
    const bank = ctx.bank;
    const early = view.citizens < CITIZENS_EARLY * Math.min(2, ps.age);
    const type = view.citizenType;
    const on = hall.repeat === type;
    // Start with food to spare beyond the savings; stop once training eats into them (no flapping
    // between). The first citizens ignore savings, but not a merchant waiting on its price.
    const food = bank.res.food - bank.keep.food;
    const fed = (early && !ctx.merchantWaits) || (on ? food >= 0 : food >= CITIZEN_FOOD_MARGIN);
    const want = have < target && fed && ps.pop < ps.popCap;
    if (want && !on) this.setRepeat(ctx, hall, type);
    else if (!want && on) this.setRepeat(ctx, hall, null);
  }

  /** Spend only unreserved surplus and at most one municipal order per think. */
  districts(ctx: EconCtx): void {
    const { world, player, bank } = ctx;
    if (!ctx.canIssue || ctx.board.phase === 'defend' || ctx.ps.age < 2) return;
    if (isRus(world, player)) {
      if (ctx.ps.age < 4 || !bank.fits(SICH_COST)) return;
      for (const b of ctx.view.trainers) {
        if (b.type !== 'stable' || sichProblem(world, player, b)) continue;
        if (ctx.issue({ kind: 'improveDistrict', player, building: b.id, sich: true })) bank.take(SICH_COST);
        return;
      }
      return;
    }
    if (!isImperial(world, player)) return;
    const charters = ['commercial', 'military', 'academic', 'housing', 'production'] as const;
    for (let i = 0; i < ctx.view.count; i++) {
      const hall = ctx.view.cities[i]!.hall;
      const charter = charters[i % charters.length]!;
      if (!hall || !bank.fits(CHARTER_COST) || improveProblem(world, player, hall, charter)) continue;
      if (ctx.issue({ kind: 'improveDistrict', player, building: hall.id, charter })) bank.take(CHARTER_COST);
      return;
    }
    for (const b of world.buildings) {
      if (b.owner !== player || !CITY_TIERS[b.type] || b.floor === 2) continue;
      const price = tierCost(b);
      if (!bank.fits(price) || improveProblem(world, player, b)) continue;
      if (ctx.issue({ kind: 'improveDistrict', player, building: b.id })) bank.take(price);
      return;
    }
  }

  /** The military's wanted lines on repeat at each training building, within its share of spending. */
  military(ctx: EconCtx): void {
    const view = ctx.view;
    const board = ctx.board;
    const urgent = board.phase === 'defend' || board.threat !== null || ctx.bare;
    const share = board.militaryShare;
    const spent = ctx.spend.share;
    const top = urgent ? null : this.topLine(ctx);
    for (let i = 0; i < view.trainers.length; i++) {
      if (!ctx.canIssue) return;
      const b = view.trainers[i]!;
      const typeId = this.lineFor(ctx, b, urgent);
      // Japan puts more money into cavalry (its raids).
      const allow = share + (b.type === 'stable' ? ctx.personality.raidShare * 0.5 : 0);
      const under = urgent || spent < allow;
      const over = !urgent && spent > allow + MILITARY_OVER;
      // A merchant waiting on its price (the steady wealth) goes first unless the land is attacked:
      // repeat would take every coin as it comes in.
      const cost = typeId === null ? null : unitType(typeId)!.cost;
      const yieldTo = !urgent && (ctx.merchantWaits || (top !== null && cost !== null && cost !== top && !this.covers(ctx, cost, top)));
      if (typeId !== null && under && share > 0 && !yieldTo && ctx.bank.has(cost!)) {
        if (b.repeat !== typeId) this.setRepeat(ctx, b, typeId);
        continue;
      }
      const cur = b.repeat;
      if (cur === null || roleOf(cur) !== 'military') continue;
      // A unit that costs wealth stops while the next age waits for it (lineFor left it out).
      const short = cur !== typeId && !urgent && ageWealthShort(ctx, cur);
      if (typeId === null || over || share <= 0 || short || yieldTo) this.setRepeat(ctx, b, null);
    }
  }

  /**
   * What other trainers leave the stock for: the missing building the nation's plan is built round, else the
   * Medieval age once AGE_SQUADS squads stand and it is close, else the price of the line the military wants most that a building here can train, when it comes in soon.
   */
  private topLine(ctx: EconCtx): Cost | null {
    const plan = planBuilding(ctx.personality);
    if (plan !== null && ctx.ps.age >= 2 && ctx.view.fighters > 1 && ctx.view.placed[TI[plan]] === 0) return BUILDINGS[plan].cost;
    if (ctx.ps.age === 2 && ctx.view.fighters >= AGE_SQUADS && ctx.ageCost !== null) return ctx.ageCost;
    const line = ctx.board.wantLines[0] as UnitLine | undefined;
    const id = line === undefined ? undefined : ctx.ps.lineUnit[line];
    if (id === undefined || ctx.view.fighters === 0 || !ctx.view.trainers.some((b) => trainProblem(ctx.world, b, id) === '')) return null;
    const cost = unitType(id)!.cost;
    return waitFor(ctx, cost) < TOP_WAIT ? cost : null;
  }

  /** The stock covers both prices. */
  private covers(ctx: EconCtx, a: Cost, b: Cost): boolean {
    for (const r in a) if (ctx.bank.res[r as Resource] < a[r as Resource]! + (b[r as Resource] ?? 0)) return false;
    return true;
  }

  /**
   * While the military spends less than its share, hold back the price of a couple of squads of its
   * first wanted line, so buildings and research leave that to the training buildings' repeat.
   */
  reserve(ctx: EconCtx): void {
    const board = ctx.board;
    if (board.militaryShare <= 0 || board.wantLines.length === 0) return;
    const urgent = board.phase === 'defend' || board.threat !== null;
    if (!urgent && ctx.spend.share >= board.militaryShare) return;
    const trainers = ctx.view.trainers;
    for (let i = 0; i < trainers.length; i++) {
      const typeId = this.lineFor(ctx, trainers[i]!, urgent);
      if (typeId === null) continue;
      ctx.bank.keepBack(unitType(typeId)!.cost, MILITARY_RESERVE);
      return;
    }
  }

  /** The extra units the military asks for: each id as many times as it is listed (alive plus queued). */
  extras(ctx: EconCtx): void {
    const list = ctx.board.wantUnits;
    const world = ctx.world;
    const urgent = ctx.board.phase === 'defend' || ctx.board.threat !== null || ctx.board.militaryShare >= MILITARY_FIRST;
    let made = 0;
    for (let i = 0; i < list.length && made < 2; i++) {
      if (!ctx.canIssue) return;
      const id = list[i]!;
      if (list.indexOf(id) !== i) continue;
      const type = unitType(id);
      if (type === undefined) continue;
      let want = 0;
      for (let k = i; k < list.length; k++) if (list[k] === id) want++;
      if (unitsAliveOrQueued(world, ctx.player, id) >= want) continue;
      // The first general comes before the savings: no army can take a city without a leader.
      const first = type.special === 'general' && unitsAliveOrQueued(world, ctx.player, id) === 0;
      if (!(urgent || first ? ctx.bank.has(type.cost) : ctx.bank.fits(type.cost))) continue;
      const at = this.trainerFor(ctx, id);
      if (at === null) continue;
      if (ctx.issue({ kind: 'train', player: ctx.player, building: at.id, typeId: id, count: 1 })) {
        ctx.bank.take(type.cost);
        made++;
      }
    }
  }

  /**
   * One line upgrade per think, for lines with squads in the field: the military's lines first, the
   * rest when rich. A line with no squads yet is upgraded only when it is the military's first wish and
   * the bank is comfortable (training it then makes the new unit).
   */
  upgrades(ctx: EconCtx): void {
    if (!ctx.canIssue || ctx.view.simpleRoster) return;
    const board = ctx.board;
    const rich = ctx.bank.total > UPGRADE_RICH;
    const under = ctx.spend.share < board.militaryShare + 0.1;
    if (!under && !rich) return;
    const lines = board.wantLines;
    const fielded = ctx.view.lineSquads;
    for (let i = 0; i < lines.length + LINES.length; i++) {
      const line = (i < lines.length ? lines[i]! : LINES[i - lines.length]!) as UnitLine;
      if (i >= lines.length && (!rich || lines.includes(line))) continue;
      const have = fielded[line] ?? 0;
      // A line with no squads in the field only when it is the military's first wish.
      if (have < UPGRADE_SQUADS && !(i === 0 && lines.length > 0 && ctx.bank.total > UPGRADE_FIRST)) continue;
      const offer = lineUpgradeFor(ctx.world, ctx.player, line);
      if (offer === null || !ctx.bank.fits(offer.cost)) continue;
      // Play-test round 12: researched at a building that trains the line (none free, or already running: skip).
      const at = lineUpgradeSite(ctx.world, ctx.player, line);
      if (typeof at === 'string') continue;
      if (ctx.slip()) return;
      if (ctx.issue({ kind: 'upgradeLine', player: ctx.player, line, building: at.id })) {
        ctx.bank.take(offer.cost);
        ctx.spend.mil += costValue(offer.cost);
      }
      return;
    }
  }

  /** A caravan for each route with none (cheap, and the steady wealth): before the savings of lesser wants. */
  caravans(ctx: EconCtx): void {
    const view = ctx.view;
    if (view.routesMissing <= view.queuedCaravans || view.markets.length === 0 || !ctx.canIssue) return;
    const type = unitType(view.caravanType);
    const at = shortestQueue(view.markets);
    if (type === undefined || at === null || !ctx.bank.has(type.cost) || trainProblem(ctx.world, at, type.id) !== '') return;
    if (ctx.issue({ kind: 'train', player: ctx.player, building: at.id, typeId: type.id, count: 1 })) ctx.bank.take(type.cost);
  }

  /**
   * Scholars on repeat at each university up to SCHOLAR.perBuilding (play-test round 14: per building,
   * and they take no population, so the cap does not hold them back).
   */
  scholars(ctx: EconCtx): void {
    const view = ctx.view;
    const type = unitType(view.scholarType);
    if (type === undefined) return;
    for (let i = 0; i < view.universities.length; i++) {
      const uni = view.universities[i]!;
      const full = scholarsOfBuilding(ctx.world, uni) >= SCHOLAR.perBuilding;
      // The age budget reserves Wealth. Make an exception for the first scholars
      // needed to earn its Knowledge, then let the age savings take precedence.
      const want = !full && ctx.bank.fits(type.cost);
      if (want && uni.repeat !== type.id) this.setRepeat(ctx, uni, type.id);
      else if (!want && uni.repeat === type.id) this.setRepeat(ctx, uni, null);
      else if (!want && !full && ctx.ps.age >= 3 && view.scholars + view.queuedScholars < 2 && ctx.bank.has(type.cost)) {
        if (ctx.issue({ kind: 'train', player: ctx.player, building: uni.id, typeId: type.id, count: 1 })) ctx.bank.take(type.cost);
        return;
      }
    }
  }

  /**
   * The first wanted line `b` can train now (its current unit), or null. Unless `urgent`, a unit that
   * costs wealth is left out while the next age's wealth is short (before the Medieval age).
   */
  private lineFor(ctx: EconCtx, b: Building, urgent: boolean): string | null {
    const lines = ctx.board.wantLines;
    const ps = ctx.ps;
    const available = ctx.view.simpleRoster ? trainingLines(ctx.view.nation, b.type) : null;
    for (let i = 0; i < lines.length; i++) {
      if (b.sich && lines[i] === 'lightCav' && ctx.bank.has(unitType('kr_cossack')!.cost) &&
          trainProblem(ctx.world, b, 'kr_cossack') === '') return 'kr_cossack';
      const id = ps.lineUnit[lines[i] as UnitLine];
      if (id === undefined) continue;
      // All four lines can share a single queue. An unaffordable engine must not
      // idle the Barracks when the next most needed infantry is affordable.
      if (available && (!available.includes(lines[i] as UnitLine) || !ctx.bank.has(unitType(id)!.cost))) continue;
      if (!urgent && ageWealthShort(ctx, id)) continue;
      if (trainProblem(ctx.world, b, id) === '') return id;
    }
    return null;
  }

  /** A finished own building that can train `id` now, with the shortest queue (at most EXTRA_QUEUE waiting). */
  private trainerFor(ctx: EconCtx, id: string): Building | null {
    const list = ctx.world.buildings;
    let best: Building | null = null;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner !== ctx.player || b.state !== 'done' || b.queue.length > EXTRA_QUEUE) continue;
      if (best !== null && b.queue.length >= best.queue.length) continue;
      const def = BUILDINGS[b.type];
      if (def.trainsLines.length === 0 && def.trainsRoles.length === 0) continue;
      if (trainProblem(ctx.world, b, id) !== '') continue;
      best = b;
    }
    return best;
  }

  private setRepeat(ctx: EconCtx, b: Building, typeId: string | null): void {
    const last = this.toggled.get(b.id) ?? -Infinity;
    if (ctx.time - last < TOGGLE_GAP || !ctx.canIssue) return;
    if (ctx.issue({ kind: 'setRepeat', player: ctx.player, building: b.id, typeId })) this.toggled.set(b.id, ctx.time);
  }
}

/**
 * Before the Medieval age wealth comes in slowly and the next age needs it: true when spending `cost`'s
 * wealth would leave less than that age's wealth and a margin (the military's rule for its extras).
 */
function ageWealthShort(ctx: EconCtx, typeId: string): boolean {
  const type = unitType(typeId);
  const w = type?.cost.wealth ?? 0;
  if (w <= 0 || (ctx.personality.lines[type!.line] ?? 1) >= PLAN_LINE) return false;
  const age = ctx.ps.age;
  if (age >= 3 || age >= Math.min(LAST_AGE, ctx.world.rules.lastAge)) return false;
  const need = ageDef(age + 1).cost.wealth ?? 0;
  return ctx.bank.res.wealth - w < need + AGE_WEALTH_MARGIN;
}

function shortestQueue(list: readonly Building[]): Building | null {
  let best: Building | null = null;
  for (let i = 0; i < list.length; i++) if (best === null || list[i]!.queue.length < best.queue.length) best = list[i]!;
  return best;
}
