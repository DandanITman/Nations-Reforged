// Wall pieces on the nav grid and their upkeep (docs/TECH.md section 23.3). Every piece seals its
// stretch of the ring: walls and towers block their footprint and seal cells from the moment the site
// is placed; a gate closes to everyone but its owner when it is finished; razing opens a piece again.
// The pieces are watched each tick for those changes (whoever made them), and upkeep is charged.

import { UPKEEP_PER_100M, UPKEEP_PER_TOWER } from '../../data/forts';
import { deferBlock, repathAround, setFootprint } from '../cities';
import { setGate } from '../structures';
import type { Building } from '../types';
import type { World } from '../World';
import { walkCells } from './geom';
import { dropTraps } from './traps';
import { fortsOf, type FortState, type PieceRec } from './state';
import { UPKEEP_PERIOD, UPKEEP_TICKS } from './tuning';

/** How far a soldier caught on a newly sealed cell may be pushed (m). */
const EVICT_RADIUS = 30;
const tmp = { x: 0, z: 0 };

const isPieceType = (t: string): t is PieceRec['type'] => t === 'wall' || t === 'gate' || t === 'tower';

/** Block cells for good (a wall's seal, a moat): soldiers on them step off, paths across them re-plan. */
export function blockCells(world: World, cells: Int32Array): void {
  if (cells.length === 0) return;
  const nav = world.map.nav;
  nav.addObstacle(cells);
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let k = 0; k < cells.length; k++) {
    const i = cells[k]!;
    const cx = i % nav.cols;
    const cz = (i - cx) / nav.cols;
    x0 = Math.min(x0, cx * nav.cell);
    z0 = Math.min(z0, cz * nav.cell);
    x1 = Math.max(x1, (cx + 1) * nav.cell);
    z1 = Math.max(z1, (cz + 1) * nav.cell);
  }
  if (deferBlock(world, x0, z0, x1, z1)) return;
  for (const sq of world.squads) {
    if (sq.destroyed) continue;
    for (const so of sq.soldiers) {
      if (!so.alive || so.pos.x < x0 || so.pos.x > x1 || so.pos.z < z0 || so.pos.z > z1) continue;
      const cx = nav.cellX(so.pos.x);
      const cz = nav.cellZ(so.pos.z);
      if (!nav.inBounds(cx, cz) || !nav.hasObstacle(nav.index(cx, cz))) continue;
      if (!nav.nearestWalkableInto(so.pos.x, so.pos.z, EVICT_RADIUS, tmp)) continue;
      so.pos.x = so.prevPos.x = tmp.x;
      so.pos.z = so.prevPos.z = tmp.z;
    }
  }
  repathAround(world, x0, z0, x1, z1);
}

/** The seal of a piece no plan describes (a loaded world): the cells along its long axis. */
function axisSeal(world: World, b: Building): Int32Array {
  const nav = world.map.nav;
  const hw = b.w * 0.5;
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const out: number[] = [];
  walkCells(nav.cell, b.x - hw * c, b.z + hw * s, b.x + hw * c, b.z - hw * s, (cx, cz) => {
    if (nav.inBounds(cx, cz)) out.push(nav.index(cx, cz));
  });
  return Int32Array.from(out);
}

/**
 * Start watching a piece placed as a site (or adopt one found in the world), with its seal cells.
 * Walls and towers block at once (footprint and seal); gates wait until finished.
 */
export function trackPiece(world: World, b: Building, seal: Int32Array | null): PieceRec | null {
  if (!isPieceType(b.type)) return null;
  const st = fortsOf(world);
  const old = st.pieces.get(b.id);
  if (old !== undefined) return old;
  const rec: PieceRec = {
    id: b.id,
    b,
    type: b.type,
    seal: seal ?? axisSeal(world, b),
    state: b.state,
    owner: b.owner,
    blocked: false,
    gated: false,
  };
  st.pieces.set(b.id, rec);
  st.list.push(rec);
  apply(world, st, rec, b);
  return rec;
}

/** Bring the nav grid in line with a piece's state and owner. */
function apply(world: World, st: FortState, rec: PieceRec, b: Building): void {
  const nav = world.map.nav;
  if (rec.type === 'gate') {
    const want = b.state === 'done';
    if (rec.gated && (!want || rec.owner !== b.owner)) {
      nav.setGate(rec.seal, -1);
      setGate(world, b, false);
      rec.gated = false;
    }
    if (want && !rec.gated) {
      setGate(world, b, true);
      nav.setGate(rec.seal, b.owner);
      rec.gated = true;
    }
  } else {
    const want = b.state !== 'razed';
    if (want && !rec.blocked) {
      blockCells(world, rec.seal);
      setFootprint(world, b, true);
      rec.blocked = true;
    } else if (!want && rec.blocked) {
      nav.removeObstacle(rec.seal);
      setFootprint(world, b, false);
      rec.blocked = false;
    }
  }
  rec.state = b.state;
  rec.owner = b.owner;
  void st;
}

