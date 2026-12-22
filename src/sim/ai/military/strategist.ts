// The Strategist (docs/TECH.md section 25.1): every think it writes the blackboard. The phase (boom
// early, build, attack while a wave is out, defend while its land is attacked, regroup after a failed
// wave), the military share by phase and personality, the threat, the target (the weakest reachable
// known enemy city; a capital costs more until the army has siege that can breach its hall), the
// cities to fortify (threatened ones, ones near the enemy, and by personality timing), the lines to
// train (composition) and the extra units wanted (a general, rams, engineers, supply wagons, priests).

import type { Vec2 } from '../../../core/math';
import { eraOfAge } from '../../../data/ages';
import { GENERAL_LIMIT } from '../../../data/armies';
import { HERO } from '../../../data/heroes';
import { extraOf } from '../../economy/training';
import { heroWait } from '../../heroes';
import type { AiPhase } from '../blackboard';
import { getUnitType } from '../../../data/units';
import { wantLines } from './composition';
import { wealthTight } from './forces';
import { dist, type Mil } from './ctx';
import type { KnownCity, ThreatPoint } from './perception';
import {
  BOOM_SHARE,
  DEFEND_CLEAR,
  FORTIFY_EAGER,
  FORTIFY_LATE,
  FORTIFY_NEAR,
  FORTIFY_SEEN_R,
  SHARE,
  THREAT_SHARE,
} from './tuning';

/** What the Strategist needs to know of the armies (the army manager answers). */
export interface ArmyView {
  /** A wave is forming or out (not on its way home). */
  readonly waveActive: boolean;
  /** City the wave goes for, or -1. */
  readonly waveTarget: number;
  /** Fighting soldiers and strength of the home army. */
  readonly homeSoldiers: number;
  readonly homeStrength: number;
  /** Soldiers the next wave waits for. */
  waveSize(): number;
}

/** Boom lasts longer for builders and shorter for raiders. */
const BOOM_STYLE = { raider: 0.8, builder: 1.15, trader: 1, legion: 1 } as const;
/** Personality shift of the military share (not while defending). */
const SHARE_STYLE = { raider: 0.05, builder: -0.04, trader: 0, legion: 0.03 } as const;
/** An army sighting this recent near an own city puts it on the fortify list. */
const SEEN_RECENT = 120;
/** Other cities than the capital want walls this long after the capital's time. */
const FORTIFY_OTHERS = 300;
/** City-states within this distance of an own city (and nearer to it than the enemy) are fair targets (m). */
const CITY_STATE_NEAR = 320;
/** The military share before the Medieval age, while calm. */
const EARLY_SHARE = 0.85;
/** Supply wagons wanted for a wave. */
const SUPPLY_WAGONS = 2;
/** Priests a relic-hunting builder wants. */
const PRIESTS = 2;
/** A capped army (difficulty.armyCap) trains again while defending when the threat's strength x this reaches its home strength. */
const CAP_THREAT = 1.5;
/** Elite squads (data/heroes ELITE_OF) wanted once the age allows them and the AI is past its boom. */
const ELITES = 2;

/** A target with no known way to it scores this much worse. */
const NO_WAY = 1e4;
/** The city that holds a countdown which would win the enemy the match comes before any other it can reach. */
export const CLOCK_WORTH = 5e3;
/** Two threats outside cities this close are one (m); a new one must be this much stronger to turn the army round. */
const THREAT_SAME = 90;
const THREAT_SWITCH = 1.5;

/** What a threat is at: 0 a road, 1 its land, 2 one of its cities, 3 the capital. */
const worth = (t: ThreatPoint, m: Mil): number => (t.road ? 0 : t.city < 0 ? 1 : t.city === m.forces.capital?.id ? 3 : 2);

export class Strategist {
  phase: AiPhase = 'boom';
  /** Sim time the current defence incident began (the reaction delay counts from it), NaN when none. */
  incidentAt = Number.NaN;
  /** The threat being answered (kept while the incident lasts). */
  readonly threat: ThreatPoint = { x: 0, z: 0, first: 0, strength: 0, city: -1, region: -1, road: false };
  /** Sim time a failed wave's regroup ends. */
  regroupUntil = -Infinity;
  /** The target chosen at the latest think, or null. */
  target: KnownCity | null = null;
  /** Enemy military has come near its land (ends the boom early). */
  contact = false;

