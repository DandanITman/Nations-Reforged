// Per-world state of field works, engineers and town bells that the contracts do not carry
// (docs/TECH.md section 24.4): dig and disarm jobs, nav cells held by blocking works, when each site
// was last worked on, bells, and the cached wall pieces cover reads. Kept in a WeakMap per world.

import type { Building, Squad } from '../types';
import type { World } from '../World';

/** A squad building field works (Dig In). */
export interface DigJob {
  squad: Squad;
  /** Field work ids it builds, in order. */
  works: number[];
  /** Squad.manualAt when the job was given: a newer direct order ends it. */
  stamp: number;
  /** Engineers: seconds until they may set out again for work out of their men's reach. */
  walkT: number;
}

/** An engineer or scout squad disarming a trap. */
export interface DisarmJob {
  squad: Squad;
  trap: number;
  /** Seconds of work done (engineer seconds). */
  done: number;
  /** Work rate: 1 for engineers, DISARM_SCOUT for scouts. */
  rate: number;
  /** Where it stands to work, and how far from the trap point that may be. */
  standX: number;
  standZ: number;
  reach: number;
  stamp: number;
  /** Seconds until it may ask for a new path. */
  repathT: number;
}

/**
 * A city's ringing bell: the citizens on their way in and the ones inside. Play-test round 10: they
 * shelter in the Town Hall or in a finished own fort near it (the bell's shelter places).
 */
export interface Bell {
  city: number;
  owner: number;
  hall: number;
  /** The Town Hall's place, kept in case the building leaves the world. */
  hallX: number;
  hallZ: number;
  hallRot: number;
  hallD: number;
  /** Shelter places (building ids, the Town Hall first) and their doors, refreshed every sweep. */
  places: number[];
  doorX: number[];
  doorZ: number[];
  /** Squad ids walking to a door, with the manualAt stamp the bell last wrote for each. */
  going: number[];
  stamps: number[];
  /** Seconds until each one on its way may ask for a new path (or look for a place with room). */
  repath: number[];
  /** The place each one on its way runs to: its room is held for it (a reservation). */
  at: number[];
  /** Squad ids sheltered inside a place (Squad.garrison says which). */
  inside: number[];
  /** Squads the player ordered elsewhere while it rings: the bell leaves them alone. */
  excused: number[];
  sweepT: number;
}

export interface FieldState {
  digs: DigJob[];
  disarms: DisarmJob[];
  /** Blocking works on the nav grid: ids and the cells each holds. */
  heldIds: number[];
  heldCells: Int32Array[];
  /** Sim time each site was last worked on, by field work id. */
  workedAt: Map<number, number>;
  /** Sim time each work was razed, by id (debris lingers, then leaves). */
  razedAt: Map<number, number>;
  bells: Bell[];
  /** Wall pieces (wall, gate, tower) for cover, refreshed now and then. */
  pieces: Building[];
  piecesAt: number;
  piecesCount: number;
}

const states = new WeakMap<World, FieldState>();

export function fieldStateOf(world: World): FieldState {
  let st = states.get(world);
  if (st === undefined) {
    st = {
      digs: [],
      disarms: [],
      heldIds: [],
      heldCells: [],
      workedAt: new Map(),
      razedAt: new Map(),
      bells: [],
      pieces: [],
      piecesAt: -Infinity,
      piecesCount: -1,
    };
    states.set(world, st);
  }
  return st;
}

/** Remove item `i` from an unordered list without allocating. */
export function swapRemove<T>(list: T[], i: number): void {
  list[i] = list[list.length - 1]!;
  list.length--;
}
