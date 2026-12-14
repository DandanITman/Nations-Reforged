// Leaf-card trees of play-test round 10 (src/render/world/trees.ts, foliage.ts): indexed crowns with atlas
// uvs inside their cells, crown normals pointing out, wind sway only up in the crown, a vertex budget per
// tree, and an atlas whose cells never overlap.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ATLAS_SIZE, CELLS, FOLIAGE_FILES } from '../../src/render/world/foliage';
import { buildTrees, makeTreeMaterial } from '../../src/render/world/trees';
import { flatMap } from '../sim/helpers';

function forest(n: number): ReturnType<typeof flatMap> {
  const map = flatMap(400);
  map.kind = 'mountainPasses';
  for (let k = 0; k < n; k++) map.trees.push({ x: 20 + (k % 40) * 9, z: 20 + Math.floor(k / 40) * 9, scale: 1, kind: k % 2 === 0 ? 0 : 1, rot: k });
  return map;
}

/** Most vertices any one tree (trunk plus crown) may have. */
const TREE_VERTEX_BUDGET = 400;

describe('leaf card trees', () => {
  it('keeps every crown indexed, within the vertex budget, with uvs, sway and leaf marks', () => {
    const t = buildTrees(forest(400), new THREE.MeshLambertMaterial());
    const trunkVerts = t.trunks!.geometry.getAttribute('position').count;
    const names = new Set<string>();
    for (const mesh of t.meshes) {
      if (mesh === t.blobs) continue;
      const g = mesh.geometry;
      names.add(mesh.name.replace(/-\d+$/, ''));
      expect(g.index, mesh.name).not.toBeNull();
      for (const a of ['uv', 'aLeaf', 'aSway', 'normal', 'color']) expect(g.getAttribute(a), `${mesh.name} ${a}`).toBeDefined();
      if (mesh !== t.trunks) expect(g.getAttribute('position').count + trunkVerts, mesh.name).toBeLessThan(TREE_VERTEX_BUDGET);
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) {
        expect(uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1).toBe(true);
      }
      // Every tree mesh casts its shadow through the wind and cut-out depth material.
      expect(mesh.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    }
    expect(names).toEqual(new Set(['tree-trunks', 'conifer', 'broadleaf', 'deadtree']));
    // The trunk never sways; the crown top does.
    expect(Math.max(...Array.from(t.trunks!.geometry.getAttribute('aSway').array))).toBe(0);
    const broad = t.meshes.find((m) => m.name.startsWith('broadleaf'))!;
    expect(Math.max(...Array.from(broad.geometry.getAttribute('aSway').array))).toBeGreaterThan(0.1);
  });

  it('points leaf normals out of the crown so it shades as one body', () => {
    const t = buildTrees(forest(60), new THREE.MeshLambertMaterial());
    const broad = t.meshes.find((m) => m.name.startsWith('broadleaf'))!.geometry;
    const pos = broad.getAttribute('position');
    const nor = broad.getAttribute('normal');
    const leaf = broad.getAttribute('aLeaf');
    // The crown centre: the middle of the leaf vertices.
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) if (leaf.getX(i) === 1) box.expandByPoint(p.fromBufferAttribute(pos, i));
    const c = box.getCenter(new THREE.Vector3());
    let out = 0;
    let n = 0;
    const d = new THREE.Vector3();
    const nn = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      if (leaf.getX(i) !== 1) continue;
      d.fromBufferAttribute(pos, i).sub(c);
      if (d.length() < 0.8) continue;
      n++;
      if (nn.fromBufferAttribute(nor, i).dot(d.normalize()) > 0.2) out++;
    }
    expect(out / n).toBeGreaterThan(0.95);
  });

  it('lays the atlas cells inside the texture without overlaps, and names a cell for every file', () => {
    const cells = Object.values(CELLS);
    for (const a of cells) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= ATLAS_SIZE && a.y + a.h <= ATLAS_SIZE).toBe(true);
      for (const b of cells) {
        if (a === b) continue;
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }
    }
    for (const key of Object.values(FOLIAGE_FILES)) expect(CELLS[key]).toBeDefined();
  });

  it('builds the material without a browser (no atlas) and with alpha test, both sides', () => {
    const m = makeTreeMaterial({ value: 0 });
    expect(m.map).toBeNull();
    expect(m.alphaTest).toBeGreaterThan(0);
    expect(m.side).toBe(THREE.DoubleSide);
  });

  it('keeps a forest under 300 vertices per tree on average', () => {
    const t = buildTrees(forest(800), new THREE.MeshLambertMaterial());
    let total = 0;
    for (const m of t.meshes) if (m !== t.blobs) total += m.geometry.getAttribute('position').count * m.count;
    // About 243 today (trunk 16, crowns 116 to 266).
    expect(total / 800).toBeLessThan(300);
  });
});
