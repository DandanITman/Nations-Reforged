// Detachments of the home army (docs/TECH.md sections 25.3 and 25.5): a Raid group on enemy farms,
// workers, merchants on rare sites (TECH 31) and caravans (raiders by personality: Japan raids on its
// own, the others only beside a wave), an Auto Scout army while no enemy city is known, and parties
// that take objectives near its cities (signal towers, the landmark, the sacred grove, pass forts)
// when the phase allows. Each comes home and joins the home army when its job is done.

import type { ObjectiveKind } from '../../../data/objectives';
import { regionAt } from '../../cities';
import { allied } from '../../cities/sides';
import { squadStrength } from '../../armies';
import type { Objective, Squad } from '../../types';
import { fightingMen, type ArmyManager, type Slot } from './armies';
import { dist } from './ctx';
import { isFast, isFighter } from './forces';
import {
  OBJECTIVE_HOME,
  OBJECTIVE_MAX,
  OBJECTIVE_PARTY,
  OBJECTIVE_REACH,
  OBJECTIVE_RETRY,
  RAID_COOLDOWN,
  RAID_MAX,
  RAID_MERCHANT,
  RAID_SQUADS,
  RETURN_MAX,
  SCOUT_ARMY_AT,
  SCOUT_ARMY_MAX,
} from './tuning';
import { nearOwnCity } from './waves';

/** Objectives taken by holding their square. */
const HOLDABLE: ReadonlySet<ObjectiveKind> = new Set<ObjectiveKind>(['signalTower', 'landmark', 'sacredGrove', 'neutralFort']);
/** Objectives are looked for at most this often (s). */
const OBJECTIVE_EVERY = 5;
/** Civil enemy units seen this recently draw raiders to their region (s). */
const RAID_SEEN = 150;
/** Most riders in a raid of a raider personality. */
const RAID_MOST = 3;
/** One squad raids alone only with this many riders; a raid down to RAID_LEFT comes home. */
const RAID_MEN = 15;
const RAID_LEFT = 8;
/** An army still without the order it was given this long after (s) had it refused. */
const ORDER_LAG = 3;

const centre = { x: 0, z: 0 };
const party: Squad[] = [];

export function stepDetachments(mgr: ArmyManager): void {
  watchRaid(mgr);
  watchScout(mgr);
  watchObjective(mgr);
  if (mgr.strat.defending) return;
  maybeRaid(mgr);
  maybeScout(mgr);
  maybeObjective(mgr);
}

// ---- Raids ----

/**
 * The region to raid: a known enemy city's region (outlying cities over capitals, weakly held ones,
 * near ones), drawn toward regions where enemy workers, merchants or caravans were seen lately
 * (merchants on rare sites more). -1 when none.
 */
export function raidRegion(mgr: ArmyManager): number {
  const m = mgr.m;
  const map = m.world.map;
  const home = m.forces.capital;
  if (home === null || map.regions.length === 0) return -1;
  const time = m.world.time;
  let best = -1;
  let bestS = Infinity;
  const cities = m.seen.cities;
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i]!;
    if (!c.live || c.neutral || c.reach === 2 || c.region < 0) continue;
    let s = dist(home.x, home.z, c.x, c.z) * 0.1 + c.defence + c.towers * 15 + (c.capital ? 40 : 0);
    const seen = m.seen.sightings;
    for (let k = 0; k < seen.length; k++) {
      const e = seen[k]!;
      if (e.military || time - e.at > RAID_SEEN || e.owner !== c.owner) continue;
      if (regionAt(map, e.x, e.z) === c.region) s -= e.merchant ? 6 * RAID_MERCHANT : 6;
    }
    if (s < bestS) {
      bestS = s;
      best = c.region;
    }
  }
  return best;
}

/**
 * Riders from `from` into `out` for a raid: about `share` of its strength. A small share takes one
 * rider only when there are 3 or more.
 */
