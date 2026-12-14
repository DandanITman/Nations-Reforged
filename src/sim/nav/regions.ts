// Connected regions of a NavGrid for one kind of mover (play-test round 10, perf). A path search to a
// goal the mover cannot reach (a city behind enemy walls, a cell inside a lake) used to expand every
// cell it could reach, up to NODE_LIMIT (60,000 nodes, about 20 ms). With regions, findPath sees at once
// that start and goal lie apart and searches straight for the reachable cell nearest the goal.
//
// Labels are exact: 4-connected open cells (A* never cuts a corner past a blocked cell, so this is A*
// reachability, see connectivity.ts). A cell that opens joins its neighbours' regions (union find). A
// cell that closes is checked locally: when its open neighbours still meet around it, nothing splits;
// otherwise the labels are rebuilt on the next query. Answers depend only on the grid, never on when
// labels were built, so the sim stays deterministic (and a loaded save gives the same paths).

/** What a cell must pass for one mover: speed, gates closed to it and, for heavy movers, ditches. */
export interface PassRule {
  speed: Uint8Array;
  /** Gate owner + 1 per cell, or null when gates do not apply. */
  gates: Uint8Array | null;
  /** The mover's own gates (owner + 1). */
  mine: number;
  /** Ditch pieces per cell, or null when ditches do not close cells to this mover. */
  ditch: Uint8Array | null;
}

// Scratch for settling a split, shared by every region set (the sim runs on one thread): a stamp per
// cell (search base + side) and one queue per side.
let seen = new Int32Array(0);
let stamp = 0;
let queues: Int32Array[] = [];
const sides = new Int32Array(4);
const heads = new Int32Array(4);
const tails = new Int32Array(4);
/** Per side: the side it joined (itself while it searches), or -1 once settled. */
const rep = new Int32Array(4);

/** Ring around a cell (dx, dz), in order, each step to a 4-neighbour of the last. */
const RING_X = [0, 1, 1, 1, 0, -1, -1, -1];
const RING_Z = [-1, -1, 0, 1, 1, 1, 0, -1];

export class Regions {
  /** Per cell: region label (look up its root with find), -1 when blocked for this mover. */
  private readonly label: Int32Array;
  private parent: Int32Array;
  private count = 0;
  /** True when the labels must be rebuilt before the next answer. */
  stale = true;
  /** NavGrid version the labels match (a version bumped outside NavGrid's own edits rebuilds them). */
  version = -1;

  constructor(
    private readonly cols: number,
    private readonly rows: number,
  ) {
    this.label = new Int32Array(cols * rows);
    this.parent = new Int32Array(1024);
  }

