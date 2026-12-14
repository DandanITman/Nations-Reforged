// Landscape look of feedback round 8 (src/render/world): biome palettes for every map, AOE4-like trees
// (leaf clumps take the instance colour, branches keep bark, a contact shadow per tree), and the terrain's
// second ground attribute (rock, leaf litter, dry grass).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAP_KINDS } from '../../src/data/maps';
import { BIOMES, biomeOf } from '../../src/render/world/palette';
import { dryGrassAt, TerrainBuilder } from '../../src/render/world/terrainGeometry';
import { buildTrees } from '../../src/render/world/trees';
import { TerrainKind } from '../../src/sim/map/types';
import { flatMap } from '../sim/helpers';

function grove(kind: (typeof MAP_KINDS)[number]): ReturnType<typeof flatMap> {
  const map = flatMap(200);
  map.kind = kind;
  for (let k = 0; k < 80; k++) map.trees.push({ x: 30 + (k % 10) * 7, z: 30 + Math.floor(k / 10) * 7, scale: 1, kind: k % 3 === 0 ? 0 : 1, rot: k });
  return map;
}

describe('landscape', () => {
  it('has a biome for every map, with leaves, conifers and shares in range', () => {
    for (const kind of MAP_KINDS) {
      const b = BIOMES[kind];
      expect(b, kind).toBeDefined();
      expect(b.leaves.length).toBeGreaterThan(2);
      expect(b.conifers.length).toBeGreaterThan(0);
      for (const v of [b.keepPines, b.dead, b.dry]) expect(v >= 0 && v <= 1).toBe(true);
    }
    expect(biomeOf('nope')).toBe(BIOMES.openPlains);
  });

  it('builds every tree a crown, a trunk and a contact shadow; crowns mark leaves and bark', () => {
    const t = buildTrees(grove('openPlains'), new THREE.MeshLambertMaterial());
    const n = 80;
    expect(t.trunks!.count).toBe(n);
    expect(t.blobs!.count).toBe(n);
    expect(t.blobBase.length).toBe(n * 16);
    for (let i = 0; i < n; i++) expect(t.crown[i]).toBeDefined();
    let sum = 0;
    for (const mesh of new Set(t.crown)) {
      sum += mesh.count;
      expect(mesh.geometry.getAttribute('aLeaf')).toBeDefined();
      expect(mesh.instanceColor).not.toBeNull();
    }
    expect(sum).toBe(n);
    // Deciduous crowns have leaf clumps and bark branches.
    const broad = t.meshes.find((m) => m.name.startsWith('broadleaf'))!;
    const leaf = broad.geometry.getAttribute('aLeaf').array;
    expect(Array.from(leaf).some((v) => v === 1)).toBe(true);
    expect(Array.from(leaf).some((v) => v === 0)).toBe(true);
    // The contact shadow lies at its tree.
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    t.blobs!.getMatrixAt(5, m);
    p.setFromMatrixPosition(m);
    expect(Math.hypot(p.x - 30 - 5 * 7, p.z - 30)).toBeLessThan(1e-3);
  });

  it('draws the same trees every time and autumn colours on temperate maps only', () => {
    const a = buildTrees(grove('rollingHills'), new THREE.MeshLambertMaterial());
    const b = buildTrees(grove('rollingHills'), new THREE.MeshLambertMaterial());
    expect(a.meshes.map((m) => m.name)).toEqual(b.meshes.map((m) => m.name));
    const reds = (t: ReturnType<typeof buildTrees>): number => {
      let r = 0;
      const c = new THREE.Color();
      for (const mesh of t.meshes) {
        if (!mesh.name.startsWith('broadleaf')) continue;
        for (let i = 0; i < mesh.count; i++) {
          mesh.getColorAt(i, c);
          if (c.r > c.g * 1.4) r++;
        }
      }
      return r;
    };
    expect(reds(a)).toBeGreaterThan(5);
    expect(reds(buildTrees(grove('nileValley'), new THREE.MeshLambertMaterial()))).toBe(0);
  });

  it('bakes rock, leaf litter and dry grass into the terrain', () => {
    const map = grove('goldenBasin');
    for (let k = 0; k < map.hw * 3; k++) map.kinds[k] = TerrainKind.Cliff;
    const geo = new TerrainBuilder(map).build().geometry;
    const g2 = geo.getAttribute('terrGround2');
    expect(g2.count).toBe(geo.getAttribute('position').count);
    const arr = g2.array as Uint8Array;
    let rock = 0;
    let litter = 0;
    for (let v = 0; v < g2.count; v++) {
      if (arr[v * 4]! > 200) rock++;
      if (arr[v * 4 + 1]! > 100) litter++;
    }
    expect(rock).toBeGreaterThan(0);
    expect(litter).toBeGreaterThan(0);
    for (let x = 0; x < 200; x += 9) {
      const d = dryGrassAt(map, x, 100);
      expect(d >= 0 && d <= 1).toBe(true);
    }
  });
});
