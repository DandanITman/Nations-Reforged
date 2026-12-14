// Lakelands (play-test round 8, an open map without hard chokepoints): no river to cross, but several
// lakes of a few round lobes each, with broad land (at least 70 m) between any two lakes and between
// the lakes and the open middle. A shared lake lies out on each line between neighbouring starts
// (mirror image across that line, so both neighbours get the same), with a lake-town city-state on
// its inner shore on 2 or 3 of the lines; more lakes at the same places round every start where they
// fit. The main gold mine stands in the open middle; ruins and relics. Starts are low hills with a
// pond beside them.

import type { MapData } from '../types';
import { planCities } from './cities';
import { centreDist, midBand, placeCount, placeRelics } from './common';
import { insideMap, NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, startDist, type Circle, type Gen, type Pt } from './gen';
import { featureClearance } from './kit';
import { polar, toWorld } from './layout';
import { centreGold, easeShores, fromMiddle, localGrid, openStarts, splitAngles, type LocalSpot } from './open';
import type { KindDef } from './pipeline';
import { START_EDGE } from './shape';
import { addSite } from './sites';

const DEG = Math.PI / 180;
const NATIONS = ['japan', 'egypt', 'england', 'rome'];
/** Land between two lakes, and between a lake and the heart, at least (m). */
const BRIDGE = 70;
/** A lake-town city-state's pad keeps this far from its lake's shore (m). */
const CITY_SHORE = 24;
/** Per-player lake sets tried (one lake per player each), after the shared lakes. */
const LAKE_SETS = 2;
/** Fewest lakes a map holds. */
const MIN_LAKES = 2;
/** The ground round the lakes eases down over this far (m): low shores, no cliffs. */
const SHORE = 48;

/** One lobe of a lake: its centre (along and across the lake's axis, m) and radius (m). */
interface Lobe {
  a: number;
  c: number;
  r: number;
}

function plan(g: Gen): string {
  const side = Math.min(g.width, g.depth);
  g.baseLevel = 8;
  g.baseAmp = 7;
  g.treeScale = 1;
  g.profile = 'dome';
  openStarts(g, 0.32);
  centreGold(g);
  const heart = g.heart!;
  const scale = side < 600 ? 0.8 : side < 700 ? 0.95 : 1.1;
  const lobeFits = (x: number, z: number, r: number): boolean =>
    insideMap(g, x, z, r + 12) &&
    startDist(g, x, z) >= START_EDGE + 8 + r &&
    featureClearance(g, x, z) >= r + BRIDGE &&
    Math.hypot(x - heart.x, z - heart.z) >= heart.r + r + BRIDGE;
  let lakes = 0;

  // A shared lake out on each line between neighbouring starts, as far out as fits, its side lobes
  // mirror images across the line.
  const lines = splitAngles(g);
  const shared: (Circle[] | null)[] = lines.map((ang) => {
    const lobes = lakeLobes(g, g.rng.range(26, 34) * scale, true);
    const ux = Math.sin(ang);
    const uz = Math.cos(ang);
    for (let k = Math.max(g.width, g.depth) * 0.5; k >= heart.r + BRIDGE; k -= 4) {
      const lake = lobes.map((lb) => ({ x: g.cx + ux * (k + lb.a) + uz * lb.c, z: g.cz + uz * (k + lb.a) - ux * lb.c, r: lb.r }));
      if (lake.every((c) => lobeFits(c.x, c.z, c.r))) return lake;
    }
    return null;
  });
  for (const lake of shared) if (lake !== null) lakes += addLake(g, lake);

  // Lake-town city-states on the inner shores: both lines on 2 player maps, every line on 3 player
  // maps, one axis (both ends) on 4 player maps; a line without a lake takes its city-state anywhere along it.
  const cityR = side < 600 ? 27 : 32;
  const cityAt = (k: number): Pt | null => {
    const lake = shared[k] ?? null;
    let far = Math.max(g.width, g.depth) * 0.42;
    if (lake !== null) far = Math.min(far, Math.hypot(lake[0]!.x - g.cx, lake[0]!.z - g.cz) - lake[0]!.r - CITY_SHORE - cityR);
    for (let dist = far; dist >= heart.r + cityR + 20; dist -= 3) {
      const p = fromMiddle(g, lines[k]!, dist);
      if (insideMap(g, p.x, p.z, cityR + 30) && startDist(g, p.x, p.z) >= 150 && featureClearance(g, p.x, p.z) >= cityR + CITY_SHORE) return p;
    }
    return null;
  };
  const choices = g.players === 4 ? (g.rng.chance(0.5) ? [[0, 2], [1, 3]] : [[1, 3], [0, 2]]) : [lines.map((_, k) => k)];
  let cities: Pt[] | null = null;
  for (const pick of choices) {
    const spots = pick.map(cityAt);
    if (spots.every((p) => p !== null)) {
      cities = spots as Pt[];
      break;
    }
  }
  if (cities === null) return 'no room for the city-states';
  // Three of the four nations, picked from the top of a partial shuffle (two draws, as before Rome).
  const nations = [0, 1, 2, 3];
  for (let k = 3; k > 1; k--) {
    const j = g.rng.int(0, k);
    [nations[k], nations[j]] = [nations[j]!, nations[k]!];
  }
  cities.forEach((s, idx) => {
    addSite(g, 'cityState', s.x, s.z, Math.atan2(g.cx - s.x, g.cz - s.z), NATIONS[nations[3 - (idx % 3)]!]!, cityR);
    g.pads.push({ x: s.x, z: s.z, r: cityR, blend: 12, lift: 0.4 });
    reserveCircle(g, s.x, s.z, cityR + 6, NO_TREES);
    reserveCircle(g, s.x, s.z, cityR + 10, NO_ROCKS);
    reserveCircle(g, s.x, s.z, cityR + 24, NO_SITES);
    g.regionSeeds.push(s);
  });

  // More lakes at the same local place round every start, where they fit.
  const d = centreDist(g);
  const spots = localGrid(g, [60, 90, 120, 40, 140, 20, 160], [0.62, 0.8, 0.95, 0.5, 1.1].map((k) => Math.max(150, d * k)));
  for (let set = 0; set < LAKE_SETS; set++) {
    const set1 = lakeSet(g, spots, lakeLobes(g, g.rng.range(22, 30) * scale, false), lobeFits);
    if (set1 === null) continue;
    for (const lake of set1) lakes += addLake(g, lake);
  }
  // City sites last: the lakes are the map, the cities find room on the land between them.
  planCities(g);
  return lakes >= MIN_LAKES ? '' : `too few lakes (${lakes})`;
}

