import { traditionChoices, traditionProblem } from '../sim/nations/traditions';
import { getWonder } from '../data/wonders';
import { PLANT_FOREST } from '../data/districts';
import { projectProblem, projectsFor } from '../sim/nations/projects';
import { FOREST_GROWTH } from '../sim/nations/woodland';
import { levyPreview } from '../sim/nations/levy';
import { buildCost, freeSlotCount } from '../input/placement';
import { farmSiteAt } from '../sim/cities';
import { squareManaged } from '../sim/cities/placement';
import { tierCost } from '../sim/cities/urban';
import { squareSite, type SquareSite } from '../sim/cities/squareBuild';
import { planFortify, upgradeOffer } from '../sim/forts';
import { applyGovernor } from '../sim/economy/governorShares';
import { exchangeLots } from '../sim/economy/market';
import { missing, pay } from '../sim/economy/players';
import { applyProduction, isProductionOrder, type ProductionQueues } from '../sim/economy/production';
import { improveProblem } from '../sim/economy/urban';
import type { Building, City, Command } from '../sim/types';
import type { World } from '../sim/World';

/** Copy only data that production orders write. Cancelling research may retime the next item. */
function copyQueues(world: World, player: number): ProductionQueues {
  const ps = world.player(player);
  const balance = { ...ps, weights: { ...ps.weights }, resources: { ...ps.resources }, market: { ...ps.market } };
  const byId = new Map<number, Building>();
  const buildings = world.buildings.map(b => {
    if (b.owner !== player) return b;
    const copy = {
      ...b,
      queue: b.queue.slice(),
      research: b.research && { ...b.research },
      researchQueue: b.researchQueue.map(item => ({ ...item })),
    };
    byId.set(b.id, copy);
    return copy;
  });
  return {
    buildings,
    dispatches: new Map(),
    getBuilding: id => byId.get(id) ?? world.getBuilding(id),
    player: id => id === player ? balance : world.player(id),
  };
}

/** Follow the game's append-only waiting list until the first real tick takes over. */
export class PausedProduction {
  private seen = 0;
  private readonly traditions = new Set<string>();
  pendingTradition(building:number, choice:string) {
    return this.traditions.has(building+'|'+choice);
  }
  private preview: ProductionQueues | null = null;
  private readonly fortifying = new Set<number>();
  private readonly farms = new Map<number, number>();
  readonly citySites: SquareSite[] = [];

  constructor(private readonly world: World, private readonly player: number) {}

  get queues(): ProductionQueues {
    return this.preview ?? this.world;
  }

  pendingFort(city: number): boolean {
    return this.fortifying.has(city);
  }

  freeFields(city: City): number {
    return Math.max(0, freeSlotCount(this.world, city) - (this.farms.get(city.id) ?? 0));
  }

  private draft(): ProductionQueues {
    return this.preview ??= copyQueues(this.world, this.player);
  }

  /** Reserve the quoted cost for subsequent orders. The sim checks placement on resume. */
  private reserveSite(c: Extract<Command, { kind: 'build' | 'autoFarms' }>): void {
    const type = c.kind === 'build' ? c.building : 'farm';
    const wonder = c.kind === 'build' && c.variant ? getWonder(c.variant) : undefined;
    const cost = wonder?.cost ?? buildCost(this.world, this.player, type);
    if (missing(this.queues.player(this.player), cost)) return;
    const auto = c.kind === 'build' ? c.autoCity : this.world.getCity(c.city)?.fortLayout === 'squareFort' ? c.city : undefined;
    if (c.kind === 'build' && auto === undefined && squareManaged(type) &&
        this.world.getCity(this.world.territory.cityAt(c.x, c.z))?.fortLayout === 'squareFort') return;
    if (auto !== undefined) {
      const spot = squareSite(this.world, this.player, auto, type, this.citySites);
      if (typeof spot === 'string') return;
      this.citySites.push(spot);
      if (type === 'farm') this.farms.set(auto, (this.farms.get(auto) ?? 0) + 1);
    } else if (type === 'farm') {
      let city: City | undefined;
      if (c.kind === 'autoFarms') city = this.world.getCity(c.city);
      else {
        const site = farmSiteAt(this.world, this.player, c.x, c.z, c.rot);
        if (typeof site === 'string') return;
        city = site.city;
      }
      if (!city || this.freeFields(city) === 0) return;
      this.farms.set(city.id, (this.farms.get(city.id) ?? 0) + 1);
    }
    pay(this.draft().player(this.player), cost);
  }