  /** Rebuild every label from the grid (two-pass scan with union find). */
  rebuild(rule: PassRule): void {
    const { cols, rows, label } = this;
    const { speed, gates, mine, ditch } = rule;
    this.count = 0;
    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        const i = z * cols + x;
        if (speed[i] === 0 || (gates !== null && gates[i] !== 0 && gates[i] !== mine) || (ditch !== null && ditch[i] !== 0)) {
          label[i] = -1;
          continue;
        }
        const left = x > 0 ? label[i - 1]! : -1;
        const up = z > 0 ? label[i - cols]! : -1;
        if (left >= 0) {
          label[i] = left;
          if (up >= 0) this.union(left, up);
        } else if (up >= 0) {
          label[i] = up;
        } else {
          label[i] = this.fresh();
        }
      }
    }
    this.stale = false;
  }

  /** Bring cell `i` in line with the grid after it may have opened or closed for this mover. */
  sync(rule: PassRule, i: number): void {
    if (this.stale) return;
    const open = passes(rule, i);
    const was = this.label[i]! >= 0;
    if (open === was) return;
    if (open) this.open(i);
    else this.close(i);
  }

  /** True when cells `a` and `b` are both open and connected. Labels must be fresh. */
  same(a: number, b: number): boolean {
    const la = this.label[a]!;
    const lb = this.label[b]!;
    return la >= 0 && lb >= 0 && this.find(la) === this.find(lb);
  }

  /**
   * The cell connected to `from` nearest to cell (gx, gz) (squared distance in cells; of equal ones,
   * the lowest index). `from` itself when nothing is nearer. Labels must be fresh.
   */
  nearestTo(from: number, gx: number, gz: number): number {
    const { cols, rows, label } = this;
    if (label[from]! < 0) return from;
    const root = this.find(label[from]!);
    const fx = from % cols;
    const fz = (from - fx) / cols;
    let best = from;
    let bestD = (fx - gx) * (fx - gx) + (fz - gz) * (fz - gz);
    const maxR = Math.max(cols, rows);
    for (let r = 0; r <= maxR && r * r <= bestD; r++) {
      const z0 = gz - r;
      const z1 = gz + r;
      for (let z = Math.max(0, z0); z <= Math.min(rows - 1, z1); z++) {
        const edge = z === z0 || z === z1;
        // On the top and bottom rows every cell; between them only the two side cells.
        const step = edge ? 1 : 2 * r;
        for (let x = gx - r; x <= gx + r; x += step > 0 ? step : 1) {
          if (x < 0 || x >= cols) continue;
          const i = z * cols + x;
          const l = label[i]!;
          if (l < 0 || this.find(l) !== root) continue;
          const d = (x - gx) * (x - gx) + (z - gz) * (z - gz);
          if (d < bestD || (d === bestD && i < best)) {
            bestD = d;
            best = i;
          }
        }
      }
    }
    return best;
  }

  private open(i: number): void {
    const { cols, rows, label } = this;
    const x = i % cols;
    const z = (i - x) / cols;
    let l = -1;
    const join = (n: number): void => {
      const ln = label[n]!;
      if (ln < 0) return;
      if (l < 0) l = ln;
      else this.union(l, ln);
    };
    if (x > 0) join(i - 1);
    if (x < cols - 1) join(i + 1);
    if (z > 0) join(i - cols);
    if (z < rows - 1) join(i + cols);
    label[i] = l >= 0 ? l : this.fresh();
  }

  /**
   * Close cell `i`. Its open 4-neighbours stay connected when they all sit in one unbroken run of open
   * cells around it (each ring cell is a 4-neighbour of the next); otherwise they may have split.
   */
  private close(i: number): void {
    const { cols, rows, label } = this;
    label[i] = -1;
    const x = i % cols;
    const z = (i - x) / cols;
    const openAt = (k: number): boolean => {
      const nx = x + RING_X[k]!;
      const nz = z + RING_Z[k]!;
      return nx >= 0 && nz >= 0 && nx < cols && nz < rows && label[nz * cols + nx]! >= 0;
    };
    // Find a closed ring cell to start from; a fully open ring cannot split.
    let s = -1;
    for (let k = 0; k < 8; k++) {
      if (!openAt(k)) {
        s = k;
        break;
      }
    }
    if (s < 0) return;
    let runs = 0;
    let inRun = false;
    let runHasSide = false;
    for (let j = 1; j <= 8; j++) {
      const k = (s + j) % 8;
      if (openAt(k)) {
        inRun = true;
        // Even ring positions are the 4-neighbours (N, E, S, W).
        if (k % 2 === 0) runHasSide = true;
      } else if (inRun) {
        if (runHasSide) runs++;
        inRun = false;
        runHasSide = false;
      }
    }
    if (runs > 1) this.settleSplit(i);
  }

  /**
   * Settle a closed cell `i` whose open 4-neighbours may have split: a search from each side, one
   * cell each in turn. Sides whose searches meet are one region. A search that runs out has walked a
   * whole region the closure cut off, which gets a new label. The last side still searching keeps the
   * old label. So the work is the size of the smaller parts (a walled town, a pocket by a tree), not
   * the whole grid.
   */
  private settleSplit(i: number): void {
    const { cols, rows, label } = this;
    const n = cols * rows;
    if (seen.length < n) seen = new Int32Array(n);
    if (queues.length === 0 || queues[0]!.length < n) queues = [0, 1, 2, 3].map(() => new Int32Array(n));
    if (stamp >= 0x7fffffff - 8) {
      seen.fill(0);
      stamp = 0;
    }
    const base = stamp + 1;
    stamp += 4;
    const x = i % cols;
    const z = (i - x) / cols;
    let count = 0;
    const add = (nx: number, nz: number): void => {
      if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) return;
      const c = nz * cols + nx;
      if (label[c]! < 0) return;
      sides[count] = c;
      heads[count] = 0;
      tails[count] = 1;
      queues[count]![0] = c;
      seen[c] = base + count;
      rep[count] = count;
      count++;
    };
    add(x, z - 1);
    add(x + 1, z);
    add(x, z + 1);
    add(x - 1, z);
    let active = count;
    const root = (k: number): number => {
      while (rep[k]! >= 0 && rep[k] !== k) k = rep[k]!;
      return k;
    };
    while (active > 1) {
      for (let k = 0; k < count && active > 1; k++) {
        if (rep[k] !== k) continue;
        const q = queues[k]!;
        if (heads[k]! >= tails[k]!) {
          // Ran out: every cell this side (and the sides it met) reached is a region of its own.
          const l = this.fresh();
          for (let j = 0; j < count; j++) {
            if (j !== k && root(j) !== k) continue;
            const qj = queues[j]!;
            for (let t = 0; t < tails[j]!; t++) label[qj[t]!] = l;
          }
          for (let j = 0; j < count; j++) if (j !== k && rep[j] === k) rep[j] = -1;
          rep[k] = -1;
          active--;
          continue;
        }
        const c = q[heads[k]++]!;
        const cx = c % cols;
        const cz = (c - cx) / cols;
        for (let d = 0; d < 4; d++) {
          const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0);
          const nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
          if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
          const m = nz * cols + nx;
          if (label[m]! < 0) continue;
          const st = seen[m]! - base;
          if (st < 0 || st >= count) {
            seen[m] = base + k;
            q[tails[k]++] = m;
            continue;
          }
          const other = root(st);
          if (other === k || rep[other] === -1) continue;
          // Met another side: one region. Its frontier joins this search.
          const qo = queues[other]!;
          for (let t = heads[other]!; t < tails[other]!; t++) q[tails[k]++] = qo[t]!;
          heads[other] = tails[other]!;
          rep[other] = k;
          active--;
        }
      }
    }
  }

  private fresh(): number {
    if (this.count >= this.parent.length) {
      const next = new Int32Array(this.parent.length * 2);
      next.set(this.parent);
      this.parent = next;
    }
    const l = this.count++;
    this.parent[l] = l;
    return l;
  }

  private find(l: number): number {
    const p = this.parent;
    while (p[l] !== l) {
      p[l] = p[p[l]!]!;
      l = p[l]!;
    }
    return l;
  }

  private union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    // The lower root wins, so labels never depend on anything but the order of edits.
    if (ra < rb) this.parent[rb] = ra;
    else if (rb < ra) this.parent[ra] = rb;
  }
}

/** True when cell `i` is open to the mover of `rule`. */
export function passes(rule: PassRule, i: number): boolean {
  if (rule.speed[i] === 0) return false;
  const g = rule.gates;
  if (g !== null && g[i] !== 0 && g[i] !== rule.mine) return false;
  const d = rule.ditch;
  return d === null || d[i] === 0;
}