/**
 * Take a removed piece off the nav grid (its seal, and its footprint and gate cells should whoever
 * removed it not have freed them; both are idempotent) and stop watching it (the caller drops it from
 * st.list).
 */
function release(world: World, st: FortState, rec: PieceRec): void {
  const nav = world.map.nav;
  if (rec.blocked) nav.removeObstacle(rec.seal);
  if (rec.gated) nav.setGate(rec.seal, -1);
  setFootprint(world, rec.b, false);
  setGate(world, rec.b, false);
  rec.blocked = false;
  rec.gated = false;
  st.pieces.delete(rec.id);
}

/**
 * Change a piece in place (play-test round 5: a wall into a gate, or back): it lets go of the nav grid
 * as it was, `change` makes it the new piece, and it is tracked again with the same seal, so a new
 * gate shuts its cells to everyone but its owner and a new wall blocks them.
 */
export function retypePiece(world: World, b: Building, change: () => void): void {
  const st = fortsOf(world);
  const rec = st.pieces.get(b.id);
  const seal = rec !== undefined ? rec.seal : null;
  if (rec !== undefined) {
    release(world, st, rec);
    const i = st.list.indexOf(rec);
    if (i >= 0) st.list.splice(i, 1);
  } else {
    setFootprint(world, b, false);
    setGate(world, b, false);
  }
  change();
  trackPiece(world, b, seal);
}

/**
 * One tick of the pieces: adopt pieces nobody tracks yet, and follow each one's state and owner
 * (a gate closes when finished, a razed piece opens, a removed one lets go of its cells). The traps
 * of a piece that was razed, removed or changed hands go with it.
 */
export function stepPieces(world: World): void {
  const st = fortsOf(world);
  if (st.scanned !== world.buildings.length) {
    st.scanned = world.buildings.length;
    const all = world.buildings;
    for (let i = 0; i < all.length; i++) {
      const b = all[i]!;
      if (b.fort !== null && isPieceType(b.type) && !st.pieces.has(b.id)) trackPiece(world, b, null);
    }
  }
  const list = st.list;
  let n = 0;
  let gone = false;
  for (let i = 0; i < list.length; i++) {
    const rec = list[i]!;
    const b = world.getBuilding(rec.id);
    if (b === undefined) {
      release(world, st, rec);
      dropTraps(world, rec.id);
      gone = true;
      continue;
    }
    list[n++] = rec;
    if (b.state === rec.state && b.owner === rec.owner) continue;
    const lost = b.owner !== rec.owner || b.state === 'razed';
    apply(world, st, rec, b);
    if (lost) dropTraps(world, rec.id);
  }
  list.length = n;
  if (gone) forgetEmptyRings(world);
}

/** A city whose last wall piece was taken away (cancelled sites) has no walls again. */
function forgetEmptyRings(world: World): void {
  for (const c of world.cities) {
    if (c.fortLayout === null) continue;
    let any = false;
    for (const b of world.buildings) {
      if (b.city === c.id && b.fort !== null && isPieceType(b.type)) {
        any = true;
        break;
      }
    }
    if (any) continue;
    c.fortLayout = null;
    c.fortEra = 0;
    c.fortStep = 0;
  }
}

/** Upkeep (GDD 8.1): PlayerState.upkeep kept current, and paid in wealth once a minute. */
export function stepUpkeep(world: World, dt: number): void {
  const st = fortsOf(world);
  const states = world.playerStates;
  if (world.tick % UPKEEP_TICKS === 0) {
    for (let p = 0; p < states.length; p++) states[p]!.upkeep = 0;
    const list = st.list;
    for (let i = 0; i < list.length; i++) {
      const rec = list[i]!;
      if (rec.state !== 'done' || rec.type === 'gate') continue;
      const ps = states[rec.owner];
      if (ps === undefined) continue;
      if (rec.type === 'tower') ps.upkeep += UPKEEP_PER_TOWER;
      else ps.upkeep += (UPKEEP_PER_100M * (world.getBuilding(rec.id)?.w ?? 0)) / 100;
    }
    for (let p = 0; p < states.length; p++) states[p]!.upkeep = Math.round(states[p]!.upkeep * 100) / 100;
  }
  st.upkeepT += dt;
  if (st.upkeepT + 1e-9 < UPKEEP_PERIOD) return;
  st.upkeepT -= UPKEEP_PERIOD;
  for (let p = 0; p < states.length; p++) {
    const ps = states[p]!;
    if (ps.upkeep > 0) ps.resources.wealth = Math.max(0, ps.resources.wealth - ps.upkeep);
  }
}
