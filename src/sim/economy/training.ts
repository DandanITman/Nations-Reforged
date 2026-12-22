import { westernTraining } from '../nations/western';
import { easternTrainMul, easternEnqueued } from '../nations/eastern';
import { program } from '../nations/projects';
// Training (docs/TECH.md sections 22.2 and 23.1, GDD 6.6): queues paid when an item is queued
// (refunded on cancel), train time (15 percent less with Military 2), a queue that waits at the
// population cap, repeat while affordable and under the cap, new squads walking out to the rally
// point, and the extras trained beside the line units (rams, the Warwolf one at a time).
//
// Play-test round 14: scholars take no population (they never wait at the cap), and a building trains
// no more scholars once SCHOLAR.perBuilding belong to it (scholarState.ts scholarsOfBuilding).

import { ageDef } from '../../data/ages';
import { BUILDINGS } from '../../data/buildings';
import { trainingLines, campRoster, EXTRA_UNITS, keptTrainable, trainsExtra, type ExtraUnit } from '../../data/roster';
import { SCHOLAR } from '../../data/scholars';
import type { Cost } from '../../data/resources';
import { UNIT_TYPES, type UnitTypeDef } from '../../data/units';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { joinArmy } from '../armies/members';
import { campArmy } from '../camps/state';
import { heroWait } from '../heroes';
import { buildingTrainMul, signatureCostMul, signatureTrainMul } from '../signature/state';
import { missing, nationOf, pay, scaleCost, spawnFor } from './players';
import { isCavalry } from './rares';
import { noteScholarTrained, scholarsOfBuilding } from './scholarState';
import { econOf, type EconState } from './state';
import { FULL_STORE, sealed } from '../nations/easternRules';
import { assignRoute, autoAssignCaravan, freeCityRoute } from './trade';
import { DOOR_WALK } from './tuning';
import { doorOf, walkTo, workOf } from './work';

const byId = new Map(UNIT_TYPES.map((u) => [u.id, u]));
const extraById = new Map(EXTRA_UNITS.map((e) => [e.id, e]));
const door = { x: 0, z: 0 };

/** Unit type by id, or undefined for an unknown id (commands carry untrusted ids). */
export const unitType = (id: string): UnitTypeDef | undefined => byId.get(id);

/** The extra unit entry of a type id (EXTRA_UNITS: rams, the Warwolf), or undefined for line and civil units. */
export const extraOf = (id: string): ExtraUnit | undefined => extraById.get(id);

/** How many of `typeId` a player has alive plus queued at any of their buildings (extra unit limits). */
export function unitsAliveOrQueued(world: World, player: number, typeId: string, buildings = world.buildings): number {
  let n = 0;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.owner === player && !sq.destroyed && sq.type.id === typeId) n++;
  }
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if (b.owner !== player) continue;
    const q = b.queue;
    for (let k = 0; k < q.length; k++) if (q[k]!.typeId === typeId) n++;
  }
  return n;
}

/** Why an extra unit cannot be trained at `b` now, or ''. */
function extraProblem(world: World, b: Building, type: UnitTypeDef, extra: ExtraUnit, buildings: Building[]): string {
  const def = BUILDINGS[b.type];
  if (!trainsExtra(b.type, extra)) return `${def.name} cannot train that`;
  const ps = world.player(b.owner);
  if (ps.age < extra.minAge) return `Needs the ${ageDef(extra.minAge).name}`;
  if (ps.age > extra.maxAge) return 'No longer available';
  // A fallen hero (sim/heroes) can be trained again only after a wait.
  const wait = type.special === 'hero' ? heroWait(world, b.owner, type.id) : 0;
  if (wait > 0) return `Ready again in ${Math.ceil(wait)} s`;
  const limit = extra.limitByAge !== undefined ? (extra.limitByAge[ps.age] ?? 0) : extra.limit;
  if ((limit > 0 || extra.limitByAge !== undefined) && unitsAliveOrQueued(world, b.owner, type.id, buildings) >= limit) {
    return limit === 1 ? `Only one ${type.name} at a time` : `Only ${limit} ${type.name} at a time`;
  }
  return '';
}

/**
 * The unique unit a city-state's Town Hall trains for whoever owns it (GDD 12.2: CITY_STATE_UNITS,
 * kept on its Objective.unit), or null when `b` is not a city-state's Town Hall.
 */
export function uniqueUnitAt(world: World, b: Building): string | null {
  if (b.type !== 'town_hall' || b.city < 0) return null;
  const list = world.objectives;
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o.kind === 'cityState' && o.city === b.city && o.unit !== '') return o.unit;
  }
  return null;
}

