// The version 1 maps (docs/TECH.md section 26.5, GDD 16): one pipeline for the 8 map kinds. Each
// attempt plans the kind's layout, shapes the heights, places the sites, plants forests and rocks,
// builds the nav grid and checks the hard rules (connected starts, every start's woodcutter forest,
// walkable passes and fords, sites on reachable ground). A failed check re-rolls the attempt with a
// new seeded stream, so the result stays deterministic. Then deposits, regions, the flood zone, the
// rare sites (their own seeded stream, docs/TECH.md section 31) and the nav landmarks.

import type { MapKind } from '../../../data/maps';
import { hash32 } from '../../../core/rng';
import { buildNavGrid } from '../../nav/buildNav';
import { floodFill, pruneUnmarked } from '../../nav/connectivity';
import { NavGrid } from '../../nav/NavGrid';
import { vertexSlopes } from '../slopes';
import { NAV_CELL, SHALLOW_MAX, TAN25, TAN35, WATER_LEVEL } from '../constants';
import { placeKindDeposits, type DepositSpot, type KindDepositPlan, type PlannedDeposits } from '../deposits';
import type { MapGenInfo, StartKitInfo } from '../info';
import { placeRegions } from '../regions';
import { placeRares } from '../rares';
import { emptyRiver, riverPointAt } from '../river';
import { TerrainKind, type FloodZone, type MapData, type MapGeneration, type RockInstance, type TreeInstance } from '../types';
import { CITY_CORE, planWoods, plantWoods, shapeCities } from './cities';
import { newGen, type Gen } from './gen';
import { kitProblem, planKits, plantStartForests } from './kit';
import { goldenBasin } from './goldenBasin';
import { GOLD_RADIUS } from './gold';
import { mountainPasses } from './mountainPasses';
import { nileValley } from './nileValley';
import { rarePlanOf } from './rares';
import { plantGroves, scatterForests, scatterRocks } from './scatter';
import {
  applyFloodplain,
  applyPads,
  applyPeaks,
  applyWalls,
  baseHeights,
  buildFields,
  carveWater,
  computeWet,
  easeValleys,
  floodShare,
  shapeStarts,
} from './shape';
import { NAV_RADIUS, settleSites } from './sites';
import { twinRivers } from './twinRivers';
import { openPlains } from './openPlains';
import { rollingHills } from './rollingHills';
import { lakelands } from './lakelands';
import { desert } from './desert';
import { orientMap } from './variation';

/** One map kind: its plan and the stages it adds to the shared pipeline. */
export interface KindDef {
  /** Starts (g.frames, g.profile), features, fixed sites, pads and peaks: geometry only. '' or why it failed. */
  plan(g: Gen): string;
  /** Relief on the base hills (ranges, the basin), before the river valleys ease down. */
  relief?(g: Gen): void;
  /** Sites placed on the finished heights, before trees (ruins, relics, camps...). '' or why it failed. */
  sites(g: Gen, map: MapData, slope: Float32Array): string;
  /** Dirt noise threshold (lower: more bare ground). */
  dirt: number;
  /** Contested stone and metal sets (one deposit per player each). */
  depositOrbits(g: Gen): number;
  /** Trees of the kind's own (the Desert's oasis palms), planted after the groves and before the forest clumps. */
  trees?(g: Gen, map: MapData, slope: Float32Array, trunk: Uint8Array): TreeInstance[];
  /** Rocks of the kind's own (the Desert's outcrops), placed before the scattered rocks. */
  rocks?(g: Gen, map: MapData, slope: Float32Array): RockInstance[];
  /** Terrain kind of open ground (not water, cliff, rock, forest or shore sand); without it dirt noise on grass. */
  ground?(g: Gen, i: number, x: number, z: number): TerrainKind;
  /** Planned sets of contested stone and metal (one deposit per player each), placed before the orbits. */
  deposits?(g: Gen): PlannedDeposits[];
}

