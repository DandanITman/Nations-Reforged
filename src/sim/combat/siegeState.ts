// Siege bookkeeping the contracts do not carry (docs/TECH.md section 23.2): the standing structures
// of this tick, a coarse hash of squad centres for structure fire scans, raised ladders, and per
// squad and per structure timers. Refreshed once per combat tick without allocation.

import { hostile } from '../cities/sides';
import { isStructure, isTarget } from '../structures';
import type { Building, Fieldwork, Squad } from '../types';
import { SpatialHash } from '../units/spatialHash';
import type { World } from '../World';
import type { CombatState } from './state';

/** Cell size of the squad centre hash (m): structure fire reaches 80 to 220 m. */
const SQUAD_CELL = 16;

/**
 * A wall piece opened by standing ladders (one owner at a time): the cells marked as a gate of the
 * owner, and the obstacle references lifted beyond the piece's own footprint (seal cells), which come
 * back when the last ladder falls.
 */
export interface Opening {
  building: Building;
  owner: number;
  /** Ladders standing against it. */
  count: number;
  gateCells: Int32Array;
  freed: Int32Array;
}

/** A siege ladder standing against a wall piece. */
export interface Ladder {
  squad: Squad;
  building: Building;
  owner: number;
  opening: Opening;
  /** Where the ladder's carriage stood when it was raised. */
  fx: number;
  fz: number;
}

/** Per squad siege state, beside the squad. */
export interface SiegeSquad {
  /** The structure target was picked by the squad itself (idle stone engines), not ordered. */
  auto: boolean;
  /** Where the anchor heads for the current structure (cached per target and nav version). */
  goalFor: number;
  goalVersion: number;
  goalX: number;
  goalZ: number;
  /** The goal is a torch thrower's (just outside the footprint) rather than a ranged stand-off. */
  goalTorch: boolean;
  /** Rams: the place at a gate the goal was fixed for (siege.ts ramLane). */
  lane: number;
  /** Ladders: seconds spent raising, and the ladder once it stands. */
  raise: number;
  ladder: Ladder | null;
  /** Rams: seconds to the next blow, -1 when not battering. */
  ramT: number;
  /**
   * The enemy field work an engine was ordered to shoot (orderAttackFieldwork), or -1. Field works are not
   * Buildings, so this is kept apart from Squad.targetBuilding; `workGoal` is the work the goal is for.
   */
  work: number;
  workGoal: number;
  /**
   * Round shot (play-test round 12): the building a gun with a structure target actually lays on and
   * shoots, or -1: an enemy tower shooting at it, else the piece standing in the way of its target,
   * else the target itself. Picked by artillery.ts while the piece is loaded; movement faces it.
   */
  shoot: number;
  /**
   * Round 13b (siegetune): the structure target a gun last looked for a clear line to (siege.ts sideStand),
   * or -1, and whether it is on its way to the side spot it found.
   */
  side: number;
  sideGo: boolean;
}

/** Fire state of one shooting structure. */
export interface Shooter {
  /** Seconds to the next target scan and to the next shot. */
  scanT: number;
  shotT: number;
  /** Target squad id, or -1. */
  target: number;
  /** Town Hall: arrows left in the volley being fired, and the arrows that volley started with. */
  left: number;
  size: number;
}

export interface SiegeState {
  /** Structures standing this tick (sites and finished; isStructure). */
  structures: Building[];
  /** Every attackable building standing this tick (isTarget): splash bursts hurt them all. */
  targets: Building[];
  /** Squad centres this tick: hash item index to squad index in world.squads. */
  squadHash: SpatialHash;
  squadIdx: Int32Array;
  /** Largest squad radius this tick. */
  maxSquadR: number;
  qbuf: Int32Array;
  ladders: Ladder[];
  /** Opened wall pieces by building id. */
  openings: Map<number, Opening>;
  /** Reused point for nearest-footprint queries. */
  pt: { x: number; z: number; nx: number; nz: number };
  /** Squads ordered at a field work (SiegeSquad.work), dropped lazily once they let go of it. */
  workSquads: Squad[];
}

const worldStates = new WeakMap<World, SiegeState>();
const squadStates = new WeakMap<Squad, SiegeSquad>();
const shooterStates = new WeakMap<Building, Shooter>();

