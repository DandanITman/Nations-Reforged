import { describe, expect, it } from 'vitest';
import { BUILDINGS, CITY_MIN_SPACING, FARMS_PER_LEVEL, type BuildingTypeId } from '../../src/data/buildings';
import {
  buildingAt,
  checkPlacement,
  cityLevelFor,
  CITY_NAMES,
  depositAt,
  farmSiteAt,
  farmSlotNear,
  fieldProblem,
  footprintCorners,
  type FarmSite,
  mineDepositAt,
  nextCityName,
  planFarmSlots,
  regionAt,
  setFootprint,
  Territory,
  cityBorderRadius,
  unlockedFarmSlots,
} from '../../src/sim/cities';
import { placeBuilding } from '../../src/sim/economy/construction';
import { TREE_SAPLING, treeFelled, treesOf } from '../../src/sim/economy/trees';
import { generateMap } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import type { Building, City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';

const world = (map: MapData = flatMap(400)): World => new World(map, { players: PLAYERS, seed: 1 });

function building(w: World, type: BuildingTypeId, owner: number, city: number, x: number, z: number, rot = 0): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city,
    x,
    z,
    rot,
    state: 'done',
    progress: def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: def.gathers,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
  ...structureDefaults(type),
  };
  w.addBuilding(b);
  setFootprint(w, b, true);
  return b;
}

/** A city with a finished Town Hall at (x, z), its territory and (unless `slots` is false) its farm slots. */
function city(w: World, owner: number, x: number, z: number, rot = 0, slots = true): City {
  const id = w.newCityId();
  const th = building(w, 'town_hall', owner, id, x, z, rot);
  const c: City = {
    id,
    owner,
    name: nextCityName(w, owner),
    x,
    z,
    level: 1,
    capital: w.cities.every((o) => o.owner !== owner),
    radius: 0,
    townHall: th.id,
    region: regionAt(w.map, x, z),
    farmSlots: [],
    founded: w.time,
  ...cityDefaults(),
  };
  w.addCity(c);
  c.radius = cityBorderRadius(w, c);
  w.territory.rebuild(w.cities);
  if (slots) c.farmSlots = planFarmSlots(w, c);
  return c;
}

const reason = (w: World, owner: number, type: BuildingTypeId, x: number, z: number, rot = 0): string =>
  checkPlacement(w, owner, type, x, z, rot).reason;

/** True when a mine fits beside deposit `d` somewhere on rings 5 to 10 m outside its outcrop. */
function mineSpotBeside(w: World, owner: number, d: MapData['deposits'][number]): boolean {
  for (const out of [5, 7.5, 10]) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const x = d.x + Math.sin(a) * (d.radius + out);
      const z = d.z + Math.cos(a) * (d.radius + out);
      for (const rot of [a, a + Math.PI / 4]) if (checkPlacement(w, owner, 'mine', x, z, rot).ok && mineDepositAt(w.map, x, z) === d) return true;
    }
  }
  return false;
}

