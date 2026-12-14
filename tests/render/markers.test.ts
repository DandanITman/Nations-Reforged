import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Selection } from '../../src/input/Selection';
import { Markers } from '../../src/render/Markers';
import { planGroupMove } from '../../src/sim/units/formation';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

function setup() {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 9 });
  const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 80 }, 0);
  const enemy = world.spawnSquad(1, 'en_billman', { x: 100, z: 120 }, Math.PI);
  const scene = new THREE.Scene();
  const markers = new Markers(scene, world);
  markers.setHumanPlayer(0);
  const selection = new Selection();
  const mesh = (name: string): THREE.InstancedMesh => {
    const m = scene.getObjectByName(name);
    if (!(m instanceof THREE.InstancedMesh)) throw new Error(`no mesh ${name}`);
    return m;
  };
  const shown = (name: string): number => {
    const m = mesh(name);
    return m.visible ? m.count : 0;
  };
  return { world, own, enemy, markers, selection, shown, mesh };
}

describe('target lines', () => {
  it('draw a dashed line while closing in and a solid one when engaged', () => {
    const { own, enemy, markers, selection, shown } = setup();
    selection.select([own.id]);
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash')).toBe(0);

    own.target = enemy.id;
    own.order = { kind: 'attack', target: enemy.id };
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash')).toBeGreaterThan(5);
    expect(shown('marker-target-solid')).toBe(0);

    own.engaged = true;
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-solid')).toBeGreaterThan(5);
    expect(shown('marker-target-dash')).toBe(0);
  });

  it('skip unselected squads, enemy squads, gone targets and dead targets', () => {
    const { own, enemy, markers, selection, shown } = setup();
    own.target = enemy.id;
    enemy.target = own.id;
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash')).toBe(0);

    // A selected enemy shows no line of its own.
    selection.select([enemy.id]);
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash')).toBe(0);

    selection.select([own.id]);
    own.target = 9999;
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash')).toBe(0);

    own.target = enemy.id;
    for (const so of enemy.soldiers) so.alive = false;
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash')).toBe(0);
  });
});

describe('attack pulse', () => {
  it('rings the target, then fades out', () => {
    const { enemy, markers, selection, shown } = setup();
    markers.showAttackOrder(enemy.id);
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-attack-ring')).toBe(12);
    expect(shown('marker-attack-wave')).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-attack-ring')).toBe(0);
    expect(shown('marker-attack-wave')).toBe(0);
  });

  it('stops when the target is destroyed or unknown', () => {
    const { enemy, markers, selection, shown } = setup();
    markers.showAttackOrder(enemy.id);
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-attack-ring')).toBe(12);
    for (const so of enemy.soldiers) so.alive = false;
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-attack-ring')).toBe(0);

    markers.showAttackOrder(4242);
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-attack-ring')).toBe(0);
  });

  it('places the ring around the target squad, outside its soldiers', () => {
    const { enemy, markers, selection, mesh } = setup();
    markers.showAttackOrder(enemy.id);
    // Past the pop-in, so the ring sits at its settled radius.
    for (let i = 0; i < 20; i++) markers.update(selection, 1, 1 / 60, 0);
    let cx = 0;
    let cz = 0;
    for (const so of enemy.soldiers) {
      cx += so.pos.x;
      cz += so.pos.z;
    }
    cx /= enemy.soldiers.length;
    cz /= enemy.soldiers.length;
    let spread = 0;
    for (const so of enemy.soldiers) spread = Math.max(spread, Math.hypot(so.pos.x - cx, so.pos.z - cz));

    const ring = mesh('marker-attack-ring');
    const m = ring.instanceMatrix.array;
    const dists: number[] = [];
    for (let i = 0; i < ring.count; i++) dists.push(Math.hypot(m[i * 16 + 12]! - cx, m[i * 16 + 14]! - cz));
    const lo = Math.min(...dists);
    const hi = Math.max(...dists);
    expect(lo).toBeGreaterThan(spread);
    expect(hi - lo).toBeLessThan(1e-3);
  });
});

describe('target lines from real sim orders', () => {
  it('a sim attack order draws a red line; a stop clears it', () => {
    const { world, own, enemy, markers, selection, shown, mesh } = setup();
    selection.select([own.id]);
    world.issue({ kind: 'attack', squadIds: [own.id], target: enemy.id });
    world.step();
    expect(own.target).toBe(enemy.id);
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash') + shown('marker-target-solid')).toBeGreaterThan(5);
    const layer = shown('marker-target-dash') > 0 ? mesh('marker-target-dash') : mesh('marker-target-solid');
    const red = new THREE.Color(0xff4034);
    const c = layer.instanceColor!.array;
    expect(c[0]).toBeCloseTo(red.r, 5);
    expect(c[1]).toBeCloseTo(red.g, 5);
    expect(c[2]).toBeCloseTo(red.b, 5);

    world.issue({ kind: 'stop', squadIds: [own.id] });
    world.step();
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash') + shown('marker-target-solid')).toBe(0);
  });

  it('a destroyed target leaves the world and its line and pulse go with it', () => {
    const { world, own, enemy, markers, selection, shown } = setup();
    selection.select([own.id]);
    own.target = enemy.id;
    markers.showAttackOrder(enemy.id);
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash')).toBeGreaterThan(0);
    for (const so of enemy.soldiers) so.alive = false;
    enemy.destroyed = true;
    world.step();
    expect(world.getSquad(enemy.id)).toBeUndefined();
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash') + shown('marker-target-solid')).toBe(0);
    expect(shown('marker-attack-ring')).toBe(0);
  });
});

describe('attack move markers (TECH 32)', () => {
  it('flash red order dots, and a plain move turns them back to white', () => {
    const { own, markers, shown, mesh } = setup();
    markers.showAttackMove(planGroupMove([own], { x: 100, z: 150 }, null, null));
    expect(shown('marker-order-dots')).toBeGreaterThan(0);
    const mat = mesh('marker-order-dots').material as THREE.MeshBasicMaterial;
    expect(mat.color.getHex()).toBe(0xff4034);
    markers.showMoveOrder(planGroupMove([own], { x: 100, z: 150 }, null, null));
    expect(mat.color.getHex()).toBe(0xe8f6ff);
  });

  it('draw a dashed line from a selected squad marching on an attack move to its goal', () => {
    const { own, markers, selection, shown } = setup();
    selection.select([own.id]);
    own.order = {
      kind: 'move',
      target: { x: 100, z: 170 },
      facing: 0,
      frontage: null,
      sweep: { x: 100, z: 170, facing: 0, frontage: null, skip: -1, skipUntil: -1, fromX: 100, fromZ: 80 },
    };
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash')).toBeGreaterThan(5);
    // A plain move draws none.
    own.order = { kind: 'move', target: { x: 100, z: 170 }, facing: 0, frontage: null };
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-target-dash')).toBe(0);
  });
});
