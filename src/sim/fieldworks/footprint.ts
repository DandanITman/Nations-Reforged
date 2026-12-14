// Blocking field works on the nav grid (docs/TECH.md section 24.4): a finished palisade, gabion,
// abatis or tank trap blocks the cells under its footprint like a building (NavGrid obstacles, ref
// counted), pushes soldiers caught there to the nearest open spot, and makes paths that cross it
// re-plan. Thin works are widened to at least one cell deep so they always leave a line of blocked
// cells. Razing or removing the work frees exactly the cells it holds.

import type { Vec2 } from '../../core/math';
import { FIELDWORKS } from '../../data/fieldworks';
import { repathAround } from '../cities/footprint';
import { footMask } from '../cities/geometry';
import type { NavGrid } from '../nav/NavGrid';
import type { Fieldwork } from '../types';
import type { World } from '../World';
import { fieldStateOf, swapRemove } from './state';

/** How far a soldier caught inside a new footprint may be pushed (m). */
const EVICT_RADIUS = 20;

const tmp: Vec2 = { x: 0, z: 0 };

/** Half depth a blocking work takes on the nav grid: its own, or half a cell at least. */
const navHalfDepth = (nav: NavGrid, f: Fieldwork): number => Math.max(f.d * 0.5, nav.cell * 0.5 + 0.01);

/**
 * Half depth of the band a work really holds on the ground: a blocking work holds its nav cells
 * (widened to a cell, so men stand off it by up to half a cell more), anything else its footprint.
 * Cover and anti-cavalry contact measure from this band.
 */
export function bandHalfDepth(nav: NavGrid, f: Fieldwork): number {
  return FIELDWORKS[f.kind].blocks ? navHalfDepth(nav, f) + nav.cell * 0.25 : f.d * 0.5;
}

/**
 * The nav cells `f` would block (cells whose centre lies inside its widened footprint), written into
 * a fresh array. Empty when it does not block.
 */
export function workCells(world: World, f: Fieldwork): Int32Array {
  const nav = world.map.nav;
  if (!FIELDWORKS[f.kind].blocks) return new Int32Array(0);
  const m = footMask(nav, f.x, f.z, f.w * 0.5, navHalfDepth(nav, f), f.rot);
  return m.foot.slice(0, m.footCount);
}

/** True when `f` blocks nav cells right now. */
export function holdsCells(world: World, id: number): boolean {
  return fieldStateOf(world).heldIds.includes(id);
}

/** Block the cells under a finished blocking work (idempotent), evict soldiers there and re-plan paths. */
export function blockWork(world: World, f: Fieldwork): void {
  if (!FIELDWORKS[f.kind].blocks) return;
  const st = fieldStateOf(world);
  if (st.heldIds.includes(f.id)) return;
  const cells = workCells(world, f);
  if (cells.length === 0) return;
  const nav = world.map.nav;
  nav.addObstacle(cells);
  st.heldIds.push(f.id);
  st.heldCells.push(cells);
  const r = Math.max(f.w, f.d, nav.cell) + nav.cell;
  evict(world, nav, cells, f.x - r, f.z - r, f.x + r, f.z + r);
  repathAround(world, f.x - r, f.z - r, f.x + r, f.z + r);
}

/** Free the cells a work holds (razed or removed). Idempotent. */
export function freeWork(world: World, id: number): void {
  const st = fieldStateOf(world);
  const i = st.heldIds.indexOf(id);
  if (i < 0) return;
  world.map.nav.removeObstacle(st.heldCells[i]!);
  swapRemove(st.heldIds, i);
  swapRemove(st.heldCells, i);
}

/** Free the cells of works that left the world or were razed by someone else. */
export function sweepFootprints(world: World): void {
  const st = fieldStateOf(world);
  const ids = st.heldIds;
  for (let i = ids.length - 1; i >= 0; i--) {
    const f = world.getFieldwork(ids[i]!);
    if (f === undefined || f.state === 'razed') freeWork(world, ids[i]!);
  }
}

/** True when (x, z) lies on one of `cells`. */
function onCells(nav: NavGrid, cells: Int32Array, x: number, z: number): boolean {
  const cx = nav.cellX(x);
  const cz = nav.cellZ(z);
  if (!nav.inBounds(cx, cz)) return false;
  const k = nav.index(cx, cz);
  for (let i = 0; i < cells.length; i++) if (cells[i] === k) return true;
  return false;
}

/** Push soldiers, anchors and guns standing on the new cells to the nearest walkable spot. */
function evict(world: World, nav: NavGrid, cells: Int32Array, x0: number, z0: number, x1: number, z1: number): void {
  const prev = nav.mover;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.garrison >= 0) continue;
    nav.mover = sq.owner;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      const p = so.pos;
      if (!so.alive || p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1 || !onCells(nav, cells, p.x, p.z)) continue;
      if (!nav.nearestWalkableInto(p.x, p.z, EVICT_RADIUS, tmp)) continue;
      p.x = so.prevPos.x = tmp.x;
      p.z = so.prevPos.z = tmp.z;
    }
    const a = sq.anchor;
    if (a.x >= x0 && a.x <= x1 && a.z >= z0 && a.z <= z1 && onCells(nav, cells, a.x, a.z) && nav.nearestWalkableInto(a.x, a.z, EVICT_RADIUS, tmp)) {
      a.x = sq.prevAnchor.x = tmp.x;
      a.z = sq.prevAnchor.z = tmp.z;
      const g = sq.gun;
      if (g !== null) {
        g.pos.x = g.prevPos.x = tmp.x;
        g.pos.z = g.prevPos.z = tmp.z;
      }
    }
  }
  nav.mover = prev;
}