export function pickRaiders(from: readonly Squad[], out: Squad[], share: number): void {
  out.length = 0;
  let total = 0;
  let fast = 0;
  for (let i = 0; i < from.length; i++) {
    total += squadStrength(from[i]!);
    if (isFast(from[i]!)) fast++;
  }
  if (fast === 0 || (share < 0.2 && fast < 3)) return;
  const want = Math.max(1, total * share);
  let s = 0;
  for (let i = 0; i < from.length && s < want; i++) {
    const sq = from[i]!;
    if (!isFast(sq)) continue;
    out.push(sq);
    s += squadStrength(sq);
  }
  // A handful of riders runs from every guard it meets: they are worth more with the wave.
  if (out.length < 2 && fightingMen(out) < RAID_MEN) out.length = 0;
}

/** Raider personalities raid on their own once they have riders at home. */
function maybeRaid(mgr: ArmyManager): void {
  const m = mgr.m;
  const time = m.world.time;
  if (m.personality.style !== 'raider' || mgr.busy(mgr.raid) || time - mgr.lastRaidEnd < RAID_COOLDOWN) return;
  if (mgr.home.id < 0 || mgr.home.setup !== 0 || mgr.strat.phase === 'regroup') return;
  const home = mgr.squadsOf(mgr.home, mgr.list);
  party.length = 0;
  for (let i = 0; i < home.length && party.length < RAID_MOST; i++) if (isFast(home[i]!)) party.push(home[i]!);
  if (party.length < RAID_SQUADS) return;
  const region = raidRegion(mgr);
  if (region < 0 || m.slips()) return;
  if (mgr.create(mgr.raid, party, { kind: 'raid', region }, 1)) {
    mgr.raids++;
    mgr.attacks++;
  }
}

function watchRaid(mgr: ArmyManager): void {
  const s = mgr.raid;
  const a = mgr.armyOf(s);
  if (a === undefined || s.setup !== 0) return;
  const time = mgr.m.world.time;
  if (!s.returning && (a.order.kind === 'retreat' || mgr.beaten(s) || time - s.since > RAID_MAX || fightingMen(mgr.squadsOf(s, mgr.list)) <= RAID_LEFT)) {
    if (a.order.kind === 'retreat') {
      s.returning = true;
      s.returnAt = time;
    } else mgr.sendHome(s);
  }
  if (s.returning && comeHome(mgr, s)) mgr.lastRaidEnd = time;
}

// ---- Auto Scout ----

/** While no city of some enemy is known, one fast squad (any fighter later) goes on Auto Scout. */
function maybeScout(mgr: ArmyManager): void {
  const m = mgr.m;
  const time = m.world.time;
  const at = SCOUT_ARMY_AT * Math.max(0.5, m.difficulty.think);
  if (time < at || mgr.busy(mgr.scout) || time - mgr.lastScoutEnd < SCOUT_ARMY_MAX / 2 || m.seen.allEnemiesFound()) return;
  if (mgr.home.id < 0 || mgr.home.setup !== 0) return;
  const home = mgr.squadsOf(mgr.home, mgr.list);
  let pick: Squad | null = null;
  for (let i = 0; i < home.length && pick === null; i++) if (isFast(home[i]!)) pick = home[i]!;
  if (pick === null && time >= at + 60) {
    for (let i = 0; i < home.length && pick === null; i++) if (isFighter(home[i]!)) pick = home[i]!;
  }
  if (pick === null) return;
  party.length = 0;
  party.push(pick);
  mgr.create(mgr.scout, party, { kind: 'autoScout' }, 1);
}

function watchScout(mgr: ArmyManager): void {
  const s = mgr.scout;
  if (mgr.armyOf(s) === undefined || s.setup !== 0) return;
  const time = mgr.m.world.time;
  if (mgr.m.seen.allEnemiesFound() || time - s.since > SCOUT_ARMY_MAX) {
    if (mgr.merge(s)) mgr.lastScoutEnd = time;
  }
}

// ---- Objectives ----

