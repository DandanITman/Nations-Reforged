// Objectives state the contracts do not carry (docs/TECH.md section 26): per objective tallies,
// garrison posts and quest loans, priest and scout tasks, raids and gold rushes in progress, the
// event schedule, the dam, and the module's own seeded random stream. Kept beside the World in a
// WeakMap, like the economy and capture state.

import { Rng, hash32 } from '../../core/rng';
import type { MapEvent, Objective } from '../types';
import type { World } from '../World';
import type { Camp, Rob, Trip } from './thieves';

/** A neutral squad standing guard at a post (city-state and neutral fort garrisons). */
export interface Guard {
  squad: number;
  x: number;
  z: number;
  facing: number;
}

/** Per objective bookkeeping. */
export interface ObjRec {
  o: Objective;
  /** Military soldiers of each player in the hold square this pass. Index = player id. */
  inSquare: Int32Array;
  /** Garrison squads and their posts. */
  guards: Guard[];
  /** City-states: the raid of the current quest, or -1. */
  questEvent: number;
  /** City-states: buildings and garrison squads lent to the questing player for the quest. */
  lentBuildings: number[];
  lentSquads: number[];
  /** Seconds the questing player has had no military squad near the city. */
  questAway: number;
  /** Landmark grants given (defenders, battery): player * 16 + age. */
  granted: number[];
  /** Ruins with the reveal reward: sim time its sight ends. */
  revealUntil: number;
  /** Gold mine: the deposit, or -1. */
  deposit: number;
  /** Relic sites: the relic placed here, or -1. */
  relic: number;
  /** Thieves' camps: who stands there and where (thieves.ts). */
  camp: Camp | null;
}

/** A priest or scout walking to do something (pick or house a relic, explore ruins). */
export interface Task {
  kind: 'pick' | 'house' | 'explore';
  squad: number;
  /** Relic id (pick), temple building id (house) or objective id (explore). */
  target: number;
  /** Sim time it was ordered: a later direct order (Squad.manualAt) cancels it. */
  since: number;
  /** Seconds spent at the goal (stealing, exploring). */
  t: number;
  /** Seconds until the next path try. */
  repathT: number;
  /** Path searches in a row that found no way nearer the goal (TASK_FAILS gives up). */
  fails: number;
  /** The nearest to the goal any of its paths has ended (m), and the goal that was measured for. */
  near: number;
  goalX: number;
  goalZ: number;
  /** Auto Scout's own task (sim/scouts): it gives up without a refusal. */
  quiet: boolean;
}

/** A raider wave in progress (announced, active or leaving). */
export interface Raid {
  event: MapEvent;
  /** City-state quest objective id, or -1 for a raid on a player. */
  quest: number;
  /** Player hit (raids), or -1 (quests). */
  player: number;
  /** Age its squads come in, and how many squads come. */
  age: number;
  count: number;
  squads: number[];
  /** Spawn point at the map edge, also the way out. */
  ex: number;
  ez: number;
  /** Where the raid goes. */
  tx: number;
  tz: number;
  /** Sim time raiders turn back (raids), +Infinity until a quest ends. */
  leaveAt: number;
  leaving: boolean;
}

/** A gold rush paying out. */
export interface Rush {
  event: MapEvent;
  /** Wealth per second and what is left to pay. */
  perSec: number;
  left: number;
  endsAt: number;
}

export interface ObjState {
  /** setupObjectives ran: events and neutral sides are live. */
  ready: boolean;
  /** Player id of the neutral side, or -1. */
  neutral: number;
  rng: Rng;
  recs: Map<number, ObjRec>;
  /** Priest and scout tasks, at most one per squad. */
  tasks: Task[];
  raids: Raid[];
  rushes: Rush[];
  /** Sim times of the next player raid and gold rush. */
  nextRaid: number;
  nextRush: number;
  /** Sim time gathered since the last hold pass. */
  holdAcc: number;
  /** Path searches left this tick. */
  pathBudget: number;
  /** Squads whose last walk was blocked (its path ended short): sim time they may search again, by squad id. */
  blocked: Map<number, number>;
  /** Seconds each wounded soldier has stood near a priest, by soldier id. */
  heal: Float32Array;
  /** The priest pass each soldier was last near a priest in (a soldier who walked away starts over). */
  healSeen: Int32Array;
  /** Priest passes run so far (one a second). */
  healPass: number;
  /** Dam: sim time it broke (NaN while standing), the player named for it, and whether the valley flooded. */
  damBrokenAt: number;
  damBy: number;
  flooded: boolean;
  /** Thieves robbing caravans for a player, and the last event they looked at. */
  robs: Rob[];
  robSeq: number;
  /** Thieves on their way off the map, and stolen carts on their way to a town. */
  trips: Trip[];
  /** Holdable objectives this pass (scratch). */
  holdable: ObjRec[];
}

const states = new WeakMap<World, ObjState>();

export function objOf(world: World): ObjState {
  let st = states.get(world);
  if (st === undefined) {
    st = {
      ready: false,
      neutral: -1,
      rng: new Rng(hash32((world.map.seed ^ 0x6f626a73) >>> 0)),
      recs: new Map(),
      tasks: [],
      raids: [],
      rushes: [],
      nextRaid: Infinity,
      nextRush: Infinity,
      holdAcc: 0,
      pathBudget: 0,
      blocked: new Map(),
      heal: new Float32Array(256),
      healSeen: new Int32Array(256),
      healPass: 0,
      damBrokenAt: Number.NaN,
      damBy: -1,
      flooded: false,
      robs: [],
      robSeq: 0,
      trips: [],
      holdable: [],
    };
    states.set(world, st);
  }
  return st;
}

/** Bookkeeping of an objective (created on first use). */
export function recOf(world: World, st: ObjState, o: Objective): ObjRec {
  let rec = st.recs.get(o.id);
  if (rec === undefined) {
    rec = {
      o,
      inSquare: new Int32Array(world.playerStates.length),
      guards: [],
      questEvent: -1,
      lentBuildings: [],
      lentSquads: [],
      questAway: 0,
      granted: [],
      revealUntil: -Infinity,
      deposit: -1,
      relic: -1,
      camp: null,
    };
    st.recs.set(o.id, rec);
  }
  return rec;
}

/** Make the priest heal timers cover soldier ids below `limit`. */
export function ensureHeal(st: ObjState, limit: number): void {
  if (limit <= st.heal.length) return;
  const n = Math.max(limit, st.heal.length * 2);
  const h = new Float32Array(n);
  h.set(st.heal);
  st.heal = h;
  const seen = new Int32Array(n);
  seen.set(st.healSeen);
  st.healSeen = seen;
}
