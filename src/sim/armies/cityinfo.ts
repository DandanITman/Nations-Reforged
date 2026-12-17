// What an army knows of a city it attacks or guards (docs/TECH.md sections 23.2 and 24.2): its Town
// Hall and square, the wall pieces its owner has seen, how far its towers shoot, a staging point
// out of their reach, whether the square can be reached through the walls, and the piece to breach.

import type { Vec2 } from '../../core/math';
import { RANGED } from '../../data/weapons';
import { structureWeapon, towerCovers } from '../combat/structureFire';
import { cityInside, insideAt } from '../forts/inside';
import { isPiece } from '../structures';
import type { Building, City } from '../types';
import type { World } from '../World';
import type { ArmiesState, Brain } from './state';

/** Margin outside tower range for the staging point (m). */
const STAGE_MARGIN = 15;
/** The square point stands this far in front of the Town Hall's door (m). */
const SQUARE_FRONT = 7;
/** Walled cities: square points are tried this far out from the hall's corners, at this many angles. */
const SQUARE_GAP = 4;
const SQUARE_TRIES = 12;
/** Nodes one square reachability search may expand, and the least time between two searches (s). */
const REACH_NODES = 9000;
const REACH_EVERY = 3;

export interface CityInfo {
  city: City;
  hall: Building | null;
  cx: number;
  cz: number;
  /** Farthest seen wall piece edge from the centre (m), 0 without walls. */
  wallR: number;
  /** Longest reach of its seen towers (m), and of its Town Hall. */
  towerRange: number;
  hallRange: number;
  /** Seen standing wall pieces, and the gates among them. */
  pieces: Building[];
  gates: Building[];
  /** The next visible span blocking the assault through a gap in an outer ring. */
  innerBreach: Building | null;
  /** A walkable point in the city square, in front of the Town Hall's door. */
  sqX: number;
  sqZ: number;
}

const info: CityInfo = {
  city: null as unknown as City,
  hall: null,
  cx: 0,
  cz: 0,
  wallR: 0,
  towerRange: 0,
  hallRange: 0,
  pieces: [],
  gates: [],
  innerBreach: null,
  sqX: 0,
  sqZ: 0,
};
const tmp: Vec2 = { x: 0, z: 0 };

/** The owner has seen the building (own buildings always). */
export function buildingSeenSafe(world: World, owner: number, b: Building): boolean {
  return b.owner === owner || world.vision.buildingSeen(owner, b);
}

/** What `owner` knows of `city` (one reused object). */
export function cityInfo(world: World, owner: number, city: City): CityInfo {
  const o = info;
  o.city = city;
  const hall = world.getBuilding(city.townHall) ?? null;
  o.hall = hall;
  o.cx = hall !== null ? hall.x : city.x;
  o.cz = hall !== null ? hall.z : city.z;
  o.pieces.length = 0;
  o.gates.length = 0;
  o.innerBreach = null;
  o.wallR = 0;
  o.towerRange = 0;
  o.hallRange = hall !== null && hall.state === 'done' ? RANGED.tower_bow.range : 0;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== city.id || b.state === 'razed' || !isPiece(b) || !buildingSeenSafe(world, owner, b)) continue;
    o.pieces.push(b);
    if (b.type === 'gate') o.gates.push(b);
    o.wallR = Math.max(o.wallR, Math.hypot(b.x - o.cx, b.z - o.cz) + Math.max(b.w, b.d) * 0.5);
    if (b.type === 'tower' && b.state === 'done') o.towerRange = Math.max(o.towerRange, structureWeapon(b).range);
  }
  squarePoint(world, o);
  return o;
}

/**
 * The square point: in front of the Town Hall's door without walls; with walls, the walkable spot
 * around the hall farthest from every wall piece (a ring can pass close to the hall on one side).
 */
function squarePoint(world: World, o: CityInfo): void {
  const nav = world.map.nav;
  const hall = o.hall;
  o.sqX = o.cx;
  o.sqZ = o.cz;
  if (hall === null) return;
  const f = hall.d * 0.5 + SQUARE_FRONT;
  o.sqX = hall.x + Math.sin(hall.rot) * f;
  o.sqZ = hall.z + Math.cos(hall.rot) * f;
  if (o.pieces.length > 0) {
    // A tight ring can put the normal radius directly on the gate or
    // outside the walls. Check the capture mask before testing reachability.
    const inside = cityInside(world, o.city);
    const outer = Math.hypot(hall.w, hall.d) * 0.5 + SQUARE_GAP;
    let best = -Infinity;
    for (let r = outer; r > Math.min(hall.w, hall.d) * 0.5 && best === -Infinity; r -= nav.cell) {
      for (let k = 0; k < SQUARE_TRIES; k++) {
        const a = hall.rot + (k / SQUARE_TRIES) * Math.PI * 2;
        const x = hall.x + Math.sin(a) * r;
        const z = hall.z + Math.cos(a) * r;
        if (!nav.isWalkable(x, z) || (inside && !insideAt(inside, x, z))) continue;
        let clear = Infinity;
        for (let i = 0; i < o.pieces.length; i++) {
          const b = o.pieces[i]!;
          clear = Math.min(clear, Math.hypot(b.x - x, b.z - z) - Math.max(b.w, b.d) * 0.5);
        }
        if (clear > best + 0.5) {
          best = clear;
          o.sqX = x;
          o.sqZ = z;
        }
      }
    }
    if (best !== -Infinity) return;
  }
  if (nav.nearestWalkableInto(o.sqX, o.sqZ, 20, tmp)) {
    o.sqX = tmp.x;
    o.sqZ = tmp.z;
  }
}

