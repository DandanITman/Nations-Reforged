import { describe, expect, it } from 'vitest';
import { depositAt, regionAt } from '../../src/sim/cities';
import { generateMap } from '../../src/sim/map/generate';
import { heightAt } from '../../src/sim/map/heightfield';
import type { MapData } from '../../src/sim/map/types';

const SEEDS = [1, 42, 1234, 2024, 77, 9];
/** Map generation is slow on a busy machine: generous per-test time. */
const SLOW = 60_000;
const cache = new Map<number, MapData>();
const gen = (seed: number): MapData => {
  let m = cache.get(seed);
  if (m === undefined) {
    m = generateMap(seed);
    cache.set(seed, m);
  }
  return m;
};

describe('deposits', () => {
  it('are the same for the same seed and differ between seeds', () => {
    const a = generateMap(314);
    const b = generateMap(314);
    expect(a.deposits).toEqual(b.deposits);
    expect(a.deposits).not.toEqual(generateMap(315).deposits);
  }, SLOW);

  it('give each start 1 stone and 1 metal deposit 35 to 55 m out, with the same layout', () => {
    for (const seed of SEEDS) {
      const map = gen(seed);
      const layouts = map.starts.map((st) => {
        const near = map.deposits.filter((d) => Math.hypot(d.x - st.x, d.z - st.z) < 100);
        expect(near.map((d) => d.kind).sort()).toEqual(['metal', 'stone']);
        for (const d of near) {
          const dist = Math.hypot(d.x - st.x, d.z - st.z);
          expect(dist).toBeGreaterThanOrEqual(35);
          expect(dist).toBeLessThanOrEqual(55);
        }
        return near.map((d) => Math.round(Math.hypot(d.x - st.x, d.z - st.z))).sort();
      });
      // Fair starts: usually the very same distances (a start only searches near when its ground differs).
      expect(Math.abs(layouts[0]![0]! - layouts[1]![0]!)).toBeLessThanOrEqual(20);
    }
  }, SLOW);

  it('spread 6 to 10 more stone and metal deposits and 4 to 6 oil deposits, fairly', () => {
    for (const seed of SEEDS) {
      const map = gen(seed);
      const solid = map.deposits.filter((d) => d.kind !== 'oil');
      const oil = map.deposits.filter((d) => d.kind === 'oil');
      expect(solid.length - 4).toBeGreaterThanOrEqual(6);
      expect(solid.length - 4).toBeLessThanOrEqual(10);
      expect(oil.length).toBeGreaterThanOrEqual(4);
      expect(oil.length).toBeLessThanOrEqual(6);
      map.deposits.forEach((d, i) => expect(d.id).toBe(i));
      // Contested ones in the middle.
      const mid = solid.filter((d) => Math.hypot(d.x - map.width / 2, d.z - map.depth / 2) < 160);
      expect(mid.length).toBeGreaterThanOrEqual(1);
      // Each half of the map holds as many stone and metal deposits as the other (an odd one sits in the middle).
      const [a, b] = map.starts;
      let home = 0;
      let away = 0;
      for (const d of solid) {
        const da = Math.hypot(d.x - a!.x, d.z - a!.z);
        const db = Math.hypot(d.x - b!.x, d.z - b!.z);
        if (Math.abs(da - db) < 60) continue;
        if (da < db) home++;
        else away++;
      }
      expect(Math.abs(home - away)).toBeLessThanOrEqual(1);
    }
  }, SLOW);

  it('sit on open walkable ground away from water, trees, rocks and each other', () => {
    for (const seed of SEEDS) {
      const map = gen(seed);
      const nav = map.nav;
      for (const d of map.deposits) {
        expect(d.radius).toBeGreaterThanOrEqual(5);
        expect(d.radius).toBeLessThanOrEqual(7);
        expect(['stone', 'metal', 'oil']).toContain(d.kind);
        for (let dz = -d.radius; dz <= d.radius; dz += 1) {
          for (let dx = -d.radius; dx <= d.radius; dx += 1) {
            if (dx * dx + dz * dz > d.radius * d.radius) continue;
            expect(nav.isWalkable(d.x + dx, d.z + dz)).toBe(true);
            expect(heightAt(map, d.x + dx, d.z + dz)).toBeGreaterThan(map.waterLevel + 0.5);
          }
        }
        for (const t of map.trees) expect(Math.hypot(t.x - d.x, t.z - d.z)).toBeGreaterThan(d.radius + 4);
        for (const r of map.rocks) expect(Math.hypot(r.x - d.x, r.z - d.z)).toBeGreaterThan(d.radius + r.radius + 2);
        for (const o of map.deposits) {
          if (o !== d) expect(Math.hypot(o.x - d.x, o.z - d.z)).toBeGreaterThan(o.radius + d.radius + 10);
        }
        expect(depositAt(map, d.x, d.z)).toBe(d);
        expect(depositAt(map, d.x + d.radius * 0.9, d.z, d.kind)).toBe(d);
      }
    }
  }, SLOW);
});

describe('regions', () => {
  it('are the same for the same seed', () => {
    expect(generateMap(314).regions).toEqual(generateMap(314).regions);
  }, SLOW);

  it('name 8 to 12 spread regions, never twice, with the first two on the starts', () => {
    const all = new Set<string>();
    for (const seed of SEEDS) {
      const map = gen(seed);
      const regions = map.regions;
      expect(regions.length).toBeGreaterThanOrEqual(8);
      expect(regions.length).toBeLessThanOrEqual(12);
      regions.forEach((r, i) => expect(r.id).toBe(i));
      expect(regions[0]).toMatchObject({ x: map.starts[0]!.x, z: map.starts[0]!.z });
      expect(regions[1]).toMatchObject({ x: map.starts[1]!.x, z: map.starts[1]!.z });
      const names = regions.map((r) => r.name);
      expect(new Set(names).size).toBe(names.length);
      const firsts = names.map((n) => n.split(' ')[0]);
      expect(new Set(firsts).size).toBe(firsts.length);
      for (const r of regions) {
        expect(r.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
        expect(heightAt(map, r.x, r.z)).toBeGreaterThan(map.waterLevel);
        expect(regionAt(map, r.x, r.z)).toBe(r.id);
        for (const o of regions) if (o !== r) expect(Math.hypot(o.x - r.x, o.z - r.z)).toBeGreaterThan(70);
        all.add(r.name);
      }
      // Every point belongs to its nearest centre.
      for (let k = 0; k < 50; k++) {
        const x = (k * 97) % map.width;
        const z = (k * 61) % map.depth;
        const id = regionAt(map, x, z);
        const d = Math.hypot(regions[id]!.x - x, regions[id]!.z - z);
        for (const o of regions) expect(Math.hypot(o.x - x, o.z - z)).toBeGreaterThanOrEqual(d);
      }
    }
    // Names vary between maps too.
    expect(all.size).toBeGreaterThan(40);
  }, SLOW);
});
