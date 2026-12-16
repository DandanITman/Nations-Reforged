import { GARDEN_WIDTH } from '../../data/districts';
// Auto Farms slots (GDD 6.2, docs/TECH.md sections 22 and 32): rows of touching 14 by 14 m fields around
// the Town Hall, aligned to its axis, at most 60 m out, on open gentle ground clear of everything else
// (rare resource sites too, TECH 31). The row pattern comes from layoutFields (fieldLayout.ts).
// Free slots are only a plan (play-test round 10): a building placed over them moves them to the next
// free ground (refitFarmSlots), and a farm placed by hand anywhere in a city takes one of its free open
// slots over (farmSiteAt, claimFarmSlot).

import { BUILDINGS, FARMS_PER_LEVEL } from '../../data/buildings';
import type { Building, City, FarmSlot } from '../types';
import type { World } from '../World';
import { fieldRise, FIELD_HALF, layoutFields, layoutSeed, type FieldPick } from './fieldLayout';
import { footX, footZ, rectsOverlap } from './geometry';
import { BUILD_CLEARANCE, buildingProblem, depositProblem, groundProblem, rareProblem } from './site';
import { cityRadiusOf } from './territory';
import { CITYFORT_FIELD, isRus } from './urban';

/** Deposits keep this much clear ground around them from fields. */
const FARM_DEPOSIT_CLEARANCE = 2;
/** A farm order this close to a slot centre snaps onto it (m). */
export const FARM_SNAP = 2;

/**
 * Can a field of `city` go at (x, z) facing `rot`? '' when it can. `wild` (play-test round 16: a farm placed
 * by hand, or slots the open ground has no room for) may clear forest floor: its trees are cut when it is
 * placed (site.ts cutTreesUnder).
 */
export function fieldProblem(world: World, city: City, x: number, z: number, rot: number, wild = false): string {
  if (isRus(world, city.owner) && Math.hypot(x - city.x, z - city.z) < CITYFORT_FIELD) return 'Place farms beyond the Cityfort';
  const h = world.players[city.owner]?.nation==='haudenosaunee' ? GARDEN_WIDTH / 2 : FIELD_HALF;
  // Inside the city's own reach, and never on another player's ground.
  const r = cityRadiusOf(city);
  for (let k = 0; k < 4; k++) {
    const lx = k === 0 || k === 3 ? -h : h;
    const lz = k < 2 ? -h : h;
    const px = footX(x, rot, lx, lz);
    const pz = footZ(z, rot, lx, lz);
    if (Math.hypot(px - city.x, pz - city.z) > r) return 'Outside the city';
    const o = world.territory.ownerAt(px, pz);
    if (o !== -1 && o !== city.owner) return 'In enemy territory';
  }
  return (
    groundProblem(world, x, z, h, h, rot, false, true, wild, world.players[city.owner]?.nation==='inca') ||
    depositProblem(world.map, x, z, h, h, rot, null, FARM_DEPOSIT_CLEARANCE) ||
    rareProblem(world.map, x, z, h, h, rot) ||
    buildingProblem(world, 'farm', x, z, h, h, rot)
  );
}

/** True when the slot's farm still stands (a site, done or razed ruin). */
const slotTaken = (world: World, s: FarmSlot): boolean => s.building !== -1 && world.getBuilding(s.building) !== undefined;

/**
 * Lay out a city's farm slots (GDD 6.2, Auto Farms): up to FARMS_PER_LEVEL[5] fields in rows (see
 * layoutFields), in unlock order, so each city level unlocks the next ones (see unlockedFarmSlots).
 * Slots that `keep` holds (by default those that carry a farm) are kept as they are, in their order,
 * and come first; the rest are planned again around them.
 */
