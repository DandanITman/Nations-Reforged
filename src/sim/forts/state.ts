// Forts state the contracts do not carry, kept per world beside it: the nav cells each piece seals,
// what each piece looked like last tick (to spot gates finishing and pieces falling), the signal
// chains, timers, the plan cache, the plans being made in slices and the Fortify estimates. Everything
// here can be rebuilt from the world's buildings.

import type { FortLayout } from '../../data/forts';
import type { Building, BuildingState } from '../types';
import type { World } from '../World';
import type { FortEstimate } from './estimate';
import type { FortPlan } from './index';
import type { Inside } from './inside';
import type { Shape } from './layouts';
import type { Work } from './work';

/** A wall piece the forts module watches. */
export interface PieceRec {
  id: number;
  /** The piece itself (kept to free its footprint should it leave the world without being freed). */
  b: Building;
  type: 'wall' | 'gate' | 'tower';
  /** Nav cells that seal its stretch of the line (obstacles for walls and towers, gate cells for gates). */
  seal: Int32Array;
  /** State and owner seen last tick. */
  state: BuildingState;
  owner: number;
  /** The seal is on the nav grid now (as obstacles, or as gate cells). */
  blocked: boolean;
  gated: boolean;
}

/** A finished plan: null when no ring fits, `capped` when it took more than PLAN_MAX_STEPS steps. */
export interface PlanEntry {
  sig: number;
  plan: FortPlan | null;
  capped: boolean;
  /** Why no ring fits, in plain words for the Fortify menu ('' with a plan or when unknown; round 16). */
  why: string;
}

/** A plan being made in time slices (TECH 31). */
export interface PlanJob {
  city: number;
  layout: FortLayout;
  /** planSignature when it started; a different one means the city changed and it starts over. */
  sig: number;
  work: Work<FortPlan | null>;
  /** Where the work writes why it found no ring (PlanEntry.why). */
  out: { why: string };
  /** Steps run so far (the step cap counts them, so a capped plan is capped however it is sliced). */
  steps: number;
  /**
   * Sim time until which the forts tick keeps making it (a menu asked for it); for a counted plan, until
   * which it is kept without being asked for again.
   */
  wantUntil: number;
}

export interface FortState {
  pieces: Map<number, PieceRec>;
  /** The same records in a stable order, for allocation-free ticks. */
  list: PieceRec[];
  /** Drawbridge decks keep their own obstacle cells, separate from gate ownership. */
  bridges: Map<number, { b: Building; cells: Int32Array; blocked: boolean }>;
  /** world.buildings.length when untracked pieces were last looked for. */
  scanned: number;
  /** Seconds since the last upkeep payment. */
  upkeepT: number;
  // ---- Signal chains ----
  /** Chain id (lowest member id) of each member building. */
  chainOf: Map<number, number>;
  /** Member building ids in a stable order. */
  members: number[];
  /** Hash of the members when the chains were built. */
  chainSig: number;
  /** Sim time each chain last signalled. */
  lastSignal: Map<number, number>;
  // ---- Plan cache, plans in the making (by `city:layout`) and estimates ----
  plans: Map<string, PlanEntry>;
  jobs: Map<string, PlanJob>;
  /** Plans made a counted number of steps at a time (planStepsFor: an AI's, kept apart so wall time never touches them). */
  counted: Map<string, PlanJob>;
  /**
   * world.tick and city of the last fortifyOffers call (-1 before the first): the same city again with no
   * tick since is a menu refreshed while the game is paused.
   */
  offerTick: number;
  offerCity: number;
  /** Hash of the nav grid round each city (planSignature), until the nav version moves. */
  navSigs: Map<number, { version: number; hash: number }>;
  estimates: Map<string, { sig: number; est: FortEstimate | null; final: boolean }>;
  /** Teikaku's edge test per city, until its hull, Town Hall or the terrain changes (layouts.ts). */
  edges: Map<number, { key: number; shape: Shape | null }>;
  /** Tight and Roomy base shapes bent to the ground, by `city:margin`, until what they read changes (round 16). */
  fits: Map<string, { key: number; shape: Shape }>;
  // ---- Ground inside each walled city (inside.ts) ----
  insides: Map<number, { sig: number; inside: Inside | null }>;
  /** Bumped when the terrain under the nav grid changes (the dam flood), so inside regions are traced again. */
  terrainEpoch: number;
  // ---- Scratch for squad bounds (per world.squads index) ----
  bx: Float64Array;
  bz: Float64Array;
  br: Float64Array;
  boundsTick: number;
  /** Soldiers in a trap's area (scratch). */
  hitSoldiers: number[];
  hitSquads: number[];
}

const states = new WeakMap<World, FortState>();

export function fortsOf(world: World): FortState {
  let st = states.get(world);
  if (st === undefined) {
    st = {
      pieces: new Map(),
      list: [],
      bridges: new Map(),
      scanned: -1,
      upkeepT: 0,
      chainOf: new Map(),
      members: [],
      chainSig: Number.NaN,
      lastSignal: new Map(),
      plans: new Map(),
      jobs: new Map(),
      counted: new Map(),
      offerTick: -1,
      offerCity: -1,
      navSigs: new Map(),
      estimates: new Map(),
      edges: new Map(),
      fits: new Map(),
      insides: new Map(),
      terrainEpoch: 0,
      bx: new Float64Array(64),
      bz: new Float64Array(64),
      br: new Float64Array(64),
      boundsTick: -1,
      hitSoldiers: [],
      hitSquads: [],
    };
    states.set(world, st);
  }
  return st;
}
