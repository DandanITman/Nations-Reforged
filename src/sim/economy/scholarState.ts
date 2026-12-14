// What scholars are doing in their city (play-test round 6, economy/scholars.ts): each scholar's
// wander, talk and shelter state, and which scholars shelter in which home building. A leaf (state
// only), so combat's structure fire can read the shelters without an import cycle.

import { SCHOLAR } from '../../data/scholars';
import { UNIT_TYPES } from '../../data/units';
import type { Building, Squad } from '../types';
import type { World } from '../World';

/** Walking to a stop. */
export const SCH_GO = 0;
/** Standing at a stop, reading. */
export const SCH_PAUSE = 1;
/** Walking to another scholar to talk. */
export const SCH_MEET = 2;
/** Talking with another scholar. */
export const SCH_TALK = 3;
/** Running home. */
export const SCH_FLEE = 4;
/** Inside the home building. */
export const SCH_INSIDE = 5;

export interface ScholarMind {
  mode: number;
  /** Sim time a pause or talk ends. */
  until: number;
  /** Scholar this one walks to or talks with (squad id), or -1. */
  partner: number;
  /** Talking group (the id of the scholar it formed round), or -1. */
  group: number;
  /** Sim time of the next danger check. */
  checkAt: number;
  /** Inside: sim time danger was last seen. */
  calmSince: number;
  /** Wounds plus dead men last seen (more means he was hurt). */
  hurt: number;
  /** Seconds to the next path try (a walk that found no path, or the run home). */
  repathT: number;
  /** The new job was seen (a fresh job resets the mind). */
  started: boolean;
  /** Running home: a path to the door is planned. */
  homeward: boolean;
}

interface ScholarWorld {
  /** Home building id to the scholars sheltering inside it (squad ids, in the order they went in). */
  inside: Map<number, number[]>;
  /** Squads walking at the wander pace (put back to full speed when they stop wandering). */
  slowed: Squad[];
  /** Home building id to the sim time its scholars' alarm ends (one saw an enemy, play-test round 10). */
  alarm: Map<number, number>;
}

const minds = new WeakMap<Squad, ScholarMind>();
const worlds = new WeakMap<World, ScholarWorld>();

export function mindOf(sq: Squad): ScholarMind {
  let m = minds.get(sq);
  if (m === undefined) {
    m = { mode: SCH_GO, until: 0, partner: -1, group: -1, checkAt: 0, calmSince: 0, hurt: 0, repathT: 0, started: false, homeward: false };
    minds.set(sq, m);
  }
  return m;
}

/** The scholar's mind if it has one (no side effects; render and UI). */
export const peekMind = (sq: Squad): ScholarMind | undefined => minds.get(sq);

export function scholarWorld(world: World): ScholarWorld {
  let s = worlds.get(world);
  if (s === undefined) {
    s = { inside: new Map(), slowed: [], alarm: new Map() };
    worlds.set(world, s);
  }
  return s;
}

/** Home building id to the scholars inside it, or undefined before any scholar state exists. */
export const shelterHomes = (world: World): ReadonlyMap<number, readonly number[]> | undefined => worlds.get(world)?.inside;

/** Living scholars sheltering in building `b` (0 when none). */
export function scholarsInside(world: World, b: number): number {
  const ids = worlds.get(world)?.inside.get(b);
  if (ids === undefined) return 0;
  let n = 0;
  for (let i = 0; i < ids.length; i++) {
    const sq = world.getSquad(ids[i]!);
    if (sq !== undefined && !sq.destroyed && sq.garrison === b) n++;
  }
  return n;
}

/**
 * The building each scholar was trained at (play-test round 14, training.ts spawnTrained). Sim state
 * that a replay builds again, so a loaded save has it too.
 */
const trainedAt = new WeakMap<Squad, number>();
/** Unit type ids of every nation's scholar. */
const SCHOLAR_IDS = new Set(UNIT_TYPES.filter((u) => u.role === 'scholar').map((u) => u.id));

/** Note that scholar `sq` came out of building `b`. */
export function noteScholarTrained(sq: Squad, b: number): void {
  trainedAt.set(sq, b);
}

/**
 * The building a scholar belongs to: the one he studies at, else the one that trained him (-1 when
 * neither: he never had a job and came from no building).
 */
export function scholarHome(sq: Squad): number {
  const job = sq.job;
  if (job !== null && job.kind === 'gather') return job.building;
  return trainedAt.get(sq) ?? -1;
}

/**
 * Scholars that count against building `b`'s limit (SCHOLAR.perBuilding): its owner's living scholars
 * that belong to it (scholarHome) plus the scholars waiting in its queue.
 */
export function scholarsOfBuilding(world: World, b: Building): number {
  let n = 0;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.owner !== b.owner || sq.destroyed || sq.type.role !== 'scholar') continue;
    if (scholarHome(sq) === b.id) n++;
  }
  const q = b.queue;
  for (let k = 0; k < q.length; k++) if (SCHOLAR_IDS.has(q[k]!.typeId)) n++;
  return n;
}

/** Arrows per volley of a home building with `n` scholars inside (0 with nobody inside). */
export const shelterArrows = (n: number): number => (n > 0 ? 1 + Math.floor(n / SCHOLAR.perArrow) : 0);
