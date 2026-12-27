import { gatherLimit } from '../../data/buildings';
// Economy commands (docs/TECH.md section 22.1). Each carries `player`; the sim checks that the
// player owns the squads, buildings and cities it names. An order that cannot be paid or placed
// pushes a `refused` event with short UI text.

import { AGES } from '../../data/ages';
import { BUILDINGS, FARMS_PER_LEVEL, type BuildingTypeId } from '../../data/buildings';
import { MARKET } from '../../data/market';
import { getWonder } from '../../data/wonders';
import { hallRepairLock, repairLockReason } from '../capture/hall';
import { checkPlacement, claimFarmSlot, farmSiteAt, nationBuildingProblem, wonderProblem, type FarmSite } from '../cities';
import { squareSite } from '../cities/squareBuild';
import { CITYFORT_CONSTRUCTION, cityfortSite, townSpacing, urbanCost } from '../cities/urban';
import { improveDistrict } from './urban';
import { holdExamination } from './examinations';
import type { Building, Command, Squad } from '../types';
import type { World } from '../World';
import { cancelSite, placeBuilding } from './construction';
import { applyGovernor } from './governorShares';
import { cityAt, firstHallFree, hallCost } from './growth';
import { isTradeGood, tradeLots } from './market';
import { applyProduction, isProductionOrder } from './production';
import { isNeutral, missing, notEnough, pay, refuse } from './players';
import { orderRare } from './rares';
import { localService, introductions } from '../../data/legacy';
import { FULL_STORE, sealed } from '../nations/easternRules';
import { civOf, econOf, type EconState } from './state';
import { assignRoute, openRoutesOf } from './trade';
import { QUEUE_MAX } from '../units/queue';
import { assignJob, builderCap, canGather, countJobs, needsBuilders, workOf } from './work';
import { sendElephant } from '../nations/workElephant';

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
      | 'improveDistrict'
      | 'examination'
      | 'setRally'
      | 'upgradeLine'
      | 'setGovernor'
      | 'cancelSite'
      | 'workRare'
      | 'marketTrade';
  }
