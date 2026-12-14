// Army brain bookkeeping the Army contract does not carry (docs/TECH.md section 24.2): per army its
// order phase, march route and timers; per squad what the brain last told it; per world the think
// schedule, the per-tick search and order budgets, and what each player remembers of enemy squads.
// Everything lives beside the world in a WeakMap and rebuilds itself when missing.

import type { Vec2 } from '../../core/math';
import type { AutoSkill } from '../../data/armies';
import type { Region } from '../map/types';
import type { Army, Squad } from '../types';
import type { World } from '../World';

/** Path search nodes the army brains may expand per tick (route plans and breach checks). */
export const SEARCH_BUDGET = 16000;
/** Most nodes one route search may expand. */
export const ROUTE_NODES = 12000;
/** Squad orders (moves, attacks) the brains may give per tick; the rest wait for the next think. */
export const ORDER_BUDGET = 40;
/**
 * Path search nodes the brains' move orders may expand per tick (play-test round 10, perf). One long
 * search still goes through; the orders after it wait for a later think, so a city's defence orders
 * (sally, patrol, walls) no longer stack three or four long searches into one tick.
 */
export const ORDER_NODES = 12000;
/** Armies that may think out of turn (just ordered) per tick. */
export const EXTRA_THINKS = 3;
/** Stride of think slots between armies (co-prime with the 20 ticks of a think), so they spread out. */
export const PHASE_STRIDE = 7;
/** Seconds an enemy squad seen and then lost in fog is remembered at its last-seen spot. */
export const MEMORY_TIME = 45;

/** What the brain last told a squad. */
export interface SquadRec {
  kind: 'none' | 'move' | 'attack' | 'building';
  /** Goal it was sent to (move), and where its path ended (the reachable point nearest the goal). */
  gx: number;
  gz: number;
  ex: number;
  ez: number;
  facing: number;
  /** Squad (attack) or building (structure attack) target id. */
  target: number;
  /** Sim time of the order (the player's override after this time wins for ARMY.overrideHold). */
  at: number;
  /** Order serial of the army when this squad was told to dig in (-1: not yet). */
  dug: number;
  /** City guards: sim time this squad next may dig in at its post on its own (orders/city.ts). */
  digAt: number;
  /** Conquer City archers: the support spot key their free pavises were laid for (orders/assault.ts), NaN: none. */
  pavise: number;
  /** March legs: the squad is out of the box (just joined, lagging) and sprints to its slot without setting the pace (march.ts). */
  stray: boolean;
  /** Army the record belongs to (a squad moved to another army starts afresh). */
  army: number;
}

/** An enemy squad a player sees now, or saw recently (GDD 10.5: the brain knows nothing else). */
export interface Contact {
  id: number;
  sq: Squad;
  /** Anchor now (visible) or where it was last seen. */
  x: number;
  z: number;
  /** Sim time last seen. */
  t: number;
  alive: number;
  strength: number;
  visible: boolean;
  military: boolean;
  cavalry: boolean;
  ranged: boolean;
  /** Siege engine or field gun crew. */
  siege: boolean;
  caravan: boolean;
}

