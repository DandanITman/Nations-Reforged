import * as THREE from 'three';
import { expect, it } from 'vitest';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { greatWallOf, stepGreatWalls, surveyGreatWall } from '../../src/sim/forts/greatWall';
import { World } from '../../src/sim/World';
import { flat, FORT_PLAYERS, rich } from '../sim/fortsHelpers';

it('draws the same Chinese rampart, towers and gates before and after construction', () => {
  const players = [{...FORT_PLAYERS[0]!, nation: 'chinese' as const}, FORT_PLAYERS[1]!];
  const world = new World(flat(), { players, seed: 39 });
  rich(world, 0);
  world.player(0).age = 3;
  const route = [{ x: 0, z: 120 }, { x: 180, z: 200 }, { x: 400, z: 200 }];
  const survey = surveyGreatWall(world, 0, route);
  expect(survey.problem).toBe('');
  const scene = new THREE.Scene();
  const renderer = new BuildingRenderer(scene, world);
  const forts = renderer.fortRenderer;
  try {
    renderer.setFortGhost(survey.plan, true);
    expect(forts.ghostVisible).toBe(true);
    expect(forts.ghostInstances).toBeGreaterThanOrEqual(survey.plan.pieces.length);
    renderer.setFortGhost(null, false);
    world.issue({ kind: 'greatWall', player: 0, route });
    world.step();
    for (let i = 0; i < 800; i++) {
      stepGreatWalls(world, 1);
      world.time++;
    }
    const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
    camera.position.set(200, 530, 201);
    camera.lookAt(200, 0, 200);
    camera.updateMatrixWorld();
    renderer.sync(0, 1 / 60, camera, 0);
    const built = greatWallOf(world, 0)!.pieces;
    expect(built.length).toBe(survey.plan.pieces.length);
    expect(built.every(b => b.state === 'done' && forts.placedPiece(b.id))).toBe(true);
  } finally {
    renderer.dispose();
  }
});