/** Why `b` cannot train `typeId` for its owner now, or '' when it can (cost and population aside). */
export function trainProblem(world: World, b: Building, typeId: string, buildings = world.buildings): string {
  const type = unitType(typeId);
  if (type === undefined) return 'Unknown unit';
  const def = BUILDINGS[b.type];
  if (b.state !== 'done') return 'Not built yet';
  if (sealed(b)) return FULL_STORE;
  const ps = world.player(b.owner);
  // A building on loan (a city-state's defenses during a quest) trains nothing for its holder.
  const city = b.city >= 0 ? world.getCity(b.city) : undefined;
  if (city !== undefined && city.owner !== b.owner) return 'Not your city';
  // A city-state's Town Hall trains its unique unit (another nation's) beside the citizen.
  if (uniqueUnitAt(world, b) === typeId) return type.age > ps.age ? `Needs the ${ageDef(type.age).name}` : '';
  if (type.nation !== nationOf(world, b.owner)) return 'Not your nation';
  if (typeId === 'kr_cossack' && !b.sich) return 'Upgrade this Frontier Stable to a Cossack Sich';
  if (b.type === 'siege_camp') {
    if (!campRoster(type.nation, ps.lineUnit.siege).includes(typeId)) return 'Cannot build that at a Siege Camp';
    return type.age > ps.age ? `Needs the ${ageDef(type.age).name}` : '';
  }
  const extra = extraOf(typeId);
  if (extra !== undefined) return extraProblem(world, b, type, extra, buildings);
  if (type.role === 'military') {
    if (!trainingLines(type.nation, b.type).includes(type.line)) return `${def.name} cannot train that`;
    if (ps.lineUnit[type.line] !== type.id && !keptTrainable(type.nation, type.id, ps.lineUnit[type.line], ps.age)) return 'Not available in this age';
  } else if (type.role === 'guard' || (!def.trainsRoles.includes(type.role) &&
      !(type.role === 'priest' && b.additions?.includes('ha_medicine')) &&
      !(type.role === 'scholar' && b.service==='in_sun' && b.type==='temple' && ps.age>=2))) {
    // Guard animals come from a city's kennel (sim/guards), never from a building's queue.
    return `${def.name} cannot train that`;
  }
  if (type.age > ps.age) return `Needs the ${ageDef(type.age).name}`;
  if (type.role === 'scholar' && scholarsOfBuilding(world, b) >= SCHOLAR.perBuilding) return `Only ${SCHOLAR.perBuilding} scholars per ${def.name}`;
  return '';
}

/** True when `type` must wait for room under the population cap (units with no population never do). */
const overCap = (pop: number, more: number, cap: number): boolean => more > 0 && pop + more > cap;

/**
 * Seconds to train `type` for a player (Military 2 and Conscription train faster; Karnak and Theocracy
 * train priests faster; Wild Horses and Husbandry train cavalry faster).
 */
export function trainTime(world: World, player: number, type: UnitTypeDef): number {
  const pe = econOf(world).players[player];
  if (pe === undefined) return type.trainTime;
  const special =
    type.role === 'priest' ? pe.bonus.priestTrain * pe.fx.priestTrain : isCavalry(type) ? pe.rare.cavalryTrain * pe.fx.cavalryTrain : 1;
  // Play-test round 10b: Egypt's Royal Stables train chariots faster (sim/signature).
  return type.trainTime * (type.nation === 'mexica' && type.role === 'military' && program(world,player,'eagles') ? .75 : 1) * pe.fx.trainMul * special * signatureTrainMul(world, player, type);
}

/** What `type` costs `player` to train (play-test round 10b: Egypt's Royal Stables make chariots cheaper). */
export function unitCost(world: World, player: number, type: UnitTypeDef, b?: Building): Cost {
  const k = signatureCostMul(world, player, type) * (type.id==='kh_elite' && b?.practice==='sanctuary' ? .75 : 1);
  return k === 1 ? type.cost : scaleCost(type.cost, k);
}

export function queueTime(world: World, b: Building, type: UnitTypeDef): number {
  return trainTime(world, b.owner, type) * buildingTrainMul(b, type) * easternTrainMul(world,b,type)
    * (type.role === 'military' ? westernTraining(world,b) : 1);
}

/** Queue one item and pay for it. The caller checked trainProblem and the cost. */
export function enqueue(world: World, st: EconState | null, b: Building, type: UnitTypeDef, ps = world.player(b.owner)): void {
  const cost = unitCost(world, b.owner, type, b);
  pay(ps, cost);
  // Play-test round 10b: Rome's Castra Praetoria trains foot faster (sim/signature).
  b.queue.push({ typeId: type.id, progress: 0, time: queueTime(world,b,type), paid: { ...cost } });
  if (st) easternEnqueued(world, b, type);
  const pe = st?.players[b.owner];
  if (pe !== undefined) pe.queuedPop += type.pop;
}

