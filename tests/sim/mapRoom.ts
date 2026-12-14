// Room to build on a generated map (play-test round 16, "building cities in tight areas"): a fast stand-in
// for the cities module's ground rules (sim/cities/site.ts groundProblem) on the nav grid, and the audit
// numbers built on it: buildable share round each start, second and third city sites in founding reach
// (GDD 7.6), fairness between starts, crossing widths, lost land and small clutter. Used by
// mapsRoom.test.ts (its asserts, and the full audit table with MAP_AUDIT=1).

import { CITY_MIN_SPACING, FOUND_REACH, TERRITORY_RADIUS } from '../../src/data/buildings';
import { RARE_RADIUS } from '../../src/data/rares';
import { MAX_LOCAL_SLOPE, MAX_SLOPE, WATER_MARGIN } from '../../src/sim/cities/site';
import type { MapGenInfo } from '../../src/sim/map/generate';
import { heightAt, terrainAt } from '../../src/sim/map/heightfield';
import { riverPointAt } from '../../src/sim/map/river';
import { TerrainKind, type MapData } from '../../src/sim/map/types';

const OPEN = 255;
const SHALLOW = 128;
const TAN35 = Math.tan((35 * Math.PI) / 180);

/** Per nav cell: 1 where a footprint may not cover it, and the buildable masks (a footprint fits centred on the cell). */
export interface RoomGrid {
  cols: number;
  rows: number;
  cell: number;
  /** A 10 x 10 m solid building (with its walkable ring) fits centred here. */
  ok: Uint8Array;
  /** A 14 x 14 m farm field (open ground only) fits centred here. */
  farm: Uint8Array;
  /** A 12 x 12 m Town Hall fits centred here. */
  hall: Uint8Array;
  /** Row prefix sums of `ok` (cols + 1 per row), for disc counts. */
  okRows: Int32Array;
}

/** Mark the cells whose square comes within `r` of (x, z). */
function markCircle(map: MapData, out: Uint8Array, x: number, z: number, r: number): void {
  const nav = map.nav;
  const c = nav.cell;
  const x0 = Math.max(0, Math.floor((x - r) / c));
  const x1 = Math.min(nav.cols - 1, Math.floor((x + r) / c));
  const z0 = Math.max(0, Math.floor((z - r) / c));
  const z1 = Math.min(nav.rows - 1, Math.floor((z + r) / c));
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) {
      const dx = Math.max(0, Math.abs((cx + 0.5) * c - x) - c / 2);
      const dz = Math.max(0, Math.abs((cz + 0.5) * c - z) - c / 2);
      if (dx * dx + dz * dz < r * r) out[cz * nav.cols + cx] = 1;
    }
  }
}

