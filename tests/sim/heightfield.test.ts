import { describe, expect, it } from 'vitest';
import { heightAt, normalAt, surfaceAt, terrainAt } from '../../src/sim/map/heightfield';
import { TerrainKind } from '../../src/sim/map/types';
import { flatMap } from './helpers';

describe('heightfield', () => {
  it('interpolates heights bilinearly and clamps outside the map', () => {
    const map = flatMap(16); // 5 by 5 vertices, 4 m apart
    const hw = map.hw;
    for (let iz = 0; iz < map.hd; iz++) for (let ix = 0; ix < hw; ix++) map.heights[iz * hw + ix] = ix * 2 + iz * 10;
    expect(heightAt(map, 0, 0)).toBeCloseTo(0);
    expect(heightAt(map, 4, 0)).toBeCloseTo(2);
    expect(heightAt(map, 0, 4)).toBeCloseTo(10);
    expect(heightAt(map, 2, 2)).toBeCloseTo(6);
    expect(heightAt(map, 6, 10)).toBeCloseTo(3 + 25);
    // Corner and edge clamping.
    expect(heightAt(map, -50, -50)).toBeCloseTo(0);
    expect(heightAt(map, 100, 100)).toBeCloseTo(8 + 40);
    expect(heightAt(map, 16, 16)).toBeCloseTo(8 + 40);
    expect(heightAt(map, 100, 0)).toBeCloseTo(8);
  });

  it('computes unit normals from central differences', () => {
    const map = flatMap(32);
    const n0 = normalAt(map, 10, 10);
    expect(n0[0]).toBeCloseTo(0);
    expect(n0[1]).toBeCloseTo(1);
    expect(n0[2]).toBeCloseTo(0);
    // Plane rising 0.5 m per meter along +x.
    for (let iz = 0; iz < map.hd; iz++) for (let ix = 0; ix < map.hw; ix++) map.heights[iz * map.hw + ix] = ix * 4 * 0.5;
    const n = normalAt(map, 12, 12);
    const l = Math.hypot(0.5, 1);
    expect(n[0]).toBeCloseTo(-0.5 / l);
    expect(n[1]).toBeCloseTo(1 / l);
    expect(n[2]).toBeCloseTo(0);
  });

  it('reads the nearest vertex kind', () => {
    const map = flatMap(16);
    map.kinds[1 * map.hw + 2] = TerrainKind.Forest;
    expect(terrainAt(map, 8, 4)).toBe(TerrainKind.Forest);
    expect(terrainAt(map, 9.9, 5.9)).toBe(TerrainKind.Forest);
    expect(terrainAt(map, 10.1, 4)).toBe(TerrainKind.Grass);
    expect(terrainAt(map, -20, 500)).toBe(TerrainKind.Grass);
  });

  it('returns the bridge deck on a bridge and the ground elsewhere', () => {
    const map = flatMap(64);
    map.heights.fill(1);
    map.bridges.push({ x1: 10, z1: 30, x2: 50, z2: 30, width: 6, deckY: 2.5 });
    expect(surfaceAt(map, 30, 30)).toBe(2.5);
    expect(surfaceAt(map, 30, 32.9)).toBe(2.5);
    expect(surfaceAt(map, 30, 33.1)).toBe(1);
    expect(surfaceAt(map, 9, 30)).toBe(1);
    expect(surfaceAt(map, 51, 30)).toBe(1);
    expect(heightAt(map, 30, 30)).toBe(1);
    // A diagonal deck.
    map.bridges[0] = { x1: 10, z1: 10, x2: 40, z2: 40, width: 4, deckY: 3 };
    expect(surfaceAt(map, 25, 25)).toBe(3);
    expect(surfaceAt(map, 26, 24)).toBe(3);
    expect(surfaceAt(map, 28, 22)).toBe(1);
  });
});
