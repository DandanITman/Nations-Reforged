// Timing probe (docs/TECH.md section 22.6): the economy tick with 300 civil units at work and 150
// buildings, including trade routes and caravans. Runs only with `npm run test:perf`.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

/** Two players, each with 150 citizens on 75 farms and a second city with a caravan route. */
function busyWorld(seed: number): World {
  const world = new World(flatMap(600), { players: PLAYERS, seed });
  const st = econOf(world);
  for (const p of [0, 1]) {
    setupSkirmishPlayer(world, p);
    const ps = world.player(p);
    ps.popCap = 400;
    ps.governor = 'off';
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 1e6;
    const cap = world.getCity(ps.capital)!;
    const th = world.getBuilding(cap.townHall)!;
    // A second city and a market: one caravan route each way.
    const dir = p === 0 ? 1 : -1;
    const hall = placeBuilding(world, p, 'town_hall', cap.x + dir * 170, cap.z, 0, -1, false);
    finishBuilding(world, st, hall);
    const mp = localToWorld(th, th.rot, 0, 30);
    finishBuilding(world, st, placeBuilding(world, p, 'market', mp.x, mp.z, th.rot, cap.id, false));
    // 75 farms on a grid around the capital (open fields, no footprint).
    const farms: Building[] = [];
    for (let i = 0; i < 75; i++) {
      const gx = (i % 9) - 4;
      const gz = Math.floor(i / 9) - 4;
      const x = cap.x + gx * 16;
      const z = cap.z + gz * 16 + (p === 0 ? 30 : -30);
      const b = placeBuilding(world, p, 'farm', x, z, 0, cap.id, true);
      farms.push(b);
    }
    // 150 citizens, two per farm, and a caravan.
    for (let i = 0; i < 150; i++) {
      const f = farms[i >> 1]!;
      const sq = world.spawnSquad(p, p === 0 ? 'jp_citizen' : 'en_citizen', { x: f.x + 9, z: f.z + 9 }, 0);
      world.issue({ kind: 'work', player: p, squadIds: [sq.id], building: f.id });
    }
    world.spawnSquad(p, p === 0 ? 'jp_caravan' : 'en_caravan', { x: mp.x, z: mp.z + 8 * dir }, 0);
  }
  return world;
}

describe('economy perf', () => {
  it.skipIf(!process.env.PERF)('economy tick with 300 civil units and 150 buildings', () => {
    // Warm the JIT on a first world, then time a fresh one.
    const warm = busyWorld(1);
    for (let t = 0; t < 1200; t++) warm.step();
    const world = busyWorld(2);
    for (let t = 0; t < 600; t++) world.step();
    const civil = world.squads.filter((s) => s.type.role !== 'military').length;
    expect(civil).toBeGreaterThanOrEqual(300);
    expect(world.buildings.length).toBeGreaterThanOrEqual(150);
    const working = world.squads.filter((s) => s.job !== null).length;
    expect(working).toBeGreaterThanOrEqual(290);

    const ticks = 1200;
    const times: number[] = [];
    for (let t = 0; t < ticks; t++) {
      world.step();
      times.push(world.timings.economy);
    }
    times.sort((a, b) => a - b);
    const mean = times.reduce((a, b) => a + b, 0) / ticks;
    const p95 = times[Math.floor(ticks * 0.95)]!;
    console.log(`economy tick: mean ${mean.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms, max ${times[ticks - 1]!.toFixed(3)} ms, ${civil} civil units, ${world.buildings.length} buildings`);
    expect(mean).toBeLessThan(1);
  }, 120000);
});
