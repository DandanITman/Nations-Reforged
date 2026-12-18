import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EXPANSION_IDS, nationKit } from '../../src/data/nations';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { residents } from '../../src/render/buildings/courtyard';
import { buildModel, hallVariant, hasDistrictModel, NATION_IDS } from '../../src/render/buildings/models';
import { addBuilding, addCity, flat, makeWorld } from '../sim/fortsHelpers';

describe('courtyard activity', () => {
  it.each([...NATION_IDS, ...EXPANSION_IDS])('fits the %s market and keeps the Town Hall free of visitors', nation => {
    for (const type of ['market', 'town_hall'] as const) {
      const kit = hasDistrictModel(nation, type) ? nation : nationKit(nation);
      const model = buildModel(type, kit, 2, type === 'market' ? -1 : hallVariant(1, false));
      const people = residents(model);
      expect(residents(model)).toBe(people);
      if (type === 'town_hall') expect(people).toHaveLength(0);
      else expect(people.length).toBeGreaterThanOrEqual(2);
      for (const [i, p] of people.entries()) {
        expect(p.y).toBeGreaterThan(.04);
        for (const t of [0, 1]) {
          expect(Math.abs(p.x + t * p.dx)).toBeLessThan(model.w / 2);
          expect(Math.abs(p.z + t * p.dz)).toBeLessThan(model.d / 2);
        }
        for (const q of people.slice(0, i)) {
          // Paths run parallel to the model axes. Even their closest points stay clear.
          const dx = Math.max(0, p.x - q.x - q.dx, q.x - p.x - p.dx);
          const dz = Math.max(0, p.z - q.z - q.dz, q.z - p.z - p.dz);
          expect(Math.hypot(dx, dz)).toBeGreaterThan(1);
        }
      }
      model.geometry.dispose();
    }
  });

  it('moves visitors to the top of a Byzantine market extension', () => {
    for (const variant of [1, 2]) {
      const model = buildModel('market', 'byzantines', 2, variant);
      const people = residents(model);
      expect(people.length).toBeGreaterThan(0);
      expect(people.every(p => p.y > 2 * variant)).toBe(true);
      model.geometry.dispose();
    }
  });

  it('leaves capitals quiet and keeps market visitors outside the capital on game time', () => {
    const world = makeWorld(flat(300));
    const city = addCity(world, 0, 140, 140, .5, false);
    const hall = world.getBuilding(city.townHall)!;
    const market = addBuilding(world, 'market', 0, city.id, 155, 140, .3);
    const scene = new THREE.Scene();
    const renderer = new BuildingRenderer(scene, world);
    const cam = new THREE.PerspectiveCamera(60, 1, .5, 400);
    cam.position.set(147, 30, 160);
    cam.lookAt(147, 5, 140);
    const draw = (zoom = 0) => {
      renderer.sync(1, .1, cam, zoom);
      return renderer.visibleResidents;
    };
    expect(draw()).toBe(0);
    city.capital = false;
    const count = draw();
    expect(count).toBeGreaterThanOrEqual(2);
    const mesh = scene.getObjectByName('townspeople-contact') as THREE.InstancedMesh;
    const roots = () => mesh.instanceMatrix.array.slice(0, mesh.count * 16);
    const before = roots();
    draw();
    expect(roots()).toEqual(before);
    world.time += 1;
    draw();
    expect(roots()).not.toEqual(before);
    city.bell = true;
    expect(draw()).toBe(0);
    city.bell = false;
    expect(draw()).toBe(count);
    hall.hitAt = market.hitAt = world.time;
    expect(draw()).toBe(0);
    world.time += 10;
    expect(draw()).toBe(count);
    expect(draw(1)).toBe(0);
    city.capital = true;
    expect(draw()).toBe(0);
    expect(world.squads).toHaveLength(0);
    expect(market.workers).toHaveLength(0);
    renderer.dispose();
    expect(scene.getObjectByName('townspeople')).toBeUndefined();
  });
});
