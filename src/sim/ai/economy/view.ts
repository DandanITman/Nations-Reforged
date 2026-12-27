import { gatherLimit } from '../../../data/buildings';
// What the AI economy knows of its own player each think (docs/TECH.md section 25.1): cities,
// buildings by type, people by role, queues and open work. Its own state is read in full; nothing
// here looks at other players. Rebuilt in one pass per think into reused storage.

import { BUILDINGS, FARMS_PER_LEVEL, type BuildingTypeId } from '../../../data/buildings';
import { trapline } from '../../../data/districts';
import type { NationId } from '../../../data/nations';
import { isSimpleRoster, trainingLines } from '../../../data/roster';
import { RESOURCES, type Resource } from '../../../data/resources';
import { UNIT_TYPES, type UnitLine, type UnitRole, type UnitTypeDef } from '../../../data/units';
import type { Building, City, Squad } from '../../types';
import { cityfortSite } from '../../cities/urban';
import { campHasTree, countJobs, queuedAt } from '../../economy';
import { sealed } from '../../nations/easternRules';
import type { World } from '../../World';

/** Building types in a fixed order, and each type's index. */
export const TYPES = Object.keys(BUILDINGS) as BuildingTypeId[];
export const TI = Object.fromEntries(TYPES.map((t, i) => [t, i])) as Record<BuildingTypeId, number>;

const DEFS = new Map<string, UnitTypeDef>(UNIT_TYPES.map((u) => [u.id, u]));

/** Building types that train merchants (GDD 6.3: markets, and wherever a nation's data adds them). */
export const MERCHANT_TRAINERS: readonly BuildingTypeId[] = TYPES.filter((t) => BUILDINGS[t].trainsRoles.includes('merchant'));
const TRAINS_MERCHANTS = new Uint8Array(TYPES.length);
for (const t of MERCHANT_TRAINERS) TRAINS_MERCHANTS[TI[t]] = 1;

/** Type id of a nation's civil unit of `role`. */
export function civilOf(nation: NationId, role: Exclude<UnitRole, 'military'>): string {
  for (const u of UNIT_TYPES) if (u.nation === nation && u.role === role) return u.id;
  return '';
}

/** One own city this think. */
export class CityView {
  city!: City;
  /** Its Town Hall (site or finished), or null. */
  hall: Building | null = null;
  /** Buildings of each type (TI index) placed in the city (sites and finished) and finished. */
  readonly placed = new Int16Array(TYPES.length);
  readonly done = new Int16Array(TYPES.length);
  /** Unlocked farm slots with no farm. */
  freeSlots = 0;
  /** Unfinished normal sites. */
  sites = 0;
  /** Razed foundations (the Rebuild button). */
  razed = 0;
  /** Standing wall pieces, and the meters of wall among them. */
  pieces = 0;
  wall = 0;
  /** Sim time one of its buildings was last hit. */
  hitAt = -Infinity;

  reset(city: City): void {
    this.city = city;
    this.hall = null;
    this.placed.fill(0);
    this.done.fill(0);
    this.freeSlots = 0;
    this.sites = 0;
    this.razed = 0;
    this.pieces = 0;
    this.wall = 0;
    this.hitAt = -Infinity;
  }

  has(type: BuildingTypeId): number {
    return this.placed[TI[type]]!;
  }

  built(type: BuildingTypeId): number {
    return this.done[TI[type]]!;
  }
}

export class EconView {
  /** Own cities, capital first; the first `count` entries are live. */
  readonly cities: CityView[] = [];
  count = 0;
  capital: CityView | null = null;
  /** Buildings of each type over all cities and forts. */
  readonly placed = new Int16Array(TYPES.length);
  readonly done = new Int16Array(TYPES.length);
  /** Normal sites and wonders that need citizens. */
  sites = 0;
  /** Wall pieces and wonder sites that need citizens. */
  pieceSites = 0;
  wonderSites = 0;

