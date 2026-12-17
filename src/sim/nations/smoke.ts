// Smoke clouds (play-test round 10b, Japan's Metsubushi; data/japan.ts SMOKE): the Iga Shinobi's smoke
// bombs. A cloud stands SMOKE.duration seconds with SMOKE.radius meters. Ranged fire from it or into it
// aims at SMOKE.aim of its chance (combat/ranged.ts), and Shinobi standing in their own side's cloud are
// hidden at once, seen only from SMOKE.spot meters (heroes/index.ts stepStealth). State lives in a
// WeakMap per world (not saved: saves replay the ability commands). Reads are allocation free (they run
// per shot); render reads the list to draw the clouds (render/effects/ArmyEffects.ts).

import { SMOKE } from '../../data/japan';
import type { World } from '../World';

/** One smoke cloud. */
export interface SmokeCloud {
  /** Increasing per world: render draws each cloud once. */
  id: number;
  owner: number;
  x: number;
  z: number;
  /** Sim time it was thrown and the time it is gone. */
  at: number;
  until: number;
}

interface SmokeState {
  list: SmokeCloud[];
  next: number;
}

const states = new WeakMap<World, SmokeState>();
const EMPTY: readonly SmokeCloud[] = [];

function stateOf(world: World): SmokeState {
  let st = states.get(world);
  if (st === undefined) {
    st = { list: [], next: 1 };
    states.set(world, st);
  }
  return st;
}

/** The clouds standing now (render reads it; do not change). */
export function smokeClouds(world: World): readonly SmokeCloud[] {
  return states.get(world)?.list ?? EMPTY;
}

/** Fog-filtered clouds for rendering on a guest. */
export function setReplicaSmoke(world: World, clouds: SmokeCloud[]): void {
  stateOf(world).list = clouds;
}

/** Throw a cloud at (x, z) for `owner`. */
export function addSmoke(world: World, owner: number, x: number, z: number): SmokeCloud {
  const st = stateOf(world);
  const c: SmokeCloud = { id: st.next++, owner, x, z, at: world.time, until: world.time + SMOKE.duration };
  st.list.push(c);
  return c;
}

/** Clouds that ran out are gone (kept in the order thrown, so replays read them the same). */
export function stepSmoke(world: World): void {
  const st = states.get(world);
  if (st === undefined || st.list.length === 0) return;
  const list = st.list;
  let k = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    if (world.time < c.until) list[k++] = c;
  }
  list.length = k;
}

/** The cloud (x, z) stands in, or null. `owner` >= 0: only that player's clouds. */
export function smokeAt(world: World, x: number, z: number, owner = -1): SmokeCloud | null {
  const st = states.get(world);
  if (st === undefined) return null;
  const list = st.list;
  const r2 = SMOKE.radius * SMOKE.radius;
  const time = world.time;
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    if (time >= c.until || (owner >= 0 && c.owner !== owner)) continue;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz <= r2) return c;
  }
  return null;
}

/** Hit chance multiplier of a shot from (sx, sz) at (tx, tz): SMOKE.aim when either end is in smoke. */
export function smokeAim(world: World, sx: number, sz: number, tx: number, tz: number): number {
  const st = states.get(world);
  if (st === undefined || st.list.length === 0) return 1;
  return smokeAt(world, sx, sz) !== null || smokeAt(world, tx, tz) !== null ? SMOKE.aim : 1;
}
