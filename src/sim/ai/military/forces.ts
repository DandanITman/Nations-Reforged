// The AI's own forces (docs/TECH.md section 25.5): a census each think of its military squads, the
// ones in no army, its scouts and supply wagons, soldiers by line (alive and queued), its generals,
// rams, engineers, priests and the siege that can breach a capital's Town Hall, and its cities.

import { ageDef, LAST_AGE } from '../../../data/ages';
import { ELITE_OF, HERO_OF } from '../../../data/heroes';
import type { NationId } from '../../../data/nations';
import { isSimpleRoster } from '../../../data/roster';
import { UNIT_TYPES, getUnitType, type UnitLine, type UnitTypeDef } from '../../../data/units';
import { RANGED } from '../../../data/weapons';
import { squadStrength } from '../../armies';
import { objOf } from '../../objectives/state';
import type { Army, City, Squad } from '../../types';
import type { Mil } from './ctx';
import { BREACH_STRUCTURE } from './tuning';

/** Unit type ids of a nation's extra units the military asks for (wantUnits). */
interface ExtraIds {
  general: string;
  ram: string;
  engineer: string;
  supply: string;
  priest: string;
  /** Play-test round 4: the nation's hero and elite squad (data/heroes.ts). */
  hero: string;
  elite: string;
}

const extraIds = new Map<NationId, ExtraIds>();

/** The general, ram, engineer, supply wagon and priest of a nation (from the unit data). */
export function extrasOf(nation: NationId): ExtraIds {
  let ids = extraIds.get(nation);
  if (ids === undefined) {
    const simple = isSimpleRoster(nation);
    const find = (f: (u: UnitTypeDef) => boolean): string => UNIT_TYPES.find((u) => u.nation === nation && f(u))?.id ?? '';
    ids = {
      general: find((u) => u.special === 'general'),
      ram: simple ? '' : find((u) => u.gun === 'ram'),
      engineer: simple ? '' : find((u) => u.special === 'engineer'),
      supply: find((u) => u.role === 'supply'),
      priest: find((u) => u.role === 'priest'),
      hero: HERO_OF[nation] ?? '',
      elite: simple ? '' : ELITE_OF[nation] ?? '',
    };
    extraIds.set(nation, ids);
  }
  return ids;
}

/** A siege engine or gun that can breach a capital's Town Hall (stones, round shot). */
export function canBreach(t: UnitTypeDef): boolean {
  if (t.gun === null || t.gun === 'ram' || t.gun === 'ladder' || t.ranged === null) return false;
  return RANGED[t.ranged].structure >= BREACH_STRUCTURE;
}

/**
 * Before the Medieval age, wealth is scarce (trade, gold and ruins give it) and the next age needs it:
 * true when spending `cost` wealth now would leave too little for the next age.
 */
export function wealthTight(m: Mil, cost: number): boolean {
  const ps = m.world.player(m.me);
  if (ps.age >= 3 || ps.age >= Math.min(LAST_AGE, m.world.rules.lastAge)) return false;
  const need = ageDef(ps.age + 1).cost.wealth ?? 0;
  return ps.resources.wealth - cost < need + 100;
}

/** Every unit line, in recipe order. */
export const ALL_LINES: readonly UnitLine[] = ['spear', 'shock', 'archers', 'gunpowder', 'lightCav', 'heavyCav', 'siege', 'artillery', 'support'];

/** Fast squads for raids and scouting: riders and chariots (not generals). */
export const isFast = (sq: Squad): boolean => sq.type.role === 'military' && sq.type.special === null && (sq.type.mount === 'horse' || sq.type.mount === 'chariot');

/** Fighting squads (not generals, engineers, siege engines or guns). */
export const isFighter = (sq: Squad): boolean => sq.type.role === 'military' && sq.type.special === null && sq.type.gun === null;

export class Forces {
  /** Own military squads (not sheltered in a Town Hall). */
  readonly military: Squad[] = [];
  /** Own military and supply squads in no army. */
  readonly free: Squad[] = [];
  /** Own scouts (civil). */
  readonly scouts: Squad[] = [];
  /** Own cities that stand, the capital first. */
  readonly cities: City[] = [];
  capital: City | null = null;
  /** Soldiers alive and queued by line (military, not generals or engineers). */
  readonly lines: Record<UnitLine, number> = { spear: 0, shock: 0, archers: 0, gunpowder: 0, lightCav: 0, heavyCav: 0, siege: 0, artillery: 0, support: 0 };
  /** Fighting soldiers alive (no generals) and their strength. */
  soldiers = 0;
  strength = 0;
  /** Alive, and alive plus queued. */
  generals = 0;
  generalsAll = 0;
  ramsAll = 0;
  engineersAll = 0;
  supplyAll = 0;
  priestsAll = 0;
  breachers = 0;
  breachersAll = 0;
  /** Siege squads alive and queued (line siege, rams included). */
  siegeAll = 0;
  /** Heroes and elite squads alive and queued (play-test round 4). */
  heroesAll = 0;
  elitesAll = 0;

