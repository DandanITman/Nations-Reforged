// The Mongol stud farm: its horses move, a mount that is bred walks out to the others, and the herder works the young one.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { add, stock } from '../../src/sim/nations/easternRules';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, FORT_PLAYERS } from '../sim/fortsHelpers';

function setup(stud: boolean) {
  const world = new World(flat(), { players: [{ ...FORT_PLAYERS[0]!, nation: 'mongols' as const }, FORT_PLAYERS[1]!], seed: 12 });
  const city = addCity(world, 0, 120, 120);
  const pen = addBuilding(world, 'stable', 0, city.id, 200, 200);
  if (stud) add(pen, 'mo_horse');
  const p = stock(world.player(0));
  p.moHorses = 1;
  const scene = new THREE.Scene(), renderer = new BuildingRenderer(scene, world);
  const cam = new THREE.PerspectiveCamera(60, 1, .5, 400);
  cam.position.set(200, 30, 220);
  cam.lookAt(200, 0, 200);
  const draw = (zoom = 0) => renderer.sync(1, .05, cam, zoom);
  const horses = () => (scene.getObjectByName('pasture:horse') as THREE.InstancedMesh | undefined)?.count ?? 0;
  const at = (i: number) => {
    const m = new THREE.Matrix4();
    (scene.getObjectByName('pasture:horse') as THREE.InstancedMesh).getMatrixAt(i, m);
    return new THREE.Vector3().setFromMatrixPosition(m);
  };
  /** Seconds of play, with the breeding under way or not. */
  const run = (seconds: number, breeding: boolean, each = () => {}) => {
    for (let i = 0; i < seconds * 20; i++) {
      world.time += .05;
      if (breeding && i % 20 === 0) stock(pen).moBreed = ((pen.legacy?.moBreed ?? 0) + 1) % 40;
      draw();
      each();
    }
  };
  return { world, city, pen, p, renderer, draw, horses, at, run };
}

it('keeps the horses out of the still model and only draws them for a finished stud', () => {
  const plain = setup(false), stud = setup(true);
  plain.draw();
  stud.draw();
  expect(plain.horses()).toBe(0);
  expect(stud.horses()).toBe(2);
  // A plain stable shows three still horses, a stud none: over the ground of the right half nothing stands.
  const top = (s: typeof stud) => {
    const g = s.renderer.displayedModel(s.pen.id)!.geometry.getAttribute('position');
    let high = 0;
    for (let i = 0; i < g.count; i++) if (g.getX(i) > .5 && g.getX(i) < 5.2 && Math.abs(g.getZ(i)) < 3) high = Math.max(high, g.getY(i));
    return high;
  };
  expect(top(plain)).toBeGreaterThan(1.5);
  expect(top(stud)).toBeLessThan(.5);
  stud.draw(1);
  expect(stud.horses()).toBe(0);
  stud.pen.state = 'razed';
  stud.draw();
  expect(stud.horses()).toBe(0);
  plain.renderer.dispose();
  stud.renderer.dispose();
});

it('the herder trots the young horse round while the stud breeds, and both rest when it does not', () => {
  const { pen, renderer, draw, at, run } = setup(true);
  draw();
  const rest = at(1);
  run(6, false);
  expect(at(1).distanceTo(rest)).toBeLessThan(.1);
  expect(renderer.visibleResidents).toBe(0);
  const box = new THREE.Box3();
  let last = at(1), jump = 0;
  run(20, true, () => {
    const p = at(1);
    jump = Math.max(jump, p.distanceTo(last));
    last = p;
    box.expandByPoint(p);
  });
  expect(renderer.visibleResidents).toBe(1);
  const size = box.getSize(new THREE.Vector3());
  expect(Math.min(size.x, size.z)).toBeGreaterThan(3.5);
  expect(jump).toBeLessThan(.2);
  // Danger: he is gone, and the horse stops by itself.
  pen.hitAt = renderer['now' as never] as number;
  draw();
  expect(renderer.visibleResidents).toBe(0);
  renderer.dispose();
});

it('a bred horse walks out of the tent to the others, and a sold one goes back in', () => {
  const { world, p, renderer, draw, horses, at, run } = setup(true);
  draw();
  p.moHorses = 2;
  draw();
  expect(horses()).toBe(3);
  // It starts under the felt of the tent, at (-2.75, -1.42) of the pen, and never jumps.
  expect(Math.hypot(at(1).x - 197.25, at(1).z - 198.58)).toBeLessThan(1);
  let last = at(1);
  run(20, false, () => {
    expect(at(1).distanceTo(last)).toBeLessThan(.12);
    last = at(1);
  });
  expect(last.x).toBeGreaterThan(203);
  p.moHorses = 0;
  run(40, false);
  expect(horses()).toBe(1);
  expect(world.squads).toHaveLength(0);
  renderer.dispose();
});
