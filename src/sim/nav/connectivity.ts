// Connectivity helpers on a NavGrid: flood fill and pruning of unreachable pockets.
// 4-connected fill matches A* reachability, since A* never cuts a corner past a blocked cell.

import type { NavGrid } from './NavGrid';

/**
 * Mark every walkable cell reachable from cell (cx, cz) with 1 in `mark` (length cols * rows).
 * Returns the number of cells reached (0 when the seed cell is blocked).
 */
export function floodFill(nav: NavGrid, cx: number, cz: number, mark: Uint8Array): number {
  mark.fill(0);
  if (!nav.cellWalkable(cx, cz)) return 0;
  const cols = nav.cols;
  const rows = nav.rows;
  const speed = nav.speed;
  const queue = new Int32Array(cols * rows);
  let head = 0;
  let tail = 0;
  const start = cz * cols + cx;
  mark[start] = 1;
  queue[tail++] = start;
  while (head < tail) {
    const i = queue[head++]!;
    const x = i % cols;
    const z = (i - x) / cols;
    if (x > 0 && mark[i - 1] === 0 && speed[i - 1] !== 0) {
      mark[i - 1] = 1;
      queue[tail++] = i - 1;
    }
    if (x < cols - 1 && mark[i + 1] === 0 && speed[i + 1] !== 0) {
      mark[i + 1] = 1;
      queue[tail++] = i + 1;
    }
    if (z > 0 && mark[i - cols] === 0 && speed[i - cols] !== 0) {
      mark[i - cols] = 1;
      queue[tail++] = i - cols;
    }
    if (z < rows - 1 && mark[i + cols] === 0 && speed[i + cols] !== 0) {
      mark[i + cols] = 1;
      queue[tail++] = i + cols;
    }
  }
  return tail;
}

/** Block every walkable cell that `mark` (from floodFill) does not reach. Returns cells blocked. */
export function pruneUnmarked(nav: NavGrid, mark: Uint8Array): number {
  const speed = nav.speed;
  let pruned = 0;
  for (let i = 0; i < speed.length; i++) {
    if (speed[i] !== 0 && mark[i] === 0) {
      speed[i] = 0;
      pruned++;
    }
  }
  return pruned;
}