export function siegeStateOf(world: World): SiegeState {
  let ss = worldStates.get(world);
  if (ss === undefined) {
    ss = {
      structures: [],
      targets: [],
      squadHash: new SpatialHash(world.map.width, world.map.depth, SQUAD_CELL, 256),
      squadIdx: new Int32Array(256),
      maxSquadR: 0,
      qbuf: new Int32Array(512),
      ladders: [],
      openings: new Map(),
      pt: { x: 0, z: 0, nx: 0, nz: 0 },
      workSquads: [],
    };
    worldStates.set(world, ss);
  }
  return ss;
}

export function siegeOf(sq: Squad): SiegeSquad {
  let s = squadStates.get(sq);
  if (s === undefined) {
    s = { auto: false, goalFor: -1, goalVersion: -1, goalX: 0, goalZ: 0, goalTorch: false, lane: 0, raise: 0, ladder: null, ramT: -1, work: -1, workGoal: -1, shoot: -1, side: -1, sideGo: false };
    squadStates.set(sq, s);
  }
  return s;
}

/** A pure read for sending the ladder animation without initializing non-siege squads. */
export function peekSiege(sq: Squad): SiegeSquad | undefined {
  return squadStates.get(sq);
}

export function shooterOf(b: Building): Shooter {
  let s = shooterStates.get(b);
  if (s === undefined) {
    // Stagger scans across structures.
    s = { scanT: (b.id % 10) * 0.05, shotT: 0, target: -1, left: 0, size: 0 };
    shooterStates.set(b, s);
  }
  return s;
}

/** The structure's fire state if it has one yet (no side effects; save/hash.ts). */
export function peekShooter(b: Building): Shooter | undefined {
  return shooterStates.get(b);
}

/** Refresh the standing structures and the squad centre hash (after combat's prepare). */
export function prepareSiege(world: World, cs: CombatState): SiegeState {
  const ss = siegeStateOf(world);
  const list = ss.structures;
  const all = ss.targets;
  // Filled in place: emptying them first would allocate both again every tick.
  let nl = 0;
  let na = 0;
  const buildings = world.buildings;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if (b.state === 'razed') continue;
    if (isStructure(b)) list[nl++] = b;
    if (isTarget(b)) all[na++] = b;
  }
  list.length = nl;
  all.length = na;
  const hash = ss.squadHash;
  hash.clear();
  let maxR = 0;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sc = cs.scs[q]!;
    if (sc.alive === 0 || squads[q]!.destroyed) continue;
    const k = hash.insert(sc.cx, sc.cz);
    if (k >= ss.squadIdx.length) {
      const grown = new Int32Array(ss.squadIdx.length * 2);
      grown.set(ss.squadIdx);
      ss.squadIdx = grown;
    }
    ss.squadIdx[k] = q;
    if (sc.radius > maxR) maxR = sc.radius;
  }
  ss.maxSquadR = maxR;
  return ss;
}

/**
 * The field work a squad was ordered to shoot, when it can still be: standing and (still) hostile to
 * it. Null otherwise.
 */
export function liveWork(world: World, sq: Squad): Fieldwork | null {
  const id = siegeOf(sq).work;
  if (id === -1) return null;
  const f = world.getFieldwork(id);
  if (f === undefined || f.state === 'razed' || !hostile(world, f.owner, sq.owner)) return null;
  return f;
}

/**
 * The building a gun lays on for its structure target (SiegeSquad.shoot), when it still stands and is
 * hostile to it. Null otherwise.
 */
export function liveShot(world: World, sq: Squad): Building | null {
  const id = siegeOf(sq).shoot;
  if (id === -1) return null;
  const b = world.getBuilding(id);
  if (b === undefined || b.state === 'razed' || !hostile(world, b.owner, sq.owner)) return null;
  return b;
}

/**
 * The building a squad is attacking, when it can still be attacked: standing, not concealed, a
 * target (isTarget: any player building since play-test round 2) and (still) hostile to it: not its
 * own or an ally's. Null otherwise.
 */
export function liveTarget(world: World, sq: Squad): Building | null {
  if (sq.targetBuilding === -1) return null;
  const b = world.getBuilding(sq.targetBuilding);
  if (b === undefined || b.state === 'razed' || b.concealed || !isTarget(b) || !hostile(world, b.owner, sq.owner)) return null;
  return b;
}
