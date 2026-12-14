// Burning men (play-test round 10, data/castle.ts BURN). A Watch Fort's fire arrow that strikes a man
// and leaves him standing sets him on fire with chance BURN.ignite (projectiles.ts). He burns for
// BURN.duration seconds: every BURN.tick seconds he takes a wound with chance BURN.wound (play-test
// round 13: half a man's HP off his squad's pool, cause 'fire'; a retreating squad takes less) and may set a
// man of his own squad within BURN.spreadRange alight (chance BURN.spread). Water (shallow or deep,
// not on a bridge) puts him out, and so does death or going inside a building.
// State lives in a WeakMap per world (not saved: saves replay the commands that bought the fire
// arrows). Burning men are kept in the order they caught fire, so replays roll the same. Deterministic:
// world.rng only.

import { BURN } from '../../data/castle';
import { bridgeAt, terrainAt } from '../map/heightfield';
import { TerrainKind } from '../map/types';
import type { Soldier, Squad } from '../types';
import type { World } from '../World';
import { woundSoldier } from './damage';
import type { CombatState } from './state';

/** One man on fire. */
export interface BurningMan {
  so: Soldier;
  sq: Squad;
  /** Seconds of burning left. */
  left: number;
  /** Seconds to his next burn roll. */
  tickT: number;
}

interface BurnState {
  /** In the order they caught fire (a fixed order for replays). */
  list: BurningMan[];
  /** By soldier id. */
  byId: Map<number, BurningMan>;
}

const states = new WeakMap<World, BurnState>();

function burnState(world: World): BurnState {
  let st = states.get(world);
  if (st === undefined) {
    st = { list: [], byId: new Map() };
    states.set(world, st);
  }
  return st;
}

const EMPTY: readonly BurningMan[] = [];

/** Every burning man, without making the state (render reads it; do not change). */
export function burningMen(world: World): readonly BurningMan[] {
  return states.get(world)?.list ?? EMPTY;
}

/** True while soldier `id` burns. Pure read. */
export function isBurning(world: World, id: number): boolean {
  return states.get(world)?.byId.has(id) === true;
}

/** True when (x, z) is in water a burning man can put himself out in (not on a bridge). */
export function inWater(world: World, x: number, z: number): boolean {
  const k = terrainAt(world.map, x, z);
  return (k === TerrainKind.Shallow || k === TerrainKind.Deep) && bridgeAt(world.map, x, z) === null;
}

/**
 * Set `so` of squad `sq` on fire for BURN.duration seconds. False (and nothing changes) when he is
 * dead, inside a building, already burning or standing in water.
 */
export function ignite(world: World, so: Soldier, sq: Squad): boolean {
  if (!so.alive || sq.destroyed || sq.garrison >= 0) return false;
  const st = burnState(world);
  if (st.byId.has(so.id) || inWater(world, so.pos.x, so.pos.z)) return false;
  const m: BurningMan = { so, sq, left: BURN.duration, tickT: BURN.tick };
  st.list.push(m);
  st.byId.set(so.id, m);
  return true;
}

/** A living man of `m`'s squad within BURN.spreadRange who is not burning yet (the nearest), or null. */
function neighbour(st: BurnState, m: BurningMan): Soldier | null {
  const r2 = BURN.spreadRange * BURN.spreadRange;
  const men = m.sq.soldiers;
  let best: Soldier | null = null;
  let bestD = r2;
  for (let i = 0; i < men.length; i++) {
    const o = men[i]!;
    if (!o.alive || o === m.so || st.byId.has(o.id)) continue;
    const dx = o.pos.x - m.so.pos.x;
    const dz = o.pos.z - m.so.pos.z;
    const d = dx * dx + dz * dz;
    if (d <= bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

/**
 * One tick of burning men: each burns down, rolls a wound and a spread every BURN.tick seconds, and
 * goes out when the time is up, in water, dead or inside a building. Men set alight this tick start
 * rolling on the next.
 */
export function stepBurning(world: World, cs: CombatState, dt: number): void {
  const st = states.get(world);
  if (st === undefined || st.list.length === 0) return;
  const list = st.list;
  const rng = world.rng;
  const count = list.length;
  for (let i = 0; i < count; i++) {
    const m = list[i]!;
    const so = m.so;
    if (!so.alive || m.sq.destroyed || m.sq.garrison >= 0 || inWater(world, so.pos.x, so.pos.z)) {
      m.left = 0;
      continue;
    }
    m.left -= dt;
    m.tickT -= dt;
    while (m.tickT <= 1e-9 && so.alive) {
      m.tickT += BURN.tick;
      if (rng.chance(BURN.wound)) {
        // The fire burns from within: no push. Half a man's HP off the squad's pool (round 13, damage.ts).
        woundSoldier(world, cs, so, m.sq, null, 'fire', so.pos.x, so.pos.z, 0);
      }
      if (rng.chance(BURN.spread)) {
        const o = neighbour(st, m);
        if (o !== null) ignite(world, o, m.sq);
      }
    }
  }
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const m = list[i]!;
    if (m.left <= 1e-9 || !m.so.alive) {
      if (st.byId.get(m.so.id) === m) st.byId.delete(m.so.id);
      continue;
    }
    list[n++] = m;
  }
  list.length = n;
}
