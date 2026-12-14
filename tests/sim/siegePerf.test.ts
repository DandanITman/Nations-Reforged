// Timing probe (TECH 15.11, 23.5): stepCombat with about 1,000 soldiers fighting next to 4 walled
// rings (about 200 pieces, 64 of them shooting towers), 6 Town Halls and siege engines at work.
// CPU timing runs only with PERF=1 (npm run test:perf); without it the scenario still runs as a
// smoke test of the siege code at scale.

import { describe, expect, it } from 'vitest';
import { setFootprint } from '../../src/sim/cities/footprint';
import { cityDefaults, setGate, structureDefaults } from '../../src/sim/structures';
import type { Building, City, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function piece(world: World, owner: number, type: 'wall' | 'gate' | 'tower', x: number, z: number, rot: number, w: number, d: number): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot,
    state: 'done',
    progress: 0,
    integrity: 1500,
    maxIntegrity: 1500,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 2,
    ...structureDefaults(type),
  };
  b.w = w;
  b.d = d;
  b.fort = { ring: 1, layout: 'roomy', era: 2, material: 'stone', buildTime: 100, paid: {}, weapon: type === 'tower' ? 'arrows' : null, height: type === 'tower' ? 10 : 6 };
  world.addBuilding(b);
  setFootprint(world, b, true);
  if (type === 'gate') setGate(world, b, true);
  return b;
}

function townHall(world: World, owner: number, x: number, z: number): void {
  const b: Building = {
    id: world.newBuildingId(),
    type: 'town_hall',
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 240,
    integrity: 3000,
    maxIntegrity: 3000,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 2,
    ...structureDefaults('town_hall'),
  };
  world.addBuilding(b);
  setFootprint(world, b, true);
  const city: City = { id: world.newCityId(), owner, name: 'T', x, z, level: 3, capital: false, radius: 0, townHall: b.id, region: -1, farmSlots: [], founded: 0, ...cityDefaults() };
  world.addCity(city);
  b.city = city.id;
}

/** A square ring of side 80 m around (cx, cz): towers every 20 m, two wall pieces between, a gate per side. */
function ring(world: World, owner: number, cx: number, cz: number): Building[] {
  const out: Building[] = [];
  const h = 40;
  for (let side = 0; side < 4; side++) {
    const rot = side % 2 === 0 ? 0 : Math.PI / 2;
    for (let k = 0; k < 4; k++) {
      // Tower at the start of each 20 m stretch.
      const t = -h + k * 20;
      const tx = side === 0 ? cx + t : side === 1 ? cx + h : side === 2 ? cx - t : cx - h;
      const tz = side === 0 ? cz - h : side === 1 ? cz + t : side === 2 ? cz + h : cz - t;
      out.push(piece(world, owner, 'tower', tx, tz, 0, 5, 5));
      for (let j = 0; j < 2; j++) {
        const m = t + 2.5 + 3.75 + j * 7.5;
        const wx = side === 0 ? cx + m : side === 1 ? cx + h : side === 2 ? cx - m : cx - h;
        const wz = side === 0 ? cz - h : side === 1 ? cz + m : side === 2 ? cz + h : cz - m;
        const type = k === 1 && j === 1 ? 'gate' : 'wall';
        out.push(piece(world, owner, type, wx, wz, rot, 7.5, 3));
      }
    }
  }
  return out;
}

const FRONT = ['jp_yari_ashigaru', 'en_billman', 'jp_sohei', 'en_man_at_arms'];
const BACK = ['jp_bushi_archer', 'en_longbowman', 'jp_teppo_ashigaru', 'en_musketeer'];

