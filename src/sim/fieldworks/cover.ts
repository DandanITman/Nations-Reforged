// Cover (docs/TECH.md section 24.4, GDD 9.11): a soldier standing in or right behind a finished field
// defense, on the side away from the shooter, has the work's `cover` share of incoming ranged hits
// turned into misses; on or right behind an own (or allied) wall piece or tower he has WALL_COVER.
// "Right behind" means within the footprint grown by COVER_PAD, with the line from the shooter
// passing through the footprint before it reaches him. Combat calls this in every ranged hit roll and
// in the hit chance label. A man on a wall top has WALL_MEN.cover from any side. No allocation.

import { WALL_MEN } from '../../data/armies';
import { FIELDWORKS } from '../../data/fieldworks';
import { allied } from '../cities/sides';
import { onWall } from '../combat/wallMen';
import { isPiece } from '../structures';
import type { Building, Soldier, Squad } from '../types';
import type { World } from '../World';
import { bandHalfDepth } from './footprint';
import { fieldStateOf } from './state';
import { COVER_PAD, PIECE_REFRESH, WALL_COVER } from './tuning';

/**
 * True when a soldier at (px, pz) is shielded by the rectangle (x, z, hw, hd, rot) from a shot coming
 * from (fx, fz): he stands within the rectangle grown by COVER_PAD (its depth taken as `nearHd` for a
 * work that holds a wider band of ground than its solid), the shooter stands outside it, and the line
 * from the shooter enters the solid before it reaches him.
 */
export function shieldedBy(
  x: number,
  z: number,
  hw: number,
  hd: number,
  rot: number,
  px: number,
  pz: number,
  fx: number,
  fz: number,
  nearHd = hd,
): boolean {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  // Soldier and shooter in the rectangle's local frame (+x along it, +z out of its front).
  const sdx = px - x;
  const sdz = pz - z;
  const sx = sdx * c - sdz * s;
  const sz = sdx * s + sdz * c;
  if (Math.abs(sx) > hw + COVER_PAD || Math.abs(sz) > nearHd + COVER_PAD) return false;
  const fdx = fx - x;
  const fdz = fz - z;
  const ax = fdx * c - fdz * s;
  const az = fdx * s + fdz * c;
  // Liang-Barsky: the part t in [t0, t1] of the segment shooter (t = 0) to soldier (t = 1) inside.
  const dx = sx - ax;
  const dz = sz - az;
  let t0 = 0;
  let t1 = 1;
  // Each slab: -hw <= ax + t dx <= hw, -hd <= az + t dz <= hd.
  if (dx === 0) {
    if (ax < -hw || ax > hw) return false;
  } else {
    let a = (-hw - ax) / dx;
    let b = (hw - ax) / dx;
    if (a > b) {
      const k = a;
      a = b;
      b = k;
    }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
  }
  if (dz === 0) {
    if (az < -hd || az > hd) return false;
  } else {
    let a = (-hd - az) / dz;
    let b = (hd - az) / dz;
    if (a > b) {
      const k = a;
      a = b;
      b = k;
    }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
  }
  // The shooter must be outside (t0 > 0) and the line must enter before the soldier.
  return t0 <= t1 && t0 > 0 && t0 < 1;
}

/** The wall pieces cover reads, refreshed once in a while and whenever the building count changes. */
function piecesOf(world: World): readonly Building[] {
  const st = fieldStateOf(world);
  const buildings = world.buildings;
  if (buildings.length !== st.piecesCount || world.time - st.piecesAt >= PIECE_REFRESH || world.time < st.piecesAt) {
    const list = st.pieces;
    list.length = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]!;
      if (isPiece(b)) list.push(b);
    }
    st.piecesCount = buildings.length;
    st.piecesAt = world.time;
  }
  return st.pieces;
}

/**
 * Cover of a soldier against a shot from (fromX, fromZ) (GDD 9.11): the share of ranged hits turned
 * into misses by a field defense or wall he stands in or behind. 0 when in the open.
 */
export function coverAt(world: World, soldier: Soldier, fromX: number, fromZ: number): number {
  const px = soldier.pos.x;
  const pz = soldier.pos.z;
  let best = 0;
  const works = world.fieldworks;
  const nav = world.map.nav;
  for (let i = 0; i < works.length; i++) {
    const f = works[i]!;
    const r = f.w * 0.5 + f.d + nav.cell + COVER_PAD;
    const dx = px - f.x;
    const dz = pz - f.z;
    if (dx * dx + dz * dz > r * r || f.state !== 'done') continue;
    const cover = FIELDWORKS[f.kind].cover;
    if (cover <= best) continue;
    if (shieldedBy(f.x, f.z, f.w * 0.5, f.d * 0.5, f.rot, px, pz, fromX, fromZ, bandHalfDepth(nav, f))) best = cover;
  }
  if (best >= WALL_COVER) return best;
  const sq = world.squadOfSoldier(soldier.id);
  if (sq === undefined) return best;
  // A man on a wall top stands behind its crenellations (combat/wallMen.ts, play-test round 3).
  if (onWall(sq)) return Math.max(best, WALL_MEN.cover);
  const pieces = piecesOf(world);
  for (let i = 0; i < pieces.length; i++) {
    const b = pieces[i]!;
    const r = (b.w + b.d) * 0.5 + COVER_PAD;
    const dx = px - b.x;
    const dz = pz - b.z;
    if (dx * dx + dz * dz > r * r || b.state !== 'done' || !allied(world, sq.owner, b.owner)) continue;
    if (shieldedBy(b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, px, pz, fromX, fromZ)) return WALL_COVER;
  }
  return best;
}

/** Mean cover of a squad's living soldiers against shots from (fromX, fromZ), for the hit chance label. */
export function squadCover(world: World, sq: Squad, fromX: number, fromZ: number): number {
  let n = 0;
  let sum = 0;
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive) continue;
    n++;
    sum += coverAt(world, so, fromX, fromZ);
  }
  return n > 0 ? sum / n : 0;
}
