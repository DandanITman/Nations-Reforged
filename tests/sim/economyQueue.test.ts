// Shift queue for civil units (docs/TECH.md section 32, play-test round 1): a site placed with Shift
// is paid and placed at once; citizens busy building go on to it when their work is done
// (Squad.jobQueue, economy/work.ts nextQueuedJob).

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import type { BuildingTypeId } from '../../src/data/buildings';
import { checkPlacement } from '../../src/sim/cities';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import type { Building, Command, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function econWorld(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions.push(
    { id: 0, name: 'Westmarch', x: size * 0.25, z: size * 0.75 },
    { id: 1, name: 'Eastreach', x: size * 0.75, z: size * 0.25 },
  );
  const world = new World(map, { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  // The governor would hand idle citizens new work: keep it out of the way.
  world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
  const r = world.player(0).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = 5000;
  world.step();
  return world;
}

const townHall = (world: World): Building => world.getBuilding(world.getCity(world.player(0).capital)!.townHall)!;
const citizens = (world: World): Squad[] => world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen');

function spot(world: World, type: BuildingTypeId, lx: number, lz: number): { x: number; z: number; rot: number } {
  const th = townHall(world);
  const c = localToWorld(th, th.rot, lx, lz);
  for (let r = 0; r <= 40; r += 1.5) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 1.5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = c.x + Math.cos(a) * r;
      const z = c.z + Math.sin(a) * r;
      if (checkPlacement(world, 0, type, x, z, th.rot).ok) return { x, z, rot: th.rot };
    }
  }
  throw new Error('no spot');
}

/** Place a barracks for `crew` (with Shift when `queue`), apply it, and return the new site. */
function build(world: World, crew: Squad[], lx: number, lz: number, queue = false): Building {
  const p = spot(world, 'barracks', lx, lz);
  const before = new Set(world.buildings.map((b) => b.id));
  const cmd: Extract<Command, { kind: 'build' }> = { kind: 'build', player: 0, squadIds: crew.map((s) => s.id), building: 'barracks', x: p.x, z: p.z, rot: p.rot };
  if (queue) cmd.queue = true;
  world.issue(cmd);
  world.step();
  const b = world.buildings.find((x) => !before.has(x.id));
  if (!b) throw new Error('not placed');
  return b;
}

function run(world: World, seconds: number, until?: () => boolean): void {
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    if (until?.()) return;
  }
}

describe('job queue', () => {
  it('builds a queued site after the first, then goes idle', () => {
    const world = econWorld();
    const crew = citizens(world).slice(0, 1);
    const sq = crew[0]!;
    const a = build(world, crew, 0, 30);
    const b = build(world, crew, 26, 30, true);
    // Placed and paid at once; the citizen keeps building A.
    expect(b.state).toBe('site');
    expect(sq.job).toEqual({ kind: 'build', building: a.id });
    expect(sq.jobQueue).toEqual([b.id]);
    run(world, 300, () => a.state === 'done');
    expect(a.state).toBe('done');
    expect(sq.job).toEqual({ kind: 'build', building: b.id });
    expect(sq.jobQueue).toEqual([]);
    run(world, 300, () => b.state === 'done');
    expect(b.state).toBe('done');
    world.step();
    expect(sq.job).toBeNull();
  });

  it('a queued work order starts after the build', () => {
    const world = econWorld();
    const crew = citizens(world).slice(0, 1);
    const sq = crew[0]!;
    const th = townHall(world);
    const farmAt = localToWorld(th, th.rot, -50, 70);
    const farm = placeBuilding(world, 0, 'farm', farmAt.x, farmAt.z, th.rot, th.city, false);
    finishBuilding(world, econOf(world), farm);
    const a = build(world, crew, 0, 30);
    world.issue({ kind: 'work', player: 0, squadIds: [sq.id], building: farm.id, queue: true });
    world.step();
    expect(sq.jobQueue).toEqual([farm.id]);
    run(world, 300, () => a.state === 'done');
    world.step();
    expect(sq.job).toEqual({ kind: 'gather', building: farm.id });
  });

  it('cancelling the site sends the builder on to the queued one', () => {
    const world = econWorld();
    const crew = citizens(world).slice(0, 1);
    const sq = crew[0]!;
    const a = build(world, crew, 0, 30);
    const b = build(world, crew, 26, 30, true);
    world.issue({ kind: 'cancelSite', player: 0, building: a.id });
    world.step();
    expect(world.getBuilding(a.id)).toBeUndefined();
    expect(sq.job).toEqual({ kind: 'build', building: b.id });
  });

  it('a plain build or move clears the job queue', () => {
    const world = econWorld();
    const crew = citizens(world).slice(0, 1);
    const sq = crew[0]!;
    build(world, crew, 0, 30);
    build(world, crew, 26, 30, true);
    expect(sq.jobQueue).toHaveLength(1);
    const c = build(world, crew, -26, 30);
    expect(sq.jobQueue).toHaveLength(0);
    expect(sq.job).toEqual({ kind: 'build', building: c.id });
    build(world, crew, 26, 56, true);
    expect(sq.jobQueue).toHaveLength(1);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: sq.anchor.x + 10, z: sq.anchor.z }, facing: null, frontage: null });
    world.step();
    expect(sq.job).toBeNull();
    expect(sq.jobQueue).toHaveLength(0);
  });

  it('a Shift build for a gatherer starts now', () => {
    const world = econWorld();
    const crew = citizens(world).slice(0, 1);
    const sq = crew[0]!;
    const th = townHall(world);
    const farmAt = localToWorld(th, th.rot, -50, 70);
    const farm = placeBuilding(world, 0, 'farm', farmAt.x, farmAt.z, th.rot, th.city, false);
    finishBuilding(world, econOf(world), farm);
    world.issue({ kind: 'work', player: 0, squadIds: [sq.id], building: farm.id });
    world.step();
    expect(sq.job?.kind).toBe('gather');
    const b = build(world, crew, 26, 30, true);
    expect(sq.job).toEqual({ kind: 'build', building: b.id });
    expect(sq.jobQueue).toHaveLength(0);
  });
});
