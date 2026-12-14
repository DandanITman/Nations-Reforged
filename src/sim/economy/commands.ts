// Economy commands (docs/TECH.md section 22.1). Each carries `player`; the sim checks that the
// player owns the squads, buildings and cities it names. An order that cannot be paid or placed
// pushes a `refused` event with short UI text.

import { AGES } from '../../data/ages';
import { BUILDINGS, CITY_MIN_SPACING, FARMS_PER_LEVEL, type BuildingTypeId } from '../../data/buildings';
import { MARKET } from '../../data/market';
import { RESOURCES } from '../../data/resources';
import { getWonder } from '../../data/wonders';
import { hallRepairLock, repairLockReason } from '../capture/hall';
import { checkPlacement, claimFarmSlot, farmSiteAt, wonderProblem, type FarmSite } from '../cities';
import type { Building, Command, Squad } from '../types';
import type { World } from '../World';
import { cancelSite, placeBuilding } from './construction';
import { cityAt, firstHallFree, hallCost } from './growth';
import { isTradeGood, tradeLots } from './market';
import { lineResearchId } from './lines';
import { isNeutral, missing, notEnough, pay, refund } from './players';
import { orderRare } from './rares';
import { cancelResearch, lineUpgradeSite, queueResearch, researchOffer, researchProblem } from './research';
import { econOf, type EconState } from './state';
import { assignRoute, openRoutesOf } from './trade';
import { enqueue, trainProblem, unitCost, unitType } from './training';
import { TRAIN_QUEUE_MAX } from './tuning';
import { QUEUE_MAX } from '../units/queue';
import { assignJob, canGather, countJobs, needsBuilders, workOf } from './work';

type EconCommand = Extract<
  Command,
  {
    kind:
      | 'build'
      | 'work'
      | 'train'
      | 'cancelTrain'
      | 'setRepeat'
      | 'research'
      | 'cancelResearch'
      | 'autoFarms'
      | 'setRally'
      | 'upgradeLine'
      | 'setGovernor'
      | 'cancelSite'
      | 'workRare'
      | 'marketTrade';
  }
>;

export function refuse(world: World, owner: number, reason: string): void {
  world.events.push({ kind: 'refused', owner, reason }, world.tick);
}

/** Own, living squads among `ids` (no duplicates). */
function ownSquads(world: World, player: number, ids: readonly number[]): Squad[] {
  const out: Squad[] = [];
  for (const id of ids) {
    const sq = world.getSquad(id);
    if (sq === undefined || sq.destroyed || sq.owner !== player || out.includes(sq)) continue;
    out.push(sq);
  }
  return out;
}

/** An own building, or undefined. */
function ownBuilding(world: World, player: number, id: number): Building | undefined {
  const b = world.getBuilding(id);
  return b !== undefined && b.owner === player && b.state !== 'razed' ? b : undefined;
}

const finite = (...v: number[]): boolean => v.every((x) => Number.isFinite(x));

