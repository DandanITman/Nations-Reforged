// Economy state the contracts do not carry: per player cap allowances, rate history and caches;
// per civil unit work bookkeeping; per building work spots; per route paths and alert timers.
// Kept beside the World in a WeakMap and rebuilt on demand, like the movement and combat state.

import type { Vec2 } from '../../core/math';
import { MERCHANTS_PER_RARE, type RareKind } from '../../data/rares';
import { RESOURCES, type Cost, type Resource } from '../../data/resources';
import type { UnitTypeDef } from '../../data/units';
import type { Gear } from '../combat/gear';
import type { Squad } from '../types';
import type { World } from '../World';
import { computeFx } from './fx';
import type { TradeRoad } from './roads';

export const NRES = RESOURCES.length;

/** Index of each resource in the per-player typed arrays (RESOURCES order). */
export const RES_INDEX = Object.fromEntries(RESOURCES.map((r, i) => [r, i])) as Record<Resource, number>;

/** Seconds of rate history (rates are per minute over the last minute). */
export const RATE_WINDOW = 60;

/** What a civil unit is doing about its job, for the economy and for render (civilPhase). */
export const PHASE_IDLE = 0;
export const PHASE_WALK = 1;
export const PHASE_WORK = 2;

export interface CivState {
  /** The current gathering job was ordered explicitly, including Shift-queued work. */
  manualGather: boolean;
  /** Building whose work spot this unit holds, or -1. */
  building: number;
  /** Spot index at that building, or -1. */
  spot: number;
  /** Trade route this caravan runs, or -1. */
  route: number;
  phase: number;
  /** Where the unit works (its spot, or a caravan's leg end). */
  sx: number;
  sz: number;
  /** Seconds until the next path try, and tries made for the current spot. */
  repathT: number;
  tries: number;
  /** A new spot: walk there now, whatever the unit was walking to before. */
  fresh: boolean;
  /** Caravans: 0 heading to the far city, 1 heading back to the market. */
  leg: number;
  /** Caravans: this leg started at the other end, so its arrival pays. */
  legPays: boolean;
  /** A building this unit could not reach, skipped by the governor until avoidUntil. */
  avoid: number;
  avoidUntil: number;
  /** Merchants: rare site (map.rares index) this unit holds, or -1. */
  rare: number;
  /** Woodcutters: the tree (map.trees index) this unit chops, or -1 (trees.ts). */
  tree: number;
  /** Woodcutters: no tree search before this time (none was in reach). */
  treeAt: number;
  /** Woodcutters: a tree this unit could not reach, skipped on the next search, or -1. */
  treeSkip: number;
  /** Woodcutters: when he began to wait for a tree in reach (-1 while he has one). */
  bareSince: number;
  /** Miners: the deposit (map.deposits index) this unit mines at, or -1. */
  deposit: number;
}

export interface BuildingWork {
  /** The squad id holding each work spot, or -1. */
  holder: Int32Array;
  /** The training queue waits on the population cap (refused once per wait). */
  popWait: boolean;
}

export interface RouteState {
  /** Routes to independent towns finish outside the gates, even if the owner changes mid-leg. */
  fair?: boolean;
  /** Free City deliveries clear gradually so a long journey isn't lost to one income bucket. */
  proceeds?: number;
  /** Path from the market door to the far city's door, start point included. */
  path: Vec2[];
  /** Nav grid version the path was planned on (planned again when buildings changed the grid). */
  navVersion: number;
  /** Seconds without a caravan since the last alert. */
  missingT: number;
  /** The dirt road the route's caravans wear (roads.ts); also listed in EconState.roads. */
  road: TradeRoad;
}

