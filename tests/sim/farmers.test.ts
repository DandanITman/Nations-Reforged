// Farmers in their field (play-test round 11: "a farmer is always stuck in the farm house"). Farm work
// spots lie on row lanes in the crop area, clear of the hut corner; at work a farmer tends his lane
// stop by stop, and the field yields as it did when he stood still.

import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { GATHER_RATE } from '../../src/data/resources';
import { civilPhase, setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { fieldStop, spotPosition, TEND_PERIOD, TEND_STOPS, tendStop } from '../../src/sim/economy/work';
import type { Building, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

// The farm model's hut corner and Egypt's canal (render/buildings/kit/works.ts FARM_HUT_X, FARM_HUT_Z,
// FARM_CANAL_X), copied here so the sim does not import render code.
const HUT_X = -2.5;
const HUT_Z = 2.5;
const CANAL_X = 4.9;

function econWorld(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions.push({ id: 0, name: 'Westmarch', x: size * 0.25, z: size * 0.75 }, { id: 1, name: 'Eastreach', x: size * 0.75, z: size * 0.25 });
  const world = new World(map, { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

function toLocal(b: Building, x: number, z: number): { lx: number; lz: number } {
  const dx = x - b.x;
  const dz = z - b.z;
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

/** True when a local point stands in or right at the hut corner (0.5 m margin), or off the crop area. */
function offField(p: { lx: number; lz: number }): boolean {
  const inHut = p.lx < HUT_X + 0.5 && p.lz > HUT_Z - 0.5;
  return inHut || Math.abs(p.lx) > 6.1 || Math.abs(p.lz) > 6.1 || p.lx > CANAL_X - 0.5;
}

/** A finished farm on the capital's first slot, with the governor off and two citizens sent to it. */
function farmWithFarmers(seed = 1): { world: World; farm: Building; farmers: Squad[] } {
  const world = econWorld(seed);
  world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
  const city = world.getCity(world.player(0).capital)!;
  const slot = city.farmSlots[0]!;
  const farm = placeBuilding(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id, false);
  finishBuilding(world, econOf(world), farm);
  slot.building = farm.id;
  const farmers = world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').slice(0, BUILDINGS.farm.workers);
  world.issue({ kind: 'work', player: 0, squadIds: farmers.map((s) => s.id), building: farm.id });
  return { world, farm, farmers };
}

const posOf = (sq: Squad): { x: number; z: number } => sq.soldiers.find((s) => s.alive)!.pos;

describe('farmers', () => {
  it('lays every farm work spot and every tending stop on the field, clear of the hut', () => {
    const world = econWorld();
    const city = world.getCity(world.player(0).capital)!;
    const slot = city.farmSlots[0]!;
    const farm = placeBuilding(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id, false);
    const out = { x: 0, z: 0 };
    for (let k = 0; k < 8; k++) {
      spotPosition(world, farm, k, out);
      expect(offField(toLocal(farm, out.x, out.z)), `spot ${k}`).toBe(false);
      for (let n = 0; n < TEND_STOPS; n++) {
        fieldStop(world, farm, k, n, out);
        expect(offField(toLocal(farm, out.x, out.z)), `spot ${k} stop ${n}`).toBe(false);
      }
    }
  });

  it('walks a lane up and back, a stop every TEND_PERIOD seconds, spots out of step', () => {
    const seq = Array.from({ length: 8 }, (_, i) => tendStop(i * TEND_PERIOD + 0.1, 0));
    expect(seq).toEqual([0, 1, 2, 3, 2, 1, 0, 1]);
    expect(tendStop(0.1, 1)).not.toBe(tendStop(0.1, 0));
  });

  it('keeps farmers on the field and out of the hut, tending more than one stop', () => {
    const { world, farm, farmers } = farmWithFarmers();
    const seen = farmers.map(() => new Set<string>());
    let working = 0;
    for (let t = 0; t < 20 * 180; t++) {
      world.step();
      if (t % 10 !== 0) continue;
      farmers.forEach((sq, i) => {
        if (civilPhase(world, sq) !== 'working') return;
        working++;
        const p = toLocal(farm, posOf(sq).x, posOf(sq).z);
        expect(offField(p), `farmer ${i} at ${p.lx.toFixed(2)}, ${p.lz.toFixed(2)}`).toBe(false);
        seen[i]!.add(`${Math.round(p.lx)},${Math.round(p.lz)}`);
      });
    }
    expect(working).toBeGreaterThan(500);
    // Each farmer stood (and hoed) at several places along his row.
    for (const s of seen) expect(s.size).toBeGreaterThanOrEqual(TEND_STOPS);
  });

  it('yields food at the same steady rate as a farmer standing still', () => {
    const { world, farmers } = farmWithFarmers();
    const ps = world.player(0);
    const step = (s: number): void => {
      for (let t = 0; t < s * 20; t++) world.step();
    };
    step(30);
    expect(farmers.every((sq) => civilPhase(world, sq) === 'working')).toBe(true);
    const a = ps.stats.gathered.food;
    step(240);
    // Two farmers at GATHER_RATE.food each (before round 11 too: 33.6 food per 20 s once at work).
    expect(ps.stats.gathered.food - a).toBeCloseTo(240 * 2 * GATHER_RATE.food, 0);
  });

  it('is deterministic', () => {
    const run = (): string => {
      const { world, farmers } = farmWithFarmers(3);
      for (let t = 0; t < 20 * 90; t++) world.step();
      return farmers.map((sq) => `${posOf(sq).x.toFixed(4)},${posOf(sq).z.toFixed(4)}`).join(' ') + ` ${world.player(0).stats.gathered.food}`;
    };
    expect(run()).toBe(run());
  });
});