  update(waiting: readonly Command[]): boolean {
    let changed = false;
    for (; this.seen < waiting.length; this.seen++) {
      const c = waiting[this.seen]!;
      if (!('player' in c) || c.player !== this.player) continue;
      if (isProductionOrder(c)) {
        applyProduction(this.world, c, this.draft());
      } else if (c.kind === 'setGovernor') {
        applyGovernor(this.draft().player(this.player), c);
      } else if (c.kind === 'marketTrade') {
        exchangeLots(this.draft().player(this.player), c.resource, c.sell, c.lots);
      } else if (c.kind === 'mexicaLevy') {
        const hall = this.world.getBuilding(c.building);
        if (!hall || hall.owner !== this.player || this.queues.player(this.player).levyUsed) continue;
        const offer = levyPreview(this.world, hall);
        if (offer.reason || c.eligible !== offer.eligible) continue;
        this.draft().player(this.player).levyUsed = true;
      } else if (c.kind === 'tradition') {
        const b = this.world.getBuilding(c.building);
        if (!b || b.owner !== this.player || this.pendingTradition(b.id,c.choice)) continue;
        const t = traditionChoices(this.world,b).find(a => a.id===c.choice);
        const ps = this.draft().player(this.player);
        if (!t || traditionProblem(this.world,b,t) || missing(ps,t.cost) || (ps.prestige ?? 0)<(t.prestige ?? 0)) continue;
        this.traditions.add(b.id+'|'+c.choice);
        pay(ps,t.cost);
        if (t.prestige) ps.prestige = (ps.prestige ?? 0)-t.prestige;
      } else if (c.kind === 'districtProject') {
        const draft = this.draft();
        const b = draft.getBuilding(c.building);
        if (!b || b.owner !== this.player) continue;
        const p = projectsFor(this.world, b).find(p => p.id === c.project);
        if (!p || projectProblem(this.world, b, p, draft.player(this.player))) continue;
        if (p.buildTime) b.project = { id: p.id, progress: 0, time: p.buildTime };
        else if (p.id === PLANT_FOREST.id && c.target) b.plantReadyAt = this.world.time + FOREST_GROWTH;
        else if (p.id === 'logging' || p.id === 'maple' || p.id === 'basket') b.practice = p.id === 'logging' ? undefined : p.id;
        else continue;
        pay(draft.player(this.player), p.cost);
      } else if (c.kind === 'improveDistrict' && !c.sich && !c.charter) {
        const b = this.queues.getBuilding(c.building);
        if (!b || improveProblem(this.world, this.player, b)) continue;
        const cost = tierCost(b);
        if (missing(this.queues.player(this.player), cost)) continue;
        const draft = this.draft();
        pay(draft.player(this.player), cost);
        draft.getBuilding(c.building)!.floorProgress = 0;
      } else if (c.kind === 'fortify' || c.kind === 'upgradeWalls') {
        const plan = c.kind === 'fortify' ? planFortify(this.world, c.city, c.layout) : upgradeOffer(this.world, c.city);
        if (!plan || ('problem' in plan && plan.problem) || this.pendingFort(c.city) || missing(this.queues.player(this.player), plan.cost)) continue;
        pay(this.draft().player(this.player), plan.cost);
        this.fortifying.add(c.city);
      } else if (c.kind === 'build' || c.kind === 'autoFarms') {
        this.reserveSite(c);
      } else continue;
      changed = true;
    }
    return changed;
  }

  clear(): boolean {
    const changed = this.preview !== null;
    this.seen = 0;
    this.preview = null;
    this.traditions.clear();
    this.farms.clear();
    this.citySites.length = 0;
    this.fortifying.clear();
    return changed;
  }
}
