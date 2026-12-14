// Fog of war on the minimap (docs/TECH.md sections 24.5 and 24.7): unexplored ground dark, explored ground
// dim, visible ground clear, from the human player's vision grids. One pixel per vision cell, drawn
// scaled and smoothed over the terrain; re-rendered only when the player's vision version changes.

import type { Vision } from '../sim/vision';

/** Fog colour and its alpha over unexplored and explored (not visible) ground. */
export const FOG_RGB: readonly [number, number, number] = [6, 8, 12];
export const FOG_UNEXPLORED = 232;
export const FOG_EXPLORED = 118;

/**
 * Fog pixels (RGBA, one per vision cell, row-major) into `out`: clear where a cell is visible now, dim where
 * explored, dark where never seen. False (and `out` untouched) when there are no grids: the vision stub or a
 * player without vision sees everything, so there is no fog.
 */
export function fogPixels(
  visible: ArrayLike<number> | null,
  explored: ArrayLike<number> | null,
  cells: number,
  out: Uint8ClampedArray,
): boolean {
  if (visible === null || explored === null) return false;
  const [r, g, b] = FOG_RGB;
  const n = Math.min(cells, visible.length, explored.length, out.length >> 2);
  for (let i = 0; i < n; i++) {
    const o = i << 2;
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = visible[i]! > 0 ? 0 : explored[i]! !== 0 ? FOG_EXPLORED : FOG_UNEXPLORED;
  }
  return true;
}

/** The fog layer: a small canvas of vision cells, refreshed on vision version changes. */
export class MinimapFog {
  private canvas: HTMLCanvasElement | null = null;
  private image: ImageData | null = null;
  private version = -1;
  private has = false;

  /** True while there is fog to draw. */
  get active(): boolean {
    return this.has;
  }

  /** The fog canvas (cols by rows pixels), or null without fog. */
  get layer(): HTMLCanvasElement | null {
    return this.has ? this.canvas : null;
  }

  /** Re-render when the viewer's vision version moved. True when the layer changed. */
  update(vision: Vision, viewer: number): boolean {
    const v = vision.version(viewer);
    if (v === this.version) return false;
    this.version = v;
    const visible = vision.visibleGrid(viewer);
    const explored = vision.exploredGrid(viewer);
    if (visible === null || explored === null) {
      const changed = this.has;
      this.has = false;
      return changed;
    }
    const cols = vision.cols;
    const rows = vision.rows;
    if (!this.canvas || this.canvas.width !== cols || this.canvas.height !== rows) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = cols;
      this.canvas.height = rows;
      this.image = null;
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      this.has = false;
      return false;
    }
    if (!this.image) this.image = ctx.createImageData(cols, rows);
    this.has = fogPixels(visible, explored, cols * rows, this.image.data);
    if (this.has) ctx.putImageData(this.image, 0, 0);
    return true;
  }
}
