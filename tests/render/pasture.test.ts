import * as THREE from 'three';
import { expect, it } from 'vitest';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { World } from '../../src/sim/World';
import { addBuilding, flat, FORT_PLAYERS } from '../sim/fortsHelpers';

it('walks and grazes one herd per finished Mongol farm on game time', () => {
  const players = [{ ...FORT_PLAYERS[0]!, nation: 'mongols' as const }, FORT_PLAYERS[1]!];
  const world = new World(flat(), { players, seed: 12 });
  const farm = addBuilding(world, 'farm', 0, -1, 200, 200, Math.PI / 5);
  addBuilding(world, 'farm', 1, -1, 219, 200);
  const rng = world.rng.state;
  const scene = new THREE.Scene(), renderer = new BuildingRenderer(scene, world);
  const cam = new THREE.PerspectiveCamera(60, 1, .5, 400);
  cam.position.set(209, 38, 219);
  cam.lookAt(209, 5, 200);
  const draw = (zoom = 0) => renderer.sync(1, .03, cam, zoom);
  draw();
  const mesh = (name: string) => scene.getObjectByName('pasture:' + name) as THREE.InstancedMesh;
  const bodies = [mesh('horse'), mesh('sheep')], legs = mesh('leg');
  const heads = [mesh('horse-head'), mesh('sheep-head')];
  expect([...bodies, ...heads, legs].map(m => m.count)).toEqual([2, 6, 2, 6, 32]);
  // There must be no second, stationary herd baked into the field under the moving animals.
  const field = renderer.displayedModel(farm.id)!.geometry.getAttribute('position');
  let centerHeight = 0;
  for (let i = 0; i < field.count; i++) {
    if (Math.abs(field.getX(i)) < 2 && Math.abs(field.getZ(i)) < 2) centerHeight = Math.max(centerHeight, field.getY(i));
  }
  expect(centerHeight).toBeLessThan(.55);

  const limbs = () => legs.instanceMatrix.array.slice(0, legs.count * 16);
  const before = limbs();
  draw();
  expect(limbs()).toEqual(before);
  const tracks = Array.from({ length: 8 }, () => new THREE.Box3());
  const lifts = Array.from({ length: 32 }, () => new THREE.Box3());
  const grazing = new Set<number>();
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  for (let frame = 0; frame < 80; frame++) {
    world.time = frame * .2;
    draw();
    let i = 0;
    for (const [species, body] of bodies.entries()) for (let j = 0; j < body.count; j++) {
      heads[species]!.getMatrixAt(j, matrix);
      if (matrix.elements[9] < -.9) grazing.add(i); // local forward points towards the grass
      body.getMatrixAt(j, matrix);
      tracks[i++]!.expandByPoint(point.setFromMatrixPosition(matrix));
    }
    for (let j = 0; j < legs.count; j++) {
      legs.getMatrixAt(j, matrix);
      lifts[j]!.expandByPoint(point.setFromMatrixPosition(matrix));
    }
  }
  for (const track of tracks) expect(track.getSize(point).length()).toBeGreaterThan(1);
  for (const lift of lifts) expect(lift.getSize(point).y).toBeGreaterThan(.04);
  expect(grazing.size).toBe(8);
  expect(world.rng.state).toBe(rng);
  expect(world.squads).toHaveLength(0);
  draw(1);
  expect(legs.count).toBe(0);
  farm.state = 'razed';
  draw();
  expect(legs.count).toBe(0);
  renderer.dispose();
  expect(mesh('leg')).toBeUndefined();
});