/** Finished towers of the city whose arrows reach (x, z). */
export function towersCovering(o: CityInfo, x: number, z: number): number {
  return towersReaching(o, x, z, 5);
}

/**
 * Round 13b (siegetune): finished seen towers of the city whose shots reach (x, z) with `pad` m to spare
 * (a tower shoots men within its range of its centre, so the pad stands for a squad's half depth).
 */
export function towersReaching(o: CityInfo, x: number, z: number, pad: number): number {
  let n = 0;
  for (let i = 0; i < o.pieces.length; i++) {
    const b = o.pieces[i]!;
    if (b.type === 'tower' && b.state === 'done' && towerCovers(b, o.city, x, z) && Math.hypot(b.x - x, b.z - z) <= structureWeapon(b).range + pad) n++;
  }
  return n;
}

/** The finished tower covering (x, z) nearest to (fx, fz), or null. */
export function coveringTower(o: CityInfo, x: number, z: number, fx: number, fz: number): Building | null {
  let best: Building | null = null;
  let bestD = Infinity;
  for (let i = 0; i < o.pieces.length; i++) {
    const b = o.pieces[i]!;
    if (b.type !== 'tower' || b.state !== 'done' || !towerCovers(b, o.city, x, z) || Math.hypot(b.x - x, b.z - z) > structureWeapon(b).range + 5) continue;
    const d = Math.hypot(b.x - fx, b.z - fz);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/** How far from the centre the city's towers and Town Hall cannot reach (m). */
export const safeRadius = (o: CityInfo): number => Math.max(o.wallR + o.towerRange, o.hallRange) + STAGE_MARGIN;

/**
 * A walkable staging point out of the city's reach on the side facing (fx, fz), into `out`. Tries
 * the straight direction first, then turns away from it in 30 degree steps.
 */
export function stagePoint(world: World, owner: number, o: CityInfo, fx: number, fz: number, out: Vec2): void {
  const r = safeRadius(o);
  const base = Math.atan2(fx - o.cx, fz - o.cz);
  const nav = world.map.nav;
  nav.mover = owner;
  for (let k = 0; k < 9; k++) {
    const a = base + (k === 0 ? 0 : (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6));
    const x = o.cx + Math.sin(a) * r;
    const z = o.cz + Math.cos(a) * r;
    if (nav.nearestWalkableInto(x, z, 12, out)) {
      nav.mover = -1;
      return;
    }
  }
  nav.mover = -1;
  out.x = o.cx + Math.sin(base) * r;
  out.z = o.cz + Math.cos(base) * r;
}

/**
 * Whether `owner`'s infantry can walk from (fx, fz) into the square now (gates shut, breaches and
 * raised ladders open). Searched again only when the nav grid changed; within the brains' search
 * budget (the last answer stands while the budget is spent).
 */
export function squareReachable(world: World, st: ArmiesState, b: Brain, owner: number, o: CityInfo, fx: number, fz: number): boolean {
  const nav = world.map.nav;
  if (b.reachVersion === nav.version && b.city === o.city.id) return b.reach;
  // Footprints change often in a busy game (farms, field works): search again a few seconds apart.
  if (b.reachVersion >= 0 && world.time - b.reachAt < REACH_EVERY) return b.reach;
  if (st.searchLeft < 2000) return b.reach;
  nav.mover = owner;
  let reach: boolean;
  if (nav.lineWalkableXZ(fx, fz, o.sqX, o.sqZ)) reach = true;
  else {
    const path = nav.findPathLimited({ x: fx, z: fz }, { x: o.sqX, z: o.sqZ }, Math.min(REACH_NODES, st.searchLeft));
    st.searchLeft -= Math.max(1, nav.lastExpanded);
    const end = path !== null && path.length > 0 ? path[path.length - 1]! : null;
    reach = end !== null && Math.hypot(end.x - o.sqX, end.z - o.sqZ) < 4;
  }
  nav.mover = -1;
  b.reach = reach;
  b.reachVersion = nav.version;
  b.reachAt = world.time;
  return reach;
}

/**
 * The piece to breach from (fx, fz): rams take the nearest gate (or wall piece), engines the gate or
 * the weakest wall piece on the near side. A tower is taken only when no gate or wall has been seen
 * (razed, it opens the ring too). Null when the city has no seen standing piece.
 */
export function breachPiece(o: CityInfo, fx: number, fz: number, ram: boolean): Building | null {
  let best: Building | null = null;
  let bestS = Infinity;
  for (let i = 0; i < o.pieces.length; i++) {
    const b = o.pieces[i]!;
    const d = Math.hypot(b.x - fx, b.z - fz);
    const share = b.maxIntegrity > 0 ? b.integrity / b.maxIntegrity : 1;
    let s = ram ? d - (b.type === 'gate' ? 1000 : 0) : d + share * 60 - (b.type === 'gate' ? 25 : 0);
    if (b.type === 'tower') s += 5000;
    if (s < bestS) {
      bestS = s;
      best = b;
    }
  }
  return best;
}

/** The nearest seen finished tower to (x, z) within `r`, or null. */
export function nearestTower(o: CityInfo, x: number, z: number, r: number): Building | null {
  let best: Building | null = null;
  let bestD = r;
  for (let i = 0; i < o.pieces.length; i++) {
    const b = o.pieces[i]!;
    if (b.type !== 'tower' || b.state !== 'done') continue;
    const d = Math.hypot(b.x - x, b.z - z);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}
