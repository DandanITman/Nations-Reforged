// Timing probe (docs/TECH.md section 26.2): the objectives tick on a large map with every objective
// kind (2 city-states, 2 pass forts, 3 signal towers, the landmark, 4 ruins, the gold mine, the dam, 2
// mercenary camps, 2 supply depots, the sacred grove, 5 relics), a raid on, relics carried and priests
// healing, with 200 squads about. Under 0.2 ms per tick. Runs only with `npm run test:perf`.

import { describe, expect, it } from 'vitest';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { DEFAULT_RULES } from '../../src/data/maps';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import type { MapSite } from '../../src/sim/map/types';
import { woundSquad } from '../../src/sim/combat/health';
import { setupObjectives } from '../../src/sim/objectives';
import { objOf } from '../../src/sim/objectives/state';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];
const s = (kind: MapSite['kind'], x: number, z: number, nation = ''): MapSite => ({ kind, x, z, rot: 0, nation });

function bigWorld(seed: number): World {
  const map = flatMap(800);
  map.sites = [
    s('cityState', 600, 600, 'japan'),
    s('cityState', 400, 640, 'egypt'),
    s('neutralFort', 400, 260),
    s('neutralFort', 260, 400),
    s('signalTower', 300, 300),
    s('signalTower', 500, 500),
    s('signalTower', 650, 350),
    s('landmark', 420, 420),
    s('ruins', 330, 520),
    s('ruins', 520, 330),
    s('ruins', 250, 600),
    s('ruins', 600, 250),
    s('goldMine', 400, 360),
    s('dam', 520, 430),
    s('mercenaryCamp', 350, 450),
    s('mercenaryCamp', 450, 350),
    s('supplyDepot', 300, 420),
    s('supplyDepot', 420, 300),
    s('sacredGrove', 480, 560),
    s('relicSite', 280, 500),
    s('relicSite', 500, 280),
    s('relicSite', 360, 600),
    s('relicSite', 600, 360),
    s('relicSite', 450, 450),
  ];
  map.deposits.push({ id: 90, kind: 'gold', x: 400, z: 360, radius: 9 });
  const vertices: number[] = [];
  for (let iz = 115; iz < 130; iz++) for (let ix = 125; ix < 140; ix++) vertices.push(iz * map.hw + ix);
  map.flood = { damX: 520, damZ: 430, damRot: 0, vertices, depth: 1.2 };
  const world = new World(map, { players: WITH_NEUTRAL, seed, rules: { ...DEFAULT_RULES, size: 'large', relicVictory: true, wonderVictory: true } });
  for (const p of world.players) setupSkirmishPlayer(world, p.id);
  setupObjectives(world);
  for (const ps of world.playerStates) {
    ps.governor = 'off';
    ps.popCap = 2000;
  }
  // 200 squads: in hold squares, around the map, and priests carrying relics.
  const holds = world.objectives.filter((o) => o.kind === 'signalTower' || o.kind === 'sacredGrove' || o.kind === 'landmark');
  for (let i = 0; i < 190; i++) {
    const p = i % 2;
    const a = i * 2.39996;
    const o = holds[i % holds.length]!;
    const r = i < 40 ? 6 + (i % 4) * 2 : 60 + (i % 9) * 30;
    const sq = world.spawnSquad(p, p === 0 ? 'jp_yari_ashigaru' : 'en_briton_spear', { x: o.x + Math.sin(a) * r, z: o.z + Math.cos(a) * r }, a);
    sq.stance = 'holdFire';
  }
  for (let i = 0; i < world.relics.length; i++) {
    const r = world.relics[i]!;
    const priest = world.spawnSquad(i % 2, i % 2 === 0 ? 'jp_priest' : 'en_priest', { x: r.x + 1, z: r.z }, 0);
    world.issue({ kind: 'pickRelic', squadIds: [priest.id], relic: r.id });
  }
  // Round 13: wounds are the squad's HP pool; hurt every third squad so priests have work.
  for (const sq of world.squads) if (sq.id % 3 === 0) woundSquad(sq, 2);
  objOf(world).nextRaid = 1;
  return world;
}

describe('objectives perf', () => {
  it.skipIf(!process.env.PERF)('objectives tick with every kind on a large map', () => {
    const warm = bigWorld(1);
    for (let t = 0; t < 400; t++) warm.step();
    const world = bigWorld(2);
    for (let t = 0; t < 1400; t++) world.step();
    expect(world.objectives.length).toBeGreaterThanOrEqual(24);
    expect(world.relics.some((r) => r.carrier >= 0)).toBe(true);
    expect(objOf(world).raids.length).toBeGreaterThan(0);

    const ticks = 600;
    const times: number[] = [];
    for (let t = 0; t < ticks; t++) {
      world.step();
      times.push(world.timings.objectives);
    }
    times.sort((a, b) => a - b);
    const mean = times.reduce((a, b) => a + b, 0) / ticks;
    const p95 = times[Math.floor(ticks * 0.95)]!;
    console.log(`objectives tick: mean ${mean.toFixed(4)} ms, p95 ${p95.toFixed(4)} ms, max ${times[ticks - 1]!.toFixed(4)} ms, ${world.squads.length} squads`);
    expect(mean).toBeLessThan(0.2);
  }, 120000);
});
