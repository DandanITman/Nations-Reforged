// Thirteen Starts (data/starts.ts): what each nation begins a skirmish with besides the common start of
// economy/skirmish.ts. Runs once, after the objectives, so the Free Cities stand and no gift lands on a
// site. Uses what the nations own already: fields, rings, stores, prestige, wagons, planted woods, shops,
// traplines and embassies. No random numbers: the same map gives the same start.

import { localToWorld } from '../core/math';
import { BUILDINGS, type BuildingTypeId } from '../data/buildings';
import { TRADE_GOODS } from '../data/market';
import { START_RESOURCE_SCALE } from '../data/maps';
import { unitForAge } from '../data/roster';
import { RESOURCES } from '../data/resources';
import { STARTS } from '../data/starts';
import { checkPlacementOffFields } from './cities';
import { placeBuilding } from './economy/construction';
import { updateCityLevel } from './economy/growth';
import { nationOf, refreshPlayer, refund, spawnFor } from './economy/players';
import { civilTypeId, placeCitizen, START_CITIZENS } from './economy/skirmish';
import { plantTrees, stepTrees, treesOf } from './economy/trees';
import { doorOf, nearestFor } from './economy/work';
import { stock } from './nations/easternRules';
import { startOnWagon } from './nations/migration';
import { woodCount } from './nations/projects';
import { forestPlan } from './nations/woodland';
import { wallUp } from './objectives/citystate';
import type { TreeInstance } from './map/types';
import type { Building, City } from './types';
import type { World } from './World';

const spot = { x: 0, z: 0 };

/** Sides of the hall a gift is tried on, from the hall's facing (radians): never straight before the door. */
const SIDES = [Math.PI / 2, -Math.PI / 2, (3 * Math.PI) / 4, (-3 * Math.PI) / 4, Math.PI, Math.PI / 4, -Math.PI / 4, 1.1, -1.1, 2, -2];

/** A finished building of `type` near the hall: the first place that fits, or the best by `score`. */
function giftBuilding(world: World, city: City, hall: Building, type: BuildingTypeId, far: number, score?: (x: number, z: number) => number): Building | null {
  const owner = city.owner;
  let best: { x: number; z: number; rot: number } | null = null;
  let bestScore = 0;
  for (let r = hall.d / 2 + BUILDINGS[type].d / 2 + 5; r <= far && (best === null || score !== undefined); r += 4) {
    for (const side of SIDES) {
      const a = hall.rot + side;
      const x = hall.x + Math.sin(a) * r;
      const z = hall.z + Math.cos(a) * r;
      const rot = Math.atan2(hall.x - x, hall.z - z);
      const v = score === undefined ? 1 : score(x, z);
      if (v <= bestScore || !checkPlacementOffFields(world, owner, type, x, z, rot).ok) continue;
      best = { x, z, rot };
      bestScore = v;
      if (score === undefined) break;
    }
  }
  return best === null ? null : placeBuilding(world, owner, type, best.x, best.z, best.rot, city.id, true);
}

/** A squad beside the citizens before the door. */
function giftSquad(world: World, hall: Building, typeId: string, side: number, ahead: number) {
  doorOf(world, hall, 3, spot);
  const p = localToWorld({ x: spot.x, z: spot.z }, hall.rot, side, ahead);
  return nearestFor(world, hall.owner, p.x, p.z, 20, spot) ? spawnFor(world, hall.owner, typeId, spot.x, spot.z, hall.rot) : null;
}

/** The thickest wood that fits beside the hall. */
function nearWood(world: World, hall: Building): TreeInstance[] | null {
  let best: TreeInstance[] | null = null;
  for (const r of [32, 38, 44]) {
    for (const side of SIDES) {
      const trees = forestPlan(world, hall.owner, { x: hall.x + Math.sin(hall.rot + side) * r, z: hall.z + Math.cos(hall.rot + side) * r });
      if (typeof trees !== 'string' && trees.length > (best?.length ?? 0)) best = trees;
    }
  }
  return best;
}