/** What a player's research does, worked out once per research (data/techs.ts). */
export interface TechFx {
  cityLimit: number;
  /** Empire-wide bonuses. Extra cities and Libraries do not multiply them. */
  militaryPop: number;
  commercePerMinute: number;
  /** Population and territory radius each city adds on top of its level (Civic; radius also Theocracy, TechDef.borderBonus). */
  popPerCity: number;
  radiusBonus: number;
  /** Gather cap and caravan income multipliers (Commerce). */
  capMul: number;
  caravanMul: number;
  /** Research time, age-up cost and scholar output multipliers (Science). */
  researchMul: number;
  ageCostMul: number;
  scholarMul: number;
  /** Train time multiplier, supply range, out of supply penalty share, skill, accuracy (Military). */
  trainMul: number;
  supplyRange: number;
  noSupply: number;
  skill: number;
  accuracy: number;
  /** Forge tiers (play-test round 10b): the gear every squad fights with, and the cavalry run speed multiplier. */
  gear: Gear;
  cavalryRun: number;
  /** Library upgrades: food and timber, stone and metal gather multipliers; build and repair speed. */
  gatherMul: number;
  mineMul: number;
  buildMul: number;
  /** Gather upgrade lines (bought at the camp, mine or farm): gather multipliers at woodcutter camps, mines and farms. */
  woodLineMul: number;
  mineLineMul: number;
  farmLineMul: number;
  /** Integrity multipliers: every wall piece and Town Hall (Masonry); towers and Town Halls (Hoardings). */
  wallMul: number;
  keepMul: number;
  /** Cavalry train time multiplier (Husbandry); city rest speed (Herbal Medicine). */
  cavalryTrain: number;
  cityHeal: number;
  /** Temple techs: priest speed, healing speed, extra healing reach (m), train time and relic value multipliers. */
  priestSpeed: number;
  priestHeal: number;
  priestReach: number;
  priestTrain: number;
  relicMul: number;
}

/**
 * What a player's housed relics, standing wonders and held landmark give (TECH 26.2 to 26.4), worked
 * out once a second by bonuses.ts. Every field is neutral (1, or 0 for points) without any.
 */
export interface PlayerBonus {
  /** Food and timber gathering multiplier (Sun Disk). */
  gather: number;
  /** Melee skill points on every unit type (War Banner, Great Shrine). */
  skill: number;
  /** Research progress speed multiplier (Star Chart, research wonders, the Observatory landmark). */
  research: number;
  /** Trade income multiplier (Golden Scale, trade wonders). */
  trade: number;
  /** Age-up cost multiplier (Stonehenge). */
  ageCost: number;
  /** Sight multiplier for units and buildings (Lighthouse); the vision module reads it through sightMul. */
  sight: number;
  /** Share by which wounds heal faster in own territory (Healing Spring Stone); 0 = no healing there. */
  homeHeal: number;
  /** Priest train time multiplier, priest healing speed and relic value multipliers (Karnak). */
  priestTrain: number;
  priestHeal: number;
  relic: number;
  /** Integrity multipliers: walls, gates, towers and Town Halls (Tower of London); towers and Town Halls (Iron Crown). */
  walls: number;
  keep: number;
}

/**
 * What the rare resources a player works give (TECH 31, data/rares.ts), worked out once a second by
 * rares.ts. Each kind counts once however many of its sites are worked. Neutral (1, or 0 for
 * skill) without any.
 */
export interface RareBonus {
  /** Kinds held: bit (1 << index in RARE_KINDS) per kind a merchant works now. */
  mask: number;
  /** The same kinds, in RARE_KINDS order. */
  kinds: RareKind[];
  /** Cavalry train time multiplier (Wild Horses). */
  cavalryTrain: number;
  /** Food gathering multiplier (Spices). */
  foodGather: number;
  /** Caravan income multiplier (Silk). */
  tradeIncome: number;
  /** Wealth cap multiplier (Gems). */
  wealthCap: number;
  /** Melee skill points on every unit type (Wine). */
  skill: number;
  /** Multiplier on every gather cap (Salt). */
  allCaps: number;
}

