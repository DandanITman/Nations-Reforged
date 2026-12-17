// Felled and growing trees in render (play-test round 5, src/render/world/forest.ts): only changed trees
// are rewritten; a felled tree topples, then leaves a stump with its crown hidden; a sapling grows.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FALL, ForestView, LIE, SAPLING } from '../../src/render/world/forest';
import { buildTrees } from '../../src/render/world/trees';
import { chopTree, treesOf, TREE_SAPLING } from '../../src/sim/economy/trees';
import { World } from '../../src/sim/World';
import { TerrainView } from '../../src/render/TerrainView';
import { plantTrees } from '../../src/sim/economy/trees';
import { flatMap, PLAYERS } from '../sim/helpers';

const mat = new THREE.Matrix4();
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scale = new THREE.Vector3();

function setup(): { world: World; view: ForestView; meshes: ReturnType<typeof buildTrees> } {
  const map = flatMap(200);
  for (let k = 0; k < 30; k++) map.trees.push({ x: 40 + (k % 6) * 6, z: 40 + Math.floor(k / 6) * 6, scale: 1, kind: k % 2 === 0 ? 0 : 1, rot: k });
  const world = new World(map, { players: PLAYERS, seed: 3 });
  const meshes = buildTrees(map, new THREE.MeshLambertMaterial());
  const view = new ForestView(world);
  view.attach(meshes);
  return { world, view, meshes };
}

const stepTo = (world: World, seconds: number): void => {
  for (let t = 0, n = Math.round(seconds * 20); t < n; t++) world.step();
};

describe('forest view', () => {
  it('draws new saplings on a map without flooding, without rebuilding ground', () => {
    const map = flatMap(200);
    const w = new World(map, {players:PLAYERS, seed:3});
    const terrain = new TerrainView(new THREE.Scene(), map, w);
    const cam = new THREE.PerspectiveCamera(60, 1, 1, 500);
    cam.position.set(60, 40, 100);
    cam.lookAt(60, 5, 60);
    cam.updateMatrixWorld();
    plantTrees(w, [{ x: 61, z: 61, kind: 1, scale: 1, rot: 0 }], 35);
    const height = () => {
      terrain.update(w.time, .3);
      terrain.view(cam);
      const trunk = terrain.group.getObjectByName('tree-trunks') as THREE.InstancedMesh;
      expect(trunk.count).toBe(1);
      trunk.getMatrixAt(0, mat);
      mat.decompose(pos, quat, scale);
      return scale.y;
    };
    const small = height();
    w.time = 17.5;
    expect(height()).toBeGreaterThan(small * 2);
    expect(terrain.groundRebuilds).toBe(0);
    terrain.dispose();
  });

  it('rewrites nothing while every tree stands', () => {
    const { world, view } = setup();
    treesOf(world);
    view.update(0.016);
    view.update(0.016);
    expect(view.writes).toBe(0);
  });

  it('topples a felled tree, then leaves a short stump and hides its crown', () => {
    const { world, view, meshes } = setup();
    const ts = treesOf(world);
    const i = 7;
    const crown = meshes.crown[i]!;
    const slot = meshes.crownSlot[i]!;
    chopTree(world, ts, i, 1000);
    view.update(0.016);
    // Trunk, crown and contact shadow.
    expect(view.writes).toBe(3);
    // Half way through the fall the crown has turned away from upright.
    stepTo(world, FALL * 0.6);
    view.update(0.016);
    crown.getMatrixAt(slot, mat);
    mat.decompose(pos, quat, scale);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    expect(up.y).toBeLessThan(0.97);
    // Only the falling tree is touched each frame.
    const w = view.writes;
    view.update(0.016);
    expect(view.writes - w).toBe(3);
    stepTo(world, FALL + LIE);
    view.update(0.016);
    crown.getMatrixAt(slot, mat);
    expect(mat.elements.slice(0, 11).every((e) => e === 0)).toBe(true);
    meshes.trunks!.getMatrixAt(i, mat);
    mat.decompose(pos, quat, scale);
    expect(scale.y).toBeLessThan(1);
    // Done: no more writes.
    const done = view.writes;
    view.update(0.016);
    expect(view.writes).toBe(done);
  });

  it('scales a sapling up from small', () => {
    const { world, view, meshes } = setup();
    const ts = treesOf(world);
    const i = 3;
    meshes.trunks!.getMatrixAt(i, mat);
    mat.decompose(pos, quat, scale);
    const full = scale.y;
    chopTree(world, ts, i, 1000);
    // Make it a sapling now (as stepTrees does when its time comes), growing over 100 s.
    ts.stage[i] = TREE_SAPLING;
    ts.at[i] = world.time;
    ts.due[i] = world.time + 100;
    ts.log[ts.version % ts.log.length] = i;
    ts.version++;
    view.update(0.3);
    meshes.trunks!.getMatrixAt(i, mat);
    mat.decompose(pos, quat, scale);
    expect(scale.y / full).toBeCloseTo(SAPLING, 2);
    stepTo(world, 50);
    view.update(0.3);
    meshes.trunks!.getMatrixAt(i, mat);
    mat.decompose(pos, quat, scale);
    expect(scale.y / full).toBeGreaterThan(0.5);
    expect(scale.y / full).toBeLessThan(0.7);
  });
});
