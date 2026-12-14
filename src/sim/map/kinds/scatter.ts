// Trees and rocks of a version 1 map (docs/TECH.md section 7): forest clumps on a noise mask and
// scattered rocks, kept off the start cores, water, fords, passes, sites, the dam's floodable valley
// and anything else the plan reserved. Grove rings (the sacred grove) are planted first, densely.

import { TAN28, TWO_PI, WATER_LEVEL } from '../constants';
import { heightAt } from '../heightfield';
import type { MapData, RockInstance, TreeInstance } from '../types';
import { maxSlopeAround } from '../slopes';
import { NO_ROCKS, NO_TREES, startDist, vertexOf, type Gen } from './gen';
import { isolatedTrunk } from './kit';
import { floodShare } from './shape';

/** Trees on a 600 m square map (the classic count), scaled by area and the kind's tree scale. */
const TREES_MIN = 380;
const TREES_MAX = 520;
/** Rocks on a 600 m square map, scaled by area. */
const ROCKS_MIN = 70;
const ROCKS_MAX = 110;

function areaScale(g: Gen): number {
  return (g.width * g.depth) / (600 * 600);
}

/** floodShare under this: the dam's farmland valley and its rim stay open (no trees or rocks to drown). */
const FLOOD_OPEN = 1.4;
/**
 * Play-test round 16: the forest clumps and scattered rocks keep this far from every start centre (m), so
 * the start grounds are clean and the wood near each start is the planned wood (the same for everyone).
 */
const SCATTER_START = 118;
/** Clumps of fewer trees than this (trunks within CLUMP_LINK m of each other) are dropped: specks that only block a footprint. */
const CLUMP_MIN = 4;
const CLUMP_LINK = 7;

/** Can a tree stand at (x, z)? Dry, gentle, not reserved, away from water, the massif, the floodplain and the starts. */
function treeOk(g: Gen, map: MapData, slope: Float32Array, x: number, z: number): boolean {
  if (x < 10 || z < 10 || x > g.width - 10 || z > g.depth - 10) return false;
  if (startDist(g, x, z) < SCATTER_START) return false;
  const vi = vertexOf(g, x, z);
  if ((g.reserve[vi]! & NO_TREES) !== 0) return false;
  if (g.wet[vi]! < 12 || g.massif[vi]! > 0.05) return false;
  if (g.floodplain !== null && floodShare(g, vi) < FLOOD_OPEN) return false;
  if (heightAt(map, x, z) < WATER_LEVEL + 0.8) return false;
  return maxSlopeAround(map, slope, x, z) <= TAN28;
}

/** The sacred grove rings: trees between r + 2 and r + 22 m around each grove centre. */
export function plantGroves(g: Gen, map: MapData, slope: Float32Array, trunk: Uint8Array): TreeInstance[] {
  const trees: TreeInstance[] = [];
  for (const gr of g.groves) {
    const step = 4.2;
    const reach = gr.r + 22;
    const n = Math.ceil(reach / step);
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const x = gr.x + i * step + g.rng.range(-1, 1);
        const z = gr.z + j * step + g.rng.range(-1, 1);
        const d = Math.hypot(x - gr.x, z - gr.z);
        if (d < gr.r + 2 || d > reach) continue;
        if (x < 10 || z < 10 || x > g.width - 10 || z > g.depth - 10) continue;
        if (heightAt(map, x, z) < WATER_LEVEL + 0.8 || maxSlopeAround(map, slope, x, z) > TAN28) continue;
        if (!isolatedTrunk(map.nav, trunk, x, z)) continue;
        // Old trees: broadleaf, large.
        trees.push({ x, z, scale: g.rng.range(1.15, 1.45), kind: 1, rot: g.rng.range(0, TWO_PI) });
      }
    }
  }
  return trees;
}

/** Forest clumps: the best scoring spots of the forest noise, up to the kind's tree count. */
export function scatterForests(g: Gen, map: MapData, slope: Float32Array, trunk: Uint8Array): TreeInstance[] {
  const rng = g.rng;
  const spacing = 4.5;
  const gx = Math.floor(g.width / spacing);
  const gz = Math.floor(g.depth / spacing);
  const cx: number[] = [];
  const cz: number[] = [];
  const score: number[] = [];
  for (let j = 0; j < gz; j++) {
    for (let i = 0; i < gx; i++) {
      const x = (i + 0.5) * spacing + rng.range(-1.6, 1.6);
      const z = (j + 0.5) * spacing + rng.range(-1.6, 1.6);
      const jitter = rng.next();
      if (!treeOk(g, map, slope, x, z)) continue;
      cx.push(x);
      cz.push(z);
      score.push(g.forestN.fbm(x / g.landscape.forest, z / g.landscape.forest, 3) + 0.2 * jitter);
    }
  }
  const order = score.map((_, i) => i).sort((a, b) => score[b]! - score[a]! || a - b);
  const want = Math.round(rng.int(TREES_MIN, TREES_MAX) * areaScale(g) * g.treeScale);
  const trees: TreeInstance[] = [];
  for (const k of order) {
    if (trees.length >= want) break;
    const x = cx[k]!;
    const z = cz[k]!;
    if (!isolatedTrunk(map.nav, trunk, x, z)) continue;
    const kind: 0 | 1 = g.kindN.noise(x / 90, z / 90) + rng.range(-0.35, 0.35) > 0 ? 0 : 1;
    trees.push({ x, z, scale: rng.range(0.7, 1.4), kind, rot: rng.range(0, TWO_PI) });
  }
  return dropSpecks(g, trees);
}