const KINDS: Record<MapKind, KindDef> = { nileValley, mountainPasses, goldenBasin, twinRivers, openPlains, rollingHills, lakelands, desert };
const KIND_SALT: Record<MapKind, number> = {
  nileValley: 0x4e11e,
  mountainPasses: 0x9a55e5,
  goldenBasin: 0x601de,
  twinRivers: 0x7a1175,
  openPlains: 0x0be9a1,
  rollingHills: 0x2011e5,
  lakelands: 0x1a4e5,
  desert: 0xde5e47,
};
/** Salt of the rare sites' seeded stream (with the kind's salt and the player count). */
const RARE_SALT = 0x2a7e51c3;

/** Full attempts before the last one is accepted as it is (with forced corridors between the starts). */
const MAX_ATTEMPTS = 8;
/** Depth (m) the dam's flooded valley floor ends at below the water. */
const FLOOD_DEPTH = 1.2;

export interface KindOptions {
  width: number;
  depth: number;
  kind: MapKind;
  players: number;
  generation?: MapGeneration;
}

export function generateKind(seed: number, o: KindOptions): { map: MapData; info: MapGenInfo } {
  const def = KINDS[o.kind];
  const base = hash32((seed ^ KIND_SALT[o.kind] ^ Math.imul(o.players, 0x2545f491)) >>> 0);
  const rerolls: string[] = [];
  for (let attempt = 0; ; attempt++) {
    const subSeed = attempt === 0 ? base : hash32((base ^ Math.imul(attempt, 0x9e3779b1)) >>> 0);
    const last = attempt >= MAX_ATTEMPTS - 1;
    const res = buildAttempt(def, seed, subSeed, o, last);
    if (typeof res === 'string') rerolls.push(res);
    else {
      const rotate = (o.generation ?? 1) >= 2;
      const result = finish(res.g, res.map, attempt, rerolls, !rotate);
      if (rotate) {
        const turns = hash32(seed ^ KIND_SALT[o.kind] ^ 0x726f7461) % 4;
        // Rectangular callers retain the dimensions they requested.
        orientMap(result.map, result.info, o.width === o.depth ? turns : (turns % 2) * 2);
      }
      return result;
    }
  }
}

/** One attempt: the map, or why a hard rule failed (never a failure on the last attempt). */
function buildAttempt(def: KindDef, seed: number, subSeed: number, o: KindOptions, last: boolean): { g: Gen; map: MapData } | string {
  const g = newGen(seed, subSeed, o.width, o.depth, o.kind, o.players, o.generation);
  const planned = def.plan(g);
  if (planned !== '' && !last) return `plan: ${planned}`;
  const kits = planKits(g, last);
  if (kits !== '' && !last) return `kits: ${kits}`;
  planWoods(g);

  buildFields(g);
  baseHeights(g);
  def.relief?.(g);
  easeValleys(g);
  shapeStarts(g);
  shapeCities(g);
  applyPeaks(g);
  applyPads(g);
  applyFloodplain(g);
  applyWalls(g);
  carveWater(g);
  computeWet(g);

  const map = makeMap(g);
  const slope = vertexSlopes(map);
  const placed = def.sites(g, map, slope);
  if (placed !== '' && !last) return `sites: ${placed}`;

  const nav = map.nav;
  const trunk = new Uint8Array(nav.cols * nav.rows);
  // Start forests first (the hard rule), then the planned woods, the groves, then the forest clumps; rocks around them.
  map.trees = [
    ...plantStartForests(g, map, slope, trunk),
    ...plantWoods(g, map, slope, trunk),
    ...plantGroves(g, map, slope, trunk),
    ...(def.trees?.(g, map, slope, trunk) ?? []),
    ...scatterForests(g, map, slope, trunk),
  ];
  map.rocks = scatterRocks(g, map, def.rocks?.(g, map, slope) ?? []);
  classify(g, def, map, slope);

  buildNavGrid(map, { shallowMax: SHALLOW_MAX });
  if (!connectStarts(map)) {
    if (!last) return 'connect';
    forceConnect(map);
  }
  const kit = kitProblem(g, map);
  if (kit !== '' && !last) return `woodcutter: ${kit}`;
  if (!settleSites(g, map) && !last) return 'settle';
  const cross = crossingProblem(g, map);
  if (cross !== '' && !last) return `crossings: ${cross}`;

  map.deposits = placeKindDeposits(map, depositPlan(g, def, last));
  if (!startDepositsHold(map) && !last) return 'deposits';
  if (!goldOnMine(g, map) && !last) return 'gold';
  return { g, map };
}

