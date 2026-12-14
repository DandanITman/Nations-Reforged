// Ground for the buildings the map's sites put down (docs/TECH.md section 26.2): the site itself when
// the building fits there, else the nearest spot within SITE_SEARCH that does, by the same ground,
// deposit and building rules as player placement (a ring of walkable cells around a solid footprint,
// so a fort on a pass never seals it), and never on a player's ground. Passes and peaks are often too
// steep for the player rules: a second, loose search then only asks for walkable dry cells under the
// footprint and in its ring.

import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import { footMask } from '../cities/geometry';
import { buildingProblem, depositProblem, groundProblem, insideMap } from '../cities/site';
import type { World } from '../World';
import { SITE_SEARCH } from './tuning';

/** Speed byte of shallow water in the nav grid (sim/nav/buildNav.ts). */
const SHALLOW = 128;

type Fit = (world: World, type: BuildingTypeId, x: number, z: number, rot: number, hw: number, hd: number) => boolean;

/** The player placement rules for ground, deposits and other buildings. */
const strict: Fit = (world, type, x, z, rot, hw, hd) =>
  groundProblem(world, x, z, hw, hd, rot, BUILDINGS[type].solid, false) === '' &&
  depositProblem(world.map, x, z, hw, hd, rot, null) === '' &&
  buildingProblem(world, type, x, z, hw, hd, rot) === '';

/** Walkable dry cells under the footprint and walkable cells in its ring, no deposit or building in the way. */
const loose: Fit = (world, type, x, z, rot, hw, hd) => {
  const map = world.map;
  if (!insideMap(map, x, z, hw, hd, rot)) return false;
  const nav = map.nav;
  const m = footMask(nav, x, z, hw, hd, rot);
  for (let j = 0; j < m.h; j++) {
    for (let i = 0; i < m.w; i++) {
      const tag = m.cells[j * m.w + i]!;
      if (tag === 0) continue;
      const cx = m.cx0 + i;
      const cz = m.cz0 + j;
      if (!nav.inBounds(cx, cz)) return false;
      const idx = nav.index(cx, cz);
      const sp = nav.speed[idx]!;
      if (sp === 0 || nav.hasObstacle(idx) || sp === SHALLOW) return false;
    }
  }
  return depositProblem(map, x, z, hw, hd, rot, null) === '' && buildingProblem(world, type, x, z, hw, hd, rot) === '';
};

/** True when a `type` footprint of w by d fits at (x, z) facing `rot` for `owner` by `fit`. */
function fits(world: World, owner: number, type: BuildingTypeId, x: number, z: number, rot: number, w: number, d: number, fit: Fit): boolean {
  const o = world.territory.ownerAt(x, z);
  if (o !== -1 && o !== owner) return false;
  return fit(world, type, x, z, rot, w * 0.5, d * 0.5);
}

/** The site or the nearest spot on rings out to SITE_SEARCH where `fit` passes; null when none. */
function search(world: World, owner: number, type: BuildingTypeId, x: number, z: number, rot: number, w: number, d: number, fit: Fit): { x: number; z: number } | null {
  if (fits(world, owner, type, x, z, rot, w, d, fit)) return { x, z };
  for (let r = 4; r <= SITE_SEARCH; r += 4) {
    const n = Math.max(8, Math.round((Math.PI * 2 * r) / 6));
    for (let k = 0; k < n; k++) {
      const a = (k * Math.PI * 2) / n;
      const px = x + Math.sin(a) * r;
      const pz = z + Math.cos(a) * r;
      if (fits(world, owner, type, px, pz, rot, w, d, fit)) return { x: px, z: pz };
    }
  }
  return null;
}

/** Only inside the map and clear of other buildings (a forced site building on a steep peak). */
const clear: Fit = (world, type, x, z, rot, hw, hd) =>
  insideMap(world.map, x, z, hw, hd, rot) && buildingProblem(world, type, x, z, hw, hd, rot) === '';

/**
 * Where a forced site building goes when no ground fits: the site, or the nearest spot clear of other
 * buildings, so even a forced one never overlaps (the site itself when nothing is clear).
 */
export function clearSpot(world: World, owner: number, type: BuildingTypeId, x: number, z: number, rot: number, w: number, d: number): { x: number; z: number } {
  return search(world, owner, type, x, z, rot, w, d, clear) ?? { x, z };
}

/** Where a site building goes: the player rules first, then the loose ones; null when neither finds ground. */
export function fitSpot(
  world: World,
  owner: number,
  type: BuildingTypeId,
  x: number,
  z: number,
  rot: number,
  w: number,
  d: number,
): { x: number; z: number } | null {
  return search(world, owner, type, x, z, rot, w, d, strict) ?? search(world, owner, type, x, z, rot, w, d, loose);
}
