// Twin Rivers (GDD 16, docs/TECH.md sections 26.5 and 30): two rivers run side by side across the
// map, mirror images of each other, with 3 fords each (6 in all). The band between them holds 2
// neutral city-states (each with a nation flavour) at its ends, the main gold mine between them where
// the starts are most nearly as far from it, and supply depots; relics lie out on both sides. Starts
// are low hills with a pond or long low ridges, by the seed.

import { GOLD_FORD_GAP } from '../deposits';
import { planCities } from './cities';
import type { MapData } from '../types';
import { centreDist, placeNear, placeRelics } from './common';
import { NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, insideMap, startDist, type Gen, type Pt, type RiverFeature } from './gen';
import { addGoldMine, GOLD_RADIUS, startSpread } from './gold';
import { variedCorners, triangleLayout } from './layout';
import type { KindDef } from './pipeline';
import { polyline, riverEdgeDist, riverPointAt, type RiverInfo } from '../river';
import { addSite } from './sites';

const NATIONS = ['japan', 'egypt', 'england', 'rome'];
/** Start centre to river centreline, at least (m). */
const START_TO_RIVER = 104;
/** River meander amplitude and half width (m). */
const AMP = 9;
const HALF_MID = 9.5;
/** Half length (m) of a ford along its river (the middle one of each river 3 m more). */
const FORD_HALF = 15;
/**
 * The gold mine keeps this far from the water edge, the fords and the city-state pads (m), a little
 * more than the gold deposit needs; it lies on a flat pad this wide (m).
 */
const GOLD_WATER = GOLD_RADIUS + 15;
const GOLD_FORD = GOLD_RADIUS + GOLD_FORD_GAP + 2;
const GOLD_CITY = 60;
const GOLD_PAD = 16;

/** The band between the rivers: a point on its centre line, the unit along it and across it. */
type Band = NonNullable<Gen['band']>;

