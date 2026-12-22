// Capture state the contracts do not carry (docs/TECH.md section 23.2): per city tallies of who
// stands in the square and at the water point, the water hold timer, and per squad thirst. Kept
// beside the World in a WeakMap, like the economy and combat state.

import { CAPTURE } from '../../data/forts';
import type { City } from '../types';
import type { World } from '../World';
import { allied } from '../cities/sides';
import type { Inside } from '../forts/inside';

/** Per city bookkeeping. */
export interface CityCap {
  id: number;
  /** Owner the `allied` table was built for (rebuilt when the city changes hands). */
  owner: number;
  /** 1 for players allied with the owner (the owner too), 0 for enemies. Index = player id. */
  allied: Uint8Array;
  /** Infantry soldiers of each enemy player in the city square this tick. Index = player id. */
  attackers: Int32Array;
  /** Defending soldiers (owner and allies, military, not routed) in the square this tick. */
  defenders: number;
  /** Square centre this tick (the Town Hall, or the city centre). */
  sx: number;
  sz: number;
  /**
   * The ground inside the city's wall rings (sim/forts), or null without walls: only soldiers on it
   * count in the square (TECH 30). `clip` is the same region while part of the square lies outside it,
   * else null (the plain circle test is exact then); `clipX` and `clipZ` are the square centre it was
   * checked for.
   */
  region: Inside | null;
  clip: Inside | null;
  clipX: number;
  clipZ: number;
  /** The water point has been looked up (City.water holds it, or null when no water is near). */
  waterKnown: boolean;
  /** Water point this tick, NaN when the city has none. */
  wx: number;
  wz: number;
  /** Enemy and defending military soldiers at the water point this tick. */
  waterEnemies: number;
  waterDefenders: number;
  /** Seconds enemies have held the water point with no defenders there. */
  holdT: number;
  /**
   * Broken Town Hall (play-test round 2, TECH 33.x): sim time it broke, NaN while whole. The owner it
   * broke under (a change of hands clears it), the hit's owner waiting to start the countdown (-1 for
   * none), the capturer of the running countdown (-1 for none), its seconds left, seconds the capturer has
   * had nobody within reach, and whether it is paused by defenders in the square.
   */
  hallAt: number;
  hallOwner: number;
  hallHitBy: number;
  hallBy: number;
  hallLeft: number;
  hallAway: number;
  hallPaused: boolean;
  /**
   * The Last Bell (lastBell.ts): until this sim time the countdown runs at `bellClock` of its speed and the
   * capture bar at `bellBar`. `hallTotal` is what the countdown last stood at in full (the UI's bar).
   */
  bellUntil: number;
  bellClock: number;
  bellBar: number;
  hallTotal: number;
  /** Military soldiers of each player within CAPTURE.hallReach of the Town Hall (scratch, broken halls only). */
  near: Int32Array;
}

export interface CaptureState {
  cities: Map<number, CityCap>;
  /** Cities taking part this tick (not ruined) and their bookkeeping, same order (scratch). */
  active: City[];
  caps: CityCap[];
  /** Fatigue floor from thirst per squad id while its city's water is cut. */
  thirst: Float64Array;
  /** Some city's water was cut last pass (thirst needs clearing when the last one is retaken). */
  anyCut: boolean;
  /** Sim time gathered since the last capture pass. */
  acc: number;
}

const states = new WeakMap<World, CaptureState>();

export function captureOf(world: World): CaptureState {
  let st = states.get(world);
  if (st === undefined) {
    st = {
      cities: new Map(),
      active: [],
      caps: [],
      thirst: new Float64Array(64),
      anyCut: false,
      acc: 0,
    };
    states.set(world, st);
  }
  return st;
}

/** The bookkeeping of a city (created on first use), with its ally table current. */
export function capOf(world: World, st: CaptureState, city: City): CityCap {
  let cap = st.cities.get(city.id);
  const n = world.playerStates.length;
  if (cap === undefined) {
    cap = {
      id: city.id,
      owner: -2,
      allied: new Uint8Array(n),
      attackers: new Int32Array(n),
      defenders: 0,
      sx: city.x,
      sz: city.z,
      region: null,
      clip: null,
      clipX: Number.NaN,
      clipZ: Number.NaN,
      waterKnown: false,
      wx: Number.NaN,
      wz: Number.NaN,
      waterEnemies: 0,
      waterDefenders: 0,
      holdT: 0,
      hallAt: Number.NaN,
      hallOwner: -1,
      hallHitBy: -1,
      hallBy: -1,
      hallLeft: Number.NaN,
      hallAway: 0,
      hallPaused: false,
      bellUntil: -1,
      bellClock: 1,
      bellBar: 1,
      hallTotal: CAPTURE.hallCountdown,
      near: new Int32Array(n),
    };
    st.cities.set(city.id, cap);
  }
  if (cap.owner !== city.owner) {
    cap.owner = city.owner;
    for (let p = 0; p < n; p++) cap.allied[p] = allied(world, p, city.owner) ? 1 : 0;
  }
  return cap;
}

/** Make the thirst table cover squad ids below `limit`. */
export function ensureThirst(st: CaptureState, limit: number): void {
  if (limit <= st.thirst.length) return;
  const t = new Float64Array(Math.max(limit, st.thirst.length * 2));
  t.set(st.thirst);
  st.thirst = t;
}
