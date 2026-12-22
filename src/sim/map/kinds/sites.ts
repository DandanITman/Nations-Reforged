// Objective sites of a version 1 map (docs/TECH.md sections 26.2 and 26.5): ground checks, fair
// placement and the final settle on the nav grid. Sites stand on flat dry walkable ground, spaced from
// the starts, the fords and each other. Per-player sites use the same local offset from every start
// (start frames), so each player gets the same; shared ones lie where every start is about as far.

import type { ObjectiveKind } from '../../../data/objectives';
import { WATER_LEVEL } from '../constants';
import { heightAt } from '../heightfield';
import type { MapData, MapSite } from '../types';
import { reserveCircle, reserved, startDist, insideMap, NO_ROCKS, NO_SITES, NO_TREES, type Gen, type Pt, type SitePlan } from './gen';
import { facingTo, polar, toWorld } from './layout';
import { floodShare, forDisc } from './shape';

const DEG = Math.PI / 180;
/** Steepest vertex slope under and around a site (16 degrees). */
const SITE_SLOPE = Math.tan(16 * DEG);

/** Clear radius (m) each site kind needs: its building or hold square, plus a margin. */
export const SITE_RADIUS: Record<ObjectiveKind, number> = {
  cityState: 34,
  neutralFort: 10,
  signalTower: 8,
  landmark: 14,
  ruins: 8,
  goldMine: 12,
  dam: 20,
  mercenaryCamp: 10,
  supplyDepot: 8,
  sacredGrove: 14,
  relicSite: 5,
  // Not placed by the map: sim/objectives/thieves.ts finds its own ground.
  thievesCamp: 8,
};

/** Least distance from any start centre (m) by kind; the rest keep 110 m. */
const MIN_START: Partial<Record<ObjectiveKind, number>> = { cityState: 150, signalTower: 95, relicSite: 100, ruins: 100 };

export const minStartFor = (kind: ObjectiveKind): number => MIN_START[kind] ?? 110;

/** Add a site to the plan and keep its ground clear of trees, rocks and other sites. */
export function addSite(g: Gen, kind: ObjectiveKind, x: number, z: number, rot: number, nation = '', radius = SITE_RADIUS[kind]): SitePlan {
  const site: MapSite = { kind, x, z, rot, nation };
  const plan: SitePlan = { site, radius };
  g.sites.push(plan);
  reserveCircle(g, x, z, radius + 3, NO_TREES);
  reserveCircle(g, x, z, radius + 5, NO_ROCKS);
  return plan;
}

/**
 * Is the ground at (x, z) fit for a site of radius r? Inside the map, dry, gentle, off the massif
 * and the floodplain, away from water and reserved ground. Needs the vertex slopes of the map.
 */
