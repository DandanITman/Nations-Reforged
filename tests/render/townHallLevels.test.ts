// Town Hall looks (play-test round 10): the hall grows with its city's level (1 to 5) and dresses up in
// the later age of each era, inside the same footprint; the renderer swaps it with a pop and scaffolding
// when the level or the age changes, and builds the next age's look while the age is researched.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { buildModel, type BuildingModel, CASTLE_PALACE_VARIANT, hallVariant, HALL_LEVELS, KEY_COUNT, NATION_IDS, ornateAge, TYPE_IDS, variantKey } from '../../src/render/buildings/models';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const SIZE = 600;
const EPS = 1e-3;

function hallOf(world: World, owner: number, x: number, z: number, level: number, era = 1): Building {
  const def = BUILDINGS.town_hall;
  const c: City = {
    id: world.newCityId(),
    owner,
    name: 'Test',
    x,
    z,
    level,
    capital: true,
    radius: 80,
    townHall: -1,
    region: -1,
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  const b: Building = {
    id: world.newBuildingId(),
    type: 'town_hall',
    owner,
    city: c.id,
    x,
    z,
    rot: 0.3,
    state: 'done',
    progress: def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era,
    ...structureDefaults('town_hall'),
  };
  c.townHall = b.id;
  world.addCity(c);
  world.addBuilding(b);
  return b;
}

/**
 * Mean skyline over the footprint: the top of the model in each 1 m cell (0 where nothing stands),
 * averaged over all cells. Thin banner poles barely count; walls, towers and taller roofs do.
 */
function skyline(m: BuildingModel, w: number, d: number): number {
  const pos = m.geometry.getAttribute('position');
  const top = new Map<number, number>();
  for (let i = 0; i < pos.count; i++) {
    const c = Math.floor(pos.getX(i) + w / 2) * 64 + Math.floor(pos.getZ(i) + d / 2);
    top.set(c, Math.max(top.get(c) ?? 0, pos.getY(i)));
  }
  let sum = 0;
  for (const y of top.values()) sum += y;
  return sum / (w * d);
}

function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

describe('Town Hall models by city level and age', () => {
  const { w, d } = BUILDINGS.town_hall;
  it('raises a distinct Japanese palace over the largest standard keep without enlarging its footprint', () => {
    const keep = buildModel('town_hall','japan',3,hallVariant(5,true));
    const palace = buildModel('town_hall','japan',3,CASTLE_PALACE_VARIANT);
    expect(palace.key).not.toBe(keep.key);
    expect(palace.fit).toBeGreaterThan(.97);
    expect(palace.height).toBeGreaterThan(keep.height);
    keep.geometry.dispose();
    palace.geometry.dispose();
  });
  for (const nation of NATION_IDS) {
    it(`${nation}: every level and age look builds inside the footprint and grows with the level`, () => {
      for (let era = 1; era <= 4; era++) {
        for (const orn of [false, true]) {
          const sky: number[] = [];
          const tris: number[] = [];
          for (let lv = 1; lv <= HALL_LEVELS; lv++) {
            const m = buildModel('town_hall', nation, era, hallVariant(lv, orn));
            const tag = `${nation} era ${era} level ${lv}${orn ? ' ornate' : ''}`;
            const pos = m.geometry.getAttribute('position');
            for (let i = 0; i < pos.count; i++) {
              const x = pos.getX(i);
              const z = pos.getZ(i);
              if (!Number.isFinite(x + pos.getY(i) + z)) throw new Error(`${tag}: non-finite vertex`);
              if (Math.abs(x) > w / 2 + EPS || Math.abs(z) > d / 2 + EPS) throw new Error(`${tag}: vertex outside footprint ${x}, ${z}`);
            }
            // Authored inside the footprint: the safety fit barely scales.
            expect(m.fit, tag).toBeGreaterThan(0.97);
            expect(m.triangles, tag).toBeLessThan(6000);
            expect(m.height, tag).toBeGreaterThan(5);
            sky.push(skyline(m, w, d));
            tris.push(m.triangles);
            m.geometry.dispose();
          }
          const tag = `${nation} era ${era}${orn ? ' ornate' : ''}`;
          // Each level builds up and fills the yard more than the last (a moved tree may keep the parts level).
          for (let i = 1; i < sky.length; i++) {
            expect(sky[i], `${tag} level ${i + 1} skyline`).toBeGreaterThan(sky[i - 1]!);
            expect(tris[i], `${tag} level ${i + 1} parts`).toBeGreaterThanOrEqual(tris[i - 1]!);
          }
          expect(sky[4]!, `${tag} level 5 vs 1`).toBeGreaterThan(sky[0]! * 1.4);
          expect(tris[4]!, `${tag} level 5 vs 1`).toBeGreaterThan(tris[0]! * 1.4);
        }
        // The ornate look adds to the plain one.
        const plain = buildModel('town_hall', nation, era, hallVariant(3, false));
        const rich = buildModel('town_hall', nation, era, hallVariant(3, true));
        expect(rich.triangles, `${nation} era ${era} ornate`).toBeGreaterThan(plain.triangles);
        plain.geometry.dispose();
        rich.geometry.dispose();
      }
    });
  }

  it('the later age of each era is the ornate one', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(ornateAge)).toEqual([false, true, false, true, false, true, false, true]);
  });

  it('hall looks have their own model keys, apart from every other model', () => {
    const seen = new Set<number>();
    for (const type of TYPE_IDS) {
      if (type === 'town_hall' || type === 'wonder' || type === 'landmark') continue;
      for (const nation of NATION_IDS) for (let era = 1; era <= 4; era++) seen.add(variantKey(type, nation, era));
    }
    const before = seen.size;
    for (const nation of NATION_IDS) {
      for (let era = 1; era <= 4; era++) {
        for (let lv = 1; lv <= HALL_LEVELS; lv++) {
          for (const orn of [false, true]) {
            const k = variantKey('town_hall', nation, era, hallVariant(lv, orn));
            expect(k).toBeGreaterThanOrEqual(0);
            expect(k).toBeLessThan(KEY_COUNT);
            seen.add(k);
          }
        }
      }
    }
    expect(seen.size).toBe(before + NATION_IDS.length * 4 * HALL_LEVELS * 2);
    // Out-of-range levels clamp.
    expect(hallVariant(0, false)).toBe(hallVariant(1, false));
    expect(hallVariant(9, true)).toBe(hallVariant(5, true));
  });
});

