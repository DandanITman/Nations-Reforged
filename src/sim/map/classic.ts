// The classic milestone 1 river map (docs/TECH.md section 7): two starts, south-west and north-east,
// split by one river with 3 fords. The sandbox and the milestone 1 to 4 tests use it; the 4 maps of
// version 1 are built in kinds/. Steps: river centreline and crossings, hills, ridges with cliffs,
// river valley and channel, start plateaus, bridge, slopes, forests, rocks, terrain kinds, nav grid,
// connectivity check, then deposits and named regions (milestone 3) and the rare sites (TECH 31).

import { smoothstep } from '../../core/math';
import { Noise2D } from '../../core/noise';
import { hash32, Rng } from '../../core/rng';
import { buildNavGrid } from '../nav/buildNav';
import { floodFill, pruneUnmarked } from '../nav/connectivity';
import { NavGrid } from '../nav/NavGrid';
import {
  BANK_RISE,
  BANK_W,
  BRIDGE_WIDTH,
  FORD_DEPTH,
  HEIGHT_RES,
  NAV_CELL,
  RIVER_DEPTH,
  SHALLOW_MAX,
  TAN25,
  TAN28,
  TAN35,
  TWO_PI,
  VALLEY_W,
  WATER_LEVEL,
} from './constants';
import { placeDeposits } from './deposits';
import { heightAt } from './heightfield';
import type { CrossingInfo, MapGenInfo } from './info';
import { facingTo, type StartFrame } from './kinds/layout';
import { placeRares, type RarePlan } from './rares';
import { placeRegions } from './regions';
import { buildRiver, riverDist, riverField, riverPointAt, segDist, type RiverField, type RiverInfo } from './river';
import { maxSlopeAround, vertexIndex, vertexSlopes } from './slopes';
import { TerrainKind, type Bridge, type MapData, type RockInstance, type StartArea, type TreeInstance } from './types';

const START_RADIUS = 60;
/** Full attempts before the safe fallback (no ridges, trees or rocks). */
const MAX_ATTEMPTS = 6;
/** Salt of the rare sites' seeded stream, and how far their discs keep from a ford's middle (m). */
const RARE_SALT = 0x7c1a5e11;
const RARE_FORD_GAP = 24;

/** The classic map and its layout. */
export function generateClassic(seed: number, width: number, depth: number): { map: MapData; info: MapGenInfo } {
  for (let attempt = 0; ; attempt++) {
    const subSeed = attempt === 0 ? seed : hash32((seed ^ Math.imul(attempt, 0x9e3779b1)) >>> 0);
    const full = attempt < MAX_ATTEMPTS;
    const res = buildAttempt(seed, subSeed, width, depth, full);
    if (res.connected || !full) {
      if (!res.connected) forceConnect(res.map);
      res.map.nav.prepareLandmarks();
      // Deposits and regions use their own seeded streams, so they never change the terrain.
      const fords = res.crossings.map((c) => ({ x: c.x, z: c.z }));
      res.map.deposits = placeDeposits(res.map, fords);
      res.map.regions = placeRegions(res.map, fords);
      res.map.kind = 'nileValley';
      const rares = placeRares(res.map, rarePlan(res.map, res.crossings));
      res.map.rares = rares.sites;
      return {
        map: res.map,
        info: {
          river: res.river,
          rivers: [res.river],
          crossings: res.crossings,
          passes: [],
          island: null,
          hub: null,
          basin: null,
          starts: [],
          rares: rares.sets,
          cities: [],
          attempt,
          rerolls: [],
        },
      };
    }
  }
}

/**
 * The classic map's rare plan: start frames facing the centre (the north-east start mirrored, as on
 * the 2 player version 1 maps), no start forest, the fords kept clear, contested sites in the middle third.
 */
