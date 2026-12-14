// Play-test round 13 verify (borders): measured on real worlds, not on hand-set radii.
//  - The founding rule: a Town Hall inside own land and 60 m past its edge is allowed, 100 m past is refused.
//  - A real Temple (placed and finished through the economy) pushes its city's border out 20 m and takes
//    contested cells from a neighbour, on the next territory rebuild.
//  - A whole headless match (two Normal AI players through World.step): the AIs still found their extra cities.

import { describe, expect, it } from 'vitest';
import { FOUND_REACH } from '../../src/data/buildings';
import { MAP_SIDE, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { checkPlacement } from '../../src/sim/cities';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { generateMap } from '../../src/sim/map/generate';
import { setupObjectives } from '../../src/sim/objectives';
import type { City, SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { addCity, flat, makeWorld } from './fortsHelpers';
import { flatMap, PLAYERS } from './helpers';

const LOG = process.env.SCENARIO_LOG === '1';

/** The first point east of (x, z) whose gap past player 0's land is at least `gap` m (1 m steps). */
function pastEdge(w: World, x: number, z: number, gap: number): number {
  for (let px = x; px < w.map.width; px++) if (w.territory.gapTo(0, px, z, 400) >= gap) return px;
  return -1;
}

describe('scenario: the founding rule on a real city (round 13 verify)', () => {
  it('allows a Town Hall inside own land and 60 m past it, refuses one 100 m past', () => {
    const w = makeWorld(flat(800));
    const c = addCity(w, 0, 200, 400, 0, false);
    const why = (x: number): string => {
      const r = checkPlacement(w, 0, 'town_hall', x, 400, 0);
      return r.ok ? 'ok' : r.reason;
    };
    // Inside own land (spacing apart from the capital: give it a bigger border first).
    c.radius = 170;
    w.territory.rebuild(w.cities);
    expect(w.territory.ownerAt(200 + 130, 400)).toBe(0);
    const inside = why(200 + 130);
    c.radius = 70;
    w.territory.rebuild(w.cities);
    // The edge, then 60 m and 100 m past it, measured by gapTo (the rule's own measure).
    const edge = pastEdge(w, 200, 400, 0.01);
    const at60 = pastEdge(w, 200, 400, 60);
    const at100 = pastEdge(w, 200, 400, 100);
    const gap60 = w.territory.gapTo(0, at60, 400, 400);
    const gap100 = w.territory.gapTo(0, at100, 400, 400);
    const r60 = why(at60);
    const r100 = why(at100);
    if (LOG) console.log(`SUMMARY founding: inside ${inside}; land edge x ${edge} (${edge - 200} m from the hall); 60 m past at x ${at60} gap ${gap60.toFixed(1)}: ${r60}; 100 m past at x ${at100} gap ${gap100.toFixed(1)}: ${r100}`);
    expect(inside).toBe('ok');
    expect(gap60).toBeCloseTo(FOUND_REACH, 6);
    expect(r60).toBe('ok');
    expect(r100).toBe('Too far from your border');
  });
});

describe('scenario: a real Temple pushes the border (round 13 verify)', () => {
  it('adds 20 m to its city and takes contested cells from a neighbour', () => {
    const world = new World(flatMap(480), { players: PLAYERS, seed: 3 });
    setupSkirmishPlayer(world, 0);
    setupSkirmishPlayer(world, 1);
    const cap = world.getCity(world.player(0).capital)!;
    const rival = world.getCity(world.player(1).capital)!;
    // Move the rival's city so the two borders overlap: a neighbour 140 m east, both radius 70.
    const nb: City = addCity(world, 1, cap.x + 140, cap.z, 0, false);
    world.territory.rebuild(world.cities, world.buildings);
    const cells = (city: number): number => {
      let n = 0;
      for (let z = cap.z - 120; z <= cap.z + 120; z += 8) for (let x = cap.x - 120; x <= cap.x + 260; x += 8) if (world.territory.cityAt(x, z) === city) n++;
      return n;
    };
    const r0 = cap.radius;
    const mine0 = cells(cap.id);
    const theirs0 = cells(nb.id);
    // The midline cell between them: tie today, the Temple's city wins it after.
    const mid = (x: number): number => world.territory.cityAt(x, cap.z);
    const midBefore = [cap.x + 64, cap.x + 72, cap.x + 80].map(mid);
    const t = placeBuilding(world, 0, 'temple', cap.x - 30, cap.z + 20, 0, cap.id, false);
    finishBuilding(world, econOf(world), t);
    for (let i = 0; i < 25; i++) world.step();
    const r1 = cap.radius;
    const mine1 = cells(cap.id);
    const theirs1 = cells(nb.id);
    const midAfter = [cap.x + 64, cap.x + 72, cap.x + 80].map(mid);
    if (LOG)
      console.log(
        `SUMMARY temple: radius ${r0} -> ${r1}; own cells ${mine0} -> ${mine1}; neighbour cells ${theirs0} -> ${theirs1}; cells at +64/+72/+80 m ${midBefore.join('/')} -> ${midAfter.join('/')} (own ${cap.id}, neighbour ${nb.id}); rival capital ${rival.id} untouched radius ${rival.radius}`,
      );
    expect(r1 - r0).toBe(20);
    expect(mine1).toBeGreaterThan(mine0);
    expect(theirs1).toBeLessThan(theirs0);
    expect(midAfter.filter((c) => c === cap.id).length).toBeGreaterThan(midBefore.filter((c) => c === cap.id).length);
    // The neighbour keeps its core.
    expect(world.territory.cityAt(nb.x - 30, nb.z)).toBe(nb.id);
  });
});

function match(nations: readonly NationId[], kind: MapKind, seed: number): World {
  const players: PlayerInfo[] = nations.map((n, i) => ({ id: i, name: `P${i}`, nation: n, color: 0x2f6fdb + i * 0x101010, isHuman: false, difficulty: 'normal' }));
  players.push({ id: nations.length, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true });
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: nations.length });
  const world = new World(map, { players, seed });
  setupSkirmish(world);
  setupObjectives(world);
  world.recorder = [];
  return world;
}

