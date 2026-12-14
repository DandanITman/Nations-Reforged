// Alerts state the contracts do not carry, kept per world beside it: the event seq read so far, who
// is hostile to whom, cooldowns per kind, player and region, who fired each projectile in flight, the
// attribution context of the events being read, idle squad timers and the income samples.

import { ALERTS, type AlertKind } from '../../data/alerts';
import { hostile } from '../cities/sides';
import type { DeathCause, SimEvent } from '../types';
import type { World } from '../World';
import { LOW_INCOME, PROJ_RING } from './tuning';

/** Index of each death cause in the per-cause context arrays. */
export const CAUSE_INDEX: Record<DeathCause, number> = {
  melee: 0,
  arrow: 1,
  bullet: 2,
  roundshot: 3,
  canister: 4,
  charge: 5,
  attrition: 6,
  sling: 7,
  bolt: 8,
  stone: 9,
  fire: 10,
  trap: 11,
};
const CAUSES = 12;
/** Unresolved shot hits kept per read. */
const PENDING = 64;

/** Income samples kept per player (one window). */
export const INCOME_SLOTS = Math.max(1, Math.round(LOW_INCOME.window / LOW_INCOME.sample));

export interface AlertState {
  /** Newest event seq handled. */
  seq: number;
  /** Players (ids 0 to n - 1). */
  n: number;
  /** 1 at a * n + b when a and b are hostile. */
  foes: Uint8Array;
  /** 1 for players that get spots and alerts (not the neutral side). */
  active: Uint8Array;
  /** Region slots per player: the map's regions plus slot 0 for "no region". */
  slots: number;
  /** Sim time each kind last alerted, per player and region slot. */
  lastAt: Record<AlertKind, Float64Array>;

  // ---- Projectiles in flight: owner by id (a ring) ----
  projId: Int32Array;
  projOwner: Int16Array;

  // ---- Attribution context of the events just read (valid for their own tick only) ----
  /** The soldier a blow or shot just wounded or killed, and its attacker's owner. */
  hitSoldier: number;
  hitOwner: number;
  hitTick: number;
  /** A projectile that just burst or struck ground or a structure (splash and structure hits follow). */
  areaOwner: number;
  areaTick: number;
  /** A structure that just shot (its canister blast follows). */
  structOwner: number;
  structTick: number;
  /** Owner of the newest shot of each death cause this tick. */
  causeOwner: Int16Array;
  causeTick: Int32Array;
  /** Shot hits of this tick with no attacker yet (owner, cause, tick, place), resolved after the read. */
  pendCount: number;
  pendOwner: Int16Array;
  pendCause: Int8Array;
  pendTick: Int32Array;
  pendX: Float64Array;
  pendZ: Float64Array;

  // ---- Idle military squads ----
  idleNext: number;
  /** Per squad id: sim time it went idle (NaN while busy), and 1 once an alert counted it. */
  idleSince: Float64Array;
  idleFlag: Uint8Array;
  /** Per player, from the latest check: idle squads, newly idle ones, and the longest idle (since, squad index). */
  idleCount: Int32Array;
  idleFresh: Int32Array;
  idleBest: Float64Array;
  idleSquad: Int32Array;

  // ---- Income ----
  incomeNext: number;
  /** Total gather rate per minute, INCOME_SLOTS samples per player (a ring). */
  income: Float64Array;
  incomeHead: number;
  incomeLen: number;

  /** The event reader, bound once (no closure per tick). */
  handler: (e: SimEvent) => void;
}

const states = new WeakMap<World, AlertState>();

function lastAtTable(size: number): Record<AlertKind, Float64Array> {
  const t = {} as Record<AlertKind, Float64Array>;
  for (const k of Object.keys(ALERTS) as AlertKind[]) t[k] = new Float64Array(size).fill(-Infinity);
  return t;
}

/** The alerts state of a world, made on first use. `handle` reads one event. */
export function alertsOf(world: World, handle: (world: World, st: AlertState, e: SimEvent) => void): AlertState {
  let st = states.get(world);
  if (st !== undefined) return st;
  const n = world.players.length;
  const foes = new Uint8Array(n * n);
  const active = new Uint8Array(n);
  for (let a = 0; a < n; a++) {
    active[a] = world.players[a]?.neutral === true ? 0 : 1;
    for (let b = 0; b < n; b++) foes[a * n + b] = hostile(world, a, b) ? 1 : 0;
  }
  const slots = world.map.regions.length + 1;
  const created: AlertState = {
    seq: 0,
    n,
    foes,
    active,
    slots,
    lastAt: lastAtTable(n * slots),
    projId: new Int32Array(PROJ_RING),
    projOwner: new Int16Array(PROJ_RING).fill(-1),
    hitSoldier: -1,
    hitOwner: -1,
    hitTick: -1,
    areaOwner: -1,
    areaTick: -1,
    structOwner: -1,
    structTick: -1,
    causeOwner: new Int16Array(CAUSES).fill(-1),
    causeTick: new Int32Array(CAUSES).fill(-1),
    pendCount: 0,
    pendOwner: new Int16Array(PENDING),
    pendCause: new Int8Array(PENDING),
    pendTick: new Int32Array(PENDING),
    pendX: new Float64Array(PENDING),
    pendZ: new Float64Array(PENDING),
    idleNext: 0,
    idleSince: new Float64Array(256).fill(Number.NaN),
    idleFlag: new Uint8Array(256),
    idleCount: new Int32Array(n),
    idleFresh: new Int32Array(n),
    idleBest: new Float64Array(n),
    idleSquad: new Int32Array(n),
    incomeNext: 0,
    income: new Float64Array(n * INCOME_SLOTS),
    incomeHead: 0,
    incomeLen: 0,
    handler: () => {},
  };
  created.handler = (e: SimEvent): void => handle(world, created, e);
  states.set(world, created);
  return created;
}

/** True when a and b are players and hostile. */
export function isFoe(st: AlertState, a: number, b: number): boolean {
  const n = st.n;
  return a >= 0 && b >= 0 && a < n && b < n && st.foes[a * n + b] === 1;
}

/** True when `player` is a player that gets alerts at all (not the neutral side). */
export function alertable(st: AlertState, player: number): boolean {
  return player >= 0 && player < st.n && st.active[player] === 1;
}

/** True when `player` gets spots and alerts now (a player, not the neutral side, not defeated). */
export function canAlert(world: World, st: AlertState, player: number): boolean {
  return alertable(st, player) && world.playerStates[player]?.defeated !== true;
}

/**
 * Push an `alert` event for `owner` unless the same kind sounded for the same key within its cooldown.
 * `key` is the region the cooldown is kept for (-1: one cooldown for the whole player). The event also
 * carries `count` (idle squads; 1 for the other kinds). Returns true when it was pushed.
 */
export function pushAlert(
  world: World,
  st: AlertState,
  kind: AlertKind,
  owner: number,
  region: number,
  x: number,
  z: number,
  count = 1,
  key = region,
): boolean {
  // A capital's capture defeats its owner in the same tick (cityCaptured comes with it): that loss still alerts.
  if (!(kind === 'cityLost' ? alertable(st, owner) : canAlert(world, st, owner))) return false;
  let slot = key + 1;
  if (!(slot >= 0 && slot < st.slots)) slot = 0;
  const table = st.lastAt[kind];
  const i = owner * st.slots + slot;
  if (world.time - table[i]! < ALERTS[kind].cooldown - 1e-9) return false;
  table[i] = world.time;
  const ev = { kind: 'alert' as const, alert: kind, owner, region, x, z, count };
  world.events.push(ev, world.tick);
  return true;
}
