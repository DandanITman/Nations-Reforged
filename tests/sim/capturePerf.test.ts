// Timing probe (docs/TECH.md section 23.5): the capture tick with 6 cities, 200 wall pieces, 60 traps
// and 300 squads, some of them contesting squares and water points. Capture and forts share 0.3 ms
// per tick; capture takes at most half. Runs only with `npm run test:perf`.

import { describe, expect, it } from 'vitest';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { TerrainKind } from '../../src/sim/map/types';
import type { City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function siegeWorld(seed: number): World {
  const map = flatMap(720);
  // A lake in the middle: some cities get a water point.
  for (let iz = 0; iz < map.hd; iz++) {
    for (let ix = 0; ix < map.hw; ix++) {
      const x = ix * map.heightRes;
      const z = iz * map.heightRes;
      if (Math.hypot(x - 360, z - 360) < 40) {
        map.heights[iz * map.hw + ix] = -2;
        map.kinds[iz * map.hw + ix] = TerrainKind.Deep;
      }
    }
  }
  map.starts[0] = { x: 160, z: 560, radius: 20 };
  map.starts[1] = { x: 560, z: 160, radius: 20 };
  const world = new World(map, { players: PLAYERS, seed });
  const st = econOf(world);
  const cities: City[] = [];
  for (const p of [0, 1]) {
    setupSkirmishPlayer(world, p);
    const ps = world.player(p);
    ps.governor = 'off';
    ps.popCap = 2000;
    cities.push(world.getCity(ps.capital)!);
    const spots = p === 0 ? [[300, 440], [160, 360]] : [[440, 300], [560, 360]];
    for (const [x, z] of spots) {
      const th = placeBuilding(world, p, 'town_hall', x!, z!, 0, -1, false);
      finishBuilding(world, st, th);
      cities.push(world.getCity(th.city)!);
    }
  }
  // 200 wall pieces: about 33 around each city.
  let n = 0;
  for (const c of cities) {
    for (let i = 0; i < 34 && n < 200; i++, n++) {
      const a = (i / 34) * Math.PI * 2;
      const type = i % 6 === 0 ? 'tower' : i % 11 === 0 ? 'gate' : 'wall';
      const b = placeBuilding(world, c.owner, type, c.x + Math.sin(a) * 46, c.z + Math.cos(a) * 46, a, c.id, false);
      b.maxIntegrity = 500;
      b.fort = { ring: c.id, layout: 'tight', era: 1, material: 'wood', buildTime: 20, paid: { timber: 40 }, weapon: type === 'tower' ? 'arrows' : null, height: 4 };
      finishBuilding(world, st, b);
    }
  }
  // 60 traps.
  for (let i = 0; i < 60; i++) {
    const c = cities[i % cities.length]!;
    const a = i * 0.7;
    world.addTrap({ id: world.newTrapId(), type: 'spike_pit', owner: c.owner, x: c.x + Math.sin(a) * 30, z: c.z + Math.cos(a) * 30, host: -1, state: 'armed', charges: 2, timer: 0, seenBy: 1 << c.owner });
  }
  // 300 military squads: half in loose blocks near the cities, some in enemy squares and at water.
  for (let i = 0; i < 300; i++) {
    const p = i % 2;
    const c = cities[(i >> 1) % cities.length]!;
    const a = i * 2.39996;
    const r = 18 + (i % 7) * 12;
    const sq = world.spawnSquad(p, p === 0 ? 'jp_yari_ashigaru' : 'en_briton_spear', { x: c.x + Math.sin(a) * r, z: c.z + Math.cos(a) * r }, a);
    sq.stance = 'standGround';
  }
  return world;
}

describe('capture perf', () => {
  it.skipIf(!process.env.PERF)('capture tick with 6 cities, 200 pieces, 60 traps and 300 squads', () => {
    const warm = siegeWorld(1);
    for (let t = 0; t < 400; t++) warm.step();
    const world = siegeWorld(2);
    for (let t = 0; t < 100; t++) world.step();
    expect(world.cities.length).toBe(6);
    expect(world.buildings.filter((b) => b.fort !== null).length).toBeGreaterThanOrEqual(200);
    expect(world.cities.some((c) => c.water !== null)).toBe(true);

    const ticks = 600;
    const times: number[] = [];
    for (let t = 0; t < ticks; t++) {
      world.step();
      times.push(world.timings.capture);
    }
    times.sort((a, b) => a - b);
    const mean = times.reduce((a, b) => a + b, 0) / ticks;
    const p95 = times[Math.floor(ticks * 0.95)]!;
    console.log(`capture tick: mean ${mean.toFixed(4)} ms, p95 ${p95.toFixed(4)} ms, max ${times[ticks - 1]!.toFixed(4)} ms, ${world.squads.length} squads`);
    expect(mean).toBeLessThan(0.15);
  }, 120000);
});
