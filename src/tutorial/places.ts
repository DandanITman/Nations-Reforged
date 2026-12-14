// Ground searches for the tutorial setups (docs/TECH.md section 29): where the raiders camp, where the
// walled town and the raid's muster point go, and the spots the Build lesson points at. Deterministic
// (fixed search orders, no randomness) and run once at the match start.

import { BUILDINGS, CITY_MIN_SPACING } from '../data/buildings';
import { checkPlacementOffFields, WOOD_RADIUS, WOOD_TREES } from '../sim/cities';
import { mineSpotBeside } from '../sim/cities/deposits';
import { nearestFor } from '../sim/economy/work';
import { fitSpot } from '../sim/objectives/sites';
import type { Building } from '../sim/types';
import type { World } from '../sim/World';

export interface Spot {
  x: number;
  z: number;
}

/** Nodes a reachability check may expand. */
const PATH_NODES = 60_000;
/** A path that ends farther than this from its goal does not reach it (m). */
const REACH = 16;
/** Keep searched points this far inside the map edge (m). */
const EDGE = 40;

const snap: Spot = { x: 0, z: 0 };

/** Angle (facing convention) from (ax, az) toward (bx, bz). */
export const angleFrom = (ax: number, az: number, bx: number, bz: number): number => Math.atan2(bx - ax, bz - az);

/** Angle from a building toward the map centre (its own facing when it stands on the centre). */
export function towardCentre(world: World, b: Building): number {
  const cx = world.map.width / 2 - b.x;
  const cz = world.map.depth / 2 - b.z;
  return cx * cx + cz * cz > 1 ? Math.atan2(cx, cz) : b.rot;
}

/** True when (x, z) keeps EDGE meters inside the map. */
function inside(world: World, x: number, z: number): boolean {
  return x >= EDGE && z >= EDGE && x <= world.map.width - EDGE && z <= world.map.depth - EDGE;
}

/**
 * True when `mover`'s squads can walk from `from` to `to` on a path at most `slack` times the straight
 * distance (gates of other owners closed, as for that player's squads).
 */
export function reachable(world: World, mover: number, from: Spot, to: Spot, slack: number): boolean {
  const nav = world.map.nav;
  const prev = nav.mover;
  nav.mover = mover;
  try {
    const path = nav.findPathLimited({ x: from.x, z: from.z }, { x: to.x, z: to.z }, PATH_NODES);
    if (path === null || path.length === 0) return false;
    const end = path[path.length - 1]!;
    if ((end.x - to.x) ** 2 + (end.z - to.z) ** 2 > REACH * REACH) return false;
    let length = 0;
    let px = from.x;
    let pz = from.z;
    for (const p of path) {
      length += Math.hypot(p.x - px, p.z - pz);
      px = p.x;
      pz = p.z;
    }
    return length <= Math.max(REACH, Math.hypot(to.x - from.x, to.z - from.z) * slack);
  } finally {
    nav.mover = prev;
  }
}

/**
 * The first walkable point for `owner` around (cx, cz) that `ok` accepts: distances in order, and for each
 * the angles a0, a0 + step, a0 - step, a0 + 2 step ... out to `turns` steps each way. False when none.
 */
export function searchArc(
  world: World,
  owner: number,
  cx: number,
  cz: number,
  a0: number,
  dists: readonly number[],
  step: number,
  turns: number,
  ok: (x: number, z: number) => boolean,
  out: Spot,
): boolean {
  for (const d of dists) {
    for (let k = 0; k <= turns * 2; k++) {
      const a = a0 + (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2) * step;
      const x = cx + Math.sin(a) * d;
      const z = cz + Math.cos(a) * d;
      if (!inside(world, x, z)) continue;
      if (!nearestFor(world, owner, x, z, 12, snap)) continue;
      if (!ok(snap.x, snap.z)) continue;
      out.x = snap.x;
      out.z = snap.z;
      return true;
    }
  }
  return false;
}

/** Point just outside a building's front door (`extra` m out). */
export function frontOf(b: Building, extra: number, out: Spot): Spot {
  out.x = b.x + Math.sin(b.rot) * (b.d / 2 + extra);
  out.z = b.z + Math.cos(b.rot) * (b.d / 2 + extra);
  return out;
}

