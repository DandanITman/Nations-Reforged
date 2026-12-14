// Disc stencils for stamping sight (docs/TECH.md section 24.5): for a radius in half cells, the
// half-width in cells of each row offset, so a disc is a few row spans instead of a cell-by-cell test.

/** Largest stamped radius in cells (800 m maps are 200 cells across). */
export const MAX_RADIUS_CELLS = 256;

const cache: (Int16Array | undefined)[] = [];

/**
 * Half-widths of a disc of `halfCells / 2` cells: entry dy is how many cells either side of the centre
 * column have their centre within the radius on row offset dy. Built once per radius and kept.
 */
export function discStencil(halfCells: number): Int16Array {
  let s = cache[halfCells];
  if (s === undefined) {
    const r = halfCells / 2;
    const rows = Math.floor(r);
    s = new Int16Array(rows + 1);
    const r2 = r * r;
    for (let dy = 0; dy <= rows; dy++) s[dy] = Math.floor(Math.sqrt(r2 - dy * dy) + 1e-9);
    cache[halfCells] = s;
  }
  return s;
}

/**
 * Add 1 to every cell of `grid` (row-major, `cols` by `rows`) whose centre lies within `radius` m of
 * (x, z). Cells are `cell` m. Parts of the disc off the grid are skipped.
 */
export function stampDisc(
  grid: Uint16Array,
  cols: number,
  rows: number,
  cell: number,
  x: number,
  z: number,
  radius: number,
): void {
  if (!(radius > 0)) return;
  let half = Math.round((radius / cell) * 2);
  if (half > MAX_RADIUS_CELLS * 2) half = MAX_RADIUS_CELLS * 2;
  const st = discStencil(half);
  const cx = Math.floor(x / cell);
  const cz = Math.floor(z / cell);
  const reach = st.length - 1;
  const j0 = cz - reach < 0 ? 0 : cz - reach;
  const j1 = cz + reach > rows - 1 ? rows - 1 : cz + reach;
  const last = cols - 1;
  for (let j = j0; j <= j1; j++) {
    const dy = j < cz ? cz - j : j - cz;
    const hw = st[dy]!;
    let i0 = cx - hw;
    let i1 = cx + hw;
    if (i1 < 0 || i0 > last) continue;
    if (i0 < 0) i0 = 0;
    if (i1 > last) i1 = last;
    const base = j * cols;
    for (let i = base + i0, end = base + i1; i <= end; i++) grid[i]!++;
  }
}
