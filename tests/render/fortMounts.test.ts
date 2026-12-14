// Castle upgrades in the fort renderer (play-test round 5): a mounted engine stands on a tower's deck
// and on a fort's top, turns to its target, goes with a razed tower, and a wall made a gate in place is
// drawn as a gate. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { mountShots } from '../../src/render/forts/mountShots';
import { EB } from '../../src/render/units/artillery/rig';
import type { RigidBatch } from '../../src/render/units/mount/rigidBatch';
import { applyFortCommand, mountOf, stepForts } from '../../src/sim/forts';
import { pieceUpgrades } from '../../src/sim/forts/upgradeState';
import { razeBuilding, structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addRing, makeWorld, SIZE } from './fortsFixtures';

function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

/** Buy a mount on `b` for player `p` and run the forts until it is up. */
function mount(world: World, p: number, b: Building, id: 'ballista' | 'stoneThrower'): void {
  const ps = world.player(p);
  ps.age = 3;
  ps.resources.timber = ps.resources.metal = ps.resources.stone = 10000;
  applyFortCommand(world, { kind: 'upgradePiece', player: p, building: b.id, upgrade: id });
  for (let i = 0; i < 40 * 20; i++) {
    stepForts(world, 0.05);
    world.time += 0.05;
    world.tick++;
  }
  expect(mountOf(world, b)).toBe(id);
}

const visibleMeshes = (scene: THREE.Scene, prefix: string): THREE.InstancedMesh[] => {
  const out: THREE.InstancedMesh[] = [];
  scene.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    if (o.name.startsWith(prefix) && m.visible && m.count > 0) out.push(m);
  });
  return out;
};

describe('mounted engines and changed pieces', () => {
  it('puts the engine on the tower deck and on a fort top; a razed tower loses it', () => {
    const world = makeWorld();
    const ring = addRing(world, 0, 'japan', 2, 300, 300, 30, true, true, 1);
    const tower = ring.find((b) => b.type === 'tower')!;
    mount(world, 0, tower, 'ballista');
    const def = BUILDINGS.siege_fort;
    const fort: Building = {
      id: world.newBuildingId(),
      type: 'siege_fort',
      owner: 1,
      city: -1,
      x: 150,
      z: 150,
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
      era: 2,
      ...structureDefaults('siege_fort'),
    };
    world.addBuilding(fort);
    mount(world, 1, fort, 'stoneThrower');
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.fortRenderer.drawnMounts).toBe(2);
    const meshes = visibleMeshes(scene, 'mounts:');
    expect(meshes).toHaveLength(2);
    const bolt = meshes.find((m) => m.name.includes('ballista'))!;
    // Above the upper storey, not buried in the old roof or down on the stone base.
    expect(bolt.instanceMatrix.array[13]!).toBeCloseTo(5 + tower.fort!.height - 0.25);
    razeBuilding(world, tower);
    stepForts(world, 0.05);
    r.sync(0, 1 / 60, overview(), 0.1);
    expect(r.fortRenderer.drawnMounts).toBe(1);
    r.dispose();
  });

  it('turns toward a moving squad on a wall, releases the bolt on its own volley, then reloads', () => {
    const world = makeWorld();
    const wall = addRing(world, 0, 'japan', 2, 300, 300, 30, true, true, 1).find(b => b.type === 'wall')!;
    mount(world, 0, wall, 'ballista');
    const u = pieceUpgrades(world, wall)!;
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    const frame = () => r.sync(1, 0.05, cam, 0);
    frame();
    const mesh = visibleMeshes(scene, 'mounts:')[0]!;
    const matrix = mesh.instanceMatrix.array;
    expect(matrix[13]).toBeGreaterThan(5 + wall.fort!.height);
    const yaw = () => Math.atan2(matrix[8]!, matrix[10]!);
    const want = yaw() + 0.8;
    const target = world.spawnSquad(1, 'en_billman', { x: wall.x + Math.sin(want) * 24, z: wall.z + Math.cos(want) * 24 }, 0);
    u.target = target.id;
    frame();
    expect(Math.cos(yaw() - want)).toBeGreaterThan(Math.cos(0.8));
    for (let i = 0; i < 5; i++) frame();
    expect(Math.cos(yaw() - want)).toBeCloseTo(1);
    const mounts = (r.fortRenderer as unknown as { mounts: { engines: Map<string, { batch: RigidBatch }> } }).mounts;
    const data = mounts.engines.get('oyumi')!.batch.data;
    const loaded = () => Math.hypot(data[EB.Shot * 12]!, data[EB.Shot * 12 + 4]!, data[EB.Shot * 12 + 8]!);
    expect(loaded()).toBeCloseTo(1);
    const y = 5 + wall.fort!.height + 1;
    const shot = { kind: 'bolt' as const, id: 1, owner: 0, building: wall.id, shooter: -1,
      x: wall.x, y, z: wall.z, px: wall.x, py: y, pz: wall.z, vx: 10, vy: -5, vz: 40 };
    world.projectiles.push(shot);
    u.shotT = 16;
    frame();
    expect(yaw()).toBeCloseTo(Math.atan2(shot.vx, shot.vz));
    expect(mountShots.get(shot)?.dz).toBeGreaterThan(0);
    expect(loaded()).toBe(0);
    const limb = () => data.slice(EB.LimbL * 12, (EB.LimbL + 1) * 12);
    const before = limb();
    world.time += 0.1;
    u.shotT -= 0.1;
    frame();
    expect(limb()).not.toEqual(before);
    world.time += u.shotT;
    u.shotT = 0;
    frame();
    expect(loaded()).toBeCloseTo(1);
    r.dispose();
  });

  it('draws a wall changed into a gate in place as a gate', () => {
    const world = makeWorld();
    const ring = addRing(world, 0, 'japan', 2, 300, 300, 30, true, true, 1);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    r.sync(0, 1 / 60, overview(), 0);
    const wall = ring.find((b) => b.type === 'wall')!;
    expect(r.fortRenderer.pieceInfo(wall.id)!.model!.geometry.name).toMatch(/^piece:wall/);
    wall.type = 'gate';
    wall.d += 1;
    for (let k = 0; k < 4; k++) r.sync(0, 1 / 60, overview(), 0.1);
    expect(r.fortRenderer.pieceInfo(wall.id)!.model!.geometry.name).toMatch(/^piece:gate/);
    r.dispose();
  });
});