describe('Territory', () => {
  const mk = (id: number, owner: number, x: number, z: number, radius: number, level = 1): City => ({
    id,
    owner,
    name: `C${id}`,
    x,
    z,
    level,
    capital: false,
    radius,
    townHall: -1,
    region: -1,
    farmSlots: [],
    founded: 0,
  ...cityDefaults(),
  });

  it('gives each 8 m cell to the nearest covering city and bumps the version', () => {
    const t = new Territory(flatMap(400));
    expect(t.cols).toBe(50);
    expect(t.ownerAt(100, 100)).toBe(-1);
    const v0 = t.version;
    t.rebuild([mk(1, 0, 100, 200, 90), mk(2, 1, 220, 200, 90)]);
    expect(t.version).toBe(v0 + 1);
    expect(t.ownerAt(100, 200)).toBe(0);
    expect(t.ownerAt(220, 200)).toBe(1);
    // Overlap: the nearer city wins on both sides of the midline (x = 160).
    expect(t.ownerAt(150, 200)).toBe(0);
    expect(t.cityAt(150, 200)).toBe(1);
    expect(t.ownerAt(172, 200)).toBe(1);
    expect(t.cityAt(172, 200)).toBe(2);
    // Outside both radii.
    expect(t.ownerAt(100, 310)).toBe(-1);
    expect(t.ownerAt(-5, 10)).toBe(-1);
    expect(t.cityAt(1000, 10)).toBe(-1);
    // Every owned cell centre lies within its city's radius and no other city is nearer.
    const cities = [mk(1, 0, 100, 200, 90), mk(2, 1, 220, 200, 90)];
    for (let cz = 0; cz < t.rows; cz++) {
      for (let cx = 0; cx < t.cols; cx++) {
        const x = (cx + 0.5) * t.cell;
        const z = (cz + 0.5) * t.cell;
        const d = cities.map((c) => Math.hypot(c.x - x, c.z - z));
        const covering = cities.filter((c, i) => d[i]! <= c.radius);
        const o = t.owner[cz * t.cols + cx]!;
        if (covering.length === 0) expect(o).toBe(-1);
        else expect(o).toBe(cities[d.indexOf(Math.min(...covering.map((c) => d[cities.indexOf(c)]!)))]!.owner);
      }
    }
  });

  it('uses the level radius when a city has none, and sync rebuilds only on change', () => {
    const t = new Territory(flatMap(400));
    const c = mk(1, 0, 200, 200, 0, 3);
    t.rebuild([c]);
    expect(t.ownerAt(200 + 85, 200)).toBe(0);
    expect(t.ownerAt(200 + 95, 200)).toBe(-1);
    const v = t.version;
    expect(t.sync([c])).toBe(false);
    expect(t.version).toBe(v);
    c.radius = 120;
    expect(t.sync([c])).toBe(true);
    expect(t.version).toBe(v + 1);
    expect(t.ownerAt(200 + 115, 200)).toBe(0);
    expect(t.sync([])).toBe(true);
    expect(t.ownerAt(200, 200)).toBe(-1);
  });

  it('adds 10 m per Civic 2 and Civic 4 to a city radius', () => {
    const w = world();
    const c = city(w, 0, 100, 100, 0, false);
    const d = city(w, 1, 400, 400, 0, false);
    expect(cityBorderRadius(w, c)).toBe(70);
    c.level = 5;
    expect(cityBorderRadius(w, c)).toBe(110);
    c.level = 1;
    w.player(0).techs.push('civic_2');
    expect(cityBorderRadius(w, c)).toBe(80);
    w.player(0).techs.push('civic_4');
    c.level = 2;
    d.level = 2;
    expect(cityBorderRadius(w, c)).toBe(100);
    expect(cityBorderRadius(w, d)).toBe(80);
  });
});