/** The room grid of a map (its ground rules as in groundProblem, footprints axis aligned). */
export function roomGrid(map: MapData): RoomGrid {
  const nav = map.nav;
  const { cols, rows, cell } = nav;
  const n = cols * rows;
  const bad = new Uint8Array(n);
  const blocked = new Uint8Array(n);
  const notOpen = new Uint8Array(n);
  const hc = new Float32Array(n);
  const dry = map.waterLevel + WATER_MARGIN;
  const steep = MAX_LOCAL_SLOPE * cell;
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) {
      const i = cz * cols + cx;
      const x0 = cx * cell;
      const z0 = cz * cell;
      const a = heightAt(map, x0, z0);
      const b = heightAt(map, x0 + cell, z0);
      const c = heightAt(map, x0, z0 + cell);
      const d = heightAt(map, x0 + cell, z0 + cell);
      hc[i] = (a + b + c + d) / 4;
      const sp = nav.speed[i]!;
      if (sp === 0) blocked[i] = 1;
      if (sp !== OPEN) notOpen[i] = 1;
      if (sp === 0 || sp === SHALLOW || Math.min(a, b, c, d) < dry) bad[i] = 1;
      else if (Math.abs(a - b) > steep || Math.abs(c - d) > steep || Math.abs(a - c) > steep || Math.abs(b - d) > steep) bad[i] = 1;
    }
  }
  for (const t of map.trees) markCircle(map, bad, t.x, t.z, 1.5);
  for (const r of map.rocks) markCircle(map, bad, r.x, r.z, r.radius + 1);
  for (const d of map.deposits) markCircle(map, bad, d.x, d.z, d.radius + 1);
  for (const s of map.rares ?? []) markCircle(map, bad, s.x, s.z, RARE_RADIUS);

  const sum = (src: Uint8Array): Int32Array => {
    const w = cols + 1;
    const out = new Int32Array(w * (rows + 1));
    for (let cz = 0; cz < rows; cz++) {
      let run = 0;
      for (let cx = 0; cx < cols; cx++) {
        run += src[cz * cols + cx]!;
        out[(cz + 1) * w + cx + 1] = out[cz * w + cx + 1]! + run;
      }
    }
    return out;
  };
  const sBad = sum(bad);
  const sBlocked = sum(blocked);
  const sOpen = sum(notOpen);
  const w = cols + 1;
  const box = (s: Int32Array, cx: number, cz: number, h: number): number => {
    const x0 = cx - h;
    const z0 = cz - h;
    const x1 = cx + h + 1;
    const z1 = cz + h + 1;
    if (x0 < 0 || z0 < 0 || x1 > cols || z1 > rows) return 1;
    return s[z1 * w + x1]! - s[z0 * w + x1]! - s[z1 * w + x0]! + s[z0 * w + x0]!;
  };
  const range = (cx: number, cz: number, h: number): number => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let dz = -h; dz <= h; dz++) {
      for (let dx = -h; dx <= h; dx++) {
        const v = hc[(cz + dz) * cols + cx + dx]!;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    return hi - lo;
  };
  const ok = new Uint8Array(n);
  const farm = new Uint8Array(n);
  const hall = new Uint8Array(n);
  for (let cz = 4; cz < rows - 4; cz++) {
    for (let cx = 4; cx < cols - 4; cx++) {
      const i = cz * cols + cx;
      // 10 m: 5 x 5 cells, a ring of 1 cell; 12 m: 6 x 6 (taken as 7 x 7 centred), ring 1; 14 m farm: 7 x 7 open.
      if (box(sBad, cx, cz, 2) === 0 && box(sBlocked, cx, cz, 3) === 0 && range(cx, cz, 2) <= MAX_SLOPE * 2 * Math.hypot(5, 5)) {
        ok[i] = 1;
        if (box(sBad, cx, cz, 3) === 0 && box(sBlocked, cx, cz, 4) === 0 && range(cx, cz, 3) <= MAX_SLOPE * 2 * Math.hypot(6, 6)) hall[i] = 1;
      }
      if (box(sBad, cx, cz, 3) === 0 && box(sOpen, cx, cz, 3) === 0 && range(cx, cz, 3) <= MAX_SLOPE * 2 * Math.hypot(7, 7)) farm[i] = 1;
    }
  }
  return { cols, rows, cell, ok, farm, hall, okRows: rowSums(ok, cols, rows) };
}

function rowSums(src: Uint8Array, cols: number, rows: number): Int32Array {
  const out = new Int32Array((cols + 1) * rows);
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) out[cz * (cols + 1) + cx + 1] = out[cz * (cols + 1) + cx]! + src[cz * cols + cx]!;
  }
  return out;
}

/** Share of the disc of radius r round (x, z) (cells inside the map) where a 10 m building fits. */
export function roomShare(g: RoomGrid, x: number, z: number, r: number): number {
  const c = g.cell;
  let hit = 0;
  let all = 0;
  const z0 = Math.floor((z - r) / c);
  const z1 = Math.floor((z + r) / c);
  for (let cz = z0; cz <= z1; cz++) {
    const dz = (cz + 0.5) * c - z;
    if (dz * dz > r * r) continue;
    const half = Math.sqrt(r * r - dz * dz);
    let x0 = Math.ceil((x - half) / c - 0.5);
    let x1 = Math.floor((x + half) / c - 0.5);
    // Off-map cells count as no room.
    all += Math.max(0, x1 - x0 + 1);
    if (cz < 0 || cz >= g.rows) continue;
    x0 = Math.max(0, x0);
    x1 = Math.min(g.cols - 1, x1);
    if (x1 < x0) continue;
    hit += g.okRows[cz * (g.cols + 1) + x1 + 1]! - g.okRows[cz * (g.cols + 1) + x0]!;
  }
  return all > 0 ? hit / all : 0;
}

