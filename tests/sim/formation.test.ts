import { describe, expect, it } from 'vitest';
import { angleTo } from '../../src/core/math';
import {
  formationLayout,
  frontageOf,
  GROUP_GAP,
  planGroupMove,
  planLine,
  SPACING,
} from '../../src/sim/units/formation';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

describe('formationLayout', () => {
  it('lays out every soldier in files by ranks, front rank at lz = 0', () => {
    const slots = formationLayout(16, 8, 'tight');
    expect(slots).toHaveLength(16);
    const front = slots.filter((s) => s.z === 0);
    const second = slots.filter((s) => Math.abs(s.z + SPACING.tight.rank) < 1e-9);
    expect(front).toHaveLength(8);
    expect(second).toHaveLength(8);
    // Left to right inside a rank, file spacing apart.
    for (let i = 1; i < 8; i++) expect(slots[i]!.x - slots[i - 1]!.x).toBeCloseTo(SPACING.tight.file);
  });

  it('centres every rank, including a short last rank', () => {
    const slots = formationLayout(12, 8, 'tight');
    const ranks = new Map<number, number[]>();
    for (const s of slots) ranks.set(s.z, [...(ranks.get(s.z) ?? []), s.x]);
    expect(ranks.size).toBe(2);
    expect(ranks.get(0)).toHaveLength(8);
    for (const xs of ranks.values()) {
      expect(xs.reduce((a, b) => a + b, 0) / xs.length).toBeCloseTo(0);
    }
    const last = [...ranks.entries()].find(([z]) => z < 0)![1];
    expect(last).toHaveLength(4);
    expect(Math.min(...last)).toBeCloseTo(-1.5 * SPACING.tight.file);
  });

  it('uses loose spacing and reports frontage', () => {
    const slots = formationLayout(12, 6, 'loose');
    expect(slots[1]!.x - slots[0]!.x).toBeCloseTo(SPACING.loose.file);
    expect(slots[6]!.z).toBeCloseTo(-SPACING.loose.rank);
    expect(frontageOf(8, 'tight')).toBeCloseTo(7 * 1.1);
    expect(frontageOf(6, 'loose')).toBeCloseTo(5 * 2.2);
    expect(frontageOf(1, 'tight')).toBe(0);
  });
});

// Two or more military squads now take the army formation (play-test round 4, groupMarch.test.ts);
// the side by side line is planLine, used for civil units and single squads.
describe('planLine', () => {
  const setup = (): World => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    world.spawnSquad(0, 'jp_yari_ashigaru', { x: 80, z: 100 }, 0); // 16 soldiers, 8 files
    world.spawnSquad(0, 'jp_sohei', { x: 100, z: 100 }, 0); // 12 soldiers, 6 files
    world.spawnSquad(0, 'jp_bushi_archer', { x: 120, z: 100 }, 0); // 12 soldiers, 6 files
    return world;
  };

  it('faces from the group centroid to the target when facing is null', () => {
    const world = setup();
    const target = { x: 160, z: 160 };
    const plan = planLine(world.squads, target, null, null);
    const expected = angleTo({ x: 100, z: 100 }, target);
    for (const p of plan) expect(p.facing).toBeCloseTo(expected);
  });

  it('keeps files, puts squads side by side 3 m apart and centres the line on the target', () => {
    const world = setup();
    const target = { x: 100, z: 160 };
    const plan = planLine(world.squads, target, 0, null);
    for (const p of plan) expect(p.files).toBe(world.getSquad(p.squadId)!.files);
    // Facing 0 looks along +z, so the right vector is (cos 0, -sin 0) = (1, 0).
    const xs = plan.map((p) => p.target.x);
    for (const p of plan) expect(p.target.z).toBeCloseTo(160);
    // Squads sorted left to right along +x.
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    // Edges: each squad spans its frontage around its target.
    const edges = plan.map((p) => {
      const half = frontageOf(p.files, 'tight') / 2;
      return [p.target.x - half, p.target.x + half] as const;
    });
    for (let i = 1; i < edges.length; i++) expect(edges[i]![0] - edges[i - 1]![1]).toBeCloseTo(GROUP_GAP);
    expect((edges[0]![0] + edges[edges.length - 1]![1]) / 2).toBeCloseTo(100);
  });

  it('orders squads left to right by where they stand now', () => {
    const world = setup();
    // Facing pi looks along -z, so its right vector is (-1, 0): the leftmost squad is the one with the largest x.
    const plan = planLine(world.squads, { x: 100, z: 40 }, Math.PI, null);
    const ids = plan.map((p) => p.squadId);
    expect(ids).toEqual([3, 2, 1]);
    // Left to right along the right vector (-1, 0) means decreasing x.
    expect(plan[0]!.target.x).toBeGreaterThan(plan[2]!.target.x);
  });

  it('splits a given frontage by soldier count and derives files from it', () => {
    const world = setup();
    const frontage = 40;
    const plan = planLine(world.squads, { x: 100, z: 160 }, 0, frontage);
    const avail = frontage - GROUP_GAP * 2;
    const total = 16 + 12 + 12;
    for (const p of plan) {
      const sq = world.getSquad(p.squadId)!;
      const n = sq.soldiers.length;
      const width = (avail * n) / total;
      const files = Math.min(n, Math.max(2, Math.round(width / SPACING.tight.file) + 1));
      expect(p.files).toBe(files);
    }
    // Narrow frontage clamps to 2 files.
    const narrow = planLine(world.squads, { x: 100, z: 160 }, 0, 2);
    for (const p of narrow) expect(p.files).toBe(2);
    // Wide frontage clamps to the soldier count.
    const wide = planLine(world.squads, { x: 100, z: 160 }, 0, 500);
    for (const p of wide) expect(p.files).toBe(world.getSquad(p.squadId)!.soldiers.length);
  });

  it('returns nothing for no squads', () => {
    expect(planLine([], { x: 0, z: 0 }, null, null)).toEqual([]);
    expect(planGroupMove([], { x: 0, z: 0 }, null, null)).toEqual([]);
  });
});