describe('checkPlacement', () => {
  it('needs own territory for everything but a Town Hall', () => {
    const w = world();
    city(w, 0, 100, 100, 0, false);
    expect(checkPlacement(w, 0, 'barracks', 100, 140, 0)).toEqual({ ok: true, reason: '' });
    expect(reason(w, 0, 'barracks', 100, 190)).toBe('Must be in your territory');
    expect(reason(w, 1, 'barracks', 100, 140)).toBe('Must be in your territory');
    // A footprint poking over the border is refused too.
    expect(reason(w, 0, 'barracks', 100, 100 + 70 - 3)).toBe('Must be in your territory');
  });

  it('keeps Town Halls CITY_MIN_SPACING apart and out of enemy land', () => {
    const w = world(flatMap(600));
    city(w, 0, 150, 300, 0, false);
    expect(reason(w, 0, 'town_hall', 150 + CITY_MIN_SPACING - 5, 300)).toBe('Too close to another city');
    expect(reason(w, 1, 'town_hall', 150 + CITY_MIN_SPACING - 5, 300)).toBe('Too close to another city');
    expect(checkPlacement(w, 0, 'town_hall', 150 + CITY_MIN_SPACING + 5, 300, 0).ok).toBe(true);
    // Enemy territory reaching past the spacing (a big radius) blocks a rival Town Hall.
    w.cities[0]!.radius = 200;
    w.territory.rebuild(w.cities);
    expect(reason(w, 1, 'town_hall', 150 + CITY_MIN_SPACING + 20, 300)).toBe('In enemy territory');
    expect(checkPlacement(w, 0, 'town_hall', 150 + CITY_MIN_SPACING + 20, 300, 0).ok).toBe(true);
    // A Town Hall still under construction counts as a city to be.
    const hall = building(w, 'town_hall', 0, -1, 150 + CITY_MIN_SPACING + 20, 300);
    hall.state = 'site';
    expect(reason(w, 1, 'town_hall', 150 + CITY_MIN_SPACING + 20, 300 + CITY_MIN_SPACING - 5)).toBe('Too close to another city');
    hall.state = 'razed';
    expect(reason(w, 1, 'town_hall', 150 + CITY_MIN_SPACING + 20, 300 + CITY_MIN_SPACING - 5)).not.toBe('Too close to another city');
  });

  it('checks the age, the map edge and the per-city limit', () => {
    const w = world();
    const c = city(w, 0, 100, 100, 0, false);
    expect(reason(w, 0, 'stable', 100, 140)).toBe('Needs the Classical Age');
    w.player(0).age = 2;
    expect(checkPlacement(w, 0, 'stable', 100, 140, 0).ok).toBe(true);
    expect(reason(w, 1, 'town_hall', 3, 300)).toBe('Outside the map');
    expect(reason(w, 0, 'barracks', Number.NaN, 300)).toBe('Outside the map');
    expect(checkPlacement(w, 0, 'library', 140, 100, 0).ok).toBe(true);
    building(w, 'library', 0, c.id, 140, 100);
    expect(reason(w, 0, 'library', 100, 140)).toBe('Only one Library per city');
    // Barracks have no limit.
    building(w, 'barracks', 0, c.id, 100, 140);
    expect(checkPlacement(w, 0, 'barracks', 60, 100, Math.PI / 2).ok).toBe(true);
    // Razed buildings do not count toward the limit.
    w.buildings.find((b) => b.type === 'library')!.state = 'razed';
    expect(reason(w, 0, 'library', 100, 60)).not.toBe('Only one Library per city');
  });

  it('packs buildings half a metre apart but never blocks the way (play-test round 16)', () => {
    const w = world();
    const c = city(w, 0, 100, 100, 0, false);
    building(w, 'barracks', 0, c.id, 100, 140);
    // Barracks: 11 by 9 at (100, 140). A woodcutter-sized library 9 by 9 right beside it overlaps.
    expect(reason(w, 0, 'library', 108, 140)).toBe('Too close to another building');
    // A quarter metre apart: refused.
    expect(reason(w, 0, 'library', 100 + 5.5 + 0.25 + 4.5, 140)).toBe('Too close to another building');
    // 1 m apart: fine in round 16 (the way round them stays open).
    expect(checkPlacement(w, 0, 'library', 100 + 5.5 + 1 + 4.5, 140, 0).ok).toBe(true);
    // A 12 m lane between two cliffs: a barracks turned across it would cut it in two, so it is refused;
    // along it, it leaves the lane open.
    const w3 = world();
    city(w3, 0, 100, 100, 0, false);
    const nav = w3.map.nav;
    for (let cx = 0; cx < nav.cols; cx++) {
      nav.setCell(cx, nav.cellZ(131), 0);
      nav.setCell(cx, nav.cellZ(145), 0);
    }
    expect(reason(w3, 0, 'barracks', 100, 138, Math.PI / 2)).toBe('Would block the way');
    expect(checkPlacement(w3, 0, 'barracks', 100, 138, 0).ok).toBe(true);
    // Free farm slots no longer block (play-test round 10): the building moves them on when placed.
    const w2 = world();
    const c2 = city(w2, 0, 100, 100);
    for (const s of c2.farmSlots) expect(reason(w2, 0, 'barracks', s.x + 3, s.z - 2, 0.4)).not.toBe('Keep the farm fields clear');
    expect(reason(w2, 1, 'barracks', c2.farmSlots[0]!.x, c2.farmSlots[0]!.z)).toBe('Must be in your territory');
  });

  it('refuses water, steep ground, trees and rocks', () => {
    const map = flatMap(400);
    map.waterLevel = 2;
    // A pond around (60, 160) and a steep bank around (160, 60).
    for (let iz = 0; iz < map.hd; iz++) {
      for (let ix = 0; ix < map.hw; ix++) {
        const x = ix * map.heightRes;
        const z = iz * map.heightRes;
        if (Math.hypot(x - 60, z - 160) < 14) map.heights[iz * map.hw + ix] = 1.5;
        if (x >= 150 && x <= 170 && z <= 120) map.heights[iz * map.hw + ix] = 5 + (x - 150) * 0.5;
      }
    }
    map.trees.push({ x: 140, z: 160, scale: 1, kind: 0, rot: 0 });
    map.nav.setCell(map.nav.cellX(140), map.nav.cellZ(160), 0);
    map.rocks.push({ x: 100, z: 60, radius: 1.5, rot: 0 });
    const w = world(map);
    const c = city(w, 0, 100, 120, 0, false);
    c.radius = 120;
    w.territory.rebuild(w.cities);
    expect(reason(w, 0, 'barracks', 62, 160)).toBe('Cannot build on water');
    expect(reason(w, 0, 'barracks', 160, 60)).toBe('Ground is too steep');
    // A full grown tree is cut when the building goes up (play-test round 16); a young one is in the way.
    expect(checkPlacement(w, 0, 'barracks', 140, 163, 0).ok).toBe(true);
    const w2 = world(map);
    city(w2, 0, 100, 120, 0, false).radius = 120;
    w2.territory.rebuild(w2.cities);
    placeBuilding(w2, 0, 'barracks', 140, 163, 0, w2.cities[0]!.id, false);
    expect(treeFelled(w2, 0)).toBe(true);
    treesOf(w).stage[0] = TREE_SAPLING;
    expect(reason(w, 0, 'barracks', 140, 163)).toBe('Trees in the way');
    expect(reason(w, 0, 'barracks', 100, 63)).toBe('Rocks in the way');
    expect(checkPlacement(w, 0, 'barracks', 120, 190, 0).ok).toBe(true);
  });

  it('puts a woodcutter near 8 trees and a mine on a free stone or metal deposit', () => {
    const map = flatMap(400);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      map.trees.push({ x: 100 + Math.sin(a) * 20, z: 160 + Math.cos(a) * 20, scale: 1, kind: 1, rot: 0 });
    }
    map.deposits.push({ id: 0, kind: 'stone', x: 150, z: 100, radius: 6 });
    map.deposits.push({ id: 1, kind: 'oil', x: 60, z: 100, radius: 6 });
    const w = world(map);
    const c = city(w, 0, 100, 100, 0, false);
    expect(reason(w, 0, 'woodcutter', 100, 160)).toBe('Needs a forest nearby');
    map.trees.push({ x: 110, z: 175, scale: 1, kind: 1, rot: 0 });
    expect(checkPlacement(w, 0, 'woodcutter', 100, 160, 0).ok).toBe(true);

    // A mine stands next to its deposit (play-test round 5): not on it, its edge within MINE_GAP.
    expect(reason(w, 0, 'mine', 130, 130)).toBe('Must be next to a stone, metal or gold deposit');
    expect(reason(w, 0, 'mine', 60, 112)).toBe('Must be next to a stone, metal or gold deposit');
    expect(reason(w, 0, 'mine', 152, 100, 0.3)).toBe('Build beside the deposit, not on it');
    expect(reason(w, 0, 'mine', 150, 108)).toBe('Build beside the deposit, not on it');
    expect(checkPlacement(w, 0, 'mine', 150, 111, 0).ok).toBe(true);
    // Its edge 11 m from the outcrop is near enough; 14 m is too far.
    expect(checkPlacement(w, 0, 'mine', 150, 100 + 6 + 11 + 3.5, 0).ok).toBe(true);
    expect(reason(w, 0, 'mine', 150, 100 + 6 + 14 + 3.5, 0)).toBe('Must be next to a stone, metal or gold deposit');
    // Other buildings stay off deposits.
    expect(reason(w, 0, 'barracks', 150, 111)).toBe('Too close to a deposit');
    expect(reason(w, 0, 'library', 64, 109)).toBe('Too close to a deposit');
    const mine = building(w, 'mine', 0, c.id, 150, 111, 0);
    expect(mineDepositAt(map, mine.x, mine.z)).toBe(map.deposits[0]);
    expect(reason(w, 0, 'mine', 139, 100, 0)).toBe('Deposit already has a mine');
  });

  it('snaps farms onto free unlocked farm slots, judged at the slot, and takes a slot over off them', () => {
    const w = world();
    const c = city(w, 0, 100, 100);
    const open = unlockedFarmSlots(c);
    expect(open).toBe(FARMS_PER_LEVEL[1]);
    const s0 = c.farmSlots[0]!;
    expect(reason(w, 0, 'farm', 300, 300)).toBe('Must be in your territory');
    // Within the 2 m snap the slot's own spot and facing count.
    expect(checkPlacement(w, 0, 'farm', s0.x + 1.2, s0.z - 1.2, 2).ok).toBe(true);
    const ref = farmSlotNear(w, 0, s0.x + 1, s0.z)!;
    expect(ref.index).toBe(0);
    expect(ref.free).toBe(true);
    const farm = building(w, 'farm', 0, c.id, s0.x, s0.z, s0.rot);
    s0.building = farm.id;
    expect(reason(w, 0, 'farm', s0.x, s0.z)).toBe('Field already has a farm');
    // On a locked slot: placed by hand, it takes a free open slot over (judged where it stands).
    const locked = c.farmSlots[open]!;
    const site = farmSiteAt(w, 0, locked.x, locked.z, 0);
    expect(typeof site).toBe('object');
    expect((site as FarmSite).onSlot).toBe(false);
    expect((site as FarmSite).index).toBeLessThan(open);
    expect(checkPlacement(w, 0, 'farm', locked.x, locked.z, 0).ok).toBe(true);
    // With every open slot taken, the next level's are needed.
    for (let i = 1; i < open; i++) c.farmSlots[i]!.building = building(w, 'farm', 0, c.id, c.farmSlots[i]!.x, c.farmSlots[i]!.z, c.farmSlots[i]!.rot).id;
    expect(reason(w, 0, 'farm', locked.x, locked.z)).toBe('Needs a higher city level');
    c.level = 5;
    expect(checkPlacement(w, 0, 'farm', locked.x, locked.z, 0).ok).toBe(true);
    // Neighbouring farms may touch.
    for (const s of c.farmSlots.slice(open)) expect(checkPlacement(w, 0, 'farm', s.x, s.z, s.rot).ok).toBe(true);
    // A rival cannot farm our fields.
    expect(reason(w, 1, 'farm', c.farmSlots[open]!.x, c.farmSlots[open]!.z)).toBe('Must be in your territory');
  });
});

