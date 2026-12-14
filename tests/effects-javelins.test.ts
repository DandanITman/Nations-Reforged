// Javelins and pila on screen (round 10b, render/effects/Arrows.ts and arrowMesh.ts): javelin projectiles
// fly and stick with the javelin mesh, arrows stay arrows, and a pilum that stripped a shield stays in it
// bent while the strip lasts, then falls away and lies.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { Arrows, SHAFT_BENT, SHAFT_JAVELIN } from '../src/render/effects/Arrows';
import { JAVELIN_LEN, javelinGeometry } from '../src/render/effects/arrowMesh';
import { ProjectileCache } from '../src/render/effects/ProjectileCache';
import { stripShield } from '../src/sim/abilities/hooks';
import type { Projectile } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

function shaft(id: number, javelin: boolean): Projectile {
  return { id, kind: 'arrow', owner: 1, shooter: -1, building: -1, javelin, x: 50, y: 8, z: 50, px: 49.5, py: 8.1, pz: 49.5, vx: 20, vy: -2, vz: 20 };
}

/** Run `secs` of render frames at 60 fps from render time `t`; returns the new time. */
function run(arrows: Arrows, t: number, secs: number): number {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    t += 1 / 60;
    arrows.update(1 / 60, t, 1);
  }
  return t;
}

describe('javelin mesh', () => {
  it('is about 1.8 m long, tip at the origin along +z, and thin', () => {
    const g = javelinGeometry();
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.z).toBeCloseTo(0, 3);
    expect(b.min.z).toBeCloseTo(-JAVELIN_LEN, 3);
    expect(Math.max(-b.min.x, b.max.x, -b.min.y, b.max.y)).toBeLessThan(0.03);
    g.dispose();
  });
});

describe('ProjectileCache javelins', () => {
  it('remembers whether a projectile was a javelin', () => {
    const cache = new ProjectileCache();
    cache.update([shaft(3, true), shaft(4, false)]);
    expect(cache.get(3) && cache.javelin).toBe(true);
    expect(cache.get(4) && cache.javelin).toBe(false);
  });
});

describe('Arrows javelins', () => {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 5 });
  const scene = new THREE.Scene();

  it('javelin projectiles go to the javelin instances, arrows stay arrows', () => {
    const arrows = new Arrows(scene, world, new Rng(1));
    arrows.write([shaft(1, true), shaft(2, false), shaft(3, false), shaft(4, true), shaft(5, true)], 1, 0, true);
    expect(arrows.drawnJavelins).toBe(3);
    expect(arrows.drawnArrows).toBe(2);
    expect(arrows.drawnBent).toBe(0);
    arrows.dispose();
  });

  it('javelins stick in the ground and fall as javelins', () => {
    const arrows = new Arrows(scene, world, new Rng(2));
    arrows.stickGround(60, 5, 60, 0, -0.6, 0.8, 0, 0, SHAFT_JAVELIN);
    expect(arrows.javelinStuckCount).toBe(1);
    expect(arrows.stuckCount).toBe(0);
    arrows.drop(70, world.surfaceY(70, 70) + 1.5, 70, 0, 0.3, -1, 1, 1.5, 0, 0, 0, SHAFT_JAVELIN);
    arrows.write([], 1, 0, true);
    expect(arrows.drawnJavelins).toBe(1);
    expect(arrows.drawnArrows).toBe(0);
    run(arrows, 0, 3);
    expect(arrows.looseCount).toBe(0);
    expect(arrows.javelinStuckCount).toBe(2);
    expect(arrows.stuckCount).toBe(0);
    arrows.dispose();
  });

  it('a bent pilum stays in a stripped shield past the arrow life, then falls away and lies', () => {
    const arrows = new Arrows(scene, world, new Rng(3));
    const sq = world.spawnSquad(0, 'eg_fatimid_spear', { x: 100, z: 100 }, 0);
    const so = sq.soldiers[2]!;
    world.time = 10;
    stripShield(sq, so, 40);
    arrows.stickShield(sq.id, 2, so.id, 0.1, 1.2, 0.3, 0, -0.2, -0.98, 0, SHAFT_BENT);
    // Render time runs 25 s (past SHIELD_LIFE 20 s); sim time is still inside the strip.
    let t = run(arrows, 0, 25);
    expect(arrows.bentCount).toBe(1);
    arrows.write([], 1, t, true);
    expect(arrows.drawnBent).toBe(1);
    expect(arrows.drawnJavelins).toBe(0);
    // The strip ends: it falls away and lies, still bent.
    world.time = 40.5;
    t = run(arrows, t, 4);
    expect(arrows.bentCount).toBe(0);
    expect(arrows.looseCount).toBe(0);
    expect(arrows.javelinStuckCount).toBe(1);
    expect(arrows.stuckCount).toBe(0);
    world.time = 0;
    arrows.dispose();
  });
});

describe('Effects javelin impacts', () => {
  it('a pilum in a stripped shield sticks bent; a javelin in a shield that is not stripped glances off', async () => {
    // No DOM in tests: a canvas stub without a 2D context (the atlas is left blank).
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    try {
      const { Effects } = await import('../src/render/effects/Effects');
      const world = new World(flatMap(200), { players: PLAYERS, seed: 7 });
      const sq = world.spawnSquad(0, 'eg_fatimid_spear', { x: 100, z: 100 }, 0);
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 4000);
      camera.position.set(100, 30, 70);
      camera.lookAt(100, 0, 100);
      camera.updateMatrixWorld();
      const effects = new Effects(new THREE.Scene(), world);
      const arrows = (effects as unknown as { arrows: Arrows }).arrows;
      const hit = (id: number, target: number): void => {
        world.projectiles.push(shaft(id, true));
        effects.update(1, 1 / 60, camera, 0);
        world.projectiles.length = 0;
        world.events.push({ kind: 'impact', projectile: id, projectileKind: 'arrow', target, result: 'shield', x: 100, y: 6, z: 100 }, world.tick);
        effects.update(1, 1 / 60, camera, 0);
      };

      const stripped = sq.soldiers[0]!;
      stripShield(sq, stripped, world.time + 10);
      hit(1, stripped.id);
      expect(arrows.bentCount).toBe(1);
      expect(arrows.looseCount).toBe(1);

      hit(2, sq.soldiers[1]!.id);
      expect(arrows.bentCount).toBe(1);
      expect(arrows.looseCount).toBe(2);
      effects.dispose();
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  });
});
