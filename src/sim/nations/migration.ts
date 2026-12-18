// Town Hall > Pack camp uses the normal rally flag as a destination. The world steps
// the caravan on the ordinary heavy-unit nav grid. No UI clock or random state is involved.
import { BUILDINGS, CITY_MIN_SPACING } from '../../data/buildings';
import type { Vec2 } from '../../core/math';
import { clearFieldsUnder, planFarmSlots, regionAt, setFootprint } from '../cities';
import { rectsOverlap } from '../cities/geometry';
import { buildingProblem, cutTreesUnder, depositProblem, groundProblem, rareProblem } from '../cities/site';
import { civilTypeId } from '../economy/skirmish';
import { rebuildTerritory, refreshPlayer } from '../economy/players';
import { updateCityLevel } from '../economy/growth';
import { econOf } from '../economy/state';
import { assignJob, doorOf, endJob, nearestFor, walkTo } from '../economy/work';
import { vanish } from '../objectives/util';
import type { Building, City, Command } from '../types';
import type { World } from '../World';
import { journeys } from './wagonCargo';
import { policy } from './easternRules';

const CAMP_COOLDOWN = 60;
const SEASON = 300;
type Journey = NonNullable<City['migration']>;
type Lot = Journey['lots'][number];
type Order = Extract<Command,{kind:'moveCamp'}>;

const fixed = (b: Building) => b.fort !== null || b.type === 'woodcutter' || b.type === 'mine' ||
  b.type === 'wonder' || BUILDINGS[b.type].kind !== 'normal';

function readyCamp(world: World, player: number, city: City, target?: Vec2): {hall:Building; goal:Vec2} | string {
  if (city.owner !== player || world.players[player]?.nation !== 'mongols') return 'Only your Mongol camps can migrate';
  if (journeys.get(world)?.some(({b}) => b.city === city.id)) return 'Wait for the workshop wagon to arrive';
  if (city.migration || city.ruined || city.freeCity || city.fortLayout || world.player(player).defeated) return 'Requires an unwalled camp';
  if (city.capturer >= 0 || city.capture > 0 || city.unrestUntil > world.time || city.bell) return 'Secure the camp and clear the bell first';
  if ((city.campReadyAt ?? 0) > world.time) return 'Ready in ' + Math.ceil(city.campReadyAt! - world.time) + ' s';
  const hall = world.getBuilding(city.townHall);
  if (!hall || hall.state !== 'done' || hall.owner !== player || hall.integrity < hall.maxIntegrity * .8) return 'Repair the Town Hall first';
  const goal = target ?? hall.rally;
  if (!goal) return 'Right-click open ground to set the camp destination first';
  if (Math.hypot(hall.x - goal.x, hall.z - goal.z) < 45) return 'Set the rally flag at least 45 m away';
  for (const b of world.buildings) {
    if (b.city !== city.id) continue;
    if (b.type === 'wonder' || b.fort) return 'A camp with permanent walls or wonders must stay settled';
    if (fixed(b) || b.state === 'razed') continue;
    if (b.owner !== player || b.state !== 'done') return 'Finish construction first';
    if (b.research) return 'Finish research first';
    if (world.time - b.hitAt < 15) return 'Under attack. Wait 15 s after the last hit';
  }
  if (world.relics.some(r => r.temple >= 0 && world.getBuilding(r.temple)?.city === city.id)) return 'Move the relic first';
  return {hall, goal};
}

function fits(world: World, owner: number, b: Building, x: number, z: number, lots: Lot[]): boolean {
  const hw = b.w / 2, hd = b.d / 2, rot = b.rot;
  const land = world.territory.ownerAt(x,z);
  if (land !== -1 && land !== owner) return false;
  if (lots.some(l => rectsOverlap(x,z,hw,hd,rot,l.x,l.z,l.building.w/2,l.building.d/2,l.building.rot,3))) return false;
  return !buildingProblem(world,b.type,x,z,hw,hd,rot) && !depositProblem(world.map,x,z,hw,hd,rot,null)
    && !rareProblem(world.map,x,z,hw,hd,rot) && !groundProblem(world,x,z,hw,hd,rot,BUILDINGS[b.type].solid,b.type === 'farm',true);
}

function spaced(world: World, origin: City, x: number, z: number): boolean {
  for (const c of world.cities) {
    if (c === origin) continue;
    if (Math.hypot(c.x-x,c.z-z) < CITY_MIN_SPACING) return false;
    if (c.migration && Math.hypot(c.migration.arrival.x-x,c.migration.arrival.z-z) < CITY_MIN_SPACING) return false;
  }
  return !world.buildings.some(b => b.type === 'town_hall' && b.state === 'site' && Math.hypot(b.x-x,b.z-z) < CITY_MIN_SPACING);
}