/** Share of the disc of radius r round (x, z) where a farm field fits. */
export function farmShare(g: RoomGrid, x: number, z: number, r: number): number {
  const c = g.cell;
  let hit = 0;
  let all = 0;
  for (let cz = Math.floor((z - r) / c); cz <= Math.floor((z + r) / c); cz++) {
    for (let cx = Math.floor((x - r) / c); cx <= Math.floor((x + r) / c); cx++) {
      if (Math.hypot((cx + 0.5) * c - x, (cz + 0.5) * c - z) > r) continue;
      all++;
      if (cx >= 0 && cz >= 0 && cx < g.cols && cz < g.rows && g.farm[cz * g.cols + cx] === 1) hit++;
    }
  }
  return all > 0 ? hit / all : 0;
}

/** A second or third city site is good when its Town Hall fits and this share of 60 m round it has room. */
export const SITE_ROOM = 0.5;
/** Reach of a city when the next one is founded: its border (capital: level 2, a new city: level 1) plus FOUND_REACH. */
const CAPITAL_REACH = TERRITORY_RADIUS[2]! + FOUND_REACH;
const CITY_REACH = TERRITORY_RADIUS[1]! + FOUND_REACH;

export interface CitySite {
  x: number;
  z: number;
  room: number;
}

/** Good city sites on an 8 m lattice (Town Hall fits, SITE_ROOM of 60 m round it). */
export function goodSites(map: MapData, g: RoomGrid): CitySite[] {
  const out: CitySite[] = [];
  for (let z = 40; z <= map.depth - 40; z += 8) {
    for (let x = 40; x <= map.width - 40; x += 8) {
      const cx = Math.floor(x / g.cell);
      const cz = Math.floor(z / g.cell);
      if (g.hall[cz * g.cols + cx] !== 1) continue;
      const room = roomShare(g, x, z, 60);
      if (room >= SITE_ROOM) out.push({ x, z, room });
    }
  }
  return out;
}

/**
 * How many more cities (up to 3) player p can found one after another on good sites: each in reach of
 * one of its cities (GDD 7.6: own land or FOUND_REACH past it), CITY_MIN_SPACING from every city and
 * start, on its own side (nearer its start than any other). A bounded search, roomiest first: the first
 * and second city among the EXP_TOP roomiest that fit, then any third.
 */
export function expansions(map: MapData, sites: readonly CitySite[], p: number): CitySite[] {
  const own = map.starts[p]!;
  const side = sites
    .filter((s) => {
      const d = Math.hypot(s.x - own.x, s.z - own.z);
      return map.starts.every((o, k) => k === p || Math.hypot(s.x - o.x, s.z - o.z) > d) && map.starts.every((o) => Math.hypot(s.x - o.x, s.z - o.z) >= CITY_MIN_SPACING);
    })
    .sort((a, b) => b.room - a.room);
  const near = (a: CitySite, b: CitySite, r: number): boolean => Math.hypot(a.x - b.x, a.z - b.z) <= r;
  const apart = (s: CitySite, chosen: readonly CitySite[]): boolean => chosen.every((c) => !near(c, s, CITY_MIN_SPACING - 1e-6));
  const reached = (s: CitySite, chosen: readonly CitySite[]): boolean =>
    Math.hypot(s.x - own.x, s.z - own.z) <= CAPITAL_REACH || chosen.some((c) => near(c, s, CITY_REACH));
  let best: CitySite[] = [];
  const firsts = side.filter((s) => reached(s, [])).slice(0, EXP_TOP);
  for (const a of firsts) {
    if (best.length < 1) best = [a];
    const seconds = side.filter((s) => apart(s, [a]) && reached(s, [a])).slice(0, EXP_TOP);
    for (const b of seconds) {
      if (best.length < 2) best = [a, b];
      const c = side.find((s) => apart(s, [a, b]) && reached(s, [a, b]));
      if (c !== undefined) return [a, b, c];
    }
  }
  return best;
}

