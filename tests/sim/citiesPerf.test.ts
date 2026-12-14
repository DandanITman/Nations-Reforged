// Timing probes for the cities module (TECH 16 and 22.6). Run with `npm run test:perf`.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { checkPlacement, planFarmSlots, setFootprint } from '../../src/sim/cities';
import { generateMap } from '../../src/sim/map/generate';
import { placeDeposits } from '../../src/sim/map/deposits';
import { placeRegions } from '../../src/sim/map/regions';
import type { Building, City } from '../../src/sim/types';
import { orderMove } from '../../src/sim/units/orders';
import { World } from '../../src/sim/World';
import { PLAYERS } from './helpers';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';

function site(w: World, type: BuildingTypeId, city: number, x: number, z: number, rot: number): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: w.newBuildingId(), type, owner: 0, city, x, z, rot, state: 'done', progress: def.buildTime,
    integrity: def.integrity, maxIntegrity: def.integrity, resource: null, workers: [], queue: [],
    repeat: null, rally: null, research: null, era: 1,
  ...structureDefaults(type),
  };
  w.addBuilding(b);
  setFootprint(w, b, true);
  return b;
}

describe('cities perf', () => {
  it.skipIf(!process.env.PERF)('placement checks, footprints with re-paths, farm plans, territory and map extras stay cheap', () => {
    const map = generateMap(42);
    const w = new World(map, { players: PLAYERS, seed: 1 });
    const st = map.starts[0]!;
    const th = site(w, 'town_hall', 0, st.x, st.z, 0);
    const city: City = {
      id: 1, owner: 0, name: 'Kyo', x: st.x, z: st.z, level: 5, capital: true, radius: 200,
      townHall: th.id, region: 0, farmSlots: [], founded: 0,
    ...cityDefaults(),
    };
    th.city = 1;
    w.addCity(city);
    w.territory.rebuild(w.cities);
    city.farmSlots = planFarmSlots(w, city);

    // Fill up to 150 buildings with valid placements.
    let seed = 3;
    const rnd = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    const types: BuildingTypeId[] = ['barracks', 'library', 'market', 'temple', 'woodcutter', 'barracks', 'stable'];
    w.player(0).age = 3;
    for (let k = 0; k < 40000 && w.buildings.length < 150; k++) {
      const type = types[k % types.length]!;
      const x = st.x + (rnd() - 0.5) * 380;
      const z = st.z + (rnd() - 0.5) * 380;
      const rot = rnd() * Math.PI * 2;
      // Each extra building gets its own city id, so the one-per-city limits do not stop the fill.
      if (checkPlacement(w, 0, type, x, z, rot).ok) site(w, type, 100 + k, x, z, rot);
    }
    console.log(`placed ${w.buildings.length} buildings`);
    expect(w.buildings.length).toBeGreaterThan(80);

    // checkPlacement: the ghost runs it every frame.
    const t0 = performance.now();
    let n = 0;
    for (let k = 0; k < 2000; k++, n++) checkPlacement(w, 0, 'barracks', st.x + (rnd() - 0.5) * 200, st.z + (rnd() - 0.5) * 200, rnd() * 6);
    const checkUs = ((performance.now() - t0) / n) * 1000;

    // 60 squads on the move, then a footprint dropped across the field.
    for (let k = 0; k < 60; k++) {
      const p = map.nav.nearestWalkable({ x: st.x - 120 + (k % 10) * 8, z: st.z - 100 + Math.floor(k / 10) * 8 })!;
      const sq = w.spawnSquad(0, 'jp_yari_ashigaru', p, 0);
      orderMove(map.nav, [sq], { kind: 'move', squadIds: [sq.id], target: { x: p.x + 220, z: p.z + 20 }, facing: null, frontage: null });
    }
    const t1 = performance.now();
    const b = site(w, 'town_hall', 1, st.x + 60, st.z - 80, 0.2);
    const footMs = performance.now() - t1;
    setFootprint(w, b, false);

    const t2 = performance.now();
    for (let k = 0; k < 10; k++) planFarmSlots(w, city);
    const farmMs = (performance.now() - t2) / 10;

    const t3 = performance.now();
    for (let k = 0; k < 100; k++) w.territory.rebuild(w.cities);
    const terrMs = (performance.now() - t3) / 100;

    const fords = [{ x: 300, z: 300 }];
    const t4 = performance.now();
    placeDeposits(map, fords);
    placeRegions(map, fords);
    const extrasMs = performance.now() - t4;

    console.log(
      `checkPlacement ${checkUs.toFixed(1)} us; setFootprint with 60 squads ${footMs.toFixed(2)} ms; ` +
        `planFarmSlots ${farmMs.toFixed(2)} ms; territory rebuild ${terrMs.toFixed(3)} ms; deposits and regions ${extrasMs.toFixed(1)} ms`,
    );
    expect(checkUs).toBeLessThan(300);
    expect(footMs).toBeLessThan(30);
    expect(farmMs).toBeLessThan(15);
    expect(terrMs).toBeLessThan(1);
    expect(extrasMs).toBeLessThan(150);
  });
});
