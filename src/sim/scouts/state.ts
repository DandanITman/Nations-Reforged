// Auto Scout bookkeeping (docs/TECH.md section 32, scouts). Lives beside the world in a WeakMap and
// rebuilds itself by replay (the brain runs while replaying), so it is not saved.

import type { Squad } from '../types';
import type { World } from '../World';
import { GRID } from './tuning';

export type ScoutMode = 'none' | 'explore' | 'refresh' | 'flee' | 'ruin';

/** What the brain is doing with one scout. */
export interface ScoutRec {
  owner: number;
  mode: ScoutMode;
  /** The goal it picked, and where its path ends. */
  gx: number;
  gz: number;
  ex: number;
  ez: number;
  /** Grid cell of the goal (explore and refresh), or -1. */
  cell: number;
  /** Sim time the goal was given. */
  at: number;
  /** Shortest route remaining on this ride, and when it last decreased. */
  remaining: number;
  progressAt: number;
  /** Ruin objective id (mode 'ruin'), or -1. */
  ruin: number;
  /** Think on the next tick, out of turn. */
  now: boolean;
  /** Nothing to do: no new pick before this sim time. */
  idleUntil: number;
  /** Runs since it last saw new ground, and until when it rides past soldiers and Free Cities in its way. */
  scares: number;
  braveTo: number;
}

/** Per player: the candidate grid and what its scouts know of danger. */
export interface PlayerScouts {
  cols: number;
  rows: number;
  /** Sim time each grid cell was last seen (cell centre visible), -Infinity when never. */
  seenAt: Float64Array;
  seenTick: number;
  /** Cells given up on (cannot be reached). */
  skip: Set<number>;
  /** Sim time each ruin was last tried. */
  ruinAt: Map<number, number>;
  /** Visible hostile soldiers: x, z pairs. */
  threats: number[];
  threatTick: number;
  /** Seen hostile shooters: x, z, kept distance, 1 for a neutral one (a Free City). */
  danger: number[];
  dangerVersion: number;
  dangerTick: number;
  /** Last tick one of its scouts was on Auto Scout. */
  liveTick: number;
}

export interface ScoutsState {
  /** By squad id, in the order they were made. */
  recs: Map<number, ScoutRec>;
  players: PlayerScouts[];
  picksLeft: number;
  pathsLeft: number;
}

const states = new WeakMap<World, ScoutsState>();

export function scoutsOf(world: World): ScoutsState {
  let st = states.get(world);
  if (st === undefined) {
    st = { recs: new Map(), players: [], picksLeft: 0, pathsLeft: 0 };
    states.set(world, st);
  }
  return st;
}

/** The scout's record, made fresh (thinks at once) when missing. */
export function recOf(st: ScoutsState, sq: Squad): ScoutRec {
  let r = st.recs.get(sq.id);
  if (r === undefined) {
    r = {
      owner: sq.owner, mode: 'none', gx: 0, gz: 0, ex: 0, ez: 0, cell: -1, at: -Infinity,
      remaining: Infinity, progressAt: -Infinity, ruin: -1, now: true, idleUntil: -Infinity, scares: 0, braveTo: -Infinity,
    };
    st.recs.set(sq.id, r);
  }
  return r;
}

export function playerOf(st: ScoutsState, world: World, p: number): PlayerScouts {
  let ps = st.players[p];
  if (ps === undefined) {
    const cols = Math.max(1, Math.floor(world.map.width / GRID));
    const rows = Math.max(1, Math.floor(world.map.depth / GRID));
    ps = {
      cols,
      rows,
      seenAt: new Float64Array(cols * rows).fill(-Infinity),
      seenTick: -1,
      skip: new Set(),
      ruinAt: new Map(),
      threats: [],
      threatTick: -1,
      danger: [],
      dangerVersion: -1,
      dangerTick: -Infinity,
      liveTick: -1,
    };
    st.players[p] = ps;
  }
  return ps;
}
