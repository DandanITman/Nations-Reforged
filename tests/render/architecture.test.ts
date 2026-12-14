import { describe, it, expect } from 'vitest';
import { indexBuildingFaces } from '../../src/render/buildings/finish';
import { Mesher } from '../../src/render/buildings/kit/Mesher';
import { buildModel, buildSiteModel, ModelCache } from '../../src/render/buildings/models';

describe('building batch geometry', () => {
  it('orders only overlapping faces, including turned and reverse-wound site details', () => {
    const m = new Mesher();
    m.turn(Math.PI / 4);
    const panel = (x: number, z: number, side: number) =>
      m.quad([x, 0, z], [x + 1, 0, z], [x + 1, 1, z], [x, 1, z], [0, 0, side]);
    panel(0, 0, 1);
    panel(1, 0, 1); // shared edge
    panel(0, 0.01, 1); // already separated
    panel(0.4, 0, 1); // spans both first panels
    panel(0.4, 0, -1);
    const geometry = m.buildArchitecture().geometry;
    const priority = geometry.getAttribute('bDepth');
    for (const [i, layer] of [0, 0, 0, 1, 2].entries()) {
      for (let j = 0; j < 6; j++) expect(priority.getX(i * 6 + j)).toBe(layer);
    }
    geometry.dispose();
  });

  it('shares flat seams without changing a single triangle, colour, cloth flag or normal', () => {
    const cache = new ModelCache();
    const samples = [
      buildModel('town_hall', 'japan', 3, 9), buildModel('market', 'egypt', 2),
      buildModel('house', 'england', 1), buildModel('wonder', 'rome', 4),
      buildSiteModel('farm', 'japan', 4), cache.crop('japan'), cache.crop('england'),
    ];
    let count = 0, compact = 0;
    for (const sample of samples) {
      const g = sample.geometry;
      const original = g.clone();
      indexBuildingFaces(g);
      const index = g.index;
      expect(index?.count ?? g.getAttribute('position').count).toBe(sample.triangles * 3);
      for (const name of ['position', 'color', 'normal', 'bInfo', 'bDepth']) {
        const stride = g.getAttribute(name).itemSize;
        const before = original.getAttribute(name).array;
        const after = g.getAttribute(name).array;
        for (let i = 0; i < before.length; i++) {
          const vertex = Math.floor(i / stride);
          const j = (index?.getX(vertex) ?? vertex) * stride + i % stride;
          if (before[i] !== after[j]) throw Error(sample.type + ' changed ' + name + ' at ' + i);
        }
      }
      count += original.getAttribute('position').count;
      compact += g.getAttribute('position').count;
      indexBuildingFaces(g);
      expect(g.index).toBe(index);
      original.dispose();
      g.dispose();
    }
    expect(compact).toBeLessThan(count * 0.85);
  });
});
