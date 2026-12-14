// Territory tint for the minimap (docs/TECH.md section 22.4): one pixel per 8 m territory cell in the
// owner's colour, stronger on the border cells. Drawn into a small canvas the minimap scales up smoothly.

import type { Territory } from '../sim/cities';

/** Alpha (0 to 255) of inner cells and of border cells. */
export const TINT_ALPHA = 64;
export const BORDER_ALPHA = 190;

/**
 * Fill `out` (RGBA, cols x rows) with the territory tint. `colorOf(owner)` gives 0xRRGGBB.
 * A border cell is an owned cell with a 4-neighbour of another owner (or the map edge does not count).
 */
export function fillTerritoryTint(
  owner: Int8Array,
  cols: number,
  rows: number,
  colorOf: (owner: number) => number,
  out: Uint8ClampedArray,
): void {
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) {
      const i = cz * cols + cx;
      const o = owner[i]!;
      const p = i * 4;
      if (o < 0) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }
      const border =
        (cx > 0 && owner[i - 1] !== o) ||
        (cx < cols - 1 && owner[i + 1] !== o) ||
        (cz > 0 && owner[i - cols] !== o) ||
        (cz < rows - 1 && owner[i + cols] !== o);
      const c = colorOf(o);
      out[p] = (c >> 16) & 255;
      out[p + 1] = (c >> 8) & 255;
      out[p + 2] = c & 255;
      out[p + 3] = border ? BORDER_ALPHA : TINT_ALPHA;
    }
  }
}

/** A canvas of cols x rows pixels holding the tint, or null when nothing is owned or there is no 2D context. */
export function renderTerritoryTint(t: Territory, colorOf: (owner: number) => number): HTMLCanvasElement | null {
  let any = false;
  for (let i = 0; i < t.owner.length; i++) {
    if (t.owner[i]! >= 0) {
      any = true;
      break;
    }
  }
  if (!any) return null;
  const c = document.createElement('canvas');
  c.width = t.cols;
  c.height = t.rows;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(t.cols, t.rows);
  fillTerritoryTint(t.owner, t.cols, t.rows, colorOf, img.data);
  ctx.putImageData(img, 0, 0);
  return c;
}