export function planFarmSlots(world: World, city: City, keep: (s: FarmSlot) => boolean = (s) => slotTaken(world, s)): FarmSlot[] {
  const gardens = world.players[city.owner]?.nation==='haudenosaunee';
  const want = gardens ? Math.min(3,1+Math.floor((city.level-1)/2)) : FARMS_PER_LEVEL[FARMS_PER_LEVEL.length - 1]!;
  const th = world.getBuilding(city.townHall);
  const ox = th !== undefined ? th.x : city.x;
  const oz = th !== undefined ? th.z : city.z;
  const rot = th !== undefined ? th.rot : 0;
  const c = Math.cos(rot);
  const s = Math.sin(rot);

  const keptSlots = city.farmSlots.filter(keep);
  const kept: FieldPick[] = keptSlots.map((slot) => {
    const dx = slot.x - ox;
    const dz = slot.z - oz;
    return { lx: dx * c - dz * s, lz: dx * s + dz * c };
  });
  if (gardens) {
    const result = keptSlots.slice();
    const half = GARDEN_WIDTH / 2;
    for (const wild of [false,true]) for (const r of [28,40,51,62,76,90]) {
      for (let j=0;j<20 && result.length<want;j++) {
        const x=ox+r*Math.cos(j*Math.PI/10+rot), z=oz+r*Math.sin(j*Math.PI/10+rot);
        if (result.some(p=>rectsOverlap(x,z,half,half,rot,p.x,p.z,half,half,p.rot))) continue;
        if (!fieldProblem(world,city,x,z,rot,wild)) result.push({x,z,rot,building:-1});
      }
    }
    return result;
  }
  const seed = layoutSeed(world.map.seed, ox, oz);
  const rise = (lx: number, lz: number): number => fieldRise(world.map, ox, oz, rot, lx, lz);
  let picks = layoutFields(seed, want, kept, (lx, lz) => fieldProblem(world, city, footX(ox, rot, lx, lz), footZ(oz, rot, lx, lz), rot) === '', rise);
  // Play-test round 16 (tight cities): short of open ground, the rest may clear forest floor.
  if (picks.length < want) {
    picks = layoutFields(seed, want, picks, (lx, lz) => fieldProblem(world, city, footX(ox, rot, lx, lz), footZ(oz, rot, lx, lz), rot, true) === '', rise);
  }
  return picks.map((p, i) => {
    const k = keptSlots[i];
    if (k !== undefined) return { x: k.x, z: k.z, rot: k.rot, building: slotTaken(world, k) ? k.building : -1 };
    return { x: footX(ox, rot, p.lx, p.lz), z: footZ(oz, rot, p.lx, p.lz), rot, building: -1 };
  });
}

/**
 * Move a city's free slots that `drop` names to the next free ground (play-test round 10): the other
 * slots stay where they are and in their order, and new ones are laid out after them (layoutFields)
 * round everything that stands now. True when a slot was dropped.
 */
export function refitFarmSlots(world: World, city: City, drop: (s: FarmSlot) => boolean): boolean {
  if (!city.farmSlots.some((s) => !slotTaken(world, s) && drop(s))) return false;
  city.farmSlots = planFarmSlots(world, city, (s) => slotTaken(world, s) || !drop(s));
  return true;
}

/** True when a free slot lies under building `b` or within BUILD_CLEARANCE of it (farms may touch). */
function slotUnder(world: World, city: City, s: FarmSlot, b: Building): boolean {
  if (slotTaken(world, s)) return false;
  const gap = b.type === 'farm' ? 0 : BUILD_CLEARANCE;
  const half = world.players[city.owner]?.nation === 'haudenosaunee' ? GARDEN_WIDTH / 2 : FIELD_HALF;
  return rectsOverlap(s.x, s.z, half, half, s.rot, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, gap);
}

/**
 * A building was placed (play-test round 10: free farm fields no longer block buildings): every city
 * with free slots under it, or too close to it for a farm, plans those slots again elsewhere.
 * Wall pieces and earthworks are left to their own code (forts refit slots on their own).
 */
export function clearFieldsUnder(world: World, b: Building): void {
  const kind = BUILDINGS[b.type].kind;
  if (kind === 'piece' || kind === 'earthwork') return;
  for (const city of world.cities) {
    if (city.ruined) continue;
    refitFarmSlots(world, city, (s) => slotUnder(world, city, s, b));
  }
}

