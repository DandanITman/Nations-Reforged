import { describe, expect, it } from 'vitest';
import { FARMS_PER_LEVEL } from '../../src/data/buildings';
import { MAP_SIDE } from '../../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { fieldRise, layoutFields, layoutSeed, type FieldPick } from '../../src/sim/cities/fieldLayout';
import { generateMap } from '../../src/sim/map/generate';
import { predictFields } from '../../src/sim/map/rareFarms';
import { World } from '../../src/sim/World';
import { flatMap } from './helpers';

const WANT = FARMS_PER_LEVEL[FARMS_PER_LEVEL.length - 1]!;
const flat = (): boolean => true;
const level = (): number => 0;
const key = (p: readonly FieldPick[]): string => p.map((f) => `${f.lx},${f.lz}`).join(' ');

describe('farm field layout', () => {
  it('is the same for the same seed and differs between seeds', () => {
    const a = layoutFields(1234, WANT, [], flat, level);
    expect(a).toHaveLength(WANT);
    expect(key(layoutFields(1234, WANT, [], flat, level))).toBe(key(a));
    // Many seeds on flat ground give many patterns, not one fixed corner set.
    const seen = new Set<string>();
    for (let k = 0; k < 40; k++) seen.add(key(layoutFields(layoutSeed(7, 100 + k * 37, 300 - k * 11), WANT, [], flat, level)));
    expect(seen.size).toBeGreaterThan(10);
  });

  it('puts fields side by side in rows', () => {
    let touching = 0;
    let total = 0;
    for (let k = 0; k < 40; k++) {
      const p = layoutFields(layoutSeed(3, k * 53, k * 29), WANT, [], flat, level);
      for (const a of p) {
        total++;
        if (p.some((b) => (Math.abs(Math.abs(a.lx - b.lx) - 14) < 1e-6 && Math.abs(a.lz - b.lz) < 1e-6) || (Math.abs(Math.abs(a.lz - b.lz) - 14) < 1e-6 && Math.abs(a.lx - b.lx) < 1e-6))) touching++;
      }
    }
    expect(touching / total).toBeGreaterThan(0.8);
  });

  it('takes flatter ground first', () => {
    const seed = 99;
    const base = layoutFields(seed, WANT, [], flat, level);
    // Make the first pick's ground rough: it moves away from there.
    const first = base[0]!;
    const rough = (lx: number, lz: number): number => (Math.hypot(lx - first.lx, lz - first.lz) < 10 ? 5 : 0);
    const moved = layoutFields(seed, WANT, [], flat, rough);
    expect(moved.some((p) => Math.hypot(p.lx - first.lx, p.lz - first.lz) < 10)).toBe(false);
  });

  it('keeps fields that have farms first and lays the rest around them', () => {
    const kept: FieldPick[] = [{ lx: -40, lz: -30 }];
    const p = layoutFields(5, WANT, kept, flat, level);
    expect(p[0]).toEqual(kept[0]);
    expect(p).toHaveLength(WANT);
    for (let i = 1; i < p.length; i++) {
      const dx = Math.abs(p[i]!.lx - kept[0]!.lx);
      const dz = Math.abs(p[i]!.lz - kept[0]!.lz);
      expect(dx >= 14 - 1e-6 || dz >= 14 - 1e-6).toBe(true);
    }
  });

  it('measures the rise under a field', () => {
    const map = flatMap(200);
    expect(fieldRise(map, 100, 100, 0.3, 20, -20)).toBeCloseTo(0, 6);
    for (let i = 0; i < map.heights.length; i++) map.heights[i] = (i % map.hw) * map.heightRes * 0.1;
    // 14 m along x at 0.1 per meter.
    expect(fieldRise(map, 100, 100, 0, 20, -20)).toBeCloseTo(1.4, 4);
  });

  it('lays out the start farms in the same order the map maker foresaw', () => {
    for (const seed of [42, 1234]) {
      const map = generateMap(seed, { width: MAP_SIDE.normal, depth: MAP_SIDE.normal, kind: 'nileValley', players: 2 });
      const players: PlayerInfo[] = [0, 1].map((i) => ({ id: i, name: `P${i}`, nation: 'japan', color: 0x2f6fdb + i * 0x303030, isHuman: i === 0 }));
      players.push({ id: 2, name: 'N', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true });
      // The fields are foreseen on the bare map, before any building stands.
      const foreseen = map.starts.map((s) => predictFields(map, s.x, s.z, Math.atan2(map.width / 2 - s.x, map.depth / 2 - s.z)));
      const w = new World(map, { players, seed });
      setupSkirmish(w);
      for (let p = 0; p < 2; p++) {
        const city = w.getCity(w.player(p).capital)!;
        expect(city.farmSlots).toHaveLength(WANT);
        expect(foreseen[p]).toHaveLength(WANT);
        for (let i = 0; i < WANT; i++) {
          expect(Math.hypot(city.farmSlots[i]!.x - foreseen[p]![i]!.x, city.farmSlots[i]!.z - foreseen[p]![i]!.z)).toBeLessThan(0.01);
        }
      }
    }
  }, 60_000);
});