/** Apply an economy command (build, work, train, research, ...). Squad commands never come here. */
export function applyEconomyCommand(world: World, cmd: Command): void {
  if (!('player' in cmd)) return;
  const c = cmd as EconCommand;
  const p = c.player;
  if (!Number.isInteger(p) || p < 0 || p >= world.playerStates.length) return;
  // The neutral side has no economy to order (sim/objectives drives it directly).
  if (isNeutral(world, p)) return;
  const st = econOf(world);
  switch (c.kind) {
    case 'build':
      build(world, st, c);
      break;
    case 'work':
      work(world, st, c);
      break;
    case 'train':
      train(world, st, c);
      break;
    case 'cancelTrain': {
      const b = ownBuilding(world, p, c.building);
      const item = b?.queue[c.index];
      if (b === undefined || item === undefined) return;
      b.queue.splice(c.index, 1);
      refund(world.player(p), item.paid);
      if (c.index === 0) workOf(st, b).popWait = false;
      break;
    }
    case 'setRepeat': {
      const b = ownBuilding(world, p, c.building);
      if (b === undefined) return;
      if (c.typeId === null) {
        b.repeat = null;
        return;
      }
      const why = trainProblem(world, b, c.typeId);
      if (why !== '') {
        refuse(world, p, why);
        return;
      }
      b.repeat = c.typeId;
      break;
    }
    case 'research':
      research(world, st, c);
      break;
    case 'cancelResearch': {
      const b = ownBuilding(world, p, c.building);
      if (b === undefined || b.research === null) return;
      cancelResearch(world, b, c.index ?? 0);
      break;
    }
    case 'autoFarms':
      autoFarms(world, st, c);
      break;
    case 'setRally': {
      const b = ownBuilding(world, p, c.building);
      if (b === undefined || !finite(c.x, c.z)) return;
      // Rallying at the tents restores the camp's default army assignment.
      if (b.type === 'siege_camp' && Math.hypot(c.x - b.x, c.z - b.z) <= b.w / 2) {
        b.rally = null;
        return;
      }
      b.rally = {
        x: Math.min(Math.max(c.x, 0), world.map.width),
        z: Math.min(Math.max(c.z, 0), world.map.depth),
      };
      break;
    }
    case 'upgradeLine':
      upgradeLine(world, c);
      break;
    case 'setGovernor': {
      const ps = world.player(p);
      if (!['boom', 'military', 'balanced', 'custom', 'off'].includes(c.focus)) return;
      ps.governor = c.focus;
      if (c.weights !== null) {
        for (const r of RESOURCES) {
          const w = c.weights[r];
          if (typeof w === 'number' && Number.isFinite(w)) ps.weights[r] = Math.min(1, Math.max(0, w));
        }
      }
      // Run the new focus at the next tick.
      st.players[p]!.govT = Math.min(st.players[p]!.govT, 0);
      break;
    }
    case 'cancelSite': {
      const b = ownBuilding(world, p, c.building);
      if (b === undefined) return;
      if (b.state !== 'site') {
        refuse(world, p, 'Only unfinished buildings can be cancelled');
        return;
      }
      cancelSite(world, st, b);
      break;
    }
    case 'workRare':
      // Merchants on a rare resource with room (TECH 31).
      orderRare(world, st, p, ownSquads(world, p, c.squadIds), c.site);
      break;
    case 'marketTrade': {
      // Buy or sell goods at an own finished Market (data/market.ts). A save is untrusted JSON.
      const b = ownBuilding(world, p, c.building);
      if (b === undefined || b.type !== 'market') return;
      if (b.state !== 'done') {
        refuse(world, p, 'The Market is not finished');
        return;
      }
      if (!isTradeGood(c.resource) || typeof c.sell !== 'boolean' || typeof c.lots !== 'number' || !Number.isFinite(c.lots)) return;
      const lots = Math.min(MARKET.maxLots, Math.max(1, Math.floor(c.lots)));
      tradeLots(world, p, b.id, c.resource, c.sell, lots);
      break;
    }
  }
}

function build(world: World, st: EconState, c: Extract<Command, { kind: 'build' }>): void {
  const p = c.player;
  if (!Object.prototype.hasOwnProperty.call(BUILDINGS, c.building) || !finite(c.x, c.z, c.rot)) return;
  const def = BUILDINGS[c.building as BuildingTypeId];
  const ps = world.player(p);
  if (def.kind === 'piece') {
    refuse(world, p, 'Walls are placed with Fortify');
    return;
  }
  if (def.kind === 'earthwork') {
    refuse(world, p, 'Ditches are dug with Dig ditch');
    return;
  }
  if (def.minAge > ps.age) {
    refuse(world, p, `Needs the ${AGES[def.minAge - 1]!.name}`);
    return;
  }
  const isHall = def.id === 'town_hall';
  let cityId = -1;
  if (isHall) {
    let count = 0;
    for (const city of world.cities) if (city.owner === p && !city.ruined) count++;
    for (const b of world.buildings) {
      if (b.type !== 'town_hall' || b.state !== 'site') continue;
      if (b.owner === p) count++;
      if ((b.x - c.x) ** 2 + (b.z - c.z) ** 2 < CITY_MIN_SPACING * CITY_MIN_SPACING) {
        refuse(world, p, 'Too close to another city');
        return;
      }
    }
    if (count >= ps.cityLimit) {
      refuse(world, p, 'City limit reached');
      return;
    }
  }
  // A wonder names its WonderDef (one per wonder per player, the owner's nation, its age).
  const wonder = def.id === 'wonder' ? getWonder(typeof c.variant === 'string' ? c.variant : '') : undefined;
  if (def.id === 'wonder') {
    const why = wonderProblem(world, p, typeof c.variant === 'string' ? c.variant : '');
    if (why !== '' || wonder === undefined) {
      refuse(world, p, why || 'Unknown wonder');
      return;
    }
  }
  const check = checkPlacement(world, p, def.id, c.x, c.z, c.rot, wonder?.id);
  if (!check.ok) {
    refuse(world, p, check.reason || 'Cannot build there');
    return;
  }
  let x = c.x;
  let z = c.z;
  let rot = c.rot;
  let farm: FarmSite | undefined;
  if (def.id === 'farm') {
    // A farm snaps onto the free farm slot the order points at, or stands where it was ordered and takes
    // a free open slot of that city over (play-test round 10); the slot decides the city.
    const site = farmSiteAt(world, p, x, z, rot);
    if (typeof site === 'string') {
      refuse(world, p, site);
      return;
    }
    farm = site;
    cityId = site.city.id;
    x = site.x;
    z = site.z;
    rot = site.rot;
  } else if (def.kind === 'fort') {
    // A standalone fort belongs to the own city whose territory holds it, or to none (open, allied or enemy ground).
    cityId = cityAt(world, p, x, z)?.id ?? -1;
  } else if (!isHall) {
    const city = cityAt(world, p, x, z);
    if (city === undefined) {
      refuse(world, p, 'Must be in your territory');
      return;
    }
    cityId = city.id;
    if (def.perCity > 0) {
      let n = 0;
      for (const b of world.buildings) if (b.city === city.id && b.type === def.id && b.state !== 'razed') n++;
      if (n >= def.perCity) {
        refuse(world, p, def.perCity === 1 ? `Only one ${def.name} per city` : `Only ${def.perCity} per city`);
        return;
      }
    }
  }
  // The first Town Hall the player founds skips its wealth (worked out before the site is placed).
  const free = isHall && firstHallFree(world, p);
  const cost = wonder !== undefined ? wonder.cost : free ? hallCost(world, p) : def.cost;
  const short = missing(ps, cost);
  if (short !== null) {
    refuse(world, p, notEnough(short));
    return;
  }
  pay(ps, cost);
  const b = placeBuilding(world, p, def.id, x, z, rot, cityId, false, wonder?.id ?? null);
  // A cancel refunds only what was paid.
  if (free) st.sitePaid.set(b.id, { ...cost });
  if (farm !== undefined) claimFarmSlot(world, farm, b);
  world.events.push({ kind: 'buildingPlaced', building: b.id, owner: p }, world.tick);
  for (const sq of ownSquads(world, p, c.squadIds)) {
    if (sq.type.role !== 'citizen' || sq.retreating) continue;
    // Shift (TECH 32): a citizen busy building comes here when its work ahead is done.
    if (c.queue === true && queueJob(sq, b.id)) continue;
    sq.jobQueue.length = 0;
    assignJob(world, st, sq, b, 'build');
  }
}

