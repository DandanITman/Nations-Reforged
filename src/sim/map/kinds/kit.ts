// Start kits (docs/TECH.md section 26.5, a hard rule from the user): every start gets a forest 45 to
// 65 m out, inside the capital's level 1 territory, around a clearing where a woodcutter camp fits
// from the first minute; a stone and a metal deposit 35 to 55 m out; and on dome starts a pond for
// the Cataract fort. One local layout is chosen for all starts (mirrored where the layout mirrors),
// so every player gets the same kit.

import { TERRITORY_RADIUS } from '../../../data/buildings';
import { TAN28, TWO_PI, WATER_LEVEL } from '../constants';
import { heightAt } from '../heightfield';
import { riverEdgeDist } from '../river';
import type { MapData, TreeInstance } from '../types';
import { maxSlopeAround } from '../slopes';
import { insideMap, NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, type Circle, type Gen, type Pt } from './gen';
import { polar, toLocal, toWorld, type StartFrame } from './layout';
import { inWall } from './shape';

/** The woodcutter clearing lies this far from the start centre (m); trees ring it from CLEAR to REACH m. */
export const WOOD_DIST = 56;
const WOOD_CLEAR = 9.2;
const WOOD_REACH = 23.5;
/** Start forest trees lie this far from the start centre (m): the 45 to 65 m band of the rule. */
export const FOREST_MIN = 46.5;
export const FOREST_MAX = 63.5;
/** Start deposits: distance from the start centre and radius (m). */
const STONE_DIST = 42;
const METAL_DIST = 44;
const DEPOSIT_R = 5.6;
/** Pond beside a dome start: distances tried and radius (m). The Cataract fort wants water within 110 m. */
const POND_DISTS = [86, 78, 94];
const POND_R = 15;
/** The woodcutter's trees within this radius must number at least this many (WOOD_TREES is 8). */
export const WOOD_CHECK_RADIUS = 25;
export const WOOD_MIN_TREES = 12;

const DEG = Math.PI / 180;

/**
 * Distance from (x, z) to the nearest planned hard feature (water, ranges, island, basin rim, pads, peaks,
 * mesas, the planned city sites' flat cores; `cities` false leaves those out).
 */
export function featureClearance(g: Gen, x: number, z: number, cities = true): number {
  let best = Infinity;
  for (const r of g.rivers) best = Math.min(best, riverEdgeDist(r.info, x, z));
  for (const a of g.arms) best = Math.min(best, riverEdgeDist(a.info, x, z));
  for (const p of g.passes) best = Math.min(best, Math.hypot(p.x - x, p.z - z) - p.reach);
  if (g.island !== null) best = Math.min(best, Math.hypot(g.island.x - x, g.island.z - z) - g.island.outer);
  if (g.hub !== null) best = Math.min(best, Math.hypot(g.hub.x - x, g.hub.z - z) - g.hub.radius - g.hub.ring - 12);
  if (g.basin !== null) best = Math.min(best, Math.hypot(g.basin.x - x, g.basin.z - z) - g.basin.radius - 6);
  for (const p of g.pads) best = Math.min(best, Math.hypot(p.x - x, p.z - z) - p.r - p.blend);
  for (const p of g.peaks) best = Math.min(best, Math.hypot(p.x - x, p.z - z) - p.radius);
  for (const s of g.sites) best = Math.min(best, Math.hypot(s.site.x - x, s.site.z - z) - s.radius);
  for (const p of g.ponds) best = Math.min(best, Math.hypot(p.x - x, p.z - z) - p.r);
  for (const o of g.obstacles) best = Math.min(best, Math.hypot(o.x - x, o.z - z) - o.r);
  if (cities) for (const c of g.cities) best = Math.min(best, Math.hypot(c.x - x, c.z - z) - c.r);
  return best;
}

/** A kit element in start-local terms: angle from the facing and distance from the start centre. */
interface Element {
  ang: number;
  dist: number;
}

/**
 * Which of `angles` fit every start: inside the map with `edge` m to spare, `room` m from features and
 * `cityRoom` m from the planned city sites' cores (a kit sits in the start's own land, short of them).
 */
function fitting(g: Gen, angles: number[], dist: number, edge: number, room: number, wallRoom: number, cityRoom: number): Element[] {
  const out: Element[] = [];
  const p: Pt = { x: 0, z: 0 };
  const cityClear = (x: number, z: number): number => Math.min(Infinity, ...g.cities.map((c) => Math.hypot(c.x - x, c.z - z) - c.r));
  for (const a of angles) {
    const lp = polar(a, dist);
    let ok = true;
    for (const f of g.frames) {
      toWorld(f, lp.x, lp.z, p);
      if (!insideMap(g, p.x, p.z, edge) || featureClearance(g, p.x, p.z, false) < room || cityClear(p.x, p.z) < cityRoom || inWall(g, f, p.x, p.z, wallRoom)) {
        ok = false;
        break;
      }
    }
    if (ok) out.push({ ang: a, dist });
  }
  return out;
}

