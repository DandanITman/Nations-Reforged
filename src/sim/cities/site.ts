// Site checks shared by building placement and farm slot planning (docs/TECH.md section 22).
// Each check returns '' when the site is fine, else a short reason for the UI.

import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import { RARE_RADIUS } from '../../data/rares';
import { heightAt } from '../map/heightfield';
import type { Deposit, MapData } from '../map/types';
import { NAV_BORDER } from '../nav/buildNav';
import type { NavGrid } from '../nav/NavGrid';
import { cellByte, fellTree, rockInCell, treeFelled, treesOf, treeStanding } from '../economy/trees';
import type { Building } from '../types';
import type { World } from '../World';
import { heldCells } from './footprint';
import { journeys } from '../nations/wagonCargo';
import { circleHitsRect, footMask, footX, footZ, FOOT, pointInRect, rectsOverlap, RING, type FootMask } from './geometry';

const DEG = Math.PI / 180;

/** Least gap between two building footprints (m). Farms may touch each other. */
export const BUILD_CLEARANCE = 1;
/**
 * Play-test round 16 (tight cities): least gap between two solid buildings placed by a player or the AI (m),
 * walls and towers too. They may stand this close as long as a walking lane stays open (sealProblem).
 */
export const TIGHT_CLEARANCE = 0.5;
/** Steepest mean slope over a footprint: rise over the footprint diagonal (14 degrees). */
export const MAX_SLOPE = Math.tan(14 * DEG);
/**
 * Steepest slope between neighbouring height samples inside a footprint: 25 degrees, where the
 * terrain turns to rock (sim/map/generate.ts). Cliffs start at 35.
 */
export const MAX_LOCAL_SLOPE = Math.tan(25 * DEG);
/**
 * Play-test round 16: a solid building is terraced into a slope (its pad stands on the high side and the
 * foundation fills the low side, render/buildings/placement.ts plinthLevel) up to this mean slope (26
 * degrees), this local slope (32 degrees, under the 35 degree cliffs) and this much rise under it (m).
 */
export const TERRACE_SLOPE = Math.tan(26 * DEG);
export const TERRACE_LOCAL_SLOPE = Math.tan(32 * DEG);
export const TERRACE_MAX = 5;
/** Ground must stand this high above the water everywhere under a footprint (m). */
export const WATER_MARGIN = 0.3;
/** Trunks this close to a footprint are in the way (their crowns would poke through). */
export const TREE_CLEARANCE = 1.5;
/** Rocks and deposits must stay this far from a footprint. */
export const ROCK_CLEARANCE = 1;
export const DEPOSIT_CLEARANCE = 1;
/** Speed byte of open ground (grass, dirt, sand) in the nav grid. */
const OPEN_GROUND = 255;
/** Speed bytes of shallow water and forest floor in the nav grid (sim/nav/buildNav.ts). */
const SHALLOW_WATER = 128;
const FOREST_FLOOR = 191;

/** Height samples of the last groundProblem call, row by row (scratch). */
let rowPrev = new Float32Array(16);
let rowCur = new Float32Array(16);

/** True when all 4 corners of the footprint lie inside the map's walkable area (inside the nav border). */
export function insideMap(map: MapData, x: number, z: number, hw: number, hd: number, rot: number): boolean {
  const edge = (NAV_BORDER + 0.01) * map.nav.cell;
  for (let k = 0; k < 4; k++) {
    const lx = k === 0 || k === 3 ? -hw : hw;
    const lz = k < 2 ? -hd : hd;
    const px = footX(x, rot, lx, lz);
    const pz = footZ(z, rot, lx, lz);
    if (!(px >= edge && pz >= edge && px <= map.width - edge && pz <= map.depth - edge)) return false;
  }
  return true;
}

/**
 * Ground under a footprint: dry, gentle, walkable nav cells, and for solid buildings a ring of
 * walkable cells all around (so buildings never wall off a path or seal a gap). No tree trunk or
 * rock close by. `open` also refuses forest floor, rocky slopes and shallow water (farm fields).
 * `tight` (play-test round 16: buildings a player or the AI places) is looser for solid buildings: a slope
 * up to TERRACE_SLOPE and TERRACE_MAX is terraced, full grown trees in the way are cut when it is placed
 * (treesToCut, cutTreesUnder), and in place of the ring the building may stand against cliffs, water,
 * walls and other buildings as long as no walking lane is cut and nothing is shut in (sealProblem). A
 * tight field (`open`) keeps the strict slopes but cuts its trees and may clear forest floor.
 */