export interface PlayerEcon {
  fx: TechFx;
  /** Relic, wonder and landmark bonuses (bonuses.ts). */
  bonus: PlayerBonus;
  /** Rare resource bonuses (rares.ts). */
  rare: RareBonus;
  /** Kinds whose site an own merchant worked this tick (RareBonus.mask bits). */
  rareHeld: number;
  /** Gather cap per minute from cities and research, before rare bonuses (players.ts refreshPlayer). */
  baseCap: number;
  /** Cap allowance left per resource (refills at cap / 60 per second). */
  allowance: Float64Array;
  /** Sim time until which each resource shows as capped. */
  cappedUntil: Float64Array;
  /** Gathered this tick before caps. */
  pending: Float64Array;
  /** Gathered per second over the last RATE_WINDOW seconds: buckets[sec % 60 * NRES + r]. */
  buckets: Float64Array;
  rateSum: Float64Array;
  /** Whole second the newest bucket belongs to. */
  bucketSec: number;
  /** Unit types with this player's research boosts (skill), by type id. */
  types: Map<string, UnitTypeDef>;
  /** Seconds until the next governor run. */
  govT: number;
  /** Own supply wagon positions this tick, (x, z) pairs. */
  wagons: Float64Array;
  wagonCount: number;
  /**
   * Own finished supply and siege forts this tick (TECH 23.2), (x, z, heals) triples: they supply
   * within STANDALONE.supplyRadius; supply forts (heals 1) also heal wounds like wagons.
   */
  forts: Float64Array;
  fortCount: number;
  /** Population of every queued training item (for repeat). */
  queuedPop: number;
  /** Finished houses counted by the last refreshPlayer (play-test round 6). */
  houses: number;
  /** Border signature (age, finished border buildings) at the last refreshPlayer (play-test round 13, sim/cities/borders.ts). */
  borders: number;
  /** Population counted this tick. */
  pop: number;
}

/** A military squad's rest in an own city (cityHeal.ts). */
export interface CityHealRec {
  /** Rest seconds toward the next heal or refill. */
  t: number;
  /** world.tick of the last visit that found the squad resting, -1 if not. */
  at: number;
  /** That city's id (-1 when it rests in a siege camp). */
  city: number;
  /** The siege camp it rests in (play-test round 5, sim/camps), -1 or absent when none. */
  camp?: number;
  /** Resource that blocked the last refill, or null. */
  need: Resource | null;
}

export interface EconState {
  players: PlayerEcon[];
  civ: WeakMap<Squad, CivState>;
  work: Map<number, BuildingWork>;
  routes: Map<number, RouteState>;
  /** Trade roads, live and fading (roads.ts). */
  roads: TradeRoad[];
  /** Last event seq read for player stats. */
  lastSeq: number;
  /** A death happened this tick (kills are counted from squad kill deltas then). */
  deaths: number;
  lastKills: WeakMap<Squad, number>;
  /** Seconds each wounded soldier has stood near a supply wagon, by soldier id. */
  heal: Float32Array;
  /** City healing and refills per resting military squad (cityHeal.ts). */
  cityHeal: WeakMap<Squad, CityHealRec>;
  /** Path searches left this tick. */
  pathBudget: number;
  startTime: number;
  /** What was paid for sites rebuilt at half price (capture's Rebuild), by building id: their cancel refund. */
  sitePaid: Map<number, Cost>;
  /** Trade routes need a rebuild (cities or markets changed). */
  routesDirty: boolean;
  /** Hash of the cities and finished markets the routes were built from (catches changes made elsewhere). */
  routeSig: number;
  /**
   * Supply depots (map objectives, TECH 26.2) noted once a second: (x, z, radius) triples. Every
   * player's squads near one are supplied and healed like at a supply wagon.
   */
  depots: Float64Array;
  depotCount: number;
  /** Integrity bonus applied to each structure (bonuses.ts): the multiplier and the maxIntegrity it left. */
  integrity: Map<number, { mul: number; max: number }>;
  /**
   * Merchant squad ids holding each rare site, MERCHANTS_PER_RARE slots a site (site x slots + slot),
   * -1 for an empty slot (rares.ts; a table of another size is built again from the merchants' jobs).
   */
  rareHolder: Int32Array;
  /** Bumped when a rare site's holder changes (rareSitesOf caches by economy tick and this). */
  rareVersion: number;
  /**
   * Economy ticks run so far, counted at the start of each. The rare site views cache by it (not by
   * World.tick, which a read between two ticks shares with the next one before its economy runs).
   */
  steps: number;
  /** Scratch for the governor. */
  idle: Squad[];
  slotB: number[];
  slotOpen: number[];
  slotKind: number[];
  /** Builders on each slot (wall pieces spread over a ring), and builders per ring id. */
  slotJobs: number[];
  ringBuilders: Map<number, number>;
}

