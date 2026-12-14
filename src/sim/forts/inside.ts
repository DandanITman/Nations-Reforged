// The ground inside a city's wall rings (docs/TECH.md section 30): what the capture square counts once
// the city has walls. A flood fill from the Town Hall over the terrain, with every piece of the city's
// standing rings in the way (razed pieces too: a breach does not move the ring) and gates shut. A ring
// with no standing piece left is gone. Cached per city until its rings, its Town Hall or the terrain
// change; null when the city has no standing ring or its rings do not close round the Town Hall.

import { footMask } from '../cities/geometry';
import type { Building, City } from '../types';
import type { World } from '../World';
import { walkCells } from './geom';
import { fortsOf } from './state';

/** The cells inside a city's rings: a mask over a box of nav cells. */
export interface Inside {
  /** First nav cell of the box, and its size in cells. */
  cx0: number;
  cz0: number;
  w: number;
  h: number;
  /** Nav cell size (m). */
  cell: number;
  /** 1 for cells inside (row-major over the box). */
  mask: Uint8Array;
  /**
   * Per cell, the Chebyshev distance in cells to the other side: to the nearest cell outside for cells
   * inside (positive), minus the distance to the nearest cell inside for cells outside (0 or negative).
   */
  dist: Int16Array;
  /** Cells inside. */
  count: number;
}

/**
 * Where a circle of radius `r` round (x, z) lies: 1 wholly inside the region, -1 wholly outside, 0 when
 * it may cross the edge (test point by point then). Conservative: a 1 or -1 is always right.
 */
export function circleSide(r: Inside, x: number, z: number, radius: number): -1 | 0 | 1 {
  const cell = r.cell;
  const i = Math.floor(x / cell) - r.cx0;
  const j = Math.floor(z / cell) - r.cz0;
  if (i < 0 || j < 0 || i >= r.w || j >= r.h) {
    // Off the box: outside unless the circle reaches into it.
    const x0 = r.cx0 * cell;
    const z0 = r.cz0 * cell;
    const nx = Math.max(x0, Math.min(x, x0 + r.w * cell));
    const nz = Math.max(z0, Math.min(z, z0 + r.h * cell));
    return (nx - x) * (nx - x) + (nz - z) * (nz - z) > radius * radius ? -1 : 0;
  }
  // Every cell within the circle lies within radius + 1.5 cells (Chebyshev) of the centre's cell.
  const need = radius / cell + 1.5;
  const k = r.dist[j * r.w + i]!;
  if (k > need) return 1;
  if (-k > need) return -1;
  return 0;
}

/** Cells of margin round the pieces and round the region kept: an enclosed flood never reaches the box edge. */
const PAD = 2;
/**
 * The flood may also run this far round the Town Hall (m): a ring that leaves a cliff, a river or the sea
 * as its back wall (Teikaku, Cataract, a ring bent round a lake) encloses ground well past its last piece.
 */
const REACH = 128;
/** How far (cells) the flood looks for an open cell to start from when the Town Hall's own cell is closed. */
const START_REACH = 3;

const isPiece = (b: Building): boolean => b.fort !== null && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower');

/** Ring ids of the city with a standing piece (scratch, filled by activeRings). */
const rings: number[] = [];
let hash = 0;
const mix = (v: number): void => {
  hash = Math.imul(hash ^ (v | 0), 0x01000193);
};

/** True when (x, z) lies on a cell inside the region. */
export function insideAt(r: Inside, x: number, z: number): boolean {
  const i = Math.floor(x / r.cell) - r.cx0;
  const j = Math.floor(z / r.cell) - r.cz0;
  return i >= 0 && j >= 0 && i < r.w && j < r.h && r.mask[j * r.w + i] === 1;
}

/** Fill `rings` with the city's rings that still have a standing piece. */
function activeRings(world: World, cityId: number): void {
  rings.length = 0;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== cityId || b.state === 'razed' || !isPiece(b)) continue;
    const r = b.fort!.ring;
    if (!rings.includes(r)) rings.push(r);
  }
}

/** True for a piece of one of the active rings of `cityId`. */
const ofRings = (b: Building, cityId: number): boolean => b.city === cityId && isPiece(b) && rings.includes(b.fort!.ring);