export function groundProblem(
  world: World,
  x: number,
  z: number,
  hw: number,
  hd: number,
  rot: number,
  solid: boolean,
  open: boolean,
  tight = false,
  highland = false,
): string {
  const map = world.map;
  if (!insideMap(map, x, z, hw, hd, rot)) return 'Outside the map';
  const terrace = tight && solid && !open;

  // Height samples at most 2 m apart: dry ground, gentle local slope, small overall rise.
  const nx = Math.max(1, Math.ceil(hw));
  const nz = Math.max(1, Math.ceil(hd));
  const sx = (2 * hw) / nx;
  const sz = (2 * hd) / nz;
  if (rowPrev.length < nx + 1) {
    rowPrev = new Float32Array(nx + 1);
    rowCur = new Float32Array(nx + 1);
  }
  const dry = map.waterLevel + WATER_MARGIN;
  const local = highland ? TERRACE_LOCAL_SLOPE * 1.28 : terrace ? TERRACE_LOCAL_SLOPE : MAX_LOCAL_SLOPE;
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j <= nz; j++) {
    const lz = -hd + j * sz;
    for (let i = 0; i <= nx; i++) {
      const lx = -hw + i * sx;
      const h = heightAt(map, footX(x, rot, lx, lz), footZ(z, rot, lx, lz));
      if (h < dry) return 'Cannot build on water';
      if (i > 0 && Math.abs(h - rowCur[i - 1]!) > local * sx) return 'Ground is too steep';
      if (j > 0 && Math.abs(h - rowPrev[i]!) > local * sz) return 'Ground is too steep';
      rowCur[i] = h;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    const t = rowPrev;
    rowPrev = rowCur;
    rowCur = t;
  }
  const diag = 2 * Math.hypot(hw, hd);
  if (hi - lo > (highland ? TERRACE_SLOPE * diag * 1.28 : terrace ? Math.min(TERRACE_SLOPE * diag, TERRACE_MAX) : MAX_SLOPE * diag)) return 'Ground is too steep';

  // Full grown trees a tight building (or field) cuts: their cells count as open ground below.
  const trees = map.trees;
  let cuts = 0;
  if (tight) {
    cuts = treesToCut(world, x, z, hw, hd, rot);
    if (cuts < 0) return 'Trees in the way';
  }

  // Nav cells under the footprint, and the ring around solid buildings (sealProblem for tight ones).
  const nav = map.nav;
  const m = footMask(nav, x, z, hw, hd, rot);
  for (let j = 0; j < m.h; j++) {
    for (let i = 0; i < m.w; i++) {
      const tag = m.cells[j * m.w + i]!;
      if (tag === 0 || (tag === RING && (!solid || terrace))) continue;
      const cx = m.cx0 + i;
      const cz = m.cz0 + j;
      if (!nav.inBounds(cx, cz)) return 'Outside the map';
      const idx = nav.index(cx, cz);
      if (nav.hasObstacle(idx)) return 'Too close to another building';
      const sp = nav.speed[idx]!;
      if (sp === 0) {
        // A trunk being cut on ground that is open without it.
        if (cuts > 0 && cutCell(idx, cuts) && cellByte(map, cx, cz) > 0 && !rockInCell(map, cx, cz)) continue;
        return blockedReason(map, cx, cz);
      }
      if (tag === FOOT) {
        if (sp === SHALLOW_WATER) return 'Cannot build on water';
        // A tight field clears forest floor too (its trees are cut).
        if (open && sp !== OPEN_GROUND && !(tight && sp === FOREST_FLOOR)) return sp === FOREST_FLOOR ? 'Too close to the forest' : 'Ground is too steep';
      }
    }
  }
  if (terrace) {
    const why = sealProblem(world, m, x, z, hw, hd, rot);
    if (why !== '') return why;
  }

  // Trunks and rocks next to the footprint (their own cells are caught above). Stumps of felled
  // trees are no obstacle (play-test round 5); a tight building cuts the full grown ones (above).
  if (!tight) {
    for (let k = 0; k < trees.length; k++) {
      const t = trees[k]!;
      if (pointInRect(t.x, t.z, x, z, hw, hd, rot, TREE_CLEARANCE) && !treeFelled(world, k)) return 'Trees in the way';
    }
  }
  const rocks = map.rocks;
  for (let k = 0; k < rocks.length; k++) {
    const r = rocks[k]!;
    if (circleHitsRect(r.x, r.z, r.radius, x, z, hw, hd, rot, ROCK_CLEARANCE)) return 'Rocks in the way';
  }
  return '';
}

