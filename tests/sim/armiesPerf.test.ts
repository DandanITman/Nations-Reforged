// Timing probe (docs/TECH.md section 24.2): 9 armies per player and 2 players (144 squads, about 1,700
// soldiers) on a generated 600 m map under fog of war, with every kind of order at once. The armies
// step (with generals and field works, as World times them) must average under 0.4 ms per tick. CPU
// timing runs only with PERF=1; a shorter run of the same scenario is a smoke test at scale.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { generateMap } from '../../src/sim/map/generate';
import type { ArmyOrder, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

const TYPES: Record<number, string[]> = {
  0: ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_sohei', 'jp_bushi_archer', 'jp_bushi_archer', 'jp_mounted_samurai', 'jp_taisho'],
  1: ['en_billman', 'en_billman', 'en_man_at_arms', 'en_huscarl', 'en_longbowman', 'en_longbowman', 'en_knight', 'en_general'],
};

function scenario(): World {
  const map = generateMap(42);
  const w = new World(map, { players: PLAYERS, seed: 42 });
  setupSkirmishPlayer(w, 0);
  setupSkirmishPlayer(w, 1);
  const regions = map.regions;
  const nearest = (x: number, z: number): number => {
    let best = regions[0]!;
    for (const r of regions) if (Math.hypot(r.x - x, r.z - z) < Math.hypot(best.x - x, best.z - z)) best = r;
    return best.id;
  };
  for (const p of [0, 1]) {
    const start = map.starts[p]!;
    const enemy = map.starts[1 - p]!;
    const mx = (start.x + enemy.x) / 2;
    const mz = (start.z + enemy.z) / 2;
    const enemyCity = w.cities.find((c) => c.owner === 1 - p)!;
    const orders: ArmyOrder[] = [
      { kind: 'attackRegion', x: enemy.x, z: enemy.z, r: 40 },
      { kind: 'defendRegion', region: nearest(start.x, start.z) },
      { kind: 'holdArea', x: (start.x * 2 + mx) / 3, z: (start.z * 2 + mz) / 3, r: 40 },
      { kind: 'patrol', points: [{ x: start.x, z: mz }, { x: mx, z: start.z }] },
      { kind: 'raid', region: nearest(enemy.x, enemy.z) },
      { kind: 'autoScout' },
      { kind: 'frontLine', points: [{ x: mx - 80, z: mz + 80 }, { x: mx + 80, z: mz - 80 }], push: true },
      { kind: 'siege', city: enemyCity.id },
      { kind: 'conquer', city: enemyCity.id },
    ];
    for (let k = 0; k < 9; k++) {
      const squads: Squad[] = [];
      const a = (k / 9) * Math.PI * 2;
      const cx = start.x + Math.sin(a) * 70;
      const cz = start.z + Math.cos(a) * 70;
      for (let i = 0; i < TYPES[p]!.length; i++) {
        const pos = { x: cx + (i % 4) * 13 - 20, z: cz + Math.floor(i / 4) * 14 - 7 };
        const at = map.nav.nearestWalkable(pos, 60) ?? pos;
        squads.push(w.spawnSquad(p, TYPES[p]![i]!, at, 0));
      }
      w.issue({ kind: 'createArmy', player: p, squadIds: squads.map((s) => s.id) });
    }
    w.step();
    const mine = w.armies.filter((x) => x.owner === p);
    for (let k = 0; k < 9; k++) w.issue({ kind: 'armyOrder', player: p, army: mine[k]!.id, order: orders[k]! });
    w.issue({ kind: 'armySettings', player: p, army: mine[8]!.id, doctrine: 'bold', reinforce: true, autoSkills: null });
  }
  return w;
}

describe('armies perf', () => {
  it('9 armies per player and 2 players run every order kind at scale', () => {
    const w = scenario();
    expect(w.armies).toHaveLength(18);
    for (let t = 0; t < 400; t++) w.step();
    for (const a of w.armies) expect(a.label.length).toBeGreaterThan(0);
    for (const q of w.squads) expect(Number.isFinite(q.anchor.x) && Number.isFinite(q.anchor.z)).toBe(true);
  });

  it.skipIf(!process.env.PERF)('9 armies per player and 2 players: under 0.4 ms per tick on average', () => {
    const w = scenario();
    expect(w.armies).toHaveLength(18);
    // Warm up (route plans, first deployments, JIT).
    for (let t = 0; t < 100; t++) w.step();
    const ticks = 3600;
    const times: number[] = [];
    for (let t = 0; t < ticks; t++) {
      w.step();
      times.push(w.timings.armies);
    }
    const mean = times.reduce((s, x) => s + x, 0) / times.length;
    const sorted = times.slice().sort((p, q) => p - q);
    const p95 = sorted[Math.floor(sorted.length * 0.95)]!;
    const max = sorted[sorted.length - 1]!;
    const labels = new Set(w.armies.map((a) => a.label.replace(/\d+/g, 'N')));
    console.log(
      `armies: ${w.armies.length} armies, ${w.squads.length} squads. Armies step mean ${mean.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms, max ${max.toFixed(3)} ms over ${ticks} ticks. Labels: ${[...labels].join('; ')}`,
    );
    expect(mean).toBeLessThan(0.4);
  });
});