/** One army's brain. */
export interface Brain {
  army: number;
  /** Think slot: the army thinks on ticks where (tick % thinkTicks) equals it. */
  slot: number;
  /** Think on the next tick (a new order). */
  now: boolean;
  /** Bumped on every new order. */
  serial: number;
  /** Newly joined squads still on their way to the existing formation. */
  joining: Set<number>;
  /** Order-specific phase and when it started. */
  phase: string;
  phaseAt: number;
  // ---- March ----
  march: 'none' | 'gather' | 'march' | 'arrived';
  goalX: number;
  goalZ: number;
  /** Planned route from the start point to the goal (start first), cumulative lengths, total length. */
  route: Vec2[];
  cum: number[];
  routeLen: number;
  /** NavGrid.version the route was planned against. */
  routeVersion: number;
  /** Distance along the route of the current leg's box, and when it was given. */
  legS: number;
  legAt: number;
  gatherAt: number;
  /** Final facing at the goal, NaN for along the route. */
  goalFacing: number;
  /** Reused points for Army.path. */
  pathPool: Vec2[];
  // ---- Orders ----
  /** Patrol point, chain city index. */
  idx: number;
  /** Front line: push distance (m), the time of the last push, and the outward side (+1 right, -1 left). */
  push: number;
  pushAt: number;
  side: number;
  /** Conquer and Siege: the city, and whether its square can be reached (with the nav version and time). */
  city: number;
  reach: boolean;
  reachVersion: number;
  reachAt: number;
  stageX: number;
  stageZ: number;
  /** Conquer: when healing started, and when waiting for the engines to break towers first started. */
  healAt: number;
  towersAt: number;
  /** Time a usable opening first appeared. Siege can also send one squad to cut water. */
  openingAt: number;
  waterGuard: number;
  /** Conquer: the storm on the defenders is under way (it holds on at a lower strength ratio). */
  storm: boolean;
  /** Conquer: the wall piece the engines bring down (-1: none picked yet), and when the storm began (NaN: not yet). */
  breachId: number;
  /** Troops have been released to work on the wall. New sightings must not recall them. */
  wallCommitted: boolean;
  stormAt: number;
  /** Escort: where the escorted squad stood when the stations were laid out. */
  baseX: number;
  baseZ: number;
  /** Auto Scout: vision cells given up on (unreachable). */
  skip: Set<number>;
  /** Sim time each general skill was last asked for. */
  castAt: Record<AutoSkill, number>;
  /** Squads the brain gave attack orders this think. */
  attacking: number;
  // ---- Rally (rally.ts) ----
  /** The general's pre-battle rally: its stage, and the order serial it belongs to (once per order). */
  rally: RallyStage;
  rallySerial: number;
  /** Start of the current stage, and of the ride (attacks on the army after it cancel the rally). */
  rallyAt: number;
  rallyStart: number;
  /** An order handler asked for the rally during this think (one that did not ends it). */
  rallyAsked: boolean;
  /** Ride leg: 0 the flank, 1 the lane start, 2 along the lane, 3 the wheel, 4 to the point spot; 6 pointing, 7 cheered. */
  rallyLeg: number;
  /** The general squad riding, its speed multiplier before the ride and the one the ride set. */
  rallyGen: number;
  rallyMult: number;
  rallyRide: number;
  /** Facing toward the target. */
  rallyF: number;
  /** Waypoints (x, z each): the flank, lane start, lane end, the wheel, the point spot. */
  rallyPts: number[];
  /** Squads to pass, their pass points and reach (x, z, r per squad) and when their cheer starts (NaN: not yet). */
  rallySquads: number[];
  rallyPass: number[];
  rallyCheer: number[];
}

/** Stages of the rally: none yet, waiting for the army to form up, the ride, the point, done for this order. */
export type RallyStage = 'none' | 'form' | 'ride' | 'point' | 'done';

interface PlayerMemory {
  /** Enemy squads seen, by squad id, and the same contacts as a list (iteration without allocation). */
  seen: Map<number, Contact>;
  all: Contact[];
  /** Current contacts (visible or remembered), the tick they were scanned and the owner's vision version then. */
  list: Contact[];
  tick: number;
  version: number;
}

export interface ArmiesState {
  brains: Map<number, Brain>;
  recs: WeakMap<Squad, SquadRec>;
  /** Event cursor (unitTrained for reinforcements). */
  seq: number;
  nextSlot: number;
  /** Budgets of the current tick. */
  tick: number;
  searchLeft: number;
  ordersLeft: number;
  /** Path search nodes left for move orders this tick (ORDER_NODES). */
  pathLeft: number;
  extraLeft: number;
  memory: PlayerMemory[];
  regions: Map<number, Region> | null;
  /** Half the distance from each region's centre to the nearest other centre (m). */
  regionR: Map<number, number>;
  /**
   * Attack Area groups (play-test round 11, groups.ts): squads outside armies on an Attack Area order,
   * each run by the army brain as an army that is not in World.armies. Ids are negative (-1, -2, ...).
   */
  groups: Army[];
  groupSeq: number;
}

const states = new WeakMap<World, ArmiesState>();

export function armiesOf(world: World): ArmiesState {
  let st = states.get(world);
  if (st === undefined) {
    st = {
      brains: new Map(),
      recs: new WeakMap(),
      seq: world.events.lastSeq,
      nextSlot: 0,
      tick: -1,
      searchLeft: SEARCH_BUDGET,
      ordersLeft: ORDER_BUDGET,
      pathLeft: ORDER_NODES,
      extraLeft: EXTRA_THINKS,
      memory: [],
      regions: null,
      regionR: new Map(),
      groups: [],
      groupSeq: 0,
    };
    states.set(world, st);
  }
  return st;
}

/** Reset the per-tick budgets when a new tick starts. */
export function startTick(world: World, st: ArmiesState): void {
  if (st.tick === world.tick) return;
  st.tick = world.tick;
  st.searchLeft = SEARCH_BUDGET;
  st.ordersLeft = ORDER_BUDGET;
  st.pathLeft = ORDER_NODES;
  st.extraLeft = EXTRA_THINKS;
}