/** The main gold mine site stands on its gold deposit (moved onto it if the deposit had to shift). False when it has none. */
function goldOnMine(g: Gen, map: MapData): boolean {
  for (const s of g.sites) {
    if (s.site.kind !== 'goldMine') continue;
    const gold = map.deposits.find((d) => d.kind === 'gold');
    if (gold === undefined) return false;
    s.site.x = gold.x;
    s.site.z = gold.z;
  }
  return true;
}

function makeMap(g: Gen): MapData {
  return {
    seed: g.seed,
    width: g.width,
    depth: g.depth,
    heightRes: g.res,
    hw: g.hw,
    hd: g.hd,
    heights: g.heights,
    kinds: new Uint8Array(g.hw * g.hd),
    waterLevel: WATER_LEVEL,
    trees: [],
    rocks: [],
    bridges: [],
    starts: g.frames.map((f) => ({ x: f.x, z: f.z, radius: 44 })),
    deposits: [],
    regions: [],
    kind: g.kind,
    sites: [],
    flood: null,
    rares: [],
    nav: new NavGrid(Math.round(g.width / NAV_CELL), Math.round(g.depth / NAV_CELL), NAV_CELL),
  };
}

/** Terrain kinds from water depth, slope, the massif, forests, banks, the floodplain and dirt noise. */
function classify(g: Gen, def: KindDef, map: MapData, slope: Float32Array): void {
  const { hw, hd, res, heights } = g;
  const kinds = map.kinds;
  const forest = new Uint8Array(hw * hd);
  const fr = 6;
  for (const t of map.trees) {
    const x0 = Math.max(0, Math.floor((t.x - fr) / res));
    const x1 = Math.min(hw - 1, Math.ceil((t.x + fr) / res));
    const z0 = Math.max(0, Math.floor((t.z - fr) / res));
    const z1 = Math.min(hd - 1, Math.ceil((t.z + fr) / res));
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        if (Math.hypot(ix * res - t.x, iz * res - t.z) <= fr) forest[iz * hw + ix] = 1;
      }
    }
  }
  const basin = g.basin;
  for (let iz = 0; iz < hd; iz++) {
    for (let ix = 0; ix < hw; ix++) {
      const i = iz * hw + ix;
      const h = heights[i]!;
      const depth = WATER_LEVEL - h;
      const sl = slope[i]!;
      const x = ix * res;
      const z = iz * res;
      let k: TerrainKind;
      if (depth > SHALLOW_MAX) k = TerrainKind.Deep;
      else if (depth > 0) k = TerrainKind.Shallow;
      else if (sl > TAN35) k = TerrainKind.Cliff;
      else if (sl > TAN25 || g.massif[i]! > 0.5) k = TerrainKind.Rock;
      else if (forest[i] === 1) k = TerrainKind.Forest;
      else if (h < WATER_LEVEL + 1.0 && g.wet[i]! < 9) k = TerrainKind.Sand;
      else if (def.ground !== undefined) k = def.ground(g, i, x, z);
      else if (g.floodplain !== null && floodShare(g, i) < 1.2) k = TerrainKind.Grass;
      else if (basin !== null && Math.hypot(x - basin.x, z - basin.z) < basin.radius - 6) {
        k = g.dirtN.fbm(x / 40, z / 40, 2) > 0.05 ? TerrainKind.Sand : TerrainKind.Dirt;
      } else if (g.dirtN.fbm(x / 55, z / 55, 2) > def.dirt) k = TerrainKind.Dirt;
      else k = TerrainKind.Grass;
      kinds[i] = k;
    }
  }
}