// ---- Play-test round 16: trees cut on placement, and walking lanes kept open ----

/** Trees a tight building cuts (map.trees indices) and their nav cells, from the last treesToCut call. */
let cutTrees = new Int32Array(32);
let cutCells = new Int32Array(32);

/**
 * The full grown trees whose trunk stands within TREE_CLEARANCE of a footprint (a tight building cuts
 * them when placed, cutTreesUnder): how many, kept in cutTrees and cutCells. -1 when a sapling stands
 * there (it is cut once it has grown). Stumps are no obstacle.
 */
export function treesToCut(world: World, x: number, z: number, hw: number, hd: number, rot: number): number {
  const map = world.map;
  const nav = map.nav;
  const trees = map.trees;
  let n = 0;
  for (let k = 0; k < trees.length; k++) {
    const t = trees[k]!;
    if (!pointInRect(t.x, t.z, x, z, hw, hd, rot, TREE_CLEARANCE) || treeFelled(world, k)) continue;
    if (!treeStanding(world, k)) return -1;
    if (n >= cutTrees.length) {
      const trees2 = new Int32Array(n * 2);
      const cells2 = new Int32Array(n * 2);
      trees2.set(cutTrees);
      cells2.set(cutCells);
      cutTrees = trees2;
      cutCells = cells2;
    }
    cutTrees[n] = k;
    cutCells[n] = nav.index(nav.cellX(t.x), nav.cellZ(t.z));
    n++;
  }
  return n;
}

/** True when nav cell `idx` holds one of the first `n` trees of the last treesToCut call. */
function cutCell(idx: number, n: number): boolean {
  for (let k = 0; k < n; k++) if (cutCells[k] === idx) return true;
  return false;
}

/**
 * A building of a player or the AI was placed (play-test round 16): the full grown trees in its way are
 * cut down (stumps that grow back only once it is gone). Wall pieces, earthworks, map sites and camps
 * keep to their own rules.
 */
export function cutTreesUnder(world: World, b: Building): void {
  const kind = BUILDINGS[b.type].kind;
  if (kind !== 'normal' && kind !== 'fort' && kind !== 'wonder') return;
  const n = treesToCut(world, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot);
  if (n <= 0) return;
  const ts = treesOf(world);
  for (let k = 0; k < n; k++) fellTree(world, ts, cutTrees[k]!);
}

/** Cells beyond a footprint's ring the lane check looks at, and cells a detour search may visit. */
const SEAL_MARGIN = 2;
const SEAL_SEARCH = 4000;

/** Scratch of sealProblem: per box cell walkable (before), the two labellings, the queue and the detour stamps. */
let sealWalk = new Uint8Array(256);
let sealBefore = new Int32Array(256);
let sealAfter = new Int32Array(256);
let sealQueue = new Int32Array(256);
let sealFirst = new Int32Array(64);
/** Union-find over the parts after (parts a detour joins). */
let sealParent = new Int32Array(64);
let sealEdge = new Uint8Array(64);
let sealEdgeBefore = new Uint8Array(64);
let stamps: Uint32Array | null = null;
let stampNav: NavGrid | null = null;
let stamp = 0;
let detour = new Int32Array(1024);

/** Root of part `a` in sealParent. */
function find(a: number): number {
  while (sealParent[a] !== a) {
    sealParent[a] = sealParent[sealParent[a]!]!;
    a = sealParent[a]!;
  }
  return a;
}

