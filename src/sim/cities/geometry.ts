// Footprint geometry on the ground plane: rotated rectangles centred on (x, z) facing `rot`.
// Local +x is (cos rot, -sin rot) and local +z (the front) is (sin rot, cos rot), as in core/math.

import type { NavGrid } from '../nav/NavGrid';

/** Tolerance so rectangles that only touch do not count as overlapping. */
const TOUCH_EPS = 1e-6;

/** Local (lx, lz) of a footprint to world x. */
export const footX = (x: number, rot: number, lx: number, lz: number): number => x + lx * Math.cos(rot) + lz * Math.sin(rot);
/** Local (lx, lz) of a footprint to world z. */
export const footZ = (z: number, rot: number, lx: number, lz: number): number => z - lx * Math.sin(rot) + lz * Math.cos(rot);

/** True when (px, pz) lies inside the rectangle grown by `pad` meters on every side. */
export function pointInRect(
  px: number,
  pz: number,
  x: number,
  z: number,
  hw: number,
  hd: number,
  rot: number,
  pad = 0,
): boolean {
  const dx = px - x;
  const dz = pz - z;
  // Most points are far off: no sine or cosine for them.
  const far = hw + hd + 2 * pad + TOUCH_EPS;
  if (dx > far || dx < -far || dz > far || dz < -far) return false;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.abs(lx) <= hw + pad && Math.abs(lz) <= hd + pad;
}

/** Distance from (px, pz) to the rectangle (0 inside). */
export function rectDistance(px: number, pz: number, x: number, z: number, hw: number, hd: number, rot: number): number {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const dx = px - x;
  const dz = pz - z;
  const lx = Math.abs(dx * c - dz * s) - hw;
  const lz = Math.abs(dx * s + dz * c) - hd;
  const ox = lx > 0 ? lx : 0;
  const oz = lz > 0 ? lz : 0;
  return Math.sqrt(ox * ox + oz * oz);
}

/** True when a circle overlaps the rectangle grown by `pad` (rounded corners). */
export function circleHitsRect(
  cx: number,
  cz: number,
  r: number,
  x: number,
  z: number,
  hw: number,
  hd: number,
  rot: number,
  pad = 0,
): boolean {
  const far = hw + hd + r + pad;
  if (Math.abs(cx - x) > far || Math.abs(cz - z) > far) return false;
  return rectDistance(cx, cz, x, z, hw, hd, rot) < r + pad - TOUCH_EPS;
}

/**
 * True when two rotated rectangles come closer than `gap` meters (separating axis test on both
 * rectangles' axes, each grown by gap / 2). Rectangles that only touch at gap 0 do not overlap.
 */
export function rectsOverlap(
  ax: number,
  az: number,
  ahw: number,
  ahd: number,
  arot: number,
  bx: number,
  bz: number,
  bhw: number,
  bhd: number,
  brot: number,
  gap = 0,
): boolean {
  const g = gap * 0.5;
  const dx = bx - ax;
  const dz = bz - az;
  // Boxes, then bounding circles first: most pairs are far apart.
  const far = ahw + ahd + bhw + bhd + 2 * gap;
  if (Math.abs(dx) > far || Math.abs(dz) > far) return false;
  const reach = Math.hypot(ahw + g, ahd + g) + Math.hypot(bhw + g, bhd + g);
  if (dx * dx + dz * dz >= reach * reach) return false;
  const ac = Math.cos(arot);
  const as = Math.sin(arot);
  const bc = Math.cos(brot);
  const bs = Math.sin(brot);
  const aw = ahw + g;
  const ad = ahd + g;
  const bw = bhw + g;
  const bd = bhd + g;
  for (let k = 0; k < 4; k++) {
    const c = k < 2 ? ac : bc;
    const s = k < 2 ? as : bs;
    // Axis 0: local +x (c, -s); axis 1: local +z (s, c).
    const ux = (k & 1) === 0 ? c : s;
    const uz = (k & 1) === 0 ? -s : c;
    const dist = Math.abs(dx * ux + dz * uz);
    const ra = aw * Math.abs(ac * ux - as * uz) + ad * Math.abs(as * ux + ac * uz);
    const rb = bw * Math.abs(bc * ux - bs * uz) + bd * Math.abs(bs * ux + bc * uz);
    if (dist >= ra + rb - TOUCH_EPS) return false;
  }
  return true;
}

