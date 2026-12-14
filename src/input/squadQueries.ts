// Screen-space squad queries for selection: nearest squad under the cursor, box hits, on-screen squads.
// Soldiers are tested at their interpolated render position, at body height above the walking surface.
// An optional `accept` filter drops squads the viewer cannot pick (enemies in fog, citizens sheltered in a
// Town Hall; milestone 5). Play-test round: the box select priority (army kinds before civil units).

import type { Vec2 } from '../core/math';
import { surfaceAt } from '../sim/map/heightfield';
import type { Soldier, Squad } from '../sim/types';
import type { World } from '../sim/World';
import type { ScreenProjector } from './ScreenProjector';

/** Height above the walking surface used as a soldier's screen point (mid body of a 1.75 m soldier). */
export const BODY_Y = 0.9;
/** Height above the walking surface of a squad's strategic zoom badge (StrategicView draws it there). */
export const ICON_Y = 4;

/** Project a soldier's interpolated position. False when behind the camera. */
function projectSoldier(world: World, proj: ScreenProjector, so: Soldier, alpha: number): boolean {
  const x = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
  const z = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
  return proj.project(x, surfaceAt(world.map, x, z) + BODY_Y, z);
}

/** Mean position of a squad's alive soldiers (interpolated). False when none are alive. */
export function squadCentre(sq: Squad, alpha: number, out: Vec2): boolean {
  let n = 0;
  let sx = 0;
  let sz = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    sx += so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
    sz += so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
    n++;
  }
  if (n === 0) return false;
  out.x = sx / n;
  out.z = sz / n;
  return true;
}

/** Centre of several squads (mean over all their alive soldiers). False when none are alive. */
export function groupCentre(world: World, ids: Iterable<number>, alpha: number, out: Vec2): boolean {
  let n = 0;
  let sx = 0;
  let sz = 0;
  for (const id of ids) {
    const sq = world.getSquad(id);
    if (!sq) continue;
    for (const so of sq.soldiers) {
      if (!so.alive) continue;
      sx += so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
      sz += so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
      n++;
    }
  }
  if (n === 0) return false;
  out.x = sx / n;
  out.z = sz / n;
  return true;
}

const scratch: Vec2 = { x: 0, z: 0 };

/** A squad filter for picking; true keeps the squad. */
export type SquadFilter = (sq: Squad) => boolean;

/**
 * The squad whose soldier projects nearest to (px, py), within `radius` pixels.
 * When `iconRadius` > 0 the squad badge also counts (strategic zoom icons), within that radius.
 */
export function pickSquad(
  world: World,
  proj: ScreenProjector,
  alpha: number,
  px: number,
  py: number,
  radius: number,
  iconRadius: number,
  accept?: SquadFilter,
): Squad | null {
  return pickNearest(world, proj, alpha, px, py, radius, iconRadius, -1, accept);
}

/**
 * Like pickSquad, but only squads that `player` does not own (attack targets).
 * An own soldier nearer the cursor never hides an enemy behind it.
 */
export function pickEnemySquad(
  world: World,
  proj: ScreenProjector,
  alpha: number,
  px: number,
  py: number,
  radius: number,
  iconRadius: number,
  player: number,
  accept?: SquadFilter,
): Squad | null {
  return pickNearest(world, proj, alpha, px, py, radius, iconRadius, player, accept);
}

/** Shared pick. Squads owned by `skipOwner` are ignored (-1 keeps every squad), and those `accept` refuses. */
function pickNearest(
  world: World,
  proj: ScreenProjector,
  alpha: number,
  px: number,
  py: number,
  radius: number,
  iconRadius: number,
  skipOwner: number,
  accept: SquadFilter | undefined,
): Squad | null {
  let best: Squad | null = null;
  let bestD2 = radius * radius;
  const iconR2 = iconRadius * iconRadius;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.owner === skipOwner || sq.destroyed) continue;
    if (accept !== undefined && !accept(sq)) continue;
    for (const so of sq.soldiers) {
      if (!so.alive || !projectSoldier(world, proj, so, alpha)) continue;
      const dx = proj.sx - px;
      if (Math.abs(dx) >= radius) continue;
      const dy = proj.sy - py;
      // At close zoom a mounted rider's head can be dozens of pixels above the horse.
      // Measure to the body, retaining a small centre bias to break overlaps in crowds.
      const height = dy > 0 && sq.type.mount !== 'none' ? 1.75 : 0.8;
      const beyond = Math.max(0, Math.abs(dy) - height * proj.verticalScale());
      const d2 = dx * dx + beyond * beyond + dy * dy * 0.005;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = sq;
      }
    }
    if (iconRadius > 0 && squadCentre(sq, alpha, scratch)) {
      if (proj.project(scratch.x, surfaceAt(world.map, scratch.x, scratch.z) + ICON_Y, scratch.z)) {
        const dx = proj.sx - px;
        const dy = proj.sy - py;
        const d2 = dx * dx + dy * dy;
        // Icons are bigger targets: scale their distance into the soldier radius before comparing.
        const scaled = d2 * ((radius * radius) / Math.max(1, iconR2));
        if (d2 < iconR2 && scaled < bestD2) {
          bestD2 = scaled;
          best = sq;
        }
      }
    }
  }
  return best;
}