function plan(g: Gen): string {
  const side = Math.min(g.width, g.depth);
  g.baseLevel = 8.5;
  g.baseAmp = 8;
  g.treeScale = 1.1;
  const domeRoll = g.rng.chance(0.5);

  let band: Band;
  if (g.players === 3) {
    // The two corner players lose building room on two edges instead of one.
    const margin = g.geography === null ? 80 : 89;
    const inset = Math.max(80, side * 0.155);
    g.frames = triangleLayout(g.width, g.depth, Math.max(80, inset + g.landscape.insetZ), Math.max(margin, inset + g.landscape.insetX));
    const zm = (g.frames[0]!.z + g.frames[1]!.z) / 2;
    band = { ox: g.cx, oz: zm, ux: 1, uz: 0, nx: 0, nz: 1 };
  } else if (g.players === 4) {
    g.frames = variedCorners(g, 4, side * (side < 600 ? 0.15 : 0.18));
    band = { ox: g.cx, oz: g.cz, ux: 0, uz: 1, nx: 1, nz: 0 };
  } else {
    g.frames = variedCorners(g, 2, side * 0.2);
    const a = g.frames[0]!;
    const b = g.frames[1]!;
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = (b.x - a.x) / l;
    const nz = (b.z - a.z) / l;
    band = { ox: g.cx, oz: g.cz, ux: -nz, uz: nx, nx, nz };
  }
  // Set before any early return: a failed plan is still built on a map's last attempt, and sites() reads it.
  g.band = band;

  // Dome starts need room behind them for their pond; tight corners get ridges.
  let inset = Infinity;
  for (const f of g.frames) inset = Math.min(inset, f.x, f.z, g.width - f.x, g.depth - f.z);
  g.profile = domeRoll && inset >= 100 ? 'dome' : 'ridge';

  // River offset from the band's centre line: far enough from the starts, room for the city-states.
  let across = Infinity;
  for (const f of g.frames) across = Math.min(across, Math.abs((f.x - band.ox) * band.nx + (f.z - band.oz) * band.nz));
  const cityR = side < 600 ? 27 : 32;
  // Spend the spare width on more pronounced bends or a broader, open central band.
  // The mirrored channels must always leave land for both cities and the starting kits.
  const cityClear = cityR + 12 + 6 + HALF_MID + 2;
  const room = across - START_TO_RIVER;
  const amp = g.geography === null ? AMP : Math.max(4, Math.min((room - cityClear) / 2, g.geography.range(6, 24)));
  const minOff = cityClear + amp;
  const target = g.geography === null ? side * 0.19 : Math.max(minOff, side * g.geography.range(0.135, 0.21));
  const off = Math.min(target, room - amp);
  if (off < minOff) return `rivers too close (${off.toFixed(0)} < ${minOff.toFixed(0)})`;

  // River A on the minus side; river B its mirror image across the centre line.
  const reach = Math.hypot(g.width, g.depth) * 0.5 + 60;
  const count = Math.ceil((reach * 2) / 4) + 1;
  const ax = new Float64Array(count);
  const az = new Float64Array(count);
  const bx = new Float64Array(count);
  const bz = new Float64Array(count);
  const half = new Float64Array(count);
  const f1 = g.rng.range(2.2, 3.4);
  const ph1 = g.rng.next();
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const along = -reach + u * reach * 2;
    const lat = -off + amp * Math.sin(Math.PI * 2 * (f1 * u + ph1)) + 3 * g.riverN.noise(u * 6, 2.5);
    const px = band.ox + band.ux * along;
    const pz = band.oz + band.uz * along;
    ax[i] = px + band.nx * lat;
    az[i] = pz + band.nz * lat;
    bx[i] = px - band.nx * lat;
    bz[i] = pz - band.nz * lat;
    half[i] = Math.min(11, Math.max(8.5, HALF_MID + 1.5 * g.riverN.noise(u * 7, 9.1)));
  }
  const rivers = [polyline(ax, az, half), polyline(bx, bz, Float64Array.from(half))];
  g.rivers = rivers.map((info): RiverFeature => ({ info, field: null, valley: 40, depth: 2.2, fords: [] }));

  // 3 fords per river at the same places along both; away from the starts' fronts on 4 player maps.
  const flank = g.players === 4 ? g.geography?.range(0.24, 0.32) : g.geography?.range(0.13, 0.28);
  const fracs = flank === undefined ? (g.players === 4 ? [0.32, 0.5, 0.68] : [0.2, 0.5, 0.8]) : [flank, 0.5, 1 - flank];
  const jit = fracs.map(() => g.rng.range(-0.03, 0.03));
  g.rivers.forEach((r, k) => {
    const { lo, hi } = inMapSpan(g, r.info, 60);
    fracs.forEach((fr, j) => {
      const at = lo + (hi - lo) * (fr + jit[j]!);
      const p = riverPointAt(r.info, at);
      // Play-test round 16: 30 to 36 m wide, room for an army block.
      const halfLength = FORD_HALF + 3 * ((j + 1) % 2);
      r.fords.push({ kind: 'ford', x: p.x, z: p.z, s: at, halfLength, river: k });
      reserveCircle(g, p.x, p.z, halfLength + 16, NO_TREES | NO_ROCKS | NO_SITES);
    });
  });

  // 2 city-states on the centre line, as far apart as fits, each with a nation flavour.
  const spots = cityStateSpots(g, band, cityR);
  if (spots === null) return 'no room for the city-states';
  const first = g.rng.int(0, NATIONS.length - 1);
  const second = (first + 1 + g.rng.int(0, NATIONS.length - 2)) % NATIONS.length;
  [first, second].forEach((n, k) => {
    const s = spots[k]!;
    addSite(g, 'cityState', s.x, s.z, Math.atan2(g.cx - s.x, g.cz - s.z), NATIONS[n]!, cityR);
    g.pads.push({ x: s.x, z: s.z, r: cityR, blend: 12, lift: 0.4 });
    reserveCircle(g, s.x, s.z, cityR + 6, NO_TREES);
    reserveCircle(g, s.x, s.z, cityR + 10, NO_ROCKS);
    reserveCircle(g, s.x, s.z, cityR + 24, NO_SITES);
    g.regionSeeds.push(s);
  });

  // The main gold mine on a flat pad between the rivers, away from the city-states.
  const gold = goldSpot(g, band, off, cityR, spots);
  if (gold === null) return 'no room for the gold mine';
  addGoldMine(g, gold.x, gold.z);
  g.pads.push({ x: gold.x, z: gold.z, r: GOLD_PAD, blend: 12, lift: 0.3 });
  planCities(g);
  return '';
}