const gap = (a: Element, b: Element): number => {
  const pa = polar(a.ang, a.dist);
  const pb = polar(b.ang, b.dist);
  return Math.hypot(pa.x - pb.x, pa.z - pb.z);
};

/**
 * Choose the shared kit layout and fill g.starts (and g.ponds for dome starts). Returns '' when one
 * fits every start, else why not (the attempt is re-rolled); with `force` it then takes the first
 * candidates anyway.
 */
export function planKits(g: Gen, force = false): string {
  const side = g.rng.chance(0.5) ? 1 : -1;
  const list = (degs: number[], sign: number): number[] => degs.map((d) => sign * d * DEG);
  const woodDegs = [62, 72, 52, 82, 92, 44, 102, 112, 122];
  const woodAngles = [...list(woodDegs, side), ...list(woodDegs, -side)];
  const stoneAngles = [...list([78, 64, 92, 106, 50, 120], -side), ...list([78, 64, 92, 106, 50, 120], side)];
  const metalAngles = [...list([136, 150, 122, 164], side), ...list([136, 150, 122, 164], -side), Math.PI];
  const pondDegs = [162, 144, 126, 108, 92];
  const pondAngles = [Math.PI, ...list(pondDegs, side), ...list(pondDegs, -side)];

  // The forest must stay in front of a back wall; deposits too.
  const woods = fitting(g, woodAngles, WOOD_DIST, WOOD_REACH + 12, WOOD_REACH + 14, WOOD_REACH + 6, -Infinity);
  const stones = fitting(g, stoneAngles, STONE_DIST, DEPOSIT_R + 16, DEPOSIT_R + 26, DEPOSIT_R + 8, DEPOSIT_R + 8);
  const metals = fitting(g, metalAngles, METAL_DIST, DEPOSIT_R + 16, DEPOSIT_R + 26, DEPOSIT_R + 8, DEPOSIT_R + 8);
  const ponds: Element[] = [];
  if (g.profile === 'dome') for (const dist of POND_DISTS) ponds.push(...fitting(g, pondAngles, dist, POND_R + 14, POND_R + 26, 0, POND_R + 8));

  for (const w of woods) {
    for (const s of stones) {
      if (gap(w, s) < WOOD_REACH + DEPOSIT_R + 10) continue;
      for (const m of metals) {
        if (gap(w, m) < WOOD_REACH + DEPOSIT_R + 10 || gap(s, m) < DEPOSIT_R * 2 + 16) continue;
        let pond: Element | null = null;
        if (g.profile === 'dome') {
          for (const p of ponds) {
            if (gap(p, w) < WOOD_REACH + POND_R + 8) continue;
            if (gap(p, s) < POND_R + DEPOSIT_R + 14 || gap(p, m) < POND_R + DEPOSIT_R + 14) continue;
            pond = p;
            break;
          }
          if (pond === null) continue;
        }
        fillStarts(g, w, s, m, pond);
        return '';
      }
    }
  }
  if (force) {
    const first = (angles: number[], dist: number): Element => ({ ang: angles[0]!, dist });
    const pond = g.profile === 'dome' ? (ponds[0] ?? first(pondAngles, POND_DISTS[0]!)) : null;
    fillStarts(g, woods[0] ?? first(woodAngles, WOOD_DIST), stones[0] ?? first(stoneAngles, STONE_DIST), metals[0] ?? first(metalAngles, METAL_DIST), pond);
  }
  return `no kit fits (forest ${woods.length}, stone ${stones.length}, metal ${metals.length}, pond ${ponds.length})`;
}

function fillStarts(g: Gen, w: Element, s: Element, m: Element, pond: Element | null): void {
  g.starts = g.frames.map((f) => {
    const at = (e: Element): Pt => {
      const lp = polar(e.ang, e.dist);
      return toWorld(f, lp.x, lp.z, { x: 0, z: 0 });
    };
    const wood = at(w);
    const st = at(s);
    const me = at(m);
    let pc: Circle | null = null;
    if (pond !== null) {
      const pp = at(pond);
      pc = { x: pp.x, z: pp.z, r: POND_R };
      g.ponds.push(pc);
    }
    return { frame: f, wood, stone: { x: st.x, z: st.z, r: DEPOSIT_R }, metal: { x: me.x, z: me.z, r: DEPOSIT_R }, pond: pc };
  });
  // Keep the start cores clear: no stray trees, rocks or sites; deposits and the clearing too.
  for (const st of g.starts) {
    reserveCircle(g, st.frame.x, st.frame.z, 72, NO_TREES);
    reserveCircle(g, st.frame.x, st.frame.z, 80, NO_ROCKS);
    reserveCircle(g, st.frame.x, st.frame.z, 96, NO_SITES);
    for (const d of [st.stone, st.metal]) reserveCircle(g, d.x, d.z, d.r + 8, NO_TREES | NO_ROCKS);
  }
}

