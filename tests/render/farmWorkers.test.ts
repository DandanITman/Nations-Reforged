import * as THREE from 'three';
import { expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import { BUILDINGS } from '../../src/data/buildings';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { PAD_Y } from '../../src/render/buildings/kit/parts';
import { PADDY_Y } from '../../src/render/buildings/kit/works';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { Work } from '../../src/render/units/anim/clipsWork';
import type { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { Bone, bonePoint, HEEL, TOE } from '../../src/render/units/rig';
import { placeBuilding } from '../../src/sim/economy/construction';
import { surfaceAt } from '../../src/sim/map/heightfield';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

it.each([0, 1])('keeps builders and farmers on the rotated field drawn for player %i', (owner) => {
  const map = flatMap(200);
  for (let j = 0; j < map.hd; j++) for (let i = 0; i < map.hw; i++) {
    map.heights[j * map.hw + i] = 5 + 0.3 * i - 0.08 * j;
  }
  // A mound lifts the fitted plane well clear of the terrain where the citizen works.
  map.heights[25 * map.hw + 25]! += 0.85;
  const world = new World(map, { players: PLAYERS, seed: 3 });
  const farm = placeBuilding(world, owner, 'farm', 100, 100, Math.PI / 4, -1, false);
  const at = (x: number, z: number) => {
    const sq = world.spawnSquad(owner, owner === 0 ? 'jp_citizen' : 'en_citizen', localToWorld(farm, farm.rot, x, z), farm.rot);
    sq.job = { kind: 'build', building: farm.id };
    return sq;
  };
  const builder = at(2, -3.7);
  const outside = at(8, 0); // Inside the axis-aligned bounds, beyond the turned edge.
  const scene = new THREE.Scene();
  const units = new UnitRenderer(scene, world);
  const buildings = new BuildingRenderer(scene, world);
  const cam = new THREE.PerspectiveCamera(55, 1, 0.5, 500);
  cam.position.set(100, 34, 116);
  cam.lookAt(100, 10, 100);
  cam.updateMatrixWorld();
  const { states } = units as unknown as { states: SoldierAnim[] };
  const check = (top: number, work: Work) => {
    for (let i = 0; i < 40; i++) {
      world.time += 0.05;
      world.tick++;
      units.sync(1, 0.05, cam, 0);
      buildings.sync(1, 0.05, cam, 0);
    }
    const name = farm.state === 'site' ? 'sites' : 'buildings';
    const mesh = scene.getObjectByName(`${name}:farm:${PLAYERS[owner]!.nation}:1`) as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(0, matrix);
    const expected = new THREE.Vector3(2, top, -3.7).applyMatrix4(matrix);
    const a = states[builder.soldiers[0]!.id]!;
    expect(a.workKind).toBe(work);
    expect(a.ry).toBeCloseTo(expected.y, 4);
    // Verify the posed feet too. A root lift alone lets terrain IK sink both legs again.
    let low = Infinity;
    const point = new THREE.Vector3();
    for (const shin of [Bone.ShinL, Bone.ShinR]) for (const sole of [HEEL, TOE]) {
      bonePoint(a.bones, shin, sole, point);
      low = Math.min(low, a.ry + a.scale * point.y);
    }
    expect(low).toBeCloseTo(expected.y, 4);
    const other = states[outside.soldiers[0]!.id]!;
    expect(other.ry).toBeCloseTo(surfaceAt(map, other.rx, other.rz), 4);
  };
  check(PAD_Y, Work.Hammer);
  farm.progress = BUILDINGS.farm.buildTime / 2;
  const surface = owner === 0 ? PADDY_Y : PAD_Y;
  check(surface, Work.Hammer);
  farm.state = 'done';
  farm.progress = BUILDINGS.farm.buildTime;
  builder.job = { kind: 'gather', building: farm.id };
  check(surface, Work.Hoe);
  units.dispose();
  buildings.dispose();
});