/** True when any alive soldier of `sq` projects inside the pixel rectangle. */
function squadInRect(
  world: World,
  proj: ScreenProjector,
  sq: Squad,
  alpha: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  for (const so of sq.soldiers) {
    if (!so.alive || !projectSoldier(world, proj, so, alpha)) continue;
    if (proj.sx >= x0 && proj.sx <= x1 && proj.sy >= y0 && proj.sy <= y1) return true;
  }
  return false;
}

/** Ids of `owner`'s squads with any soldier inside the rectangle (corners in any order). */
export function squadsInRect(
  world: World,
  proj: ScreenProjector,
  alpha: number,
  owner: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  accept?: SquadFilter,
): number[] {
  const x0 = Math.min(ax, bx);
  const x1 = Math.max(ax, bx);
  const y0 = Math.min(ay, by);
  const y1 = Math.max(ay, by);
  const out: number[] = [];
  for (const sq of world.squads) {
    if (sq.owner !== owner || (accept !== undefined && !accept(sq))) continue;
    if (squadInRect(world, proj, sq, alpha, x0, y0, x1, y1)) out.push(sq.id);
  }
  return out;
}

/** Ids of `owner`'s squads of unit type `typeId` with any soldier on screen. */
export function squadsOfTypeOnScreen(
  world: World,
  proj: ScreenProjector,
  alpha: number,
  owner: number,
  typeId: string,
  accept?: SquadFilter,
): number[] {
  const out: number[] = [];
  for (const sq of world.squads) {
    if (sq.owner !== owner || sq.type.id !== typeId || (accept !== undefined && !accept(sq))) continue;
    if (squadInRect(world, proj, sq, alpha, 0, 0, proj.width, proj.height)) out.push(sq.id);
  }
  return out;
}

/**
 * Kinds a box drag prefers over civil units: military squads (generals, engineers, siege engines and field
 * guns too) and supply wagons, the squads an army takes (sim/armies/commands.ts eligible), and priests in an
 * army (play-test round 10), so a box over an army keeps its priests.
 */
export const isArmyKind = (sq: Squad): boolean =>
  sq.type.role === 'military' || sq.type.role === 'supply' || (sq.type.role === 'priest' && sq.army >= 0);

/**
 * Box select priority: when any of `ids` is an army kind that is not retreating, only the army kinds stay
 * (retreating ones too; citizens, merchants, priests, scouts, scholars and caravans drop out). With only
 * retreating troops beside civil units, the civil units stay. Otherwise every id stays. Filters in place,
 * returns `ids`.
 */
export function armyFirst(world: World, ids: number[]): number[] {
  let army = false;
  let civil = false;
  for (let i = 0; i < ids.length && !army; i++) {
    const sq = world.getSquad(ids[i]!);
    if (sq === undefined) continue;
    if (!isArmyKind(sq)) civil = true;
    else if (!sq.retreating) army = true;
  }
  if (!army && !civil) return ids;
  let w = 0;
  for (let r = 0; r < ids.length; r++) {
    const sq = world.getSquad(ids[r]!);
    const keep = army ? sq !== undefined && isArmyKind(sq) : sq === undefined || !isArmyKind(sq);
    if (keep) ids[w++] = ids[r]!;
  }
  ids.length = w;
  return ids;
}

/** True when the squad still has a living soldier. */
export function hasAlive(sq: Squad): boolean {
  for (const so of sq.soldiers) if (so.alive) return true;
  return false;
}
