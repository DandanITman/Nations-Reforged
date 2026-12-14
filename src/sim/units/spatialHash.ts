// Uniform-grid spatial hash for point items, rebuilt every tick. No allocation after warm-up:
// clear() only resets the buckets that were used.

export class SpatialHash {
  readonly cellSize: number;
  /** 1 / cellSize. */
  readonly invCell: number;
  readonly cols: number;
  readonly rows: number;
  /** Item positions by item index (as inserted since the last clear). */
  xs: Float32Array;
  zs: Float32Array;
  count = 0;

  private readonly head: Int32Array;
  private next: Int32Array;
  private touched: Int32Array;
  private touchedCount = 0;

  constructor(width: number, depth: number, cellSize: number, capacity = 1024) {
    this.cellSize = cellSize;
    this.invCell = 1 / cellSize;
    this.cols = Math.max(1, Math.ceil(width / cellSize));
    this.rows = Math.max(1, Math.ceil(depth / cellSize));
    this.head = new Int32Array(this.cols * this.rows).fill(-1);
    this.xs = new Float32Array(capacity);
    this.zs = new Float32Array(capacity);
    this.next = new Int32Array(capacity);
    this.touched = new Int32Array(capacity);
  }

  clear(): void {
    const head = this.head;
    const touched = this.touched;
    for (let i = 0; i < this.touchedCount; i++) head[touched[i]!] = -1;
    this.touchedCount = 0;
    this.count = 0;
  }

  /** Add a point. Returns its item index. */
  insert(x: number, z: number): number {
    if (this.count === this.xs.length) this.grow();
    const i = this.count++;
    this.xs[i] = x;
    this.zs[i] = z;
    const c = this.cellIndex(x, z);
    if (this.head[c] === -1) this.touched[this.touchedCount++] = c;
    this.next[i] = this.head[c]!;
    this.head[c] = i;
    return i;
  }

  /**
   * Write into `out` the indices of items in the cells overlapping the square of half size `r`
   * around (x, z). Callers check the exact distance. Returns how many were written.
   */
  query(x: number, z: number, r: number, out: Int32Array): number {
    const inv = this.invCell;
    const x0 = Math.floor((x - r) * inv);
    const z0 = Math.floor((z - r) * inv);
    return this.queryCells(x0, z0, Math.floor((x + r) * inv), Math.floor((z + r) * inv), out);
  }

  /**
   * query() over an inclusive range of cell indices (clamped to the grid). Hot loops compute the
   * cells themselves and call this with small integers, so V8 does not box the coordinates.
   */
  queryCells(x0: number, z0: number, x1: number, z1: number, out: Int32Array): number {
    const maxX = this.cols - 1;
    const maxZ = this.rows - 1;
    x0 = x0 < 0 ? 0 : x0 > maxX ? maxX : x0;
    x1 = x1 < 0 ? 0 : x1 > maxX ? maxX : x1;
    z0 = z0 < 0 ? 0 : z0 > maxZ ? maxZ : z0;
    z1 = z1 < 0 ? 0 : z1 > maxZ ? maxZ : z1;
    const head = this.head;
    const next = this.next;
    const cap = out.length;
    let n = 0;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (let i = head[cz * this.cols + cx]!; i !== -1; i = next[i]!) {
          if (n === cap) return n;
          out[n++] = i;
        }
      }
    }
    return n;
  }

  private cellIndex(x: number, z: number): number {
    let cx = Math.floor(x / this.cellSize);
    let cz = Math.floor(z / this.cellSize);
    cx = cx < 0 ? 0 : cx >= this.cols ? this.cols - 1 : cx;
    cz = cz < 0 ? 0 : cz >= this.rows ? this.rows - 1 : cz;
    return cz * this.cols + cx;
  }

  private grow(): void {
    const cap = this.xs.length * 2;
    const xs = new Float32Array(cap);
    const zs = new Float32Array(cap);
    const next = new Int32Array(cap);
    const touched = new Int32Array(cap);
    xs.set(this.xs);
    zs.set(this.zs);
    next.set(this.next);
    touched.set(this.touched);
    this.xs = xs;
    this.zs = zs;
    this.next = next;
    this.touched = touched;
  }
}