/** The brain of army `id`, made on first use. */
export function brainOf(st: ArmiesState, id: number, thinkTicks: number): Brain {
  let b = st.brains.get(id);
  if (b === undefined) {
    b = {
      army: id,
      slot: st.nextSlot % thinkTicks,
      now: false,
      serial: 0,
      joining: new Set(),
      phase: '',
      phaseAt: 0,
      march: 'none',
      goalX: Number.NaN,
      goalZ: Number.NaN,
      route: [],
      cum: [],
      routeLen: 0,
      routeVersion: -1,
      legS: 0,
      legAt: 0,
      gatherAt: 0,
      goalFacing: Number.NaN,
      pathPool: [],
      idx: 0,
      push: 0,
      pushAt: 0,
      side: 0,
      city: -1,
      reach: false,
      reachVersion: -1,
      reachAt: -Infinity,
      stageX: 0,
      stageZ: 0,
      healAt: 0,
      towersAt: Number.NaN,
      openingAt: Number.NaN,
      waterGuard: -1,
      storm: false,
      breachId: -1,
      wallCommitted: false,
      stormAt: Number.NaN,
      baseX: Number.NaN,
      baseZ: Number.NaN,
      skip: new Set(),
      castAt: { rally: -Infinity, inspire: -Infinity, forcedMarch: -Infinity },
      attacking: 0,
      rally: 'none',
      rallySerial: -1,
      rallyAt: 0,
      rallyStart: 0,
      rallyAsked: false,
      rallyLeg: 0,
      rallyGen: -1,
      rallyMult: 1,
      rallyRide: 1,
      rallyF: 0,
      rallyPts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      rallySquads: [],
      rallyPass: [],
      rallyCheer: [],
    };
    st.nextSlot += PHASE_STRIDE;
    st.brains.set(id, b);
  }
  return b;
}

/** Forget the order state (a new order): phase, march, per-order fields. The think slot stays. */
export function resetBrain(b: Brain, time: number): void {
  b.now = true;
  b.serial++;
  b.joining.clear();
  b.phase = '';
  b.phaseAt = time;
  clearMarch(b);
  b.idx = 0;
  b.push = 0;
  b.pushAt = time;
  b.side = 0;
  b.city = -1;
  b.reach = false;
  b.reachVersion = -1;
  b.reachAt = -Infinity;
  b.healAt = 0;
  b.towersAt = Number.NaN;
  b.openingAt = Number.NaN;
  b.waterGuard = -1;
  b.storm = false;
  b.breachId = -1;
  b.wallCommitted = false;
  b.stormAt = Number.NaN;
  b.baseX = Number.NaN;
  b.baseZ = Number.NaN;
  b.skip.clear();
}

/** Forget the march (a new goal). */
export function clearMarch(b: Brain): void {
  b.march = 'none';
  b.goalX = Number.NaN;
  b.goalZ = Number.NaN;
  b.route.length = 0;
  b.cum.length = 0;
  b.routeLen = 0;
  b.routeVersion = -1;
  b.legS = 0;
  b.legAt = 0;
  b.gatherAt = 0;
  b.goalFacing = Number.NaN;
}

/** Set the brain's phase (and its start time) when it changes. */
export function setPhase(b: Brain, phase: string, time: number): void {
  if (b.phase === phase) return;
  b.phase = phase;
  b.phaseAt = time;
}

/** The brain's record of a squad, made (or reset for a new army) on demand. */
export function recOf(st: ArmiesState, sq: Squad): SquadRec {
  let r = st.recs.get(sq);
  if (r === undefined) {
    r = { kind: 'none', gx: 0, gz: 0, ex: 0, ez: 0, facing: 0, target: -1, at: -Infinity, dug: -1, digAt: -Infinity, pavise: Number.NaN, stray: false, army: sq.army };
    st.recs.set(sq, r);
  } else if (r.army !== sq.army) {
    clearRec(r);
    r.dug = -1;
    r.digAt = -Infinity;
    r.pavise = Number.NaN;
    r.stray = false;
    r.army = sq.army;
  }
  return r;
}

/** Forget the last order given to a squad (it is told afresh next time). */
export function clearRec(r: SquadRec): void {
  r.kind = 'none';
  r.target = -1;
  r.at = -Infinity;
}

/** Memory of player `p`, made on demand. */
export function memoryOf(st: ArmiesState, p: number): PlayerMemory {
  let m = st.memory[p];
  if (m === undefined) {
    m = { seen: new Map(), all: [], list: [], tick: -1, version: -1 };
    st.memory[p] = m;
  }
  return m;
}

/** Region by id (the map's regions do not change). */
export function regionById(world: World, st: ArmiesState, id: number): Region | undefined {
  if (st.regions === null) {
    st.regions = new Map();
    for (const r of world.map.regions) st.regions.set(r.id, r);
  }
  return st.regions.get(id);
}

/** About how far a region reaches from its centre: half the way to the nearest other region centre (m). */
export function regionRadius(world: World, st: ArmiesState, id: number): number {
  let r = st.regionR.get(id);
  if (r !== undefined) return r;
  const me = regionById(world, st, id);
  r = Math.min(world.map.width, world.map.depth) * 0.25;
  if (me !== undefined) {
    let best = Infinity;
    for (const o of world.map.regions) if (o.id !== id) best = Math.min(best, Math.hypot(o.x - me.x, o.z - me.z));
    if (best < Infinity) r = best * 0.5;
  }
  st.regionR.set(id, r);
  return r;
}
