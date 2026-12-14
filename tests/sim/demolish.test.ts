// Delete (play-test round 11, sim/demolish): an own building is razed quietly, comes down over
// COLLAPSE_TIME and leaves no ruin; a site refunds what Cancel would; a finished Town Hall, another
// player's building and wall pieces are refused; a coming-down foundation is no Rebuild foundation;
// dismissed squads die one by one over DISMISS_SPREAD with no kill credit.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import type { BuildingTypeId } from '../../src/data/buildings';
import { foundationsOf } from '../../src/sim/capture/rebuild';
import { collapseOf, COLLAPSE_TIME, deleteProblem, DISMISS_SPREAD, dismissed } from '../../src/sim/demolish';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function econWorld(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions.push(
    { id: 0, name: 'Westmarch', x: size * 0.25, z: size * 0.75 },
    { id: 1, name: 'Eastreach', x: size * 0.75, z: size * 0.25 },
  );
  // Both sides human: no AI orders in the way.
  const players = PLAYERS.map((p) => ({ ...p, isHuman: true }));
  const world = new World(map, { players, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

function run(world: World, seconds: number, log: SimEvent[] = []): SimEvent[] {
  let seq = world.events.lastSeq;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
    });
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;
const townHall = (world: World, p: number): Building => world.getBuilding(capitalOf(world, p).townHall)!;
const local = (b: Building, lx: number, lz: number): { x: number; z: number } => localToWorld(b, b.rot, lx, lz);

function built(world: World, p: number, type: BuildingTypeId, lx: number, lz: number): Building {
  const th = townHall(world, p);
  const at = local(th, lx, lz);
  const b = placeBuilding(world, p, type, at.x, at.z, th.rot, th.city, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

describe('delete a building', () => {
  it('razes it quietly, refunds nothing, and takes it away with no ruin after the collapse', () => {
    const world = econWorld();
    const ps = world.player(0);
    const b = built(world, 0, 'barracks', 0, 34);
    expect(b.state).toBe('done');
    expect(world.map.nav.isWalkable(b.x, b.z)).toBe(false);
    const before = { ...ps.resources };
    world.issue({ kind: 'deleteBuilding', player: 0, building: b.id });
    const log = run(world, 0.05);
    // Razed at once (it stops working, its footprint opens) but no buildingRazed: a buildingDeleted.
    expect(b.state).toBe('razed');
    expect(world.map.nav.isWalkable(b.x, b.z)).toBe(true);
    expect(ofKind(log, 'buildingRazed')).toHaveLength(0);
    expect(ofKind(log, 'buildingDeleted')).toEqual([expect.objectContaining({ building: b.id, owner: 0 })]);
    expect(ps.resources.timber).toBeCloseTo(before.timber, 6);
    const c = collapseOf(world, b.id)!;
    expect(c.end - c.start).toBe(COLLAPSE_TIME);
    expect(c.site).toBe(false);
    expect(deleteProblem(world, 0, b)).toBe('Already coming down');

    run(world, COLLAPSE_TIME - 0.5);
    expect(world.getBuilding(b.id)).toBe(b);
    run(world, 0.6);
    expect(world.getBuilding(b.id)).toBeUndefined();
    expect(collapseOf(world, b.id)).toBeUndefined();
    expect(world.buildings.some((x) => x.id === b.id)).toBe(false);
  });

  it('refunds a site like Cancel: all of it before work starts', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'market', x: p.x, z: p.z, rot: th.rot });
    run(world, 0.05);
    const site = world.buildings.find((b) => b.type === 'market')!;
    expect(site.state).toBe('site');
    const paid = ps.resources.timber;
    world.issue({ kind: 'deleteBuilding', player: 0, building: site.id });
    run(world, 0.05);
    expect(ps.resources.timber).toBe(paid + 150);
    expect(collapseOf(world, site.id)!.site).toBe(true);
    run(world, COLLAPSE_TIME + 0.1);
    expect(world.getBuilding(site.id)).toBeUndefined();
    // Refunded once only.
    expect(ps.resources.timber).toBe(paid + 150);
  });

  it('refuses a finished Town Hall, an enemy building and a wall piece', () => {
    const world = econWorld();
    const th = townHall(world, 0);
    expect(deleteProblem(world, 0, th)).toBe('A city cannot lose its Town Hall');
    world.issue({ kind: 'deleteBuilding', player: 0, building: th.id });
    const log = run(world, 0.05);
    expect(th.state).toBe('done');
    expect(ofKind(log, 'refused')).toEqual([expect.objectContaining({ owner: 0, reason: 'A city cannot lose its Town Hall' })]);

    const theirs = built(world, 1, 'barracks', 0, 34);
    expect(deleteProblem(world, 0, theirs)).toBe('Not your building');
    world.issue({ kind: 'deleteBuilding', player: 0, building: theirs.id });
    run(world, 0.05);
    expect(theirs.state).toBe('done');

    const wall = { ...built(world, 0, 'library', 0, 34), type: 'wall' as BuildingTypeId };
    expect(deleteProblem(world, 0, wall)).toMatch(/ring/);
  });

  it('stops its workers and keeps the coming-down foundation out of Rebuild', () => {
    const world = econWorld();
    const b = built(world, 0, 'barracks', 0, 34);
    const lib = built(world, 0, 'library', 30, 34);
    const crew = world.spawnSquad(0, 'jp_citizen', local(townHall(world, 0), 0, 20), 0);
    world.issue({ kind: 'work', player: 0, squadIds: [crew.id], building: b.id });
    run(world, 0.1);
    // A finished barracks takes no workers; a hit library does (repair). Here: put him on the books by hand.
    b.workers.push(crew.id);
    crew.job = { kind: 'build', building: b.id };
    world.issue({ kind: 'deleteBuilding', player: 0, building: b.id });
    run(world, 0.05);
    expect(b.workers).toHaveLength(0);
    expect(crew.job).toBeNull();
    // A foundation razed by fire is offered for Rebuild; the deleted one is not.
    const city = capitalOf(world, 0);
    expect(foundationsOf(world, city, []).map((x) => x.id)).not.toContain(b.id);
    lib.integrity = 0;
    lib.state = 'razed';
    expect(foundationsOf(world, city, []).map((x) => x.id)).toContain(lib.id);
  });
});

describe('delete squads', () => {
  it('kills each soldier over a short spread, with no kill credit, and leaves the bodies', () => {
    const world = econWorld();
    const th = townHall(world, 0);
    const sq: Squad = world.spawnSquad(0, 'eg_fatimid_spear', local(th, 0, 40), th.rot);
    const foe: Squad = world.spawnSquad(1, 'eg_fatimid_spear', local(th, 0, 120), th.rot);
    const men = sq.soldiers.length;
    expect(men).toBeGreaterThan(4);
    const lostBefore = world.player(0).stats.lost;
    world.issue({ kind: 'deleteSquads', player: 0, squadIds: [sq.id, foe.id] });
    const log = run(world, 0.05);
    expect(dismissed(world, sq)).toBe(true);
    // Another player's squad in the list is left alone.
    expect(dismissed(world, foe)).toBe(false);
    run(world, DISMISS_SPREAD + 0.2, log);
    const deaths = ofKind(log, 'death').filter((e) => e.squad === sq.id);
    expect(deaths).toHaveLength(men);
    for (const d of deaths) expect(d.cause).toBe('attrition');
    // Spread out: not all on one tick.
    expect(new Set(deaths.map((d) => d.tick)).size).toBeGreaterThan(3);
    expect(ofKind(log, 'squadDestroyed').some((e) => e.squad === sq.id)).toBe(true);
    expect(world.getSquad(sq.id)).toBeUndefined();
    expect(foe.soldiers.every((s) => s.alive)).toBe(true);
    for (const p of world.playerStates) expect(p.stats.kills).toBe(0);
    expect(world.player(0).stats.lost).toBe(lostBefore + men);
    // Bodies stay where they fell.
    for (const so of sq.soldiers) {
      expect(so.alive).toBe(false);
      expect(so.diedAt).toBeGreaterThanOrEqual(0);
    }
  });
});