describe('farm slots', () => {
  it('lays rows of touching fields around the Town Hall, aligned to its axis', () => {
    let touching = 0;
    for (const rot of [0, 0.6, -2.2]) {
      const w = world();
      const c = city(w, 0, 200, 200, rot);
      const slots = c.farmSlots;
      expect(slots).toHaveLength(FARMS_PER_LEVEL[5]!);
      const local = slots.map((s) => {
        const dx = s.x - 200;
        const dz = s.z - 200;
        return { lx: dx * Math.cos(rot) - dz * Math.sin(rot), lz: dx * Math.sin(rot) + dz * Math.cos(rot) };
      });
      // One lattice phase per city: offsets minus the phase are whole multiples of 7 m.
      const phx = local[0]!.lx - 7 * Math.round(local[0]!.lx / 7);
      const phz = local[0]!.lz - 7 * Math.round(local[0]!.lz / 7);
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i]!;
        const { lx, lz } = local[i]!;
        expect(s.rot).toBe(rot);
        expect(s.building).toBe(-1);
        expect(Math.abs((lx - phx) / 7 - Math.round((lx - phx) / 7))).toBeLessThan(1e-6);
        expect(Math.abs((lz - phz) / 7 - Math.round((lz - phz) / 7))).toBeLessThan(1e-6);
        expect(Math.hypot(lx, lz)).toBeLessThanOrEqual(60 + 1e-6);
        // At least 13 m between the Town Hall centre and the field.
        expect(Math.hypot(Math.max(0, Math.abs(lx) - 7), Math.max(0, Math.abs(lz) - 7))).toBeGreaterThanOrEqual(13 - 1e-6);
        // Never in the lane in front of the door.
        expect(lz + 7 > 1e-6 && Math.abs(lx) - 7 < 8 - 1e-6).toBe(false);
        // A field fits there (free slots no longer block buildings, play-test round 10).
        expect(fieldProblem(w, c, s.x, s.z, rot)).toBe('');
      }
      // Two fields touch side by side (on a row) or keep a 7 m lane between them.
      const touch = (i: number, j: number): boolean => {
        const dx = Math.abs(local[i]!.lx - local[j]!.lx);
        const dz = Math.abs(local[i]!.lz - local[j]!.lz);
        return (Math.abs(dx - 14) < 1e-6 && dz < 1e-6) || (Math.abs(dz - 14) < 1e-6 && dx < 1e-6);
      };
      for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
          const dx = Math.abs(local[i]!.lx - local[j]!.lx);
          const dz = Math.abs(local[i]!.lz - local[j]!.lz);
          if (touch(i, j)) touching++;
          else expect(Math.max(dx, dz)).toBeGreaterThanOrEqual(21 - 1e-6);
        }
      }
      // Rows are straight and at most 4 fields long.
      const rowOf = local.map((_, i) => i);
      const find = (i: number): number => (rowOf[i] === i ? i : (rowOf[i] = find(rowOf[i]!)));
      for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) if (touch(i, j)) rowOf[find(i)] = find(j);
      const rows = new Map<number, number[]>();
      for (let i = 0; i < slots.length; i++) rows.set(find(i), [...(rows.get(find(i)) ?? []), i]);
      for (const row of rows.values()) {
        expect(row.length).toBeLessThanOrEqual(4);
        const sameZ = row.every((i) => Math.abs(local[i]!.lz - local[row[0]!]!.lz) < 1e-6);
        const sameX = row.every((i) => Math.abs(local[i]!.lx - local[row[0]!]!.lx) < 1e-6);
        expect(sameZ || sameX).toBe(true);
      }
    }
    expect(touching).toBeGreaterThan(0);
  });

  it('avoids deposits, trees and buildings, and keeps slots that have farms', () => {
    const map = flatMap(400);
    map.deposits.push({ id: 0, kind: 'metal', x: 222, z: 222, radius: 6 });
    map.trees.push({ x: 178, z: 222, scale: 1, kind: 0, rot: 0 });
    const w = world(map);
    const c = city(w, 0, 200, 200);
    for (const s of c.farmSlots) {
      expect(Math.hypot(s.x - 222, s.z - 222)).toBeGreaterThan(6 + 7);
      expect(Math.max(Math.abs(s.x - 178), Math.abs(s.z - 222))).toBeGreaterThan(7);
    }
    // Build a farm on slot 2, then plan again around a new barracks: the farm's slot stays put.
    const kept = c.farmSlots[2]!;
    const farm = building(w, 'farm', 0, c.id, kept.x, kept.z, kept.rot);
    kept.building = farm.id;
    const victim = c.farmSlots[0]!;
    building(w, 'barracks', 0, c.id, victim.x, victim.z);
    const again = planFarmSlots(w, c);
    expect(again).toHaveLength(FARMS_PER_LEVEL[5]!);
    expect(again.some((s) => s.building === farm.id && s.x === kept.x && s.z === kept.z)).toBe(true);
    // Slots with farms come first.
    expect(again[0]!.building).toBe(farm.id);
    expect(again.some((s) => Math.hypot(s.x - victim.x, s.z - victim.z) < 1)).toBe(false);
  });

  it('fits 8 fields around a Town Hall on every start area of real maps', () => {
    for (const seed of [42, 1234]) {
      const w = world(generateMap(seed));
      for (const [owner, st] of w.map.starts.entries()) {
        const c = city(w, owner, st.x, st.z, Math.atan2(300 - st.x, 300 - st.z));
        expect(c.farmSlots).toHaveLength(8);
        for (const d of w.map.deposits) {
          for (const s of c.farmSlots) expect(Math.hypot(s.x - d.x, s.z - d.z)).toBeGreaterThan(d.radius + 7);
        }
        // The start's own deposits can take a mine right away.
        const own = w.map.deposits.filter((d) => Math.hypot(d.x - st.x, d.z - st.z) <= 55 && d.kind !== 'oil');
        expect(own.map((d) => d.kind).sort()).toEqual(['metal', 'stone']);
        for (const d of own) expect(mineSpotBeside(w, owner, d), `${d.kind} deposit of start ${owner}`).toBe(true);
      }
    }
  }, 60_000);
});

