// Ages and research (docs/TECH.md sections 25.4 and 31): the next age as soon as the bank allows (the
// Classical age right away; later ones without starving the army's share), holding its price back while
// the shortfall comes in soon, and its wealth and knowledge in stock while it is far off (they come in
// slowly: merchants, trade, scholars); Library research by a priority list per personality (commerce
// for traders, military for raiders, science for builders, one-off upgrades woven in), the gather
// upgrade lines at a worked camp, mine or farm (the line with the most workers first), Temple techs
// while a priest is out, never on the price held back for the age. The nation's own techs (round 17)
// come first of all, the ones that unlock a squad ability ahead of the rest: as soon as a unit that uses
// one is out, at the latest after OWN_AFTER shared Forge tiers. The AI never queues research. The
// age is researched at a Town Hall (play-test round 10; the capital's first), so it never waits for or
// holds up a Library.

import { ABILITIES, abilitiesOf } from '../../../data/abilities';
import type { Cost, Resource } from '../../../data/resources';
import type { NationId } from '../../../data/nations';
import { GATHER_UPGRADES, getTech, TECHS, type TechDef } from '../../../data/techs';
import type { UnitTypeDef } from '../../../data/units';
import { AGE_RESEARCH, researchOffer, researchProblem } from '../../economy';
import type { Building } from '../../types';
import { costValue } from './budget';
import { waitFor } from './builds';
import type { EconCtx } from './ctx';
import { AGE_SAVE_S, TECH_KEEP } from './tuning';
import { TI } from './view';

/** Library research order by personality style (tracks and one-off upgrades). */
const TECH_ORDER: Record<'trader' | 'raider' | 'builder' | 'legion', readonly string[]> = {
  trader: [
    'commerce_1', 'wheelbarrow', 'civic_1', 'science_1', 'commerce_2', 'civic_2', 'military_1', 'commerce_3', 'guilds',
    'science_2', 'shaft_mining', 'masonry', 'civic_3', 'science_3', 'herbal_medicine', 'commerce_4', 'military_2',
    'architecture', 'civic_4', 'science_4', 'sanitation', 'conscription', 'military_3',
    'hoardings', 'military_4',
  ],
  raider: [
    'military_1', 'wheelbarrow', 'civic_1', 'commerce_1', 'science_1', 'military_2', 'herbal_medicine',
    'commerce_2', 'civic_2', 'science_2', 'conscription', 'military_3', 'commerce_3', 'shaft_mining',
    'science_3', 'civic_3', 'masonry', 'sanitation', 'military_4', 'commerce_4', 'guilds', 'architecture', 'science_4',
    'civic_4', 'hoardings',
  ],
  builder: [
    'science_1', 'wheelbarrow', 'commerce_1', 'civic_1', 'masonry', 'science_2', 'commerce_2', 'civic_2', 'science_3',
    'architecture', 'shaft_mining', 'military_1', 'commerce_3', 'hoardings', 'herbal_medicine', 'science_4', 'civic_3',
    'sanitation', 'military_2', 'guilds', 'commerce_4', 'civic_4', 'conscription', 'military_3',
    'military_4',
  ],
  // Rome (play-test round 8): the army first, then the works behind it.
  legion: [
    'military_1', 'wheelbarrow', 'civic_1', 'commerce_1', 'masonry', 'military_2', 'science_1', 'conscription',
    'civic_2', 'commerce_2', 'herbal_medicine', 'science_2', 'military_3', 'architecture', 'shaft_mining',
    'commerce_3', 'civic_3', 'science_3', 'sanitation', 'military_4', 'hoardings', 'guilds', 'commerce_4', 'science_4',
    'civic_4',
  ],
};

/**
 * Forge tiers (play-test round 10b): weapons and armour first, then ranged and horse gear, the gun tiers
 * last (they come with the later ages). Raiders and Rome put their own arm first.
 */
