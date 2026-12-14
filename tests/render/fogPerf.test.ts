// Budgets of the fog render module (docs/TECH.md sections 16 and 24.8). CPU timing only with PERF=1.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Selection } from '../../src/input/Selection';
import { ArmyOverlay } from '../../src/render/armies/ArmyOverlay';
import { FogField } from '../../src/render/fog/fogField';
import { squadVisibility } from '../../src/render/fog/visibility';
import { TerrainView } from '../../src/render/TerrainView';
import type { Army } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

describe('fog render budgets', () => {
  it.skipIf(!process.env.PERF)('a fog grid on an 800 m map blurs and packs in well under a millisecond', () => {
    const cols = 200;
    const f = new FogField(cols, cols);
    const vis = new Uint16Array(cols * cols);
    const exp = new Uint8Array(cols * cols);
    const times: number[] = [];
    for (let k = 0; k < 60; k++) {
      vis.fill(0);
      for (let i = 0; i < vis.length; i++) if (((i % cols) + k) % 37 < 12) vis[i] = 1;
      for (let i = 0; i < exp.length; i++) if (vis[i]) exp[i] = 1;
      const t0 = performance.now();
      f.set(vis, exp);
      f.advance(0.1);
      times.push(performance.now() - t0);
    }
    expect(median(times)).toBeLessThan(0.6);
  });

  it.skipIf(!process.env.PERF)('the squad filter costs little with 140 squads and four renderers', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    for (let i = 0; i < 140; i++) world.spawnSquad(i % 2, 'jp_yari_ashigaru', { x: 40 + (i % 14) * 22, z: 40 + Math.floor(i / 14) * 30 }, 0);
    const vis = squadVisibility(world);
    vis.viewer = 0;
    const times: number[] = [];
    for (let f = 0; f < 200; f++) {
      if (f % 3 === 0) world.tick++;
      const t0 = performance.now();
      for (let r = 0; r < 4; r++) for (const sq of world.squads) vis.shown(sq);
      times.push(performance.now() - t0);
    }
    expect(median(times)).toBeLessThan(0.1);
  });

  it.skipIf(!process.env.PERF)('nine army paths in strategic zoom and eight glows update fast', () => {
    const world = new World(flatMap(800), { players: PLAYERS, seed: 4 });
    for (let a = 0; a < 9; a++) {
      const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 50 + a * 70, z: 60 }, 0);
      const path = [];
      for (let k = 0; k < 40; k++) path.push({ x: 50 + a * 70 + Math.sin(k) * 10, z: 60 + k * 17 });
      const army: Army = {
        id: world.newArmyId(),
        owner: 0,
        name: `${a + 1} Army`,
        squads: [sq.id],
        general: -1,
        doctrine: 'bold',
        order: { kind: 'none' } as Army['order'],
        label: '',
        path,
        reinforce: false,
        autoSkills: { rally: false, inspire: false, forcedMarch: false },
        strength0: 0,
      };
      world.addArmy(army);
    }
    for (let i = 0; i < 8; i++) world.attackSpots.push({ owner: 0, region: 0, x: 100 + i * 60, z: 400, first: 0, last: 0 });
    const scene = new THREE.Scene();
    const overlay = new ArmyOverlay(scene, world, 0);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 5000);
    camera.position.set(400, 260, 0);
    camera.lookAt(400, 0, 400);
    camera.updateMatrixWorld();
    overlay.setCamera(camera);
    const selection = new Selection();
    const times: number[] = [];
    for (let f = 0; f < 300; f++) {
      world.time += 1 / 60;
      const t0 = performance.now();
      overlay.update(1 / 60, selection, 1);
      times.push(performance.now() - t0);
    }
    expect(overlay.stats.paths).toBe(9);
    expect(overlay.stats.glows).toBe(8);
    expect(median(times)).toBeLessThan(0.3);
  });

  it.skipIf(!process.env.PERF)('a flood of 3,000 vertices rebuilds the ground over a few short frames', () => {
    // An 800 m map with a forest's worth of trees and rocks (built here, apart from the map generator).
    const map = flatMap(800);
    map.waterLevel = 3;
    let seed = 7;
    const rnd = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 5000; i++) map.trees.push({ x: 10 + rnd() * 780, z: 10 + rnd() * 780, scale: 0.7 + rnd() * 0.7, kind: i % 2 === 0 ? 0 : 1, rot: rnd() * 6.28 });
    for (let i = 0; i < 300; i++) map.rocks.push({ x: 10 + rnd() * 780, z: 10 + rnd() * 780, radius: 0.5 + rnd() * 2, rot: rnd() * 6.28 });
    const vertices: number[] = [];
    for (let iz = 60; iz < 110; iz++) for (let ix = 80; ix < 140; ix++) vertices.push(iz * map.hw + ix);
    map.flood = { damX: 400, damZ: 300, damRot: 0, vertices, depth: 1.5 };
    const view = new TerrainView(new THREE.Scene(), map);
    // Warm up the builders once (the first build of a session pays for compiling them).
    view.refreshGround(vertices.slice(0, 50), true);
    for (const v of vertices) map.heights[v] = map.waterLevel - 1.5;
    let worst = 0;
    for (let f = 0; f < 30; f++) {
      const t0 = performance.now();
      view.update(f / 60, 1 / 60);
      worst = Math.max(worst, performance.now() - t0);
    }
    expect(view.groundRebuilds).toBe(2);
    expect(worst).toBeLessThan(12);
  });
});
