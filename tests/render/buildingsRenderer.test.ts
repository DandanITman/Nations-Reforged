// Building renderer (docs/TECH.md 22.4): instancing and culling, construction sites, farms, ruins,
// the age-up ring, placement ghost, selection outlines and strategic blocks. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { WAVE_SPEED } from '../../src/render/buildings/AgeWave';
import type { Building, BuildingState } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';
import { structureDefaults } from '../../src/sim/structures';

const SIZE = 600;

function makeWorld(): World {
  return new World(flatMap(SIZE), { players: PLAYERS, seed: 3 });
}

function addBuilding(world: World, type: BuildingTypeId, owner: number, x: number, z: number, state: BuildingState = 'done', era = 1): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: 1,
    x,
    z,
    rot: 0.3,
    state,
    progress: state === 'site' ? def.buildTime * 0.4 : def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era,
  ...structureDefaults(type),
  };
  world.addBuilding(b);
  return b;
}

/** A camera high above the map centre that sees all of it. */
function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

/** 150 buildings of every type for two players (a mix of states), each player in one era. */
function populate(world: World): void {
  // Castle ditches are drawn by the DitchView on the ground (tests/render/ditches.test.ts), not as models.
  const types = (Object.keys(BUILDINGS) as BuildingTypeId[]).filter((t) => t !== 'ditch');
  let i = 0;
  for (let gz = 0; gz < 10; gz++) {
    for (let gx = 0; gx < 15; gx++) {
      const type = types[i % types.length]!;
      const state: BuildingState = i % 13 === 5 ? 'site' : i % 29 === 7 ? 'razed' : 'done';
      addBuilding(world, type, i % 2, 40 + gx * 35, 60 + gz * 50, state, 1 + (i % 2));
      i++;
    }
  }
}