const FORGE_ORDER: Record<'trader' | 'raider' | 'builder' | 'legion', readonly string[]> = {
  trader: [
    'bronze_edges', 'padded_coats', 'fletching', 'horseshoes', 'iron_weapons', 'mail', 'ballistics', 'bodkin_points',
    'barding', 'steel_weapons', 'plate', 'paper_cartridges', 'couched_lances', 'flintlocks', 'plug_bayonets',
  ],
  raider: [
    'horseshoes', 'bronze_edges', 'padded_coats', 'barding', 'fletching', 'iron_weapons', 'couched_lances', 'mail',
    'ballistics', 'steel_weapons', 'bodkin_points', 'plate', 'paper_cartridges', 'flintlocks', 'plug_bayonets',
  ],
  builder: [
    'padded_coats', 'fletching', 'bronze_edges', 'mail', 'ballistics', 'bodkin_points', 'iron_weapons', 'horseshoes',
    'plate', 'steel_weapons', 'barding', 'paper_cartridges', 'flintlocks', 'plug_bayonets', 'couched_lances',
  ],
  legion: [
    'bronze_edges', 'padded_coats', 'iron_weapons', 'mail', 'fletching', 'steel_weapons', 'plate', 'ballistics',
    'horseshoes', 'bodkin_points', 'barding', 'paper_cartridges', 'couched_lances', 'flintlocks', 'plug_bayonets',
  ],
};

/** The same without horse and gun gear, for nations of the simple roster. */
const mountedOrFirearm = new Set(['horseshoes', 'barding', 'couched_lances', 'paper_cartridges', 'flintlocks', 'plug_bayonets']);
const SIMPLE_FORGE_ORDER = Object.fromEntries(
  Object.entries(FORGE_ORDER).map(([style, order]) => [style, order.filter((id) => !mountedOrFirearm.has(id))]),
) as unknown as typeof FORGE_ORDER;

/** The nation's own techs wait for a unit that uses them only until this many shared Forge tiers are in. */
const OWN_AFTER = 3;
/** Squads in the field before the first own tech goes ahead of the next age. */
const OWN_SQUADS = 3;
/** Own techs of one kind of unit that unlock no squad ability: the units they are for. */
const TECH_UNITS: Readonly<Record<string, (t: UnitTypeDef) => boolean>> = {
  bill_hooks: (t) => t.melee === 'bill',
  warwolf_train: (t) => t.id === 'en_warwolf',
  bushido: (t) => t.line === 'shock',
  yabusame: (t) => t.id === 'jp_bushi_horse_archer',
  nagashino: (t) => t.line === 'gunpowder',
  chariot_runners: (t) => t.mount === 'chariot',
  furusiyya: (t) => t.id === 'eg_mamluk_horse_archer',
  naft_fire: (t) => t.id === 'eg_naffatun',
};
const ABILITY_TECHS = new Set(ABILITIES.flatMap((a) => (a.unlock === 'always' ? [] : [a.unlock.tech])));

/** A unit of type `t` gains from the nation tech `id` (a tech for the whole nation: any unit does). */
function usesTech(t: UnitTypeDef, id: string): boolean {
  if (ABILITY_TECHS.has(id)) return abilitiesOf(t).some((a) => a.unlock !== 'always' && a.unlock.tech === id);
  return TECH_UNITS[id]?.(t) ?? true;
}

/** A nation's own techs, the ones that unlock a squad ability first, else in data order. Cached per nation. */
const nationOrders = new Map<NationId, readonly TechDef[]>();
function nationOrder(nation: NationId): readonly TechDef[] {
  let order = nationOrders.get(nation);
  if (order === undefined) {
    order = TECHS.filter((t) => t.nation === nation).sort((a, b) => Number(ABILITY_TECHS.has(b.id)) - Number(ABILITY_TECHS.has(a.id)));
    nationOrders.set(nation, order);
  }
  return order;
}

/** Stable research (play-test round 10b: Husbandry moved there). */
const STABLE_ORDER: readonly string[] = ['husbandry'];

/** Temple research order (priests heal and carry relics; only with a priest out). */
const TEMPLE_ORDER: readonly string[] = ['illumination', 'fervor', 'reliquary', 'benediction', 'theocracy'];

