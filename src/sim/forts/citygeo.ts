// What the Fortify planner reads about a city (docs/TECH.md section 23.3): the hull of its buildings,
// the Town Hall door, the wall style and its sizes, the obstacles nearby, which way gates should face
// and where the nearest enemy lies.

import { BUILDINGS } from '../../data/buildings';
import { hostile } from '../cities/sides';
import { cityfortOrder, imperialEncloses, imperialNetwork, isImperial, isRus } from '../cities/urban';
import { GATE_WIDTH, GATES, RING_MARGIN, TOWER_SIZE } from '../../data/forts';
import { styleOf } from './common';
import { centroid, convexHull, pointInPoly, simplifyConvex } from './geom';
import { circleBlocked, gatherObstacles } from './obstacles';
import type { Built, Ctx, RingOpts } from './ring';
import { EDGE_REACH, GATE_DEPTH_MIN, MAX_PUSH, TIGHT_SPACING, TIGHT_TOWER_GAP, TIGHT_TOWER_METERS } from './tuning';
import type { Building, City } from '../types';
import type { World } from '../World';

export type P2 = { x: number; z: number };

/** What every layout reads about the city. */
export interface CityGeo {
  city: City;
  owner: number;
  /** Town Hall centre and the spot in front of its door. */
  th: P2;
  door: P2;
  /** Convex hull of the city's buildings (positive order) and its centroid. */
  hull: number[];
  c: P2;
}

/** Once the suburbs spread past a 60 m keep precinct, wrap the existing
 * streets instead of extending the palace ridge into a second large yard. */
export function compactPalace(geo: CityGeo): boolean {
  for (let i=0; i<geo.hull.length; i+=2) {
    if (Math.hypot(geo.hull[i]!-geo.th.x,geo.hull[i+1]!-geo.th.z) > 30) return true;
  }
  return false;
}

/** Built lines of a layout: the outer ring and the inner or outer extras, plus points that must be reachable. */
export interface Layout {
  raised?: boolean;
  ring: Built;
  extra: Built[];
  probes: P2[];
}

export const unit = (x: number, z: number): P2 => {
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, z: z / l };
};

/** Footprint corners of a building (its own size), into `out`. */
function pushCorners(b: Building, out: number[]): void {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const hw = b.w * 0.5;
  const hd = b.d * 0.5;
  for (let k = 0; k < 4; k++) {
    const lx = k === 0 || k === 3 ? -hw : hw;
    const lz = k < 2 ? -hd : hd;
    out.push(b.x + lx * c + lz * s, b.z - lx * s + lz * c);
  }
}

/**
 * The hull of a city's buildings: every standing normal building of the city except farms (fields lie
 * outside close rings), and always the Town Hall footprint.
 */
export function cityGeo(world: World, city: City): CityGeo {
  const th = world.getBuilding(city.townHall);
  const rus = isRus(world, city.owner);
  const districts = isImperial(world, city.owner) && city.capital
    ? new Set(imperialNetwork(world, city.owner).map(c => c.id)) : null;
  const pts: number[] = [];
  if (th !== undefined) pushCorners(th, pts);
  else pts.push(city.x - 6, city.z - 6, city.x + 6, city.z - 6, city.x + 6, city.z + 6, city.x - 6, city.z + 6);
  for (const b of world.buildings) {
    if (b === th || b.state === 'razed' || (!districts && b.type === 'farm')) continue;
    if (districts ? !districts.has(b.city) : b.city !== city.id) continue;
    // Build beyond the existing curtain. Until the replacement is closed it is still
    // the defensive line, so never try to draw a new section through the old one.
    if ((rus || districts) && b.city === city.id && b.fort && b.fort.ring > 0 && BUILDINGS[b.type].kind === 'piece') {
      pushCorners(b, pts);
      continue;
    }
    if (rus && !cityfortOrder(world, city.owner, b.type)) continue;
    if (districts ? !imperialEncloses(b.type) : BUILDINGS[b.type].kind !== 'normal') continue;
    pushCorners(b, pts);
  }
  const hull = simplifyConvex(convexHull(pts));
  const tx = th?.x ?? city.x;
  const tz = th?.z ?? city.z;
  const rot = th?.rot ?? 0;
  const reach = (th?.d ?? 12) * 0.5 + 2.5;
  return {
    city,
    owner: city.owner,
    th: { x: tx, z: tz },
    door: { x: tx + Math.sin(rot) * reach, z: tz + Math.cos(rot) * reach },
    hull,
    c: centroid(hull),
  };
}

