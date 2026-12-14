import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/core/math';
import { NavGrid } from '../../src/sim/nav/NavGrid';

/** 40 by 40 cells of 1 m, all open. */
const grid = (): NavGrid => new NavGrid(40, 40, 1);

/** Every leg of the path (from `from`) stays on walkable cells and never clips a blocked corner. */
function expectLegsWalkable(nav: NavGrid, from: Vec2, path: Vec2[]): void {
  let prev = from;
  for (const p of path) {
    expect(nav.lineWalkable(prev, p)).toBe(true);
    // Dense sampling as an independent check.
    const len = Math.hypot(p.x - prev.x, p.z - prev.z);
    for (let t = 0; t <= len; t += 0.05) {
      const x = prev.x + ((p.x - prev.x) * t) / len;
      const z = prev.z + ((p.z - prev.z) * t) / len;
      expect(nav.isWalkable(x, z)).toBe(true);
    }
    prev = p;
  }
}

function pathLength(from: Vec2, path: Vec2[]): number {
  let len = 0;
  let prev = from;
  for (const p of path) {
    len += Math.hypot(p.x - prev.x, p.z - prev.z);
    prev = p;
  }
  return len;
}

describe('NavGrid', () => {
  it('goes around a wall through its gap without cutting corners', () => {
    const nav = grid();
    // Wall at x = 20 from z = 0 to z = 33, gap at z = 34..39.
    for (let z = 0; z < 34; z++) nav.setCell(20, z, 0);
    const from = { x: 5.5, z: 5.5 };
    const to = { x: 35.5, z: 5.5 };
    const path = nav.findPath(from, to)!;
    expect(path).not.toBeNull();
    expect(path[path.length - 1]).toEqual(to);
    expect(path.length).toBeGreaterThanOrEqual(2);
    expectLegsWalkable(nav, from, path);
    // It must pass through the gap.
    expect(path.some((p) => p.z >= 34)).toBe(true);
    // Smoothed: few legs, close to the taut string length around the wall end.
    expect(path.length).toBeLessThanOrEqual(4);
    const taut = Math.hypot(20 - 5.5, 34 - 5.5) + Math.hypot(35.5 - 21, 34 - 5.5);
    expect(pathLength(from, path)).toBeLessThan(taut * 1.05);
  });

  it('never slips between two diagonal blocked cells', () => {
    const nav = grid();
    // One-cell-thick anti-diagonal wall across the whole grid: only corners touch.
    for (let i = 0; i < 40; i++) nav.setCell(i, 39 - i, 0);
    const from = { x: 5.5, z: 5.5 };
    const to = { x: 35.5, z: 35.5 };
    expect(nav.lineWalkable(from, to)).toBe(false);
    const path = nav.findPath(from, to)!;
    // Unreachable: the path stops on the start side of the wall, right next to it.
    const end = path[path.length - 1]!;
    expect(Math.floor(end.x) + Math.floor(end.z)).toBeLessThan(39);
    expect(Math.floor(end.x) + Math.floor(end.z)).toBe(38);
    expectLegsWalkable(nav, from, path);
  });

  it('lineWalkable rejects a line through the corner between two blocked cells', () => {
    const nav = grid();
    nav.setCell(10, 11, 0);
    nav.setCell(11, 10, 0);
    // Passes exactly through the shared corner (11, 11) of the two blocked cells' neighbours.
    expect(nav.lineWalkable({ x: 10.5, z: 10.5 }, { x: 11.5, z: 11.5 })).toBe(false);
    expect(nav.lineWalkable({ x: 9.5, z: 9.5 }, { x: 12.5, z: 12.5 })).toBe(false);
    // A line that stays clear is fine.
    expect(nav.lineWalkable({ x: 2.5, z: 2.5 }, { x: 30.5, z: 8.5 })).toBe(true);
    // Leaving the grid is never walkable.
    expect(nav.lineWalkable({ x: 2.5, z: 2.5 }, { x: -3, z: 2.5 })).toBe(false);
  });

  it('A* never steps diagonally past a blocked corner', () => {
    const nav = grid();
    // Two blocked cells meeting at a corner, with walls so the diagonal would be a shortcut.
    for (let z = 0; z <= 20; z++) nav.setCell(20, z, 0);
    for (let x = 21; x < 40; x++) nav.setCell(x, 21, 0);
    // The only link between the two pockets would be the diagonal through corner (21, 21).
    for (let z = 22; z < 40; z++) nav.setCell(20, z, 0);
    const from = { x: 30.5, z: 10.5 };
    const to = { x: 10.5, z: 30.5 };
    const path = nav.findPath(from, to)!;
    const end = path[path.length - 1]!;
    // The pocket right of x = 20 and above z = 21 is sealed: the path cannot leave it.
    expect(end.x).toBeGreaterThanOrEqual(21);
    expect(end.z).toBeLessThan(21);
  });

  it('ends at the reachable point closest to an unreachable goal', () => {
    const nav = grid();
    // A closed ring around (30, 30) with radius 4 cells.
    for (let x = 26; x <= 34; x++) {
      nav.setCell(x, 26, 0);
      nav.setCell(x, 34, 0);
    }
    for (let z = 26; z <= 34; z++) {
      nav.setCell(26, z, 0);
      nav.setCell(34, z, 0);
    }
    const from = { x: 5.5, z: 30.5 };
    const to = { x: 30.5, z: 30.5 };
    const path = nav.findPath(from, to)!;
    expect(path).not.toBeNull();
    const end = path[path.length - 1]!;
    // Closest reachable cells sit just outside the ring on the goal's row or column: the nearest
    // point of such a cell is 30.5 - 25.98 = 4.52 m from the goal.
    expect(Math.hypot(end.x - to.x, end.z - to.z)).toBeCloseTo(4.52, 2);
    expect(nav.isWalkable(end.x, end.z)).toBe(true);
    expectLegsWalkable(nav, from, path);
  });

  it('uses the nearest walkable cell when the goal cell is blocked', () => {
    const nav = grid();
    for (let z = 10; z < 20; z++) for (let x = 10; x < 20; x++) nav.setCell(x, z, 0);
    const path = nav.findPath({ x: 2.5, z: 15.5 }, { x: 12.5, z: 15.5 })!;
    const end = path[path.length - 1]!;
    expect(nav.isWalkable(end.x, end.z)).toBe(true);
    // Nearest open ground to (12.5, 15.5) is the left face of the block at x just under 10.
    expect(end.x).toBeLessThan(10);
    expect(end.x).toBeGreaterThan(9.9);
    expect(end.z).toBeCloseTo(15.5);
  });

  it('stops a goal inside a ridge at its near foot, not round on the far side (play-test round 8)', () => {
    const nav = grid();
    // A ridge at x = 15..24 the whole way down but for a gap at z = 38..39.
    for (let z = 0; z < 38; z++) for (let x = 15; x < 25; x++) nav.setCell(x, z, 0);
    const from = { x: 5.5, z: 20.5 };
    // The goal lies nearer the far face (x = 25) than the near one (x = 15).
    const path = nav.findPath(from, { x: 23.5, z: 20.5 })!;
    const end = path[path.length - 1]!;
    expect(nav.isWalkable(end.x, end.z)).toBe(true);
    expect(end.x).toBeLessThan(15);
    expect(end.x).toBeGreaterThan(14.9);
    expect(end.z).toBeCloseTo(20.5);
    expect(pathLength(from, path)).toBeLessThan(10);
    expectLegsWalkable(nav, from, path);
    // From the far side the same goal stops at the far face.
    const back = nav.findPath({ x: 35.5, z: 20.5 }, { x: 16.5, z: 20.5 })!;
    expect(back[back.length - 1]!.x).toBeGreaterThanOrEqual(25);
    expect(back[back.length - 1]!.x).toBeLessThan(25.1);
  });

  it('pulls a goal far outside the map to the nearest open edge without a full search', () => {
    const nav = new NavGrid(100, 100, 2);
    for (let i = 0; i < 100; i++) {
      for (const j of [0, 1, 98, 99]) {
        nav.setCell(i, j, 0);
        nav.setCell(j, i, 0);
      }
    }
    const from = { x: 100.5, z: 100.5 };
    for (const to of [
      { x: -150, z: 60 },
      { x: 90, z: 900 },
      { x: -500, z: -500 },
    ]) {
      const path = nav.findPath(from, to)!;
      const end = path[path.length - 1]!;
      expect(nav.isWalkable(end.x, end.z)).toBe(true);
      // The open cell nearest to the goal sits just inside the 2-cell border.
      expect(Math.min(end.x, end.z, 200 - end.x, 200 - end.z)).toBeLessThan(4.1);
      expect(nav.lastExpanded).toBeLessThan(500);
      expectLegsWalkable(nav, from, path);
    }
    // A goal that is not a number means stay.
    expect(nav.findPath(from, { x: Number.NaN, z: 5 })).toEqual([from]);
  });

  it('returns null only when the start has no walkable cell nearby', () => {
    const nav = grid();
    nav.speed.fill(0);
    expect(nav.findPath({ x: 5, z: 5 }, { x: 30, z: 30 })).toBeNull();
    // A start inside a small blocked patch still works.
    const open = grid();
    open.setCell(5, 5, 0);
    expect(open.findPath({ x: 5.5, z: 5.5 }, { x: 30, z: 30 })).not.toBeNull();
  });

  it('finds the nearest walkable point with a ring search', () => {
    const nav = grid();
    for (let z = 0; z < 40; z++) for (let x = 0; x < 30; x++) nav.setCell(x, z, 0);
    const p = nav.nearestWalkable({ x: 25.5, z: 12.2 })!;
    expect(p.x).toBeGreaterThanOrEqual(30);
    expect(p.x).toBeLessThan(30.1);
    expect(p.z).toBeCloseTo(12.2);
    expect(nav.nearestWalkable({ x: 5, z: 5 }, 10)).toBeNull();
    expect(nav.nearestWalkable({ x: 35, z: 35 })).toEqual({ x: 35, z: 35 });
  });

  it('prefers faster cells: step cost is distance over speed factor', () => {
    const nav = grid();
    // A slow band (forest, 0.25) across the direct route with a fast detour around it.
    for (let z = 5; z < 35; z++) for (let x = 15; x < 25; x++) nav.setCell(x, z, 0.25);
    const from = { x: 5.5, z: 20.5 };
    const path = nav.findPath(from, { x: 35.5, z: 20.5 })!;
    expect(path.some((p) => p.z < 5 || p.z >= 35)).toBe(true);
    // Smoothing must not pull a leg back through the slow band.
    let prev = from;
    for (const p of path) {
      const len = Math.hypot(p.x - prev.x, p.z - prev.z);
      for (let t = 0; t <= len; t += 0.05) {
        const x = prev.x + ((p.x - prev.x) * t) / len;
        const z = prev.z + ((p.z - prev.z) * t) / len;
        expect(x >= 15 && x < 25 && z >= 5 && z < 35).toBe(false);
      }
      prev = p;
    }
  });

  it('landmarks keep paths optimal (admissible heuristic)', () => {
    const nav = new NavGrid(120, 120, 2);
    // A river-like wall with two gaps.
    for (let x = 0; x < 120; x++) if (!(x >= 20 && x < 24) && !(x >= 90 && x < 96)) nav.setCell(x, 60, 0);
    for (let z = 30; z < 50; z++) nav.setCell(70, z, 0.5);
    // Near-plain A* (the tiny excess only breaks ties toward the goal).
    nav.heuristicWeight = 1.0005;
    const pairs: [Vec2, Vec2][] = [
      [{ x: 10, z: 10 }, { x: 230, z: 230 }],
      [{ x: 150, z: 20 }, { x: 140, z: 200 }],
      [{ x: 230, z: 100 }, { x: 10, z: 150 }],
    ];
    let plainNodes = 0;
    const plain = pairs.map(([a, b]) => {
      const len = pathLength(a, nav.findPath(a, b)!);
      plainNodes += nav.lastExpanded;
      return len;
    });
    nav.prepareLandmarks();
    expect(nav.landmarkCount).toBeGreaterThan(0);
    let altNodes = 0;
    const alt = pairs.map(([a, b]) => {
      const len = pathLength(a, nav.findPath(a, b)!);
      altNodes += nav.lastExpanded;
      return len;
    });
    // Equal-cost grid paths may smooth a little differently, so allow a hair of slack.
    for (let i = 0; i < pairs.length; i++) expect(Math.abs(alt[i]! - plain[i]!) / plain[i]!).toBeLessThan(0.01);
    expect(altNodes).toBeLessThan(plainNodes / 4);
  });
});