/** Settle around the flag, preserving the existing layout when possible. */
export function campLayout(world: World, city: City, goal: Vec2): Lot[] | null {
  if (!Number.isFinite(goal.x) || !Number.isFinite(goal.z) || !spaced(world,city,goal.x,goal.z)) return null;
  const hall = world.getBuilding(city.townHall);
  if (!hall) return null;
  const cargo = [hall, ...world.buildings.filter(b => b !== hall && b.city === city.id && !fixed(b) && b.state === 'done')];
  const lots: Lot[] = [];
  let cx = goal.x, cz = goal.z;
  for (const b of cargo) {
    const take = (x:number, z:number) => {
      if (b === hall && !spaced(world,city,x,z)) return false;
      if (Math.hypot(cx-x,cz-z) > Math.max(56,city.radius - 15) || !fits(world,city.owner,b,x,z,lots)) return false;
      lots.push({building:b,x,z,workers:b.workers.slice()});
      if (b === hall) { cx=x; cz=z; }
      return true;
    };
    if (take(cx + b.x - hall.x, cz + b.z - hall.z)) continue;
    let ok = false;
    for (let r=b===hall?4:15; !ok && r <= (b===hall?20:Math.max(55,city.radius - 15)); r+=5) {
      const steps = Math.ceil(r * .9);
      for (let i=0; i<steps; i++) {
        const a = i*2*Math.PI/steps;
        if (take(cx+Math.cos(a)*r,cz+Math.sin(a)*r)) { ok=true; break; }
      }
    }
    if (!ok) return null;
  }
  return lots;
}

export function orderMigration(world: World, order: Order): void {
  const city = world.getCity(order.city);
  const player = order.player;
  if (!city || city.owner !== player || world.players[player]?.nation !== 'mongols') return;
  if (order.seasonal && city.seasonalCamp) {
    delete city.seasonalCamp;
    return;
  }
  const why = startMigration(world, city, order.seasonal);
  if (why) world.events.push({kind:'refused',owner:player,reason:why},world.tick);
}

/** Both the rally preview and the actual move require room for every lot and a route for a heavy cart. */
function planMove(world: World, city: City, hall: Building, goal: Vec2) {
  const owner = city.owner;
  const lots = campLayout(world,city,goal);
  if (!lots) return 'Choose open ground away from other towns for the whole camp';
  const {x,z} = lots[0]!;
  const origin = {x:0,z:0};
  doorOf(world,hall,3,origin);
  if (!nearestFor(world,owner,origin.x,origin.z,16,origin)) return 'No road out of camp';
  const nav = world.map.nav, prev = nav.mover, heavy = nav.heavy, expanded = nav.lastExpanded;
  try {
    nav.mover = owner;
    nav.heavy = true;
    const path = nav.findPath(origin,{x,z});
    if (!path?.length || Math.hypot(path.at(-1)!.x-x,path.at(-1)!.z-z) > 7) return 'No wagon route to this site';
    return {lots, origin, path};
  } finally {
    nav.mover = prev;
    nav.heavy = heavy;
    nav.lastExpanded = expanded;
  }
}

// The marker and both buttons share a preview. Never reuse a preview to execute an order.
const previews = new WeakMap<City, {x:number; z:number; version:number; until:number; why:string}>();
export function packProblem(world: World, player: number, city: City, target?: Vec2): string {
  const ready = readyCamp(world,player,city,target);
  if (typeof ready === 'string') return ready;
  const {hall, goal} = ready;
  const cached = previews.get(city);
  const version = world.map.nav.version;
  if (cached && cached.x === goal.x && cached.z === goal.z && cached.version === version && world.time < cached.until) return cached.why;
  const plan = planMove(world,city,hall,goal);
  const reason = typeof plan === 'string' ? plan : '';
  previews.set(city, {x:goal.x, z:goal.z, version, until:world.time+.5, why:reason});
  return reason;
}

