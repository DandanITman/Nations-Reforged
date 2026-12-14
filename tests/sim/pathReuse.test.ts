// Path reuse in the army brain's moveTo (play-test round 13, armies/drive.ts): a new goal near the end of
// the path a squad already walks takes over that path without a search, and a goal its region cannot
// reach is remembered until the nav grid changes in a way that matters.

import { describe, expect, it, vi } from 'vitest';
import { moveTo } from '../../src/sim/armies/drive';
import { armiesOf, startTick } from '../../src/sim/armies/state';
import { Regions } from '../../src/sim/nav/regions';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

/** A long wall with one gap, so paths round it cost a real search. */
function walled(seed: number): World {
  const world = new World(flatMap(400), { players: PLAYERS, seed });
  for (let z = 0; z < 180; z++) world.map.nav.setCell(100, z, 0);
  return world;
}

describe('moveTo path reuse', () => {
  it('a goal drifting near the end of the current path reuses it: no new search', () => {
    const world = walled(1);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const st = armiesOf(world);
    const nav = world.map.nav;
    const spy = vi.spyOn(nav, 'findPath');
    startTick(world, st);
    expect(moveTo(world, st, sq, 300, 60, Number.NaN)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    const path = sq.path;
    const legs = path.length;
    expect(legs).toBeGreaterThan(1);
    // The goal drifts a few meters at a time (a moving rally point, a slot in a shifting line).
    let gx = 300;
    for (let i = 0; i < 5; i++) {
      for (let t = 0; t < 10; t++) world.step(SIM_DT);
      startTick(world, st);
      gx += 6;
      expect(moveTo(world, st, sq, gx, 60, Number.NaN)).toBe(true);
      expect(sq.order.kind).toBe('move');
    }
    expect(spy).toHaveBeenCalledTimes(1);
    // Same path, its end moved onto the new goal.
    expect(sq.path).toBe(path);
    const end = sq.path[sq.path.length - 1]!;
    expect(end.x).toBeCloseTo(gx, 5);
    expect(end.z).toBeCloseTo(60, 5);
    if (sq.order.kind === 'move') expect(sq.order.target.x).toBeCloseTo(gx, 5);
    // It still gets there.
    for (let t = 0; t < 6000 && sq.order.kind === 'move'; t++) world.step(SIM_DT);
    expect(Math.hypot(sq.anchor.x - gx, sq.anchor.z - 60)).toBeLessThan(0.5);
    spy.mockRestore();
  });

  it('a goal far from the end of the path, or a changed grid, searches again', () => {
    const world = walled(2);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const st = armiesOf(world);
    const nav = world.map.nav;
    const spy = vi.spyOn(nav, 'findPath');
    startTick(world, st);
    moveTo(world, st, sq, 300, 60, Number.NaN);
    expect(spy).toHaveBeenCalledTimes(1);
    world.step(SIM_DT);
    startTick(world, st);
    moveTo(world, st, sq, 300, 120, Number.NaN);
    expect(spy).toHaveBeenCalledTimes(2);
    world.step(SIM_DT);
    // A footprint somewhere bumps the nav version: the path is planned again.
    nav.setCell(5, 390, 0);
    nav.version++;
    startTick(world, st);
    moveTo(world, st, sq, 300, 127, Number.NaN);
    expect(spy).toHaveBeenCalledTimes(3);
    spy.mockRestore();
  });

  it('an unreachable goal is remembered for its region until the grid change matters', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 3 });
    const nav = world.map.nav;
    // A closed ring round (300, 300): nothing outside reaches its middle.
    const ring: number[] = [];
    for (let cx = 140; cx <= 160; cx++) for (let cz = 140; cz <= 160; cz++) if (cx === 140 || cx === 160 || cz === 140 || cz === 160) ring.push(nav.index(cx, cz));
    nav.addObstacle(ring);
    const sq = [0, 1, 2, 3].map((i) => world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60 + i * 20, z: 60 }, 0));
    const st = armiesOf(world);
    // The search for the reachable cell nearest an unreachable goal (regions.ts).
    const spy = vi.spyOn(Regions.prototype, 'nearestTo');
    startTick(world, st);
    moveTo(world, st, sq[0]!, 300, 300, Number.NaN);
    const o0 = sq[0]!.order;
    if (o0.kind !== 'move') throw new Error('no move');
    expect(Math.hypot(o0.target.x - 300, o0.target.z - 300)).toBeGreaterThan(10);
    expect(spy).toHaveBeenCalledTimes(1);
    // Another squad of the region sent there goes to the same end point, without looking again.
    moveTo(world, st, sq[1]!, 300, 300, Number.NaN);
    const o1 = sq[1]!.order;
    if (o1.kind !== 'move') throw new Error('no move');
    expect(o1.target.x).toBeCloseTo(o0.target.x, 6);
    expect(o1.target.z).toBeCloseTo(o0.target.z, 6);
    expect(spy).toHaveBeenCalledTimes(1);
    // A change elsewhere on the grid does not matter (the entry is checked once on the new grid).
    nav.addObstacle([nav.index(5, 5)]);
    world.step(SIM_DT);
    startTick(world, st);
    moveTo(world, st, sq[2]!, 300, 300, Number.NaN);
    const o2 = sq[2]!.order;
    if (o2.kind !== 'move') throw new Error('no move');
    expect(o2.target.x).toBeCloseTo(o0.target.x, 6);
    expect(spy).toHaveBeenCalledTimes(2);
    // Opening the ring does: the next order walks inside.
    nav.removeObstacle(ring);
    world.step(SIM_DT);
    startTick(world, st);
    moveTo(world, st, sq[3]!, 300, 300, Number.NaN);
    const o3 = sq[3]!.order;
    if (o3.kind !== 'move') throw new Error('no move');
    expect(Math.hypot(o3.target.x - 300, o3.target.z - 300)).toBeLessThan(1);
    spy.mockRestore();
  });

  it('an unreachable goal whose region gains a nearer cell goes to the new nearest point', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 5 });
    const nav = world.map.nav;
    const ringCells = (lo: number, hi: number): number[] => {
      const out: number[] = [];
      for (let cx = lo; cx <= hi; cx++) for (let cz = lo; cz <= hi; cz++) if (cx === lo || cx === hi || cz === lo || cz === hi) out.push(nav.index(cx, cz));
      return out;
    };
    // Two rings round (300, 300); the outer one opens later, the inner one stays shut.
    const outer = ringCells(140, 160);
    nav.addObstacle(outer);
    nav.addObstacle(ringCells(146, 154));
    const sq = [0, 1].map((i) => world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60 + i * 20, z: 60 }, 0));
    const st = armiesOf(world);
    startTick(world, st);
    moveTo(world, st, sq[0]!, 300, 300, Number.NaN);
    const o0 = sq[0]!.order;
    if (o0.kind !== 'move') throw new Error('no move');
    const far = Math.hypot(o0.target.x - 300, o0.target.z - 300);
    // A gap in the outer ring: the goal is still out of reach, but the space between the rings is not.
    nav.removeObstacle([nav.index(140, 150), nav.index(140, 151)]);
    world.step(SIM_DT);
    startTick(world, st);
    moveTo(world, st, sq[1]!, 300, 300, Number.NaN);
    const o1 = sq[1]!.order;
    if (o1.kind !== 'move') throw new Error('no move');
    expect(Math.hypot(o1.target.x - 300, o1.target.z - 300)).toBeLessThan(far - 4);
  });

  it('the same orders give the same paths with and without a warm cache (deterministic)', () => {
    const play = (): number[] => {
      const world = walled(4);
      const st = armiesOf(world);
      const squads = [0, 1, 2].map((i) => world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40 + i * 15, z: 50 }, 0));
      const out: number[] = [];
      for (let think = 0; think < 6; think++) {
        startTick(world, st);
        for (const sq of squads) moveTo(world, st, sq, 300 + think * 5, 60 + sq.id, Number.NaN);
        for (let t = 0; t < 15; t++) world.step(SIM_DT);
      }
      for (const sq of squads) out.push(sq.anchor.x, sq.anchor.z, ...sq.path.flatMap((p) => [p.x, p.z]));
      return out;
    };
    expect(play()).toEqual(play());
  });
});