/** How many of a city's slots (the first ones) its level unlocks. */
export function unlockedFarmSlots(city: City): number {
  return FARMS_PER_LEVEL[Math.max(0, Math.min(FARMS_PER_LEVEL.length - 1, city.level))] ?? 0;
}

/** A farm slot found near a point. */
export interface FarmSlotRef {
  city: City;
  /** Index in city.farmSlots. */
  index: number;
  slot: FarmSlot;
  /** The city's level allows a farm on it. */
  unlocked: boolean;
  /** No farm stands on it. */
  free: boolean;
}

/**
 * The slot of one of `owner`'s cities whose centre is nearest to (x, z) within `tolerance` meters,
 * or null. Placement snaps a farm order onto it.
 */
export function farmSlotNear(world: World, owner: number, x: number, z: number, tolerance = FARM_SNAP): FarmSlotRef | null {
  let best: FarmSlotRef | null = null;
  let bestD = tolerance;
  for (const city of world.cities) {
    if (city.owner !== owner || city.ruined) continue;
    const open = unlockedFarmSlots(city);
    const slots = city.farmSlots;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]!;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d > bestD) continue;
      bestD = d;
      best = { city, index: i, slot: s, unlocked: i < open, free: !slotTaken(world, s) };
    }
  }
  return best;
}

/** Where a farm ordered at a spot goes: the city, the slot it takes (an index in city.farmSlots) and its place. */
export interface FarmSite {
  city: City;
  index: number;
  x: number;
  z: number;
  rot: number;
  /** True when the order snapped onto the slot itself; false for a farm placed by hand off the slots. */
  onSlot: boolean;
}

/**
 * Where `owner`'s farm ordered at (x, z) facing `rot` goes, or the reason it cannot go there. Within
 * FARM_SNAP of a free open slot it snaps onto that slot. Anywhere else in an own city's territory
 * (build mode, play-test round 10) it stands where it was ordered and takes over the city's free open
 * slot nearest to it, so a city still has at most its level's farms (see claimFarmSlot). The ground
 * and the other buildings are checkPlacement's to judge.
 */
export function farmSiteAt(world: World, owner: number, x: number, z: number, rot: number): FarmSite | string {
  const ref = farmSlotNear(world, owner, x, z);
  if (ref !== null && !ref.free) return 'Field already has a farm';
  // A rotated field must pass the full ground test and update the reserved footprint.
  if (ref !== null && ref.unlocked && rot === ref.slot.rot) {
    return { city: ref.city, index: ref.index, x: ref.slot.x, z: ref.slot.z, rot, onSlot: true };
  }
  const city = world.getCity(world.territory.cityAt(x, z));
  if (city === undefined || city.owner !== owner || city.ruined) return 'Must be in your territory';
  const open = unlockedFarmSlots(city);
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < Math.min(open, city.farmSlots.length); i++) {
    const s = city.farmSlots[i]!;
    if (slotTaken(world, s)) continue;
    const d = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best < 0) {
    for (let i = open; i < city.farmSlots.length; i++) if (!slotTaken(world, city.farmSlots[i]!)) return 'Needs a higher city level';
    return 'No free farm slots';
  }
  return { city, index: best, x, z, rot, onSlot: false };
}

/**
 * Farm `b` was placed at `site`: its slot carries it. A farm placed by hand moves its slot to where it
 * stands, and the free slots it covers move on (refitFarmSlots).
 */
export function claimFarmSlot(world: World, site: FarmSite, b: Building): void {
  const slot = site.city.farmSlots[site.index];
  if (slot === undefined) return;
  slot.building = b.id;
  if (site.onSlot) return;
  slot.x = b.x;
  slot.z = b.z;
  slot.rot = b.rot;
  for (const city of world.cities) {
    if (city.ruined) continue;
    refitFarmSlots(world, city, (s) => slotUnder(world, city, s, b));
  }
}