/** Local offsets of the start forest trees (shared by every start): a jittered grid around the clearing. */
function forestOffsets(g: Gen, wood: Pt): Pt[] {
  const out: Pt[] = [];
  const step = 4.4;
  const n = Math.ceil(WOOD_REACH / step);
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const x = wood.x + i * step + g.rng.range(-1.2, 1.2);
      const z = wood.z + j * step + g.rng.range(-1.2, 1.2);
      const dw = Math.hypot(x - wood.x, z - wood.z);
      const ds = Math.hypot(x, z);
      if (dw < WOOD_CLEAR || dw > WOOD_REACH || ds < FOREST_MIN || ds > FOREST_MAX) continue;
      out.push({ x, z });
    }
  }
  return out;
}

/**
 * Plant every start forest. `trunk` is the shared trunk-cell mask (no trunk in another's 8 neighbours,
 * so a forest never walls off a path).
 */
export function plantStartForests(g: Gen, map: MapData, slope: Float32Array, trunk: Uint8Array): TreeInstance[] {
  const trees: TreeInstance[] = [];
  if (g.starts.length === 0) return trees;
  // The clearing in start 0's local frame (every start shares it).
  const s0 = g.starts[0]!;
  const offsets = forestOffsets(g, toLocal(s0.frame, s0.wood.x, s0.wood.z, { x: 0, z: 0 }));
  const nav = map.nav;
  const p: Pt = { x: 0, z: 0 };
  for (const st of g.starts) {
    const f: StartFrame = st.frame;
    for (const o of offsets) {
      toWorld(f, o.x, o.z, p);
      if (!insideMap(g, p.x, p.z, 10)) continue;
      if (heightAt(map, p.x, p.z) < WATER_LEVEL + 0.8 || maxSlopeAround(map, slope, p.x, p.z) > TAN28) continue;
      if (Math.hypot(p.x - st.stone.x, p.z - st.stone.z) < st.stone.r + 6) continue;
      if (Math.hypot(p.x - st.metal.x, p.z - st.metal.z) < st.metal.r + 6) continue;
      if (st.pond !== null && Math.hypot(p.x - st.pond.x, p.z - st.pond.z) < st.pond.r + 6) continue;
      if (inWall(g, f, p.x, p.z, 4)) continue;
      if (!isolatedTrunk(nav, trunk, p.x, p.z)) continue;
      trees.push({ x: p.x, z: p.z, scale: g.rng.range(0.8, 1.4), kind: g.rng.chance(0.5) ? 0 : 1, rot: g.rng.range(0, TWO_PI) });
    }
  }
  return trees;
}

/** Claim the trunk cell of (x, z) when none of its 8 neighbours holds a trunk. */
export function isolatedTrunk(nav: MapData['nav'], trunk: Uint8Array, x: number, z: number): boolean {
  const cx = nav.cellX(x);
  const cz = nav.cellZ(z);
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (nav.inBounds(cx + dx, cz + dz) && trunk[nav.index(cx + dx, cz + dz)] === 1) return false;
    }
  }
  if (!nav.inBounds(cx, cz)) return false;
  trunk[nav.index(cx, cz)] = 1;
  return true;
}

/**
 * After the nav grid: does every start keep its kit? The clearing has WOOD_MIN_TREES trees within
 * WOOD_CHECK_RADIUS, no trunk inside the clearing, walkable gentle ground for the camp and its ring,
 * and lies inside the level 1 territory; the core around the Town Hall is open. '' when it does,
 * else what failed (debug).
 */
export function kitProblem(g: Gen, map: MapData): string {
  const nav = map.nav;
  for (let k = 0; k < g.starts.length; k++) {
    const st = g.starts[k]!;
    const w = st.wood;
    if (Math.hypot(w.x - st.frame.x, w.z - st.frame.z) + 6 > TERRITORY_RADIUS[1]!) return `start ${k} clearing outside territory`;
    let near = 0;
    for (const t of map.trees) {
      const d = Math.hypot(t.x - w.x, t.z - w.z);
      if (d < WOOD_CLEAR - 0.6) return `start ${k} trunk in clearing`;
      if (d <= WOOD_CHECK_RADIUS - 0.5) near++;
    }
    if (near < WOOD_MIN_TREES) return `start ${k} ${near} trees`;
    let lo = Infinity;
    let hi = -Infinity;
    for (let dz = -7; dz <= 7; dz += 1) {
      for (let dx = -7; dx <= 7; dx += 1) {
        if (dx * dx + dz * dz > 49) continue;
        if (!nav.isWalkable(w.x + dx, w.z + dz)) return `start ${k} clearing blocked`;
        if (Math.abs(dx) <= 4 && Math.abs(dz) <= 4) {
          const h = heightAt(map, w.x + dx, w.z + dz);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      }
    }
    if (hi - lo > 2) return `start ${k} clearing steep ${(hi - lo).toFixed(1)}`;
    // The core around the Town Hall stays open and walkable.
    let total = 0;
    let walk = 0;
    for (let dz = -40; dz <= 40; dz += 4) {
      for (let dx = -40; dx <= 40; dx += 4) {
        if (dx * dx + dz * dz > 1600) continue;
        total++;
        if (nav.isWalkable(st.frame.x + dx, st.frame.z + dz)) walk++;
      }
    }
    if (walk < total * 0.98) return `start ${k} core blocked`;
  }
  return '';
}