describe('BuildingRenderer', () => {
  it('draws 150 buildings in a few dozen draw calls', () => {
    const world = makeWorld();
    populate(world);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBeGreaterThanOrEqual(150);
    // One batch per model in use (16 kit types x 2 players), plus sites, ruins, crops and the wall
    // pieces' batches (3 piece types x 2 eras, with their sites and ruins).
    expect(r.drawCalls).toBeLessThan(72);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBeGreaterThanOrEqual(150);
    r.dispose();
    expect(scene.getObjectByName('buildings')).toBeUndefined();
  });

  it('culls buildings outside the view', () => {
    const world = makeWorld();
    populate(world);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = new THREE.PerspectiveCamera(45, 1, 0.5, 4000);
    cam.position.set(60, 60, 60);
    cam.lookAt(40, 0, 100);
    cam.updateMatrixWorld();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBeGreaterThan(0);
    expect(r.drawnModels).toBeLessThan(120);
  });

  it('shows construction, completion and removal', () => {
    const world = makeWorld();
    const b = addBuilding(world, 'barracks', 0, 300, 300, 'site');
    b.progress = 0;
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBe(1);
    b.progress = BUILDINGS.barracks.buildTime;
    b.state = 'done';
    for (let k = 0; k < 10; k++) r.sync(0, 1 / 30, cam, 0);
    expect(r.drawnModels).toBe(1);
    b.state = 'razed';
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBe(1);
    world.removeBuilding(b.id);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBe(0);
    expect(r.displayedEra(b.id)).toBe(0);
  });

  it('grows crops on farms with workers', () => {
    const world = makeWorld();
    const farm = addBuilding(world, 'farm', 0, 300, 300, 'done');
    farm.workers.push(1);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    // The farm plus its crop layer.
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBe(2);
    for (let k = 0; k < 200; k++) r.sync(0, 0.5, cam, 0);
    expect(r.drawnModels).toBe(2);
  });

  it('swaps eras as the age-up ring passes', () => {
    const world = makeWorld();
    const near = addBuilding(world, 'town_hall', 0, 100, 100, 'done', 1);
    const far = addBuilding(world, 'barracks', 0, 400, 100, 'done', 1);
    const other = addBuilding(world, 'barracks', 1, 110, 110, 'done', 1);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedEra(near.id)).toBe(1);
    // The sim ages player 0 up: every building of theirs moves to era 2 and an event fires.
    near.era = 2;
    far.era = 2;
    world.events.push({ kind: 'ageUp', owner: 0, age: 3, x: 100, z: 100 }, world.tick);
    r.sync(0, 0.1, cam, 0);
    expect(r.waveRunning).toBe(true);
    expect(r.displayedEra(near.id)).toBe(2);
    expect(r.displayedEra(far.id)).toBe(1);
    expect(r.displayedEra(other.id)).toBe(1);
    // The ring needs 300 m / 60 m/s = 5 s to reach the far building.
    let t = 0.1;
    while (r.displayedEra(far.id) === 1 && t < 10) {
      r.sync(0, 0.1, cam, 0);
      t += 0.1;
    }
    expect(t).toBeGreaterThan(300 / WAVE_SPEED - 0.3);
    expect(t).toBeLessThan(300 / WAVE_SPEED + 0.5);
    expect(r.displayedEra(far.id)).toBe(2);
    for (let k = 0; k < 100; k++) r.sync(0, 0.1, cam, 0);
    expect(r.waveRunning).toBe(false);
    // Without a wave (a rebuilt or captured building), the era changes at once.
    other.era = 3;
    r.sync(0, 0.1, cam, 0);
    expect(r.displayedEra(other.id)).toBe(3);
  });

  it('builds the next era models while the age is researched, so the age-up frame builds none', () => {
    const world = makeWorld();
    const hall = addBuilding(world, 'town_hall', 0, 100, 100, 'done', 1);
    const lib = addBuilding(world, 'library', 0, 125, 100, 'done', 1);
    world.playerStates[0]!.age = 2;
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    const built = r.models.built;
    // Researching age 3 (era 2): both types' era 2 models and morph sites, spread over a few frames.
    lib.research = { id: 'age', progress: 0, time: 55, paid: {} };
    for (let k = 0; k < 40; k++) r.sync(0, 1 / 60, cam, 0);
    expect(r.models.built).toBe(built + 4);
    // The age arrives: the capital swaps at once without building anything.
    lib.research = null;
    world.playerStates[0]!.age = 3;
    hall.era = 2;
    lib.era = 2;
    world.events.push({ kind: 'ageUp', owner: 0, age: 3, x: 100, z: 100 }, world.tick);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedEra(hall.id)).toBe(2);
    expect(r.models.built).toBe(built + 4);
  });

  it('shows and hides the placement ghost and selection outlines', () => {
    const world = makeWorld();
    const a = addBuilding(world, 'market', 0, 200, 200);
    const b = addBuilding(world, 'temple', 1, 260, 200);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    expect(() => r.setGhost('university', 0, 300, 300, 0.5, true)).not.toThrow();
    expect(() => r.setGhost('university', 0, 310, 300, 0.5, false)).not.toThrow();
    expect(() => r.setGhost('farm', 1, 310, 320, 1.2, true)).not.toThrow();
    const ghost = scene.getObjectByName('building-ghost')!;
    expect(ghost.visible).toBe(true);
    expect(ghost.position.x).toBeCloseTo(310);
    r.setGhost(null, 0, 0, 0, 0, false);
    expect(ghost.visible).toBe(false);
    r.setSelected([a.id, b.id, 9999]);
    r.sync(0, 1 / 60, cam, 0);
    const outline = scene.getObjectByName('building-outline') as THREE.InstancedMesh;
    expect(outline.visible).toBe(true);
    expect(outline.count).toBeGreaterThan(16);
    r.setSelected([]);
    r.sync(0, 1 / 60, cam, 0);
    expect(outline.visible).toBe(false);
    r.dispose();
  });

  it('fades to footprint blocks in strategic zoom', () => {
    const world = makeWorld();
    populate(world);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 1);
    expect(r.drawnModels).toBe(0);
    const blocks = scene.getObjectByName('building-blocks') as THREE.InstancedMesh;
    expect(blocks.visible).toBe(true);
    expect(blocks.count).toBe(150);
    r.sync(0, 1 / 60, cam, 0);
    expect(blocks.visible).toBe(false);
    expect(r.drawnModels).toBeGreaterThanOrEqual(150);
  });

  it.skipIf(!process.env.PERF)('syncs 150 buildings in under 1 ms', () => {
    const world = makeWorld();
    populate(world);
    for (const b of world.buildings) if (b.type === 'farm') b.workers.push(1);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.setSelected(world.buildings.slice(0, 6).map((b) => b.id));
    for (let k = 0; k < 120; k++) r.sync(0, 1 / 60, cam, 0.1);
    const n = 600;
    const t0 = performance.now();
    for (let k = 0; k < n; k++) r.sync(0, 1 / 60, cam, 0.1);
    const ms = (performance.now() - t0) / n;
    expect(ms).toBeLessThan(1);
  });
});
