import { describe, expect, it } from 'vitest';
import { generateMap, generateMapWithInfo, SHALLOW_MAX } from '../../src/sim/map/generate';
import { heightAt, surfaceAt, terrainAt } from '../../src/sim/map/heightfield';
import { TerrainKind, type MapData } from '../../src/sim/map/types';
import { floodFill } from '../../src/sim/nav/connectivity';

const SEEDS = [1, 42, 1234, 2024, 77];
const cache = new Map<number, ReturnType<typeof generateMapWithInfo>>();
const gen = (seed: number): ReturnType<typeof generateMapWithInfo> => {
  let r = cache.get(seed);
  if (r === undefined) {
    r = generateMapWithInfo(seed);
    cache.set(seed, r);
  }
  return r;
};

function navCell(map: MapData, x: number, z: number): number {
  return map.nav.speed[map.nav.index(map.nav.cellX(x), map.nav.cellZ(z))]!;
}

// Map generation is slow on a busy machine (parallel test files): generous per-test time.
describe('generateMap', { timeout: 60_000 }, () => {
  it('has the milestone 1 dimensions', () => {
    const { map } = gen(42);
    expect(map.width).toBe(600);
    expect(map.depth).toBe(600);
    expect(map.heightRes).toBe(4);
    expect(map.hw).toBe(151);
    expect(map.hd).toBe(151);
    expect(map.heights).toHaveLength(151 * 151);
    expect(map.kinds).toHaveLength(151 * 151);
    expect(map.nav.cols).toBe(300);
    expect(map.nav.rows).toBe(300);
    expect(map.nav.cell).toBe(2);
  });

  it('is deterministic: same seed, same map', () => {
    const a = generateMap(314);
    const b = generateMap(314);
    expect(a.seed).toBe(314);
    expect(Array.from(a.heights)).toEqual(Array.from(b.heights));
    expect(Array.from(a.kinds)).toEqual(Array.from(b.kinds));
    expect(Array.from(a.nav.speed)).toEqual(Array.from(b.nav.speed));
    expect(a.trees).toEqual(b.trees);
    expect(a.rocks).toEqual(b.rocks);
    expect(a.bridges).toEqual(b.bridges);
    expect(a.starts).toEqual(b.starts);
    expect(a.waterLevel).toBe(b.waterLevel);
  });

  it('differs between seeds', () => {
    const a = generateMap(314);
    const c = generateMap(315);
    expect(Array.from(a.heights)).not.toEqual(Array.from(c.heights));
    expect(a.trees).not.toEqual(c.trees);
  });

  it('puts the starts south-west and north-east, walkable and connected', () => {
    for (const seed of SEEDS) {
      const { map } = gen(seed);
      const [a, b] = map.starts;
      expect(Math.hypot(a!.x - 120, a!.z - 480)).toBeLessThan(20);
      expect(Math.hypot(b!.x - 480, b!.z - 120)).toBeLessThan(20);
      expect(a!.radius).toBeGreaterThanOrEqual(50);
      expect(map.nav.isWalkable(a!.x, a!.z)).toBe(true);
      expect(map.nav.isWalkable(b!.x, b!.z)).toBe(true);
      // Connected on the grid (4-connected fill matches A* reachability)...
      const mark = new Uint8Array(map.nav.cols * map.nav.rows);
      floodFill(map.nav, map.nav.cellX(a!.x), map.nav.cellZ(a!.z), mark);
      expect(mark[map.nav.index(map.nav.cellX(b!.x), map.nav.cellZ(b!.z))]).toBe(1);
      // ...and A* reaches the far start exactly.
      const path = map.nav.findPath(a!, b!)!;
      const end = path[path.length - 1]!;
      expect(Math.hypot(end.x - b!.x, end.z - b!.z)).toBeLessThan(1e-6);
    }
  });

  it('keeps the start areas clear, dry, flat and mostly grass or dirt', () => {
    for (const seed of SEEDS) {
      const { map } = gen(seed);
      for (const st of map.starts) {
        for (const t of map.trees) expect(Math.hypot(t.x - st.x, t.z - st.z)).toBeGreaterThan(st.radius);
        for (const r of map.rocks) expect(Math.hypot(r.x - st.x, r.z - st.z) - r.radius).toBeGreaterThan(st.radius);
        let total = 0;
        let open = 0;
        let walk = 0;
        for (let z = st.z - st.radius; z <= st.z + st.radius; z += 2) {
          for (let x = st.x - st.radius; x <= st.x + st.radius; x += 2) {
            if (Math.hypot(x - st.x, z - st.z) > st.radius) continue;
            total++;
            const k = terrainAt(map, x, z);
            expect(k).not.toBe(TerrainKind.Deep);
            expect(k).not.toBe(TerrainKind.Shallow);
            expect(k).not.toBe(TerrainKind.Cliff);
            if (k === TerrainKind.Grass || k === TerrainKind.Dirt) open++;
            if (map.nav.isWalkable(x, z)) walk++;
          }
        }
        expect(open / total).toBeGreaterThan(0.9);
        expect(walk / total).toBeGreaterThan(0.98);
      }
    }
  });

  it('blocks the river except at 3 fords, with no bridges', () => {
    for (const seed of SEEDS) {
      const { map, info } = gen(seed);
      const fords = info.crossings.filter((c) => c.kind === 'ford');
      expect(fords).toHaveLength(3);
      expect(info.crossings).toHaveLength(3);
      expect(map.bridges).toHaveLength(0);

      const { xs, zs, s, halfWidth } = info.river;
      let checked = 0;
      for (let i = 0; i < xs.length; i++) {
        const x = xs[i]!;
        const z = zs[i]!;
        if (x < 20 || z < 20 || x > 580 || z > 580) continue;
        expect(halfWidth[i]! * 2).toBeGreaterThanOrEqual(16);
        expect(halfWidth[i]! * 2).toBeLessThanOrEqual(24);
        const nearCrossing = info.crossings.some((c) => Math.abs(s[i]! - c.s) < c.halfLength + 14);
        if (nearCrossing) continue;
        // The middle half of the channel is deep water: blocked.
        const nx = -(zs[Math.min(i + 1, xs.length - 1)]! - zs[Math.max(i - 1, 0)]!);
        const nz = xs[Math.min(i + 1, xs.length - 1)]! - xs[Math.max(i - 1, 0)]!;
        const nl = Math.hypot(nx, nz);
        for (const f of [-0.5, 0, 0.5]) {
          const px = x + (nx / nl) * halfWidth[i]! * f;
          const pz = z + (nz / nl) * halfWidth[i]! * f;
          expect(navCell(map, px, pz)).toBe(0);
          expect(map.waterLevel - heightAt(map, px, pz)).toBeGreaterThan(SHALLOW_MAX);
        }
        checked++;
      }
      expect(checked).toBeGreaterThan(80);

      // Fords: shallow and walkable at half speed right across the channel.
      for (const f of fords) {
        expect(navCell(map, f.x, f.z)).toBe(128);
        expect(terrainAt(map, f.x, f.z)).toBe(TerrainKind.Shallow);
      }
    }
  });

  it('places forests and rocks in range, with trunks and rocks blocking their cells', () => {
    for (const seed of SEEDS) {
      const { map } = gen(seed);
      expect(map.trees.length).toBeGreaterThanOrEqual(300);
      expect(map.trees.length).toBeLessThanOrEqual(600);
      expect(map.rocks.length).toBeGreaterThanOrEqual(60);
      expect(map.rocks.length).toBeLessThanOrEqual(120);
      for (const t of map.trees) {
        expect(t.scale).toBeGreaterThanOrEqual(0.7);
        expect(t.scale).toBeLessThanOrEqual(1.4);
        expect([0, 1]).toContain(t.kind);
        expect(map.nav.isWalkable(t.x, t.z)).toBe(false);
        expect(heightAt(map, t.x, t.z)).toBeGreaterThan(map.waterLevel);
      }
      for (const r of map.rocks) {
        expect(r.radius).toBeGreaterThanOrEqual(0.8);
        expect(r.radius).toBeLessThanOrEqual(3);
        expect(map.nav.isWalkable(r.x, r.z)).toBe(false);
      }
      // Forest floor under trees slows to 0.75.
      let forestCells = 0;
      for (const t of map.trees) if (navCell(map, t.x + 2.2, t.z) === 191) forestCells++;
      expect(forestCells / map.trees.length).toBeGreaterThan(0.5);
    }
  });

  it('has hills, cliffs and every terrain kind', () => {
    for (const seed of SEEDS) {
      const { map } = gen(seed);
      const seen = new Set<number>(map.kinds);
      for (const k of Object.values(TerrainKind)) expect(seen.has(k)).toBe(true);
      let lo = Infinity;
      let hi = -Infinity;
      for (const h of map.heights) {
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      expect(lo).toBeLessThan(map.waterLevel);
      expect(hi).toBeGreaterThan(18);
      expect(hi).toBeLessThan(45);
    }
  });

  it('keeps every walkable cell out of deep water', () => {
    for (const seed of SEEDS) {
      const { map } = gen(seed);
      const nav = map.nav;
      for (let cz = 0; cz < nav.rows; cz++) {
        for (let cx = 0; cx < nav.cols; cx++) {
          if (!nav.cellWalkable(cx, cz)) continue;
          // A soldier may stand anywhere in a walkable cell: check its corners and centre.
          for (const [ox, oz] of [[0, 0], [2, 0], [0, 2], [2, 2], [1, 1]] as const) {
            const x = cx * nav.cell + ox;
            const z = cz * nav.cell + oz;
            const y = surfaceAt(map, x, z);
            if (map.waterLevel - y > SHALLOW_MAX + 1e-4) {
              throw new Error(`seed ${seed}: walkable cell ${cx},${cz} has ${(map.waterLevel - y).toFixed(2)} m of water`);
            }
          }
        }
      }
    }
  });

  it('blocks a 2-cell border and leaves no unreachable walkable pockets', () => {
    const { map } = gen(42);
    const nav = map.nav;
    for (let i = 0; i < nav.cols; i++) {
      for (const j of [0, 1, nav.rows - 2, nav.rows - 1]) {
        expect(nav.cellWalkable(i, j)).toBe(false);
        expect(nav.cellWalkable(j, i)).toBe(false);
      }
    }
    const mark = new Uint8Array(nav.cols * nav.rows);
    const reached = floodFill(nav, nav.cellX(map.starts[0]!.x), nav.cellZ(map.starts[0]!.z), mark);
    let walkable = 0;
    for (const s of nav.speed) if (s > 0) walkable++;
    expect(reached).toBe(walkable);
  });
});
