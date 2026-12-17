import { describe, expect, it } from 'vitest';
import { districtName } from '../../src/data/districts';
import { Layer } from '../../src/render/buildings/kit/Mesher';
import { EXPANSION_IDS, nationKit } from '../../src/data/nations';
import {
  buildModel, buildSiteModel, hasDistrictModel, KEY_COUNT, TYPE_IDS, variantKey,
} from '../../src/render/buildings/models';

describe('Regional building kits', () => {
  it('keeps each new building separate from the base cache, with finite geometry and scaffolds', () => {
    const keys = new Set<number>();
    for (const n of EXPANSION_IDS) for (const t of TYPE_IDS) {
      const regional = hasDistrictModel(n,t);
      if (districtName(n,t) || t === 'town_hall' || t === 'house') {
        expect(regional, n + ' ' + t).toBe(true);
      }
      if (!regional) continue;
      const m = buildModel(t,n,2);
      const site = buildSiteModel(t,n,2);
      expect(m.key).toBeLessThan(KEY_COUNT);
      expect(m.key).not.toBe(variantKey(t,nationKit(n),2));
      expect(keys.has(m.key)).toBe(false);
      keys.add(m.key);
      const info = m.geometry.getAttribute('bInfo').array;
      expect(info.every(Number.isFinite), n + ' ' + t).toBe(true);
      expect(info.some((v,i) => i % 3 === 2 && v !== 0), n + ' ' + t + ' motion').toBe(true);
      for (const piece of [m,site]) {
        expect(piece.geometry.getAttribute('position').array.every(Number.isFinite), n + ' ' + t).toBe(true);
        expect(piece.geometry.getAttribute('normal').array.every(Number.isFinite)).toBe(true);
        expect(piece.triangles).toBeGreaterThan(40);
        piece.geometry.dispose();
      }
    }
  });

  it('mounts the moving rings on the spindle, even after a floor upgrade', () => {
    for (const n of ['kievan_rus', 'byzantines', 'mongols'] as const) {
      const m = buildModel('university', n, 3, n === 'byzantines' ? 2 : -1);
      const info = m.geometry.getAttribute('bInfo');
      const pos = m.geometry.getAttribute('position');
      const pivots = new Set<number>();
      for (let i = 0; i < info.count; i++) {
        if (info.getY(i) !== Layer.Rotor) continue;
        pivots.add(Math.round((pos.getZ(i) - info.getZ(i)) * 1000));
      }
      expect(pivots.size).toBe(1);
      expect(m.fit).toBe(1);
      m.geometry.dispose();
    }
  });

  it('keeps all Cityfort levels inside the city block, including the ornate versions', () => {
    for (let variant = 0; variant < 10; variant++) {
      const m = buildModel('town_hall', 'kievan_rus', 3, variant);
      expect(m.fit).toBe(1);
      expect(m.triangles).toBeLessThan(8000);
      expect(m.geometry.getAttribute('bInfo').array.some((v, i) => i % 3 === 1 && v === Layer.Flame)).toBe(true);
      m.geometry.dispose();
    }
  });
  it('keeps the pasture grass states and great tent sizes independent', () => {
    expect(new Set([0,1,2].map(i=>variantKey('farm','mongols',1,i))).size).toBe(3);
    expect(new Set([0,1,2,3,4].map(i=>variantKey('town_hall','mongols',1,i))).size).toBe(5);
  });
});