function scene(seed: number): { world: World; pieces: Building[] } {
  const map = flatMap(420);
  // Home areas behind each side's own rings (routs run there).
  map.starts = [
    { x: 210, z: 20, radius: 20 },
    { x: 210, z: 400, radius: 20 },
  ];
  const world = new World(map, { players: PLAYERS, seed });
  const pieces: Building[] = [];
  pieces.push(...ring(world, 1, 110, 330), ...ring(world, 1, 310, 330), ...ring(world, 0, 110, 70), ...ring(world, 0, 310, 70));
  for (const [x, z, o] of [[110, 330, 1], [310, 330, 1], [110, 70, 0], [310, 70, 0], [210, 380, 1], [210, 25, 0]] as const) townHall(world, o, x, z);
  const armies: Squad[][] = [[], []];
  for (const owner of [0, 1] as const) {
    const z = owner === 0 ? 180 : 230;
    const back = owner === 0 ? -14 : 14;
    const f = owner === 0 ? 0 : Math.PI;
    for (let i = 0; i < 22; i++) armies[owner]!.push(world.spawnSquad(owner, FRONT[(i * 2 + owner) % 4]!, { x: 30 + i * 17, z }, f));
    for (let i = 0; i < 16; i++) armies[owner]!.push(world.spawnSquad(owner, BACK[(i * 2 + owner) % 4]!, { x: 50 + i * 21, z: z + back }, f));
  }
  for (let i = 0; i < 22; i++) world.issue({ kind: 'attack', squadIds: [armies[0]![i]!.id], target: armies[1]![i]!.id });
  // Siege engines and rams of player 0 at player 1's rings.
  const targets = pieces.filter((b) => b.owner === 1 && b.type !== 'tower');
  for (let i = 0; i < 4; i++) {
    const treb = world.spawnSquad(0, 'en_trebuchet', { x: 60 + i * 100, z: 140 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [treb.id], target: targets[i * 7]!.id });
  }
  for (let i = 0; i < 4; i++) {
    // Close under the walls, out of the bows of player 1's back rank (play-test round 8 ranges).
    const ram = world.spawnSquad(0, 'en_ram', { x: 80 + i * 80, z: 287 }, 0);
    const gate = targets.filter((b) => b.type === 'gate')[i]!;
    world.issue({ kind: 'attackBuilding', squadIds: [ram.id], target: gate.id });
  }
  return { world, pieces };
}

describe('siege perf', () => {
  it('runs a battle beside 200 wall pieces, shooting towers and siege engines', () => {
    const { world, pieces } = scene(41);
    let shots = 0;
    let hits = 0;
    let seq = 0;
    for (let t = 0; t < 600; t++) {
      world.step();
      seq = world.events.forEachSince(seq, (e) => {
        if (e.kind === 'structureShot') shots++;
        if (e.kind === 'structureHit') hits++;
      });
    }
    expect(pieces.length).toBeGreaterThanOrEqual(190);
    expect(shots).toBeGreaterThan(0);
    expect(hits).toBeGreaterThan(0);
  }, 30000);

  it.skipIf(!process.env.PERF)('stepCombat stays within the combat budget with sieges running', () => {
    // Warm the JIT up on a first run, then time a fresh one.
    const warm = scene(42).world;
    for (let t = 0; t < 800; t++) warm.step();
    const { world } = scene(43);
    const soldiers = world.squads.reduce((n, s) => n + s.soldiers.length, 0);
    const combat: number[] = [];
    let shots = 0;
    let seq = 0;
    for (let t = 0; t < 1200; t++) {
      world.step();
      combat.push(world.timings.combat);
      seq = world.events.forEachSince(seq, (e) => {
        if (e.kind === 'structureShot') shots++;
      });
    }
    const steady = combat.slice(40);
    const sorted = [...steady].sort((a, b) => a - b);
    const mean = steady.reduce((s, v) => s + v, 0) / steady.length;
    console.log(
      `stepCombat with ${soldiers} soldiers, ${world.buildings.length} buildings, 1200 ticks: mean ${mean.toFixed(3)} ms, ` +
        `p95 ${sorted[Math.floor(sorted.length * 0.95)]!.toFixed(3)} ms, max ${sorted[sorted.length - 1]!.toFixed(3)} ms; ${shots} structure shots.`,
    );
    expect(soldiers).toBeGreaterThanOrEqual(950);
    expect(mean).toBeLessThan(2.5);
  }, 30000);
});