/** Label the 4-connected parts of the box cells `open` passes; returns how many. Labels start at 1. */
function label(bw: number, bh: number, out: Int32Array, open: (k: number) => boolean): number {
  const n = bw * bh;
  out.fill(0, 0, n);
  let id = 0;
  for (let s = 0; s < n; s++) {
    if (out[s] !== 0 || !open(s)) continue;
    id++;
    out[s] = id;
    let head = 0;
    let tail = 0;
    sealQueue[tail++] = s;
    while (head < tail) {
      const c = sealQueue[head++]!;
      const ci = c % bw;
      const cj = (c - ci) / bw;
      for (let d = 0; d < 4; d++) {
        const ni = ci + (d === 0 ? 1 : d === 1 ? -1 : 0);
        const nj = cj + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (ni < 0 || nj < 0 || ni >= bw || nj >= bh) continue;
        const k = nj * bw + ni;
        if (out[k] !== 0 || !open(k)) continue;
        out[k] = id;
        sealQueue[tail++] = k;
      }
    }
  }
  return id;
}

/**
 * Walking lanes round a tight solid building about to stand on mask `m` (play-test round 16, in place of
 * the walkable ring): '' when its footprint cuts no lane, leaves itself a way in and shuts in no other
 * building. The check looks at the box of the mask grown by SEAL_MARGIN cells: ground that was joined
 * inside the box must stay joined inside it, or by a detour round it of at most SEAL_SEARCH cells.
 */
function sealProblem(world: World, m: FootMask, x: number, z: number, hw: number, hd: number, rot: number): string {
  const nav = world.map.nav;
  const M = SEAL_MARGIN;
  const bx0 = m.cx0 - M;
  const bz0 = m.cz0 - M;
  const bw = m.w + 2 * M;
  const bh = m.h + 2 * M;
  const n = bw * bh;
  if (sealWalk.length < n) {
    sealWalk = new Uint8Array(n * 2);
    sealBefore = new Int32Array(n * 2);
    sealAfter = new Int32Array(n * 2);
    sealQueue = new Int32Array(n * 2);
  }
  // Per box cell: 0 blocked, 1 walkable, 2 walkable now but under the footprint.
  for (let j = 0; j < bh; j++) {
    for (let i = 0; i < bw; i++) {
      const cx = bx0 + i;
      const cz = bz0 + j;
      let v = nav.inBounds(cx, cz) && nav.speed[nav.index(cx, cz)]! > 0 ? 1 : 0;
      const mi = i - M;
      const mj = j - M;
      if (mi >= 0 && mj >= 0 && mi < m.w && mj < m.h && m.cells[mj * m.w + mi] === FOOT) v = v === 1 ? 2 : 0;
      sealWalk[j * bw + i] = v;
    }
  }
  const nb = label(bw, bh, sealBefore, (k) => sealWalk[k] !== 0);
  const na = label(bw, bh, sealAfter, (k) => sealWalk[k] === 1);
  if (sealFirst.length < Math.max(nb, na) + 1) {
    sealFirst = new Int32Array((Math.max(nb, na) + 1) * 2);
    sealParent = new Int32Array(sealFirst.length);
    sealEdge = new Uint8Array(sealFirst.length);
    sealEdgeBefore = new Uint8Array(sealFirst.length);
  }
  // Parts that reach the edge of the box (the rest are closed pockets inside it).
  sealEdge.fill(0, 0, na + 1);
  sealEdgeBefore.fill(0, 0, nb + 1);
  for (let j = 0; j < bh; j++) {
    for (let i = 0; i < bw; i++) {
      if (i !== 0 && j !== 0 && i !== bw - 1 && j !== bh - 1) continue;
      sealEdge[sealAfter[j * bw + i]!] = 1;
      sealEdgeBefore[sealBefore[j * bw + i]!] = 1;
    }
  }
  sealEdge[0] = 0;
  sealEdgeBefore[0] = 0;

  // A way in: a ring cell on open ground that leads out of the box.
  let way = false;
  for (let mj = 0; mj < m.h && !way; mj++) {
    for (let mi = 0; mi < m.w; mi++) {
      if (m.cells[mj * m.w + mi] !== RING) continue;
      if (sealEdge[sealAfter[(mj + M) * bw + mi + M]!] === 1) {
        way = true;
        break;
      }
    }
  }
  if (!way) return 'Leaves no way in';

  // No lane cut: the open cells of each part from before stay in one part, or join round the box.
  sealFirst.fill(0, 0, nb + 1);
  for (let a = 0; a <= na; a++) sealParent[a] = a;
  for (let k = 0; k < n; k++) {
    if (sealWalk[k] !== 1) continue;
    const b = sealBefore[k]!;
    const a = find(sealAfter[k]!);
    const first = sealFirst[b]!;
    if (first === 0) {
      sealFirst[b] = a;
      continue;
    }
    const root = find(first);
    if (root === a) continue;
    if (!joined(world, bx0, bz0, bw, bh, k, root)) return 'Would block the way';
    sealParent[a] = root;
  }

  // No building shut in: one that had an open cell beside it keeps one.
  const reach = 2 * nav.cell + 0.1;
  const list = world.buildings;
  for (let q = 0; q < list.length; q++) {
    const b = list[q]!;
    if (!BUILDINGS[b.type].solid || !rectsOverlap(x, z, hw, hd, rot, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, reach)) continue;
    const cells = heldCells(world, b.id);
    if (cells === undefined) continue;
    if (sideOpen(nav, cells, bx0, bz0, bw, bh, false) && !sideOpen(nav, cells, bx0, bz0, bw, bh, true)) return 'Would shut in a building';
  }
  return '';
}