export class Learning {
  /**
   * The next age: research it at a free Town Hall when affordable, else hold its price when it comes soon
   * (only its wealth and knowledge while it is far off).
   */
  ages(ctx: EconCtx): void {
    const view = ctx.view;
    if (view.aging) return;
    const offer = researchOffer(ctx.world, ctx.player, AGE_RESEARCH);
    if (offer === null) return;
    ctx.needsOpeningWealth = ctx.ps.age === 1 && ctx.bank.res.wealth + 1e-6 < (offer.cost.wealth ?? 0);
    // The opening still places its Library before the first age (the order TECH 25.4 tuned), though the
    // age itself is researched at a Town Hall.
    if (view.libraries.length === 0 && view.placed[TI.library]! === 0) {
      // An early Market can sell surplus for the next age while timber goes to the Library.
      if (view.markets.length && ctx.ps.age === 1 && offer.cost.wealth) {
        ctx.bank.wishFor({ wealth: offer.cost.wealth });
      }
      return;
    }
    const ps = ctx.ps;
    const board = ctx.board;
    // Later ages wait while a war needs the army's share of spending (the opening never waits); they
    // still keep their wealth and knowledge, and once those are in (the slow part) the age goes ahead.
    const war = board.phase === 'attack' || board.phase === 'defend';
    const bank = ctx.bank;
    if (ps.age >= 2 && war && ctx.spend.share < board.militaryShare - 0.1 && !bank.has(offer.cost, 1.5) && !scarceIn(ctx, offer.cost)) {
      bank.keepScarce(offer.cost);
      return;
    }
    if (bank.hasOver(offer.cost, ctx.ageMargin) && (!ctx.bare || bank.fits(offer.cost))) {
      const hall = freeHall(ctx);
      if (hall === null || !ctx.canIssue || ctx.slip()) {
        bank.hold(offer.cost);
        return;
      }
      if (ctx.issue({ kind: 'research', player: ctx.player, building: hall.id, tech: AGE_RESEARCH })) {
        bank.take(offer.cost);
        ctx.spend.econ += costValue(offer.cost);
      }
      return;
    }
    const wait = waitFor(ctx, offer.cost);
    bank.wishFor(offer.cost);
    // A far-off age keeps only its wealth and knowledge in stock (lesser spending would never leave
    // them be); timber, food and the rest go to buildings meanwhile.
    if (wait < AGE_SAVE_S) {
      bank.hold(offer.cost);
      ctx.ageCost = offer.cost;
    } else bank.keepScarce(offer.cost);
  }

  /**
   * From the Medieval age on, with OWN_SQUADS squads and none of the nation's own techs yet, the first one
   * goes before the next age: bought, or its price held.
   */
  ownTech(ctx: EconCtx): void {
    const { world, player, ps } = ctx;
    this.urged = false;
    if (ps.age < 3 || ctx.view.fighters < OWN_SQUADS || !ctx.canIssue) return;
    const nation = ctx.view.nation;
    const own = (id: string): boolean => getTech(id)?.nation === nation;
    if (ps.techs.some(own) || world.buildings.some((b) => b.owner === player && b.research !== null && own(b.research.id))) return;
    this.urged = true;
    this.nationTechs(ctx, nation);
  }

  /** This think already looked at the nation's own techs (ownTech). */
  private urged = false;

  /**
   * One tech per think at a free library (by the personality's order) or, with none to start, at a free
   * temple while a priest is out, off the savings. The AI never queues behind running research.
   */
  techs(ctx: EconCtx): void {
    const view = ctx.view;
    if (!ctx.canIssue) return;
    const nation = ctx.world.players[ctx.player]!.nation;
    if (!this.urged && this.nationTechs(ctx, nation)) return;
    if (view.libraries.length > 0 && this.pick(ctx, view.libraries, TECH_ORDER[ctx.personality.style])) return;
    // Play-test round 10b: Forge tiers off what the bank spares (pick keeps TECH_KEEP of each), Husbandry at a Stable.
    if (view.forges.length > 0 && this.pick(ctx, view.forges, view.simpleRoster ? SIMPLE_FORGE_ORDER[ctx.personality.style] : FORGE_ORDER[ctx.personality.style])) return;
    if (!view.simpleRoster && this.stableTech(ctx)) return;
    if (this.gatherLine(ctx)) return;
    if (view.temples.length > 0 && view.priestSquads.length > 0) this.pick(ctx, view.temples, TEMPLE_ORDER);
  }

  /** Husbandry at a free own Stable while the army trains riders (any Stable will do). True when issued or the think should stop. */
  private stableTech(ctx: EconCtx): boolean {
    const trainers = ctx.view.trainers;
    for (let i = 0; i < trainers.length; i++) {
      const b = trainers[i]!;
      if (b.type !== 'stable' || b.research !== null) continue;
      this.one[0] = b;
      return this.pick(ctx, this.one, STABLE_ORDER);
    }
    return false;
  }