/** Count the population of every queued item per player (repeat stays under the cap with it). */
export function countQueued(world: World, st: EconState): void {
  const players = st.players;
  for (let p = 0; p < players.length; p++) players[p]!.queuedPop = 0;
  const buildings = world.buildings;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    const queue = b.queue;
    if (queue.length === 0) continue;
    const pe = players[b.owner];
    if (pe === undefined) continue;
    for (let k = 0; k < queue.length; k++) pe.queuedPop += byId.get(queue[k]!.typeId)?.pop ?? 0;
  }
}

/** One tick of a building's training queue. */
export function stepTraining(world: World, st: EconState, b: Building, dt: number): void {
  if (b.queue.length === 0) {
    if (b.repeat === null || !tryRepeat(world, st, b, b.repeat)) return;
  }
  const item = b.queue[0]!;
  const type = byId.get(item.typeId);
  if (type === undefined) {
    b.queue.shift();
    return;
  }
  if (item.progress < item.time) {
    item.progress = Math.min(item.time, item.progress + dt);
    if (item.progress < item.time) return;
  }
  // Ready: it comes out when there is room under the population cap.
  const ps = world.player(b.owner);
  const w = workOf(st, b);
  if (overCap(ps.pop, type.pop, ps.popCap)) {
    if (!w.popWait) {
      w.popWait = true;
      world.events.push({ kind: 'refused', owner: b.owner, reason: 'Population cap reached. Build houses' }, world.tick);
    }
    return;
  }
  w.popWait = false;
  b.queue.shift();
  const pe = st.players[b.owner];
  if (pe !== undefined) pe.queuedPop = Math.max(0, pe.queuedPop - type.pop);
  spawnTrained(world, st, b, type, item.tradeTo);
}

/** Repeat: queue another while affordable and under the population cap. */
function tryRepeat(world: World, st: EconState, b: Building, typeId: string): boolean {
  const type = byId.get(typeId);
  if (type === undefined || trainProblem(world, b, typeId) !== '') return false;
  const ps = world.player(b.owner);
  const pe = st.players[b.owner];
  if (missing(ps, unitCost(world, b.owner, type, b)) !== null) return false;
  if (overCap(ps.pop + (pe?.queuedPop ?? 0), type.pop, ps.popCap)) return false;
  enqueue(world, st, b, type);
  return true;
}

/** A trained squad steps out of the door and walks to the rally point (or just out of the door). */
export function spawnTrained(world: World, st: EconState, b: Building, type: UnitTypeDef, tradeTo?: number): Squad {
  doorOf(world, b, 1.5, door);
  const sq = spawnFor(world, b.owner, type.id, door.x, door.z, b.rot);
  const ps = world.player(b.owner);
  ps.pop += type.pop;
  const pe = st.players[b.owner];
  if (pe !== undefined) pe.pop += type.pop;
  ps.stats.trained++;
  world.events.push({ kind: 'unitTrained', squad: sq.id, building: b.id, owner: b.owner }, world.tick);

  // Squads from one door spread along the rally line instead of piling up.
  const k = (sq.id % 5) - 2;
  const gap = Math.max(1.6, type.files * 1.2 * type.spacing + 2);
  let tx: number;
  let tz: number;
  let facing: number;
  if (b.rally !== null) {
    facing = Math.atan2(b.rally.x - door.x, b.rally.z - door.z);
    if (!(Math.abs(b.rally.x - door.x) + Math.abs(b.rally.z - door.z) > 1e-3)) facing = b.rot;
    tx = b.rally.x + Math.cos(facing) * k * gap;
    tz = b.rally.z - Math.sin(facing) * k * gap;
  } else {
    facing = b.rot;
    tx = door.x + Math.sin(facing) * DOOR_WALK + Math.cos(facing) * k * gap;
    tz = door.z + Math.cos(facing) * DOOR_WALK - Math.sin(facing) * k * gap;
  }
  walkTo(world, sq, tx, tz, facing);
  if (b.type === 'siege_camp') {
    const army = campArmy(world, b);
    if (army) joinArmy(world, army, sq);
  }
  if (type.role === 'caravan') {
    const route = tradeTo === undefined ? undefined : freeCityRoute(world, b.owner, tradeTo);
    if (route && route.caravan === -1) assignRoute(world, st, sq, route);
    else autoAssignCaravan(world, st, sq);
  } else if (type.role === 'scholar') noteScholarTrained(sq, b.id);
  return sq;
}
