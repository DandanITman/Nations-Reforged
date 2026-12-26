// The Khmer Elephant Yard (render/buildings/ElephantYard.ts): its elephants are live animals, not a part of the building,
// their feet hold still on the ground, and they drill while Elephant Guard is trained.
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PLAYER_COLORS } from '../../src/data/players';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { Dust } from '../../src/render/buildings/Dust';
import { ElephantYard } from '../../src/render/buildings/ElephantYard';
import { Townspeople } from '../../src/render/buildings/townspeople';
import { ELEPHANT_JOINTS } from '../../src/render/units/mount/elephant';
import { M34 } from '../../src/render/units/mount/mat34';
import type { RigidBatch } from '../../src/render/units/mount/rigidBatch';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat } from '../sim/fortsHelpers';

function setup(type: 'stable' | 'royal_stables' = 'stable') {
  const world = new World(flat(400), {
    seed: 3, players: (['khmer', 'rome'] as const).map((nation, id) => ({ id, name: 'P' + id, nation, color: PLAYER_COLORS[id]!, isHuman: true })),
  });
  const city = addCity(world, 0, 200, 165, 0, false);
  const yard = addBuilding(world, type, 0, city.id, 200, 200, 0.4);
  if (type === 'stable') yard.service = 'kh_elephant';
  const scene = new THREE.Scene(), renderer = new BuildingRenderer(scene, world);
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 400);
  cam.position.set(200, 35, 230);
  cam.lookAt(200, 0, 200);
  let now = 100;
  const draw = (dt = 0.05, zoom = 0) => {
    now += dt;
    renderer.sync(1 + (now - world.time) * 20, dt, cam, zoom);
  };
  const count = (kind: string) => {
    const m = scene.getObjectByName('yard-elephants:' + kind) as THREE.InstancedMesh | undefined;
    return m?.visible ? m.count : 0;
  };
  draw();
  return { world, city, yard, scene, renderer, draw, herd: () => [count('war'), count('tame')], time: () => now };
}

afterEach(() => { vi.restoreAllMocks(); });

it('has two live elephants in a finished yard, and a calf once it raises elephants', () => {
  const { yard, renderer, draw, herd } = setup();
  expect(herd()).toEqual([1, 1]);
  // Nothing as big as an elephant stands in the front of the model itself.
  const p = renderer.displayedModel(yard.id)!.geometry.getAttribute('position');
  let high = 0;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 5.3 && p.getZ(i) > -1 && p.getZ(i) < 3.3) high = Math.max(high, p.getY(i));
  expect(high).toBeLessThan(1);
  yard.practice = 'sanctuary';
  draw();
  expect(herd()).toEqual([1, 2]);
  renderer.dispose();
});

it('shows none in a site, a ruin, the fog, the war map, or with danger near', () => {
  const { world, city, yard, renderer, draw, herd, time } = setup();
  for (const state of ['site', 'razed'] as const) {
    yard.state = state;
    draw();
    expect(herd(), state).toEqual([0, 0]);
  }
  yard.state = 'done';
  draw();
  expect(herd()).toEqual([1, 1]);
  draw(0.05, 1);
  expect(herd()).toEqual([0, 0]);
  city.bell = true;
  draw();
  expect(herd()).toEqual([0, 0]);
  city.bell = false;
  yard.hitAt = time();
  draw();
  expect(herd()).toEqual([0, 0]);
  draw(9);
  expect(herd()).toEqual([1, 1]);
  renderer.setViewer(1);
  draw();
  expect(herd()).toEqual([0, 0]);
  renderer.setViewer(0);
  world.spawnSquad(1, 'ro_hastatus', { x: 225, z: 215 }, 0);
  draw(3);
  expect(herd()).toEqual([0, 0]);
  renderer.dispose();
});