/**
 * A Shift order for a civil unit: when it is busy building (or has jobs queued), add building `id`
 * to its job queue (no duplicates, QUEUE_MAX at most) and return true. False: start it now.
 */
function queueJob(sq: Squad, id: number): boolean {
  const busy = (sq.job !== null && sq.job.kind === 'build') || sq.jobQueue.length > 0;
  if (!busy) return false;
  const last = sq.jobQueue.length > 0 ? sq.jobQueue[sq.jobQueue.length - 1] : sq.job !== null && sq.job.kind === 'build' ? sq.job.building : -1;
  if (last !== id && !sq.jobQueue.includes(id) && sq.jobQueue.length < QUEUE_MAX) sq.jobQueue.push(id);
  return true;
}

function work(world: World, st: EconState, c: Extract<Command, { kind: 'work' }>): void {
  const p = c.player;
  const b = ownBuilding(world, p, c.building);
  if (b === undefined) return;
  const squads = ownSquads(world, p, c.squadIds);
  const def = BUILDINGS[b.type];
  let full = false;
  let useless = false;
  let locked = false;
  for (const sq of squads) {
    if (sq.retreating) continue;
    const role = sq.type.role;
    if (role === 'caravan') {
      if (b.type !== 'market' || b.state !== 'done') {
        useless = true;
        continue;
      }
      const lead = sq.soldiers.find((s) => s.alive);
      const route = openRoutesOf(world, st, b.city, lead?.pos.x ?? b.x, lead?.pos.z ?? b.z);
      if (route === undefined) {
        refuse(world, p, 'No trade route needs a caravan');
        return;
      }
      assignRoute(world, st, sq, route);
      continue;
    }
    if ((role === 'citizen' || role === 'scholar') && c.queue === true && queueJob(sq, b.id)) continue;
    if (role === 'citizen' || role === 'scholar') sq.jobQueue.length = 0;
    if (role === 'citizen' && needsBuilders(b) && hallRepairLock(world, b) > 0) {
      // A broken Town Hall cannot be repaired yet (play-test round 2).
      locked = true;
      continue;
    }
    if (role === 'citizen' && needsBuilders(b)) {
      if (sq.job?.kind === 'build' && sq.job.building === b.id) continue;
      if (countJobs(world, b, 'build') >= workOf(st, b).holder.length) {
        full = true;
        continue;
      }
      assignJob(world, st, sq, b, 'build');
      continue;
    }
    if (canGather(sq, b)) {
      if (sq.job?.kind === 'gather' && sq.job.building === b.id) continue;
      if (countJobs(world, b, 'gather') >= def.workers) {
        full = true;
        continue;
      }
      assignJob(world, st, sq, b, 'gather');
      continue;
    }
    if (role !== 'military') useless = true;
  }
  if (locked) refuse(world, p, repairLockReason(world, b));
  else if (full) refuse(world, p, 'No room for more workers');
  else if (useless) refuse(world, p, 'No work for them there');
}