/**
 * The gold mine's spot: on the line across the band through its middle, the fairest that keeps clear
 * of the water, the fords and the city-states. Fairest: the starts' marches to it (each through the
 * best ford of the river on its side) most nearly as long. That is the middle on 2 and 4 player maps
 * (the layout is its own mirror image there); on the 3 player triangle it lies toward the 2 northern
 * starts, as far as the northern river allows.
 */
function goldSpot(g: Gen, band: Band, off: number, cityR: number, cities: readonly Pt[]): Pt | null {
  // Each start crosses the river nearest to it.
  const fords = g.frames.map((f) => {
    let near = g.rivers[0]!;
    let nearD = Infinity;
    for (const r of g.rivers) {
      const d = riverEdgeDist(r.info, f.x, f.z);
      if (d < nearD) {
        nearD = d;
        near = r;
      }
    }
    return near.fords;
  });
  const spread = (x: number, z: number): number => {
    let lo = Infinity;
    let hi = -Infinity;
    g.frames.forEach((f, k) => {
      let d = Infinity;
      for (const fd of fords[k]!) d = Math.min(d, Math.hypot(fd.x - f.x, fd.z - f.z) + Math.hypot(x - fd.x, z - fd.z));
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    });
    return hi - lo;
  };
  let best: Pt | null = null;
  let bestSpread = Infinity;
  for (let k = 0; k <= off; k++) {
    for (const t of k === 0 ? [0] : [k, -k]) {
      const x = band.ox + band.nx * t;
      const z = band.oz + band.nz * t;
      // A hair of the straight-line spread breaks ties; equal spots keep the one nearest the middle.
      const sp = spread(x, z) + startSpread(g, x, z) * 1e-3;
      if (sp >= bestSpread - 1e-6 || !goldFits(g, x, z, cityR, cities)) continue;
      best = { x, z };
      bestSpread = sp;
    }
  }
  return best;
}

function goldFits(g: Gen, x: number, z: number, cityR: number, cities: readonly Pt[]): boolean {
  if (!insideMap(g, x, z, GOLD_PAD + 40)) return false;
  for (const r of g.rivers) {
    if (riverEdgeDist(r.info, x, z) < GOLD_WATER) return false;
    for (const f of r.fords) if (Math.hypot(f.x - x, f.z - z) < GOLD_FORD) return false;
  }
  for (const c of cities) if (Math.hypot(c.x - x, c.z - z) < cityR + GOLD_CITY) return false;
  return true;
}

/** Arc length span of a river inside the map (with `margin` m to spare). */
function inMapSpan(g: Gen, info: RiverInfo, margin: number): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < info.xs.length; i++) {
    if (!insideMap(g, info.xs[i]!, info.zs[i]!, margin)) continue;
    lo = Math.min(lo, info.s[i]!);
    hi = Math.max(hi, info.s[i]!);
  }
  return { lo, hi };
}

/** Two spots on the centre line, mirror images through the band's middle, as far apart as the map and starts allow. */
function cityStateSpots(g: Gen, band: Band, r: number): Pt[] | null {
  const span = Math.max(g.width, g.depth);
  for (let k = span * 0.36; k >= r + 60; k -= 6) {
    const pts = [-1, 1].map((sgn) => ({ x: band.ox + band.ux * k * sgn, z: band.oz + band.uz * k * sgn }));
    if (pts.every((p) => insideMap(g, p.x, p.z, r + 40) && startDist(g, p.x, p.z) >= 150)) return pts;
  }
  return null;
}

function sites(g: Gen, map: MapData, slope: Float32Array): string {
  const band = g.band!;
  const cities = g.sites.filter((s) => s.site.kind === 'cityState');
  // 2 supply depots on the centre line, between the middle and each city-state.
  for (const c of cities) {
    const t = (c.site.x - band.ox) * band.ux + (c.site.z - band.oz) * band.uz;
    const spots: Pt[] = [0.45, 0.35, 0.55, 0.25, 0.65].map((f) => ({ x: band.ox + band.ux * t * f, z: band.oz + band.uz * t * f }));
    if (!placeNear(g, map, slope, 'supplyDepot', spots, 20)) return 'depots';
  }
  const d = centreDist(g);
  return placeRelics(g, map, slope, Math.min(d * 0.35, 90), d * 0.85) ? '' : 'relics';
}

export const twinRivers: KindDef = {
  plan,
  sites,
  dirt: 0.36,
  depositOrbits: (g) => (g.players === 2 ? g.rng.int(3, 4) : 2),
};