describe('city levels, names, regions, deposits and corners', () => {
  it('levels a city at 5, 9, 14 and 20 finished buildings (the Town Hall counts)', () => {
    const w = world(flatMap(600));
    const c = city(w, 0, 300, 300, 0, false);
    const want = (n: number): number => (n >= 20 ? 5 : n >= 14 ? 4 : n >= 9 ? 3 : n >= 5 ? 2 : 1);
    let count = 1;
    expect(cityLevelFor(w, c)).toBe(1);
    for (let k = 0; k < 22; k++) {
      const b = building(w, 'barracks', 0, c.id, 40 + (k % 10) * 20, 40 + Math.floor(k / 10) * 20);
      count++;
      expect(cityLevelFor(w, c)).toBe(want(count));
      if (count === 5 || count === 20) {
        // Sites and razed buildings do not count.
        b.state = 'site';
        expect(cityLevelFor(w, c)).toBe(want(count - 1));
        b.state = 'razed';
        expect(cityLevelFor(w, c)).toBe(want(count - 1));
        b.state = 'done';
      }
    }
    building(w, 'barracks', 0, c.id + 99, 500, 500);
    expect(cityLevelFor(w, c)).toBe(5);
  });

  it('names cities from the nation list, never twice in a game', () => {
    const w = new World(flatMap(200), {
      players: [
        { ...PLAYERS[0]!, nation: 'egypt' },
        { ...PLAYERS[1]!, nation: 'egypt' },
      ],
      seed: 1,
    });
    const names = new Set<string>();
    for (let k = 0; k < 50; k++) {
      const n = nextCityName(w, k % 2);
      expect(names.has(n)).toBe(false);
      names.add(n);
    }
    expect([...names].slice(0, 3)).toEqual(['Memphis', 'Thebes', 'Abydos']);
    expect(names.has('Memphis II')).toBe(true);
    for (const list of Object.values(CITY_NAMES)) {
      expect(list.length).toBeGreaterThanOrEqual(20);
      expect(new Set(list).size).toBe(list.length);
    }
    const jp = world();
    expect(nextCityName(jp, 0)).toBe('Kyo');
    expect(nextCityName(jp, 1)).toBe('Winchester');
  });

  it('finds the nearest region and the deposit under a point', () => {
    const map = flatMap(400);
    expect(regionAt(map, 10, 10)).toBe(-1);
    map.regions.push({ id: 0, name: 'Red Ford', x: 100, z: 100 }, { id: 1, name: 'Kestrel Downs', x: 300, z: 300 });
    expect(regionAt(map, 120, 90)).toBe(0);
    expect(regionAt(map, 260, 250)).toBe(1);
    map.deposits.push({ id: 0, kind: 'stone', x: 50, z: 50, radius: 6 }, { id: 1, kind: 'oil', x: 58, z: 50, radius: 6 });
    expect(depositAt(map, 51, 50)?.id).toBe(0);
    expect(depositAt(map, 57, 50)?.id).toBe(1);
    expect(depositAt(map, 53, 50, 'oil')?.id).toBe(1);
    expect(depositAt(map, 51, 50, 'metal')).toBeNull();
    expect(depositAt(map, 80, 80)).toBeNull();
  });

  it('picks the building whose footprint is under a point', () => {
    const w = world();
    const a = building(w, 'barracks', 0, 1, 100, 100, 0.5);
    const b = building(w, 'library', 0, 1, 120, 100);
    expect(buildingAt(w, 100, 100)).toBe(a);
    expect(buildingAt(w, 123, 103)).toBe(b);
    expect(buildingAt(w, 114.5, 100)).toBeNull();
    expect(buildingAt(w, 114.5, 100, 2)).toBe(b);
    expect(buildingAt(w, 50, 50)).toBeNull();
  });

  it('turns footprint corners with the building (local +z is the door side)', () => {
    const c0 = footprintCorners('barracks', 50, 50, 0);
    expect(c0).toEqual([
      { x: 44.5, z: 45.5 },
      { x: 55.5, z: 45.5 },
      { x: 55.5, z: 54.5 },
      { x: 44.5, z: 54.5 },
    ]);
    // Facing +x: the front corners (local +z) end up on the +x side.
    const c1 = footprintCorners('barracks', 50, 50, Math.PI / 2);
    expect(c1[2]!.x).toBeCloseTo(54.5);
    expect(c1[3]!.x).toBeCloseTo(54.5);
    expect(c1[0]!.x).toBeCloseTo(45.5);
    const area = (cs: { x: number; z: number }[]): number =>
      Math.abs(cs.reduce((s, p, i) => s + p.x * cs[(i + 1) % 4]!.z - cs[(i + 1) % 4]!.x * p.z, 0)) / 2;
    expect(area(footprintCorners('town_hall', 10, 20, 0.7))).toBeCloseTo(144);
  });
});