/**
 * True when one of a building's cells has an 8-neighbour that leads somewhere: outside the box, open
 * ground; inside it, an open cell of a part that reaches the box edge (`after`: once the new footprint stands).
 */
function sideOpen(nav: NavGrid, cells: Int32Array, bx0: number, bz0: number, bw: number, bh: number, after: boolean): boolean {
  for (let k = 0; k < cells.length; k++) {
    const c = cells[k]!;
    const cx = c % nav.cols;
    const cz = (c - cx) / nav.cols;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        const i = nx - bx0;
        const j = nz - bz0;
        if (i >= 0 && j >= 0 && i < bw && j < bh) {
          const s = j * bw + i;
          if (after ? sealWalk[s] === 1 && sealEdge[sealAfter[s]!] === 1 : sealWalk[s] !== 0 && sealEdgeBefore[sealBefore[s]!] === 1) return true;
        } else if (nav.inBounds(nx, nz) && nav.speed[nav.index(nx, nz)]! > 0) return true;
      }
    }
  }
  return false;
}

/**
 * True when box cell `from` reaches a box cell of part `target` (a root in sealParent) by open ground off the new
 * footprint within SEAL_SEARCH cells (a detour round the box).
 */
function joined(world: World, bx0: number, bz0: number, bw: number, bh: number, from: number, target: number): boolean {
  const nav = world.map.nav;
  const total = nav.cols * nav.rows;
  if (stamps === null || stampNav !== nav || stamps.length !== total) {
    stamps = new Uint32Array(total);
    stampNav = nav;
    stamp = 0;
  }
  if (++stamp === 0xffffffff) {
    stamps.fill(0);
    stamp = 1;
  }
  const st = stamps;
  const fi = from % bw;
  const start = nav.index(bx0 + fi, bz0 + (from - fi) / bw);
  let head = 0;
  let tail = 0;
  detour[tail++] = start;
  st[start] = stamp;
  while (head < tail) {
    const c = detour[head++]!;
    const cx = c % nav.cols;
    const cz = (c - cx) / nav.cols;
    for (let d = 0; d < 4; d++) {
      const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0);
      const nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
      if (!nav.inBounds(nx, nz)) continue;
      const k = nav.index(nx, nz);
      if (st[k] === stamp || nav.speed[k] === 0) continue;
      const i = nx - bx0;
      const j = nz - bz0;
      if (i >= 0 && j >= 0 && i < bw && j < bh) {
        const s = j * bw + i;
        if (sealWalk[s] !== 1) continue;
        if (find(sealAfter[s]!) === target) return true;
      }
      st[k] = stamp;
      if (tail >= SEAL_SEARCH) return false;
      if (tail >= detour.length) {
        const g = new Int32Array(detour.length * 2);
        g.set(detour);
        detour = g;
      }
      detour[tail++] = k;
    }
  }
  return false;
}

