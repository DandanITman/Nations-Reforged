// Vision budget (docs/TECH.md section 24.8): under 0.3 ms per tick averaged with 2 players, 150 squads
// and 150 buildings on the default 640 m map, squads moving. CPU timing runs only with PERF=1.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { MAP_SIDE } from '../../src/data/maps';
import { structureDefaults } from '../../src/sim/structures';
import type { Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const TYPES = ['jp_yari_ashigaru', 'jp_bushi_archer', 'jp_mounted_samurai', 'jp_scout', 'jp_citizen'];
const BTYPES: BuildingTypeId[] = ['farm', 'barracks', 'market', 'library', 'woodcutter', 'tower', 'town_hall', 'watch_fort'];

function bigWorld(): { w: World; squads: Squad[] } {
  const side = MAP_SIDE.normal;
  const w = new World(flatMap(side), { players: PLAYERS, seed: 5 });
  const squads: Squad[] = [];
  for (let k = 0; k < 150; k++) {
    const owner = k % 2;
    const x = 30 + ((k * 37) % 580);
    const z = 30 + ((k * 61) % 580);
    squads.push(w.spawnSquad(owner, TYPES[k % TYPES.length]!, { x, z }, 0));
  }
  for (let k = 0; k < 150; k++) {
    const type = BTYPES[k % BTYPES.length]!;
    const def = BUILDINGS[type];
    w.addBuilding({
      id: w.newBuildingId(),
      type,
      owner: k % 2,
      city: -1,
      x: 20 + ((k * 53) % 600),
      z: 20 + ((k * 29) % 600),
      rot: k * 0.4,
      state: 'done',
      progress: def.buildTime,
      integrity: def.integrity,
      maxIntegrity: def.integrity,
      resource: null,
      workers: [],
      queue: [],
      repeat: null,
      rally: null,
      research: null,
      era: 1,
      ...structureDefaults(type),
    });
  }
  return { w, squads };
}

describe('vision budget', () => {
  it.skipIf(!process.env.PERF)('stays under 0.3 ms per tick with 2 players, 150 squads and 150 buildings', () => {
    const { w, squads } = bigWorld();
    const step = (): number => {
      // Every squad walks at 1.5 m/s along its own heading.
      for (let q = 0; q < squads.length; q++) {
        const sq = squads[q]!;
        const a = q * 0.7 + w.time * 0.05;
        const dx = Math.sin(a) * 1.5 * SIM_DT;
        const dz = Math.cos(a) * 1.5 * SIM_DT;
        for (const so of sq.soldiers) {
          so.pos.x += dx;
          so.pos.z += dz;
        }
      }
      const t0 = performance.now();
      w.vision.update(w, SIM_DT);
      const t1 = performance.now();
      w.tick++;
      w.time += SIM_DT;
      return t1 - t0;
    };
    for (let i = 0; i < 100; i++) step();
    const ticks = 600;
    let total = 0;
    for (let i = 0; i < ticks; i++) total += step();
    const avg = total / ticks;
    console.log(`vision: ${avg.toFixed(4)} ms per tick`);
    expect(avg).toBeLessThan(0.3);
  });
});
