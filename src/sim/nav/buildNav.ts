// Fill a map's nav grid from terrain (docs/TECH.md section 7 nav cost table).

import { heightAt, terrainAt } from '../map/heightfield';
import { TerrainKind, type Bridge, type MapData } from '../map/types';

const TAN25 = Math.tan((25 * Math.PI) / 180);
const TAN35 = Math.tan((35 * Math.PI) / 180);
/** Cells this far from the map edge are always blocked. */
export const NAV_BORDER = 2;

export interface NavBuildOptions {
  /** Water up to this depth is wadeable (Shallow, speed 0.5). Deeper water blocks. */
  shallowMax: number;
}

/**
 * Write speed factors for every cell of `map.nav`:
 * deep water anywhere in the cell and cliffs (kind or slope over 35 degrees) block; shallow water
 * 0.5; forest 0.75; rock or slopes over 25 degrees 0.9; open ground 1.0. Tree trunks and rocks
 * block their cells, bridge decks override to 1.0 (see markBridge), and a border of NAV_BORDER
 * cells is blocked.
 */
export function buildNavGrid(map: MapData, options: NavBuildOptions): void {
  const nav = map.nav;
  const cols = nav.cols;
  const rows = nav.rows;
  const cell = nav.cell;
  const half = cell * 0.5;
  const speed = nav.speed;
  const water = map.waterLevel;
  const tan25sq = TAN25 * TAN25;
  const tan35sq = TAN35 * TAN35;

  // Ground heights at the cell corners and edge midpoints, sampled once and shared by neighbouring
  // cells. With an integer cell size these points are exactly the ones each cell would sample.
  const lattice = Number.isInteger(cell);
  const cw = cols + 1;
  const corner = lattice ? new Float64Array(cw * (rows + 1)) : null;
  const vEdge = lattice ? new Float64Array(cw * rows) : null;
  const hEdge = lattice ? new Float64Array(cols * (rows + 1)) : null;
  if (corner !== null && vEdge !== null && hEdge !== null) {
    for (let cz = 0; cz <= rows; cz++) {
      for (let cx = 0; cx <= cols; cx++) {
        corner[cz * cw + cx] = heightAt(map, cx * cell, cz * cell);
        if (cz < rows) vEdge[cz * cw + cx] = heightAt(map, cx * cell, (cz + 0.5) * cell);
        if (cx < cols) hEdge[cz * cols + cx] = heightAt(map, (cx + 0.5) * cell, cz * cell);
      }
    }
  }

  for (let cz = 0; cz < rows; cz++) {
    const z = (cz + 0.5) * cell;
    for (let cx = 0; cx < cols; cx++) {
      const x = (cx + 0.5) * cell;
      const i = cz * cols + cx;
      const depth = water - heightAt(map, x, z);
      // A soldier may stand anywhere in the cell, so its deepest point decides. A nav cell lies
      // inside one bilinear height cell, where the ground is lowest at one of its corners.
      const c0 = cz * cw + cx;
      const low =
        corner !== null
          ? Math.min(corner[c0]!, corner[c0 + 1]!, corner[c0 + cw]!, corner[c0 + cw + 1]!)
          : Math.min(
              heightAt(map, x - half, z - half),
              heightAt(map, x + half, z - half),
              heightAt(map, x - half, z + half),
              heightAt(map, x + half, z + half),
            );
      if (depth > options.shallowMax || water - low > options.shallowMax) {
        speed[i] = 0;
        continue;
      }
      if (depth > 0) {
        speed[i] = 128;
        continue;
      }
      let sx: number;
      let sz: number;
      if (vEdge !== null && hEdge !== null) {
        sx = (vEdge[cz * cw + cx + 1]! - vEdge[cz * cw + cx]!) / cell;
        sz = (hEdge[(cz + 1) * cols + cx]! - hEdge[cz * cols + cx]!) / cell;
      } else {
        sx = (heightAt(map, x + half, z) - heightAt(map, x - half, z)) / cell;
        sz = (heightAt(map, x, z + half) - heightAt(map, x, z - half)) / cell;
      }
      const s2 = sx * sx + sz * sz;
      const kind = terrainAt(map, x, z);
      if (kind === TerrainKind.Cliff || s2 > tan35sq) speed[i] = 0;
      else if (kind === TerrainKind.Forest) speed[i] = 191;
      else if (kind === TerrainKind.Rock || s2 > tan25sq) speed[i] = 230;
      else speed[i] = 255;
    }
  }

  // Tree trunks block their own cell.
  for (const t of map.trees) nav.setCell(nav.cellX(t.x), nav.cellZ(t.z), 0);

  // Rocks block their own cell and every cell whose centre is inside the radius.
  for (const r of map.rocks) {
    nav.setCell(nav.cellX(r.x), nav.cellZ(r.z), 0);
    const x0 = nav.cellX(r.x - r.radius);
    const x1 = nav.cellX(r.x + r.radius);
    const z0 = nav.cellZ(r.z - r.radius);
    const z1 = nav.cellZ(r.z + r.radius);
    const r2 = r.radius * r.radius;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const dx = (cx + 0.5) * cell - r.x;
        const dz = (cz + 0.5) * cell - r.z;
        if (dx * dx + dz * dz <= r2) nav.setCell(cx, cz, 0);
      }
    }
  }

  // Bridge decks are full speed whatever lies under them.
  for (const b of map.bridges) markBridge(map, b);

  // Blocked border.
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) {
      if (cx < NAV_BORDER || cz < NAV_BORDER || cx >= cols - NAV_BORDER || cz >= rows - NAV_BORDER) {
        speed[cz * cols + cx] = 0;
      }
    }
  }
}

/**
 * Bridge deck cells. Cells that lie wholly on the deck are full speed whatever is under them, so a
 * soldier in one always stands where surfaceAt gives the deck, never beside it over the riverbed.
 * The other cells the deck covers are blocked where they are wet (no wading under the deck) and
 * along its sides (the railings), so the deck is entered only at its ends.
 */
function markBridge(map: MapData, b: Bridge): void {
  const nav = map.nav;
  const cell = nav.cell;
  const dx = b.x2 - b.x1;
  const dz = b.z2 - b.z1;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6 || b.width <= 0) return;
  const ux = dx / len;
  const uz = dz / len;
  // Half the extent of a cell across the deck axis.
  const ext = (Math.abs(ux) + Math.abs(uz)) * cell * 0.5;
  const halfW = b.width * 0.5;
  // Centres this close to the axis keep the whole cell on the deck. A band at least `ext` wide
  // on each side is always 4-connected, so a very narrow deck still gets a walkable line.
  const band = Math.max(ext + 1e-3, halfW - ext - 1e-4);
  const reach = halfW + ext;
  const x0 = nav.cellX(Math.min(b.x1, b.x2) - reach);
  const x1 = nav.cellX(Math.max(b.x1, b.x2) + reach);
  const z0 = nav.cellZ(Math.min(b.z1, b.z2) - reach);
  const z1 = nav.cellZ(Math.max(b.z1, b.z2) + reach);
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) {
      const x = (cx + 0.5) * cell;
      const z = (cz + 0.5) * cell;
      const px = x - b.x1;
      const pz = z - b.z1;
      const along = px * ux + pz * uz;
      if (along <= -ext || along >= len + ext) continue;
      const side = Math.abs(px * uz - pz * ux);
      if (side >= reach) continue;
      const onSpan = along >= 0 && along <= len;
      if (onSpan && side <= band) nav.setCell(cx, cz, 1);
      else if (onSpan || heightAt(map, x, z) < map.waterLevel) nav.setCell(cx, cz, 0);
    }
  }
}
