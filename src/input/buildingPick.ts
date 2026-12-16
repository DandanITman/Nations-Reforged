// Building picking (docs/TECH.md sections 22.5 and 23.4): the cursor ray against each building's box (its own
// footprint, Building.w by Building.d, by a rough model height), so a click on a roof picks the building and
// not the ground behind it. Razed buildings keep a low foundation box (a razed wall piece can be selected
// for its Rebuild hint). Plain math over numbers, no three.js, so it is easy to test.

import type { BuildingTypeId } from '../data/buildings';
import { heightAt } from '../sim/map/heightfield';
import type { Building } from '../sim/types';
import type { World } from '../sim/World';

/**
 * Pick box height per type (m): the tallest render kit model of the type over every nation and era (towers,
 * spires and headframes included), rounded up; a little extra is harmless. Farms keep a low box (crops and
 * most of the hut), so a click above a field does not take it. tests/input/buildingPick.test.ts checks
 * these against the kit.
 */
export const BUILDING_PICK_HEIGHT: Record<BuildingTypeId, number> = {
  town_hall: 18,
  farm: 3,
  woodcutter: 5,
  mine: 9,
  market: 8.5,
  library: 13,
  university: 12.5,
  barracks: 8,
  stable: 7,
  siege_works: 8.5,
  temple: 13,
  // Milestone 4: wall pieces (the tallest style, with battlements, gatehouses and tower roofs; each piece
  // also caps its box by its own height) and the standalone forts (measured on the fort kit models).
  wall: 8.5,
  gate: 9.5,
  tower: 13.5,
  watch_fort: 12,
  border_fort: 13,
  supply_fort: 7.5,
  siege_fort: 11,
  river_fort: 9.5,
  // Milestone 7 placeholders: tune to the wonder and site models.
  wonder: 26.5,
  signal_tower: 14,
  landmark: 13,
  dam: 8.5,
  // Play-test round 3: a ditch piece is a trench; its spoil banks stand a little proud of the ground.
  drawbridge: 7,
  ditch: 1.2,
  // Play-test round 5: a siege camp (banner poles about 6 m, pavilion pennants about 4 m).
  siege_camp: 7,
  // Play-test round 6: a small house (roof ridge, chimney or wind catcher).
  house: 7,
  // Play-test round 10b: the Forge (its banner pole, about 5.3 m; Egypt's iwan dome finial 6.2 m).
  forge: 6.5,
  // Play-test round 10b: the signature buildings (the keep's flagstaff over a cupola about 20.3 m, the
  // castra's eagle about 10.1 m, the relay lookout's nobori about 10.7 m, the stables' pennants 7.9 m).
  royal_keep: 20.5,
  castra: 10.5,
  relay_station: 11,
  royal_stables: 8.5,
};

/** Extra meters around a footprint, so edges are easy to hit. */
export const PICK_MARGIN = 0.4;
/** The box reaches this far below the centre's ground, for buildings on slopes. */
const BELOW = 1.5;
/** Pick box height of a razed foundation (m): low, so units and buildings behind it still pick. */
export const FOUNDATION_PICK_HEIGHT = 1.2;
/**
 * A wall piece's box: its own wall or tower height (Building.fort.height) plus this much for battlements,
 * gatehouses over the opening and tower roofs (measured on the fort kit; tests/input/buildingPick.test.ts).
 */
export const PIECE_TOP: Record<'wall' | 'gate' | 'tower', number> = { wall: 1.5, gate: 5.5, tower: 3.5 };

/**
 * Pick box height of a building (m): its type's model height; a wall piece uses its own style height when
 * that is lower (a low earth bank should not catch clicks meant for the men behind it); a foundation is low.
 */
export function pickHeightOf(b: Building): number {
  if (b.state === 'razed') return FOUNDATION_PICK_HEIGHT;
  const top = BUILDING_PICK_HEIGHT[b.type];
  const fort = b.fort;
  if (fort === null || !(fort.height > 0)) return top;
  const extra = b.type === 'wall' || b.type === 'gate' || b.type === 'tower' ? PIECE_TOP[b.type] : PIECE_TOP.tower;
  return Math.min(top, fort.height + extra);
}

/** A point in a building's local frame: x along its local +x, z along its facing. */
export interface Local {
  x: number;
  z: number;
}

/**
 * World offset (dx, dz) from a building centre into its local frame for facing `rot`.
 * Local +x is (cos rot, -sin rot) and local +z is forward(rot) = (sin rot, cos rot) (TECH section 4).
 */