/** Flood from start 0: every other start reachable? Then block the unreachable pockets. */
function connectStarts(map: MapData): boolean {
  const nav = map.nav;
  const mark = new Uint8Array(nav.cols * nav.rows);
  const a = map.starts[0]!;
  if (floodFill(nav, nav.cellX(a.x), nav.cellZ(a.z), mark) === 0) return false;
  for (const s of map.starts) if (mark[nav.index(nav.cellX(s.x), nav.cellZ(s.z))] !== 1) return false;
  pruneUnmarked(nav, mark);
  return true;
}

/** Last resort, not expected in practice: 3-cell corridors from start 0 to every other start. */
function forceConnect(map: MapData): void {
  const nav = map.nav;
  const a = map.starts[0]!;
  for (const b of map.starts.slice(1)) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    for (let d = 0; d <= len; d += nav.cell * 0.5) {
      const cx = nav.cellX(a.x + ((b.x - a.x) * d) / len);
      const cz = nav.cellZ(a.z + ((b.z - a.z) * d) / len);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!nav.cellWalkable(cx + dx, cz + dz)) nav.setCell(cx + dx, cz + dz, 0.5);
        }
      }
    }
  }
  const mark = new Uint8Array(nav.cols * nav.rows);
  floodFill(nav, nav.cellX(a.x), nav.cellZ(a.z), mark);
  pruneUnmarked(nav, mark);
}

/** Fords, the island crossings and the passes are walkable (passes across their full narrow width). '' or what is not. */
function crossingProblem(g: Gen, map: MapData): string {
  const nav = map.nav;
  for (const r of g.rivers) for (const f of r.fords) if (!nav.isWalkable(f.x, f.z)) return 'ford';
  if (g.island !== null) for (const f of g.island.fords) if (!nav.isWalkable(f.x, f.z)) return 'island ford';
  for (let k = 0; k < g.passes.length; k++) {
    const p = g.passes[k]!;
    const nx = -p.az;
    const nz = p.ax;
    for (let t = -p.halfLength; t <= p.halfLength; t += 1) {
      for (let l = -(p.halfWidth - 1); l <= p.halfWidth - 1; l += 1) {
        if (!nav.isWalkable(p.x + p.ax * t + nx * l, p.z + p.az * t + nz * l)) return `pass ${k} at ${t.toFixed(0)},${l.toFixed(0)}`;
      }
    }
  }
  return '';
}

/**
 * What the deposits keep off. Stone and metal: every site's ground, the island, the high valley, the
 * passes and the floodplain. The main gold (planned in the island's or the valley's middle beside
 * other sites): only the walkable ground the other sites need, the passes and the floodplain; on the
 * last attempt it goes on its site even where nothing fits.
 */
function depositPlan(g: Gen, def: KindDef, last: boolean): KindDepositPlan {
  const avoid: DepositSpot[] = [];
  const goldAvoid: DepositSpot[] = [];
  let gold: DepositSpot | null = null;
  for (const s of g.sites) {
    if (s.site.kind === 'goldMine') {
      gold = { x: s.site.x, z: s.site.z, r: GOLD_RADIUS };
      continue;
    }
    avoid.push({ x: s.site.x, z: s.site.z, r: s.radius + 4 });
    goldAvoid.push({ x: s.site.x, z: s.site.z, r: NAV_RADIUS[s.site.kind] });
  }
  // The city sites' Town Hall ground (a deposit beside one is welcome).
  for (const c of g.cities) avoid.push({ x: c.x, z: c.z, r: CITY_CORE - 12 });
  if (g.island !== null) avoid.push({ x: g.island.x, z: g.island.z, r: g.island.outer + 10 });
  if (g.hub !== null) avoid.push({ x: g.hub.x, z: g.hub.z, r: g.hub.radius + g.hub.ring + 14 });
  const both: DepositSpot[] = [];
  for (const p of g.passes) both.push({ x: p.x, z: p.z, r: p.reach + 8 });
  const fp = g.floodplain;
  if (fp !== null) {
    // Sample the floodplain's axis on both banks.
    const f = g.rivers[fp.river]!;
    for (let s = fp.s - fp.halfLen; s <= fp.s + fp.halfLen; s += 20) {
      const p = riverPointAt(f.info, s);
      both.push({ x: p.x, z: p.z, r: fp.lat + p.half + 6 });
    }
  }
  return {
    starts: g.starts.map((s) => ({ frame: s.frame, stone: s.stone, metal: s.metal })),
    orbits: def.depositOrbits(g),
    planned: def.deposits?.(g) ?? [],
    gold,
    forceGold: last,
    avoid: [...avoid, ...both],
    goldAvoid: [...goldAvoid, ...both],
    fords: fordSpots(g),
  };
}

