// Defence (docs/TECH.md section 25.5): attacks on the AI's land are answered after the difficulty's
// reaction delay (a slip may delay it a think more) by the nearest army that can go: Defend City when
// the threat is in one of its cities, Attack Area around it when it is in a region outside them, Hold Area on
// the spot otherwise. When the home army is too weak for the threat, the wave is called back (unless
// it is taking its city). Once the land is quiet the home army goes back to its rally point, a called
// back wave comes home, and an objective party that answered joins the home army (detachments.ts).
// Play-test round 8: an enemy army standing just outside one of its cities (a siege staging or camped
// out of tower reach, beyond its territory, so no threat yet) is answered too: after the reaction delay
// the home army takes Defend City there, whose sally rules (armies/orders/defend.ts) decide whether to
// strike out at it or hold the walls.

import { ATTACK_AREA } from '../../../data/armies';
import { hallInfo, newHallInfo } from '../../capture/hall';
import { cityRadiusOf } from '../../cities';
import type { ArmyOrder } from '../../types';
import type { ArmyManager, Slot } from './armies';
import { dist } from './ctx';
import { INTRUDER_STRENGTH } from './tuning';

const centre = { x: 0, z: 0 };

/** One think of the defence. */
export function stepDefence(mgr: ArmyManager): void {
  const m = mgr.m;
  const strat = mgr.strat;
  const time = m.world.time;
  if (!strat.defending) {
    // A siege outside a city (no threat on its land yet): the home army defends it.
    const sieged = siegeWatch(mgr);
    if (sieged >= 0) {
      answerSiege(mgr, sieged);
      return;
    }
    if (mgr.defendKey === mgr.defendKey) {
      mgr.defendKey = Number.NaN;
      mgr.homeOrderAt = -Infinity;
    }
    // A called back wave comes home (asked again at the next think when the budget is short).
    if (mgr.recalled) {
      if (mgr.wave.id >= 0 && !mgr.wave.returning) mgr.sendHome(mgr.wave);
      if (mgr.wave.id < 0 || mgr.wave.returning) mgr.recalled = false;
    }
    return;
  }
  if (time - strat.incidentAt < m.difficulty.reaction) return;
  const t = strat.threat;
  // A city the wave has just taken: its Conquer City guards the square and fights there itself.
  if (t.city >= 0 && t.city === mgr.waveTarget && mgr.wave.id >= 0 && !mgr.wave.returning && !mgr.recalled) return;
  const key = t.city >= 0 ? t.city : t.region >= 0 ? 1e6 + t.region : -2;
  if (key === mgr.defendKey) {
    escalate(mgr);
    return;
  }
  if (m.slips()) return;
  // Play-test round 11: in the open, Attack Area on a circle around the threat (it took the whole region before).
  const order: ArmyOrder =
    t.city >= 0
      ? { kind: 'defendCity', city: t.city }
      : t.region >= 0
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
/** The wave is called back when the threat is stronger than this share of the home army (plus a little). */
const RECALL_SHARE = 1.2;
/** A wave whose capture bar is past this is left to finish. */
const RECALL_CAPTURE = 0.4;

/** Broken Town Hall state of the wave's target (scratch). */
const hall = newHallInfo();

/** The home army cannot hold the threat: call the wave back (unless it is taking its city). */
function escalate(mgr: ArmyManager): void {
  const m = mgr.m;
  const t = mgr.strat.threat;
  if (mgr.recalled || mgr.wave.id < 0 || mgr.wave.returning || mgr.wave.setup !== 0) return;
  if (t.strength <= mgr.homeStrength * RECALL_SHARE + 5) return;
  const city = mgr.waveTarget >= 0 ? m.world.getCity(mgr.waveTarget) : undefined;
  if (city !== undefined && city.capturer === m.me && city.capture > RECALL_CAPTURE) return;
  // A broken Town Hall counting down for this AI is left to finish too (play-test round 2).
  if (city !== undefined && hallInfo(m.world, city, hall) && hall.by === m.me) return;
  const cap = m.forces.capital;
  const target = t.city >= 0 ? t.city : cap !== null ? cap.id : -1;
  if (target < 0) return;
  if (mgr.order(mgr.wave, { kind: 'defendCity', city: target })) {
    mgr.recalled = true;
    mgr.defendOrders++;
    mgr.lastDefendAt = m.world.time;
  }
}

/** A siege: enemy military seen within this far past an own city's territory (m)... */
const SIEGE_WATCH = 100;
/** ...seen within this long (s), with at least INTRUDER_STRENGTH x this. */
const SIEGE_FRESH = 10;
const SIEGE_STRENGTH = 2;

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
    let s = m.seen.strengthNear(c.x, c.z, cityRadiusOf(c) + SIEGE_WATCH, -1, SIEGE_FRESH);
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
