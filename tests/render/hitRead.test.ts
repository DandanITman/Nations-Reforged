// Play-test round 18: what a blow, a clash and an ability click show and sound like.

import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ABILITIES } from '../../src/data/abilities';
import { armyCue } from '../../src/audio/armyCues';
import { Effects } from '../../src/render/effects/Effects';
import type { SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

type Spy = Record<string, (...a: number[]) => void>;

function scene(): { world: World; frame: () => void; calls: { name: string; a: number[] }[] } {
  const world = new World(flatMap(400), { players: PLAYERS, seed: 5 });
  const effects = new Effects(new THREE.Scene(), world);
  const calls: { name: string; a: number[] }[] = [];
  const inner = effects as unknown as { recipes: Spy; army: { recipes: Spy } };
  const spy = (o: Spy, name: string): void => {
    const f = o[name]!.bind(o);
    o[name] = (...a: number[]) => {
      calls.push({ name, a });
      f(...a);
    };
  };
  spy(inner.recipes, 'blowLanded');
  spy(inner.recipes, 'clash');
  spy(inner.army.recipes, 'abilityUsed');
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 1000);
  camera.position.set(200, 45, 160);
  camera.lookAt(200, 0, 200);
  camera.updateMatrixWorld();
  return { world, frame: () => effects.update(1 / 60, 1 / 60, camera, 0), calls };
}

// The effect atlas is drawn on a canvas; none here.
const g = globalThis as { document?: unknown };
const saved = g.document;
beforeAll(() => {
  g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
});
afterAll(() => {
  if (saved === undefined) delete g.document;
  else g.document = saved;
});

describe('the read of a hit', () => {
  it('a wound and a kill flash and raise dust, a parry does not', () => {
    const { world, frame, calls } = scene();
    const a = world.spawnSquad(0, 'jp_samurai', { x: 200, z: 199 }, 0);
    const b = world.spawnSquad(1, 'en_billman', { x: 200, z: 201 }, Math.PI);
    frame();
    for (const result of ['wound', 'kill', 'parry'] as const) world.events.push({ kind: 'swing', attacker: a.soldiers[0]!.id, target: b.soldiers[0]!.id, result }, world.tick);
    frame();
    expect(calls.filter((c) => c.name === 'blowLanded')).toHaveLength(2);
  });

  it('a charge clashes along its whole front, not at one point', () => {
    const { world, frame, calls } = scene();
    const a = world.spawnSquad(0, 'jp_samurai', { x: 200, z: 199 }, 0);
    const b = world.spawnSquad(1, 'en_billman', { x: 200, z: 201 }, Math.PI);
    frame();
    world.events.push({ kind: 'chargeImpact', squad: a.id, target: b.id, x: 200, z: 200, force: 3, braced: false }, world.tick);
    frame();
    const xs = calls.filter((c) => c.name === 'clash').map((c) => c.a[0]!);
    expect(xs.length).toBeGreaterThanOrEqual(3);
    expect(xs.length).toBeLessThanOrEqual(10);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(3);
  });

  it('every ability shows and sounds at the click', () => {
    const { world, frame, calls } = scene();
    world.spawnSquad(0, 'jp_samurai', { x: 200, z: 199 }, 0);
    frame();
    world.events.push({ kind: 'abilityUsed', ability: 'charge', squad: 1, owner: 0, x: 200, z: 200 }, world.tick);
    frame();
    expect(calls.filter((c) => c.name === 'abilityUsed')).toHaveLength(1);
    for (const d of ABILITIES) {
      const e = { seq: 1, tick: 0, kind: 'abilityUsed', ability: d.id, squad: 1, owner: 0, x: 0, z: 0 } as SimEvent;
      expect(armyCue(e, 0), d.id).not.toBeNull();
    }
  });
});
