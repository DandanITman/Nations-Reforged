// Siege camps standing in a world (play-test round 5): one record per general's camp, in the order
// they were pitched (a fixed order for replays). A leaf module (it imports nothing from the sim), so
// city healing and attrition can ask "is this spot in a camp?" without pulling in the camps step.
// Not saved: saves replay the commands, and the camps step rebuilds it.

import { SIEGE_CAMP } from '../../data/camps';
import type { Army, Building } from '../types';
import type { World } from '../World';

export interface CampRec {
  /** A commander's forward camp stays up through his push into this city. */
  siegeCity?: number;
  /** The general's squad id (one camp per general). */
  general: number;
  owner: number;
  /** The camp's 'siege_camp' building. */
  b: Building;
  x: number;
  z: number;
  /** Sim time it was found razed (burned), or NaN. */
  razedAt: number;
}

interface CampState {
  list: CampRec[];
}

const states = new WeakMap<World, CampState>();

export function campState(world: World): CampState {
  let s = states.get(world);
  if (s === undefined) {
    s = { list: [] };
    states.set(world, s);
  }
  return s;
}

/** The camps of a world (do not change; empty when none was ever pitched). */
export function campList(world: World): readonly CampRec[] {
  return states.get(world)?.list ?? NONE;
}
const NONE: readonly CampRec[] = [];

/** The camp of general `id`, or undefined. */
export function campOf(world: World, id: number): CampRec | undefined {
  const list = states.get(world)?.list;
  if (list === undefined) return undefined;
  for (let i = 0; i < list.length; i++) if (list[i]!.general === id) return list[i];
  return undefined;
}

/** True when the camp is pitched (finished and not burned). */
export const campUp = (c: CampRec): boolean => c.b.state === 'done' && c.razedAt !== c.razedAt;

/** A custom rally point takes priority over reinforcing the army that pitched the camp. */
export function campArmy(world: World, b: Building): Army | undefined {
  if (b.type !== 'siege_camp' || b.rally !== null) return undefined;
  const camp = campList(world).find((c) => c.b === b);
  if (!camp || !campUp(camp)) return undefined;
  const general = world.getSquad(camp.general);
  if (!general || general.destroyed || general.owner !== b.owner || general.army < 0) return undefined;
  const army = world.getArmy(general.army);
  return army?.owner === b.owner ? army : undefined;
}

/** The first pitched camp of `owner` whose radius (SIEGE_CAMP.radius) holds (x, z), or null. */
export function campAt(world: World, owner: number, x: number, z: number): Building | null {
  const list = states.get(world)?.list;
  if (list === undefined || list.length === 0) return null;
  const r2 = SIEGE_CAMP.radius * SIEGE_CAMP.radius;
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    if (c.owner !== owner || !campUp(c)) continue;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz <= r2) return c.b;
  }
  return null;
}
