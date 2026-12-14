// Nav regions (play-test round 10, perf): exact connected regions kept up to date through edits, and
// findPath sending a mover with an unreachable goal straight to the reachable cell nearest it.

import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { NavGrid } from '../../src/sim/nav/NavGrid';
import { Regions, type PassRule } from '../../src/sim/nav/regions';

/** Truth: 4-connected flood fill over open cells. */
function component(speed: Uint8Array, cols: number, rows: number, from: number): Int32Array {
  const mark = new Int32Array(cols * rows);
  if (speed[from] === 0) return mark;
  const queue = [from];
  mark[from] = 1;
  while (queue.length > 0) {
    const i = queue.pop()!;
    const x = i % cols;
    const z = (i - x) / cols;
    for (const [nx, nz] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]] as const) {
      if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
      const n = nz * cols + nx;
      if (mark[n] === 1 || speed[n] === 0) continue;
      mark[n] = 1;
      queue.push(n);
    }
  }
  return mark;
}

describe('nav regions', () => {
  it.each([11, 12, 13])('stay exact through random openings and closings (walls, pockets, forests), seed %i', (seed) => {
    const cols = 48;
    const rows = 40;
    const n = cols * rows;
    const rng = new Rng(seed);
    const speed = new Uint8Array(n).fill(255);
    // A forest-like start: a quarter of the cells shut.
    for (let i = 0; i < n; i++) if (rng.next() < 0.25) speed[i] = 0;
    const rule: PassRule = { speed, gates: null, mine: 0, ditch: null };
    const reg = new Regions(cols, rows);
    reg.rebuild(rule);
    let rebuilds = 0;
    for (let step = 0; step < 3000; step++) {
      // Mostly single cells (trees), sometimes a wall line.
      const cells: number[] = [];
      const x = Math.floor(rng.next() * cols);
      const z = Math.floor(rng.next() * rows);
      if (rng.next() < 0.05) {
        const len = 3 + Math.floor(rng.next() * 20);
        const horiz = rng.next() < 0.5;
        for (let k = 0; k < len; k++) {
          const cx = horiz ? x + k : x;
          const cz = horiz ? z : z + k;
          if (cx < cols && cz < rows) cells.push(cz * cols + cx);
        }
      } else cells.push(z * cols + x);
      const shut = rng.next() < 0.5;
      for (const i of cells) speed[i] = shut ? 0 : 255;
      for (const i of cells) reg.sync(rule, i);
      if (reg.stale) {
        reg.rebuild(rule);
        rebuilds++;
      }
      if (step % 10 === 0) {
        const a = Math.floor(rng.next() * n);
        const truth = component(speed, cols, rows, a);
        for (let b = 0; b < n; b++) expect(reg.same(a, b)).toBe(truth[b] === 1 && speed[a] !== 0);
      }
    }
    // Splits are settled where they happen: no full rebuild.
    expect(rebuilds).toBe(0);
  });

  it('send a mover whose goal is behind a closed ring to the nearest reachable cell, without a full search', () => {
    const nav = new NavGrid(200, 200, 1);
    // A walled square from 120 to 160 with a gate of player 1 in its west side.
    const wall: number[] = [];
    const gate: number[] = [];
    for (let k = 120; k <= 160; k++) {
      for (const [x, z] of [[k, 120], [k, 160], [120, k], [160, k]] as const) {
        if (x === 120 && z >= 139 && z <= 141) gate.push(nav.index(x, z));
        else wall.push(nav.index(x, z));
      }
    }
    nav.addObstacle(wall);
    nav.setGate(gate, 1);
    const from = { x: 10.5, z: 140.5 };
    const goal = { x: 140.5, z: 140.5 };
    // Player 0: the gate is shut, so the path ends outside the ring, at the open ground nearest the goal.
    const outside = (p: { x: number; z: number }): boolean => p.x < 120 || p.x > 161 || p.z < 120 || p.z > 161;
    nav.mover = 0;
    const path = nav.findPath(from, goal)!;
    const shutExpanded = nav.lastExpanded;
    const end = path[path.length - 1]!;
    expect(outside(end)).toBe(true);
    expect(Math.hypot(end.x - goal.x, end.z - goal.z)).toBeLessThan(21);
    expect(shutExpanded).toBeLessThan(2000);
    // Player 1 walks through its own gate to the goal.
    nav.mover = 1;
    const own = nav.findPath(from, goal)!;
    expect(own[own.length - 1]).toEqual(goal);
    // The gate opens to everyone once removed; a later wall piece closes the gap again.
    nav.mover = 0;
    nav.setGate(gate, -1);
    expect(nav.findPath(from, goal)!.at(-1)).toEqual(goal);
    nav.addObstacle(gate);
    const again = nav.findPath(from, goal)!;
    expect(outside(again.at(-1)!)).toBe(true);
    expect(nav.lastExpanded).toBeLessThan(2000);
    nav.mover = -1;
  });

  it('give the same paths when edits arrive one by one or the regions start fresh', () => {
    const make = (): NavGrid => {
      const nav = new NavGrid(80, 80, 1);
      for (let z = 10; z < 70; z++) nav.setCell(40, z, 0);
      return nav;
    };
    const a = make();
    const b = make();
    const from = { x: 5.5, z: 40.5 };
    const goal = { x: 70.5, z: 40.5 };
    a.findPath(from, goal);
    // Close the gaps top and bottom: the east half is cut off.
    const cut: number[] = [];
    for (let z = 0; z < 10; z++) cut.push(a.index(40, z));
    for (let z = 70; z < 80; z++) cut.push(a.index(40, z));
    a.addObstacle(cut);
    b.addObstacle(cut);
    const pa = a.findPath(from, goal);
    const pb = b.findPath(from, goal);
    expect(pa).toEqual(pb);
    expect(pa!.at(-1)!.x).toBeLessThan(40);
    // Fell a "tree" in the wall: a way through opens.
    a.setTerrainSpeed(a.index(40, 40), 255);
    b.setTerrainSpeed(b.index(40, 40), 255);
    expect(a.findPath(from, goal)).toEqual(b.findPath(from, goal));
    expect(a.findPath(from, goal)!.at(-1)).toEqual(goal);
  });
});