function maybeObjective(mgr: ArmyManager): void {
  const m = mgr.m;
  const time = m.world.time;
  const phase = mgr.strat.phase;
  if (mgr.busy(mgr.objective) || (phase !== 'boom' && phase !== 'build') || time < mgr.nextObjectiveAt) return;
  mgr.nextObjectiveAt = time + OBJECTIVE_EVERY;
  if (mgr.home.id < 0 || mgr.home.setup !== 0 || mgr.homeStrength < OBJECTIVE_HOME) return;
  const o = pickObjective(mgr);
  if (o === null) return;
  // Pass forts shoot and keep a garrison: take more.
  const want = OBJECTIVE_PARTY + (o.kind === 'neutralFort' ? 30 + 2 * m.seen.strengthNear(o.x, o.z, 60, -1, Infinity) : 0);
  if (mgr.homeStrength < want + OBJECTIVE_HOME * 0.5) return;
  const home = mgr.squadsOf(mgr.home, mgr.list);
  party.length = 0;
  let s = 0;
  for (let i = 0; i < home.length && s < want; i++) {
    const sq = home[i]!;
    if (!isFighter(sq) || isFast(sq)) continue;
    party.push(sq);
    s += squadStrength(sq);
  }
  if (s < want * 0.8 || m.slips()) return;
  if (mgr.create(mgr.objective, party, { kind: 'captureObjective', x: o.x, z: o.z }, 1)) {
    mgr.objectiveTarget = o.id;
    mgr.objectiveTried.set(o.id, time);
  }
}

/** The nearest holdable objective near its cities, explored, not held by its side, nearer home than the enemy. */
function pickObjective(mgr: ArmyManager): Objective | null {
  const m = mgr.m;
  const world = m.world;
  const time = world.time;
  let best: Objective | null = null;
  let bestD = Infinity;
  for (let i = 0; i < world.objectives.length; i++) {
    const o = world.objectives[i]!;
    if (!HOLDABLE.has(o.kind) || (o.owner >= 0 && allied(world, m.me, o.owner))) continue;
    const tried = mgr.objectiveTried.get(o.id);
    if (tried !== undefined && time - tried < OBJECTIVE_RETRY) continue;
    if (!world.vision.explored(m.me, o.x, o.z)) continue;
    let home = Infinity;
    const cities = m.forces.cities;
    for (let k = 0; k < cities.length; k++) home = Math.min(home, dist(cities[k]!.x, cities[k]!.z, o.x, o.z));
    if (home > OBJECTIVE_REACH) continue;
    let enemy = Infinity;
    const known = m.seen.cities;
    for (let k = 0; k < known.length; k++) if (known[k]!.live && !known[k]!.neutral) enemy = Math.min(enemy, dist(known[k]!.x, known[k]!.z, o.x, o.z));
    if (enemy < home) continue;
    if (home < bestD) {
      bestD = home;
      best = o;
    }
  }
  return best;
}

function watchObjective(mgr: ArmyManager): void {
  const s = mgr.objective;
  const a = mgr.armyOf(s);
  if (a === undefined || s.setup !== 0) return;
  const m = mgr.m;
  const time = m.world.time;
  // A party sent to defend (or whose order was refused) stays on that job while the incident lasts,
  // then joins the home army. An order just given applies at the next tick.
  const kind = a.order.kind;
  if (kind === 'none' && time - s.since < ORDER_LAG) return;
  if (kind !== 'captureObjective' && kind !== 'retreat') {
    if (!mgr.strat.defending) mgr.merge(s);
    return;
  }
  // The party lost its doctrine's share: it falls back, then joins the home army.
  if (kind === 'captureObjective' && mgr.beaten(s)) {
    mgr.sendHome(s);
    return;
  }
  const o = m.world.getObjective(mgr.objectiveTarget);
  const held = o !== undefined && o.owner >= 0 && allied(m.world, m.me, o.owner);
  if (held || a.order.kind === 'retreat' || time - s.since > OBJECTIVE_MAX) mgr.merge(s);
}

/** A detachment on its way home joins the home army near an own city (or after RETURN_MAX). True once joined. */
function comeHome(mgr: ArmyManager, s: Slot): boolean {
  const time = mgr.m.world.time;
  mgr.centreOf(s, centre);
  if (time - s.returnAt < RETURN_MAX && !nearOwnCity(mgr, centre.x, centre.z)) return false;
  return mgr.merge(s);
}