>;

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
  if (isProductionOrder(c)) {
    const why = applyProduction(world, c);
    if (why) refuse(world, p, why);
    return;
  }
  const st = econOf(world);
  switch (c.kind) {
    case 'examination': {
      const why = holdExamination(world, c);
      if (why) refuse(world, p, why);
      break;
    }
    case 'improveDistrict': {
      const why = improveDistrict(world, c);
      if (why) refuse(world, p, why);
      break;
    }
    case 'build':
      build(world, st, c);
      break;
    case 'work':
      work(world, st, c);
      break;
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
    case 'setGovernor': {
      if (!applyGovernor(world.player(p), c)) return;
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
      if (b.fort?.greatWall !== undefined) {
        refuse(world, p, 'Pause the Great Wall project to stop new construction');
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
      if (sealed(b)) {
        refuse(world, p, FULL_STORE);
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
  // Camps are a general skill, never a direct construction order. Their sentinel
  // minAge is outside AGES, so reject before indexing into the age table.
  if (def.kind === 'camp') {
    refuse(world, p, nationBuildingProblem(world, p, def.id) || 'Generals pitch siege camps');
    return;
  }
  if (def.kind === 'piece') {
    refuse(world, p, 'Walls are placed with Fortify');
    return;
  }
  if (def.kind === 'bridge') {
    refuse(world, p, 'Drawbridges are part of the Square Fort');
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
  const nation = world.players[p]!.nation;
  if (localService(nation,def.id)) {
    refuse(world,p,introductions[nation] ?? 'Commission this building in town');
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
      if ((b.x - c.x) ** 2 + (b.z - c.z) ** 2 < townSpacing(world, p, b.owner) ** 2) {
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
  let { x, z, rot } = c;
  if (c.autoCity !== undefined) {
    const site = squareSite(world, p, c.autoCity, def.id);
    if (typeof site === 'string') {
      refuse(world, p, site);
      return;
    }
    ({ x, z, rot } = site);
  } else {
    const check = checkPlacement(world, p, def.id, x, z, rot, wonder?.id);
    if (!check.ok) {
      refuse(world, p, check.reason || 'Cannot build there');
      return;
    }
  }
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
    if (def.perCity > 0 && !(def.id==='market' && nation==='persians')) {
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
  const cost = wonder !== undefined ? wonder.cost : free ? hallCost(world, p) : urbanCost(world, p, def.id);
  const short = missing(ps, cost);
  if (short !== null) {
    refuse(world, p, notEnough(short));
    return;
  }
  pay(ps, cost);
  const b = placeBuilding(world, p, def.id, x, z, rot, cityId, false, wonder?.id ?? null);
  // A cancel refunds only what was paid.
  if (free || cost !== def.cost) st.sitePaid.set(b.id, { ...cost });
  if (farm !== undefined) claimFarmSlot(world, farm, b);
  world.events.push({ kind: 'buildingPlaced', building: b.id, owner: p }, world.tick);
  // Even an order carrying a selection must leave its existing jobs and queues alone.
  if (cityfortSite(b)) return;
  const auto = c.autoCity !== undefined && c.squadIds.length === 0;
  const crew = auto ? cityBuilders(world, b) : ownSquads(world, p, c.squadIds);
  for (const sq of crew) {
    if (sq.type.role !== 'citizen' || sq.retreating) continue;
    // Shift and Town Hall orders keep existing construction jobs ahead of this site.
    if ((auto || c.queue === true) && queueJob(sq, b.id)) continue;
    sq.jobQueue.length = 0;
    assignJob(world, st, sq, b, 'build');
  }
}

/** Staff a Town Hall order locally, using idle workers before gatherers and busy builders. */
function cityBuilders(world: World, b: Building): Squad[] {
  const crew = world.squads.filter(sq => sq.owner === b.owner && sq.type.role === 'citizen' &&
    !sq.destroyed && !sq.retreating && sq.garrison < 0 && sq.jobQueue.length < QUEUE_MAX &&
    world.territory.cityAt(sq.anchor.x, sq.anchor.z) === b.city);
  const priority = (sq: Squad) => sq.job === null ? 0 : sq.job.kind === 'build' ? 2 + sq.jobQueue.length : 1;
  const distance = (sq: Squad) => (sq.anchor.x - b.x) ** 2 + (sq.anchor.z - b.z) ** 2;
  crew.sort((a, b) => priority(a) - priority(b) || distance(a) - distance(b) || a.id - b.id);
  return crew.slice(0, builderCap(BUILDINGS[b.type]));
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
  if (cityfortSite(b)) {
    refuse(world, p, CITYFORT_CONSTRUCTION);
    return;
  }
  const squads = ownSquads(world, p, c.squadIds);
  let full = false;
  let useless = false;
  let locked = false;
  for (const sq of squads) {
    if (sq.retreating) continue;
    const role = sq.type.role;
    if (role === 'caravan') {
      if (sq.hauls) {
        if (!sendElephant(world, sq, b)) useless = true;
        continue;
      }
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
      if (sq.job?.kind === 'gather' && sq.job.building === b.id) {
        civOf(st, sq).manualGather = true;
        continue;
      }
      if (countJobs(world, b, 'gather') >= gatherLimit(b)) {
        full = true;
        continue;
      }
      assignJob(world, st, sq, b, 'gather');
      civOf(st, sq).manualGather = true;
      continue;
    }
    if (role !== 'military') useless = true;
  }
  if (locked) refuse(world, p, repairLockReason(world, b));
  else if (full) refuse(world, p, 'No room for more workers');
  else if (useless) refuse(world, p, 'No work for them there');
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
  if (city.fortLayout === 'squareFort') {
    build(world, st, { kind: 'build', player: p, squadIds: [], building: 'farm', autoCity: city.id, x: city.x, z: city.z, rot: 0 });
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
