// Reachability of a planned ring (docs/TECH.md section 23.3): a flood fill on a copy of the walkable
// mask around it, with the planned walls and towers blocked and gates open (to their owner). It runs
// as work in chunks (TECH 31) when a plan is made in time slices.

import { BUILDINGS } from '../../data/buildings';
import { footMask } from '../cities/geometry';
import type { NavGrid } from '../nav/NavGrid';
import { walkCells } from './geom';
import type { Draft } from './ring';
import { CHUNK_CELLS, runAll, type Work } from './work';

/** Extra cells around the plan's box. */
const PAD = 6;

export interface FloodResult {
  /** The start reached the edge of the box: the inside connects to the outside. */
  out: boolean;
  /** Each probe point was reached. */
  probes: boolean[];
  /** Each gate draft (in draft order) has an open cell and both of its faces were reached. */
  gates: boolean[];
}

/**
 * Flood from `start` (4-connected, like A* reachability) over the walkable cells around the drafts,
 * with every wall and tower footprint and seal blocked. With `shut`, gate cells are blocked too (the
 * ring as an enemy sees it).
 */
export function floodPlan(
  nav: NavGrid,
  drafts: readonly Draft[],
  start: { x: number; z: number },
  probes: readonly { x: number; z: number }[],
  shut = false,
): FloodResult {
  return runAll(floodPlanWork(nav, drafts, start, probes, shut));
}

/** floodPlan as work in chunks (TECH 31). */
export function* floodPlanWork(
  nav: NavGrid,
  drafts: readonly Draft[],
  start: { x: number; z: number },
  probes: readonly { x: number; z: number }[],
  shut = false,
): Work<FloodResult> {
  const cell = nav.cell;
  let x0 = start.x;
  let z0 = start.z;
  let x1 = start.x;
  let z1 = start.z;
  for (const d of drafts) {
    const r = Math.hypot(d.w, d.d) * 0.5 + d.d;
    x0 = Math.min(x0, d.x - r);
    z0 = Math.min(z0, d.z - r);
    x1 = Math.max(x1, d.x + r);
    z1 = Math.max(z1, d.z + r);
  }
  for (const p of probes) {
    x0 = Math.min(x0, p.x);
    z0 = Math.min(z0, p.z);
    x1 = Math.max(x1, p.x);
    z1 = Math.max(z1, p.z);
  }
  const cx0 = Math.max(0, Math.floor(x0 / cell) - PAD);
  const cz0 = Math.max(0, Math.floor(z0 / cell) - PAD);
  const cx1 = Math.min(nav.cols - 1, Math.floor(x1 / cell) + PAD);
  const cz1 = Math.min(nav.rows - 1, Math.floor(z1 / cell) + PAD);
  const w = cx1 - cx0 + 1;
  const h = cz1 - cz0 + 1;
  const open = new Uint8Array(w * h);
  const band = Math.max(1, Math.floor(CHUNK_CELLS / w));
  for (let j0 = 0; j0 < h; j0 += band) {
    const j1 = Math.min(h, j0 + band);
    for (let j = j0; j < j1; j++) for (let i = 0; i < w; i++) open[j * w + i] = nav.speed[nav.index(cx0 + i, cz0 + j)]! > 0 ? 1 : 0;
    yield 'flood:mask';
  }
  const local = (idx: number): number => {
    const gx = idx % nav.cols;
    const gz = (idx - gx) / nav.cols;
    return gx < cx0 || gx > cx1 || gz < cz0 || gz > cz1 ? -1 : (gz - cz0) * w + (gx - cx0);
  };
  for (const d of drafts) {
    const gate = d.type === 'gate';
    if (gate && !shut) continue;
    for (let k = 0; k < d.seal.length; k++) {
      const i = local(d.seal[k]!);
      if (i >= 0) open[i] = 0;
    }
    if (!BUILDINGS[d.type].solid && !gate) continue;
    const m = footMask(nav, d.x, d.z, d.w * 0.5, d.d * 0.5, d.rot);
    for (let k = 0; k < m.footCount; k++) {
      const i = local(m.foot[k]!);
      if (i >= 0) open[i] = 0;
    }
  }
  yield 'flood:pieces';

  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const res: FloodResult = { out: false, probes: probes.map(() => false), gates: [] };
  const s = nearestOpen(open, w, h, Math.floor(start.x / cell) - cx0, Math.floor(start.z / cell) - cz0);
  if (s >= 0) {
    let head = 0;
    let tail = 0;
    seen[s] = 1;
    queue[tail++] = s;
    let work = 0;
    while (head < tail) {
      if (++work >= CHUNK_CELLS) {
        work = 0;
        yield 'flood:fill';
      }
      const i = queue[head++]!;
      const x = i % w;
      const z = (i - x) / w;
      if (x === 0 || z === 0 || x === w - 1 || z === h - 1) res.out = true;
      if (x > 0 && seen[i - 1] === 0 && open[i - 1] === 1) {
        seen[i - 1] = 1;
        queue[tail++] = i - 1;
      }
      if (x < w - 1 && seen[i + 1] === 0 && open[i + 1] === 1) {
        seen[i + 1] = 1;
        queue[tail++] = i + 1;
      }
      if (z > 0 && seen[i - w] === 0 && open[i - w] === 1) {
        seen[i - w] = 1;
        queue[tail++] = i - w;
      }
      if (z < h - 1 && seen[i + w] === 0 && open[i + w] === 1) {
        seen[i + w] = 1;
        queue[tail++] = i + w;
      }
    }
  }
  const reached = (px: number, pz: number): boolean => {
    const i = nearestOpen(open, w, h, Math.floor(px / cell) - cx0, Math.floor(pz / cell) - cz0);
    return i >= 0 && seen[i] === 1;
  };
  for (let k = 0; k < probes.length; k++) res.probes[k] = reached(probes[k]!.x, probes[k]!.z);
  for (const d of drafts) {
    if (d.type !== 'gate') continue;
    let cellOpen = false;
    for (let k = 0; k < d.seal.length && !cellOpen; k++) {
      const i = local(d.seal[k]!);
      cellOpen = i >= 0 && seen[i] === 1;
    }
    const fx = Math.sin(d.rot);
    const fz = Math.cos(d.rot);
    const r = d.d * 0.5 + 2.5;
    res.gates.push(cellOpen && reached(d.x + fx * r, d.z + fz * r) && reached(d.x - fx * r, d.z - fz * r));
  }
  return res;
}