/** Give one player its nation's start. False when a part of it found no place. */
function give(world: World, city: City, hall: Building): boolean {
  const owner = city.owner;
  const nation = nationOf(world, owner);
  const { gift } = STARTS[nation];
  const ps = world.player(owner);
  // A small starting stock loses its share only, a large one no more than a normal one.
  const scale = Math.min(1, START_RESOURCE_SCALE[world.rules.resources]);
  for (const r of RESOURCES) {
    const n = gift.stock?.[r] ?? 0;
    ps.resources[r] = Math.max(0, ps.resources[r] + (n < 0 ? n * scale : n));
  }
  for (let i = 0; i < (gift.scouts ?? 0); i++) giftSquad(world, hall, civilTypeId(nation, 'scout'), 4 * (i + 1), 9);
  for (let i = 0; i < (gift.citizens ?? 0); i++) placeCitizen(world, hall, START_CITIZENS + i);
  if (gift.squad) {
    const type = unitForAge(nation, 'spear', ps.age);
    // On guard before the people, facing out.
    if (type === null || giftSquad(world, hall, type, 0, 5) === null) return false;
  }
  if (gift.elephant) {
    const sq = giftSquad(world, hall, civilTypeId(nation, 'caravan'), 8, 4);
    if (sq === null) return false;
    sq.name = 'Old Work Elephant';
    sq.hauls = true;
    // It carries for the lodges, never for a trade route, and costs no room.
    sq.delivery = true;
    sq.levyPop = 0;
  }
  if (gift.prestige) ps.prestige = (ps.prestige ?? 0) + gift.prestige;
  if (gift.farms) {
    let left = gift.farms;
    for (const s of city.farmSlots) {
      if (left === 0) break;
      if (s.building !== -1) continue;
      s.building = placeBuilding(world, owner, 'farm', s.x, s.z, s.rot, city.id, true).id;
      left--;
    }
    if (left > 0) return false;
  }
  if (gift.palisade) {
    // A palisade in every start age: a later one would raise a stone wall for nothing.
    const { age } = ps;
    const before = world.buildings.length;
    ps.age = 1;
    wallUp(world, city);
    ps.age = age;
    if (world.buildings.length === before) return false;
  }
  if (gift.store) {
    const b = giftBuilding(world, city, hall, 'market', 50);
    if (b === null) return false;
    b.reserve = gift.store;
    stock(b).inFull = 1;
    // Once opened it is a Market in the first minutes, which would sell the way to the next age: few
    // traders know it yet.
    for (const g of TRADE_GOODS) ps.market[g] = gift.prices ?? 1;
  }
  if (gift.shop) {
    const b = giftBuilding(world, city, hall, 'house', 50);
    if (b === null) return false;
    stock(b).byFirstShop = 1;
  }
  if (gift.lodge) {
    const at = { x: 0, z: 0 };
    // The most trees in reach, and the nearer place of two alike.
    const b = giftBuilding(world, city, hall, 'woodcutter', 62, (x, z) => {
      at.x = x;
      at.z = z;
      const n = woodCount(world, at as Building);
      return n < 12 ? 0 : n - Math.hypot(x - hall.x, z - hall.z) / 100;
    });
    if (b === null) return false;
    b.practice = 'fur';
  }
  if (gift.wood) {
    const trees = nearWood(world, hall);
    if (trees === null) return false;
    plantTrees(world, trees, 0);
    // Full grown from the first moment, and part of the map from then on: every guest of an online match
    // makes the same wood, so its trees keep the map's shared indices (multiplayer/replicaDetails.ts).
    stepTrees(world);
    delete treesOf(world).plantedFrom;
  }
  if (gift.embassy) {
    let near: City | undefined;
    let nearD = Infinity;
    for (const c of world.cities) {
      const d = Math.hypot(c.x - city.x, c.z - city.z);
      if (!c.freeCity || d >= nearD) continue;
      near = c;
      nearD = d;
    }
    if (near === undefined) return false;
    near.freeCity!.embassies.push(owner);
    // The envoys tell where the city lies.
    world.vision.reveal(owner, near.x, near.z, 45, 20);
  }
  if (gift.wagon) startOnWagon(world, city);
  return true;
}

/** Every player's own start (never the neutral side), after setupSkirmish and setupObjectives. */
export function setupStarts(world: World): void {
  for (const p of world.players) {
    if (p.neutral === true) continue;
    const ps = world.playerStates[p.id];
    const city = ps && world.getCity(ps.capital);
    const hall = city && world.getBuilding(city.townHall);
    if (ps === undefined || city === undefined || hall === undefined) continue;
    if (!give(world, city, hall)) {
      refund(ps, STARTS[p.nation].second);
      (ps.legacy ??= {}).secondStart = 1;
    }
    if (!city.migration) updateCityLevel(world, city, true);
    refreshPlayer(world, p.id);
    ps.pop = 0;
    for (const sq of world.squads) if (sq.owner === p.id && !sq.destroyed) ps.pop += sq.levyPop ?? sq.type.pop;
  }
}
