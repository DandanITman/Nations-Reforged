// The fog texture's data (docs/TECH.md section 24.7), kept apart from three.js upload so it can be tested.
// One RGBA byte texel per vision cell: the previous visible and explored shares in r and g, the newest in
// b and a. A new grid is softened with a 5 by 5 binomial blur (about 8 m each side of an edge) and eased
// in over FOG_EASE seconds: the shader mixes the two pairs, so a change costs one upload and no per-frame
// work. A grid that arrives mid-ease first bakes what shows now into the previous pair. The first grid
// with anything seen (the vision's grids stay dark until its first tick) shows at once, so a match does
// not open with the map easing in from black.

/** Seconds a fog change eases in over. */
export const FOG_EASE = 0.3;

/**
 * The blur runs on both channels at once: visible in the low 16 bits, explored in the high 16. The
 * 1 4 6 4 1 taps sum to 16 per pass, so a lane holds at most 256 and never carries into the other.
 */
const EXPLORED = 65536;
const LANE = 0xffff;

export class FogField {
  readonly cols: number;
  readonly rows: number;
  /** RGBA bytes per cell, row-major (iz * cols + ix). */
  readonly data: Uint8Array;
  /** Grids taken so far (tests and debug). */
  updates = 0;
  /** Linear time share of the current ease, 0..1. */
  private t = 1;
  private filled = false;
  /** The newest grid has nothing visible or explored. */
  private empty = true;
  /** Horizontal blur pass, both channels packed per cell. */
  private readonly tmp: Int32Array;
  /** One source row, packed, with 2 cells of edge padding on each side. */
  private readonly row: Int32Array;

  constructor(cols: number, rows: number) {
    this.cols = Math.max(1, cols);
    this.rows = Math.max(1, rows);
    this.data = new Uint8Array(this.cols * this.rows * 4);
    this.tmp = new Int32Array(this.cols * this.rows);
    this.row = new Int32Array(this.cols + 4);
  }

  /** Eased blend for the shader: 0 shows the previous pair, 1 the newest. */
  get blend(): number {
    const t = this.t;
    return t * t * (3 - 2 * t);
  }

  /** True when the newest grid shows fully (nothing left to ease). */
  get settled(): boolean {
    return this.t >= 1;
  }

  /**
   * Take new grids (visible counts and explored flags, `cols` by `rows`). The first grid, one with
   * `snap`, or the first after an all-dark one shows at once; later ones ease in from what shows now.
   */
  set(visible: ArrayLike<number>, explored: ArrayLike<number>, snap = false): void {
    const d = this.data;
    const n = this.cols * this.rows;
    const ease = this.filled && !snap && !this.empty;
    if (ease) {
      if (this.t >= 1) {
        for (let i = 0, o = 0; i < n; i++, o += 4) {
          d[o] = d[o + 2]!;
          d[o + 1] = d[o + 3]!;
        }
      } else {
        const e = this.blend;
        for (let i = 0, o = 0; i < n; i++, o += 4) {
          d[o] = (d[o]! + (d[o + 2]! - d[o]!) * e + 0.5) | 0;
          d[o + 1] = (d[o + 1]! + (d[o + 3]! - d[o + 1]!) * e + 0.5) | 0;
        }
      }
    }
    this.blur(visible, explored);
    if (!ease) {
      for (let i = 0, o = 0; i < n; i++, o += 4) {
        d[o] = d[o + 2]!;
        d[o + 1] = d[o + 3]!;
      }
      this.t = 1;
      this.filled = true;
    } else this.t = 0;
    this.updates++;
  }

  /** Run the ease. */
  advance(dt: number): void {
    if (this.t < 1 && dt > 0) this.t = Math.min(1, this.t + dt / FOG_EASE);
  }

  /** Shown visible share (0..1) of a cell. */
  visibleAt(ix: number, iz: number): number {
    return this.shown(ix, iz, 0);
  }

  /** Shown explored share (0..1) of a cell. */
  exploredAt(ix: number, iz: number): number {
    return this.shown(ix, iz, 1);
  }

  private shown(ix: number, iz: number, ch: number): number {
    const o = (iz * this.cols + ix) * 4 + ch;
    const a = this.data[o]!;
    const b = this.data[o + 2]!;
    return (a + (b - a) * this.blend) / 255;
  }

  /** Blurred newest grid into the b and a channels. */
  private blur(visible: ArrayLike<number>, explored: ArrayLike<number>): void {
    const cols = this.cols;
    const rows = this.rows;
    const tmp = this.tmp;
    const src = this.row;
    const d = this.data;
    let seen = 0;
    for (let iz = 0; iz < rows; iz++) {
      const base = iz * cols;
      for (let ix = 0; ix < cols; ix++) {
        const i = base + ix;
        const v = (visible[i]! > 0 ? 1 : 0) + (explored[i]! > 0 ? EXPLORED : 0);
        src[ix + 2] = v;
        seen |= v;
      }
      src[0] = src[1] = src[2]!;
      src[cols + 3] = src[cols + 2] = src[cols + 1]!;
      for (let ix = 0; ix < cols; ix++) {
        tmp[base + ix] = src[ix]! + src[ix + 4]! + 4 * (src[ix + 1]! + src[ix + 3]!) + 6 * src[ix + 2]!;
      }
    }
    this.empty = seen === 0;
    const lastRow = rows - 1;
    for (let iz = 0; iz < rows; iz++) {
      const ra = (iz > 1 ? iz - 2 : 0) * cols;
      const rb = (iz > 0 ? iz - 1 : 0) * cols;
      const rc = iz * cols;
      const re = (iz < lastRow ? iz + 1 : lastRow) * cols;
      const rf = (iz < lastRow - 1 ? iz + 2 : lastRow) * cols;
      for (let ix = 0; ix < cols; ix++) {
        const s = tmp[ra + ix]! + tmp[rf + ix]! + 4 * (tmp[rb + ix]! + tmp[re + ix]!) + 6 * tmp[rc + ix]!;
        const o = (rc + ix) * 4;
        d[o + 2] = ((s & LANE) * 255 + 128) >> 8;
        d[o + 3] = ((s >>> 16) * 255 + 128) >> 8;
      }
    }
  }
}
