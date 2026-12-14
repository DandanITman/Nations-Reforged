import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ScreenProjector } from '../../src/input/ScreenProjector';
import { BODY_Y, pickEnemySquad, pickSquad } from '../../src/input/squadQueries';
import type { Soldier } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const W = 1280;
const H = 720;

/** A world with an own squad and an enemy squad 12 m apart, seen from above at an angle. */
function setup() {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
  const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
  const enemy = world.spawnSquad(1, 'en_billman', { x: 100, z: 112 }, Math.PI);
  const camera = new THREE.PerspectiveCamera(45, W / H, 0.5, 2000);
  camera.position.set(100, 60, 60);
  camera.lookAt(100, 5, 106);
  camera.updateMatrixWorld();
  const proj = new ScreenProjector();
  proj.begin(camera, W, H);
  return { world, own, enemy, proj };
}

/** Screen pixel of a soldier (at body height, as the pick uses). */
function screenOf(world: World, proj: ScreenProjector, so: Soldier): [number, number] {
  expect(proj.project(so.pos.x, world.surfaceY(so.pos.x, so.pos.z) + BODY_Y, so.pos.z)).toBe(true);
  return [proj.sx, proj.sy];
}

describe('pickEnemySquad', () => {
  it('selects a close-up rider by the head and still respects visibility and sideways misses', () => {
    const { world, proj } = setup();
    const rider = world.spawnSquad(0, 'jp_mounted_samurai', { x: 100, z: 75 }, 0);
    const pos = rider.soldiers[0]!.pos;
    const camera = new THREE.PerspectiveCamera(45, W / H, 0.5, 2000);
    camera.position.set(pos.x, 9, pos.z - 12);
    camera.lookAt(pos.x, 0, pos.z);
    camera.updateMatrixWorld();
    proj.begin(camera, W, H);
    proj.project(pos.x, world.surfaceY(pos.x, pos.z) + 2.4, pos.z);
    const x = proj.sx, y = proj.sy;
    expect(pickSquad(world, proj, 1, x, y, 23, 0)).toBe(rider);
    expect(pickSquad(world, proj, 1, x, y, 23, 0, s => s !== rider)).toBeNull();
    expect(pickSquad(world, proj, 1, x + 500, y, 23, 0)).toBeNull();
  });

  it('picks the enemy under the cursor', () => {
    const { world, enemy, proj } = setup();
    const [x, y] = screenOf(world, proj, enemy.soldiers[3]!);
    expect(pickEnemySquad(world, proj, 1, x + 3, y - 2, 14, 0, 0)).toBe(enemy);
  });

  it('never returns an own squad, even right under the cursor', () => {
    const { world, own, proj } = setup();
    const [x, y] = screenOf(world, proj, own.soldiers[0]!);
    expect(pickSquad(world, proj, 1, x, y, 14, 0)).toBe(own);
    expect(pickEnemySquad(world, proj, 1, x, y, 14, 0, 0)).toBeNull();
  });

  it('skips dead soldiers and squads with none alive', () => {
    const { world, enemy, proj } = setup();
    const so = enemy.soldiers[3]!;
    const [x, y] = screenOf(world, proj, so);
    for (const s of enemy.soldiers) s.alive = false;
    expect(pickEnemySquad(world, proj, 1, x, y, 14, 0, 0)).toBeNull();
  });

  it('respects the pick radius', () => {
    const { world, enemy, proj } = setup();
    const [x, y] = screenOf(world, proj, enemy.soldiers[0]!);
    // Far off to the side of every soldier.
    expect(pickEnemySquad(world, proj, 1, x + 600, y, 14, 0, 0)).toBeNull();
  });

  it('a click 20 px off the squad attacks with the forgiving radius (28 px), not with the selection one (14 px)', () => {
    const { world, enemy, proj } = setup();
    let left = Infinity;
    let y = 0;
    for (const so of enemy.soldiers) {
      const [sx, sy] = screenOf(world, proj, so);
      if (sx < left) {
        left = sx;
        y = sy;
      }
    }
    // 20 px left of the leftmost soldier: every soldier is at least 20 px away.
    expect(pickEnemySquad(world, proj, 1, left - 20, y, 14, 0, 0)).toBeNull();
    expect(pickEnemySquad(world, proj, 1, left - 20, y, 28, 0, 0)).toBe(enemy);
  });
});