const states = new WeakMap<World, EconState>();

/** Rare bonuses of a player who works no rare site. */
export function freshRareBonus(): RareBonus {
  return { mask: 0, kinds: [], cavalryTrain: 1, foodGather: 1, tradeIncome: 1, wealthCap: 1, skill: 0, allCaps: 1 };
}

/** Bonuses of a player with no relics, wonders or landmark. */
export function freshBonus(): PlayerBonus {
  return {
    gather: 1,
    skill: 0,
    research: 1,
    trade: 1,
    ageCost: 1,
    sight: 1,
    homeHeal: 0,
    priestTrain: 1,
    priestHeal: 1,
    relic: 1,
    walls: 1,
    keep: 1,
  };
}

function playerEcon(index: number, playerCount: number, fx: TechFx, baseCap: number): PlayerEcon {
  return {
    fx,
    bonus: freshBonus(),
    rare: freshRareBonus(),
    rareHeld: 0,
    baseCap,
    allowance: new Float64Array(NRES).fill(Number.NaN),
    cappedUntil: new Float64Array(NRES).fill(-Infinity),
    pending: new Float64Array(NRES),
    buckets: new Float64Array(RATE_WINDOW * NRES),
    rateSum: new Float64Array(NRES),
    bucketSec: 0,
    types: new Map(),
    // Stagger governor runs across players.
    govT: (index / Math.max(1, playerCount)) * 2,
    wagons: new Float64Array(16),
    wagonCount: 0,
    forts: new Float64Array(12),
    fortCount: 0,
    queuedPop: 0,
    houses: 0,
    borders: 0,
    pop: 0,
  };
}

/** A squad's city rest record if the economy state and the record exist (no side effects; save/hash.ts). */
export function peekCityHeal(world: World, sq: Squad): CityHealRec | undefined {
  return states.get(world)?.cityHeal.get(sq);
}

export function econOf(world: World): EconState {
  let st = states.get(world);
  if (st === undefined) {
    const n = world.playerStates.length;
    st = {
      players: world.playerStates.map((ps, i) => playerEcon(i, n, computeFx(ps), ps.caps.food)),
      civ: new WeakMap(),
      work: new Map(),
      routes: new Map(),
      roads: [],
      lastSeq: world.events.lastSeq,
      deaths: 0,
      lastKills: new WeakMap(),
      heal: new Float32Array(256),
      cityHeal: new WeakMap(),
      pathBudget: 0,
      startTime: world.time,
      sitePaid: new Map(),
      routesDirty: true,
      routeSig: Number.NaN,
      depots: new Float64Array(12),
      depotCount: 0,
      integrity: new Map(),
      rareHolder: new Int32Array((world.map.rares?.length ?? 0) * MERCHANTS_PER_RARE).fill(-1),
      rareVersion: 0,
      steps: 0,
      idle: [],
      slotB: [],
      slotOpen: [],
      slotKind: [],
      slotJobs: [],
      ringBuilders: new Map(),
    };
    states.set(world, st);
  }
  return st;
}

/** The economy state if the sim made one (render reads it without creating it). */
export const peekEcon = (world: World): EconState | undefined => states.get(world);

export function civOf(st: EconState, sq: Squad): CivState {
  let c = st.civ.get(sq);
  if (c === undefined) {
    c = {
      manualGather: false,
      building: -1,
      spot: -1,
      route: -1,
      phase: PHASE_IDLE,
      sx: 0,
      sz: 0,
      repathT: 0,
      tries: 0,
      fresh: false,
      leg: 0,
      legPays: false,
      avoid: -1,
      avoidUntil: -Infinity,
      rare: -1,
      tree: -1,
      treeAt: -Infinity,
      treeSkip: -1,
      bareSince: -1,
      deposit: -1,
    };
    st.civ.set(sq, c);
  }
  return c;
}

/** Make the per-soldier heal timers cover ids below `limit`. */
export function ensureHeal(st: EconState, limit: number): void {
  if (limit <= st.heal.length) return;
  const h = new Float32Array(Math.max(limit, st.heal.length * 2));
  h.set(st.heal);
  st.heal = h;
}
