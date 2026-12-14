// Timing probe (TECH section 16): path search and sim tick with about 1,000 soldiers.
// Prints numbers; asserts only loose ceilings so a slow CI box does not flake.

import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { generateMap } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import { World } from '../../src/sim/World';

const PLAYERS = [
  { id: 0, name: 'A', nation: 'japan' as const, color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england' as const, color: 0xd63a2f, isHuman: false },
];

function randomWalkable(map: MapData, rng: Rng): { x: number; z: number } {
  for (;;) {
    const p = { x: rng.range(10, map.width - 10), z: rng.range(10, map.depth - 10) };
    if (map.nav.isWalkable(p.x, p.z)) return p;
  }
}

describe('perf', () => {
  const map = generateMap(42);

  // CPU timing: run with PERF=1 (npm run test:perf) on a quiet machine.
  it.skipIf(!process.env.PERF)('findPath: 20 searches across the map', () => {
    const rng = new Rng(7);
    const pairs: [{ x: number; z: number }, { x: number; z: number }][] = [];
    // Half start-to-start style long trips across the river, half random pairs.
    for (let i = 0; i < 10; i++) {
      const a = map.starts[0]!;
      const b = map.starts[1]!;
      pairs.push([
        { x: a.x + rng.range(-40, 40), z: a.z + rng.range(-40, 40) },
        { x: b.x + rng.range(-40, 40), z: b.z + rng.range(-40, 40) },
      ]);
    }
    for (let i = 0; i < 10; i++) pairs.push([randomWalkable(map, rng), randomWalkable(map, rng)]);
    // Cold pass (first calls include JIT compile), then the timed steady-state pass.
    const c0 = performance.now();
    for (const [a, b] of pairs) map.nav.findPath(a, b);
    const coldMs = performance.now() - c0;
    const times: number[] = [];
    const nodes: number[] = [];
    for (const [a, b] of pairs) {
      const t0 = performance.now();
      const path = map.nav.findPath(a, b);
      times.push(performance.now() - t0);
      nodes.push(map.nav.lastExpanded);
      expect(path).not.toBeNull();
    }
    const total = times.reduce((s, t) => s + t, 0);
    const max = Math.max(...times);
    console.log(
      `findPath x20: cold pass ${coldMs.toFixed(2)} ms; steady total ${total.toFixed(2)} ms, mean ${(total / 20).toFixed(3)} ms, max ${max.toFixed(3)} ms, ` +
        `nodes mean ${Math.round(nodes.reduce((s, n) => s + n, 0) / 20)} max ${Math.max(...nodes)}`,
    );
    expect(max).toBeLessThan(50);
  });

  it('World.step with about 1,000 soldiers', () => {
    const world = new World(map, { players: PLAYERS, seed: 1 });
    const rng = new Rng(3);
    const types = ['jp_yari_ashigaru', 'en_billman', 'eg_fatimid_spear', 'jp_sohei', 'en_man_at_arms'];
    let soldiers = 0;
    while (soldiers < 1000) {
      const owner = world.squads.length % 2;
      const home = map.starts[owner]!;
      const p = map.nav.nearestWalkable(
        { x: home.x + rng.range(-90, 90), z: home.z + rng.range(-90, 90) },
        60,
      )!;
      const sq = world.spawnSquad(owner, types[world.squads.length % types.length]!, p, rng.range(-Math.PI, Math.PI));
      soldiers += sq.soldiers.length;
    }
    // Everyone marches across the map: half walking, half running.
    const tc0 = performance.now();
    for (const sq of world.squads) {
      world.issue({
        kind: 'move',
        squadIds: [sq.id],
        target: randomWalkable(map, rng),
        facing: null,
        frontage: null,
      });
    }
    world.step();
    const cmdMs = performance.now() - tc0;

    const ticks = 2400;
    const times: number[] = [];
    for (let t = 0; t < ticks; t++) {
      const t0 = performance.now();
      world.step();
      times.push(performance.now() - t0);
    }
    const worstAt = times.indexOf(Math.max(...times));
    // Steady state: skip the first second (JIT warm-up of rarely hit branches).
    const steadyMax = Math.max(...times.slice(20));
    times.sort((a, b) => a - b);
    const mean = times.reduce((s, t) => s + t, 0) / ticks;
    const p95 = times[Math.floor(ticks * 0.95)]!;
    const moving = world.squads.filter((s) => s.moving).length;
    console.log(
      `World.step: ${world.squads.length} squads, ${soldiers} soldiers. Move order tick (${world.squads.length} paths) ` +
        `${cmdMs.toFixed(1)} ms. Tick mean ${mean.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms, ` +
        `max ${times[ticks - 1]!.toFixed(3)} ms (tick ${worstAt}), max after warm-up ${steadyMax.toFixed(3)} ms. ` +
        `Still moving after ${ticks} ticks: ${moving}`,
    );
    expect(mean).toBeLessThan(8);
  });
});
