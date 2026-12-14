// Late-game perf probe (play-test round 10, perf): the whole World.step on a large map with four AI
// players, twelve cities full of families, four battles of about 200 men each, tower fire arrows and
// burning men, a siege and the AI thinking (tests/sim/lateGame.ts). PERF-gated: it prints the tick time
// (mean, p95, worst) and the World.timings split, and asserts only loose ceilings. A short version
// (no timing) runs by default so the scene keeps building.

import { describe, expect, it } from 'vitest';
import { burningMen } from '../../src/sim/combat/burning';
import { townsfolkOf } from '../../src/sim/economy/townsfolk';
import { buyFireArrows, lateGame } from './lateGame';

const PERF = process.env.PERF !== undefined && process.env.PERF !== '';

const stats = (xs: number[]): { mean: number; p95: number; max: number } => {
  const sorted = [...xs].sort((a, b) => a - b);
  return {
    mean: xs.reduce((s, v) => s + v, 0) / Math.max(1, xs.length),
    p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
  };
};
const fmt = (s: { mean: number; p95: number; max: number }): string => `mean ${s.mean.toFixed(2)}, p95 ${s.p95.toFixed(2)}, max ${s.max.toFixed(2)} ms`;

describe('late game perf', () => {
  it('builds the heavy scene and steps it', () => {
    const g = lateGame(7);
    expect(g.cities.length).toBeGreaterThanOrEqual(8);
    expect(g.houses).toBeGreaterThanOrEqual(80);
    expect(g.soldiers).toBeGreaterThanOrEqual(400);
    for (let t = 0; t < 100; t++) g.world.step();
    expect(townsfolkOf(g.world)!.length).toBeGreaterThan(150);
  });

  it.skipIf(!PERF)('World.step stays inside the budget in the heavy late game', () => {
    // Warm the JIT on one run, then time a fresh one (same seed, so the same match).
    const warm = lateGame(7);
    for (let t = 0; t < 1200; t++) {
      if (t === 440) buyFireArrows(warm.world);
      warm.world.step();
    }
    const g = lateGame(7);
    const w = g.world;
    const ticks = Number(process.env.PERF_TICKS ?? 2400);
    const total: number[] = [];
    const parts: Record<string, number[]> = {};
    let burning = 0;
    let projectiles = 0;
    let fighting = 0;
    for (let t = 0; t < ticks; t++) {
      if (t === 440) buyFireArrows(w);
      const t0 = performance.now();
      w.step();
      total.push(performance.now() - t0);
      for (const [k, v] of Object.entries(w.timings)) (parts[k] ??= []).push(v);
      burning = Math.max(burning, burningMen(w).length);
      projectiles = Math.max(projectiles, w.projectiles.length);
      if (t % 20 === 0) {
        let n = 0;
        for (const sq of w.squads) for (const so of sq.soldiers) if (so.alive && so.foe !== -1) n++;
        fighting = Math.max(fighting, n);
      }
    }
    let alive = 0;
    for (const sq of w.squads) for (const so of sq.soldiers) if (so.alive) alive++;
    const folk = townsfolkOf(w)?.length ?? 0;
    const lines = [
      `late game: ${g.cities.length} cities, ${g.houses} houses, ${folk} townsfolk, ${g.soldiers} soldiers at start (${alive} alive at the end), ${w.buildings.length} buildings, ${ticks} ticks`,
      `peaks: ${fighting} men in duels, ${projectiles} projectiles, ${burning} burning men`,
      `whole tick: ${fmt(stats(total))}`,
      ...Object.entries(parts).map(([k, v]) => `  ${k}: ${fmt(stats(v))}`),
    ];
    console.log(lines.join('\n'));
    expect(stats(total).mean).toBeLessThan(12);
  }, 600_000);
});
