// Capture and victory (docs/TECH.md section 23.2): the city square and its capture bar (only ground
// inside the city's wall rings counts when it has walls, TECH 30), cities that flip with unrest and a
// capture shield, capitals that are captured once their Town Hall burns down to its broken floor and
// defeat their owner (play-test round 12), patriots, defeat and victory, rebuilding razed
// foundations and water access. The standalone forts' effects live with what they
// change: border territory in sim/cities, supply and healing in the economy's attrition, the
// one-night castle where the economy finishes it. The parts live beside this file; this one runs
// the tick (at 4 Hz, see CAPTURE_TICKS) and exports the API. Play-test round 2: a broken Town Hall
// (hall.ts) starts a capture countdown that needs no general (countdown.ts).

import { CAPTURE } from '../../data/forts';
import type { Command } from '../types';
import type { World } from '../World';
import { atPeace, PEACE_REASON } from '../peace';
import { revealFinishedCastles } from '../economy/castle';
import { stepHall } from './countdown';
import { ringLastBell, stepLastBells } from './lastBell';
import { applyRebuild } from './rebuild';
import { hallBreached, refreshRegion, stepBar, tally } from './square';
import { capOf, captureOf } from './state';
import { ensureWater, stepThirst, stepWater } from './water';

export { rebuildOffer } from './rebuild';
export { findWaterPoint } from './water';
export { hallInfo, hallRepairLock, newHallInfo } from './hall';
export { hallBreached, inSquare } from './square';
export { defeat, flipCity } from './flip';
export { lastBellProblem } from './lastBell';

/** Capture runs every this many ticks (4 Hz) with the time gathered since (bars fill over 30 s). */
export const CAPTURE_TICKS = 5;
/** Sweeps over every building run once a second, on a tick between capture passes. */
const SWEEP_TICKS = 20;
const SWEEP_PHASE = 12;

/** One sim tick of capture: after the economy. */
export function stepCapture(world: World, dt: number): void {
  if (!(dt > 0)) return;
  stepLastBells(world);
  const st = captureOf(world);
  st.acc += dt;
  const tick = world.tick;
  if (tick % SWEEP_TICKS === SWEEP_PHASE) {
    // Border forts razed or changed elsewhere move the borders (a cheap hash when nothing changed),
    // and hidden castles finished outside the economy show themselves.
    world.territory.sync(world.cities, world.buildings);
    revealFinishedCastles(world);
  }
  if (atPeace(world)) {
    // Border growth stays live, but no occupation or water blockade accrues.
    st.acc = 0;
    return;
  }
  if (tick % CAPTURE_TICKS !== 0) return;
  dt = st.acc;
  st.acc = 0;
  const active = st.active;
  const caps = st.caps;
  active.length = 0;
  caps.length = 0;
  const cities = world.cities;
  for (let k = 0; k < cities.length; k++) {
    const city = cities[k]!;
    if (city.ruined || city.migration) continue;
    const cap = capOf(world, st, city);
    const th = world.getBuilding(city.townHall);
    cap.sx = th !== undefined ? th.x : city.x;
    cap.sz = th !== undefined ? th.z : city.z;
    refreshRegion(world, city, cap);
    ensureWater(world, city, cap);
    active.push(city);
    caps.push(cap);
  }
  tally(world, st);
  let anyCut = false;
  for (let k = 0; k < active.length; k++) {
    const city = active[k]!;
    const cap = caps[k]!;
    if (city.ruined) continue;
    if (stepBar(world, city, cap, world.time < cap.bellUntil ? dt * cap.bellBar : dt)) continue;
    if (stepHall(world, city, cap, dt)) continue;
    stepWater(world, city, cap, dt);
    if (city.waterCut) anyCut = true;
  }
  stepThirst(world, st, anyCut, dt);
  active.length = 0;
  caps.length = 0;
}

/** Apply a capture command: rebuild, lastBell. */
export function applyCaptureCommand(world: World, cmd: Command): void {
  if (cmd.kind !== 'rebuild' && cmd.kind !== 'lastBell') return;
  const p = cmd.player;
  if (!Number.isInteger(p) || p < 0 || p >= world.playerStates.length) return;
  if (cmd.kind === 'lastBell') {
    ringLastBell(world, p, cmd.city);
    return;
  }
  applyRebuild(world, p, cmd.city);
}

/**
 * Why `player` cannot capture `city` right now (short UI text), or null when its infantry in the square
 * would fill the bar: shielded, a capital whose Town Hall still stands above its broken floor, defenders
 * in the square.
 */
export function captureProblem(world: World, player: number, city: number): string | null {
  if (atPeace(world)) return PEACE_REASON;
  const c = world.getCity(city);
  if (c === undefined) return 'Unknown city';
  if (c.ruined) return 'The city is in ruins';
  const ps = world.playerStates[player];
  if (ps === undefined) return 'Unknown player';
  const cap = capOf(world, captureOf(world), c);
  if (cap.allied[player] === 1) return c.owner === player ? 'Your own city' : 'An allied city';
  if (ps.defeated) return 'You are out of the match';
  if (world.time < c.shieldUntil) return `Capture shield: ${Math.ceil(c.shieldUntil - world.time)} s`;
  if (c.capital && !hallBreached(world, c)) {
    return `Burn the Town Hall down to ${Math.round(CAPTURE.hallBreakShare * 100)} percent first`;
  }
  if (cap.defenders > 0) return 'Defenders hold the square';
  return null;
}