export function toLocal(dx: number, dz: number, rot: number, out: Local): Local {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  out.x = dx * c - dz * s;
  out.z = dx * s + dz * c;
  return out;
}

const scratch: Local = { x: 0, z: 0 };

/** True when (px, pz) lies inside a w by d footprint centred at (cx, cz) facing `rot`, grown by `margin`. */
export function inFootprint(
  px: number,
  pz: number,
  cx: number,
  cz: number,
  rot: number,
  w: number,
  d: number,
  margin: number,
): boolean {
  const l = toLocal(px - cx, pz - cz, rot, scratch);
  return Math.abs(l.x) <= w * 0.5 + margin && Math.abs(l.z) <= d * 0.5 + margin;
}

/**
 * Ray parameter t where the ray o + t * dir first meets a box of half sizes (hw, hd) centred at
 * (cx, cz) facing `rot`, between heights y0 and y1. 0 when the origin is inside; -1 on a miss.
 */
export function rayBoxEntry(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cz: number,
  rot: number,
  hw: number,
  hd: number,
  y0: number,
  y1: number,
): number {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const rx = ox - cx;
  const rz = oz - cz;
  // Origin and direction in the box frame.
  const lox = rx * c - rz * s;
  const loz = rx * s + rz * c;
  const ldx = dx * c - dz * s;
  const ldz = dx * s + dz * c;
  let t0 = 0;
  let t1 = Infinity;
  // Slab tests on local x, y and local z.
  if (Math.abs(ldx) < 1e-12) {
    if (lox < -hw || lox > hw) return -1;
  } else {
    const a = (-hw - lox) / ldx;
    const b = (hw - lox) / ldx;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (Math.abs(dy) < 1e-12) {
    if (oy < y0 || oy > y1) return -1;
  } else {
    const a = (y0 - oy) / dy;
    const b = (y1 - oy) / dy;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (Math.abs(ldz) < 1e-12) {
    if (loz < -hd || loz > hd) return -1;
  } else {
    const a = (-hd - loz) / ldz;
    const b = (hd - loz) / ldz;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return t1 >= t0 ? t0 : -1;
}

/**
 * The building whose box the ray (o + t * dir, dir need not be unit length) meets first, or null.
 * `filter` can skip buildings (for example only own ones, or hidden enemy forts). Razed buildings pick
 * only with `razed` (their low foundation box), and only when no standing building is hit.
 */
export function pickBuildingOnRay(
  world: World,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  filter?: (b: Building) => boolean,
  razed = false,
): Building | null {
  let best: Building | null = null;
  let bestT = Infinity;
  let ruin: Building | null = null;
  let ruinT = Infinity;
  const list = world.buildings;
  const map = world.map;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    const down = b.state === 'razed';
    if ((down && !razed) || (filter && !filter(b))) continue;
    const base = heightAt(map, b.x, b.z);
    const t = rayBoxEntry(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      b.x,
      b.z,
      b.rot,
      b.w * 0.5 + PICK_MARGIN,
      b.d * 0.5 + PICK_MARGIN,
      base - BELOW,
      base + pickHeightOf(b),
    );
    if (t < 0) continue;
    if (down) {
      if (t < ruinT) {
        ruinT = t;
        ruin = b;
      }
    } else if (t < bestT) {
      bestT = t;
      best = b;
    }
  }
  return best ?? ruin;
}

/** The building whose footprint holds the ground point (x, z), or null (minimap and tests). */
export function buildingAtPoint(world: World, x: number, z: number): Building | null {
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state === 'razed') continue;
    if (inFootprint(x, z, b.x, b.z, b.rot, b.w, b.d, PICK_MARGIN)) return b;
  }
  return null;
}

/**
 * The point of `b`'s footprint grown by `margin` that is nearest (fromX, fromZ): where squads walk to when
 * ordered onto an enemy building. A point already inside the grown footprint is returned as it is.
 */
export function approachPoint(
  b: Building,
  fromX: number,
  fromZ: number,
  margin: number,
  out: { x: number; z: number },
): { x: number; z: number } {
  const l = toLocal(fromX - b.x, fromZ - b.z, b.rot, scratch);
  const hw = b.w * 0.5 + margin;
  const hd = b.d * 0.5 + margin;
  const lx = Math.max(-hw, Math.min(hw, l.x));
  const lz = Math.max(-hd, Math.min(hd, l.z));
  // Back to the map: local +x is (cos rot, -sin rot), local +z is (sin rot, cos rot).
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  out.x = b.x + lx * c + lz * s;
  out.z = b.z - lx * s + lz * c;
  return out;
}