/** Hash of what the region depends on: the pieces of the active rings, the Town Hall and the terrain. */
function signature(world: World, city: City): number {
  hash = 0x811c9dc5;
  const st = fortsOf(world);
  mix(city.id);
  mix(st.terrainEpoch);
  const th = world.getBuilding(city.townHall);
  mix(th?.id ?? -1);
  mix(Math.round((th?.x ?? city.x) * 4));
  mix(Math.round((th?.z ?? city.z) * 4));
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (!ofRings(b, city.id)) continue;
    mix(b.id);
    mix(b.fort!.ring);
    mix(st.pieces.has(b.id) ? 1 : 0);
  }
  return hash >>> 0;
}

/**
 * The ground inside the city's standing wall rings, or null when it has none (or they do not close
 * round the Town Hall). Cached; treat the result as read-only.
 */
export function cityInside(world: World, city: City): Inside | null {
  activeRings(world, city.id);
  const st = fortsOf(world);
  if (rings.length === 0) {
    if (st.insides.has(city.id)) st.insides.delete(city.id);
    return null;
  }
  const sig = signature(world, city);
  const hit = st.insides.get(city.id);
  if (hit !== undefined && hit.sig === sig) return hit.inside;
  const inside = trace(world, city);
  st.insides.set(city.id, { sig, inside });
  return inside;
}

/** The terrain under the nav grid changed (the dam flood): inside regions are traced again. */
export function terrainChanged(world: World): void {
  fortsOf(world).terrainEpoch++;
}

/**
 * Flood the ground round the Town Hall inside the active rings (see cityInside). The flood runs in a box
 * round the pieces and REACH round the Town Hall; the region kept is cropped to the cells it reached.
 */
function trace(world: World, city: City): Inside | null {
  const nav = world.map.nav;
  const cell = nav.cell;
  const list = world.buildings;
  const th = world.getBuilding(city.townHall);
  const tx = th?.x ?? city.x;
  const tz = th?.z ?? city.z;
  let x0 = tx - REACH;
  let z0 = tz - REACH;
  let x1 = tx + REACH;
  let z1 = tz + REACH;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (!ofRings(b, city.id)) continue;
    const r = Math.hypot(b.w, b.d) * 0.5 + cell;
    x0 = Math.min(x0, b.x - r);
    z0 = Math.min(z0, b.z - r);
    x1 = Math.max(x1, b.x + r);
    z1 = Math.max(z1, b.z + r);
  }
  const cx0 = Math.max(0, Math.floor(x0 / cell) - PAD);
  const cz0 = Math.max(0, Math.floor(z0 / cell) - PAD);
  const cx1 = Math.min(nav.cols - 1, Math.floor(x1 / cell) + PAD);
  const cz1 = Math.min(nav.rows - 1, Math.floor(z1 / cell) + PAD);
  const w = cx1 - cx0 + 1;
  const h = cz1 - cz0 + 1;
  if (w <= 0 || h <= 0) return null;
  // 0 open, 1 closed (terrain or a piece), 2 reached.
  const grid = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) grid[j * w + i] = nav.terrainSpeed(nav.index(cx0 + i, cz0 + j)) > 0 ? 0 : 1;
  const close = (idx: number): void => {
    const gx = idx % nav.cols;
    const gz = (idx - gx) / nav.cols;
    if (gx >= cx0 && gx <= cx1 && gz >= cz0 && gz <= cz1) grid[(gz - cz0) * w + (gx - cx0)] = 1;
  };
  const st = fortsOf(world);
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (!ofRings(b, city.id)) continue;
    const m = footMask(nav, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot);
    for (let k = 0; k < m.footCount; k++) close(m.foot[k]!);
    const rec = st.pieces.get(b.id);
    if (rec !== undefined) {
      for (let k = 0; k < rec.seal.length; k++) close(rec.seal[k]!);
    } else {
      // A piece forts has not adopted yet: the cells along its long axis, as forts will seal it.
      const hw = b.w * 0.5;
      const c = Math.cos(b.rot);
      const s = Math.sin(b.rot);
      walkCells(cell, b.x - hw * c, b.z + hw * s, b.x + hw * c, b.z - hw * s, (gx, gz) => {
        if (nav.inBounds(gx, gz)) close(nav.index(gx, gz));
      });
    }
  }
  const start = nearestOpen(grid, w, h, nav.cellX(tx) - cx0, nav.cellZ(tz) - cz0);
  if (start < 0) return null;
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  grid[start] = 2;
  queue[tail++] = start;
  // Bounds of the reached cells (box cells).
  let i0 = w;
  let j0 = h;
  let i1 = -1;
  let j1 = -1;
  while (head < tail) {
    const i = queue[head++]!;
    const x = i % w;
    const z = (i - x) / w;
    // Out at the box edge: the rings do not close round the Town Hall.
    if (x === 0 || z === 0 || x === w - 1 || z === h - 1) return null;
    if (x < i0) i0 = x;
    if (x > i1) i1 = x;
    if (z < j0) j0 = z;
    if (z > j1) j1 = z;
    if (grid[i - 1] === 0) {
      grid[i - 1] = 2;
      queue[tail++] = i - 1;
    }
    if (grid[i + 1] === 0) {
      grid[i + 1] = 2;
      queue[tail++] = i + 1;
    }
    if (grid[i - w] === 0) {
      grid[i - w] = 2;
      queue[tail++] = i - w;
    }
    if (grid[i + w] === 0) {
      grid[i + w] = 2;
      queue[tail++] = i + w;
    }
  }
  const count = tail;
  // Keep only the reached cells and PAD cells of outside round them.
  const ox = Math.max(0, i0 - PAD);
  const oz = Math.max(0, j0 - PAD);
  const ow = Math.min(w - 1, i1 + PAD) - ox + 1;
  const oh = Math.min(h - 1, j1 + PAD) - oz + 1;
  const mask = new Uint8Array(ow * oh);
  for (let j = 0; j < oh; j++) {
    const row = (oz + j) * w + ox;
    for (let i = 0; i < ow; i++) if (grid[row + i] === 2) mask[j * ow + i] = 1;
  }
  return { cx0: cx0 + ox, cz0: cz0 + oz, w: ow, h: oh, cell, mask, dist: sideDistances(mask, ow, oh, queue), count };
}

