// Timing probe (docs/TECH.md sections 23.5 and 30): the capture tick with 6 cities inside real Tight
// rings (so every square is tested soldier by soldier against the ground inside the walls) and 240
// squads crowding the squares, inside and outside the walls. Capture keeps to half of the 0.3 ms that
// capture and forts share. Runs only with `npm run test:perf`.

import { describe, expect, it } from 'vitest';
import { planFarmSlots } from '../../src/sim/cities';
import { captureOf } from '../../src/sim/capture/state';
import { applyFortCommand } from '../../src/sim/forts';
import type { City } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';

function walledWorld(seed: number): World {
  const world = makeWorld(flat(720), seed);
  const cities: City[] = [];
  const spots: [number, number, number][] = [
    [0, 140, 140],
    [0, 360, 140],
    [0, 580, 140],
    [1, 140, 560],
    [1, 360, 560],
    [1, 580, 560],
  ];
  for (const [p, x, z] of spots) {
    const c = addCity(world, p, x, z, 0, false);
    addBuilding(world, 'barracks', p, c.id, x + 18, z - 4);
    addBuilding(world, 'market', p, c.id, x - 16, z - 6);
    addBuilding(world, 'library', p, c.id, x + 2, z - 20);
    c.farmSlots = planFarmSlots(world, c);
    c.level = 5;
    cities.push(c);
  }
  for (const p of [0, 1]) rich(world, p);
  for (const c of cities) applyFortCommand(world, { kind: 'fortify', player: c.owner, city: c.id, layout: 'tight' });
  for (const b of world.buildings) {
    if (b.fort === null) continue;
    // Walls stand; towers stay sites so nothing shoots and the squads keep their places.
    b.state = b.type === 'tower' ? 'site' : 'done';
    b.integrity = b.maxIntegrity;
  }
  for (const c of cities) {
    world.getBuilding(c.townHall)!.state = 'site';
    // Shielded: the squares are counted every pass, but no city flips (a flip is not what this times).
    c.shieldUntil = 1e9;
  }
  // 240 squads: 40 round each city, enemies and defenders, at 8 to 30 m from the Town Hall.
  for (let i = 0; i < 240; i++) {
    const c = cities[i % cities.length]!;
    const p = (i >> 1) % 2;
    const a = i * 2.39996;
    const r = 8 + (i % 5) * 5.5;
    const sq = world.spawnSquad(p, p === 0 ? 'jp_yari_ashigaru' : 'en_briton_spear', { x: c.x + Math.sin(a) * r, z: c.z + Math.cos(a) * r }, a);
    sq.stance = 'holdFire';
  }
  return world;
}

describe('walled capture perf', () => {
  it.skipIf(!process.env.PERF)('capture tick with 6 walled squares and 240 squads', () => {
    const warm = walledWorld(1);
    for (let t = 0; t < 200; t++) warm.step();
    const world = walledWorld(2);
    for (let t = 0; t < 40; t++) world.step();
    const caps = [...captureOf(world).cities.values()];
    expect(caps.length).toBe(6);
    expect(caps.every((c) => c.clip !== null)).toBe(true);

    const ticks = 400;
    const times: number[] = [];
    for (let t = 0; t < ticks; t++) {
      world.step();
      times.push(world.timings.capture);
    }
    times.sort((a, b) => a - b);
    const mean = times.reduce((a, b) => a + b, 0) / ticks;
    const p95 = times[Math.floor(ticks * 0.95)]!;
    console.log(`walled capture tick: mean ${mean.toFixed(4)} ms, p95 ${p95.toFixed(4)} ms, max ${times[ticks - 1]!.toFixed(4)} ms`);
    expect(mean).toBeLessThan(0.15);
  }, 120000);
});
