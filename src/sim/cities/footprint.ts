// Solid building footprints on the nav grid (docs/TECH.md section 22.2): a site blocks the nav cells
// whose centre lies inside its footprint from the moment it is placed. Placement keeps a ring of
// walkable cells around every solid building, so a footprint never cuts the map apart. Soldiers
// caught inside are pushed to the nearest walkable spot, and squads whose paths cross the new block
// get the crossing stretch re-planned (NavGrid.version is bumped for any other path cache).

import type { Vec2 } from '../../core/math';
import { BUILDINGS } from '../../data/buildings';
import type { NavGrid } from '../nav/NavGrid';
import { repairPath } from '../nav/repair';
import type { Building } from '../types';
import type { World } from '../World';
import { footMask } from './geometry';

/** How far a soldier caught inside a new footprint may be pushed (m). */
const EVICT_RADIUS = 30;

/** Nav cells each world's blocked buildings hold, by building id. */
const held = new WeakMap<World, Map<number, Int32Array>>();
const tmp: Vec2 = { x: 0, z: 0 };

/**
 * A batch of blocks (play-test round 10, perf): while one runs, evictions and path repairs wait and
 * then run once over the box of every block in it. A fort plan of thirty pieces used to scan every
 * soldier and repair every crossing path once per piece.
 */
let batch: { world: World; depth: number; x0: number; z0: number; x1: number; z1: number } | null = null;

/** Run `fn` as one batch of blocks (see `batch`); nests. */
export function blockBatch(world: World, fn: () => void): void {
  if (batch !== null && batch.world !== world) {
    fn();
    return;
  }
  batch ??= { world, depth: 0, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  batch.depth++;
  try {
    fn();
  } finally {
    const b = batch;
    if (--b.depth === 0) {
      batch = null;
      if (b.x0 <= b.x1) {
        evict(world, world.map.nav, b.x0, b.z0, b.x1, b.z1);
        repathAround(world, b.x0, b.z0, b.x1, b.z1);
      }
    }
  }
}

/** True when a batch takes the eviction and repair of this box (the caller skips its own). */
export function deferBlock(world: World, x0: number, z0: number, x1: number, z1: number): boolean {
  const b = batch;
  if (b === null || b.world !== world) return false;
  if (x0 < b.x0) b.x0 = x0;
  if (z0 < b.z0) b.z0 = z0;
  if (x1 > b.x1) b.x1 = x1;
  if (z1 > b.z1) b.z1 = z1;
  return true;
}

function heldOf(world: World): Map<number, Int32Array> {
  let m = held.get(world);
  if (m === undefined) {
    m = new Map();
    held.set(world, m);
  }
  return m;
}

/** The nav cell indices a building blocks right now (empty when none). */
export function footprintCells(world: World, buildingId: number): readonly number[] {
  const cells = held.get(world)?.get(buildingId);
  return cells === undefined ? [] : Array.from(cells);
}

/** The nav cells a building blocks right now, without a copy (read only), or undefined when none. */
export function heldCells(world: World, buildingId: number): Int32Array | undefined {
  return held.get(world)?.get(buildingId);
}

/**
 * Block (or free) the nav cells under a solid building's footprint and make paths through it
 * re-plan. Idempotent: blocking a building twice holds its cells once, and freeing releases exactly
 * the cells it holds. Farms and other open buildings never block.
 */
export function setFootprint(world: World, b: Building, blocked: boolean, evictUnits = true): void {
  const def = BUILDINGS[b.type];
  if (def === undefined || !def.solid) return;
  const nav = world.map.nav;
  const byId = heldOf(world);
  const cur = byId.get(b.id);
  if (!blocked) {
    if (cur !== undefined) {
      nav.removeObstacle(cur);
      byId.delete(b.id);
    }
    return;
  }
  if (cur !== undefined) return;

  const m = footMask(nav, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot);
  const cells = m.foot.slice(0, m.footCount);
  // The box of cells that may change, in meters.
  const x0 = (m.cx0 + 1) * nav.cell;
  const z0 = (m.cz0 + 1) * nav.cell;
  const x1 = (m.cx0 + m.w - 1) * nav.cell;
  const z1 = (m.cz0 + m.h - 1) * nav.cell;
  nav.addObstacle(cells);
  byId.set(b.id, cells);
  // A guest needs placement checks, but unit positions and paths come from the host.
  if (!evictUnits) return;
  if (deferBlock(world, x0, z0, x1, z1)) return;
  evict(world, nav, x0, z0, x1, z1);
  repathAround(world, x0, z0, x1, z1);
}

/** True when (x, z) lies in the box and on a cell a building now blocks. */
function caught(nav: NavGrid, x: number, z: number, x0: number, z0: number, x1: number, z1: number): boolean {
  if (x < x0 || x > x1 || z < z0 || z > z1) return false;
  const cx = nav.cellX(x);
  const cz = nav.cellZ(z);
  return nav.inBounds(cx, cz) && nav.hasObstacle(nav.index(cx, cz));
}

/**
 * Push soldiers, anchors and guns standing on newly blocked cells to the nearest walkable spot (for
 * their owner: gates open to them count as walkable).
 */
function evict(world: World, nav: NavGrid, x0: number, z0: number, x1: number, z1: number): void {
  const prev = nav.mover;
  for (const sq of world.squads) {
    if (sq.destroyed) continue;
    nav.mover = sq.owner;
    for (const so of sq.soldiers) {
      if (!so.alive || !caught(nav, so.pos.x, so.pos.z, x0, z0, x1, z1)) continue;
      if (!nav.nearestWalkableInto(so.pos.x, so.pos.z, EVICT_RADIUS, tmp)) continue;
      so.pos.x = so.prevPos.x = tmp.x;
      so.pos.z = so.prevPos.z = tmp.z;
    }
    const a = sq.anchor;
    if (caught(nav, a.x, a.z, x0, z0, x1, z1) && nav.nearestWalkableInto(a.x, a.z, EVICT_RADIUS, tmp)) {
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

/**
 * Re-plan the stretch of every squad path that crosses blocked cells inside the box (after a
 * footprint appeared there). Returns how many squads changed their path. The economy can call it
 * for any other change that blocks cells.
 */
export function repathAround(world: World, x0: number, z0: number, x1: number, z1: number): number {
  const nav = world.map.nav;
  const prev = nav.mover;
  let changed = 0;
  for (const sq of world.squads) {
    if (sq.destroyed || sq.path.length === 0) continue;
    // Gates are open to their owner only: plan as this squad's owner.
    nav.mover = sq.owner;
    const r = repairPath(nav, sq.anchor, sq.path, x0, z0, x1, z1);
    if (r === 'local' || r === 'full') changed++;
  }
  nav.mover = prev;
  return changed;
}
