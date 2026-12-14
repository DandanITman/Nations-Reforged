// Forts budget (docs/TECH.md section 23.3, 23.5): stepForts plus traps under 0.15 ms per tick with
// 200 wall pieces and 60 traps. CPU timing runs only with PERF=1 (npm run test:perf).

import { describe, expect, it } from 'vitest';
import { getTrap } from '../../src/data/traps';
import { applyFortCommand, planFortify, stepForts } from '../../src/sim/forts';
import type { Trap } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, fortTicks, makeWorld, rich } from './fortsHelpers';

/** Four walled cities (about 200 pieces), 60 armed traps and 100 squads, half of them enemies. */
function bigWorld(): World {
  const w = makeWorld(flat(800), 3);
  rich(w, 0);
  w.player(0).age = 3;
  const spots = [
    [200, 200],
    [600, 200],
    [200, 600],
    [600, 600],
  ] as const;
  for (const [x, z] of spots) {
    const c = addCity(w, 0, x, z);
    c.level = 5;
    addBuilding(w, 'barracks', 0, c.id, x + 22, z + 2);
    addBuilding(w, 'market', 0, c.id, x - 22, z + 2);
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'roomy' });
  }
  for (const b of w.buildings) if (b.fort !== null) b.state = 'done';
  fortTicks(w, 2, stepForts);
  const def = getTrap('spike_pit')!;
  for (let k = 0; k < 60; k++) {
    const [x, z] = spots[k % 4]!;
    const a = (k / 60) * Math.PI * 2;
    const t: Trap = { id: w.newTrapId(), type: def.id, owner: 0, x: x + Math.sin(a) * 30, z: z + Math.cos(a) * 30, host: -1, state: 'armed', charges: 1000, timer: 0, seenBy: 1 };
    w.addTrap(t);
  }
  for (let k = 0; k < 100; k++) {
    const x = 60 + (k % 10) * 70;
    const z = 60 + Math.floor(k / 10) * 70;
    w.spawnSquad(k % 2, k % 2 === 0 ? 'jp_yari_ashigaru' : 'en_billman', { x, z }, 0);
  }
  return w;
}

describe('forts budget', () => {
  it('builds a big enough test world', () => {
    const w = bigWorld();
    const pieces = w.buildings.filter((b) => b.fort !== null).length;
    expect(pieces).toBeGreaterThanOrEqual(150);
    expect(w.traps.length).toBe(60);
  });

  it.skipIf(!process.env.PERF)('stepForts with 200 pieces and 60 traps stays under 0.15 ms a tick', () => {
    const w = bigWorld();
    fortTicks(w, 200, stepForts);
    const ticks = 4000;
    const t0 = performance.now();
    fortTicks(w, ticks, stepForts);
    const per = (performance.now() - t0) / ticks;
    expect(per).toBeLessThan(0.15);
  });

  it.skipIf(!process.env.PERF)('plans a Roomy ring for a big city quickly', () => {
    const w = makeWorld(flat(600), 3);
    const c = addCity(w, 0, 300, 300);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      addBuilding(w, k % 2 === 0 ? 'barracks' : 'library', 0, c.id, 300 + Math.sin(a) * 45, 300 + Math.cos(a) * 45, a);
    }
    const t0 = performance.now();
    const plan = planFortify(w, c.id, 'roomy');
    const ms = performance.now() - t0;
    expect(plan).not.toBeNull();
    expect(ms).toBeLessThan(60);
  });
});