/** The trees in clumps of at least CLUMP_MIN (trunks CLUMP_LINK m apart join a clump), in their order. */
function dropSpecks(g: Gen, trees: TreeInstance[]): TreeInstance[] {
  const near = new Buckets(g.width, g.depth);
  trees.forEach((t, i) => near.add(t.x, t.z, i));
  const clump = new Int32Array(trees.length).fill(-1);
  const size: number[] = [];
  for (let i = 0; i < trees.length; i++) {
    if (clump[i] !== -1) continue;
    const id = size.length;
    clump[i] = id;
    const stack = [i];
    let n = 0;
    while (stack.length > 0) {
      const k = stack.pop()!;
      n++;
      near.each(trees[k]!.x, trees[k]!.z, CLUMP_LINK, (j) => {
        if (clump[j] !== -1) return;
        clump[j] = id;
        stack.push(j);
      });
    }
    size.push(n);
  }
  return trees.filter((_, i) => size[clump[i]!]! >= CLUMP_MIN);
}

/** Bucketed positions for fast "anything within r" tests. */
class Buckets {
  private readonly size = 12;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: number[][];
  constructor(width: number, depth: number) {
    this.cols = Math.ceil(width / this.size) + 1;
    this.rows = Math.ceil(depth / this.size) + 1;
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
  }
  add(x: number, z: number, r: number): void {
    const cx = Math.max(0, Math.min(this.cols - 1, Math.floor(x / this.size)));
    const cz = Math.max(0, Math.min(this.rows - 1, Math.floor(z / this.size)));
    this.cells[cz * this.cols + cx]!.push(x, z, r);
  }
  /** Call `fn` with the third value of every entry within `d` of (x, z). */
  each(x: number, z: number, d: number, fn: (v: number) => void): void {
    const x0 = Math.max(0, Math.floor((x - d) / this.size));
    const x1 = Math.min(this.cols - 1, Math.floor((x + d) / this.size));
    const z0 = Math.max(0, Math.floor((z - d) / this.size));
    const z1 = Math.min(this.rows - 1, Math.floor((z + d) / this.size));
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = this.cells[cz * this.cols + cx]!;
        for (let k = 0; k < c.length; k += 3) {
          const dx = c[k]! - x;
          const dz = c[k + 1]! - z;
          if (dx * dx + dz * dz < d * d) fn(c[k + 2]!);
        }
      }
    }
  }
  /** True when an entry's circle (its r plus `pad`) reaches (x, z). */
  hit(x: number, z: number, pad: number, maxR: number): boolean {
    const reach = pad + maxR;
    const x0 = Math.max(0, Math.floor((x - reach) / this.size));
    const x1 = Math.min(this.cols - 1, Math.floor((x + reach) / this.size));
    const z0 = Math.max(0, Math.floor((z - reach) / this.size));
    const z1 = Math.min(this.rows - 1, Math.floor((z + reach) / this.size));
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = this.cells[cz * this.cols + cx]!;
        for (let k = 0; k < c.length; k += 3) {
          const lim = c[k + 2]! + pad;
          const dx = c[k]! - x;
          const dz = c[k + 1]! - z;
          if (dx * dx + dz * dz < lim * lim) return true;
        }
      }
    }
    return false;
  }
}

/**
 * Scattered rocks: dry, gentle, off reserved ground, away from water, trees and each other. `given`
 * rocks (a kind's own) come first and the scattered ones keep off them too.
 */
export function scatterRocks(g: Gen, map: MapData, given: readonly RockInstance[] = []): RockInstance[] {
  const rng = g.rng;
  const want = Math.round(rng.int(ROCKS_MIN, ROCKS_MAX) * areaScale(g));
  const trees = new Buckets(g.width, g.depth);
  for (const t of map.trees) trees.add(t.x, t.z, 0);
  const placed = new Buckets(g.width, g.depth);
  for (const r of given) placed.add(r.x, r.z, r.radius);
  const rocks: RockInstance[] = [...given];
  const total = want + given.length;
  const tries = want * 50;
  for (let k = 0; k < tries && rocks.length < total; k++) {
    const x = rng.range(12, g.width - 12);
    const z = rng.range(12, g.depth - 12);
    const u = rng.next();
    const radius = 0.8 + 2.2 * u * u;
    const rot = rng.range(0, TWO_PI);
    const vi = vertexOf(g, x, z);
    if ((g.reserve[vi]! & NO_ROCKS) !== 0 || startDist(g, x, z) < SCATTER_START) continue;
    if (g.wet[vi]! < radius + 6 || g.massif[vi]! > 0.05) continue;
    if (g.floodplain !== null && floodShare(g, vi) < FLOOD_OPEN) continue;
    if (heightAt(map, x, z) < WATER_LEVEL + 0.6) continue;
    if (trees.hit(x, z, radius + 3, 0) || placed.hit(x, z, radius + 5, 3)) continue;
    placed.add(x, z, radius);
    rocks.push({ x, z, radius, rot });
  }
  return rocks;
}
