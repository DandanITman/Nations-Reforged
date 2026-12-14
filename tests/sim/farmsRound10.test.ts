// Play-test round 10: free farm fields no longer block buildings (the building moves them on), and
// a farm may be placed by hand anywhere in a city (it takes a free open slot of the city over).

import { describe, expect, it } from 'vitest';
import { BUILDINGS, FARMS_PER_LEVEL } from '../../src/data/buildings';
import { checkPlacement, farmSiteAt, snapPlacement, unlockedFarmSlots } from '../../src/sim/cities';
import { rectsOverlap } from '../../src/sim/cities/geometry';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import type { Building, City, FarmSlot, SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function econWorld(seed = 1, size = 480): World {
  const world = new World(flatMap(size), { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  const r = world.player(0).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = 5000;
  return world;
}

function run(world: World, seconds: number): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = world.events.lastSeq;
  for (let t = 0; t < Math.round(seconds * 20); t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
    });
  }
  return log;
}

const capitalOf = (world: World): City => world.getCity(world.player(0).capital)!;
const H = BUILDINGS.farm.w * 0.5;
const taken = (world: World, s: FarmSlot): boolean => s.building !== -1 && world.getBuilding(s.building) !== undefined;
/** Free slots of `city` under `b` or within `gap` of it. */
const freeUnder = (world: World, city: City, b: Building, gap: number): FarmSlot[] =>
  city.farmSlots.filter((s) => !taken(world, s) && rectsOverlap(s.x, s.z, H, H, s.rot, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, gap));
const refusals = (log: SimEvent[]): string[] => log.flatMap((e) => (e.kind === 'refused' ? [e.reason] : []));

