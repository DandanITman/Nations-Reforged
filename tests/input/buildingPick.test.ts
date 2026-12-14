import { describe, expect, it } from 'vitest';
import {
  BUILDING_PICK_HEIGHT,
  buildingAtPoint,
  pickHeightOf,
  inFootprint,
  pickBuildingOnRay,
  rayBoxEntry,
  toLocal,
  type Local,
} from '../../src/input/buildingPick';
import { buildModel, ERAS, NATION_IDS, TYPE_IDS } from '../../src/render/buildings/models';
import { buildPieceModel, Variant } from '../../src/render/forts/models';
import type { Building } from '../../src/sim/types';
import type { BuildingTypeId } from '../../src/data/buildings';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';
import { structureDefaults } from '../../src/sim/structures';

function building(world: World, type: BuildingTypeId, x: number, z: number, rot: number, owner = 0): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot,
    state: 'done',
    progress: 0,
    integrity: 100,
    maxIntegrity: 100,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
  ...structureDefaults(type),
  };
  world.addBuilding(b);
  return b;
}

describe('footprint math', () => {
  it('maps world offsets into the local frame (local +z along the facing)', () => {
    const out: Local = { x: 0, z: 0 };
    // Facing +x (rot = PI/2): a point ahead along +x is local +z.
    toLocal(5, 0, Math.PI / 2, out);
    expect(out.x).toBeCloseTo(0);
    expect(out.z).toBeCloseTo(5);
    // Local +x for rot = PI/2 is (cos, -sin) = (0, -1) on the map.
    toLocal(0, -3, Math.PI / 2, out);
    expect(out.x).toBeCloseTo(3);
    expect(out.z).toBeCloseTo(0);
  });

  it('tests rotated footprints with a margin', () => {
    // 12 wide (local x) by 4 deep (local z), turned 90 degrees: long along map z.
    expect(inFootprint(100, 105, 100, 100, Math.PI / 2, 12, 4, 0)).toBe(true);
    expect(inFootprint(105, 100, 100, 100, Math.PI / 2, 12, 4, 0)).toBe(false);
    expect(inFootprint(102.3, 100, 100, 100, Math.PI / 2, 12, 4, 0.4)).toBe(true);
  });
});

describe('rayBoxEntry', () => {
  it('hits a box from above and reports the entry distance', () => {
    // Straight down from 20 m onto a box 0 to 10 m tall.
    const t = rayBoxEntry(100, 20, 100, 0, -1, 0, 100, 100, 0, 3, 3, 0, 10);
    expect(t).toBeCloseTo(10);
  });

  it('misses beside a turned box and hits its turned corner', () => {
    // A 2 by 10 box turned 90 degrees lies long along map x.
    expect(rayBoxEntry(104, 20, 100, 0, -1, 0, 100, 100, Math.PI / 2, 1, 5, 0, 5)).toBeCloseTo(15);
    expect(rayBoxEntry(100, 20, 104, 0, -1, 0, 100, 100, Math.PI / 2, 1, 5, 0, 5)).toBe(-1);
  });

  it('hits a roof seen at an angle before the ground behind it', () => {
    // Looking down at 45 degrees toward +z: the ray enters the box side, not the ground point beyond.
    const t = rayBoxEntry(100, 30, 70, 0, -1, 1, 100, 100, 0, 5, 5, 0, 10);
    expect(t).toBeGreaterThan(0);
    const y = 30 - t;
    const z = 70 + t;
    expect(z).toBeCloseTo(95);
    expect(y).toBeCloseTo(5);
  });
});

describe('pickBuildingOnRay', () => {
  it('picks the nearest building along the ray and skips razed ones', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 2 });
    const near = building(world, 'barracks', 100, 90, 0);
    const far = building(world, 'library', 100, 120, 0);
    // The flat test map is 5 m high. A level ray at 8 m along +z passes through both boxes.
    const ray = { ox: 100, oy: 8, oz: 40, dx: 0, dy: 0, dz: 1 };
    expect(pickBuildingOnRay(world, ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz)).toBe(near);
    near.state = 'razed';
    expect(pickBuildingOnRay(world, ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz)).toBe(far);
    expect(pickBuildingOnRay(world, 10, 40, 10, 0, -1, 0)).toBeNull();
    expect(BUILDING_PICK_HEIGHT.town_hall).toBeGreaterThan(BUILDING_PICK_HEIGHT.farm);
  });

  it('pick boxes are as tall as the render kit models (farms keep a low box)', () => {
    for (const type of TYPE_IDS) {
      if (type === 'farm') continue;
      let top = 0;
      for (const nation of NATION_IDS) for (let era = 1; era <= ERAS; era++) top = Math.max(top, buildModel(type, nation, era).height);
      expect(BUILDING_PICK_HEIGHT[type], type).toBeGreaterThanOrEqual(top);
    }
  });

  it('wall piece boxes cover the fort kit pieces of their own height', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 2 });
    for (const kind of ['wall', 'gate', 'tower'] as const) {
      const b = building(world, kind, 100, 100, 0);
      for (const nation of NATION_IDS) {
        for (let era = 1; era <= ERAS; era++) {
          const m = buildPieceModel(kind, nation, era, 4, Variant.Whole);
          b.fort = { ring: 1, layout: 'tight', era, material: 'stone', buildTime: 1, paid: {}, weapon: null, height: m.hgt };
          expect(pickHeightOf(b), `${kind} ${nation} ${era}`).toBeGreaterThanOrEqual(m.top);
        }
      }
    }
  });

  it('finds the building whose footprint holds a ground point', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 2 });
    const farm = building(world, 'farm', 60, 60, 0.3);
    expect(buildingAtPoint(world, 63, 58)).toBe(farm);
    expect(buildingAtPoint(world, 80, 80)).toBeNull();
  });
});