  citizens = 0;
  /** Citizens with no job and not sheltered. */
  idle = 0;
  scholars = 0;
  caravans = 0;
  priests = 0;
  merchants = 0;
  militaryPop = 0;
  /** Own military squads per line. */
  readonly lineSquads: Record<UnitLine, number> = { spear: 0, shock: 0, archers: 0, gunpowder: 0, lightCav: 0, heavyCav: 0, siege: 0, artillery: 0, support: 0 };
  /** Queued in training queues. */
  queuedCitizens = 0;
  queuedScholars = 0;
  queuedCaravans = 0;
  queuedPriests = 0;
  queuedMerchants = 0;
  /** Citizen work slots at finished farms, woodcutter camps and mines. */
  gatherSlots = 0;
  /** Per resource (RESOURCES order): gatherers at work and open work slots at finished gather buildings. */
  readonly gatherers = new Int16Array(RESOURCES.length);
  readonly room = new Int16Array(RESOURCES.length);
  /** Own trade routes with no caravan. */
  routesMissing = 0;
  /** An own building (a Town Hall, or an older save's Library) researches the next age. */
  aging = false;

  /** Own Town Hall sites (cities to be). */
  readonly hallSites: Building[] = [];
  /** Finished own buildings by use. */
  readonly libraries: Building[] = [];
  readonly trainers: Building[] = [];
  readonly markets: Building[] = [];
  readonly temples: Building[] = [];
  readonly universities: Building[] = [];
  /** Finished own Forges (play-test round 10b: gear tiers). */
  readonly forges: Building[] = [];
  /** Finished own woodcutter camps, mines and farms (gather upgrade lines). */
  readonly gatherSites: Building[] = [];
  /** Finished own buildings that can train merchants, and how many of their types are placed (sites too). */
  readonly merchantTrainers: Building[] = [];
  merchantTrainersPlaced = 0;
  /** Own citizens (live squads). */
  readonly citizenSquads: Squad[] = [];
  readonly priestSquads: Squad[] = [];
  readonly scoutSquads: Squad[] = [];
  readonly merchantSquads: Squad[] = [];

  /** Unit type ids of the nation's civil units. */
  readonly citizenType: string;
  readonly scholarType: string;
  readonly caravanType: string;
  readonly priestType: string;
  readonly merchantType: string;

  private readonly pool: CityView[] = [];

  readonly simpleRoster: boolean;

  constructor(readonly nation: NationId) {
    this.simpleRoster = isSimpleRoster(nation);
    this.citizenType = civilOf(nation, 'citizen');
    this.scholarType = civilOf(nation, 'scholar');
    this.caravanType = civilOf(nation, 'caravan');
    this.priestType = civilOf(nation, 'priest');
    this.merchantType = civilOf(nation, 'merchant');
  }

  /** Open work slots for citizens gathering `r`. */
  roomFor(r: Resource): number {
    return this.room[RESOURCES.indexOf(r)]!;
  }

  /** The live view of city `id`, or null. */
  cityOf(id: number): CityView | null {
    for (let i = 0; i < this.count; i++) if (this.cities[i]!.city.id === id) return this.cities[i]!;
    return null;
  }

  /** Squads in the field that fight (generals, rams and wagons apart). */
  get fighters(): number {
    let n = 0;
    for (const k in this.lineSquads) if (k !== 'support') n += this.lineSquads[k as UnitLine];
    return n;
  }

  /** Read the player's own state. */
  refresh(world: World, player: number): void {
    this.readCities(world, player);
    this.readBuildings(world, player);
    this.readSquads(world, player);
    this.routesMissing = 0;
    const routes = world.routes;
    for (let i = 0; i < routes.length; i++) {
      const r = routes[i]!;
      if (r.owner === player && r.caravan === -1) this.routesMissing++;
    }
  }

