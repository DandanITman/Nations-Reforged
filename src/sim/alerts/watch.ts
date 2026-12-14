// Slow alerts (docs/TECH.md section 24.6, GDD 11): idle military squads and low income. Both are
// checked on their own timers, not every tick.

import { RESOURCES } from '../../data/resources';
import { regionAt } from '../cities';
import type { Squad } from '../types';
import type { World } from '../World';
import { canAlert, INCOME_SLOTS, pushAlert, type AlertState } from './state';
import { IDLE_AFTER, IDLE_CHECK, LOW_INCOME } from './tuning';

/** A military squad with nothing to do: outside any army, not moving, not fighting, no order. */
export function isIdle(sq: Squad): boolean {
  return (
    !sq.destroyed &&
    sq.type.role === 'military' &&
    sq.army === -1 &&
    sq.garrison === -1 &&
    !sq.moving &&
    !sq.engaged &&
    !sq.charging &&
    sq.target === -1 &&
    sq.targetBuilding === -1 &&
    sq.order.kind === 'hold' &&
    !sq.retreating
  );
}

function growIdle(st: AlertState, id: number): void {
  let size = st.idleSince.length * 2;
  while (size <= id) size *= 2;
  const since = new Float64Array(size).fill(Number.NaN);
  since.set(st.idleSince);
  const flag = new Uint8Array(size);
  flag.set(st.idleFlag);
  st.idleSince = since;
  st.idleFlag = flag;
}

/**
 * Once a second: count each player's squads idle for IDLE_AFTER seconds. When some became idle since the
 * last alert, push one `idle` alert (at most once per cooldown) at the longest idle squad, with the count.
 */
export function stepIdle(world: World, st: AlertState): void {
  const now = world.time;
  if (now + 1e-9 < st.idleNext) return;
  st.idleNext = now + IDLE_CHECK;
  const count = st.idleCount;
  const fresh = st.idleFresh;
  const best = st.idleBest;
  const bestSq = st.idleSquad;
  count.fill(0);
  fresh.fill(0);
  best.fill(Infinity);
  bestSq.fill(-1);
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.type.role !== 'military') continue;
    const id = sq.id;
    if (id >= st.idleSince.length) growIdle(st, id);
    const p = sq.owner;
    if (!canAlert(world, st, p) || !isIdle(sq)) {
      st.idleSince[id] = Number.NaN;
      st.idleFlag[id] = 0;
      continue;
    }
    let since = st.idleSince[id]!;
    if (since !== since) {
      since = now;
      st.idleFlag[id] = 0;
    }
    // A direct order (a stop, or a move it has finished) starts the wait again.
    if (sq.manualAt > since) {
      since = sq.manualAt;
      st.idleFlag[id] = 0;
    }
    st.idleSince[id] = since;
    if (now - since + 1e-9 < IDLE_AFTER) continue;
    count[p]!++;
    if (st.idleFlag[id] === 0) fresh[p]!++;
    if (since < best[p]!) {
      best[p] = since;
      bestSq[p] = q;
    }
  }
  for (let p = 0; p < st.n; p++) {
    if (fresh[p] === 0 || bestSq[p]! < 0) continue;
    const sq = squads[bestSq[p]!]!;
    const x = sq.anchor.x;
    const z = sq.anchor.z;
    if (!pushAlert(world, st, 'idle', p, regionAt(world.map, x, z), x, z, count[p]!, -1)) continue;
    // Every squad counted now has been reported.
    for (let q = 0; q < squads.length; q++) {
      const s = squads[q]!;
      if (s.owner !== p || s.id >= st.idleSince.length) continue;
      const since = st.idleSince[s.id]!;
      if (since === since && now - since + 1e-9 >= IDLE_AFTER) st.idleFlag[s.id] = 1;
    }
  }
}

/** Where a player's economy alerts point: the capital, else any own city, else the first own squad. */
function homeOf(world: World, player: number, out: { x: number; z: number; region: number }): boolean {
  const capital = world.getCity(world.player(player).capital);
  const city = capital !== undefined && capital.owner === player ? capital : world.cities.find((c) => c.owner === player && !c.ruined);
  if (city !== undefined) {
    out.x = city.x;
    out.z = city.z;
    out.region = city.region;
    return true;
  }
  const sq = world.squads.find((s) => s.owner === player && !s.destroyed);
  if (sq === undefined) return false;
  out.x = sq.anchor.x;
  out.z = sq.anchor.z;
  out.region = regionAt(world.map, out.x, out.z);
  return true;
}

const home = { x: 0, z: 0, region: -1 };

/**
 * Every LOW_INCOME.sample seconds: each player's total gather rate. A `lowIncome` alert when it fell
 * under half of the window's best and is below LOW_INCOME.below per minute.
 */
export function stepIncome(world: World, st: AlertState): void {
  const now = world.time;
  if (now + 1e-9 < st.incomeNext) return;
  st.incomeNext = now + LOW_INCOME.sample;
  const head = st.incomeHead;
  const len = st.incomeLen;
  for (let p = 0; p < st.n; p++) {
    if (st.active[p] === 0) continue;
    const rates = world.player(p).rates;
    let total = 0;
    for (let r = 0; r < RESOURCES.length; r++) total += rates[RESOURCES[r]!];
    let peak = 0;
    const base = p * INCOME_SLOTS;
    for (let k = 0; k < len; k++) {
      const v = st.income[base + k]!;
      if (v > peak) peak = v;
    }
    st.income[base + head] = total;
    if (now + 1e-9 < LOW_INCOME.warmup || !canAlert(world, st, p)) continue;
    if (total < LOW_INCOME.below && total < LOW_INCOME.fall * peak && homeOf(world, p, home)) {
      pushAlert(world, st, 'lowIncome', p, home.region, home.x, home.z, 1, -1);
    }
  }
  st.incomeHead = (head + 1) % INCOME_SLOTS;
  if (len < INCOME_SLOTS) st.incomeLen = len + 1;
}