it('has two in the Royal Elephant Stables too, none carved in the model, and none on its site', () => {
  const { yard, renderer, draw, herd } = setup('royal_stables');
  expect(herd()).toEqual([1, 1]);
  const p = renderer.displayedModel(yard.id)!.geometry.getAttribute('position');
  let high = 0;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 7 && p.getZ(i) > -0.3 && p.getZ(i) < 4.3) high = Math.max(high, p.getY(i));
  expect(high).toBeLessThan(1);
  yard.state = 'site';
  draw();
  expect(herd()).toEqual([0, 0]);
  renderer.dispose();
});

it('leads one round the yard with no sliding feet, clear of the rails, the building and the other', () => {
  const { yard, renderer, draw } = setup();
  const batch = ((renderer as unknown as { elephants: ElephantYard }).elephants as unknown as { war: RigidBatch }).war;
  const root = new THREE.Matrix4(), at = new THREE.Vector3();
  const last: (THREE.Vector3 | null)[] = [null, null, null, null];
  const seen = new THREE.Box3();
  const c = Math.cos(yard.rot), s = Math.sin(yard.rot);
  let slide = 0, stood = 0;
  for (let i = 0; i < 540; i++) {
    draw();
    batch.mesh.getMatrixAt(0, root);
    // Tusks and rump, in the yard's own frame.
    for (const z of [2.7, -1.4]) {
      at.set(0, 0, z).applyMatrix4(root);
      const x = at.x - yard.x, dz = at.z - yard.z;
      seen.expandByPoint(new THREE.Vector3(x * c - dz * s, 0, x * s + dz * c));
    }
    for (let leg = 0; leg < 4; leg++) {
      const o = (9 + leg * 3) * M34, d = batch.data;
      const y = d[o + 7]!;
      at.set(d[o + 3]!, y, d[o + 11]!).applyMatrix4(root);
      const down = y < ELEPHANT_JOINTS[9]![1] + 1e-4;
      const before = last[leg];
      if (down && before) {
        slide = Math.max(slide, Math.hypot(at.x - before.x, at.z - before.z));
        stood++;
      }
      last[leg] = down ? at.clone() : null;
    }
  }
  expect(stood).toBeGreaterThan(900);
  expect(slide).toBeLessThan(0.01);
  expect(seen.min.x).toBeGreaterThan(-2.6);
  expect(seen.max.x).toBeLessThan(5.4);
  expect(seen.min.z).toBeGreaterThan(-1.7);
  expect(seen.max.z).toBeLessThan(3.75);
  renderer.dispose();
});

it('rears and stamps while Elephant Guard is trained, and only its friends see that', () => {
  const { world, yard, renderer, draw } = setup();
  const add = vi.spyOn(Townspeople.prototype, 'add');
  const burst = vi.spyOn(Dust.prototype, 'burst');
  const batch = ((renderer as unknown as { elephants: ElephantYard }).elephants as unknown as { war: RigidBatch }).war;
  const top = () => {
    let high = 0;
    for (let i = 0; i < 540; i++) {
      draw();
      high = Math.max(high, batch.data[M34 + 7]!);
    }
    return high;
  };
  const calm = top();
  expect(burst).not.toHaveBeenCalled();
  yard.queue.push({ typeId: 'kh_elite', progress: 0, time: 60, paid: {} });
  expect(top()).toBeGreaterThan(calm + 0.6);
  expect(burst.mock.calls.length).toBeGreaterThanOrEqual(2);
  // The mahout and the keeper with the fodder.
  expect(new Set(add.mock.calls.map((a) => a[6])).size).toBe(2);
  expect(add.mock.calls.some((a) => a[7] === 'basket')).toBe(true);
  // An enemy who looks in from close by.
  burst.mockClear();
  vi.spyOn(world.vision, 'visible').mockReturnValue(true);
  vi.spyOn(world.vision, 'buildingSeen').mockReturnValue(true);
  renderer.setViewer(1);
  draw(3);
  expect(top()).toBeLessThan(calm + 0.1);
  renderer.dispose();
});