  private readCities(world: World, player: number): void {
    this.count = 0;
    this.capital = null;
    this.cities.length = 0;
    const cities = world.cities;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      if (c.owner !== player || c.ruined) continue;
      let cv = this.pool[this.count];
      if (cv === undefined) {
        cv = new CityView();
        this.pool.push(cv);
      }
      cv.reset(c);
      this.cities.push(cv);
      this.count++;
    }
    // Capital first.
    for (let i = 1; i < this.count; i++) {
      if (!this.cities[i]!.city.capital) continue;
      const t = this.cities[0]!;
      this.cities[0] = this.cities[i]!;
      this.cities[i] = t;
      break;
    }
    if (this.count > 0 && this.cities[0]!.city.capital) this.capital = this.cities[0]!;
    else if (this.count > 0) this.capital = this.cities[0]!;
    // Free unlocked farm slots.
    for (let i = 0; i < this.count; i++) {
      const cv = this.cities[i]!;
      const c = cv.city;
      const open = Math.min(c.farmSlots.length, FARMS_PER_LEVEL[Math.max(1, Math.min(5, c.level))] ?? 0);
      let free = 0;
      for (let k = 0; k < open; k++) {
        const s = c.farmSlots[k]!;
        if (s.building === -1 || world.getBuilding(s.building) === undefined) free++;
      }
      cv.freeSlots = free;
    }
  }

  private readBuildings(world: World, player: number): void {
    this.placed.fill(0);
    this.done.fill(0);
    this.sites = 0;
    this.pieceSites = 0;
    this.wonderSites = 0;
    this.gatherSlots = 0;
    this.gatherers.fill(0);
    this.room.fill(0);
    this.aging = false;
    this.queuedCitizens = 0;
    this.queuedScholars = 0;
    this.queuedCaravans = 0;
    this.queuedPriests = 0;
    this.queuedMerchants = 0;
    this.merchantTrainersPlaced = 0;
    this.merchantTrainers.length = 0;
    this.hallSites.length = 0;
    this.libraries.length = 0;
    this.trainers.length = 0;
    this.markets.length = 0;
    this.temples.length = 0;
    this.universities.length = 0;
    this.forges.length = 0;
    this.gatherSites.length = 0;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner !== player) continue;
      const cv = b.city >= 0 ? this.cityOf(b.city) : null;
      if (cv !== null && b.hitAt > cv.hitAt) cv.hitAt = b.hitAt;
      if (b.state === 'razed') {
        if (cv !== null) {
          cv.razed++;
          // The wall limit counts every wall piece of the city, razed ones too (sim/forts cityWall).
          if (b.type === 'wall') cv.wall += b.w;
        }
        continue;
      }
      const def = BUILDINGS[b.type];
      const ti = TI[b.type];
      const done = b.state === 'done';
      // A trapline cuts no timber: the town still wants its woodcutters.
      if (trapline(b)) continue;
      this.placed[ti]!++;
      // The Inca start's full Qullqa stands, and does no work yet (opening.ts opens it).
      if (sealed(b)) {
        if (cv !== null) cv.placed[ti]!++;
        this.merchantTrainersPlaced += TRAINS_MERCHANTS[ti]!;
        continue;
      }
      if (done) this.done[ti]!++;
      if (TRAINS_MERCHANTS[ti] === 1) {
        this.merchantTrainersPlaced++;
        if (done) this.merchantTrainers.push(b);
      }
      if (cv !== null) {
        cv.placed[ti]!++;
        if (done) cv.done[ti]!++;
        if (b.type === 'town_hall') cv.hall = b;
        if (def.kind === 'piece') {
          cv.pieces++;
          if (b.type === 'wall') cv.wall += b.w;
        }
        if (!done && def.kind === 'normal') cv.sites++;
      }
      if (!done) {
        // Count the building above, but don't recruit for work the Cityfort supplies.
        if (cityfortSite(b)) continue;
        if (def.kind === 'normal' || def.kind === 'wonder') this.sites++;
        if (def.kind === 'piece') this.pieceSites++;
        else if (def.kind === 'wonder') this.wonderSites++;
        if (b.type === 'town_hall' && b.city === -1) this.hallSites.push(b);
        continue;
      }
      if (def.gathers !== null && def.gathers !== 'knowledge' && b.resource !== null) {
        this.gatherSlots += gatherLimit(b);
        const k = RESOURCES.indexOf(b.resource);
        const jobs = countJobs(world, b, 'gather');
        this.gatherers[k]! += jobs;
        // A woodcutter camp with no free tree in reach has no room (play-test round 5).
        if (b.type !== 'woodcutter' || campHasTree(world, b)) this.room[k]! += Math.max(0, gatherLimit(b) - jobs);
      }
      if (queuedAt(b, 'age')) this.aging = true;
      switch (b.type) {
        case 'library':
          this.libraries.push(b);
          break;
        case 'barracks':
        case 'stable':
        case 'siege_works':
        case 'castra':
          // A captured Stable cannot open a removed line. For the two compact rosters
          // the signature hall can cover infantry while the Barracks makes siege.
          if (this.simpleRoster ? trainingLines(this.nation, b.type).length > 0 : b.type !== 'castra') this.trainers.push(b);
          break;
        case 'market':
          this.markets.push(b);
          break;
        case 'temple':
          this.temples.push(b);
          break;
        case 'university':
          this.universities.push(b);
          break;
        case 'forge':
          this.forges.push(b);
          break;
        case 'woodcutter':
        case 'mine':
        case 'farm':
          this.gatherSites.push(b);
          break;
        default:
          break;
      }
      const q = b.queue;
      for (let k = 0; k < q.length; k++) {
        const id = q[k]!.typeId;
        if (id === this.citizenType) this.queuedCitizens++;
        else if (id === this.scholarType) this.queuedScholars++;
        else if (id === this.caravanType) this.queuedCaravans++;
        else if (id === this.priestType) this.queuedPriests++;
        else if (id === this.merchantType) this.queuedMerchants++;
      }
    }
  }

  private readSquads(world: World, player: number): void {
    this.citizens = 0;
    this.idle = 0;
    this.scholars = 0;
    this.caravans = 0;
    this.priests = 0;
    this.merchants = 0;
    this.militaryPop = 0;
    const ls = this.lineSquads;
    for (const k in ls) ls[k as UnitLine] = 0;
    this.citizenSquads.length = 0;
    this.priestSquads.length = 0;
    this.scoutSquads.length = 0;
    this.merchantSquads.length = 0;
    const squads = world.squads;
    for (let i = 0; i < squads.length; i++) {
      const sq = squads[i]!;
      if (sq.owner !== player || sq.destroyed) continue;
      switch (sq.type.role) {
        case 'citizen':
          this.citizens++;
          this.citizenSquads.push(sq);
          if (sq.job === null && sq.garrison < 0) this.idle++;
          break;
        case 'scholar':
          this.scholars++;
          break;
        case 'caravan':
          // A work elephant never trades.
          if (!sq.hauls) this.caravans++;
          break;
        case 'priest':
          this.priests++;
          this.priestSquads.push(sq);
          break;
        case 'scout':
          this.scoutSquads.push(sq);
          break;
        case 'merchant':
          this.merchants++;
          this.merchantSquads.push(sq);
          break;
        case 'military':
          this.militaryPop += sq.levyPop ?? sq.type.pop;
          this.lineSquads[sq.type.line]++;
          break;
        default:
          break;
      }
    }
  }
}

/** A unit type by id, or undefined for an unknown id. */
export const unitDef = (id: string): UnitTypeDef | undefined => DEFS.get(id);

/** Role of a unit type id ('military' for unknown ids). */
export const roleOf = (id: string): UnitRole => DEFS.get(id)?.role ?? 'military';