function fordSpots(g: Gen): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const r of g.rivers) for (const f of r.fords) out.push({ x: f.x, z: f.z });
  if (g.island !== null) for (const f of g.island.fords) out.push(f);
  return out;
}

/** Each start has its stone and its metal deposit 35 to 55 m out. */
function startDepositsHold(map: MapData): boolean {
  for (const st of map.starts) {
    for (const kind of ['stone', 'metal'] as const) {
      const ok = map.deposits.some((d) => {
        const dist = Math.hypot(d.x - st.x, d.z - st.z);
        return d.kind === kind && dist >= 35 && dist <= 55;
      });
      if (!ok) return false;
    }
  }
  return true;
}

/** Deposits are in; add the sites, the flood zone, regions, the rare sites and the nav landmarks; build the info. */
function finish(g: Gen, map: MapData, attempt: number, rerolls: string[], landmarks = true): { map: MapData; info: MapGenInfo } {
  map.sites = g.sites.map((s) => s.site);
  map.flood = floodZone(g, map);
  map.regions = placeRegions(map, fordSpots(g), g.regionSeeds, true);
  const rares = placeRares(map, rarePlanOf(g, (RARE_SALT ^ KIND_SALT[g.kind] ^ Math.imul(g.players, 0x2545f491)) >>> 0));
  map.rares = rares.sites;
  if (landmarks) map.nav.prepareLandmarks();
  const starts: StartKitInfo[] = g.starts.map((s) => ({
    x: s.frame.x,
    z: s.frame.z,
    rot: s.frame.rot,
    hand: s.frame.hand,
    woodcutter: { x: s.wood.x, z: s.wood.z },
    profile: g.profile,
    pond: s.pond === null ? null : { x: s.pond.x, z: s.pond.z, r: s.pond.r },
  }));
  const rivers = g.rivers.map((r) => r.info);
  const crossings = g.rivers.flatMap((r) => r.fords);
  return {
    map,
    info: {
      river: rivers[0] ?? emptyRiver(),
      rivers,
      crossings,
      passes: g.passes.map((p) => ({ x: p.x, z: p.z, ax: p.ax, az: p.az, halfWidth: p.halfWidth, halfLength: p.halfLength, fortX: p.fortX, fortZ: p.fortZ, niche: p.niche })),
      island: g.island === null ? null : { x: g.island.x, z: g.island.z, radius: g.island.radius, outer: g.island.outer, fords: g.island.fords },
      hub: g.hub === null ? null : { x: g.hub.x, z: g.hub.z, radius: g.hub.radius, floor: g.hub.floor, ramps: g.hub.ramps },
      basin: g.basin === null ? null : { x: g.basin.x, z: g.basin.z, radius: g.basin.radius, floor: g.basin.floor, entrances: g.basin.entrances },
      starts,
      rares: rares.sets,
      cities: g.cities.map((c) => ({ x: c.x, z: c.z, start: c.start })),
      attempt,
      rerolls,
    },
  };
}

/** The dam's flood zone: dry floodplain vertices that sink FLOOD_DEPTH below the water when it breaks. */
function floodZone(g: Gen, map: MapData): FloodZone | null {
  const dam = g.sites.find((s) => s.site.kind === 'dam');
  if (g.floodplain === null || dam === undefined) return null;
  const vertices: number[] = [];
  for (let i = 0; i < map.heights.length; i++) {
    if (map.heights[i]! < WATER_LEVEL) continue;
    if (floodShare(g, i) <= 1.1) vertices.push(i);
  }
  return { damX: dam.site.x, damZ: dam.site.z, damRot: dam.site.rot, vertices, depth: FLOOD_DEPTH };
}