  private clearAt = -Infinity;
  private readonly threatVec: Vec2 = { x: 0, z: 0 };
  private readonly boomEnd: number;

  constructor(private readonly m: Mil) {
    this.boomEnd = m.difficulty.firstAttack * BOOM_SHARE * BOOM_STYLE[m.personality.style];
  }

  /** A defence incident is going on. */
  get defending(): boolean {
    return this.incidentAt === this.incidentAt;
  }

  update(armies: ArmyView): void {
    const m = this.m;
    const board = m.board;
    const time = m.world.time;
    this.updateThreat(time);
    this.phase = this.pickPhase(armies, time);
    board.phase = this.phase;
    board.threat = this.defending ? this.threatVec : null;
    board.militaryShare = this.share(armies);
    this.target = this.pickTarget(armies);
    board.target = this.target !== null ? this.target.id : -1;
    this.fortify(time);
    const t = this.target;
    wantLines(m, t !== null && t.pieces > 0, t !== null && t.capital);
    this.wantUnits(armies);
  }

  // ---- Threat and phase ----

  private updateThreat(time: number): void {
    const threats = this.m.seen.threats;
    let urgent: ThreatPoint | null = null;
    let now: ThreatPoint | null = null;
    let first = Infinity;
    for (let i = 0; i < threats.length; i++) {
      const t = threats[i]!;
      if (t.first < first) first = t.first;
      // Threats in a city come first (the capital's first), then the strongest.
      if (urgent === null || this.rank(t) > this.rank(urgent)) urgent = t;
      const k = this.threat;
      const same = t.city >= 0 || k.city >= 0 ? t.city === k.city : dist(t.x, t.z, k.x, k.z) < THREAT_SAME;
      if (this.defending && same && (now === null || t.strength > now.strength)) now = t;
    }
    // The place it answers now keeps the army until it is clear, a much stronger attack comes, or a more
    // precious place is hit: two towns under attack made the army walk between them.
    if (urgent !== null && now !== null && worth(urgent, this.m) <= worth(now, this.m) && urgent.strength < now.strength * THREAT_SWITCH) urgent = now;
    if (urgent !== null) {
      if (!this.defending) this.incidentAt = Math.min(time, first);
      this.clearAt = time;
      this.contact = true;
      const k = this.threat;
      k.x = urgent.x;
      k.z = urgent.z;
      k.first = urgent.first;
      k.strength = urgent.strength;
      k.city = urgent.city;
      k.region = urgent.region;
      k.road = urgent.road;
      this.threatVec.x = urgent.x;
      this.threatVec.z = urgent.z;
    } else if (this.defending && time - this.clearAt >= DEFEND_CLEAR) this.incidentAt = Number.NaN;
  }

  private rank(t: ThreatPoint): number {
    return t.strength + 1000 * worth(t, this.m);
  }

  private pickPhase(armies: ArmyView, time: number): AiPhase {
    if (this.defending) return 'defend';
    if (armies.waveActive) return 'attack';
    if (time < this.regroupUntil) return 'regroup';
    if (time < this.boomEnd && !this.contact && !this.armyNearHome(time)) return 'boom';
    return 'build';
  }

  /** An enemy army was seen lately near one of its cities. */
  private armyNearHome(time: number): boolean {
    const seen = this.m.seen.armies;
    const cities = this.m.forces.cities;
    for (let i = 0; i < seen.length; i++) {
      const a = seen[i]!;
      if (a.strength <= 0 || time - a.at > SEEN_RECENT) continue;
      for (let k = 0; k < cities.length; k++) if (dist(a.x, a.z, cities[k]!.x, cities[k]!.z) < FORTIFY_SEEN_R + cities[k]!.radius) return true;
    }
    return false;
  }