export function groundFits(g: Gen, map: MapData, slope: Float32Array, x: number, z: number, r: number): boolean {
  if (!insideMap(g, x, z, r + 24)) return false;
  if (reserved(g, x, z, r + 2, NO_SITES)) return false;
  let ok = true;
  let lo = Infinity;
  let hi = -Infinity;
  forDisc(g, x, z, r + 4, (i, d) => {
    if (!ok) return;
    if (g.massif[i]! > 0.02 || g.wet[i]! < r + 8 - d || slope[i]! > SITE_SLOPE || floodShare(g, i) < 1.4) {
      ok = false;
      return;
    }
    if (d <= r) {
      const h = g.heights[i]!;
      if (h < WATER_LEVEL + 1) ok = false;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  });
  if (!ok) return false;
  return hi - lo <= Math.max(1.2, Math.tan(10 * DEG) * 2 * r);
}

/** Spacing rules: from starts, other sites, fords and the island crossings. */
export function spacingFits(g: Gen, x: number, z: number, r: number, kind: ObjectiveKind, gap = 22): boolean {
  if (startDist(g, x, z) < minStartFor(kind)) return false;
  for (const s of g.sites) if (Math.hypot(s.site.x - x, s.site.z - z) < s.radius + r + gap) return false;
  for (const rv of g.rivers) for (const f of rv.fords) if (Math.hypot(f.x - x, f.z - z) < r + 28) return false;
  if (g.island !== null) for (const f of g.island.fords) if (Math.hypot(f.x - x, f.z - z) < r + 28) return false;
  return true;
}

/** The nearest spot to (x, z) within `search` m where `test` holds (rings of tries), or null. */
export function nearestSpot(g: Gen, x: number, z: number, search: number, test: (px: number, pz: number) => boolean): Pt | null {
  if (test(x, z)) return { x, z };
  for (let ring = 3; ring <= search; ring += 3) {
    const tries = Math.max(8, Math.round(ring * 0.9));
    const phase = g.rng.next() * Math.PI * 2;
    for (let k = 0; k < tries; k++) {
      const a = phase + (k / tries) * Math.PI * 2;
      const px = x + Math.sin(a) * ring;
      const pz = z + Math.cos(a) * ring;
      if (test(px, pz)) return { x: px, z: pz };
    }
  }
  return null;
}

/** Where to look for per-player sites, in start-local terms: distance and angle bands from the start. */
export interface FairBand {
  distMin: number;
  distMax: number;
  /** Angle from the start's facing (radians); the band is [angMin, angMax]. */
  angMin: number;
  angMax: number;
}

/**
 * Place `orbits` sets of one site per player at the same local offset from every start (each image
 * may move up to 20 m to fit). Returns how many sets were placed.
 */
export function placeFair(g: Gen, map: MapData, slope: Float32Array, kind: ObjectiveKind, orbits: number, band: FairBand, tries = 160): number {
  const r = SITE_RADIUS[kind];
  let placed = 0;
  const p: Pt = { x: 0, z: 0 };
  for (let t = 0; t < tries && placed < orbits; t++) {
    const lp = polar(g.rng.range(band.angMin, band.angMax), g.rng.range(band.distMin, band.distMax));
    const spots: Pt[] = [];
    for (const f of g.frames) {
      toWorld(f, lp.x, lp.z, p);
      const test = (px: number, pz: number): boolean =>
        groundFits(g, map, slope, px, pz, r) &&
        spacingFits(g, px, pz, r, kind) &&
        spots.every((s) => Math.hypot(s.x - px, s.z - pz) >= r * 2 + 30);
      const spot = nearestSpot(g, p.x, p.z, 20, test);
      if (spot === null) break;
      spots.push(spot);
    }
    if (spots.length < g.frames.length) continue;
    for (const s of spots) addSite(g, kind, s.x, s.z, facingTo(s.x, s.z, g.cx, g.cz));
    placed++;
  }
  return placed;
}

/**
 * Place `count` shared sites: on the line square to the two starts through the centre (2 players) or
 * on a ring around the centre (3 and 4 players), `distMin` to `distMax` m from the centre.
 */
export function placeShared(g: Gen, map: MapData, slope: Float32Array, kind: ObjectiveKind, count: number, distMin: number, distMax: number, tries = 200): number {
  const r = SITE_RADIUS[kind];
  let placed = 0;
  let ux = 1;
  let uz = 0;
  if (g.frames.length === 2) {
    const a = g.frames[0]!;
    const b = g.frames[1]!;
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    ux = -(b.z - a.z) / l;
    uz = (b.x - a.x) / l;
  }
  const phase = g.rng.next() * Math.PI * 2;
  for (let t = 0; t < tries && placed < count; t++) {
    const d = g.rng.range(distMin, distMax);
    let x: number;
    let z: number;
    if (g.frames.length === 2) {
      const sgn = (placed + t) % 2 === 0 ? 1 : -1;
      x = g.cx + ux * d * sgn;
      z = g.cz + uz * d * sgn;
    } else {
      const a = phase + ((placed + g.rng.next() * 0.5) / Math.max(1, count)) * Math.PI * 2;
      x = g.cx + Math.sin(a) * d;
      z = g.cz + Math.cos(a) * d;
    }
    const spot = nearestSpot(g, x, z, 18, (px, pz) => groundFits(g, map, slope, px, pz, r) && spacingFits(g, px, pz, r, kind));
    if (spot === null) continue;
    addSite(g, kind, spot.x, spot.z, facingTo(spot.x, spot.z, g.cx, g.cz));
    placed++;
  }
  return placed;
}

/** Nav cells within `r` of (x, z) are all walkable (reachable, since unreachable cells are pruned). */
export function navClear(map: MapData, x: number, z: number, r: number): boolean {
  const nav = map.nav;
  const c = nav.cell;
  for (let dz = -r; dz <= r; dz += c * 0.5) {
    for (let dx = -r; dx <= r; dx += c * 0.5) {
      if (dx * dx + dz * dz > r * r) continue;
      if (!nav.isWalkable(x + dx, z + dz)) return false;
    }
  }
  return true;
}

/** No ground within r + 4 m of (x, z) that the dam's flood would reach (the groundFits rule). */
function clearOfFlood(g: Gen, x: number, z: number, r: number): boolean {
  if (g.floodplain === null) return true;
  let ok = true;
  forDisc(g, x, z, r + 4, (i) => {
    if (ok && floodShare(g, i) < 1.4) ok = false;
  });
  return ok;
}

/** No tree or rock within r of (x, z). */
function clearOfScatter(map: MapData, x: number, z: number, r: number): boolean {
  for (const t of map.trees) if (Math.abs(t.x - x) < r && Math.hypot(t.x - x, t.z - z) < r) return false;
  for (const k of map.rocks) if (Math.hypot(k.x - x, k.z - z) < r + k.radius) return false;
  return true;
}

/** Walkable ground (m) a site needs around its centre: its building's footprint and a ring, or its spot. */
export const NAV_RADIUS: Record<ObjectiveKind, number> = {
  cityState: 26,
  neutralFort: 9.5,
  signalTower: 5.5,
  landmark: 11,
  ruins: 5,
  goldMine: 6,
  dam: 0,
  mercenaryCamp: 6,
  supplyDepot: 5,
  sacredGrove: 6,
  relicSite: 4,
  thievesCamp: 6,
};

/**
 * After the nav grid: every site (but the dam, checked at its ends) must stand on walkable reachable
 * ground clear of trees, rocks and the floodable valley; a site that does not is moved to the nearest
 * spot that does (up to 24 m, keeping the spacing). False when one cannot be settled.
 */
export function settleSites(g: Gen, map: MapData): boolean {
  for (const p of g.sites) {
    const s = p.site;
    if (s.kind === 'dam') {
      const c = Math.cos(s.rot);
      const sn = Math.sin(s.rot);
      for (const sign of [-1, 1]) {
        const ex = s.x + c * 24 * sign;
        const ez = s.z - sn * 24 * sign;
        if (!navClear(map, ex, ez, 2) || heightAt(map, ex, ez) < WATER_LEVEL + 0.3) return false;
      }
      continue;
    }
    const nr = NAV_RADIUS[s.kind];
    const clear = Math.min(p.radius, nr + 2);
    const fits = (x: number, z: number): boolean => navClear(map, x, z, nr) && clearOfScatter(map, x, z, clear) && clearOfFlood(g, x, z, nr);
    if (fits(s.x, s.z)) continue;
    const others = g.sites.filter((o) => o !== p);
    const keep = minStartFor(s.kind) - 8;
    const spot = nearestSpot(g, s.x, s.z, 24, (x, z) => {
      if (!fits(x, z) || startDist(g, x, z) < keep) return false;
      for (const o of others) if (Math.hypot(o.site.x - x, o.site.z - z) < o.radius + p.radius + 8) return false;
      return true;
    });
    if (spot === null) return false;
    s.x = spot.x;
    s.z = spot.z;
  }
  return true;
}

