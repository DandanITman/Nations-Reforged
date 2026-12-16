// Delete (play-test round 11): a player pulls down one of its own buildings or dismisses its own squads.
//
// A deleted building is razed at once (it stops working, its footprint opens, its workers stop where they
// stand and a fort's sheltered citizens come out by its door, as for any razed building) but quietly: no
// `buildingRazed`, a `buildingDeleted` instead. It stays a foundation for COLLAPSE_TIME while render shows
// it shaking, sinking and crumbling, then leaves the world with no ruin. No refund, except an unfinished
// site: it gives back what Cancel would (all before work starts, SITE_REFUND_STARTED after). A finished
// Town Hall cannot be deleted (a city lives on its Town Hall; siege fire never razes one either), nor wall
// pieces and ditches (they stand and fall with their ring), map sites and siege camps.
//
// Dismissed squads stop, and each soldier dies over DISMISS_SPREAD seconds (cause 'attrition': no killer,
// no kill credit, no death cry, no alert); bodies stay like any other.
//
// State lives in a WeakMap per World: saves replay the commands, so it is rebuilt by the replay.

import { BUILDINGS } from '../../data/buildings';
import { releaseCombat } from '../combat';
import { killSoldier } from '../combat/damage';
import { combatStateOf } from '../combat/state';
import { refreshBonuses } from '../economy/bonuses';
import { removeEconomyBuilding, sitePriceOf } from '../economy/construction';
import { updateCityLevel } from '../economy/growth';
import { isNeutral, rebuildTerritory, refreshPlayer, refund } from '../economy/players';
import { econOf } from '../economy/state';
import { SITE_REFUND_STARTED } from '../economy/tuning';
import { endJob } from '../economy/work';
import { razeBuilding } from '../structures';
import { orderStop } from '../units/orders';
import type { Building, Command, Squad } from '../types';
import type { World } from '../World';

/** Seconds a deleted building takes to come down before it leaves the world. */
export const COLLAPSE_TIME = 5;
/** Dismissed soldiers die one by one over this many seconds. */
export const DISMISS_SPREAD = 1.2;

/** A building coming down: removed at `end` (sim time). `site`: it was still being built. */
export interface Collapse {
  id: number;
  start: number;
  end: number;
  site: boolean;
}

/** A dismissed soldier and the sim time he falls. */
interface Fall {
  soldier: number;
  squad: number;
  at: number;
}

interface DemolishState {
  /** In the order they were deleted. */
  collapses: Collapse[];
  byId: Map<number, Collapse>;
  falls: Fall[];
  /** Soldier ids already in `falls`. */
  falling: Set<number>;
}

const states = new WeakMap<World, DemolishState>();

function stateOf(world: World): DemolishState {
  let st = states.get(world);
  if (st === undefined) {
    st = { collapses: [], byId: new Map(), falls: [], falling: new Set() };
    states.set(world, st);
  }
  return st;
}

/** The collapse of building `id` while it comes down (render and UI), or undefined. */
export function collapseOf(world: World, id: number): Collapse | undefined {
  return states.get(world)?.byId.get(id);
}

/** True when every living soldier of the squad has been dismissed. */
export function dismissed(world: World, sq: Squad): boolean {
  const st = states.get(world);
  if (st === undefined) return false;
  let any = false;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive) continue;
    if (!st.falling.has(so.id)) return false;
    any = true;
  }
  return any;
}

/** Why `player` cannot delete building `b` ('' when it can). Shared by the sim and the Delete button. */
export function deleteProblem(world: World, player: number, b: Building): string {
  if (b.owner !== player) return 'Not your building';
  if (collapseOf(world, b.id) !== undefined) return 'Already coming down';
  if (b.state === 'razed') return 'Already in ruins';
  const kind = BUILDINGS[b.type].kind;
  if (kind === 'piece' || kind === 'earthwork' || kind === 'bridge') return 'Walls and ditches stand and fall with their ring';
  if (kind === 'site' || kind === 'camp') return 'This cannot be deleted';
  if (b.type === 'town_hall' && b.state === 'done') return 'A city cannot lose its Town Hall';
  return '';
}

/** Own squads of `player` that can be dismissed (living, not guard animals, not already dismissed). */
export function dismissable(world: World, player: number, sq: Squad): boolean {
  return !sq.destroyed && sq.owner === player && sq.type.role !== 'guard' && !dismissed(world, sq);
}

