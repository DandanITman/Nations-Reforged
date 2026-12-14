// Match history for the post-match screen (docs/TECH.md section 28.4): a sample every HISTORY_PERIOD
// seconds of each player's army, economy, territory and age, plus one when the match is decided.
// Deterministic (driven by the tick count) and allocation free apart from the samples themselves.

import { RESOURCES } from '../data/resources';
import type { World } from './World';

/** Seconds between samples. */
export const HISTORY_PERIOD = 10;

export interface HistorySample {
  time: number;
  /** Index = player id. */
  players: { soldiers: number; gatherRate: number; territory: number; age: number; cities: number }[];
}

export type HistoryEntry = HistorySample['players'][number];

/** Sim tick length (World.SIM_DT; repeated here so history does not import the World at runtime). */
const TICK = 0.05;
/** Ticks between samples. */
const PERIOD_TICKS = Math.round(HISTORY_PERIOD / TICK);

/** Territory cells per player id (scratch, grown when a world has more players). */
let cellCount = new Int32Array(8);
/** Worlds whose final (decided) sample is taken: sampling stops for them. */
const finished = new WeakSet<World>();

/**
 * One sample of the world now. Soldiers counts the living soldiers of military squads (civil units are
 * the economy, not the army); gatherRate is the sum of the per-minute rates of every resource;
 * territory counts the 8 m territory cells owned; cities counts cities held that are not ruined. The
 * neutral side gets an entry of zeros, so the index stays the player id.
 */
export function sampleHistory(world: World): HistorySample {
  const n = world.players.length;
  if (cellCount.length < n) cellCount = new Int32Array(Math.max(n, cellCount.length * 2));
  cellCount.fill(0, 0, n);
  const owner = world.territory.owner;
  for (let i = 0; i < owner.length; i++) {
    const o = owner[i]!;
    if (o >= 0 && o < n) cellCount[o]!++;
  }
  const players: HistoryEntry[] = new Array<HistoryEntry>(n);
  for (let p = 0; p < n; p++) players[p] = { soldiers: 0, gatherRate: 0, territory: 0, age: 0, cities: 0 };
  for (let i = 0; i < n; i++) {
    const info = world.players[i]!;
    const id = info.id;
    if (id < 0 || id >= n || info.neutral === true) continue;
    const e = players[id]!;
    const ps = world.playerStates[id];
    if (ps !== undefined) {
      let rate = 0;
      for (let r = 0; r < RESOURCES.length; r++) rate += ps.rates[RESOURCES[r]!] ?? 0;
      e.gatherRate = Math.round(rate * 10) / 10;
      e.age = ps.age;
    }
    e.territory = cellCount[id]!;
  }
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.type.role !== 'military') continue;
    const e = sq.owner >= 0 && sq.owner < n ? players[sq.owner] : undefined;
    if (e === undefined || world.players[sq.owner]?.neutral === true) continue;
    const list = sq.soldiers;
    let alive = 0;
    for (let i = 0; i < list.length; i++) if (list[i]!.alive) alive++;
    e.soldiers += alive;
  }
  const cities = world.cities;
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i]!;
    if (c.ruined) continue;
    const e = c.owner >= 0 && c.owner < n ? players[c.owner] : undefined;
    if (e !== undefined && world.players[c.owner]?.neutral !== true) e.cities++;
  }
  return { time: world.time, players };
}

/**
 * Record a sample when one is due (called every tick, last): on every HISTORY_PERIOD boundary of the
 * tick count, and once more on the tick the match is decided (World.outcome), after which sampling stops.
 */
export function stepHistory(world: World): void {
  if (finished.has(world)) return;
  const list = world.history;
  if (world.outcome !== null) {
    const last = list[list.length - 1];
    if (last === undefined || last.time < world.time) list.push(sampleHistory(world));
    finished.add(world);
    return;
  }
  if (world.tick % PERIOD_TICKS === 0) list.push(sampleHistory(world));
}
