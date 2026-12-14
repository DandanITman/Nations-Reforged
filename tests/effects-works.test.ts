// Last-round effects of work (docs/TECH.md section 30): field works struck by shot show through the
// effects (fieldworkHit, filtered by the fog), spades at earthworks throw dirt, and work strokes fall at
// the sim time the units are drawn at, so they land with the blows on screen.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { FIELDWORKS, type FieldworkKind } from '../src/data/fieldworks';
import { EconomyEffects } from '../src/render/effects/EconomyEffects';
import { earthwork, jobWork, workKindOf, WorkScan } from '../src/render/effects/workSites';
import { strikesIn, workKey } from '../src/render/workBeat';
import { structureDefaults } from '../src/sim/structures';
import type { Building, Fieldwork, Squad } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

function piece(world: World, x: number, z: number, material: 'earth' | 'stone' | 'sand', workers: Squad[]): Building {
  const b: Building = { id: world.newBuildingId(), type: 'wall', owner: 0, city: 1, x, z, rot: 0, state: 'site', progress: 10, integrity: 100, maxIntegrity: 400, resource: null, workers: workers.map((s) => s.id), queue: [], repeat: null, rally: null, research: null, era: 1, ...structureDefaults('wall') };
  b.w = 8;
  b.d = 3;
  b.fort = { ring: 1, layout: 'tight', era: 1, material, buildTime: 100, paid: {}, weapon: null, height: 3 };
  world.addBuilding(b);
  for (const sq of workers) sq.job = { kind: 'build', building: b.id };
  return b;
}

function fieldwork(world: World, kind: FieldworkKind, owner: number, x: number, z: number): Fieldwork {
  const def = FIELDWORKS[kind];
  const f: Fieldwork = { id: world.newFieldworkId(), kind, owner, x, z, rot: 0, w: def.w, d: def.d, state: 'done', progress: def.buildTime, integrity: def.integrity, maxIntegrity: def.integrity };
  world.addFieldwork(f);
  return f;
}

describe('earthworks', () => {
  it('citizens dig earth and sand pieces with spades and hammer the rest', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const a = world.spawnSquad(0, 'jp_citizen', { x: 100, z: 104 }, Math.PI);
    const earth = piece(world, 100, 100, 'earth', [a]);
    const stone = piece(world, 150, 100, 'stone', []);
    const sand = piece(world, 200, 100, 'sand', []);
    expect(earthwork(earth)).toBe(true);
    expect(earthwork(sand)).toBe(true);
    expect(earthwork(stone)).toBe(false);
    expect(workKindOf(earth)).toBe('hoe');
    expect(jobWork({ kind: 'build', building: earth.id }, earth)).toBe('hoe');
    expect(jobWork({ kind: 'build', building: stone.id }, stone)).toBe('hammer');
    const scan = new WorkScan(world);
    let n = 0;
    for (let t = 0; t < 30; t += 0.05) n += scan.scan(t, t + 0.05, 100, 100, 50, (kind) => expect(kind).toBe('hoe'));
    expect(n).toBeGreaterThan(10);
  });

  it('throw dirt and clods into the economy effects', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const crew = [0, 1, 2].map((i) => world.spawnSquad(0, 'jp_citizen', { x: 97 + i * 3, z: 104 }, Math.PI));
    piece(world, 100, 100, 'earth', crew);
    const fx = new EconomyEffects(new THREE.Scene(), world, new Rng(3));
    let chips = 0;
    let dirt = 0;
    for (let f = 0; f < 60 * 20; f++) {
      if (f % 3 === 0) world.time += 0.05;
      fx.update(1 / 60, 100, 100, 0);
      chips = Math.max(chips, fx.chips.count);
      dirt = Math.max(dirt, fx.smoke.count);
    }
    expect(dirt).toBeGreaterThan(0);
    expect(chips).toBeGreaterThan(0);
    fx.dispose();
  });
});

describe('work strokes on the shown time', () => {
  it('fall no later than the sim time the units are drawn at', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const man = world.spawnSquad(0, 'jp_citizen', { x: 100, z: 104 }, Math.PI);
    piece(world, 100, 100, 'stone', [man]);
    const key = workKey(man.id, 0);
    const fx = new EconomyEffects(new THREE.Scene(), world, new Rng(3));
    // Find a tick holding one of his blows, and draw just before the blow: no dust yet.
    let t = 0;
    while (!strikesIn('hammer', key, t, t + 0.05)) t += 0.05;
    world.time = t;
    fx.update(1 / 60, 100, 100, 0, t);
    const before = fx.smoke.count;
    world.time = t + 0.05;
    // The drawn time is still before the blow (an early frame of the tick): nothing.
    let lo = t;
    let hi = t + 0.05;
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2;
      if (strikesIn('hammer', key, t, mid)) hi = mid;
      else lo = mid;
    }
    fx.update(1 / 60, 100, 100, 0, lo - 1e-4);
    expect(fx.smoke.count).toBe(before);
    fx.dispose();
  });
});

describe('Effects routes field work hits', () => {
  it('shows a hit on an own work and hides one on a hidden enemy work', async () => {
    // No DOM in tests: a canvas stub without a 2D context (the atlas is left blank).
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    try {
      const { Effects } = await import('../src/render/effects/Effects');
      const world = new World(flatMap(300), { players: PLAYERS, seed: 9 });
      world.vision.visible = (_p: number, x: number): boolean => x < 150;
      const own = fieldwork(world, 'palisade', 0, 100, 100);
      const enemy = fieldwork(world, 'palisade', 1, 250, 100);
      const effects = new Effects(new THREE.Scene(), world);
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 4000);
      camera.position.set(150, 60, 40);
      camera.lookAt(150, 5, 100);
      camera.updateMatrixWorld();
      effects.update(1, 1 / 60, camera, 0);
      const base = effects.liveParticles;
      world.events.push({ kind: 'fieldworkHit', fieldwork: enemy.id, owner: 1, cause: 'stone', damage: 150, x: enemy.x, y: 6, z: enemy.z }, 1);
      effects.update(1, 1 / 60, camera, 0);
      expect(effects.liveParticles).toBe(base);
      world.events.push({ kind: 'fieldworkHit', fieldwork: own.id, owner: 0, cause: 'stone', damage: 150, x: own.x, y: 6, z: own.z }, 2);
      effects.update(1, 1 / 60, camera, 0);
      expect(effects.liveParticles).toBeGreaterThan(base + 4);
      effects.dispose();
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  });
});