/** Extra cells around a ring line's box for lineSides, so the land outside connects round it. */
const SIDE_PAD = 12;

/**
 * The two sides of a closed ring line on the nav grid (round 16): the walkable cells reached from the
 * edge of a box round it (the land outside) and those reached from `door` (the city), with the cells
 * the line crosses blocked. A gate is useful only where it joins the two, so no gate opens onto a pocket
 * between the ring and a cliff or the water, and the city is never sealed off.
 */
export interface LineSides {
  cx0: number;
  cz0: number;
  w: number;
  h: number;
  /** 1 where the land outside reaches, 2 where the city reaches (both bits can be set where the line leaks). */
  side: Uint8Array;
}

export function lineSides(nav: NavGrid, xs: readonly number[], zs: readonly number[], door: { x: number; z: number }): LineSides {
  const cell = nav.cell;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let k = 0; k < xs.length; k++) {
    x0 = Math.min(x0, xs[k]!);
    x1 = Math.max(x1, xs[k]!);
    z0 = Math.min(z0, zs[k]!);
    z1 = Math.max(z1, zs[k]!);
  }
  const cx0 = Math.max(0, Math.floor(x0 / cell) - SIDE_PAD);
  const cz0 = Math.max(0, Math.floor(z0 / cell) - SIDE_PAD);
  const cx1 = Math.min(nav.cols - 1, Math.floor(x1 / cell) + SIDE_PAD);
  const cz1 = Math.min(nav.rows - 1, Math.floor(z1 / cell) + SIDE_PAD);
  const w = cx1 - cx0 + 1;
  const h = cz1 - cz0 + 1;
  const open = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) open[j * w + i] = nav.speed[nav.index(cx0 + i, cz0 + j)]! > 0 ? 1 : 0;
  // The line's cells and their neighbours: towers and thick walls stand out a little past the line.
  const n = xs.length;
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    walkCells(cell, xs[k]!, zs[k]!, xs[j]!, zs[j]!, (cx, cz) => {
      for (let d = 0; d < 5; d++) {
        const i = cx - cx0 + (d === 1 ? -1 : d === 2 ? 1 : 0);
        const jj = cz - cz0 + (d === 3 ? -1 : d === 4 ? 1 : 0);
        if (i >= 0 && jj >= 0 && i < w && jj < h) open[jj * w + i] = 0;
      }
    });
  }
  const side = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  // The land outside: every open cell on the box edge.
  let tail = 0;
  for (let i = 0; i < w; i++) {
    for (const j of [0, h - 1]) {
      const c = j * w + i;
      if (open[c] === 1 && side[c] === 0) {
        side[c] = 1;
        queue[tail++] = c;
      }
    }
  }
  for (let j = 1; j < h - 1; j++) {
    for (const i of [0, w - 1]) {
      const c = j * w + i;
      if (open[c] === 1 && side[c] === 0) {
        side[c] = 1;
        queue[tail++] = c;
      }
    }
  }
  spread(open, side, queue, w, h, tail, 1);
  const s = nearestOpen(open, w, h, Math.floor(door.x / cell) - cx0, Math.floor(door.z / cell) - cz0);
  if (s >= 0) {
    side[s] |= 2;
    queue[0] = s;
    spread(open, side, queue, w, h, 1, 2);
  }
  return { cx0, cz0, w, h, side };
}

/** Flood `bit` over the open cells from the first `tail` cells of the queue (already marked). */
function spread(open: Uint8Array, side: Uint8Array, queue: Int32Array, w: number, h: number, tail: number, bit: number): void {
  let head = 0;
  while (head < tail) {
    const c = queue[head++]!;
    const x = c % w;
    const z = (c - x) / w;
    for (let d = 0; d < 4; d++) {
      if ((d === 0 && x === 0) || (d === 1 && x === w - 1) || (d === 2 && z === 0) || (d === 3 && z === h - 1)) continue;
      const q = d === 0 ? c - 1 : d === 1 ? c + 1 : d === 2 ? c - w : c + w;
      if (open[q] !== 1 || (side[q] & bit) !== 0) continue;
      side[q] |= bit;
      queue[tail++] = q;
    }
  }
}

/** True when the nav cell under (x, z) was reached by `bit` (1: the land outside, 2: the city). */
export function sideReached(sd: LineSides, cell: number, x: number, z: number, bit: number): boolean {
  const i = Math.floor(x / cell) - sd.cx0;
  const j = Math.floor(z / cell) - sd.cz0;
  if (i < 0 || j < 0 || i >= sd.w || j >= sd.h) return bit === 1;
  return (sd.side[j * sd.w + i]! & bit) !== 0;
}

/** The open mask cell nearest (i, j) within 3 cells, or -1. */
function nearestOpen(open: Uint8Array, w: number, h: number, i: number, j: number): number {
  for (let r = 0; r <= 3; r++) {
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const x = i + di;
        const z = j + dj;
        if (x < 0 || z < 0 || x >= w || z >= h) continue;
        if (open[z * w + x] === 1) return z * w + x;
      }
    }
  }
  return -1;
}
