// Ground cover (src/render/world/groundCover.ts): deterministic scatter, nothing in water, a window around
// the camera's look point that empties at mid zoom, and no cover on a building's footprint once it is built.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { groundUniformsFor } from '../../src/render/fog/groundShader';
import { buildWaterGeometry } from '../../src/render/world/water';
import { GroundCover } from '../../src/render/world/groundCover';
import { TerrainKind } from '../../src/sim/map/types';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const SIZE = 200;

function setup(): { world: World; cover: GroundCover } {
  const map = flatMap(SIZE);
  map.seed = 1337;
  // A lake in the south-west quarter.
  for (let iz = 0; iz < map.hd / 2; iz++) {
    for (let ix = 0; ix < map.hw / 2; ix++) {
      map.heights[iz * map.hw + ix] = -2;
      map.kinds[iz * map.hw + ix] = TerrainKind.Deep;
    }
  }
  const world = new World(map, { players: PLAYERS, seed: 3 });
  const cover = new GroundCover(map, world, { value: 0 }, groundUniformsFor(new THREE.Scene()));
  return { world, cover };
}

/** A camera `dist` meters from (x, z) looking down at it. */
function camera(x: number, z: number, dist: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);
  cam.position.set(x, 5 + dist * 0.8, z + dist * 0.6);
  cam.lookAt(x, 5, z);
  cam.updateMatrixWorld();
  return cam;
}

/** World (x, z) of every drawn instance. */
function drawn(cover: GroundCover): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (const o of cover.group.children) {
    const mesh = o as THREE.InstancedMesh;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      out.push({ x: p.x, z: p.z });
    }
  }
  return out;
}

describe('ground cover', () => {
  it('scatters the same cover every time, none in water, and drops it at mid zoom', () => {
    const a = setup().cover;
    const b = setup().cover;
    a.view(camera(130, 130, 60));
    b.view(camera(130, 130, 60));
    const pa = drawn(a);
    expect(pa.length).toBeGreaterThan(500);
    expect(drawn(b)).toEqual(pa);
    for (const p of pa) expect(p.x < SIZE / 2 - 4 && p.z < SIZE / 2 - 4).toBe(false);
    // Only near the look point.
    for (const p of pa) expect(Math.hypot(p.x - 130, p.z - 130)).toBeLessThan(140);
    a.view(camera(130, 130, 220));
    expect(Array.from(a.drawn).every((n) => n === 0)).toBe(true);
  });

  it('spends fewer instances on the close camera and stays within its buffers when panning', () => {
    const map = flatMap(480);
    const cover = new GroundCover(map, null, { value: 0 }, groundUniformsFor(new THREE.Scene()));
    cover.view(camera(240, 240, 95));
    const far = drawn(cover).length;
    cover.view(camera(240, 240, 25));
    expect(drawn(cover).length).toBeLessThan(far * 0.4);
    const fills = cover.fills;
    cover.view(camera(242, 243, 25));
    expect(cover.fills).toBe(fills);
    for (let i = 0; i < 12; i++) {
      cover.view(camera(i * 37, 480 - i * 41, 95));
      for (const o of cover.group.children) {
        const mesh = o as THREE.InstancedMesh;
        expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
        expect(mesh.count).toBeLessThanOrEqual(mesh.instanceColor!.count);
      }
    }
    cover.dispose();
  });

  it('clusters rushes on a bank and clears only sunken roots after a flood', () => {
    const map = flatMap(SIZE);
    for (let i = 0; i < map.heights.length; i++) {
      const x = (i % map.hw) * map.heightRes;
      map.heights[i] = Math.min(3, (x - 83) * 0.15);
    }
    const cover = new GroundCover(map, null, { value: 0 }, groundUniformsFor(new THREE.Scene()));
    const cam = camera(100, 100, 70);
    cover.view(cam);
    const reeds = cover.group.getObjectByName('cover-reeds') as THREE.InstancedMesh;
    expect(reeds.count).toBeGreaterThan(0);
    const m = new THREE.Matrix4();
    for (let i = 0; i < reeds.count; i++) {
      reeds.getMatrixAt(i, m);
      expect(m.elements[12]).toBeGreaterThan(83);
      expect(m.elements[12]).toBeLessThan(89);
    }
    const vertices = [];
    for (let i = 0; i < map.heights.length; i++) {
      if ((i % map.hw) * map.heightRes > 120) continue;
      map.heights[i] = -1;
      vertices.push(i);
    }
    cover.flood(vertices);
    cover.view(cam);
    expect(reeds.count).toBe(0);
    const roots = drawn(cover);
    expect(roots.length).toBeGreaterThan(100);
    expect(roots.some(p => p.x < 120)).toBe(false);
    cover.dispose();
  });

  it('uses a sparse water mesh with shared corners and complete banks at the map edge', () => {
    const map = flatMap(SIZE);
    expect(buildWaterGeometry(map)).toBeNull();
    map.heights[0] = -1;
    const water = buildWaterGeometry(map)!;
    const pos = water.getAttribute('position');
    const params = water.getAttribute('aWater');
    expect(pos.count).toBe(8); // One quad and two edge skirts.
    expect(params.count).toBe(pos.count);
    expect(params.getX(0)).toBe(1);
    expect(water.index!.count).toBe(18);
    for (const i of water.index!.array) expect(i).toBeLessThan(pos.count);
    water.dispose();
  });

  it('clears cover from a new building footprint', () => {
    const { world, cover } = setup();
    cover.view(camera(140, 140, 60));
    const inFarm = (p: { x: number; z: number }): boolean => Math.abs(p.x - 140) < 7 && Math.abs(p.z - 140) < 7;
    expect(drawn(cover).some(inFarm)).toBe(true);
    const def = BUILDINGS.farm;
    const farm: Building = {
      id: world.newBuildingId(),
      type: 'farm',
      owner: 0,
      city: 1,
      x: 140,
      z: 140,
      rot: 0,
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
      era: 1,
      ...structureDefaults('farm'),
    };
    world.addBuilding(farm);
    cover.update(1, 1);
    cover.view(camera(140, 140, 60));
    expect(drawn(cover).some(inFarm)).toBe(false);
  });
});
