// What a rung Last Bell (lastBell.ts) leaves running: one BellRun per bell, and the squads it hides. In
// WeakMaps, not saved: saves replay the command. A leaf module, so movement and stealth can read it
// without a cycle. Reads are allocation free (per squad each tick).

import type { Vec2 } from '../../core/math';
import { MUD } from '../../data/lastBell';
import type { NationId } from '../../data/nations';
import { hostile } from '../cities/sides';
import type { Squad, SquadOrder } from '../types';
import type { World } from '../World';

export interface BellRun {
  nation: NationId;
  owner: number;
  city: number;
  /** Who was taking the capital. */
  by: number;
  /** The Town Hall when it rang. */
  x: number;
  z: number;
  at: number;
  until: number;
  /** Steps done (waves of stones, legs of the elephants' run). */
  n: number;
  /** Squads it raised, armed or hid. */
  men: BellMan[];
  /** Where the Great Tent rolls to. */
  goal: Vec2 | null;
}

export interface BellMan {
  sq: Squad;
  /** Building he worked at (England), or -1. */
  job: number;
  /** Way he runs (Khmer), a unit vector, and the order he runs on. */
  dx: number;
  dz: number;
  order: SquadOrder | null;
}

const runs = new WeakMap<World, BellRun[]>();
const gone = new WeakMap<Squad, number>();

export function bellRuns(world: World): BellRun[] {
  let list = runs.get(world);
  if (list === undefined) runs.set(world, (list = []));
  return list;
}

/** Pace of `sq` in the mud of cut dykes: MUD.pace for an enemy of the hall, else 1. */
export function mudPace(world: World, sq: Squad): number {
  const list = runs.get(world);
  if (list === undefined) return 1;
  for (let i = 0; i < list.length; i++) {
    const r = list[i]!;
    if (r.nation !== 'egypt' || world.time >= r.until || !hostile(world, r.owner, sq.owner)) continue;
    const dx = sq.anchor.x - r.x;
    const dz = sq.anchor.z - r.z;
    if (dx * dx + dz * dz <= MUD.radius * MUD.radius) return MUD.pace;
  }
  return 1;
}

/** Squads a bell raised for a moment (loose elephants, citizens with bows): no city sends men into their ranks. */
const loose = new WeakSet<Squad>();
export const setLoose = (sq: Squad, on: boolean): void => void (on ? loose.add(sq) : loose.delete(sq));
export const isLoose = (sq: Squad): boolean => loose.has(sq);

/** Hide a squad from every enemy until `until`, wherever it stands. */
export const vanishUntil = (sq: Squad, until: number): void => void gone.set(sq, until);
/** True while a Last Bell hides the squad. */
export const bellHidden = (sq: Squad, time: number): boolean => time < (gone.get(sq) ?? -Infinity);
