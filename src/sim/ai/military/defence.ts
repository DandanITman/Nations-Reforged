// Defence (docs/TECH.md section 25.5): attacks on the AI's land are answered after the difficulty's
// reaction delay (a slip may delay it a think more) by the nearest army that can go: Defend City when
// the threat is in one of its cities, Attack Area around it when it is in a region outside them, Hold Area on
// the spot otherwise. When the home army is too weak for the threat, a wave still nearer home than its
// target is called back (one that is nearer its target pushes on). Once the land is quiet the home army
// goes back to its rally point, a called back wave goes on with its attack, and an objective party that answered joins the home army (detachments.ts).
// Play-test round 8: an enemy army standing just outside one of its cities (a siege staging or camped
// out of tower reach, beyond its territory, so no threat yet) is answered too: after the reaction delay
// the home army takes Defend City there, whose sally rules (armies/orders/defend.ts) decide whether to
// strike out at it or hold the walls. Round 17: an enemy that keeps standing there is attacked once the
// defenders are clearly stronger (breakOut), and a city that fell is taken back at once (retake).

import { ATTACK_AREA } from '../../../data/armies';
import { hallInfo, newHallInfo } from '../../capture/hall';
import { cityRadiusOf } from '../../cities';
import { hostile } from '../../cities/sides';
import { squadStrength } from '../../armies';
import type { ArmyOrder } from '../../types';
import type { ArmyManager, Slot } from './armies';
import { dist } from './ctx';
import type { ArmySighting } from './perception';
import { INTRUDER_STRENGTH } from './tuning';
import { resumeWave } from './waves';

const centre = { x: 0, z: 0 };

/** One think of the defence. */
export function stepDefence(mgr: ArmyManager): void {
  const m = mgr.m;
  const strat = mgr.strat;
  const time = m.world.time;
  if (retake(mgr)) return;
  if (!strat.defending) {
    // A siege outside a city (no threat on its land yet): the home army defends it.
    const sieged = siegeWatch(mgr);
    if (sieged >= 0) {
      answerSiege(mgr, sieged);
      breakOut(mgr, sieged);
      return;
    }
    stands.delete(mgr);
    if (mgr.defendKey === mgr.defendKey) standDown(mgr);
    // A called back wave goes on with its attack, or comes home when it lost too much (asked again at the
    // next think when the budget is short).
    if (mgr.recalled) {
      if (mgr.wave.id < 0 || mgr.wave.returning || resumeWave(mgr)) mgr.recalled = false;
      else mgr.sendHome(mgr.wave);
    }
    return;
  }
  if (time - strat.incidentAt < m.difficulty.reaction) return;
  const t = strat.threat;
  // A city the wave has just taken: its Conquer City guards the square and fights there itself.
  if (t.city >= 0 && t.city === mgr.waveTarget && mgr.wave.id >= 0 && !mgr.wave.returning && !mgr.recalled) return;
  const key = t.road ? ROAD_KEY : t.city >= 0 ? t.city : t.region >= 0 ? 1e6 + t.region : -2;
  // A robbed caravan is worth a sure fight only.
  if (t.road && mgr.homeStrength < t.strength * ROAD_ODDS) {
    if (mgr.defendKey === ROAD_KEY) standDown(mgr);
    return;
  }
  if (key === mgr.defendKey) {
    if (t.city >= 0) breakOut(mgr, t.city);
    escalate(mgr);
    return;
  }
  if (m.slips()) return;
  // Play-test round 11: in the open, Attack Area on a circle around the threat (it took the whole region before).
  const order: ArmyOrder =
    t.city >= 0
      ? { kind: 'defendCity', city: t.city }
      : t.region >= 0 || t.road
        ? { kind: 'attackRegion', x: t.x, z: t.z, r: ATTACK_AREA.ai }
        : { kind: 'holdArea', x: t.x, z: t.z, r: 60 };
  // Nobody at home to send (the economy rings the bell): the wave may be called back; asked again at
  // the next think.
  const by = responder(mgr, t.x, t.z);
  if (by === null) {
    escalate(mgr);
    return;
  }
  if (!mgr.order(by, order)) return;
  if (by === mgr.wave) mgr.recalled = true;
  mgr.defendKey = key;
  mgr.defendOrders++;
  mgr.lastDefendAt = time;
  escalate(mgr);
}