/** Axis-aligned half extents of a rotated rectangle. */
export function rectExtentX(hw: number, hd: number, rot: number): number {
  return hw * Math.abs(Math.cos(rot)) + hd * Math.abs(Math.sin(rot));
}
export function rectExtentZ(hw: number, hd: number, rot: number): number {
  return hw * Math.abs(Math.sin(rot)) + hd * Math.abs(Math.cos(rot));
}

/**
 * A footprint rasterised onto the nav grid: cells whose centre lies inside the rectangle (`FOOT`) and
 * the ring of cells around them (`RING`, the 8 neighbours of footprint cells). The mask covers the
 * footprint's cell box plus one cell on every side. Reused between calls: read it before the next one.
 */
export interface FootMask {
  /** First cell of the mask box (may be outside the grid near the edge). */
  cx0: number;
  cz0: number;
  w: number;
  h: number;
  /** Per mask cell: 0 outside, FOOT, or RING. Row-major, index = (cz - cz0) * w + (cx - cx0). */
  cells: Uint8Array;
  /** Footprint cells as grid indices (cells inside the grid only), and their count. */
  foot: Int32Array;
  footCount: number;
}

export const FOOT = 1;
export const RING = 2;

const mask: FootMask = { cx0: 0, cz0: 0, w: 0, h: 0, cells: new Uint8Array(256), foot: new Int32Array(128), footCount: 0 };

/** Rasterise a footprint into the shared mask (see FootMask). */
export function footMask(nav: NavGrid, x: number, z: number, hw: number, hd: number, rot: number): FootMask {
  const cell = nav.cell;
  const ex = rectExtentX(hw, hd, rot);
  const ez = rectExtentZ(hw, hd, rot);
  const cx0 = Math.floor((x - ex) / cell) - 1;
  const cz0 = Math.floor((z - ez) / cell) - 1;
  const cx1 = Math.floor((x + ex) / cell) + 1;
  const cz1 = Math.floor((z + ez) / cell) + 1;
  const w = cx1 - cx0 + 1;
  const h = cz1 - cz0 + 1;
  if (mask.cells.length < w * h) mask.cells = new Uint8Array(w * h * 2);
  if (mask.foot.length < w * h) mask.foot = new Int32Array(w * h * 2);
  const cells = mask.cells;
  cells.fill(0, 0, w * h);
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const lim = 1e-6;
  let count = 0;
  for (let j = 1; j < h - 1; j++) {
    const pz = (cz0 + j + 0.5) * cell - z;
    for (let i = 1; i < w - 1; i++) {
      const px = (cx0 + i + 0.5) * cell - x;
      const lx = px * c - pz * s;
      const lz = px * s + pz * c;
      if (Math.abs(lx) <= hw + lim && Math.abs(lz) <= hd + lim) {
        cells[j * w + i] = FOOT;
        const gx = cx0 + i;
        const gz = cz0 + j;
        if (nav.inBounds(gx, gz)) mask.foot[count++] = nav.index(gx, gz);
      }
    }
  }
  // Ring: every non-footprint cell with a footprint neighbour.
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (cells[j * w + i] !== 0) continue;
      let ring = false;
      for (let dj = -1; dj <= 1 && !ring; dj++) {
        const jj = j + dj;
        if (jj < 0 || jj >= h) continue;
        for (let di = -1; di <= 1; di++) {
          const ii = i + di;
          if (ii >= 0 && ii < w && cells[jj * w + ii] === FOOT) {
            ring = true;
            break;
          }
        }
      }
      if (ring) cells[j * w + i] = RING;
    }
  }
  mask.cx0 = cx0;
  mask.cz0 = cz0;
  mask.w = w;
  mask.h = h;
  mask.footCount = count;
  return mask;
}
