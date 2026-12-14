// Territory borders and deposits (docs/TECH.md 22.4 and 26.6): smooth contour lines from the owner grid,
// ribbons rebuilt on version changes, the strategic fill, the neutral side's land in grey, and the
// deposit meshes (gold with golden glints, ground beds; tests/render/deposits.test.ts has the rest).

import { LAST_AGE } from '../../src/data/ages';
import { NEUTRAL_COLOR } from '../../src/data/players';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { contours, densify, ownerField, smooth } from '../../src/render/territory/contours';
import { buildFill } from '../../src/render/territory/borders';
import { groundUniformsFor } from '../../src/render/fog/groundShader';
import { TerritoryView } from '../../src/render/territory/TerritoryView';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

/** Mark the cells whose centres lie within r of (x, z) as owned by p. */
function disc(world: World, p: number, x: number, z: number, r: number): void {
  const t = world.territory;
  for (let cz = 0; cz < t.rows; cz++) {
    for (let cx = 0; cx < t.cols; cx++) {
      const dx = (cx + 0.5) * t.cell - x;
      const dz = (cz + 0.5) * t.cell - z;
      if (dx * dx + dz * dz <= r * r) t.owner[cz * t.cols + cx] = p;
    }
  }
  t.version++;
}

describe('territory contours', () => {
  it('a disc of cells gives one smooth closed loop near its radius', () => {
    const cols = 40;
    const rows = 40;
    const cell = 8;
    const owner = new Int8Array(cols * rows).fill(-1);
    const r = 90;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const dx = (i + 0.5) * cell - 160;
        const dz = (j + 0.5) * cell - 160;
        if (dx * dx + dz * dz <= r * r) owner[j * cols + i] = 2;
      }
    }
    const field = new Float32Array(cols * rows);
    ownerField(owner, cols, rows, 2, field, new Float32Array(cols * rows));
    const lines = contours(field, cols, rows, cell, 0.5);
    expect(lines.length).toBe(1);
    const line = densify(smooth(lines[0]!, 3), 2.5);
    expect(line.closed).toBe(true);
    let worst = 0;
    let len = 0;
    const n = line.pts.length / 2;
    for (let i = 0; i < n; i++) {
      const x = line.pts[i * 2]!;
      const z = line.pts[i * 2 + 1]!;
      worst = Math.max(worst, Math.abs(Math.hypot(x - 160, z - 160) - r));
      const k = (i + 1) % n;
      len += Math.hypot(line.pts[k * 2]! - x, line.pts[k * 2 + 1]! - z);
      if (i > 0) expect(Math.hypot(x - line.pts[(i - 1) * 2]!, z - line.pts[(i - 1) * 2 + 1]!)).toBeLessThanOrEqual(2.5 + 1e-6);
    }
    // Within half a cell of the true circle; about its perimeter.
    expect(worst).toBeLessThan(cell * 0.6);
    expect(Math.abs(len - 2 * Math.PI * r) / (2 * Math.PI * r)).toBeLessThan(0.05);
  });

  it('territory touching the map edge gives open lines that end at the edge', () => {
    const cols = 20;
    const rows = 20;
    const owner = new Int8Array(cols * rows).fill(-1);
    for (let j = 0; j < rows; j++) for (let i = 0; i < 6; i++) owner[j * cols + i] = 0;
    const field = new Float32Array(cols * rows);
    ownerField(owner, cols, rows, 0, field, new Float32Array(cols * rows));
    const lines = contours(field, cols, rows, 8, 0.5);
    expect(lines.length).toBe(1);
    expect(lines[0]!.closed).toBe(false);
    const xs = lines[0]!.pts.filter((_, i) => i % 2 === 0);
    for (const x of xs) expect(Math.abs(x - 48)).toBeLessThan(4);
  });

  it('no territory, no lines', () => {
    const owner = new Int8Array(100).fill(-1);
    const field = new Float32Array(100);
    ownerField(owner, 10, 10, 0, field, new Float32Array(100));
    expect(contours(field, 10, 10, 8, 0.5)).toEqual([]);
  });
});