  readonly ids: ExtraIds;
  private readonly lent = new Set<number>();

  constructor(private readonly m: Mil) {
    this.ids = extrasOf(m.nation);
  }

  update(): void {
    const m = this.m;
    const world = m.world;
    const me = m.me;
    const ids = this.ids;
    this.military.length = 0;
    this.free.length = 0;
    this.scouts.length = 0;
    this.cities.length = 0;
    const lines = this.lines;
    for (let i = 0; i < ALL_LINES.length; i++) lines[ALL_LINES[i]!] = 0;
    this.soldiers = 0;
    this.strength = 0;
    this.generals = 0;
    this.generalsAll = 0;
    this.ramsAll = 0;
    this.engineersAll = 0;
    this.supplyAll = 0;
    this.priestsAll = 0;
    this.breachers = 0;
    this.breachersAll = 0;
    this.siegeAll = 0;
    this.heroesAll = 0;
    this.elitesAll = 0;
    // A city-state's guards on loan for its quest stay at their post: they are not the General's to send.
    const lent = this.lent;
    lent.clear();
    for (const rec of objOf(world).recs.values()) if (rec.o.questBy === me) for (const id of rec.lentSquads) lent.add(id);
    const squads = world.squads;
    for (let i = 0; i < squads.length; i++) {
      const sq = squads[i]!;
      if (sq.owner !== me || sq.destroyed || lent.has(sq.id)) continue;
      const t = sq.type;
      if (t.role === 'scout') {
        this.scouts.push(sq);
        continue;
      }
      if (t.role === 'supply') {
        this.supplyAll++;
        if (sq.army < 0) this.free.push(sq);
        continue;
      }
      if (t.role === 'priest') {
        this.priestsAll++;
        continue;
      }
      if (t.role !== 'military' || sq.garrison >= 0) continue;
      this.military.push(sq);
      if (sq.army < 0) this.free.push(sq);
      let alive = 0;
      const so = sq.soldiers;
      for (let k = 0; k < so.length; k++) if (so[k]!.alive) alive++;
      this.count(t, alive);
      if (t.special === 'general') this.generals++;
      else {
        this.soldiers += alive;
        this.strength += squadStrength(sq);
      }
      if (canBreach(t)) this.breachers++;
    }
    // Queued at own buildings.
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner !== me || b.queue.length === 0) continue;
      for (let k = 0; k < b.queue.length; k++) {
        const t = getUnitType(b.queue[k]!.typeId);
        if (t.role === 'military') this.count(t, t.squadSize);
        else if (t.id === ids.supply) this.supplyAll++;
        else if (t.id === ids.priest) this.priestsAll++;
      }
    }
    // Cities, the capital first.
    const ps = world.player(me);
    const cities = world.cities;
    this.capital = null;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      if (c.owner !== me || c.ruined) continue;
      if (c.id === ps.capital) {
        this.capital = c;
        this.cities.unshift(c);
      } else this.cities.push(c);
    }
    if (this.capital === null && this.cities.length > 0) this.capital = this.cities[0]!;
  }

  /** Count a squad of `t` with `n` soldiers (alive or queued) into the lines and the extras' totals. */
  private count(t: UnitTypeDef, n: number): void {
    const ids = this.ids;
    if (t.special === 'general') {
      this.generalsAll++;
      return;
    }
    if (t.special === 'engineer') {
      this.engineersAll++;
      return;
    }
    if (t.special === 'hero') {
      this.heroesAll++;
      return;
    }
    if (t.id === ids.elite) this.elitesAll++;
    if (t.id === ids.ram) this.ramsAll++;
    if (t.line === 'siege') this.siegeAll++;
    if (canBreach(t)) this.breachersAll++;
    this.lines[t.line] += n;
  }

  /** Living squads of an army (into `out`). */
  squadsOf(army: Army, out: Squad[]): Squad[] {
    out.length = 0;
    for (let i = 0; i < army.squads.length; i++) {
      const sq = this.m.world.getSquad(army.squads[i]!);
      if (sq !== undefined && !sq.destroyed) out.push(sq);
    }
    return out;
  }
}
