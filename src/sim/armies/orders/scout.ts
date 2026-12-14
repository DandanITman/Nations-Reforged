// Auto Scout (docs/TECH.md section 24.2): each squad of the army rides to the nearest unexplored
// ground of the owner's explored grid (squads spread to different spots), keeps ARMY.scoutAvoid from
// enemy squads and runs from them. Spots it cannot reach are given up on.

import { ARMY } from '../../../data/armies';
import type { Squad } from '../../types';
import { dist, type Ctx } from '../ctx';
import { arrived, moveTo } from '../drive';
import { writeLine } from '../route';
import { nearestContact } from '../sense';
import { recOf } from '../state';
import { stances } from './common';

/** Search every this many vision cells (coarser is cheaper). */
const STEP = 2;
/** Spots of different squads stay this far apart (m). */
const SEP = 70;
/** A squad runs this far from an enemy that comes too close (m). */
const FLEE = 60;
/** New spot searches per think (each can scan much of the grid). */
const SEARCHES = 2;
/** A squad keeps riding to its spot this long even after the spot was seen from afar (s). */
const SPOT_KEEP = 25;
/** A run from an enemy that still leads away from it is kept this long (s). */
const FLEE_KEEP = 8;
/** After a search found nothing, wait this long before searching again (s). */
const RETRY = 10;

const tx: number[] = [];
const tz: number[] = [];
let foundX = 0;
let foundZ = 0;

/** Explored for the owner: from the grid when the vision module keeps one, else by asking. */
function isExplored(c: Ctx, grid: Uint8Array | null, x: number, z: number): boolean {
  if (grid === null) return c.world.vision.explored(c.owner, x, z);
  const v = c.world.vision;
  const cx = Math.floor(x / v.cell);
  const cz = Math.floor(z / v.cell);
  if (cx < 0 || cz < 0 || cx >= v.cols || cz >= v.rows) return true;
  return grid[cz * v.cols + cx] !== 0;
}

/** A spot is fit when no known enemy is near it and no other squad goes near it. */
function fit(c: Ctx, x: number, z: number): boolean {
  for (let i = 0; i < tx.length; i++) if (dist(tx[i]!, tz[i]!, x, z) < SEP) return false;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (e.military && dist(e.x, e.z, x, z) < ARMY.scoutAvoid) return false;
  }
  return true;
}

/** Nearest fit unexplored, walkable spot to (x, z) into foundX / foundZ. */
function nearestUnexplored(c: Ctx, grid: Uint8Array | null, x: number, z: number): boolean {
  const v = c.world.vision;
  const nav = c.world.map.nav;
  const cell = v.cell;
  const ox = Math.floor(x / cell);
  const oz = Math.floor(z / cell);
  const maxR = Math.max(v.cols, v.rows);
  nav.mover = c.owner;
  for (let r = STEP; r <= maxR; r += STEP) {
    let best = Infinity;
    for (let dz = -r; dz <= r; dz += STEP) {
      const edge = dz === -r || dz === r;
      for (let dx = -r; dx <= r; dx += edge ? STEP : 2 * r) {
        const cx = ox + dx;
        const cz = oz + dz;
        if (cx < 0 || cz < 0 || cx >= v.cols || cz >= v.rows) continue;
        if (c.b.skip.has(cz * v.cols + cx)) continue;
        const px = (cx + 0.5) * cell;
        const pz = (cz + 0.5) * cell;
        if (isExplored(c, grid, px, pz) || !nav.isWalkable(px, pz) || !fit(c, px, pz)) continue;
        const d = dx * dx + dz * dz;
        if (d < best) {
          best = d;
          foundX = px;
          foundZ = pz;
        }
      }
    }
    if (best < Infinity) {
      nav.mover = -1;
      return true;
    }
  }
  nav.mover = -1;
  return false;
}

/** Vision cell index of (x, z). */
function cellOf(c: Ctx, x: number, z: number): number {
  const v = c.world.vision;
  return Math.floor(z / v.cell) * v.cols + Math.floor(x / v.cell);
}

/** Run from an enemy at (fromX, fromZ); a run under way that still leads away from it is kept. */
function flee(c: Ctx, sq: Squad, fromX: number, fromZ: number): void {
  const rec = recOf(c.st, sq);
  const dNow = dist(sq.anchor.x, sq.anchor.z, fromX, fromZ);
  if (rec.kind === 'move' && sq.order.kind === 'move' && c.time - rec.at < FLEE_KEEP && dist(rec.gx, rec.gz, fromX, fromZ) > dNow + FLEE * 0.5) return;
  const d = Math.max(1e-6, dNow);
  const x = sq.anchor.x + ((sq.anchor.x - fromX) / d) * FLEE;
  const z = sq.anchor.z + ((sq.anchor.z - fromZ) / d) * FLEE;
  moveTo(c.world, c.st, sq, x, z, Number.NaN, true);
}

export function orderAutoScout(c: Ctx): void {
  const b = c.b;
  const grid = c.world.vision.exploredGrid(c.owner);
  tx.length = 0;
  tz.length = 0;
  stances(c, 'retreat');
  let searches = 0;
  let any = false;
  let fled = false;
  let searchedOut = false;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const e = nearestContact(c.contacts, sq.anchor.x, sq.anchor.z, ARMY.scoutAvoid, true);
    if (e !== null) {
      flee(c, sq, e.x, e.z);
      fled = true;
      continue;
    }
    const rec = recOf(c.st, sq);
    if (rec.kind === 'move' && rec.at >= sq.manualAt) {
      const done = arrived(c.st, sq, 6);
      const unexplored = !isExplored(c, grid, rec.gx, rec.gz);
      // Keep riding to the spot (seen from afar or not) until there, for a while at most.
      if (!done && (unexplored || c.time - rec.at < SPOT_KEEP) && fit(c, rec.gx, rec.gz)) {
        tx.push(rec.gx);
        tz.push(rec.gz);
        any = true;
        continue;
      }
      // Got as close as it could and the spot is still unexplored: out of reach, give it up.
      if (done && unexplored) b.skip.add(cellOf(c, rec.gx, rec.gz));
    }
    if (searches >= SEARCHES || (b.phase === 'done' && c.time - b.phaseAt < RETRY)) continue;
    searches++;
    if (nearestUnexplored(c, grid, sq.anchor.x, sq.anchor.z)) {
      moveTo(c.world, c.st, sq, foundX, foundZ, Number.NaN);
      tx.push(foundX);
      tz.push(foundZ);
      any = true;
    } else searchedOut = true;
  }
  if (searchedOut && !any) {
    b.phase = 'done';
    b.phaseAt = c.time;
  } else if (any) b.phase = 'scout';
  if (tx.length > 0) writeLine(c.army, b, c.cx, c.cz, tx[0]!, tz[0]!);
  else c.army.path.length = 0;
  c.army.label = fled ? 'Avoiding enemies' : any ? 'Scouting' : b.phase === 'done' ? 'Map explored' : 'Scouting';
}
