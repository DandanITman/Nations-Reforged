// Walking distance over the nav grid from a start (docs/TECH.md section 31), for the rare placer: a
// per-player site must be reached from its own start on dry ground without a long detour (no river,
// basin rim or pass between them) and lie nearer its own start on foot than any other start.

import { MinHeap } from '../nav/MinHeap';
import type { NavGrid } from '../nav/NavGrid';

/** Neighbour offsets: 4 straight moves, then 4 diagonals (as the path search moves). */
const NDX = [1, -1, 0, 0, 1, 1, -1, -1];
const NDZ = [0, 0, 1, -1, 1, -1, 1, -1];
/** Speed byte of shallow water in the nav grid (sim/nav/buildNav.ts). */
const SHALLOW = 128;

/**
 * Meters on foot from one point over the nav grid: 8 neighbours, never cutting a corner past a blocked
 * cell (as the path search moves); terrain speed does not count, this is ground distance. `dry`:
 * shallow water blocks too (no wading across a ford). A Dijkstra search that settles cells only as far
 * out as it is asked about, resumed by each question.
 */
export class Walker {
  private readonly best: Float32Array;
  private readonly done: Uint8Array;
  private readonly heap = new MinHeap(4096);
  private readonly shut: number;

  constructor(
    private readonly nav: NavGrid,
    x: number,
    z: number,
    dry: boolean,
  ) {
    const n = nav.cols * nav.rows;
    this.best = new Float32Array(n).fill(Infinity);
    this.done = new Uint8Array(n);
    this.shut = dry ? SHALLOW : 0;
    const sx = nav.cellX(x);
    const sz = nav.cellZ(z);
    if (!nav.inBounds(sx, sz)) return;
    const s = nav.index(sx, sz);
    if (!this.open(s)) return;
    this.best[s] = 0;
    this.heap.push(s, 0);
  }

  /** Meters on foot to (x, z), or Infinity where no path leads or the walk is longer than `limit`. */
  to(x: number, z: number, limit = Infinity): number {
    const nav = this.nav;
    const cx = nav.cellX(x);
    const cz = nav.cellZ(z);
    if (!nav.inBounds(cx, cz)) return Infinity;
    const goal = nav.index(cx, cz);
    const { best, done, heap } = this;
    while (done[goal] === 0 && heap.size > 0) {
      const i = heap.pop();
      if (done[i] === 1) continue;
      // The first pop of an open cell carries its best walk: past the limit, keep it for later.
      if (best[i]! > limit) {
        heap.push(i, best[i]!);
        break;
      }
      this.settle(i);
    }
    return done[goal] === 1 && best[goal]! <= limit ? best[goal]! : Infinity;
  }

  private open(i: number): boolean {
    const sp = this.nav.speed[i]!;
    return sp !== 0 && sp !== this.shut;
  }

  /** Settle cell i (popped from the open list with its best walk) and offer its neighbours. */
  private settle(i: number): void {
    const { cols, rows, cell } = this.nav;
    const { best, done, heap } = this;
    done[i] = 1;
    const d = best[i]!;
    const cx = i % cols;
    const cz = (i - cx) / cols;
    for (let k = 0; k < 8; k++) {
      const nx = cx + NDX[k]!;
      const nz = cz + NDZ[k]!;
      if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
      const j = nz * cols + nx;
      if (done[j] === 1 || !this.open(j)) continue;
      if (k >= 4 && (!this.open(cz * cols + nx) || !this.open(nz * cols + cx))) continue;
      const c = d + (k >= 4 ? cell * Math.SQRT2 : cell);
      if (c >= best[j]!) continue;
      best[j] = c;
      heap.push(j, c);
    }
  }
}

/**
 * Dry land of the nav grid: per cell the id (1 and up) of the dry walkable area it lies in, reached
 * without wading, or 0 for blocked cells and shallow water. Two cells with the same id are joined on
 * dry ground; a river crossed only by fords splits its banks.
 */
export function dryLand(nav: NavGrid): Int32Array {
  const { cols, rows, speed } = nav;
  const n = cols * rows;
  const land = new Int32Array(n);
  const queue = new Int32Array(n);
  let id = 0;
  for (let s = 0; s < n; s++) {
    if (land[s] !== 0 || speed[s] === 0 || speed[s] === SHALLOW) continue;
    id++;
    land[s] = id;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    while (head < tail) {
      const i = queue[head++]!;
      const x = i % cols;
      for (let k = 0; k < 4; k++) {
        if ((k === 0 && x === 0) || (k === 1 && x === cols - 1) || (k === 2 && i < cols) || (k === 3 && i >= n - cols)) continue;
        const j = k === 0 ? i - 1 : k === 1 ? i + 1 : k === 2 ? i - cols : i + cols;
        if (land[j] !== 0 || speed[j] === 0 || speed[j] === SHALLOW) continue;
        land[j] = id;
        queue[tail++] = j;
      }
    }
  }
  return land;
}
