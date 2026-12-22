// Play-test round 12: capitals are captured, not destroyed. The AI's taunt for taking a capital speaks of
// a capture, and the loser's own defeat message wins over "city lost".

import { describe, expect, it } from 'vitest';
import { CAPTURE } from '../../src/data/forts';
import { NATIONS, type NationId } from '../../src/data/nations';
import { DAM } from '../../src/data/objectives';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { Messenger } from '../../src/sim/ai/military/messages';
import type { Mil } from '../../src/sim/ai/military/ctx';
import { flipCity, hallBreached } from '../../src/sim/capture';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { setupObjectives } from '../../src/sim/objectives';
import { razeBuilding } from '../../src/sim/structures';
import type { SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity } from './fortsHelpers';
import { flatMap, PLAYERS } from './helpers';

/** A Messenger for `me` in `world` that speaks for `nation`, and an rng that picks line `pick` (first by default). */
function messenger(world: World, me: number, nation: NationId = 'rome', pick = 0): Messenger {
  const m = { world, me, nation, rng: { int: (a: number, b: number) => Math.min(a + pick, b) } } as unknown as Mil;
  return new Messenger(m);
}

describe('AI messages on a captured capital', () => {
  it('the captor taunts about the capture, the loser says only its defeat', () => {
    const world = new World(flatMap(480), { players: PLAYERS, seed: 2 });
    addCity(world, 0, 80, 80);
    const capital = addCity(world, 1, 400, 400);
    const captor = messenger(world, 0);
    const loser = messenger(world, 1);
    const seq = world.events.lastSeq;
    flipCity(world, capital, 0);
    world.events.forEachSince(seq, (e: SimEvent) => {
      captor.onEvent(e);
      loser.onEvent(e);
    });
    captor.flush();
    loser.flush();
    expect(captor.said).toEqual([`${capital.name} is a province of Rome now.`]);
    expect(loser.said).toEqual(['The eagle falls. Rule well, for Rome remembers.']);
    expect(world.player(1).defeated).toBe(true);
  });
});

describe('capital capture lines are public', () => {
  it('every capitalTaken line speaks of the loser in the third person (any player may read it)', () => {
    for (const nation of Object.keys(NATIONS) as NationId[]) {
      for (const pick of [0, 1]) {
        const world = new World(flatMap(480), { players: PLAYERS, seed: 2 });
        addCity(world, 0, 80, 80);
        const capital = addCity(world, 1, 400, 400);
        const captor = messenger(world, 0, nation, pick);
        const seq = world.events.lastSeq;
        flipCity(world, capital, 0);
        world.events.forEachSince(seq, (e: SimEvent) => captor.onEvent(e));
        captor.flush();
        expect(captor.said.length).toBe(1);
        expect(captor.said[0]).toContain(capital.name);
        expect(captor.said[0]).not.toMatch(/your/i);
      }
    }
  });
});

describe('a dam flood on a capital', () => {
  it('breaks its Town Hall at the floor and never razes it', () => {
    const NEUTRAL = 2;
    const players: PlayerInfo[] = [...PLAYERS, { id: NEUTRAL, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];
    const map = flatMap(640);
    const world = new World(map, { players, seed: 6 });
    for (const p of world.players) setupSkirmishPlayer(world, p.id);
    for (const ps of world.playerStates) ps.governor = 'off';
    const city = world.getCity(world.player(1).capital)!;
    const th = world.getBuilding(city.townHall)!;
    expect(city.capital).toBe(true);
    // The flood zone covers the capital's Town Hall.
    const half = Math.max(th.w, th.d) + 4;
    const res = map.heightRes;
    const vertices: number[] = [];
    for (let iz = Math.round((th.z - half) / res); iz <= Math.round((th.z + half) / res); iz++) {
      for (let ix = Math.round((th.x - half) / res); ix <= Math.round((th.x + half) / res); ix++) vertices.push(iz * map.hw + ix);
    }
    const damX = th.x + 70;
    const damZ = th.z - 70;
    map.flood = { damX, damZ, damRot: 0, vertices, depth: 1.2 };
    map.sites = [{ kind: 'dam', x: damX, z: damZ, rot: 0, nation: '' }];
    setupObjectives(world);
    const dam = world.objectives.find((o) => o.kind === 'dam')!;
    const log: SimEvent[] = [];
    let seq = world.events.lastSeq;
    razeBuilding(world, world.getBuilding(dam.building)!);
    for (let t = 0; t < Math.round((DAM.floodDelay + 0.5) * 20); t++) {
      world.step();
      seq = world.events.forEachSince(seq, (e) => log.push(e));
    }
    expect(log.some((e) => e.kind === 'damBroken')).toBe(true);
    // The hall stands at its floor, broken, and the city is still the owner's capital.
    expect(th.state).toBe('done');
    expect(th.integrity).toBeCloseTo(CAPTURE.hallBreakShare * th.maxIntegrity, 6);
    expect(log.some((e) => e.kind === 'hallBroken' && e.city === city.id)).toBe(true);
    expect(log.some((e) => e.kind === 'buildingRazed' && e.building === th.id)).toBe(false);
    expect(hallBreached(world, city)).toBe(true);
    expect(city.owner).toBe(1);
    expect(city.capital).toBe(true);
    expect(world.player(1).defeated).toBe(false);
  });
});