describe('scenario: AI players found their extra cities in a headless match (round 13 verify)', () => {
  it('two Normal AIs through World.step: each founds a second city within the founding rule', () => {
    const world = match(['england', 'japan'], 'goldenBasin', 7);
    const founded: { owner: number; t: number; gap: number }[] = [];
    const refused: string[] = [];
    let seq = world.events.lastSeq;
    const minutes = 20;
    for (let i = 0; i < Math.round((minutes * 60) / SIM_DT); i++) {
      world.step();
      seq = world.events.forEachSince(seq, (e: SimEvent) => {
        if (e.kind === 'buildingPlaced' && e.owner < 2) {
          const b = world.getBuilding(e.building);
          if (b?.type === 'town_hall') founded.push({ owner: e.owner, t: Math.round(world.time), gap: world.territory.gapTo(e.owner, b.x, b.z, 400) });
        }
        if (e.kind === 'refused' && e.reason === 'Too far from your border') refused.push(`${e.owner}@${Math.round(world.time)}`);
      });
      if ([0, 1].every((p) => world.cities.filter((c) => c.owner === p && !c.ruined).length >= 2)) break;
    }
    const cities = [0, 1].map((p) => world.cities.filter((c) => c.owner === p && !c.ruined).length);
    if (LOG) console.log(`SUMMARY ai match: ${Math.round(world.time)} s; cities ${cities.join(', ')}; Town Hall sites ${JSON.stringify(founded)}; refused too far ${refused.length}`);
    for (const p of [0, 1]) expect(cities[p]).toBeGreaterThanOrEqual(2);
    // A Town Hall site adds no land until it is finished, so its gap is the gap the founding rule read.
    for (const f of founded) expect(f.gap).toBeLessThanOrEqual(FOUND_REACH);
    expect(refused).toHaveLength(0);
  }, 300_000);
});