describe('Town Hall in the building renderer', () => {
  it('swaps the hall with a pop and scaffolding when its city levels up or the age turns ornate', () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 3 });
    const hall = hallOf(world, 0, 300, 300, 1);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedVariant(hall.id)).toBe(hallVariant(1, false));
    expect(r.scaffolded(hall.id)).toBe(false);
    const small = r.displayedModel(hall.id)!;
    // The city reaches level 3.
    world.getCity(hall.city)!.level = 3;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedVariant(hall.id)).toBe(hallVariant(3, false));
    expect(r.displayedEra(hall.id)).toBe(1);
    expect(r.scaffolded(hall.id)).toBe(true);
    expect(r.displayedModel(hall.id)!.triangles).toBeGreaterThan(small.triangles);
    // The scaffolding comes down after a moment.
    for (let k = 0; k < 60; k++) r.sync(0, 0.1, cam, 0);
    expect(r.scaffolded(hall.id)).toBe(false);
    // The Classical age (same art era): the ornate look.
    world.playerStates[0]!.age = 2;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedVariant(hall.id)).toBe(hallVariant(3, true));
    expect(r.scaffolded(hall.id)).toBe(true);
  });

  it("builds the hall's next-age look while the Town Hall researches the age", () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 3 });
    const hall = hallOf(world, 0, 300, 300, 4);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    const built = r.models.built;
    // Researching age 2 (era 1, ornate): the level 4 ornate look and its morph site.
    hall.research = { id: 'age', progress: 0, time: 55, paid: {} };
    for (let k = 0; k < 20; k++) r.sync(0, 1 / 60, cam, 0);
    expect(r.models.built).toBe(built + 2);
    // The age arrives: the swap builds nothing in that frame.
    hall.research = null;
    world.playerStates[0]!.age = 2;
    world.events.push({ kind: 'ageUp', owner: 0, age: 2, x: hall.x, z: hall.z }, world.tick);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedVariant(hall.id)).toBe(hallVariant(4, true));
    expect(r.models.built).toBe(built + 2);
  });
});