describe('farm fields move for buildings (play-test round 10)', () => {
  it('honours manual rotation on a reserved field and stores the final footprint', () => {
    const world = econWorld();
    const city = world.cities[0]!;
    const field = city.farmSlots[0]!;
    const rot = field.rot + Math.PI / 2;
    expect(checkPlacement(world, 0, 'farm', field.x, field.z, rot).ok).toBe(true);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'farm', x: field.x, z: field.z, rot });
    world.step();
    const farm = world.buildings.find(b => b.type === 'farm')!;
    expect(farm.rot).toBeCloseTo(rot);
    expect(city.farmSlots.find(s => s.building === farm.id)?.rot).toBeCloseTo(rot);
  });

  it('moves a refused building onto the same grid without changing the chosen facing', () => {
    const w = econWorld();
    const hall = w.buildings[0]!;
    const rot = Math.PI / 12;
    const x = Math.round(hall.x) + 10;
    const z = Math.round(hall.z);
    expect(checkPlacement(w, 0, 'barracks', x, z, rot).ok).toBe(false);
    const spot = snapPlacement(w, 0, 'barracks', x, z, rot, undefined, 6, 0.5)!;
    expect(spot.rot).toBe(rot);
    expect(Number.isInteger(2 * spot.x) && Number.isInteger(2 * spot.z)).toBe(true);
    expect(checkPlacement(w, 0, 'barracks', spot.x, spot.z, spot.rot).ok).toBe(true);
  });

  it('places a building over a free slot and moves only that slot, then Auto Farms still works', () => {
    const world = econWorld();
    const city = capitalOf(world);
    const before = city.farmSlots.map((s) => ({ ...s }));
    expect(before.length).toBe(FARMS_PER_LEVEL[5]);
    const s0 = city.farmSlots[0]!;
    const th = world.getBuilding(city.townHall)!;
    expect(checkPlacement(world, 0, 'barracks', s0.x, s0.z, th.rot).ok).toBe(true);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'barracks', x: s0.x, z: s0.z, rot: th.rot });
    const log = run(world, 0.05);
    expect(refusals(log)).toEqual([]);
    const barracks = world.buildings.find((b) => b.type === 'barracks' && b.owner === 0)!;
    expect(barracks).toBeDefined();
    // No free slot lies under it or within 1 m; the city keeps its slot count.
    expect(freeUnder(world, city, barracks, 1)).toEqual([]);
    expect(city.farmSlots.length).toBe(before.length);
    // The slots it did not touch keep their place and their order; the moved ones come after them.
    const kept = before.filter((s) => !rectsOverlap(s.x, s.z, H, H, s.rot, barracks.x, barracks.z, barracks.w * 0.5, barracks.d * 0.5, barracks.rot, 1));
    expect(kept.length).toBeLessThan(before.length);
    expect(city.farmSlots.slice(0, kept.length).map((s) => [s.x, s.z])).toEqual(kept.map((s) => [s.x, s.z]));
    // Auto Farms fills the open slots, none of them on the barracks.
    for (let k = 0; k < unlockedFarmSlots(city); k++) world.issue({ kind: 'autoFarms', player: 0, city: city.id });
    expect(refusals(run(world, 0.2))).toEqual([]);
    const farms = world.buildings.filter((b) => b.type === 'farm' && b.owner === 0);
    expect(farms).toHaveLength(unlockedFarmSlots(city));
    for (const f of farms) expect(rectsOverlap(f.x, f.z, H, H, f.rot, barracks.x, barracks.z, barracks.w * 0.5, barracks.d * 0.5, barracks.rot, 1)).toBe(false);
  });

  it('lets a farm be placed by hand off the slots: it takes a free open slot over', () => {
    const world = econWorld();
    const city = capitalOf(world);
    const th = world.getBuilding(city.townHall)!;
    // A spot in the city, more than 2 m off every slot, where a field fits.
    let spot: { x: number; z: number } | null = null;
    for (let r = 20; r < 70 && spot === null; r += 3) {
      for (let a = 0; a < 24 && spot === null; a++) {
        const x = th.x + Math.cos((a / 24) * Math.PI * 2) * r;
        const z = th.z + Math.sin((a / 24) * Math.PI * 2) * r;
        if (city.farmSlots.some((s) => Math.hypot(s.x - x, s.z - z) < 5)) continue;
        const site = farmSiteAt(world, 0, x, z, th.rot);
        if (typeof site === 'object' && !site.onSlot && checkPlacement(world, 0, 'farm', x, z, th.rot).ok) spot = { x, z };
      }
    }
    expect(spot).not.toBeNull();
    const freeOpen = (): number => city.farmSlots.slice(0, unlockedFarmSlots(city)).filter((s) => !taken(world, s)).length;
    const open0 = freeOpen();
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'farm', x: spot!.x, z: spot!.z, rot: th.rot });
    expect(refusals(run(world, 0.05))).toEqual([]);
    const farm = world.buildings.find((b) => b.type === 'farm' && b.owner === 0)!;
    // It stands where it was ordered, its slot moved there with it, and one open slot fewer is free.
    expect(farm.x).toBe(spot!.x);
    expect(farm.z).toBe(spot!.z);
    expect(farm.city).toBe(city.id);
    const slot = city.farmSlots.find((s) => s.building === farm.id)!;
    expect(slot).toBeDefined();
    expect([slot.x, slot.z]).toEqual([farm.x, farm.z]);
    expect(city.farmSlots.indexOf(slot)).toBeLessThan(unlockedFarmSlots(city));
    expect(freeOpen()).toBe(open0 - 1);
    expect(freeUnder(world, city, farm, 0)).toEqual([]);
    // Outside the territory it is refused.
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'farm', x: th.x + 200, z: th.z + 200, rot: 0 });
    expect(refusals(run(world, 0.05))).toEqual(['Must be in your territory']);
  });

  it('gives the same slots for the same orders (saves replay them)', () => {
    const slotsAfter = (): FarmSlot[] => {
      const world = econWorld(7);
      const city = capitalOf(world);
      const th = world.getBuilding(city.townHall)!;
      for (const i of [0, 3]) {
        const s = city.farmSlots[i]!;
        world.issue({ kind: 'build', player: 0, squadIds: [], building: 'barracks', x: s.x, z: s.z, rot: th.rot });
        run(world, 0.05);
      }
      world.issue({ kind: 'autoFarms', player: 0, city: city.id });
      run(world, 0.05);
      return city.farmSlots;
    };
    const a = slotsAfter();
    expect(a.some((s) => s.building !== -1)).toBe(true);
    expect(slotsAfter()).toEqual(a);
  });
});