function rarePlan(map: MapData, crossings: readonly CrossingInfo[]): RarePlan {
  const cx = map.width / 2;
  const cz = map.depth / 2;
  const frames: StartFrame[] = map.starts.map((s, k) => ({ x: s.x, z: s.z, rot: facingTo(s.x, s.z, cx, cz), hand: k % 2 === 0 ? 1 : -1 }));
  return {
    frames,
    woods: frames.map(() => null),
    avoid: crossings.map((c) => ({ x: c.x, z: c.z, r: RARE_FORD_GAP })),
    heart: null,
    salt: RARE_SALT,
  };
}

// ---------------------------------------------------------------------------------------------
// One attempt

interface Ridge {
  ax: number;
  az: number;
  ux: number;
  uz: number;
  len: number;
  height: number;
  /** Half width of the flat crest. */
  crest: number;
  cliffW: number;
  gentleW: number;
  /** +1 or -1: which side of the line the cliff face is on. */
  side: number;
  wobble: number;
}

interface Attempt {
  map: MapData;
  river: RiverInfo;
  crossings: CrossingInfo[];
  connected: boolean;
}

function buildAttempt(seed: number, subSeed: number, width: number, depth: number, full: boolean): Attempt {
  const rng = new Rng(subSeed);
  const nextSeed = (): number => Math.floor(rng.next() * 4294967296);
  const hillsN = new Noise2D(nextSeed());
  const detailN = new Noise2D(nextSeed());
  const ridgeN = new Noise2D(nextSeed());
  const riverN = new Noise2D(nextSeed());
  const forestN = new Noise2D(nextSeed());
  const dirtN = new Noise2D(nextSeed());
  const kindN = new Noise2D(nextSeed());

  const res = HEIGHT_RES;
  const hw = Math.round(width / res) + 1;
  const hd = Math.round(depth / res) + 1;
  const n = hw * hd;
  const heights = new Float32Array(n);
  const kinds = new Uint8Array(n);

  const starts: StartArea[] = [
    { x: width * 0.2 + rng.range(-10, 10), z: depth * 0.8 + rng.range(-10, 10), radius: START_RADIUS },
    { x: width * 0.8 + rng.range(-10, 10), z: depth * 0.2 + rng.range(-10, 10), radius: START_RADIUS },
  ];

  const river = buildRiver(rng, riverN, width, depth);
  const field = riverField(river, hw, hd, res);
  const crossings = placeCrossings(rng, river, width, depth);
  const ridges = full ? placeRidges(rng, width, depth, starts, crossings, river) : [];
  const fords = crossings.filter((c) => c.kind === 'ford');

  // Heights: hills, ridges, river valley and channel.
  const bankTop = WATER_LEVEL + BANK_RISE;
  const minLand = bankTop + 0.6;
  for (let iz = 0; iz < hd; iz++) {
    const z = iz * res;
    for (let ix = 0; ix < hw; ix++) {
      const x = ix * res;
      const i = iz * hw + ix;
      let h = 12.5 + 13 * hillsN.fbm(x / 200, z / 200, 4, 2, 0.45) + 1.2 * detailN.fbm(x / 40, z / 40, 2);
      if (h < minLand) h = minLand;

      const d = field.dist[i]!;
      const half = field.half[i]!;
      // Ease the hills down to the bank top near the river.
      const vt = smoothstep(half + BANK_W, half + BANK_W + VALLEY_W, d);
      h = bankTop + (h - bankTop) * vt;
      // Ridges sit on top and fade out only close to the water, so their cliffs stay sharp.
      if (ridges.length > 0) {
        const fade = smoothstep(half + 8, half + 30, d);
        if (fade > 0) {
          let add = 0;
          for (let r = 0; r < ridges.length; r++) add += ridgeHeight(ridges[r]!, r, ridgeN, x, z);
          h += add * fade;
        }
      }
      if (d < half + BANK_W) {
        if (d >= half) {
          h = WATER_LEVEL + (BANK_RISE * (d - half)) / BANK_W;
        } else {
          let dep = RIVER_DEPTH * (1 + 0.12 * riverN.noise(x / 30, z / 30));
          const s = field.s[i]!;
          for (const f of fords) {
            const k = smoothstep(f.halfLength, f.halfLength + 10, Math.abs(s - f.s));
            dep = Math.min(dep, FORD_DEPTH + (dep - FORD_DEPTH) * k);
          }
          h = WATER_LEVEL - Math.max(0.05, dep * smoothstep(0, 3.5, half - d));
        }
      }
      heights[i] = h;
    }
  }

  const map: MapData = {
    seed,
    width,
    depth,
    heightRes: res,
    hw,
    hd,
    heights,
    kinds,
    waterLevel: WATER_LEVEL,
    trees: [],
    rocks: [],
    bridges: [],
    deposits: [],
    regions: [],
    starts,
    kind: 'nileValley',
    sites: [],
    flood: null,
    rares: [],
    nav: new NavGrid(Math.round(width / NAV_CELL), Math.round(depth / NAV_CELL), NAV_CELL),
  };

  flattenStarts(map, starts);
  for (const c of crossings) {
    if (c.kind === 'bridge') map.bridges.push(buildBridge(map, river, c, field));
  }

  const slope = vertexSlopes(map);
  if (full) {
    map.trees = scatterTrees(map, rng, forestN, kindN, field, slope, crossings);
    map.rocks = scatterRocks(map, rng, field, crossings);
  }
  classify(map, field, slope, dirtN);

  buildNavGrid(map, { shallowMax: SHALLOW_MAX });
  const connected = checkAndPrune(map);
  return { map, river, crossings, connected };
}