/**
 * Signed Chebyshev distances to the other side (see Inside.dist): a multi-source breadth-first pass
 * over the 8 neighbours from every cell of the other side, once for the inside and once for the
 * outside. `queue` is scratch of w x h.
 */
function sideDistances(mask: Uint8Array, w: number, h: number, queue: Int32Array): Int16Array {
  const dist = new Int16Array(w * h);
  for (const side of [1, 0]) {
    // Seeds: the cells of the other side, at distance 0; then spread over this side's cells.
    const seen = new Uint8Array(w * h);
    let head = 0;
    let tail = 0;
    for (let k = 0; k < w * h; k++) {
      if (mask[k] === side) continue;
      seen[k] = 1;
      queue[tail++] = k;
    }
    while (head < tail) {
      const i = queue[head++]!;
      const x = i % w;
      const z = (i - x) / w;
      // Seeds (the other side) count from 0; this side's cells from their own distance.
      const d = (mask[i] === side ? Math.abs(dist[i]!) : 0) + 1;
      for (let dz = -1; dz <= 1; dz++) {
        const zz = z + dz;
        if (zz < 0 || zz >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const n = zz * w + xx;
          if (seen[n] === 1) continue;
          seen[n] = 1;
          dist[n] = side === 1 ? d : -d;
          queue[tail++] = n;
        }
      }
    }
  }
  return dist;
}

/** The open grid cell nearest (i, j) within START_REACH cells, or -1 (also when (i, j) is off the box). */
function nearestOpen(grid: Uint8Array, w: number, h: number, i: number, j: number): number {
  if (i < 0 || j < 0 || i >= w || j >= h) return -1;
  for (let r = 0; r <= START_REACH; r++) {
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const x = i + di;
        const z = j + dj;
        if (x < 0 || z < 0 || x >= w || z >= h) continue;
        if (grid[z * w + x] === 0) return z * w + x;
      }
    }
  }
  return -1;
}
