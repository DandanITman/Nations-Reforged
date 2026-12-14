// Timing probe (TECH 24.8): generals and field works together stay under 0.15 ms per tick with 6
// generals and 120 field works (dig jobs building, sites, debris and blocking works on the nav grid),
// and cover lookups stay cheap. CPU timing runs only with PERF=1 (npm run test:perf).

import { describe, expect, it } from 'vitest';
import { FIELDWORKS, type FieldworkKind } from '../../src/data/fieldworks';
import { coverAt, orderDigIn, stepFieldworks } from '../../src/sim/fieldworks';
import { blockWork } from '../../src/sim/fieldworks/footprint';
import { stepGenerals } from '../../src/sim/generals';
import type { Army, Fieldwork, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const KINDS: FieldworkKind[] = ['stakes', 'pavise', 'palisade', 'gabion', 'shieldWall', 'abatis'];

function scene(seed: number): { world: World; squads: Squad[] } {
  const world = new World(flatMap(420), { players: PLAYERS, seed });
  const squads: Squad[] = [];
  for (let g = 0; g < 6; g++) {
    const owner = g < 3 ? 0 : 1;
    const x = 40 + (g % 3) * 120;
    const z = owner === 0 ? 120 : 300;
    const general = world.spawnSquad(owner, owner === 0 ? 'jp_taisho' : 'en_general', { x, z: z - 10 }, 0);
    const members: Squad[] = [];
    for (let k = 0; k < 6; k++) members.push(world.spawnSquad(owner, owner === 0 ? 'jp_yari_ashigaru' : 'en_billman', { x: x - 30 + k * 12, z }, 0));
    const a: Army = {
      id: world.newArmyId(),
      owner,
      name: `${g + 1} Army`,
      squads: [general.id, ...members.map((s) => s.id)],
      general: general.id,
      doctrine: 'bold',
      order: { kind: 'none' },
      label: '',
      path: [],
      reinforce: false,
      autoSkills: { rally: false, inspire: false, forcedMarch: false },
      strength0: 0,
    };
    world.addArmy(a);
    general.army = a.id;
    for (const m of members) m.army = a.id;
    squads.push(general, ...members);
  }
  // 120 field works in lines: most finished (blocking ones on the nav grid), some still sites.
  for (let i = 0; i < 120; i++) {
    const kind = KINDS[i % KINDS.length]!;
    const def = FIELDWORKS[kind];
    const owner = i % 2;
    const f: Fieldwork = {
      id: world.newFieldworkId(),
      kind,
      owner,
      x: 20 + (i % 30) * 13,
      z: 160 + Math.floor(i / 30) * 25,
      rot: 0,
      w: def.w,
      d: def.d,
      state: i % 5 === 0 ? 'site' : 'done',
      progress: i % 5 === 0 ? 0 : def.buildTime,
      integrity: def.integrity,
      maxIntegrity: def.integrity,
    };
    world.addFieldwork(f);
    if (f.state === 'done') blockWork(world, f);
  }
  world.player(0).age = 3;
  world.player(0).resources.timber = 1e6;
  // Four squads of player 0 dig in (their sites are building while the clock runs).
  orderDigIn(world, squads.filter((s) => s.owner === 0 && s.type.special === null).slice(0, 4), null);
  return { world, squads };
}

describe('generals and field works perf', () => {
  it.skipIf(!process.env.PERF)('stay under 0.15 ms a tick with 6 generals and 120 field works', () => {
    const { world, squads } = scene(1);
    const dt = 0.05;
    const tick = (): void => {
      stepGenerals(world, dt);
      stepFieldworks(world, dt);
      world.tick++;
      world.time += dt;
    };
    for (let t = 0; t < 400; t++) tick();
    const ticks = 2000;
    const t0 = performance.now();
    for (let t = 0; t < ticks; t++) tick();
    const per = (performance.now() - t0) / ticks;
    // Cover lookups: one per ranged hit in combat.
    const so = squads[1]!.soldiers[0]!;
    const n = 20000;
    const c0 = performance.now();
    let sum = 0;
    for (let i = 0; i < n; i++) sum += coverAt(world, so, 100 + (i % 7), 260);
    const coverUs = ((performance.now() - c0) / n) * 1000;
    console.log(`generals + fieldworks ${per.toFixed(4)} ms/tick, coverAt ${coverUs.toFixed(2)} us (${sum.toFixed(0)})`);
    expect(per).toBeLessThan(0.15);
    expect(coverUs).toBeLessThan(5);
  });

  it('the scenario runs: auras apply and nothing breaks', () => {
    const { world, squads } = scene(2);
    for (let t = 0; t < 40; t++) world.step();
    expect(world.fieldworks.length).toBeGreaterThan(120);
    expect(squads.every((s) => !s.destroyed)).toBe(true);
    expect(world.armies.every((a) => a.general !== -1)).toBe(true);
  });
});