/**
 * Three fords spread along the part of the river inside the map. They are the river's choke points.
 * Bridges are parked for now (GDD section 21); buildBridge still works if a 'bridge' crossing is placed.
 */
function placeCrossings(rng: Rng, river: RiverInfo, width: number, depth: number): CrossingInfo[] {
  const margin = 60;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < river.xs.length; i++) {
    const x = river.xs[i]!;
    const z = river.zs[i]!;
    if (x > margin && x < width - margin && z > margin && z < depth - margin) {
      lo = Math.min(lo, river.s[i]!);
      hi = Math.max(hi, river.s[i]!);
    }
  }
  const span = hi - lo;
  const out: CrossingInfo[] = [];
  const fracs = [0.2, 0.5, 0.8];
  for (let k = 0; k < 3; k++) {
    let frac = fracs[k]! + rng.range(-0.05, 0.05);
    let p = riverPointAt(river, lo + span * frac);
    // Pull the crossing toward the middle until it sits well inside the map.
    for (let tries = 0; tries < 20 && !(p.x > margin && p.x < width - margin && p.z > margin && p.z < depth - margin); tries++) {
      frac += (0.5 - frac) * 0.2;
      p = riverPointAt(river, lo + span * frac);
    }
    out.push({
      kind: 'ford',
      x: p.x,
      z: p.z,
      s: lo + span * frac,
      halfLength: rng.range(8, 11),
      river: 0,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Ridges

function placeRidges(
  rng: Rng,
  width: number,
  depth: number,
  starts: StartArea[],
  crossings: CrossingInfo[],
  river: RiverInfo,
): Ridge[] {
  const want = rng.int(2, 4);
  const out: Ridge[] = [];
  for (let tries = 0; tries < 400 && out.length < want; tries++) {
    const cx = rng.range(70, width - 70);
    const cz = rng.range(70, depth - 70);
    const ang = rng.range(0, TWO_PI);
    const len = rng.range(90, 170);
    const ux = Math.cos(ang);
    const uz = Math.sin(ang);
    const ax = cx - (ux * len) / 2;
    const az = cz - (uz * len) / 2;
    const bx = cx + (ux * len) / 2;
    const bz = cz + (uz * len) / 2;
    const inside = (x: number, z: number): boolean => x > 40 && x < width - 40 && z > 40 && z < depth - 40;
    if (!inside(ax, az) || !inside(bx, bz)) continue;
    if (starts.some((s) => segDist(s.x, s.z, ax, az, bx, bz) < s.radius + 80)) continue;
    if (crossings.some((c) => segDist(c.x, c.z, ax, az, bx, bz) < 110)) continue;
    let wet = false;
    for (let k = 0; k <= 6 && !wet; k++) wet = riverDist(river, ax + ((bx - ax) * k) / 6, az + ((bz - az) * k) / 6) < 40;
    if (wet) continue;
    // Keep ridges apart: sample this one against the others.
    let clash = false;
    for (const o of out) {
      for (let k = 0; k <= 4 && !clash; k++) {
        const t = k / 4;
        if (segDist(ax + (bx - ax) * t, az + (bz - az) * t, o.ax, o.az, o.ax + o.ux * o.len, o.az + o.uz * o.len) < 70) {
          clash = true;
        }
      }
    }
    if (clash) continue;
    out.push({
      ax,
      az,
      ux,
      uz,
      len,
      height: rng.range(7, 12),
      crest: rng.range(5, 10),
      cliffW: rng.range(2.5, 4),
      gentleW: rng.range(28, 42),
      side: rng.chance(0.5) ? 1 : -1,
      wobble: rng.range(3, 7),
    });
  }
  return out;
}

/** Height a ridge adds at (x, z): a flat crest with one steep cliff face and one gentle back slope. */
function ridgeHeight(r: Ridge, index: number, noise: Noise2D, x: number, z: number): number {
  const rx = x - r.ax;
  const rz = z - r.az;
  const t = (rx * r.ux + rz * r.uz) / r.len;
  if (t <= 0 || t >= 1) return 0;
  const taper = smoothstep(0, 0.2, t) * smoothstep(0, 0.2, 1 - t);
  let e = (rz * r.ux - rx * r.uz) * r.side;
  e -= r.wobble * noise.noise(t * 2.5, index * 7.1 + 0.3);
  const prof =
    e >= 0 ? 1 - smoothstep(r.crest, r.crest + r.cliffW, e) : 1 - smoothstep(r.crest, r.crest + r.gentleW, -e);
  if (prof <= 0) return 0;
  const top = r.height * (1 + 0.15 * noise.noise(t * 4, index * 3.3 + 9.1));
  return top * taper * prof;
}

// ---------------------------------------------------------------------------------------------
// Starts and bridge

function flattenStarts(map: MapData, starts: StartArea[]): void {
  const { hw, hd, heightRes: res, heights } = map;
  for (const st of starts) {
    let sum = 0;
    let cnt = 0;
    const inner = 45;
    for (let iz = 0; iz < hd; iz++) {
      for (let ix = 0; ix < hw; ix++) {
        if (Math.hypot(ix * res - st.x, iz * res - st.z) <= inner) {
          sum += heights[iz * hw + ix]!;
          cnt++;
        }
      }
    }
    const target = Math.max(WATER_LEVEL + 2.5, cnt > 0 ? sum / cnt : 10);
    const outer = st.radius + 40;
    for (let iz = 0; iz < hd; iz++) {
      for (let ix = 0; ix < hw; ix++) {
        const d = Math.hypot(ix * res - st.x, iz * res - st.z);
        if (d >= outer) continue;
        const w = 1 - smoothstep(st.radius * 0.85, outer, d);
        const i = iz * hw + ix;
        heights[i] = heights[i]! + (target - heights[i]!) * w;
      }
    }
  }
}

/** Deck across the river at a crossing, square to the local flow, with abutments eased to the deck. */
function buildBridge(map: MapData, river: RiverInfo, c: CrossingInfo, field: RiverField): Bridge {
  const p = riverPointAt(river, c.s);
  const nx = -p.tz;
  const nz = p.tx;
  let halfLen = p.half + 7;
  // Make sure both ends land on dry ground.
  for (let k = 0; k < 10; k++) {
    const dry1 = heightAt(map, p.x + nx * halfLen, p.z + nz * halfLen) > WATER_LEVEL + 0.3;
    const dry2 = heightAt(map, p.x - nx * halfLen, p.z - nz * halfLen) > WATER_LEVEL + 0.3;
    if (dry1 && dry2) break;
    halfLen += 1;
  }
  const x1 = p.x - nx * halfLen;
  const z1 = p.z - nz * halfLen;
  const x2 = p.x + nx * halfLen;
  const z2 = p.z + nz * halfLen;
  const deckY = Math.max(heightAt(map, x1, z1), heightAt(map, x2, z2)) + 0.6;

  // Ease the ground at both ends up to just under the deck so soldiers step on and off cleanly.
  const { hw, hd, heightRes: res, heights } = map;
  const ground = deckY - 0.2;
  for (let iz = 0; iz < hd; iz++) {
    for (let ix = 0; ix < hw; ix++) {
      const i = iz * hw + ix;
      if (field.dist[i]! < field.half[i]! + 0.5) continue;
      const x = ix * res;
      const z = iz * res;
      const d = Math.min(Math.hypot(x - x1, z - z1), Math.hypot(x - x2, z - z2));
      if (d >= 12) continue;
      const w = 1 - smoothstep(5, 12, d);
      heights[i] = heights[i]! + (ground - heights[i]!) * w;
    }
  }
  return { x1, z1, x2, z2, width: BRIDGE_WIDTH, deckY };
}

// ---------------------------------------------------------------------------------------------
// Slopes, scatter and kinds

function nearStart(map: MapData, x: number, z: number, pad: number): boolean {
  for (const s of map.starts) if (Math.hypot(x - s.x, z - s.z) < s.radius + pad) return true;
  return false;
}

function nearCrossing(crossings: CrossingInfo[], x: number, z: number, pad: number): boolean {
  for (const c of crossings) if (Math.hypot(x - c.x, z - c.z) < pad) return true;
  return false;
}

function scatterTrees(
  map: MapData,
  rng: Rng,
  forestN: Noise2D,
  kindN: Noise2D,
  field: RiverField,
  slope: Float32Array,
  crossings: CrossingInfo[],
): TreeInstance[] {
  const spacing = 4.5;
  const gx = Math.floor(map.width / spacing);
  const gz = Math.floor(map.depth / spacing);
  const cx: number[] = [];
  const cz: number[] = [];
  const score: number[] = [];
  for (let j = 0; j < gz; j++) {
    for (let i = 0; i < gx; i++) {
      const x = (i + 0.5) * spacing + rng.range(-1.6, 1.6);
      const z = (j + 0.5) * spacing + rng.range(-1.6, 1.6);
      const jitter = rng.next();
      if (x < 10 || z < 10 || x > map.width - 10 || z > map.depth - 10) continue;
      if (nearStart(map, x, z, 14) || nearCrossing(crossings, x, z, 32)) continue;
      const vi = vertexIndex(map, x, z);
      if (field.dist[vi]! - field.half[vi]! < 12) continue;
      if (heightAt(map, x, z) < WATER_LEVEL + 0.8) continue;
      if (maxSlopeAround(map, slope, x, z) > TAN28) continue;
      cx.push(x);
      cz.push(z);
      score.push(forestN.fbm(x / 110, z / 110, 3) + 0.2 * jitter);
    }
  }
  const order = score.map((_, i) => i).sort((a, b) => score[b]! - score[a]! || a - b);
  const want = rng.int(380, 520);
  const nav = map.nav;
  const trunk = new Uint8Array(nav.cols * nav.rows);
  const trees: TreeInstance[] = [];
  for (const k of order) {
    if (trees.length >= want) break;
    const x = cx[k]!;
    const z = cz[k]!;
    const ncx = nav.cellX(x);
    const ncz = nav.cellZ(z);
    // Keep trunk cells isolated (no trunk in the 8 neighbours) so a forest never walls off a path.
    let blocked = false;
    for (let dz = -1; dz <= 1 && !blocked; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (nav.inBounds(ncx + dx, ncz + dz) && trunk[nav.index(ncx + dx, ncz + dz)] === 1) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) continue;
    trunk[nav.index(ncx, ncz)] = 1;
    const kind: 0 | 1 = kindN.noise(x / 90, z / 90) + rng.range(-0.35, 0.35) > 0 ? 0 : 1;
    trees.push({ x, z, scale: rng.range(0.7, 1.4), kind, rot: rng.range(0, TWO_PI) });
  }
  return trees;
}

function scatterRocks(map: MapData, rng: Rng, field: RiverField, crossings: CrossingInfo[]): RockInstance[] {
  const want = rng.int(70, 110);
  const rocks: RockInstance[] = [];
  for (let tries = 0; tries < 5000 && rocks.length < want; tries++) {
    const x = rng.range(12, map.width - 12);
    const z = rng.range(12, map.depth - 12);
    const u = rng.next();
    const radius = 0.8 + 2.2 * u * u;
    const rot = rng.range(0, TWO_PI);
    if (nearStart(map, x, z, radius + 8) || nearCrossing(crossings, x, z, radius + 30)) continue;
    const vi = vertexIndex(map, x, z);
    if (field.dist[vi]! - field.half[vi]! < radius + 6) continue;
    if (heightAt(map, x, z) < WATER_LEVEL + 0.6) continue;
    let clash = false;
    for (const t of map.trees) {
      if (Math.abs(t.x - x) < radius + 3 && Math.hypot(t.x - x, t.z - z) < radius + 3) {
        clash = true;
        break;
      }
    }
    if (!clash) {
      for (const r of rocks) {
        if (Math.hypot(r.x - x, r.z - z) < r.radius + radius + 5) {
          clash = true;
          break;
        }
      }
    }
    if (clash) continue;
    rocks.push({ x, z, radius, rot });
  }
  return rocks;
}

function classify(map: MapData, field: RiverField, slope: Float32Array, dirtN: Noise2D): void {
  const { hw, hd, heightRes: res, heights, kinds } = map;
  // Forest floor around each tree.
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
  for (let iz = 0; iz < hd; iz++) {
    for (let ix = 0; ix < hw; ix++) {
      const i = iz * hw + ix;
      const h = heights[i]!;
      const depth = WATER_LEVEL - h;
      const sl = slope[i]!;
      let k: TerrainKind;
      if (depth > SHALLOW_MAX) k = TerrainKind.Deep;
      else if (depth > 0) k = TerrainKind.Shallow;
      else if (sl > TAN35) k = TerrainKind.Cliff;
      else if (sl > TAN25) k = TerrainKind.Rock;
      else if (forest[i] === 1) k = TerrainKind.Forest;
      else if (h < WATER_LEVEL + 1.0 && field.dist[i]! - field.half[i]! < 9) k = TerrainKind.Sand;
      else if (dirtN.fbm((ix * res) / 55, (iz * res) / 55, 2) > 0.38) k = TerrainKind.Dirt;
      else k = TerrainKind.Grass;
      kinds[i] = k;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Connectivity

/** Flood from start 0, block unreachable pockets, and report whether start 1 is reachable. */
function checkAndPrune(map: MapData): boolean {
  const nav = map.nav;
  const mark = new Uint8Array(nav.cols * nav.rows);
  const a = map.starts[0]!;
  const b = map.starts[1]!;
  const reached = floodFill(nav, nav.cellX(a.x), nav.cellZ(a.z), mark);
  if (reached === 0) return false;
  const ok = mark[nav.index(nav.cellX(b.x), nav.cellZ(b.z))] === 1;
  if (ok) pruneUnmarked(nav, mark);
  return ok;
}

/**
 * Last resort, never expected in practice: open a 3-cell corridor between the starts so they are
 * always connected, then prune pockets.
 */
function forceConnect(map: MapData): void {
  const nav = map.nav;
  const a = map.starts[0]!;
  const b = map.starts[1]!;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  for (let d = 0; d <= len; d += nav.cell * 0.5) {
    const x = a.x + ((b.x - a.x) * d) / len;
    const z = a.z + ((b.z - a.z) * d) / len;
    const cx = nav.cellX(x);
    const cz = nav.cellZ(z);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!nav.cellWalkable(cx + dx, cz + dz)) nav.setCell(cx + dx, cz + dz, 0.5);
      }
    }
  }
  checkAndPrune(map);
}