function startMigration(world: World, city: City, seasonal: boolean): string {
  const owner = city.owner;
  const ready = readyCamp(world,owner,city);
  if (typeof ready === 'string') return ready;
  const {hall, goal} = ready;
  const plan = planMove(world,city,hall,goal);
  if (typeof plan === 'string') return plan;
  const {lots, origin, path} = plan;
  const {x,z} = lots[0]!;
  const fast = policy(world,owner,'migration');
  const st = econOf(world);
  const people: number[] = [];
  for (const lot of lots) {
    const b = lot.building;
    for (const id of lot.workers) {
      const sq = world.getSquad(id);
      if (!sq) continue;
      sq.jobQueue.length = 0;
      endJob(world,st,sq,false);
      people.push(id);
    }
    st.work.delete(b.id);
    b.workers.length = 0;
    setFootprint(world,b,false);
    world.removeBuilding(b.id);
  }
  for (const sq of world.squads) {
    if (sq.owner !== owner || sq.destroyed || sq.job || sq.garrison >= 0 || sq.type.role !== 'citizen') continue;
    if (!people.includes(sq.id) && Math.hypot(sq.anchor.x-city.x,sq.anchor.z-city.z) < city.radius) people.push(sq.id);
  }
  const carts = world.spawnSquad(owner,civilTypeId('mongols','caravan'),origin,hall.rot,Math.min(5,Math.max(2,lots.length)));
  carts.migrationCity = city.id;
  if (fast) carts.speedMult = 1.4;
  carts.name = city.name + ' migration';
  walkTo(world,carts,x,z,hall.rot);
  const limit = world.time + 90 + path.reduce((n,p,i) => {
    const last = path[i-1] ?? origin;
    return n + Math.hypot(p.x-last.x,p.z-last.z);
  },0);
  for (const id of people) {
    const sq = world.getSquad(id)!;
    sq.manualAt = limit;
    walkTo(world,sq,x,z,hall.rot);
  }
  city.seasonalCamp = seasonal ? {x:city.x,z:city.z} : undefined;
  city.migration = {cart:carts.id,arrival:{x,z},lots,people,deadline:limit,unpack:fast ? 3 : 6,retryAt:world.time+3};
  city.farmSlots = [];
  st.routesDirty = true;
  refreshPlayer(world,owner);
  rebuildTerritory(world);
  return '';
}

function land(world: World, city: City, j: Journey, success: boolean): void {
  const owner = city.owner;
  const st = econOf(world);
  const cart = world.getSquad(j.cart);
  if (cart && !cart.destroyed) {
    endJob(world,st,cart,false);
    vanish(cart);
  }
  delete city.migration;
  if (!success) delete city.seasonalCamp;
  city.campReadyAt = world.time + (city.seasonalCamp ? SEASON : CAMP_COOLDOWN);
  if (success) {
    city.x = j.arrival.x;
    city.z = j.arrival.z;
    city.region = regionAt(world.map,city.x,city.z);
  }
  for (const lot of j.lots) {
    const b = lot.building;
    if (success) { b.x = lot.x; b.z = lot.z; }
    else b.integrity = Math.max(1,b.integrity * .6);
    b.rally = null;
    world.addBuilding(b);
    cutTreesUnder(world,b);
    setFootprint(world,b,true);
    clearFieldsUnder(world,b);
    if (b.type === 'farm') city.farmSlots.push({x:b.x,z:b.z,rot:b.rot,building:b.id});
  }
  st.routesDirty = true;
  refreshPlayer(world,owner);
  rebuildTerritory(world);
  updateCityLevel(world,city);
  city.farmSlots = planFarmSlots(world,city);
  for (const id of j.people) {
    const sq = world.getSquad(id);
    if (!sq || sq.destroyed || sq.owner !== owner || sq.manualAt !== j.deadline) continue;
    sq.manualAt = -Infinity;
    const site = j.lots.find(l => l.workers.includes(id))?.building;
    if (!sq.job && site?.resource) assignJob(world,st,sq,site,'gather');
    else if (!success) walkTo(world,sq,city.x,city.z,0);
  }
  if (!success) world.events.push({kind:'refused',owner,reason:'Migration failed. The damaged camp regrouped at its old site.'},world.tick);
}

export function stepMigration(world: World, dt: number): void {
  for (const city of world.cities) {
    if (world.players[city.owner]?.nation !== 'mongols') {
      if (city.seasonalCamp) delete city.seasonalCamp;
      continue;
    }
    const j = city.migration;
    if (!j) {
      if (city.seasonalCamp && (city.campReadyAt ?? 0) <= world.time) {
        const hall = world.getBuilding(city.townHall);
        const before = hall?.rally;
        if (hall) hall.rally = city.seasonalCamp;
        if (startMigration(world,city,true)) {
          if (hall) hall.rally = before ?? null;
          city.campReadyAt = world.time + 15;
        }
      }
      continue;
    }
    const sq = world.getSquad(j.cart);
    if (!sq || sq.destroyed || world.time >= j.deadline) {
      land(world,city,j,false);
      continue;
    }
    const {x,z} = j.arrival;
    if (Math.hypot(sq.anchor.x-x,sq.anchor.z-z) < 6) {
      j.unpack -= dt;
      if (j.unpack <= 0) land(world,city,j,true);
    } else if (j.retryAt <= world.time) {
      j.retryAt = world.time + 3;
      if (!sq.engaged && !sq.retreating && (!sq.moving || sq.job || sq.order.kind !== 'move' || Math.hypot(sq.order.target.x-x,sq.order.target.z-z) > 6)) {
        endJob(world,econOf(world),sq,false);
        walkTo(world,sq,x,z,0);
      }
    }
  }
}
