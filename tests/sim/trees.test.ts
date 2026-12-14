// Woodcutters and trees (play-test round 5, src/sim/economy/trees.ts): woodcutters chop at standing
// trees near their camp, an empty tree falls and leaves a stump whose nav cell opens, a stump in the
// forest grows back (a sapling, then a full tree) unless something is built on it, a camp with no
// tree in reach waits, and all of it replays the same.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import { checkPlacement } from '../../src/sim/cities';
import { campBare, civilPhase, setupSkirmishPlayer, TREE, TREE_SAPLING, TREE_STANDING, TREE_STUMP } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { chopTree, treesOf } from '../../src/sim/economy/trees';
import { TerrainKind } from '../../src/sim/map/types';
import type { Building, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function treeWorld(seed = 1): World {
  const map = flatMap(480);
  map.regions.push({ id: 0, name: 'Westmarch', x: 120, z: 360 }, { id: 1, name: 'Eastreach', x: 360, z: 120 });
  const world = new World(map, { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  for (const p of [0, 1]) world.issue({ kind: 'setGovernor', player: p, focus: 'off', weights: null });
  return world;
}

const run = (world: World, seconds: number): void => {
  for (let t = 0, n = Math.round(seconds * 20); t < n; t++) world.step();
};
const hall = (world: World): Building => world.getBuilding(world.getCity(world.player(0).capital)!.townHall)!;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Plant a tree the way the map does: its trunk blocks its nav cell, forest floor round it. */
function plant(world: World, x: number, z: number, scale = 1): number {
  const map = world.map;
  map.trees.push({ x, z, scale, kind: 0, rot: 0 });
  const nav = map.nav;
  nav.setCell(nav.cellX(x), nav.cellZ(z), 0);
  const res = map.heightRes;
  for (let iz = Math.floor(z / res) - 1; iz <= Math.ceil(z / res) + 1; iz++) {
    for (let ix = Math.floor(x / res) - 1; ix <= Math.ceil(x / res) + 1; ix++) map.kinds[iz * map.hw + ix] = TerrainKind.Forest;
  }
  return map.trees.length - 1;
}

/** A finished woodcutter camp at local (0, 40) of the capital's hall, and `n` trees in a grid beside it. */
function camp(world: World, n: number): { b: Building; trees: number[] } {
  const th = hall(world);
  const p = localToWorld(th, th.rot, 0, 40);
  const b = placeBuilding(world, 0, 'woodcutter', p.x, p.z, th.rot, th.city, false);
  finishBuilding(world, econOf(world), b);
  const trees: number[] = [];
  for (let k = 0; k < n; k++) trees.push(plant(world, p.x + 9 + (k % 4) * 5, p.z - 6 + Math.floor(k / 4) * 5));
  return { b, trees };
}

function crew(world: World, b: Building, n: number): Squad[] {
  const th = hall(world);
  const out: Squad[] = [];
  for (let i = 0; i < n; i++) out.push(world.spawnSquad(0, 'jp_citizen', localToWorld(th, th.rot, i * 2 - n, 14), th.rot));
  world.issue({ kind: 'work', player: 0, squadIds: out.map((s) => s.id), building: b.id });
  return out;
}

describe('woodcutters at trees', () => {
  it('walk to a standing tree near the camp, face it and chop there, spread over the trees', () => {
    const world = treeWorld();
    const { b } = camp(world, 8);
    const men = crew(world, b, 4);
    const before = world.player(0).resources.timber;
    run(world, 40);
    const trees = world.map.trees;
    const at = new Set<number>();
    for (const sq of men) {
      const so = sq.soldiers[0]!;
      expect(civilPhase(world, sq)).toBe('working');
      let best = -1;
      for (let i = 0; i < trees.length; i++) if (best < 0 || dist(so.pos, trees[i]!) < dist(so.pos, trees[best]!)) best = i;
      const t = trees[best]!;
      expect(dist(so.pos, t)).toBeLessThan(3);
      // Not at the camp: out beside the trunk, facing it.
      expect(dist(so.pos, b)).toBeGreaterThan(5);
      const face = Math.atan2(t.x - so.pos.x, t.z - so.pos.z);
      expect(Math.abs(Math.atan2(Math.sin(sq.facing - face), Math.cos(sq.facing - face)))).toBeLessThan(0.4);
      expect(world.map.nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
      at.add(best);
    }
    // One woodcutter per tree while free trees are left.
    expect(at.size).toBe(4);
    // Gathering keeps its rate: 4 x 0.8 timber a second once at work.
    expect(world.player(0).resources.timber - before).toBeGreaterThan(40);
    const ts = treesOf(world);
    for (const i of at) expect(ts.users[i]).toBe(1);
  });

  it('fell an empty tree: it falls, leaves a stump, opens its cell, and the woodcutter moves on', () => {
    const world = treeWorld();
    const { b, trees } = camp(world, 4);
    const ts = treesOf(world);
    for (const i of trees) expect(ts.wood[i]).toBeGreaterThanOrEqual(TREE.woodMin);
    const [man] = crew(world, b, 1);
    run(world, 30);
    expect(civilPhase(world, man!)).toBe('working');
    const first = econOf(world).civ.get(man!)!.tree;
    expect(first).toBeGreaterThanOrEqual(0);
    const t = world.map.trees[first]!;
    const nav = world.map.nav;
    expect(nav.isWalkable(t.x, t.z)).toBe(false);
    // Nearly empty: a few more seconds of chopping fell it.
    ts.wood[first] = 2;
    const v = ts.version;
    run(world, 4);
    expect(ts.stage[first]).toBe(TREE_STUMP);
    expect(ts.wood[first]).toBe(0);
    expect(ts.version).toBeGreaterThan(v);
    // The stump no longer blocks movement (forest floor speed).
    expect(nav.isWalkable(t.x, t.z)).toBe(true);
    expect(nav.speed[nav.index(nav.cellX(t.x), nav.cellZ(t.z))]).toBe(191);
    // On to the next tree.
    run(world, 20);
    const next = econOf(world).civ.get(man!)!.tree;
    expect(next).toBeGreaterThanOrEqual(0);
    expect(next).not.toBe(first);
    expect(civilPhase(world, man!)).toBe('working');
    expect(ts.users[first]).toBe(0);
    // A stump is no tree in the way for placement next to it.
    const free = checkPlacement(world, 0, 'barracks', t.x, t.z + 7, 0).reason;
    expect(free).not.toBe('Trees in the way');
  });

  it('wait at the camp and show it bare when no tree is in reach, and earn nothing', () => {
    const world = treeWorld();
    const { b } = camp(world, 0);
    const far = plant(world, b.x + TREE.far + 20, b.z);
    const men = crew(world, b, 2);
    const before = world.player(0).resources.timber;
    run(world, 40);
    for (const sq of men) {
      expect(civilPhase(world, sq)).toBe('idle');
      expect(dist(sq.soldiers[0]!.pos, b)).toBeLessThan(8);
      expect(sq.job).toEqual({ kind: 'gather', building: b.id });
    }
    expect(campBare(world, b)).toBe(true);
    expect(world.player(0).resources.timber).toBe(before);
    expect(treesOf(world).users[far]).toBe(0);
    // A tree farther out but within TREE.far is used.
    plant(world, b.x + TREE.far - 6, b.z + 1);
    run(world, 50);
    for (const sq of men) expect(civilPhase(world, sq)).toBe('working');
    expect(campBare(world, b)).toBe(false);
  });
});

describe('the governor and bare camps', () => {
  it('sends no one to a camp without trees and takes waiting woodcutters off it', () => {
    const world = treeWorld();
    const { b } = camp(world, 0);
    world.issue({ kind: 'setGovernor', player: 0, focus: 'balanced', weights: null });
    const men = crew(world, b, 2);
    run(world, TREE.giveUp + 8);
    for (const sq of men) expect(sq.job === null || sq.job.kind !== 'gather' || sq.job.building !== b.id).toBe(true);
    run(world, 10);
    expect(world.squads.filter((s) => s.job?.kind === 'gather' && s.job.building === b.id)).toHaveLength(0);
  });
});

describe('regrowth', () => {
  it('grows a sapling on a stump after 30 to 50 seconds, a full tree 40 to 70 seconds later', () => {
    const world = treeWorld();
    const { trees } = camp(world, 2);
    const ts = treesOf(world);
    const i = trees[0]!;
    const t = world.map.trees[i]!;
    const nav = world.map.nav;
    run(world, 1);
    ts.wood[i] = 1;
    // Fell it by hand through the chop rule.
    expect(chopTree(world, ts, i, 5)).toBe(1);
    const felled = world.time;
    expect(ts.stage[i]).toBe(TREE_STUMP);
    expect(nav.isWalkable(t.x, t.z)).toBe(true);
    const due = ts.due[i]! - felled;
    expect(due).toBeGreaterThanOrEqual(TREE.regrowMin);
    expect(due).toBeLessThanOrEqual(TREE.regrowMax);
    run(world, due - 2);
    expect(ts.stage[i]).toBe(TREE_STUMP);
    run(world, 3);
    expect(ts.stage[i]).toBe(TREE_SAPLING);
    // A sapling blocks its cell again, and cannot be cut yet.
    expect(nav.isWalkable(t.x, t.z)).toBe(false);
    const grow = ts.due[i]! - ts.at[i]!;
    expect(grow).toBeGreaterThanOrEqual(TREE.growMin);
    expect(grow).toBeLessThanOrEqual(TREE.growMax);
    run(world, grow + 1.5);
    expect(ts.stage[i]).toBe(TREE_STANDING);
    expect(ts.wood[i]).toBeGreaterThanOrEqual(TREE.woodMin);
    expect(ts.cycle[i]).toBe(1);
    expect(ts.pending).not.toContain(i);
  });

  it('does not regrow under a building, but regrows off forest ground', () => {
    const world = treeWorld();
    const { b, trees } = camp(world, 1);
    const i = trees[0]!;
    const ti = world.map.trees[i]!;
    // A second tree well away from the barracks below.
    const j = plant(world, ti.x - 30, ti.z + 30);
    const ts = treesOf(world);
    run(world, 1);
    ts.wood[i] = 1;
    ts.wood[j] = 1;
    chopTree(world, ts, i, 5);
    chopTree(world, ts, j, 5);
    expect(ts.stage[j]).toBe(TREE_STUMP);
    // A barracks over the first stump; the second stump's ground is no longer forest.
    placeBuilding(world, 0, 'barracks', ti.x, ti.z, 0, b.city, false);
    const map = world.map;
    for (let k = 0; k < map.kinds.length; k++) map.kinds[k] = TerrainKind.Grass;
    run(world, TREE.regrowMax + TREE.growMax + 30);
    expect(ts.stage[i]).toBe(TREE_STUMP);
    expect(ts.stage[j]).toBe(TREE_STANDING);
  });
});

describe('determinism', () => {
  it('replays the same: the same trees fall and regrow at the same ticks', () => {
    const play = (): { stage: number[]; wood: number[]; due: number[]; timber: number } => {
      const world = treeWorld(7);
      const { b } = camp(world, 6);
      const ts = treesOf(world);
      for (let k = 0; k < ts.n; k++) ts.wood[k] = 20 + k;
      crew(world, b, 3);
      run(world, 260);
      return { stage: [...ts.stage], wood: [...ts.wood], due: [...ts.due], timber: world.player(0).resources.timber };
    };
    const a = play();
    const b = play();
    expect(a).toEqual(b);
    expect(a.stage.some((s) => s !== TREE_STANDING)).toBe(true);
  });
});
