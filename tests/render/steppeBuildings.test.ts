import { describe, expect, it } from 'vitest';
import { EXPANSION_IDS, nationKit } from '../../src/data/nations';
import {
  buildModel, buildSiteModel, hasDistrictModel, KEY_COUNT, TYPE_IDS, variantKey,
} from '../../src/render/buildings/models';

describe('Regional building kits', () => {
  it('keeps each new building separate from the base cache, with finite geometry and scaffolds', () => {
    const keys = new Set<number>();
    for (const n of EXPANSION_IDS) for (const t of TYPE_IDS) {
      if (!hasDistrictModel(n,t)) continue;
      const m = buildModel(t,n,2);
      const site = buildSiteModel(t,n,2);
      expect(m.key).toBeLessThan(KEY_COUNT);
      expect(m.key).not.toBe(variantKey(t,nationKit(n),2));
      expect(keys.has(m.key)).toBe(false);
      keys.add(m.key);
      for (const piece of [m,site]) {
        expect(piece.geometry.getAttribute('position').array.every(Number.isFinite), n + ' ' + t).toBe(true);
        expect(piece.geometry.getAttribute('normal').array.every(Number.isFinite)).toBe(true);
        expect(piece.triangles).toBeGreaterThan(40);
        piece.geometry.dispose();
      }
    }
    expect(keys.size).toBeGreaterThanOrEqual(7);
  });
  it('keeps the pasture grass states and great tent sizes independent', () => {
    expect(new Set([0,1,2].map(i=>variantKey('farm','mongols',1,i))).size).toBe(3);
    expect(new Set([0,1,2,3,4].map(i=>variantKey('town_hall','mongols',1,i))).size).toBe(5);
  });
});