  /**
   * The nation's own techs, each at a free finished own building of its site: once a unit that uses it is
   * out, or OWN_AFTER shared Forge tiers are in. The ones that unlock a squad ability, and all of them after
   * those tiers, may dip into savings, and what is short is kept back. True when one was issued or the
   * think should stop.
   */
  private nationTechs(ctx: EconCtx, nation: NationId): boolean {
    const { world, player, ps, bank } = ctx;
    const order = nationOrder(nation).filter((t) => !ps.techs.includes(t.id) && t.minAge <= ps.age);
    if (order.length === 0) return false;
    const late = ps.techs.filter((id) => getTech(id)?.at === 'forge' && getTech(id)!.nation === undefined).length >= OWN_AFTER;
    for (const def of order) {
      if (!late && !world.squads.some((sq) => sq.owner === player && !sq.destroyed && usesTech(sq.type, def.id))) continue;
      const site = world.buildings.find((b) => b.owner === player && b.type === def.at && b.state === 'done' && b.research === null);
      if (site === undefined) continue;
      const first = late || this.urged || ABILITY_TECHS.has(def.id);
      this.one[0] = site;
      if (this.pick(ctx, this.one, [def.id], first)) return true;
      const offer = first && researchProblem(world, site, def.id) === '' ? researchOffer(world, player, def.id) : null;
      if (offer === null || bank.has(offer.cost)) continue;
      bank.wishFor(offer.cost);
      bank.hold(offer.cost);
      return false;
    }
    return false;
  }

  /** Scratch list of one building for pick. */
  private readonly one: Building[] = [];

  /**
   * The next step of a gather upgrade line at a free, worked camp, mine or farm: the line whose
   * buildings have the most workers first. True when one was issued or the think should stop.
   */
  private gatherLine(ctx: EconCtx): boolean {
    const sites = ctx.view.gatherSites;
    const options: { site: Building; id: string; work: number }[] = [];
    for (const kind of ['woodcutter', 'mine', 'farm'] as const) {
      const id = GATHER_UPGRADES[kind].find((t) => !ctx.ps.techs.includes(t.id))?.id;
      if (id === undefined) continue;
      let work = 0;
      let site: Building | null = null;
      for (let i = 0; i < sites.length; i++) {
        const b = sites[i]!;
        if (b.type !== kind) continue;
        work += b.workers.length;
        if (site === null && b.research === null && b.workers.length > 0) site = b;
      }
      if (site !== null) options.push({ site, id, work });
    }
    options.sort((a, b) => b.work - a.work);
    for (const o of options) if (this.pick(ctx, [o.site], [o.id])) return true;
    return false;
  }

  /** Start the first tech of `order` a free building of `sites` can research and the bank allows (`dip`: savings too); true when one was issued or the think should stop. */
  private pick(ctx: EconCtx, sites: readonly Building[], order: readonly string[], dip = false): boolean {
    const ps = ctx.ps;
    for (let i = 0; i < sites.length; i++) {
      const site = sites[i]!;
      if (site.research !== null) continue;
      for (let k = 0; k < order.length; k++) {
        const id = order[k]!;
        if (ps.techs.includes(id)) continue;
        const def = getTech(id);
        if (def === undefined || def.at !== site.type || def.minAge > ps.age) continue;
        if (def.requires !== null && !ps.techs.includes(def.requires)) continue;
        const offer = researchOffer(ctx.world, ctx.player, id);
        if (offer === null) continue;
        if (dip ? !ctx.bank.has(offer.cost) : !ctx.bank.fits(offer.cost) || !leaves(ctx, offer.cost)) continue;
        if (researchProblem(ctx.world, site, id) !== '') continue;
        if (ctx.slip()) return true;
        if (ctx.issue({ kind: 'research', player: ctx.player, building: site.id, tech: id })) {
          ctx.bank.take(offer.cost);
          ctx.spend.econ += costValue(offer.cost);
        }
        return true;
      }
    }
    return false;
  }
}

/** True when paying `cost` still leaves TECH_KEEP of each resource it uses beyond the savings (techs never drain the bank). */
function leaves(ctx: EconCtx, cost: Cost): boolean {
  const bank = ctx.bank;
  for (const r in cost) {
    const c = cost[r as Resource];
    if (c !== undefined && c > 0 && bank.res[r as Resource] - c - bank.keep[r as Resource] < TECH_KEEP) return false;
  }
  return true;
}

/** The stock holds the wealth and knowledge `cost` needs. */
function scarceIn(ctx: EconCtx, cost: Cost): boolean {
  const res = ctx.bank.res;
  return res.wealth + 1e-6 >= (cost.wealth ?? 0) && res.knowledge + 1e-6 >= (cost.knowledge ?? 0);
}

/** A finished own Town Hall with nothing in research (the capital's first), or null. */
function freeHall(ctx: EconCtx): Building | null {
  const view = ctx.view;
  for (let i = 0; i < view.count; i++) {
    const hall = view.cities[i]!.hall;
    if (hall !== null && hall.state === 'done' && hall.research === null) return hall;
  }
  return null;
}