/** A lake's lobes: a main one and 2 smaller ones beside it (mirror images across the axis when `mirror`). */
function lakeLobes(g: Gen, r: number, mirror: boolean): Lobe[] {
  const out = g.rng.range(-0.3, 0.3) * r;
  const lobes: Lobe[] = [{ a: 0, c: 0, r }];
  if (mirror) {
    const rs = r * g.rng.range(0.6, 0.75);
    const span = r * (g.geography?.range(0.65, 1.32) ?? 0.85);
    lobes.push({ a: out, c: span, r: rs }, { a: out, c: -span, r: rs });
  } else {
    const a1 = g.rng.range(30, 80) * DEG;
    const a2 = a1 + g.rng.range(120, 200) * DEG;
    const p1 = polar(a1, r * 0.85);
    const p2 = polar(a2, r * 0.8);
    lobes.push({ a: p1.z, c: p1.x, r: r * g.rng.range(0.6, 0.8) }, { a: p2.z, c: p2.x, r: r * g.rng.range(0.5, 0.7) });
  }
  return lobes;
}

/** Plan a lake (its lobes as ponds) and keep sites off its shore; returns 1. */
function addLake(g: Gen, lake: readonly Circle[]): number {
  for (const c of lake) {
    g.ponds.push({ x: c.x, z: c.z, r: c.r });
    reserveCircle(g, c.x, c.z, c.r + 10, NO_SITES);
  }
  g.regionSeeds.push(shore(g, lake));
  return 1;
}

/**
 * The first local spot (each tried on both sides of the facing) where a lake of these lobes (`a`
 * toward the facing, `c` to the side) fits at every start and keeps broad land to the other players'
 * lakes; the world lobes per start, or null.
 */
function lakeSet(g: Gen, spots: readonly LocalSpot[], lobes: readonly Lobe[], fits: (x: number, z: number, r: number) => boolean): Circle[][] | null {
  const p: Pt = { x: 0, z: 0 };
  for (const c of spots) {
    for (const sign of [1, -1]) {
      const at = polar(c.deg * DEG * sign, c.dist);
      const lakes: Circle[][] = [];
      for (const f of g.frames) {
        const lake: Circle[] = [];
        for (const lb of lobes) {
          toWorld(f, at.x + lb.c * sign, at.z + lb.a, p);
          if (!fits(p.x, p.z, lb.r)) break;
          lake.push({ x: p.x, z: p.z, r: lb.r });
        }
        if (lake.length < lobes.length) break;
        if (lakes.some((o) => o.some((q) => lake.some((b) => Math.hypot(q.x - b.x, q.z - b.z) - q.r - b.r < BRIDGE)))) break;
        lakes.push(lake);
      }
      if (lakes.length === g.frames.length) return lakes;
    }
  }
  return null;
}

/** A region seed on a lake's shore: its main lobe's edge toward the map middle, 20 m out. */
function shore(g: Gen, lake: readonly Circle[]): Pt {
  const c = lake[0]!;
  const l = Math.hypot(g.cx - c.x, g.cz - c.z) || 1;
  const out = c.r + 20;
  return { x: c.x + ((g.cx - c.x) / l) * out, z: c.z + ((g.cz - c.z) / l) * out };
}

function sites(g: Gen, map: MapData, slope: Float32Array): string {
  const n = g.frames.length;
  const d = centreDist(g);
  const ruins = n === 2 ? 2 * g.rng.int(1, 2) : n;
  if (!placeCount(g, map, slope, 'ruins', ruins, midBand(g, 20, 120, 0.45, 0.9), d * 0.35, d * 0.8)) return 'ruins';
  return placeRelics(g, map, slope, d * 0.35, d * 0.85) ? '' : 'relics';
}

export const lakelands: KindDef = {
  plan,
  relief: (g) => easeShores(g, SHORE),
  sites,
  dirt: 0.4,
  depositOrbits: (g) => (g.players === 2 ? g.rng.int(3, 4) : 2),
};