/** Why a nav cell is blocked, in a few words. */
export function blockedReason(map: MapData, cx: number, cz: number): string {
  const nav = map.nav;
  if (cx < NAV_BORDER || cz < NAV_BORDER || cx >= nav.cols - NAV_BORDER || cz >= nav.rows - NAV_BORDER) {
    return 'Too close to the map edge';
  }
  const cell = nav.cell;
  for (const t of map.trees) if (nav.cellX(t.x) === cx && nav.cellZ(t.z) === cz) return 'Trees in the way';
  const mx = (cx + 0.5) * cell;
  const mz = (cz + 0.5) * cell;
  for (const r of map.rocks) if (Math.hypot(r.x - mx, r.z - mz) <= r.radius + cell) return 'Rocks in the way';
  const x0 = cx * cell;
  const z0 = cz * cell;
  const low = Math.min(
    heightAt(map, x0, z0),
    heightAt(map, x0 + cell, z0),
    heightAt(map, x0, z0 + cell),
    heightAt(map, x0 + cell, z0 + cell),
  );
  if (low < map.waterLevel) return 'Too close to water';
  return 'Ground is too steep';
}

/**
 * A footprint against the other buildings (each by its own Building.w and Building.d): at least
 * BUILD_CLEARANCE apart (farms may touch farms). `ignore` skips one building id (or -1). `tight`
 * (play-test round 16): two solid buildings need only TIGHT_CLEARANCE (the lanes are sealProblem's).
 */
export function buildingProblem(
  world: World,
  type: BuildingTypeId,
  x: number,
  z: number,
  hw: number,
  hd: number,
  rot: number,
  ignore = -1,
  tight = false,
): string {
  const list = world.buildings;
  const solid = tight && BUILDINGS[type].solid;
  // Hold both the landing plots and the emergency return plots while the caravan travels.
  const carts = journeys.get(world);
  if (carts) for (const { b, target } of carts) {
    if (rectsOverlap(x,z,hw,hd,rot,b.x,b.z,b.w/2,b.d/2,b.rot,1) ||
        rectsOverlap(x,z,hw,hd,rot,target.x,target.z,b.w/2,b.d/2,b.rot,1)) return 'Reserved by a moving workshop';
  }
  for (const city of world.cities) {
    if (!city.migration) continue;
    for (const lot of city.migration.lots) {
      const b = lot.building;
      if (rectsOverlap(x,z,hw,hd,rot,b.x,b.z,b.w/2,b.d/2,b.rot,1) ||
          rectsOverlap(x,z,hw,hd,rot,lot.x,lot.z,b.w/2,b.d/2,b.rot,1)) return 'Reserved by a moving camp';
    }
  }
  for (let k = 0; k < list.length; k++) {
    const b = list[k]!;
    if (b.id === ignore) continue;
    const gap = type === 'farm' && b.type === 'farm' ? 0 : solid && BUILDINGS[b.type].solid ? TIGHT_CLEARANCE : BUILD_CLEARANCE;
    if (rectsOverlap(x, z, hw, hd, rot, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, gap)) {
      return 'Too close to another building';
    }
  }
  return '';
}

/** A footprint against the map's deposits, except `own` (a mine's deposit). */
export function depositProblem(
  map: MapData,
  x: number,
  z: number,
  hw: number,
  hd: number,
  rot: number,
  own: Deposit | null,
  clearance = DEPOSIT_CLEARANCE,
): string {
  const list = map.deposits;
  for (let k = 0; k < list.length; k++) {
    const d = list[k]!;
    if (d === own) continue;
    if (circleHitsRect(d.x, d.z, d.radius, x, z, hw, hd, rot, clearance)) return 'Too close to a deposit';
  }
  return '';
}

/**
 * A footprint against the map's rare resources (TECH 31): nothing may stand on a site, a circle of
 * RARE_RADIUS round it.
 */
export function rareProblem(map: MapData, x: number, z: number, hw: number, hd: number, rot: number): string {
  const list = map.rares;
  if (list === undefined) return '';
  for (let k = 0; k < list.length; k++) {
    const s = list[k]!;
    if (circleHitsRect(s.x, s.z, RARE_RADIUS, x, z, hw, hd, rot, 0)) return 'Too close to a rare resource';
  }
  return '';
}

/** Trees whose trunk stands within `radius` of (x, z). Stops counting at `enough`. */
export function treesNear(map: MapData, x: number, z: number, radius: number, enough = Infinity): number {
  const r2 = radius * radius;
  const trees = map.trees;
  let n = 0;
  for (let k = 0; k < trees.length; k++) {
    const t = trees[k]!;
    const dx = t.x - x;
    if (dx > radius || dx < -radius) continue;
    const dz = t.z - z;
    if (dx * dx + dz * dz <= r2 && ++n >= enough) return n;
  }
  return n;
}