/** Expansion search width: first and second cities tried among this many roomiest. */
const EXP_TOP = 40;

/** Walkable width (m) of every crossing: fords along their river, the island fords along the ring, passes at their narrowest. */
export function crossingWidths(map: MapData, info: MapGenInfo): { kind: string; width: number }[] {
  const nav = map.nav;
  const out: { kind: string; width: number }[] = [];
  for (const f of info.crossings) {
    const r = info.rivers[f.river]!;
    let w = 0;
    for (const sgn of [-1, 1]) {
      let t = 0;
      while (t < 80) {
        const p = riverPointAt(r, f.s + sgn * (t + 0.5));
        if (!nav.isWalkable(p.x, p.z)) break;
        t += 0.5;
      }
      w += t;
    }
    out.push({ kind: 'ford', width: w });
  }
  const isl = info.island;
  if (isl !== null) {
    const mid = (isl.radius + isl.outer) / 2;
    for (const f of isl.fords) {
      const a0 = Math.atan2(f.x - isl.x, f.z - isl.z);
      let w = 0;
      for (const sgn of [-1, 1]) {
        let t = 0;
        while (t < 80) {
          const a = a0 + (sgn * (t + 0.5)) / mid;
          if (!nav.isWalkable(isl.x + Math.sin(a) * mid, isl.z + Math.cos(a) * mid)) break;
          t += 0.5;
        }
        w += t;
      }
      out.push({ kind: 'islandFord', width: w });
    }
  }
  for (const p of info.passes) {
    const nx = -p.az;
    const nz = p.ax;
    let narrowest = Infinity;
    for (let t = -p.halfLength; t <= p.halfLength; t += 1) {
      const cx = p.x + p.ax * t;
      const cz = p.z + p.az * t;
      let w = 0;
      for (const sgn of [-1, 1]) {
        let l = 0;
        while (l < 60 && nav.isWalkable(cx + nx * (l + 0.5) * sgn, cz + nz * (l + 0.5) * sgn)) l += 0.5;
        w += l;
      }
      narrowest = Math.min(narrowest, w);
    }
    out.push({ kind: 'pass', width: narrowest });
  }
  const hub = info.hub;
  if (hub !== null) {
    for (const r of hub.ramps) {
      // Across the ramp halfway up.
      const along = Math.hypot(r.x - hub.x, r.z - hub.z);
      const cx = hub.x + r.ax * (hub.radius + (along - hub.radius) * 0.5);
      const cz = hub.z + r.az * (hub.radius + (along - hub.radius) * 0.5);
      let w = 0;
      for (const sgn of [-1, 1]) {
        let l = 0;
        while (l < 60 && nav.isWalkable(cx - r.az * (l + 0.5) * sgn, cz + r.ax * (l + 0.5) * sgn)) l += 0.5;
        w += l;
      }
      out.push({ kind: 'ramp', width: w });
    }
  }
  const basin = info.basin;
  if (basin !== null) {
    const rr = basin.radius - 2;
    for (const a0 of basin.entrances) {
      let w = 0;
      for (const sgn of [-1, 1]) {
        let t = 0;
        while (t < 80) {
          const a = a0 + (sgn * (t + 0.5)) / rr;
          const x = basin.x + Math.sin(a) * rr;
          const z = basin.z + Math.cos(a) * rr;
          if (!nav.isWalkable(x, z) || terrainAt(map, x, z) === TerrainKind.Cliff) break;
          t += 0.5;
        }
        w += t;
      }
      out.push({ kind: 'entrance', width: w });
    }
  }
  return out;
}

/**
 * Lost land (m2): dry gentle cells no unit can reach (pruned pockets, or walled in), not counting the
 * map border, trunks and rocks.
 */