  private share(armies: ArmyView): number {
    const m = this.m;
    let s = SHARE[this.phase];
    if (this.phase !== 'defend') s += SHARE_STYLE[m.personality.style];
    // Before the Medieval age a calm AI leans on its economy (the ages that bring siege come first).
    if ((this.phase === 'boom' || this.phase === 'build') && m.world.player(m.me).age < 3) s *= EARLY_SHARE;
    // Lower difficulties keep a smaller army, and no more than armyCap waves of it at home unless a
    // threat is a match for it (play-test round 11).
    s *= m.difficulty.armyMul;
    const cap = m.difficulty.armyCap;
    const calm = !this.defending || this.threat.strength * CAP_THREAT < armies.homeStrength;
    if (cap > 0 && calm && armies.homeSoldiers >= cap * armies.waveSize()) return 0;
    if (this.defending && this.threat.strength > armies.homeStrength) s += THREAT_SHARE;
    return Math.min(0.85, Math.max(0.05, s));
  }

  // ---- Target ----

  /** The wave's target while one is out; else the weakest reachable known city (city-states last). */
  private pickTarget(armies: ArmyView): KnownCity | null {
    const m = this.m;
    if (armies.waveActive && armies.waveTarget >= 0) {
      const c = m.seen.city(armies.waveTarget);
      if (c !== undefined) return c;
    }
    const home = m.forces.capital;
    if (home === null) return null;
    m.seen.checkReach(home.x, home.z);
    const canBreach = m.forces.breachersAll > 0;
    let best: KnownCity | null = null;
    let bestS = Infinity;
    const list = m.seen.cities;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      if (!c.live) continue;
      // A city no way was found to is the last choice: the search can miss one, and no target at all is no war.
      const s = targetScore(c, home.x, home.z, canBreach, c.neutral && this.cityStateNear(c)) + (c.reach === 2 ? NO_WAY : 0) - (c.id === m.seen.clock.city ? CLOCK_WORTH : 0);
      if (s < bestS) {
        bestS = s;
        best = c;
      }
    }
    return best;
  }

  /** A city-state near its own cities and nearer to them than to any known enemy city. */
  private cityStateNear(c: KnownCity): boolean {
    const m = this.m;
    let mine = Infinity;
    for (let i = 0; i < m.forces.cities.length; i++) mine = Math.min(mine, dist(m.forces.cities[i]!.x, m.forces.cities[i]!.z, c.x, c.z));
    if (mine > CITY_STATE_NEAR) return false;
    const list = m.seen.cities;
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!;
      if (e.live && !e.neutral && dist(e.x, e.z, c.x, c.z) < mine) return false;
    }
    return true;
  }

  // ---- Fortify ----

  private fortify(time: number): void {
    const m = this.m;
    const out = m.board.fortify;
    out.length = 0;
    // A walled camp can never move again: the horde rides out or packs up (economy/camps.ts), and walls come
    // only by the economy's own late clock.
    if (m.nation === 'mongols') return;
    const threats = m.seen.threats;
    for (let i = 0; i < threats.length; i++) {
      const c = threats[i]!.city;
      if (c >= 0 && !out.includes(c)) out.push(c);
    }
    const ps = m.world.player(m.me);
    const era = eraOfAge(ps.age);
    const at = FORTIFY_LATE - FORTIFY_EAGER * m.personality.wallEagerness;
    const cities = m.forces.cities;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      if (out.includes(c.id) || (c.fortLayout !== null && c.fortEra >= era)) continue;
      const timed = time >= at + (c.capital ? 0 : FORTIFY_OTHERS);
      if (timed || this.enemyNear(c.x, c.z, c.radius, time)) out.push(c.id);
    }
  }

  /** A known enemy city, or an enemy army seen lately, is near (x, z). */
  private enemyNear(x: number, z: number, radius: number, time: number): boolean {
    const seen = this.m.seen;
    for (let i = 0; i < seen.cities.length; i++) {
      const c = seen.cities[i]!;
      if (c.live && !c.neutral && dist(c.x, c.z, x, z) < FORTIFY_NEAR) return true;
    }
    for (let i = 0; i < seen.armies.length; i++) {
      const a = seen.armies[i]!;
      if (a.strength > 0 && time - a.at <= SEEN_RECENT && dist(a.x, a.z, x, z) < FORTIFY_SEEN_R + radius) return true;
    }
    return false;
  }

  // ---- Extra units ----

  /**
   * Each wanted unit id is listed as many times as the AI wants of it in all (alive and queued): the
   * economy trains one more while it has fewer.
   */
  private wantUnits(armies: ArmyView): void {
    const m = this.m;
    const out = m.board.wantUnits;
    out.length = 0;
    const f = m.forces;
    const ids = f.ids;
    const age = m.world.player(m.me).age;
    const t = this.target;
    const busy = this.phase !== 'boom';
    // Generals: one for the home army and one for a wave, as the age allows.
    const limit = GENERAL_LIMIT[Math.min(GENERAL_LIMIT.length - 1, age)] ?? 0;
    const wanted = Math.min(limit, armies.waveActive || this.phase === 'regroup' ? 2 : 1);
    // Only a led army takes a city, so the first one comes before the savings for the next age once half a
    // wave stands ready (a legion's always: the testudo forms only near him).
    const lead = f.generalsAll === 0 && (m.personality.style === 'legion' || armies.homeSoldiers >= armies.waveSize() * 0.5);
    if (busy && ids.general !== '' && f.generalsAll < wanted && (lead || !wealthTight(m, costOf(ids.general)))) listTimes(out, ids.general, wanted);
    // Play-test round 4: its hero once it reaches the Medieval age (again after he falls and the
    // wait is over), and a couple of its elite squads while the age allows them.
    if (busy && age >= HERO.age && ids.hero !== '' && f.heroesAll < 1 && heroWait(m.world, m.me, ids.hero) <= 0) listTimes(out, ids.hero, 1);
    const elite = ids.elite !== '' ? extraOf(ids.elite) : undefined;
    if (busy && elite !== undefined && age >= elite.minAge && age <= elite.maxAge && f.elitesAll < ELITES && !wealthTight(m, costOf(ids.elite))) listTimes(out, ids.elite, ELITES);
    if (t !== null && busy) {
      // Rams for gates and walls (Classical to Gunpowder), engineers for walls and traps (Medieval on).
      const rams = t.gates > 0 ? 2 : 1;
      if (age >= 2 && age <= 4 && t.pieces > 0 && ids.ram !== '' && f.ramsAll < rams) listTimes(out, ids.ram, rams);
      if (age >= 3 && t.pieces > 0 && ids.engineer !== '' && f.engineersAll < 1) listTimes(out, ids.engineer, 1);
    }
    // Supply wagons for an army going into enemy land (out of supply squads fight worse; wounds).
    const going = armies.waveActive || (this.phase === 'build' && armies.homeSoldiers >= armies.waveSize() * 0.7);
    if (going && ids.supply !== '' && f.supplyAll < SUPPLY_WAGONS && !wealthTight(m, costOf(ids.supply))) listTimes(out, ids.supply, SUPPLY_WAGONS);
    // Builders send priests after relics.
    if (m.personality.style === 'builder' && m.personality.relics && ids.priest !== '' && f.priestsAll < PRIESTS && this.relicsLeft() && !wealthTight(m, costOf(ids.priest))) {
      listTimes(out, ids.priest, PRIESTS);
    }
  }

  /** Relics on the map not held by the AI. */
  private relicsLeft(): boolean {
    const relics = this.m.world.relics;
    for (let i = 0; i < relics.length; i++) if (relics[i]!.owner !== this.m.me) return true;
    return false;
  }
}

/** Wealth a unit type costs. */
const costOf = (id: string): number => getUnitType(id).cost.wealth ?? 0;

/** Add `id` to the list `n` times. */
function listTimes(out: string[], id: string, n: number): void {
  for (let i = 0; i < n; i++) out.push(id);
}

/**
 * Lower is a better target: weak defenders, few towers and walls, close; capitals cost more until the
 * army can breach them, and city-states more unless they lie on the AI's side of the map.
 */
export function targetScore(c: KnownCity, homeX: number, homeZ: number, canBreach: boolean, nearCityState = false): number {
  let s = c.defence + c.towers * 12 + c.pieces * 1.5 + dist(homeX, homeZ, c.x, c.z) * 0.08;
  if (c.capital) s += canBreach ? 15 : 60;
  if (c.neutral) s += nearCityState ? 10 : 50;
  return s;
}