/** The army nearest the threat that can answer: home first, a party, or a wave on its way home. */
function responder(mgr: ArmyManager, x: number, z: number): Slot | null {
  let best: Slot | null = null;
  let bestD = Infinity;
  for (let i = 0; i < mgr.slots.length; i++) {
    const s = mgr.slots[i]!;
    if (s.id < 0 || s.setup === 2 || s.role === 'scout' || s.role === 'raid') continue;
    if (s === mgr.wave && !s.returning) continue;
    // An army that is retreating takes no orders until its squads reach the city.
    const a = mgr.armyOf(s);
    if (a !== undefined && a.order.kind === 'retreat') continue;
    mgr.centreOf(s, centre);
    if (centre.x !== centre.x) continue;
    const d = dist(centre.x, centre.z, x, z) - (s === mgr.home ? HOME_FIRST : 0);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** The home army answers before others this much farther away (m). */
const HOME_FIRST = 200;
/**
 * A wave is called back once at most, for its capital only, when the threat is stronger than RECALL_SHARE x the
 * home army and worth RECALL_WORTH of all its soldiers: weighed against the small guard at home alone, every
 * raid turned the attack round (round 17).
 */
const RECALL_SHARE = 1.2;
const RECALL_WORTH = 0.35;
/** A wave whose capture bar is past this is left to finish. */
const RECALL_CAPTURE = 0.4;

/** Broken Town Hall state of the wave's target (scratch). */
const hall = newHallInfo();

/** The home army cannot hold the capital: call the wave back (unless it is taking its city). */
function escalate(mgr: ArmyManager): void {
  const m = mgr.m;
  const t = mgr.strat.threat;
  if (t.city < 0 || t.city !== m.forces.capital?.id || mgr.recalls > 0 || mgr.recalled || mgr.wave.id < 0 || mgr.wave.returning || mgr.wave.setup !== 0) return;
  if (t.strength <= Math.max(mgr.homeStrength * RECALL_SHARE + 5, m.forces.strength * RECALL_WORTH)) return;
  const city = mgr.waveTarget >= 0 ? m.world.getCity(mgr.waveTarget) : undefined;
  if (city !== undefined && city.capturer === m.me && city.capture > RECALL_CAPTURE) return;
  // A broken Town Hall counting down for this AI is left to finish too (play-test round 2).
  if (city !== undefined && hallInfo(m.world, city, hall) && hall.by === m.me) return;
  // An attack nearer its goal than the threat is pushed through: walking back would lose both fights.
  mgr.centreOf(mgr.wave, centre);
  if (city !== undefined && dist(centre.x, centre.z, city.x, city.z) < dist(centre.x, centre.z, t.x, t.z)) return;
  if (mgr.order(mgr.wave, { kind: 'defendCity', city: t.city })) {
    mgr.recalled = true;
    mgr.recalls++;
    mgr.defendOrders++;
    mgr.lastDefendAt = m.world.time;
  }
}

/** A siege: enemy military seen within this far past an own city's territory (m)... */
const SIEGE_WATCH = 100;
/** ...seen within this long (s), with at least INTRUDER_STRENGTH x this. */
const SIEGE_FRESH = 10;
const SIEGE_STRENGTH = 2;

/** The home army goes for robbers on a road at this many times their strength (ArmyManager.defendKey while it does). */
const ROAD_ODDS = 1.3;
const ROAD_KEY = -3;

/** The defence is over: the home army goes back to its rally point. */
function standDown(mgr: ArmyManager): void {
  mgr.defendKey = Number.NaN;
  mgr.homeOrderAt = -Infinity;
}

/**
 * An enemy army that has stood by a city this long (s) is attacked once the soldiers there are worth BREAK_ODDS x
 * it (a called back wave with them); they go back to the walls when they fall under BREAK_OFF x it. The order
 * follows an enemy that moved BREAK_MOVE (m), every BREAK_EVERY (s) at most.
 */
const BREAK_AFTER = 25;
const BREAK_ODDS = 1.3;
const BREAK_OFF = 0.85;
const BREAK_MOVE = 40;
const BREAK_EVERY = 8;
/** A lost city is taken back at once at this many times the enemy strength seen in it, for this long at most (s). */
const RETAKE_ODDS = 1.2;
const RETAKE_MAX = 240;

/** An enemy army at home holds the next wave back when it is worth this share of the home army. */
const HOME_WORTH = 0.5;

/** Per manager: the city an enemy army stands by, since when, and the attack on it (at NaN while on the walls). */
const stands = new WeakMap<ArmyManager, { city: number; since: number; at: number; x: number; z: number }>();
/** Per manager: the lost city its home army is taking back, and since when. */
const retakes = new WeakMap<ArmyManager, { city: number; since: number }>();

/** The home army (and a wave called back) goes out to the enemy army that stands by `cityId` when it is the stronger. */
function breakOut(mgr: ArmyManager, cityId: number): void {
  const m = mgr.m;
  const time = m.world.time;
  const c = m.world.getCity(cityId);
  let s = stands.get(mgr);
  if (c === undefined) return;
  if (s === undefined || s.city !== cityId) stands.set(mgr, (s = { city: cityId, since: time, at: Number.NaN, x: 0, z: 0 }));
  const r = cityRadiusOf(c) + SIEGE_WATCH;
  let foe: ArmySighting | null = null;
  for (const a of m.seen.armies) if (time - a.at <= SIEGE_FRESH && dist(a.x, a.z, c.x, c.z) <= r && (foe === null || a.strength > foe.strength)) foe = a;
  if (foe === null || time - s.since < BREAK_AFTER) return;
  let own = mgr.homeStrength;
  if (mgr.recalled) for (const sq of mgr.squadsOf(mgr.wave, mgr.list)) own += squadStrength(sq);
  const out = s.at === s.at;
  const all = m.seen.besiegers(c.x, c.z, r, SIEGE_FRESH);
  const go = own >= Math.max(all, foe.strength) * (out ? BREAK_OFF : BREAK_ODDS);
  if (!go && !out) return;
  if (go && out && (time - s.at < BREAK_EVERY || dist(foe.x, foe.z, s.x, s.z) < BREAK_MOVE)) return;
  const order: ArmyOrder = go ? { kind: 'attackRegion', x: foe.x, z: foe.z, r: ATTACK_AREA.ai } : { kind: 'defendCity', city: cityId };
  if (!mgr.order(mgr.home, order)) return;
  if (mgr.recalled) mgr.order(mgr.wave, order);
  mgr.defendKey = cityId;
  s.at = go ? time : Number.NaN;
  s.x = foe.x;
  s.z = foe.z;
  if (!go) s.since = time;
}

/** A city the home army was sent to defend fell: it takes it back while it is the stronger. True while it does. */
function retake(mgr: ArmyManager): boolean {
  const m = mgr.m;
  const world = m.world;
  const time = world.time;
  const now = retakes.get(mgr);
  const id = now?.city ?? mgr.defendKey;
  const c = id >= 0 && id < 1e6 ? world.getCity(id) : undefined;
  const t = mgr.strat.threat;
  const a = mgr.armyOf(mgr.home);
  const wanted = c !== undefined && !c.ruined && hostile(world, m.me, c.owner) && a !== undefined && a.order.kind !== 'retreat' && !(mgr.strat.defending && t.city >= 0 && t.city !== id);
  if (now !== undefined) {
    if (wanted && time - now.since < RETAKE_MAX && !mgr.beaten(mgr.home)) return true;
    retakes.delete(mgr);
    standDown(mgr);
    return false;
  }
  if (!wanted || mgr.homeStrength < RETAKE_ODDS * m.seen.strengthNear(c.x, c.z, cityRadiusOf(c) + 40)) return false;
  const order: ArmyOrder = mgr.homeGeneral ? { kind: 'conquer', city: c.id } : { kind: 'attackRegion', x: c.x, z: c.z, r: ATTACK_AREA.ai };
  if (mgr.order(mgr.home, order)) retakes.set(mgr, { city: c.id, since: time });
  return true;
}

/** An enemy army worth staying for (HOME_WORTH of the home army) was seen by one of its cities, off its own land, within `fresh` s. */
export function foeAtHome(mgr: ArmyManager, fresh: number): boolean {
  const seen = mgr.m.seen;
  const least = Math.max(INTRUDER_STRENGTH * SIEGE_STRENGTH, mgr.homeStrength * HOME_WORTH);
  return mgr.m.forces.cities.some((c) => seen.besiegers(c.x, c.z, cityRadiusOf(c) + SIEGE_WATCH, fresh) >= least);
}

/** Per manager: the city a siege was first seen by, and since when. */
const sieges = new WeakMap<ArmyManager, { city: number; since: number }>();

/** The own city an enemy army stands just outside of (the capital first, else the strongest siege), or -1. */
function siegeWatch(mgr: ArmyManager): number {
  const m = mgr.m;
  const cities = m.forces.cities;
  let best = -1;
  let bestS = INTRUDER_STRENGTH * SIEGE_STRENGTH;
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i]!;
    let s = m.seen.besiegers(c.x, c.z, cityRadiusOf(c) + SIEGE_WATCH, SIEGE_FRESH);
    if (i === 0 && s >= bestS) s = Infinity;
    if (s >= bestS) {
      bestS = s;
      best = c.id;
    }
  }
  const time = m.world.time;
  const cur = sieges.get(mgr);
  if (best < 0) {
    if (cur !== undefined) sieges.delete(mgr);
    return -1;
  }
  if (cur === undefined || cur.city !== best) sieges.set(mgr, { city: best, since: time });
  return best;
}

/** The home army takes Defend City at a besieged city once the reaction delay has passed (a slip may wait a think). */
function answerSiege(mgr: ArmyManager, city: number): void {
  const m = mgr.m;
  const time = m.world.time;
  const at = sieges.get(mgr);
  if (at === undefined || time - at.since < m.difficulty.reaction || mgr.defendKey === city) return;
  const a = mgr.armyOf(mgr.home);
  if (a === undefined || a.order.kind === 'retreat') return;
  if (a.order.kind === 'defendCity' && a.order.city === city) {
    mgr.defendKey = city;
    return;
  }
  if (m.slips()) return;
  if (!mgr.order(mgr.home, { kind: 'defendCity', city })) return;
  mgr.defendKey = city;
  mgr.defendOrders++;
  mgr.lastDefendAt = time;
}