/** The planning context of a city: its owner's wall style in the current era and the obstacles around it. */
export function makeCtx(world: World, geo: CityGeo): Ctx {
  const { era, style } = styleOf(world, geo.owner);
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < geo.hull.length; i += 2) {
    x0 = Math.min(x0, geo.hull[i]!);
    x1 = Math.max(x1, geo.hull[i]!);
    z0 = Math.min(z0, geo.hull[i + 1]!);
    z1 = Math.max(z1, geo.hull[i + 1]!);
  }
  return {
    world,
    map: world.map,
    owner: geo.owner,
    city: geo.city,
    style,
    era,
    tower: TOWER_SIZE[era] ?? 5,
    gateW: GATE_WIDTH,
    gateD: Math.max(GATE_DEPTH_MIN, style.wallThickness + 1),
    thick: style.wallThickness,
    o: gatherObstacles(world, geo.city, x0, z0, x1, z1, RING_MARGIN.roomy + MAX_PUSH + EDGE_REACH),
  };
}

/** Gate directions from the ring centre, most wanted first: other own cities, the map centre, the nearest starts, the door. */
function gateDirs(world: World, geo: CityGeo, first: P2[] = []): P2[] {
  const out: P2[] = first.slice();
  const { c } = geo;
  const own = world.cities
    .filter((o) => o.owner === geo.owner && o.id !== geo.city.id && !o.ruined)
    .sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z) || a.id - b.id);
  for (const o of own) out.push(unit(o.x - c.x, o.z - c.z));
  const mx = world.map.width * 0.5 - c.x;
  const mz = world.map.depth * 0.5 - c.z;
  if (Math.hypot(mx, mz) > 40) out.push(unit(mx, mz));
  const starts = world.map.starts
    .filter((s) => Math.hypot(s.x - c.x, s.z - c.z) > 60)
    .sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z));
  for (const s of starts.slice(0, 2)) out.push(unit(s.x - c.x, s.z - c.z));
  out.push(unit(geo.door.x - geo.th.x, geo.door.z - geo.th.z));
  return out;
}

/** Direction to the nearest hostile city (or hostile start area), or null. */
function enemyDir(world: World, geo: CityGeo): P2 | null {
  const { c } = geo;
  let bx = 0;
  let bz = 0;
  let bestD = Infinity;
  for (const o of world.cities) {
    if (o.ruined || !hostile(world, geo.owner, o.owner)) continue;
    const d = Math.hypot(o.x - c.x, o.z - c.z);
    if (d < bestD) {
      bestD = d;
      bx = o.x - c.x;
      bz = o.z - c.z;
    }
  }
  if (bestD === Infinity) {
    const starts = world.map.starts;
    for (let p = 0; p < starts.length && p < world.playerStates.length; p++) {
      if (!hostile(world, geo.owner, p)) continue;
      const s = starts[p]!;
      const d = Math.hypot(s.x - c.x, s.z - c.z);
      if (d > 1 && d < bestD) {
        bestD = d;
        bx = s.x - c.x;
        bz = s.z - c.z;
      }
    }
  }
  return bestD === Infinity ? null : unit(bx, bz);
}

/** Ring options of a layout's base (Tight or Roomy). `first` gate directions go before the usual ones. */
export function ringOpts(world: World, ctx: Ctx, geo: CityGeo, base: 'tight' | 'roomy', first: P2[] = [], corners: P2[] = []): RingOpts {
  return {
    centre: geo.c,
    gateDirs: gateDirs(world, geo, first),
    gateMin: GATES[base].min,
    gateMax: GATES[base].max,
    spacing: ctx.style.towerSpacing * (base === 'tight' ? TIGHT_SPACING : 1),
    enemy: enemyDir(world, geo),
    hull: geo.hull,
    seed: geo.door,
    // A close ring leaves fields and outcrops in front of it outside; a roomy one takes them in.
    mode: base === 'tight' ? 'carve' : 'add',
    corners,
    // Tight rings keep their towers apart and capped (TECH 30); Roomy ones space them by style alone.
    towerGap: base === 'tight' ? ctx.style.towerSpacing * TIGHT_TOWER_GAP : 0,
    towerMeters: base === 'tight' ? TIGHT_TOWER_METERS : 0,
  };
}

/** An open spot inside the polygon near (cx, cz), at least 4 m from its edges, for reachability probes. */
export function spotIn(ctx: Ctx, poly: readonly number[], cx: number, cz: number): P2 {
  let best: P2 = { x: cx, z: cz };
  let bestD = Infinity;
  const n = poly.length >> 1;
  for (let dz = -30; dz <= 30; dz += 3) {
    for (let dx = -30; dx <= 30; dx += 3) {
      const x = cx + dx;
      const z = cz + dz;
      const d = dx * dx + dz * dz;
      if (d >= bestD || !pointInPoly(poly, x, z)) continue;
      if (!ctx.map.nav.isWalkable(x, z) || circleBlocked(ctx.o, x, z, 1.5)) continue;
      let edge = Infinity;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = poly[i * 2]!;
        const az = poly[i * 2 + 1]!;
        const ex = poly[j * 2]! - ax;
        const ez = poly[j * 2 + 1]! - az;
        const l2 = ex * ex + ez * ez || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
        edge = Math.min(edge, Math.hypot(ax + ex * t - x, az + ez * t - z));
      }
      if (edge < 4) continue;
      best = { x, z };
      bestD = d;
    }
  }
  return best;
}