function train(world: World, st: EconState, c: Extract<Command, { kind: 'train' }>): void {
  const p = c.player;
  const b = ownBuilding(world, p, c.building);
  if (b === undefined) return;
  const why = trainProblem(world, b, c.typeId);
  if (why !== '') {
    refuse(world, p, why);
    return;
  }
  const type = unitType(c.typeId)!;
  const ps = world.player(p);
  // At the population cap the queue still takes the order; the unit waits when it is ready.
  const count = Number.isFinite(c.count) ? Math.max(1, Math.min(TRAIN_QUEUE_MAX, Math.floor(c.count))) : 1;
  for (let i = 0; i < count; i++) {
    if (b.queue.length >= TRAIN_QUEUE_MAX) {
      refuse(world, p, 'Queue is full');
      return;
    }
    // Limited extras (one Warwolf at a time) count each item already queued.
    const again = i > 0 ? trainProblem(world, b, c.typeId) : '';
    if (again !== '') {
      refuse(world, p, again);
      return;
    }
    const short = missing(ps, unitCost(world, p, type));
    if (short !== null) {
      refuse(world, p, notEnough(short));
      return;
    }
    enqueue(world, st, b, type);
  }
}

function research(world: World, st: EconState, c: Extract<Command, { kind: 'research' }>): void {
  const b = ownBuilding(world, c.player, c.building);
  if (b === undefined) return;
  researchAt(world, b, c.tech);
}

/** Queue research `tech` at own building `b` when it may and the price is there, else say why. */
function researchAt(world: World, b: Building, tech: string): void {
  const p = b.owner;
  const why = researchProblem(world, b, tech);
  if (why !== '') {
    refuse(world, p, why);
    return;
  }
  const offer = researchOffer(world, p, tech);
  if (offer === null) return;
  const ps = world.player(p);
  const short = missing(ps, offer.cost);
  if (short !== null) {
    refuse(world, p, notEnough(short));
    return;
  }
  queueResearch(world, b, tech, offer);
}

/** Auto Farms (GDD 6.2): place one farm on the city's next best free open slot (slots are sorted best first). */
function autoFarms(world: World, st: EconState, c: Extract<Command, { kind: 'autoFarms' }>): void {
  const p = c.player;
  const city = world.getCity(c.city);
  if (city === undefined || city.owner !== p) return;
  if (city.ruined) {
    refuse(world, p, 'The city is in ruins');
    return;
  }
  const ps = world.player(p);
  const cost = BUILDINGS.farm.cost;
  let free = 0;
  let placed = 0;
  let blocked = '';
  // The city's level unlocks its first farm slots.
  const open = Math.min(city.farmSlots.length, FARMS_PER_LEVEL[city.level] ?? 0);
  for (let i = 0; i < open; i++) {
    const slot = city.farmSlots[i]!;
    if (slot.building !== -1 && world.getBuilding(slot.building) !== undefined) continue;
    free++;
    const short = missing(ps, cost);
    if (short !== null) {
      blocked = notEnough(short);
      break;
    }
    const check = checkPlacement(world, p, 'farm', slot.x, slot.z, slot.rot);
    if (!check.ok) continue;
    pay(ps, cost);
    const b = placeBuilding(world, p, 'farm', slot.x, slot.z, slot.rot, city.id, false);
    slot.building = b.id;
    world.events.push({ kind: 'buildingPlaced', building: b.id, owner: p }, world.tick);
    placed++;
    // One farm per click (GDD 6.2): the player decides how many farms to build.
    break;
  }
  if (free === 0) refuse(world, p, 'No free farm slots');
  else if (placed === 0) refuse(world, p, blocked || 'No room for farms');
  // Idle citizens go build them at the next governor run.
  st.players[p]!.govT = Math.min(st.players[p]!.govT, 0);
}

/**
 * A line upgrade (play-test round 12): researched like a tech at the building the order names (it trains
 * the line), or, when it names none (the AI, records before round 12), at the least busy one that can.
 */
function upgradeLine(world: World, c: Extract<Command, { kind: 'upgradeLine' }>): void {
  const p = c.player;
  if (typeof c.line !== 'string') return;
  let b: Building | string | undefined;
  if (c.building === undefined) b = lineUpgradeSite(world, p, c.line);
  else b = ownBuilding(world, p, c.building);
  if (b === undefined) return;
  if (typeof b === 'string') {
    refuse(world, p, b);
    return;
  }
  researchAt(world, b, lineResearchId(c.line));
}
