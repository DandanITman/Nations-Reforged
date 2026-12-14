// Alerts budget (docs/TECH.md section 24.8): under 0.05 ms per tick averaged in a busy battle (blows,
// volleys, impacts, wounds, deaths and structure hits every tick) with 150 squads. CPU timing runs only
// with PERF=1.

import { describe, expect, it } from 'vitest';
import { stepAlerts } from '../../src/sim/alerts';
import type { Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

describe('alerts budget', () => {
  it.skipIf(!process.env.PERF)('stays under 0.05 ms per tick in a big battle', () => {
    const map = flatMap(640);
    for (let k = 0; k < 10; k++) map.regions.push({ id: k, name: `R${k}`, x: 40 + k * 60, z: 320 });
    const w = new World(map, { players: PLAYERS, seed: 9 });
    const squads: Squad[][] = [[], []];
    for (let k = 0; k < 150; k++) {
      const owner = k % 2;
      const x = 40 + (k >> 1) * 7.5;
      const z = owner === 0 ? 310 : 322;
      squads[owner]!.push(w.spawnSquad(owner, 'jp_yari_ashigaru', { x, z }, owner === 0 ? 0 : Math.PI));
    }
    let proj = 1;
    let n = 0;
    const pick = (owner: number): { sq: Squad; id: number } => {
      const list = squads[owner]!;
      const sq = list[n++ % list.length]!;
      return { sq, id: sq.soldiers[n % sq.soldiers.length]!.id };
    };
    const step = (): number => {
      const tick = w.tick;
      for (let k = 0; k < 30; k++) {
        const side = k & 1;
        const att = pick(side);
        const vic = pick(1 - side);
        const res = k % 3 === 0 ? 'wound' : 'miss';
        w.events.push({ kind: 'swing', attacker: att.id, target: vic.id, result: res }, tick);
        if (res === 'wound') w.events.push({ kind: 'wound', soldier: vic.id, squad: vic.sq.id, cause: 'melee' }, tick);
      }
      for (let k = 0; k < 10; k++) {
        const side = k & 1;
        const att = pick(side);
        const vic = pick(1 - side);
        const id = proj++;
        w.events.push({ kind: 'shot', shooter: att.id, squad: att.sq.id, projectile: id, weapon: 'yumi', x: 0, y: 1, z: 0 }, tick);
        w.events.push({ kind: 'impact', projectile: id - 5 > 0 ? id - 5 : id, projectileKind: 'arrow', target: vic.id, result: 'kill', x: 0, y: 1, z: 0 }, tick);
        w.events.push({ kind: 'death', soldier: vic.id, squad: vic.sq.id, cause: 'arrow', dirX: 0, dirZ: 1, force: 0.3 }, tick);
      }
      for (let k = 0; k < 4; k++) {
        const vic = pick(k & 1);
        w.events.push({ kind: 'wound', soldier: vic.id, squad: vic.sq.id, cause: 'charge' }, tick);
      }
      w.events.push({ kind: 'structureHit', building: 1, owner: 0, cause: 'ram', damage: 10, x: 300, y: 1, z: 300 }, tick);
      w.events.trim(tick);
      const t0 = performance.now();
      stepAlerts(w, SIM_DT);
      const t1 = performance.now();
      w.tick++;
      w.time += SIM_DT;
      return t1 - t0;
    };
    for (let i = 0; i < 200; i++) step();
    const ticks = 1200;
    let total = 0;
    for (let i = 0; i < ticks; i++) total += step();
    const avg = total / ticks;
    console.log(`alerts: ${avg.toFixed(4)} ms per tick`);
    expect(avg).toBeLessThan(0.05);
  });
});