/** Apply a `deleteBuilding` or `deleteSquads` command. A save is untrusted JSON: everything is checked. */
export function applyDeleteCommand(world: World, cmd: Extract<Command, { kind: 'deleteBuilding' | 'deleteSquads' }>): void {
  const p = cmd.player;
  if (!Number.isInteger(p) || p < 0 || p >= world.playerStates.length || isNeutral(world, p)) return;
  if (cmd.kind === 'deleteBuilding') {
    const b = world.getBuilding(cmd.building);
    if (b === undefined) return;
    const why = deleteProblem(world, p, b);
    if (why !== '') {
      world.events.push({ kind: 'refused', owner: p, reason: why }, world.tick);
      return;
    }
    demolish(world, b);
    return;
  }
  if (!Array.isArray(cmd.squadIds)) return;
  const squads: Squad[] = [];
  for (const id of cmd.squadIds) {
    const sq = world.getSquad(id);
    if (sq === undefined || squads.includes(sq) || !dismissable(world, p, sq)) continue;
    squads.push(sq);
  }
  if (squads.length > 0) dismiss(world, squads);
}

/** Pull `b` down: refund a site, stop its workers, raze it quietly and start its collapse. */
function demolish(world: World, b: Building): void {
  const st = econOf(world);
  const site = b.state === 'site';
  if (site) {
    refund(world.player(b.owner), sitePriceOf(st, b), b.progress > 0 ? SITE_REFUND_STARTED : 1);
    st.sitePaid.delete(b.id);
  } else if (b.type === 'house' && world.players[b.owner]?.nation === 'mongols') {
    refund(world.player(b.owner), BUILDINGS.house.cost);
  }
  // Workers and builders stop where they stand, out by the building (the governor finds them new work).
  for (const id of b.workers.slice()) {
    const sq = world.getSquad(id);
    if (sq !== undefined) endJob(world, st, sq, false);
  }
  b.workers.length = 0;
  razeBuilding(world, b, true);
  if (b.type === 'market') st.routesDirty = true;
  if (!site) refreshAfter(world, b);
  const ds = stateOf(world);
  const c: Collapse = { id: b.id, start: world.time, end: world.time + COLLAPSE_TIME, site };
  ds.collapses.push(c);
  ds.byId.set(b.id, c);
  world.events.push({ kind: 'buildingDeleted', building: b.id, owner: b.owner, x: b.x, z: b.z }, world.tick);
}

/** What a finished building gave its owner goes: city level, border territory, wonder bonus, house room. */
function refreshAfter(world: World, b: Building): void {
  const city = world.getCity(b.city);
  if (city !== undefined) updateCityLevel(world, city);
  if (b.type === 'border_fort') rebuildTerritory(world);
  if (b.type === 'wonder') refreshBonuses(world);
  if (b.type === 'house') refreshPlayer(world, b.owner);
}

/** Stop the squads and give each living soldier his moment to fall, spread over DISMISS_SPREAD. */
function dismiss(world: World, squads: Squad[]): void {
  const ds = stateOf(world);
  releaseCombat(world, squads);
  for (const sq of squads) {
    sq.manualAt = world.time;
    sq.jobQueue.length = 0;
    orderStop(sq);
    // A spread that looks random but needs no rng draw (golden ratio steps over the soldiers).
    let k = 0;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive || ds.falling.has(so.id)) continue;
      const f = ((k++ + 1) * 0.6180339887 + sq.id * 0.1234) % 1;
      ds.falls.push({ soldier: so.id, squad: sq.id, at: world.time + f * DISMISS_SPREAD });
      ds.falling.add(so.id);
    }
  }
}

/** One sim tick: dismissed soldiers fall when their moment comes; collapsed buildings leave the world. */
export function stepDemolish(world: World): void {
  const ds = states.get(world);
  if (ds === undefined) return;
  const now = world.time + 1e-9;
  if (ds.falls.length > 0) {
    const cs = combatStateOf(world);
    let w = 0;
    for (let i = 0; i < ds.falls.length; i++) {
      const f = ds.falls[i]!;
      if (now < f.at) {
        ds.falls[w++] = f;
        continue;
      }
      ds.falling.delete(f.soldier);
      const sq = world.getSquad(f.squad);
      if (sq === undefined || sq.destroyed) continue;
      const so = sq.soldiers.find((s) => s.id === f.soldier);
      if (so === undefined || !so.alive) continue;
      // Each falls his own way (golden angle per soldier id): from a point beside him.
      const a = so.id * 2.399963;
      killSoldier(world, cs, so, sq, null, 'attrition', so.pos.x + Math.cos(a), so.pos.z + Math.sin(a), 0);
    }
    ds.falls.length = w;
  }
  if (ds.collapses.length > 0) {
    const st = econOf(world);
    let w = 0;
    for (let i = 0; i < ds.collapses.length; i++) {
      const c = ds.collapses[i]!;
      if (now < c.end) {
        ds.collapses[w++] = c;
        continue;
      }
      ds.byId.delete(c.id);
      const b = world.getBuilding(c.id);
      // Still the foundation it was razed to (a captured one comes down all the same): gone, no ruin.
      if (b === undefined || b.state !== 'razed') continue;
      removeEconomyBuilding(world, st, b);
      if (!c.site) refreshAfter(world, b);
    }
    ds.collapses.length = w;
  }
}