describe('TerritoryView', () => {
  it('omits empty territory cells and preserves distant indices when owners span the map', () => {
    const map = flatMap(800);
    // Two opposite corners per player. Both bounding boxes span the entire height grid.
    const a = new Float32Array(100 * 100);
    const b = new Float32Array(100 * 100);
    a[0] = a[9999] = b[99] = b[9900] = 1;
    const fields = new Map([[0, a]]);
    const fill = () => buildFill(map, fields, 100, 100, 8, () => new THREE.Color());
    const one = fill();
    const first = one.getIndex()!;
    expect(first.array).toBeInstanceOf(Uint16Array);
    expect(first.count).toBeGreaterThan(0);
    expect(first.count).toBeLessThan(200);
    fields.set(1, b);
    const both = fill();
    const second = both.getIndex()!;
    expect(second.array).toBeInstanceOf(Uint32Array);
    expect(second.count).toBe(first.count * 2);
    expect(second.getX(second.count - 1)).toBeGreaterThan(65535);
    one.dispose();
    both.dispose();
  });

  it('rebuilds borders when the territory version changes and fades in strategic zoom', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 1 });
    const scene = new THREE.Scene();
    const view = new TerritoryView(scene, world);
    expect(view.borderVertexCount).toBe(0);
    const builds = view.rebuilds;
    disc(world, 0, 100, 100, 70);
    disc(world, 1, 210, 120, 70);
    view.update(1 / 60, 0);
    expect(view.rebuilds).toBe(builds + 1);
    expect(view.borderVertexCount).toBeGreaterThan(100);
    // Same version: no rebuild.
    view.update(1 / 60, 0);
    expect(view.rebuilds).toBe(builds + 1);
    const fill = scene.getObjectByName('territory-fill') as THREE.Mesh;
    const prepared: THREE.Object3D[] = [];
    view.prepareZoom(object => prepared.push(object));
    expect(prepared).toContain(fill);
    expect(prepared).toContain(scene.getObjectByName('deposit-marks'));
    const geometry = fill.geometry;
    expect(geometry.getAttribute('position').count).toBeGreaterThan(0);
    expect(fill.visible).toBe(false);
    view.update(1 / 60, 1);
    expect(fill.visible).toBe(true);
    expect(fill.geometry).toBe(geometry);
    const ribbons = scene.getObjectByName('territory-borders') as THREE.Mesh;
    const pos = ribbons.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getY(i))).toBe(true);
    view.dispose();
    expect(scene.getObjectByName('territory')).toBeUndefined();
  });

  it('builds deposits and shows oil derricks from the Industrial age', () => {
    const map = flatMap(400);
    map.deposits.push(
      { id: 1, kind: 'stone', x: 100, z: 100, radius: 8 },
      { id: 2, kind: 'metal', x: 200, z: 100, radius: 7 },
      { id: 3, kind: 'oil', x: 300, z: 300, radius: 6 },
    );
    const world = new World(map, { players: PLAYERS, seed: 1 });
    const scene = new THREE.Scene();
    const view = new TerritoryView(scene, world);
    const rocks = scene.getObjectByName('deposits') as THREE.Mesh;
    expect(rocks.geometry.getAttribute('position').count).toBeGreaterThan(100);
    expect(scene.getObjectByName('deposit-glints')).toBeDefined();
    if (LAST_AGE >= 6) {
      expect(scene.getObjectByName('oil-pools')).toBeDefined();
      const derricks = scene.getObjectByName('oil-derricks')!;
      view.update(1 / 60, 0);
      expect(derricks.visible).toBe(false);
      world.player(0).age = 6;
      view.update(1 / 60, 0);
      expect(derricks.visible).toBe(true);
    } else {
      // Oil is post-MVP (the last age is Enlightenment): no pool or derrick geometry is built.
      const pools = scene.getObjectByName('oil-pools') as THREE.Mesh | undefined;
      expect(pools === undefined || (pools.geometry.getAttribute('position')?.count ?? 0) === 0).toBe(true);
      view.update(1 / 60, 0);
    }
    // Rocks stay near their deposits.
    const p = rocks.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const near = Math.min(Math.hypot(x - 100, z - 100), Math.hypot(x - 200, z - 100));
      expect(near).toBeLessThan(12);
    }
    view.dispose();
  });

  it('draws the territory of the neutral side in the neutral grey', () => {
    const players = [...PLAYERS, { id: 2, name: 'Neutral', nation: 'england' as const, color: 0xff00ff, isHuman: false, neutral: true }];
    const world = new World(flatMap(400), { players, seed: 1 });
    const scene = new THREE.Scene();
    const view = new TerritoryView(scene, world);
    disc(world, 2, 200, 200, 60);
    view.update(1 / 60, 0);
    const ribbons = scene.getObjectByName('territory-borders') as THREE.Mesh;
    const col = ribbons.geometry.getAttribute('aColor');
    expect(col.count).toBeGreaterThan(50);
    const grey = new THREE.Color().setHex(NEUTRAL_COLOR);
    for (let i = 0; i < col.count; i += 17) {
      expect(col.getX(i)).toBeCloseTo(grey.r, 4);
      expect(col.getY(i)).toBeCloseTo(grey.g, 4);
      expect(col.getZ(i)).toBeCloseTo(grey.b, 4);
    }
    view.dispose();
  });

  it('builds gold deposits as golden rocks with gold glints', () => {
    const map = flatMap(400);
    map.deposits.push({ id: 5, kind: 'gold', x: 200, z: 200, radius: 9 });
    const world = new World(map, { players: PLAYERS, seed: 1 });
    const scene = new THREE.Scene();
    const view = new TerritoryView(scene, world);
    const rocks = scene.getObjectByName('deposits') as THREE.Mesh;
    const col = rocks.geometry.getAttribute('color');
    let warm = 0;
    for (let i = 0; i < col.count; i++) if (col.getX(i) > col.getZ(i) * 1.4) warm++;
    expect(warm / col.count).toBeGreaterThan(0.9);
    const glints = scene.getObjectByName('deposit-glints') as THREE.Mesh;
    const tint = glints.geometry.getAttribute('aTint');
    expect(tint.count).toBeGreaterThan(30);
    expect(tint.getZ(0)).toBeLessThan(tint.getX(0) * 0.6);
    view.dispose();
  });

  it('deposits share the ground fog of war: the rocks are patched and the glints read the fog texture', () => {
    const map = flatMap(400);
    map.deposits.push({ id: 6, kind: 'gold', x: 200, z: 200, radius: 9 });
    map.deposits.push({ id: 7, kind: 'stone', x: 120, z: 260, radius: 8 });
    const world = new World(map, { players: PLAYERS, seed: 1 });
    const scene = new THREE.Scene();
    const view = new TerritoryView(scene, world);
    const ground = groundUniformsFor(scene);
    const rocks = scene.getObjectByName('deposits') as THREE.Mesh;
    const mat = rocks.material as THREE.Material;
    expect(mat.customProgramCacheKey()).toContain('row-ground');
    // The patch adds the fog uniforms to the compiled shader.
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <project_vertex>', fragmentShader: '#include <tonemapping_fragment>' };
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(shader.uniforms.uFogTex).toBe(ground.uFogTex);
    const glints = scene.getObjectByName('deposit-glints') as THREE.Mesh;
    const gm = glints.material as THREE.ShaderMaterial;
    expect(gm.uniforms.uFogTex).toBe(ground.uFogTex);
    expect(gm.uniforms.uFogOn).toBe(ground.uFogOn);
    expect(gm.vertexShader).toContain('uFogTex');
    const beds = scene.getObjectByName('deposit-beds') as THREE.Mesh;
    expect((beds.material as THREE.Material).customProgramCacheKey()).toContain('row-ground');
    view.dispose();
  });
});