export function lostLand(map: MapData): number {
  const nav = map.nav;
  const c = nav.cell;
  const solid = new Uint8Array(nav.cols * nav.rows);
  for (const t of map.trees) solid[nav.index(nav.cellX(t.x), nav.cellZ(t.z))] = 1;
  for (const r of map.rocks) markCircle(map, solid, r.x, r.z, r.radius);
  let lost = 0;
  for (let cz = 3; cz < nav.rows - 3; cz++) {
    for (let cx = 3; cx < nav.cols - 3; cx++) {
      const i = cz * nav.cols + cx;
      if (nav.speed[i] !== 0 || solid[i] === 1) continue;
      const x0 = cx * c;
      const z0 = cz * c;
      const a = heightAt(map, x0, z0);
      const b = heightAt(map, x0 + c, z0);
      const d = heightAt(map, x0, z0 + c);
      if (Math.min(a, b, d, heightAt(map, x0 + c, z0 + c)) < map.waterLevel) continue;
      if (terrainAt(map, x0 + c / 2, z0 + c / 2) === TerrainKind.Cliff) continue;
      if (Math.hypot((b - a) / c, (d - a) / c) > TAN35) continue;
      lost += c * c;
    }
  }
  return lost;
}

/** Small clutter round a start (within r): scattered rocks, tiny tree clumps (under 5 trees), cliff cells. */
export function clutter(map: MapData, x: number, z: number, r: number): { rocks: number; clumps: number; cliff: number } {
  const rocks = map.rocks.filter((k) => Math.hypot(k.x - x, k.z - z) < r).length;
  const trees = map.trees.filter((t) => Math.hypot(t.x - x, t.z - z) < r);
  const seen = new Uint8Array(trees.length);
  let clumps = 0;
  for (let i = 0; i < trees.length; i++) {
    if (seen[i] === 1) continue;
    seen[i] = 1;
    const stack = [i];
    let size = 0;
    while (stack.length > 0) {
      const k = stack.pop()!;
      size++;
      for (let j = 0; j < trees.length; j++) {
        if (seen[j] === 1) continue;
        if (Math.hypot(trees[j]!.x - trees[k]!.x, trees[j]!.z - trees[k]!.z) < 7) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (size < 5) clumps++;
  }
  let cliff = 0;
  for (let dz = -r; dz <= r; dz += 4) {
    for (let dx = -r; dx <= r; dx += 4) {
      if (dx * dx + dz * dz > r * r) continue;
      const px = x + dx;
      const pz = z + dz;
      if (px < 0 || pz < 0 || px > map.width || pz > map.depth) continue;
      if (terrainAt(map, px, pz) === TerrainKind.Cliff) cliff++;
    }
  }
  return { rocks, clumps, cliff };
}

/** Bodies of standing water (nav cells under the water) smaller than `area` m2. */
export function tinyPonds(map: MapData, area: number): number {
  const nav = map.nav;
  const c = nav.cell;
  const wet = (cx: number, cz: number): boolean => heightAt(map, (cx + 0.5) * c, (cz + 0.5) * c) < map.waterLevel;
  const seen = new Uint8Array(nav.cols * nav.rows);
  let n = 0;
  for (let i = 0; i < seen.length; i++) {
    const cx0 = i % nav.cols;
    const cz0 = Math.floor(i / nav.cols);
    if (seen[i] === 1 || !wet(cx0, cz0)) continue;
    seen[i] = 1;
    const stack = [i];
    let size = 0;
    while (stack.length > 0) {
      const k = stack.pop()!;
      size++;
      const cx = k % nav.cols;
      const cz = Math.floor(k / nav.cols);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= nav.cols || nz >= nav.rows) continue;
        const j = nz * nav.cols + nx;
        if (seen[j] === 1 || !wet(nx, nz)) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    if (size * c * c < area) n++;
  }
  return n;
}

/** Wood near a start: trees within r. */
export const woodNear = (map: MapData, x: number, z: number, r: number): number => map.trees.filter((t) => Math.hypot(t.x - x, t.z - z) < r).length;

/** Distance from (x, z) to the nearest deposit of `kind` farther than `beyond` m (the start's own lie inside 55 m). */
export function depositDist(map: MapData, x: number, z: number, kind: string, beyond: number): number {
  let best = Infinity;
  for (const d of map.deposits) {
    if (d.kind !== kind) continue;
    const dist = Math.hypot(d.x - x, d.z - z);
    if (dist > beyond) best = Math.min(best, dist);
  }
  return best;
}
