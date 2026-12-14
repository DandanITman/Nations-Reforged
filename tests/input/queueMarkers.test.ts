// Shift queue markers and placement (docs/TECH.md section 32): a selected squad's queued points show as
// dots joined by a dashed line; Shift placement queues every building but farms.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildCommand } from '../../src/input/PlacementMode';
import { Selection } from '../../src/input/Selection';
import { Markers } from '../../src/render/Markers';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

function setup() {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
  const scene = new THREE.Scene();
  const markers = new Markers(scene, world);
  markers.setHumanPlayer(0);
  const selection = new Selection();
  const count = (name: string): number => {
    const m = scene.getObjectByName(name) as THREE.InstancedMesh;
    return m.visible ? m.count : 0;
  };
  const step = (): void => markers.update(selection, 1, 1 / 60, 0);
  return { world, selection, count, step };
}

describe('queue markers', () => {
  it('shows a dot per queued point and a line through them, only while selected', () => {
    const { world, selection, count, step } = setup();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 40, z: 80 }, facing: null, frontage: null });
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 90, z: 80 }, facing: null, frontage: null, queue: true });
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 90, z: 130 }, facing: null, frontage: null, queue: true });
    world.step();
    expect(sq.queue).toHaveLength(2);
    step();
    expect(count('marker-queue-dot')).toBe(0);
    selection.select([sq.id]);
    step();
    // The running move's end, then 2 queued points.
    expect(count('marker-queue-dot')).toBe(3);
    expect(count('marker-queue-line')).toBeGreaterThan(3);
    selection.clear();
    step();
    expect(count('marker-queue-dot')).toBe(0);
    expect(count('marker-queue-line')).toBe(0);
  });

  it('shows nothing for a squad without a queue', () => {
    const { world, selection, count, step } = setup();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 40, z: 80 }, facing: null, frontage: null });
    world.step();
    selection.select([sq.id]);
    step();
    expect(count('marker-queue-dot')).toBe(0);
  });
});

describe('Shift placement', () => {
  it('queues a building, never a farm', () => {
    expect(buildCommand(0, [1], 'barracks', 10, 20, 0, null, true).queue).toBe(true);
    expect(buildCommand(0, [1], 'barracks', 10, 20, 0, null, false).queue).toBeUndefined();
    expect(buildCommand(0, [1], 'farm', 10, 20, 0, null, true).queue).toBeUndefined();
    expect(buildCommand(0, [1], 'wonder', 10, 20, 0, 'pyramids', false).variant).toBe('pyramids');
  });
});
