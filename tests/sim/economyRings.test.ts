// Wall ring builders (docs/TECH.md section 31): a builder that finishes a piece moves on to the
// nearest unfinished piece of the same ring, the governor puts at most RING_BUILDERS on one ring
// (spread over its pieces), and a 30-piece ring builds clearly faster than before this change.

import { describe, expect, it } from 'vitest';
import { setFootprint } from '../../src/sim/cities';
import { civilPhase, countJobs, setupSkirmishPlayer } from '../../src/sim/economy';
import { spawnFor } from '../../src/sim/economy/players';
import { RING_BUILDERS } from '../../src/sim/economy/tuning';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, City, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

// ---- Fixtures ----

function econWorld(seed = 1): World {
  const world = new World(flatMap(480), { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;
const citizensOf = (world: World, p: number): Squad[] => world.squads.filter((s) => s.owner === p && s.type.role === 'citizen');

/** More citizens for player 0, by its Town Hall. */
function hire(world: World, n: number): void {
  const th = world.getBuilding(capitalOf(world, 0).townHall)!;
  const type = citizensOf(world, 0)[0]!.type.id;
  for (let i = 0; i < n; i++) spawnFor(world, 0, type, th.x + 8 + (i % 4) * 2, th.z + 12 + Math.floor(i / 4) * 2, 0);
}

/** One wall piece site of `ring`, as Fortify places it (era 1 wood: 2 worker-seconds per meter, 12 m for towers and gates). */
function piece(world: World, p: number, city: number, ring: number, type: 'wall' | 'gate' | 'tower', x: number, z: number, rot: number): Building {
  const w = type === 'wall' ? 8 : type === 'gate' ? 6 : 5;
  const d = type === 'wall' ? 2 : type === 'gate' ? 4 : 5;
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner: p,
    city,
    x,
    z,
    rot,
    state: 'site',
    progress: 0,
    integrity: 50,
    maxIntegrity: 500,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
    w,
    d,
    fort: { ring, layout: 'tight', era: 1, material: 'wood', buildTime: 2 * (type === 'wall' ? w : 12), paid: { timber: 40 }, weapon: type === 'tower' ? 'arrows' : null, height: 4 },
  };
  world.addBuilding(b);
  setFootprint(world, b, true);
  return b;
}

/** A ring of `n` pieces at radius `r` round player `p`'s capital: a tower every 5th piece, gates at 7 and 22, walls between. */
function ring(world: World, p: number, n: number, r: number, id = 1): Building[] {
  const city = capitalOf(world, p);
  const out: Building[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const type = i % 15 === 7 ? 'gate' : i % 5 === 0 ? 'tower' : 'wall';
    out.push(piece(world, p, city.id, id, type, city.x + Math.sin(a) * r, city.z + Math.cos(a) * r, a));
  }
  return out;
}

const ringJobs = (world: World, pieces: Building[]): number => pieces.reduce((n, b) => n + countJobs(world, b, 'build'), 0);

// ---- Rules ----

describe('wall ring builders', () => {
  it('a builder that finishes a piece takes the nearest unfinished piece of the same ring next', () => {
    const world = econWorld();
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    const pieces = ring(world, 0, 30, 50);
    // A piece of another ring right next to the first tower is not its next piece.
    const t0 = pieces[0]!;
    const other = piece(world, 0, t0.city, 2, 'wall', t0.x + 6, t0.z + 4, 0);
    const builder = citizensOf(world, 0)[0]!;
    world.issue({ kind: 'work', player: 0, squadIds: [builder.id], building: t0.id });
    let t = 0;
    for (; t < 20 * 120 && t0.state !== 'done'; t++) world.step();
    expect(t0.state).toBe('done');
    // At once, the same tick: a neighbour of the tower, not a far tower and not the other ring.
    const job = builder.job;
    expect(job?.kind).toBe('build');
    const next = job !== null && job.kind === 'build' ? job.building : -1;
    expect([pieces[1]!.id, pieces[29]!.id]).toContain(next);
    expect(next).not.toBe(other.id);
    // It keeps going along the ring.
    const first = world.getBuilding(next)!;
    for (t = 0; t < 20 * 120 && first.state !== 'done'; t++) world.step();
    expect(first.state).toBe('done');
    const again = builder.job;
    expect(again?.kind).toBe('build');
    const after = again !== null && again.kind === 'build' ? world.getBuilding(again.building)! : null;
    expect(after?.fort?.ring).toBe(1);
    expect(Math.hypot(after!.x - first.x, after!.z - first.z)).toBeLessThan(25);
  });

  it('the governor puts at most RING_BUILDERS on a ring, spread over its pieces, towers first', () => {
    const world = econWorld();
    hire(world, 6);
    const pieces = ring(world, 0, 30, 50);
    expect(citizensOf(world, 0).length).toBe(12);
    for (let t = 0; t < 45; t++) world.step();
    expect(ringJobs(world, pieces)).toBe(RING_BUILDERS);
    // Every tower has a builder before any tower gets a second one.
    const towers = pieces.filter((b) => b.type === 'tower');
    for (const b of towers) expect(countJobs(world, b, 'build')).toBeGreaterThanOrEqual(1);
    for (const b of pieces) expect(countJobs(world, b, 'build')).toBeLessThanOrEqual(2);
    const idle = citizensOf(world, 0).filter((s) => s.job === null);
    expect(idle.length).toBe(12 - RING_BUILDERS);
    // The cap holds over later runs too.
    for (let t = 0; t < 20 * 30; t++) world.step();
    expect(ringJobs(world, pieces)).toBeLessThanOrEqual(RING_BUILDERS);
  });

  it('a 30-piece ring builds clearly faster than before, with less walking', () => {
    // Measured on this scenario before the change (seed 1): 303.5 s, walking share 0.764 of the
    // builders' walking and working time. After: about 194 s and 0.59.
    const BEFORE_TIME = 303.5;
    const BEFORE_WALK = 0.764;
    const world = econWorld();
    hire(world, 2);
    const pieces = ring(world, 0, 30, 50);
    const crew = citizensOf(world, 0);
    expect(crew.length).toBe(8);
    let walk = 0;
    let work = 0;
    let t = 0;
    for (; t < 20 * 400; t++) {
      world.step();
      for (const c of crew) {
        const phase = civilPhase(world, c);
        if (phase === 'walking') walk++;
        else if (phase === 'working') work++;
      }
      if (pieces.every((b) => b.state === 'done')) break;
    }
    const seconds = t / 20;
    const share = walk / (walk + work);
    expect(pieces.every((b) => b.state === 'done')).toBe(true);
    expect(seconds).toBeLessThan(BEFORE_TIME * 0.75);
    expect(share).toBeLessThan(BEFORE_WALK - 0.1);
  });
});