/**
 * Where a small neutral town's Town Hall can go: CITY_MIN_SPACING or more from every city, `min` to `max`
 * from the home hall, toward `a0`, reachable by `player`'s squads from the home door. Null when none.
 */
export function townSpot(world: World, neutral: number, player: number, home: Building, a0: number, min: number, max: number): Spot | null {
  const door = frontOf(home, 6, { x: 0, z: 0 });
  const def = BUILDINGS.town_hall;
  const step = 0.22;
  const dists = [min + 15, min, min + 30, min + 45, max];
  for (const d of dists) {
    for (let k = 0; k <= 12; k++) {
      const a = a0 + (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2) * step;
      const x = home.x + Math.sin(a) * d;
      const z = home.z + Math.cos(a) * d;
      if (!inside(world, x, z)) continue;
      const rot = angleFrom(x, z, home.x, home.z);
      const at = fitSpot(world, neutral, 'town_hall', x, z, rot, def.w, def.d);
      if (at === null || !inside(world, at.x, at.z)) continue;
      const dh = Math.hypot(at.x - home.x, at.z - home.z);
      if (dh < min || dh > max) continue;
      let spaced = true;
      for (const c of world.cities) {
        if ((c.x - at.x) ** 2 + (c.z - at.z) ** 2 < CITY_MIN_SPACING * CITY_MIN_SPACING) spaced = false;
      }
      if (!spaced) continue;
      if (!reachable(world, player, door, at, 1.8)) continue;
      return at;
    }
  }
  return null;
}

/**
 * A woodcutter camp spot for `player` near their hall: the valid spot nearest the hall on a grid around the
 * trees within `radius` of it. False when none passes the placement rules.
 */
export function woodSpot(world: World, player: number, hall: Building, radius: number, out: Spot): boolean {
  // Only the trees that can count for a spot in the search disc.
  const reach = radius + WOOD_RADIUS;
  const trees: Spot[] = [];
  for (const t of world.map.trees) {
    if ((t.x - hall.x) ** 2 + (t.z - hall.z) ** 2 <= reach * reach) trees.push(t);
  }
  if (trees.length < WOOD_TREES) return false;
  let best = Infinity;
  const r2 = radius * radius;
  const step = 6;
  for (let dz = -radius; dz <= radius; dz += step) {
    for (let dx = -radius; dx <= radius; dx += step) {
      const d2 = dx * dx + dz * dz;
      if (d2 > r2 || d2 >= best || d2 < 20 * 20) continue;
      const x = hall.x + dx;
      const z = hall.z + dz;
      if (!treesNear(trees, x, z, WOOD_RADIUS, WOOD_TREES)) continue;
      const rot = angleFrom(x, z, hall.x, hall.z);
      if (!checkPlacementOffFields(world, player, 'woodcutter', x, z, rot).ok) continue;
      best = d2;
      out.x = x;
      out.z = z;
    }
  }
  return best < Infinity;
}

/** True when at least `n` of `trees` stand within `r` of (x, z). */
function treesNear(trees: readonly Spot[], x: number, z: number, r: number, n: number): boolean {
  const r2 = r * r;
  let count = 0;
  for (const t of trees) {
    if ((t.x - x) ** 2 + (t.z - z) ** 2 > r2) continue;
    if (++count >= n) return true;
  }
  return false;
}

const beside = { x: 0, z: 0, rot: 0 };

/** A mine spot beside the stone or metal deposit nearest `player`'s hall where a mine can go now. False when none. */
export function mineSpot(world: World, player: number, hall: Building, out: Spot): boolean {
  let best = Infinity;
  for (const d of world.map.deposits) {
    if (d.kind !== 'stone' && d.kind !== 'metal') continue;
    const d2 = (d.x - hall.x) ** 2 + (d.z - hall.z) ** 2;
    if (d2 >= best) continue;
    // A mine goes beside its deposit (play-test round 5).
    if (!mineSpotBeside(world, player, d, angleFrom(d.x, d.z, hall.x, hall.z), beside)) continue;
    best = d2;
    out.x = beside.x;
    out.z = beside.z;
  }
  return best < Infinity;
}
