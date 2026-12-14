// The 8 map kinds (docs/TECH.md sections 26.5 and 30, GDD 16; the 3 open maps of play-test round 8, the Desert of round 14): every kind for 2, 3 and 4
// players on every map size. Determinism, connected starts, start kits, sites, fords, passes, the flood
// zone, the main gold mine on every map (more in mapsGold.test.ts).

import { describe, expect, it } from 'vitest';
import { MAP_KINDS, MAP_SIDE, type MapKind, type MapSize } from '../../src/data/maps';
import { RELICS_PER_SIZE } from '../../src/data/relics';
import { generateMap, generateMapWithInfo, type MapGenInfo, SHALLOW_MAX } from '../../src/sim/map/generate';
import { heightAt, terrainAt } from '../../src/sim/map/heightfield';
import { TerrainKind, type MapData, type MapSite } from '../../src/sim/map/types';
import { buildNavGrid } from '../../src/sim/nav/buildNav';
import { floodFill } from '../../src/sim/nav/connectivity';

const SIZES: MapSize[] = ['small', 'normal', 'large'];
const PLAYERS = [2, 3, 4];
const SEEDS = [1, 2];
const SLOW = 180_000;

type Gen = { map: MapData; info: MapGenInfo };
const gen = (kind: MapKind, players: number, size: MapSize, seed: number): Gen =>
  generateMapWithInfo(seed, { width: MAP_SIDE[size], depth: MAP_SIDE[size], kind, players });

/** Every combination of a kind, generated once. */
function* combos(kind: MapKind): Generator<{ players: number; size: MapSize; seed: number; g: Gen; label: string }> {
  for (const players of PLAYERS) {
    for (const size of SIZES) {
      for (const seed of SEEDS) {
        yield { players, size, seed, g: gen(kind, players, size, seed), label: `${kind} ${players}p ${size} seed ${seed}` };
      }
    }
  }
}

const count = (sites: MapSite[], kind: MapSite['kind']): number => sites.filter((s) => s.kind === kind).length;
const nearest = (map: MapData, x: number, z: number): number => Math.min(...map.starts.map((s) => Math.hypot(s.x - x, s.z - z)));

/** Flood from start 0: the mark grid and how many cells it reached. */
function reach(map: MapData): { mark: Uint8Array; reached: number } {
  const nav = map.nav;
  const mark = new Uint8Array(nav.cols * nav.rows);
  const s = map.starts[0]!;
  return { mark, reached: floodFill(nav, nav.cellX(s.x), nav.cellZ(s.z), mark) };
}
const marked = (map: MapData, mark: Uint8Array, x: number, z: number): boolean =>
  mark[map.nav.index(map.nav.cellX(x), map.nav.cellZ(z))] === 1;

/** Checks every map kind shares. */
function checkCommon(map: MapData, info: MapGenInfo, kind: MapKind, players: number, size: MapSize, label: string): void {
  expect(map.kind, label).toBe(kind);
  expect(map.width, label).toBe(MAP_SIDE[size]);
  expect(map.starts, label).toHaveLength(players);
  expect(map.bridges, label).toHaveLength(0);
  expect(info.attempt, label).toBeLessThan(4);

  // Starts: well spaced, inside the map, connected; no unreachable walkable pockets.
  for (const a of map.starts) {
    expect(a.x > 70 && a.z > 70 && a.x < map.width - 70 && a.z < map.depth - 70, label).toBe(true);
    for (const b of map.starts) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z), label).toBeGreaterThan(250);
  }
  const { mark, reached } = reach(map);
  let walkable = 0;
  for (const s of map.nav.speed) if (s > 0) walkable++;
  expect(reached, label).toBe(walkable);
  for (const s of map.starts) expect(marked(map, mark, s.x, s.z), label).toBe(true);
  const a = map.starts[0]!;
  for (const b of map.starts.slice(1)) {
    const path = map.nav.findPath(a, b)!;
    expect(path, label).not.toBeNull();
    const end = path[path.length - 1]!;
    expect(Math.hypot(end.x - b.x, end.z - b.z), label).toBeLessThan(1e-6);
  }

  // Start cores: dry, walkable, open; kits planned in the rule's bands.
  map.starts.forEach((st, i) => {
    let total = 0;
    let walk = 0;
    for (let dz = -40; dz <= 40; dz += 2) {
      for (let dx = -40; dx <= 40; dx += 2) {
        if (dx * dx + dz * dz > 1600) continue;
        total++;
        const k = terrainAt(map, st.x + dx, st.z + dz);
        expect(k === TerrainKind.Deep || k === TerrainKind.Shallow || k === TerrainKind.Cliff, label).toBe(false);
        if (map.nav.isWalkable(st.x + dx, st.z + dz)) walk++;
      }
    }
    expect(walk / total, label).toBeGreaterThan(0.98);
    for (const t of map.trees) expect(Math.hypot(t.x - st.x, t.z - st.z), label).toBeGreaterThan(44);
    for (const r of map.rocks) expect(Math.hypot(r.x - st.x, r.z - st.z) - r.radius, label).toBeGreaterThan(44);
    const kit = info.starts[i]!;
    expect(Math.hypot(kit.x - st.x, kit.z - st.z), label).toBeLessThan(1e-6);
    const wd = Math.hypot(kit.woodcutter.x - st.x, kit.woodcutter.z - st.z);
    expect(wd, label).toBeGreaterThan(45);
    expect(wd, label).toBeLessThan(62);
    // The forest: at least 8 trees 45 to 65 m out within 25 m of the woodcutter spot.
    const forest = map.trees.filter((t) => {
      const d = Math.hypot(t.x - st.x, t.z - st.z);
      return d >= 45 && d <= 65 && Math.hypot(t.x - kit.woodcutter.x, t.z - kit.woodcutter.z) <= 25;
    });
    expect(forest.length, label).toBeGreaterThanOrEqual(8);
    for (const want of ['stone', 'metal'] as const) {
      const ok = map.deposits.some((d) => d.kind === want && Math.hypot(d.x - st.x, d.z - st.z) >= 35 && Math.hypot(d.x - st.x, d.z - st.z) <= 55);
      expect(ok, `${label} start ${i} ${want}`).toBe(true);
    }
  });

  // Deposits: ids in order, no oil (the game ends before oil), one gold deposit under the main gold mine.
  map.deposits.forEach((d, i) => expect(d.id).toBe(i));
  expect(map.deposits.some((d) => d.kind === 'oil'), label).toBe(false);
  const gold = map.deposits.filter((d) => d.kind === 'gold');
  expect(gold, label).toHaveLength(1);
  expect(count(map.sites, 'goldMine'), label).toBe(1);
  const gm = map.sites.find((s) => s.kind === 'goldMine')!;
  expect(Math.hypot(gold[0]!.x - gm.x, gold[0]!.z - gm.z), label).toBeLessThan(1);
  for (const d of map.deposits) {
    expect(map.nav.isWalkable(d.x, d.z), label).toBe(true);
    expect(marked(map, mark, d.x, d.z), label).toBe(true);
  }

  // Regions: named, spread, the first ones on the starts.
  expect(map.regions.length, label).toBeGreaterThanOrEqual(8);
  expect(map.regions.length, label).toBeLessThanOrEqual(12);
  map.starts.forEach((s, i) => expect(map.regions[i], label).toMatchObject({ x: s.x, z: s.z }));
  expect(new Set(map.regions.map((r) => r.name)).size, label).toBe(map.regions.length);
  for (const r of map.regions) for (const o of map.regions) if (o !== r) expect(Math.hypot(o.x - r.x, o.z - r.z), label).toBeGreaterThan(70);

  // Sites: on walkable reachable ground (the dam spans its river), away from the starts.
  expect(count(map.sites, 'relicSite'), label).toBe(RELICS_PER_SIZE[size]);
  for (const s of map.sites) {
    const l = `${label} ${s.kind} at ${s.x.toFixed(0)},${s.z.toFixed(0)}`;
    expect(s.x > 20 && s.z > 20 && s.x < map.width - 20 && s.z < map.depth - 20, l).toBe(true);
    expect(nearest(map, s.x, s.z), l).toBeGreaterThan(s.kind === 'cityState' ? 140 : 90);
    if (s.kind === 'dam') continue;
    expect(marked(map, mark, s.x, s.z), l).toBe(true);
    for (let dz = -3; dz <= 3; dz += 1.5) for (let dx = -3; dx <= 3; dx += 1.5) expect(map.nav.isWalkable(s.x + dx, s.z + dz), l).toBe(true);
    for (const t of map.trees) expect(Math.hypot(t.x - s.x, t.z - s.z), l).toBeGreaterThan(4);
    for (const o of map.sites) if (o !== s) expect(Math.hypot(o.x - s.x, o.z - s.z), `${l} to ${o.kind}`).toBeGreaterThan(20);
    expect(heightAt(map, s.x, s.z), l).toBeGreaterThan(map.waterLevel + 0.5);
  }

  // Fords: shallow and walkable at half speed.
  for (const f of info.crossings) {
    expect(f.kind, label).toBe('ford');
    expect(map.nav.speed[map.nav.index(map.nav.cellX(f.x), map.nav.cellZ(f.z))], label).toBe(128);
    expect(terrainAt(map, f.x, f.z), label).toBe(TerrainKind.Shallow);
  }
}

/** The river channel is deep (blocked) away from the fords and the island. */
function checkRiversBlock(map: MapData, info: MapGenInfo, label: string): void {
  let checked = 0;
  info.rivers.forEach((r, k) => {
    for (let i = 0; i < r.xs.length; i += 3) {
      const x = r.xs[i]!;
      const z = r.zs[i]!;
      if (x < 30 || z < 30 || x > map.width - 30 || z > map.depth - 30) continue;
      if (info.crossings.some((c) => c.river === k && Math.abs(c.s - r.s[i]!) < c.halfLength + 14)) continue;
      if (info.island !== null && Math.hypot(x - info.island.x, z - info.island.z) < info.island.outer + 14) continue;
      expect(map.nav.isWalkable(x, z), `${label} river ${k} at ${x.toFixed(0)},${z.toFixed(0)}`).toBe(false);
      expect(map.waterLevel - heightAt(map, x, z), label).toBeGreaterThan(SHALLOW_MAX);
      checked++;
    }
  });
  expect(checked, label).toBeGreaterThan(10);
}

/** Height of (x, z) above the mean ground on a ring around it. */
function rise(map: MapData, x: number, z: number, r: number): number {
  let sum = 0;
  for (let k = 0; k < 16; k++) sum += heightAt(map, x + Math.sin((k / 16) * Math.PI * 2) * r, z + Math.cos((k / 16) * Math.PI * 2) * r);
  return heightAt(map, x, z) - sum / 16;
}

/** How far the highest ground within r of (x, z) stands above (x, z): about 0 on a summit. */
function above(map: MapData, x: number, z: number, r: number): number {
  let top = -Infinity;
  for (let d = 4; d <= r; d += 2) {
    for (let k = 0; k < 24; k++) top = Math.max(top, heightAt(map, x + Math.sin((k / 24) * Math.PI * 2) * d, z + Math.cos((k / 24) * Math.PI * 2) * d));
  }
  return top - heightAt(map, x, z);
}

/** Signal towers stand on the summits of real hills. */
function checkTowers(map: MapData, label: string): void {
  for (const s of map.sites.filter((t) => t.kind === 'signalTower')) {
    expect(rise(map, s.x, s.z, 30), label).toBeGreaterThan(3);
    expect(above(map, s.x, s.z, 24), label).toBeLessThan(0.3);
  }
}

/** Length of a path from `from` (m). */
function pathLength(from: { x: number; z: number }, path: readonly { x: number; z: number }[]): number {
  let len = 0;
  let prev = from;
  for (const q of path) {
    len += Math.hypot(q.x - prev.x, q.z - prev.z);
    prev = q;
  }
  return len;
}

/** The point `at` (0 to 1) of the way along a path from `from`. */
function pointAlong(from: { x: number; z: number }, path: readonly { x: number; z: number }[], at: number): { x: number; z: number } {
  let left = pathLength(from, path) * at;
  let prev = from;
  for (const q of path) {
    const l = Math.hypot(q.x - prev.x, q.z - prev.z);
    if (l >= left) return { x: prev.x + ((q.x - prev.x) * left) / l, z: prev.z + ((q.z - prev.z) * left) / l };
    left -= l;
    prev = q;
  }
  return prev;
}

/**
 * The open maps (play-test round 8) have no hard chokepoints: between any two starts the march is
 * nearly straight, and shutting a 50 m wide disc on it (a third, half and two thirds of the way)
 * costs only a short way round.
 */
function checkOpen(map: MapData, info: MapGenInfo, label: string): void {
  const nav = map.nav;
  const gm = map.sites.find((s) => s.kind === 'goldMine')!;
  expect(Math.hypot(gm.x - map.width / 2, gm.z - map.depth / 2), label).toBeLessThan(1);
  expect(info.passes, label).toHaveLength(0);
  expect(info.island, label).toBeNull();
  expect(info.hub, label).toBeNull();
  expect(info.basin, label).toBeNull();
  const saved = new Uint8Array(nav.speed);
  for (let i = 0; i < map.starts.length; i++) {
    for (let j = i + 1; j < map.starts.length; j++) {
      const a = map.starts[i]!;
      const b = map.starts[j]!;
      const l = `${label} start ${i} to ${j}`;
      const path = nav.findPath(a, b);
      expect(path, l).not.toBeNull();
      const len = pathLength(a, path!);
      expect(len / Math.hypot(b.x - a.x, b.z - a.z), l).toBeLessThan(1.15);
      for (const at of [1 / 3, 1 / 2, 2 / 3]) {
        const c = pointAlong(a, path!, at);
        for (let cz = nav.cellZ(c.z - 25); cz <= nav.cellZ(c.z + 25); cz++) {
          for (let cx = nav.cellX(c.x - 25); cx <= nav.cellX(c.x + 25); cx++) {
            if (Math.hypot((cx + 0.5) * nav.cell - c.x, (cz + 0.5) * nav.cell - c.z) <= 25) nav.speed[nav.index(cx, cz)] = 0;
          }
        }
        const round = nav.findPath(a, b);
        expect(round, `${l} shut at ${at.toFixed(2)}`).not.toBeNull();
        expect(pathLength(a, round!) / len, `${l} shut at ${at.toFixed(2)}`).toBeLessThan(1.25);
        nav.speed.set(saved);
      }
    }
  }
}

/** Bodies of deep water of at least 240 square m whose middle lies more than `beyond` m from every start. */
function waterBodies(map: MapData, beyond: number): number {
  const nav = map.nav;
  const deep = (cx: number, cz: number): boolean => terrainAt(map, (cx + 0.5) * nav.cell, (cz + 0.5) * nav.cell) === TerrainKind.Deep;
  const seen = new Uint8Array(nav.cols * nav.rows);
  let bodies = 0;
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] === 1 || !deep(i % nav.cols, Math.floor(i / nav.cols))) continue;
    const stack = [i];
    seen[i] = 1;
    let n = 0;
    let sx = 0;
    let sz = 0;
    while (stack.length > 0) {
      const c = stack.pop()!;
      const cx = c % nav.cols;
      const cz = Math.floor(c / nav.cols);
      n++;
      sx += cx;
      sz += cz;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= nav.cols || nz >= nav.rows) continue;
        const k = nav.index(nx, nz);
        if (seen[k] === 1 || !deep(nx, nz)) continue;
        seen[k] = 1;
        stack.push(k);
      }
    }
    if (n * nav.cell * nav.cell >= 240 && nearest(map, (sx / n + 0.5) * nav.cell, (sz / n + 0.5) * nav.cell) > beyond) bodies++;
  }
  return bodies;
}

describe('version 1 maps', { timeout: SLOW }, () => {
  it('Nile Valley: one great river, an island with the landmark, 3 to 4 crossings, the dam and its floodplain', () => {
    for (const { players, size, g, label } of combos('nileValley')) {
      const { map, info } = g;
      checkCommon(map, info, 'nileValley', players, size, label);
      checkRiversBlock(map, info, label);
      const isl = info.island!;
      expect(isl, label).not.toBeNull();
      const crossings = info.crossings.length + 1;
      expect(crossings, label).toBeGreaterThanOrEqual(3);
      expect(crossings, label).toBeLessThanOrEqual(4);
      for (const f of isl.fords) expect(map.nav.speed[map.nav.index(map.nav.cellX(f.x), map.nav.cellZ(f.z))], label).toBe(128);
      // The gold mine in the middle of the island, the landmark beside it.
      expect(count(map.sites, 'landmark'), label).toBe(1);
      const lm = map.sites.find((s) => s.kind === 'landmark')!;
      const gm = map.sites.find((s) => s.kind === 'goldMine')!;
      expect(Math.hypot(gm.x - isl.x, gm.z - isl.z), label).toBeLessThan(1);
      expect(Math.hypot(lm.x - isl.x, lm.z - isl.z), label).toBeLessThan(isl.radius - 12);
      expect(Math.hypot(lm.x - isl.x, lm.z - isl.z), label).toBeGreaterThan(20);
      expect(count(map.sites, 'dam'), label).toBe(1);
      expect(count(map.sites, 'signalTower'), label).toBeGreaterThanOrEqual(2);
      expect(count(map.sites, 'ruins'), label).toBeGreaterThanOrEqual(2);
      for (const k of ['cityState', 'neutralFort', 'mercenaryCamp', 'supplyDepot', 'sacredGrove'] as const) {
        expect(count(map.sites, k), label).toBe(0);
      }
      // Signal towers on high points.
      checkTowers(map, label);

      // The dam spans its river: water under the middle, dry ground at both ends.
      const dam = map.sites.find((s) => s.kind === 'dam')!;
      expect(heightAt(map, dam.x, dam.z), label).toBeLessThan(map.waterLevel);
      for (const sgn of [-1, 1]) {
        const ex = dam.x + Math.cos(dam.rot) * 18 * sgn;
        const ez = dam.z - Math.sin(dam.rot) * 18 * sgn;
        expect(heightAt(map, ex, ez), label).toBeGreaterThan(map.waterLevel + 0.3);
      }
      // The flood zone: a low valley beside the river, below the dam, clear of the starts.
      const fl = map.flood!;
      expect(fl, label).not.toBeNull();
      expect(fl.damX).toBe(dam.x);
      expect(fl.damZ).toBe(dam.z);
      expect(fl.damRot).toBe(dam.rot);
      expect(fl.depth).toBeCloseTo(1.2);
      expect(fl.vertices.length, label).toBeGreaterThan(80);
      let cx = 0;
      let cz = 0;
      for (const v of fl.vertices) {
        const x = (v % map.hw) * map.heightRes;
        const z = Math.floor(v / map.hw) * map.heightRes;
        cx += x;
        cz += z;
        const h = map.heights[v]!;
        expect(h, label).toBeGreaterThanOrEqual(map.waterLevel);
        expect(h, label).toBeLessThan(map.waterLevel + 1.6);
        expect(nearest(map, x, z), label).toBeGreaterThan(80);
        let near = Infinity;
        for (const r of info.rivers) for (let i = 0; i < r.xs.length; i++) near = Math.min(near, Math.hypot(r.xs[i]! - x, r.zs[i]! - z));
        expect(near, label).toBeLessThan(70);
      }
      cx /= fl.vertices.length;
      cz /= fl.vertices.length;
      // Open farmland: no tree or rock the water would drown, no site (but the dam) it would reach.
      const flooded = new Set(fl.vertices);
      const onFlood = (x: number, z: number): boolean =>
        flooded.has(Math.round(z / map.heightRes) * map.hw + Math.round(x / map.heightRes));
      for (const t of map.trees) expect(onFlood(t.x, t.z), `${label} tree`).toBe(false);
      for (const r of map.rocks) expect(onFlood(r.x, r.z), `${label} rock`).toBe(false);
      for (const s of map.sites) {
        if (s.kind === 'dam') continue;
        let near = Infinity;
        for (const v of fl.vertices) near = Math.min(near, Math.hypot((v % map.hw) * map.heightRes - s.x, Math.floor(v / map.hw) * map.heightRes - s.z));
        expect(near, `${label} ${s.kind}`).toBeGreaterThan(8);
      }
      // Upriver: the dam is further from the island than the valley it floods.
      expect(Math.hypot(dam.x - isl.x, dam.z - isl.z), label).toBeGreaterThan(Math.hypot(cx - isl.x, cz - isl.z));
    }
  });

  it('Mountain Passes: ranges with cliffs, passes 34 to 40 m wide with neutral forts on every arm, a high valley with the gold mine and the landmark', () => {
    for (const { players, size, g, label } of combos('mountainPasses')) {
      const { map, info } = g;
      checkCommon(map, info, 'mountainPasses', players, size, label);
      expect(info.passes.length, label).toBeGreaterThanOrEqual(2);
      // Every arm is cut (play-test round 8): 2 on 2 player maps, 3 or 4 on the others.
      expect(info.passes.length, label).toBeLessThanOrEqual(4);
      expect(info.passes.length, label).toBe(players === 2 ? 2 : players);
      expect(count(map.sites, 'neutralFort'), label).toBe(info.passes.length);
      expect(count(map.sites, 'landmark'), label).toBe(1);
      expect(count(map.sites, 'signalTower'), label).toBe(players);
      expect(count(map.sites, 'ruins'), label).toBeGreaterThanOrEqual(2);
      for (const k of ['cityState', 'dam', 'mercenaryCamp', 'supplyDepot', 'sacredGrove'] as const) expect(count(map.sites, k), label).toBe(0);
      // The gold mine in the middle of the high valley, the landmark beside it on the valley floor.
      const hub = info.hub!;
      const lm = map.sites.find((s) => s.kind === 'landmark')!;
      const gm = map.sites.find((s) => s.kind === 'goldMine')!;
      expect(Math.hypot(gm.x - hub.x, gm.z - hub.z), label).toBeLessThan(1);
      expect(Math.hypot(lm.x - hub.x, lm.z - hub.z), label).toBeLessThan(hub.radius - 12);
      expect(Math.hypot(lm.x - hub.x, lm.z - hub.z), label).toBeGreaterThan(20);
      // A high valley: its floor stands above the ground at the foot of its ramps.
      for (const r of hub.ramps) expect(heightAt(map, lm.x, lm.z) - heightAt(map, r.x, r.z), label).toBeGreaterThan(3);
      checkTowers(map, label);

      const nav = map.nav;
      for (const p of info.passes) {
        // The fort stands in its niche beside the middle of the pass.
        expect(map.sites.some((s) => s.kind === 'neutralFort' && Math.hypot(s.x - p.fortX, s.z - p.fortZ) < 6), label).toBe(true);
        expect(Math.hypot(p.fortX - p.x, p.fortZ - p.z), label).toBeLessThan(p.halfWidth + p.niche);
        expect(p.halfWidth * 2, label).toBeGreaterThanOrEqual(34);
        expect(p.halfWidth * 2, label).toBeLessThanOrEqual(40);
        // Walkable from end to end, and at its narrowest 32 to 46 m wide between the cliffs.
        const nx = -p.az;
        const nz = p.ax;
        let narrowest = Infinity;
        for (let t = -p.halfLength; t <= p.halfLength; t += 1) {
          const cx = p.x + p.ax * t;
          const cz = p.z + p.az * t;
          expect(nav.isWalkable(cx, cz), label).toBe(true);
          let w = 0;
          for (const sgn of [-1, 1]) {
            let l = 0;
            while (l < 40 && nav.isWalkable(cx + nx * (l + 0.5) * sgn, cz + nz * (l + 0.5) * sgn)) l += 0.5;
            w += l;
          }
          narrowest = Math.min(narrowest, w);
        }
        expect(narrowest, label).toBeGreaterThanOrEqual(32);
        expect(narrowest, label).toBeLessThanOrEqual(46);
        const a = { x: p.x - p.ax * (p.halfLength + 20), z: p.z - p.az * (p.halfLength + 20) };
        const b = { x: p.x + p.ax * (p.halfLength + 20), z: p.z + p.az * (p.halfLength + 20) };
        const path = nav.findPath(a, b);
        expect(path, label).not.toBeNull();
        let len = 0;
        let prev = a;
        for (const q of path!) {
          len += Math.hypot(q.x - prev.x, q.z - prev.z);
          prev = q;
        }
        expect(len, label).toBeLessThan(Math.hypot(b.x - a.x, b.z - a.z) * 1.4);
      }
      // The ranges are real barriers: shut the passes and the valley, and no start reaches another.
      const shut = new Uint8Array(nav.speed);
      const close = (x: number, z: number, r: number): void => {
        for (let dz = -r; dz <= r; dz += 1) for (let dx = -r; dx <= r; dx += 1) if (dx * dx + dz * dz <= r * r && nav.inBounds(nav.cellX(x + dx), nav.cellZ(z + dz))) nav.speed[nav.index(nav.cellX(x + dx), nav.cellZ(z + dz))] = 0;
      };
      for (const p of info.passes) {
        for (let t = -p.halfLength - 24; t <= p.halfLength + 24; t += 2) close(p.x + p.ax * t, p.z + p.az * t, p.halfWidth + 12);
        close(p.fortX, p.fortZ, p.niche + 12);
      }
      close(hub.x, hub.z, hub.radius + 24 + 12);
      const { mark } = reach(map);
      for (const s of map.starts.slice(1)) expect(marked(map, mark, s.x, s.z), label).toBe(false);
      nav.speed.set(shut);
    }
  });

  it('Golden Basin: the main gold mine in a cliff-rimmed basin, ruins ringed around it, a sacred grove, 2 mercenary camps', () => {
    for (const { players, size, g, label } of combos('goldenBasin')) {
      const { map, info } = g;
      checkCommon(map, info, 'goldenBasin', players, size, label);
      const basin = info.basin!;
      expect(basin, label).not.toBeNull();
      expect(count(map.sites, 'goldMine'), label).toBe(1);
      const gm = map.sites.find((s) => s.kind === 'goldMine')!;
      const gold = map.deposits.filter((d) => d.kind === 'gold');
      expect(gold, label).toHaveLength(1);
      expect(gold[0]!.radius, label).toBeCloseTo(9);
      expect(Math.hypot(gold[0]!.x - gm.x, gold[0]!.z - gm.z), label).toBeLessThan(1);
      expect(Math.hypot(gm.x - basin.x, gm.z - basin.z), label).toBeLessThan(10);
      // A sunken basin.
      expect(heightAt(map, gm.x, gm.z), label).toBeLessThan(heightAt(map, basin.x + basin.radius + 30, basin.z) - 4);
      const ruins = map.sites.filter((s) => s.kind === 'ruins');
      expect(ruins.length, label).toBeGreaterThanOrEqual(3);
      expect(ruins.length, label).toBeLessThanOrEqual(6);
      const rd = ruins.map((r) => Math.hypot(r.x - gm.x, r.z - gm.z));
      for (const d of rd) {
        expect(d, label).toBeGreaterThan(30);
        expect(d, label).toBeLessThan(basin.radius);
      }
      expect(Math.max(...rd) - Math.min(...rd), label).toBeLessThan(10);
      expect(count(map.sites, 'sacredGrove'), label).toBe(1);
      const grove = map.sites.find((s) => s.kind === 'sacredGrove')!;
      const ring = map.trees.filter((t) => Math.hypot(t.x - grove.x, t.z - grove.z) < 45);
      expect(ring.length, label).toBeGreaterThan(20);
      for (const t of ring) expect(Math.hypot(t.x - grove.x, t.z - grove.z), label).toBeGreaterThan(18);
      expect(count(map.sites, 'mercenaryCamp'), label).toBe(2);
      for (const k of ['cityState', 'dam', 'neutralFort', 'supplyDepot', 'landmark', 'signalTower'] as const) expect(count(map.sites, k), label).toBe(0);
      // Every entrance leads down into the basin.
      for (const a of basin.entrances) {
        const from = { x: basin.x + Math.sin(a) * (basin.radius + 30), z: basin.z + Math.cos(a) * (basin.radius + 30) };
        const to = { x: basin.x + Math.sin(a) * (basin.radius * 0.5), z: basin.z + Math.cos(a) * (basin.radius * 0.5) };
        const path = map.nav.findPath(from, to);
        expect(path, label).not.toBeNull();
        let len = 0;
        let prev = from;
        for (const q of path!) {
          len += Math.hypot(q.x - prev.x, q.z - prev.z);
          prev = q;
        }
        expect(len, label).toBeLessThan(Math.hypot(to.x - from.x, to.z - from.z) * 1.6 + 20);
      }
    }
  });

  it('Twin Rivers: two rivers with 5 to 7 fords, 2 city-states and the gold mine between them, supply depots', () => {
    for (const { players, size, g, label } of combos('twinRivers')) {
      const { map, info } = g;
      checkCommon(map, info, 'twinRivers', players, size, label);
      checkRiversBlock(map, info, label);
      expect(info.rivers, label).toHaveLength(2);
      expect(info.crossings.length, label).toBeGreaterThanOrEqual(5);
      expect(info.crossings.length, label).toBeLessThanOrEqual(7);
      const cities = map.sites.filter((s) => s.kind === 'cityState');
      expect(cities, label).toHaveLength(2);
      expect(cities[0]!.nation, label).not.toBe(cities[1]!.nation);
      for (const c of cities) expect(['japan', 'egypt', 'england', 'rome'], label).toContain(c.nation);
      expect(Math.hypot(cities[0]!.x - cities[1]!.x, cities[0]!.z - cities[1]!.z), label).toBeGreaterThan(150);
      // Between the rivers: the two rivers lie on opposite sides of each city-state.
      for (const c of cities) {
        const side = info.rivers.map((r) => {
          let best = Infinity;
          let k = 0;
          for (let i = 0; i < r.xs.length; i++) {
            const d = Math.hypot(r.xs[i]! - c.x, r.zs[i]! - c.z);
            if (d < best) {
              best = d;
              k = i;
            }
          }
          const j = Math.min(k + 1, r.xs.length - 1);
          const i0 = j - 1;
          const cross = (r.xs[j]! - r.xs[i0]!) * (c.z - r.zs[i0]!) - (r.zs[j]! - r.zs[i0]!) * (c.x - r.xs[i0]!);
          return { best, sign: Math.sign(cross) };
        });
        // Both rivers run the same way, so a point between them lies left of one and right of the other.
        for (const s of side) expect(s.best, label).toBeGreaterThan(40);
        expect(side[0]!.sign, label).toBe(-side[1]!.sign);
      }
      expect(count(map.sites, 'supplyDepot'), label).toBeGreaterThanOrEqual(2);
      for (const k of ['dam', 'neutralFort', 'mercenaryCamp', 'sacredGrove', 'landmark', 'signalTower'] as const) expect(count(map.sites, k), label).toBe(0);
    }
  });

  it('Open Plains: no river or ranges, a sacred grove, 2 mercenary camps, ponds out on the plain', () => {
    for (const { players, size, g, label } of combos('openPlains')) {
      const { map, info } = g;
      checkCommon(map, info, 'openPlains', players, size, label);
      checkOpen(map, info, label);
      expect(info.rivers, label).toHaveLength(0);
      expect(info.crossings, label).toHaveLength(0);
      expect(count(map.sites, 'sacredGrove'), label).toBe(1);
      const grove = map.sites.find((s) => s.kind === 'sacredGrove')!;
      expect(map.trees.filter((t) => Math.hypot(t.x - grove.x, t.z - grove.z) < 45).length, label).toBeGreaterThan(20);
      expect(count(map.sites, 'mercenaryCamp'), label).toBe(2);
      expect(count(map.sites, 'ruins'), label).toBeGreaterThanOrEqual(2);
      for (const k of ['cityState', 'dam', 'neutralFort', 'supplyDepot', 'landmark', 'signalTower'] as const) expect(count(map.sites, k), label).toBe(0);
      // Ponds out on the plain, away from the start grounds.
      expect(waterBodies(map, 110), label).toBeGreaterThanOrEqual(players);
    }
  });

  it('Rolling Hills: gentle hills, 2 or 3 shallow streams with a wide ford every 50 m, signal towers, the landmark beside the gold', () => {
    for (const { players, size, g, label } of combos('rollingHills')) {
      const { map, info } = g;
      checkCommon(map, info, 'rollingHills', players, size, label);
      checkOpen(map, info, label);
      checkTowers(map, label);
      expect(info.rivers, label).toHaveLength(players === 3 ? 3 : 2);
      info.rivers.forEach((r, k) => {
        const fords = info.crossings.filter((c) => c.river === k).sort((a, b) => a.s - b.s);
        expect(fords.length, label).toBeGreaterThanOrEqual(3);
        // Wide fords close together: one at the stream's head, then one every 44 to 56 m.
        expect(fords[0]!.s, label).toBeLessThan(30);
        for (let i = 1; i < fords.length; i++) expect(fords[i]!.s - fords[i - 1]!.s, label).toBeLessThan(60);
        for (const f of fords) expect(f.halfLength * 2, label).toBeGreaterThanOrEqual(24);
      });
      expect(count(map.sites, 'landmark'), label).toBe(1);
      expect(count(map.sites, 'signalTower'), label).toBe(players);
      for (const k of ['cityState', 'dam', 'neutralFort', 'mercenaryCamp', 'supplyDepot', 'sacredGrove'] as const) expect(count(map.sites, k), label).toBe(0);
      // Hills: the dry ground rolls through a real spread of heights.
      let lo = Infinity;
      let hi = -Infinity;
      for (let z = 40; z < map.depth - 40; z += 8) {
        for (let x = 40; x < map.width - 40; x += 8) {
          const h = heightAt(map, x, z);
          if (h > map.waterLevel + 1) {
            lo = Math.min(lo, h);
            hi = Math.max(hi, h);
          }
        }
      }
      expect(hi - lo, label).toBeGreaterThan(8);
    }
  });

  it('Lakelands: no river, several lakes with broad land between them, lake-town city-states', () => {
    for (const { players, size, g, label } of combos('lakelands')) {
      const { map, info } = g;
      checkCommon(map, info, 'lakelands', players, size, label);
      checkOpen(map, info, label);
      expect(info.rivers, label).toHaveLength(0);
      expect(info.crossings, label).toHaveLength(0);
      const cities = map.sites.filter((s) => s.kind === 'cityState');
      expect(cities, label).toHaveLength(players === 3 ? 3 : 2);
      expect(new Set(cities.map((c) => c.nation)).size, label).toBe(cities.length);
      for (const c of cities) expect(['japan', 'egypt', 'england', 'rome'], label).toContain(c.nation);
      for (const k of ['dam', 'neutralFort', 'mercenaryCamp', 'supplyDepot', 'sacredGrove', 'landmark', 'signalTower'] as const) expect(count(map.sites, k), label).toBe(0);
      expect(waterBodies(map, 110), label).toBeGreaterThanOrEqual(3);
    }
  });

  it('Desert: no river, oases, mesas with cliff faces, outcrops of contested stone and metal, sand and gravel ground', () => {
    for (const { players, size, g, label } of combos('desert')) {
      const { map, info } = g;
      checkCommon(map, info, 'desert', players, size, label);
      checkOpen(map, info, label);
      expect(info.rivers, label).toHaveLength(0);
      expect(info.crossings, label).toHaveLength(0);
      for (const k of ['cityState', 'dam', 'neutralFort', 'mercenaryCamp', 'supplyDepot', 'sacredGrove', 'landmark', 'signalTower'] as const) expect(count(map.sites, k), label).toBe(0);
      // An oasis per start and more out on the sand.
      expect(waterBodies(map, 110), label).toBeGreaterThanOrEqual(players);
    }
  });

  it('is deterministic: the same seed and options give the same map; another seed another map', () => {
    for (const kind of MAP_KINDS) {
      const a = generateMap(77, { width: 640, depth: 640, kind, players: 3 });
      const b = generateMap(77, { width: 640, depth: 640, kind, players: 3 });
      expect(Array.from(a.heights)).toEqual(Array.from(b.heights));
      expect(Array.from(a.kinds)).toEqual(Array.from(b.kinds));
      expect(Array.from(a.nav.speed)).toEqual(Array.from(b.nav.speed));
      expect(a.trees).toEqual(b.trees);
      expect(a.rocks).toEqual(b.rocks);
      expect(a.starts).toEqual(b.starts);
      expect(a.deposits).toEqual(b.deposits);
      expect(a.regions).toEqual(b.regions);
      expect(a.sites).toEqual(b.sites);
      expect(a.flood).toEqual(b.flood);
      const c = generateMap(78, { width: 640, depth: 640, kind, players: 3 });
      expect(Array.from(a.heights)).not.toEqual(Array.from(c.heights));
      expect(a.sites).not.toEqual(c.sites);
    }
  });

  it('keeps the starts connected after the dam breaks and the valley floods', () => {
    for (const players of PLAYERS) {
      for (const seed of [3, 4]) {
        const { map } = gen('nileValley', players, 'normal', seed);
        const fl = map.flood!;
        for (const v of fl.vertices) map.heights[v] = map.waterLevel - fl.depth;
        buildNavGrid(map, { shallowMax: SHALLOW_MAX });
        const { mark } = reach(map);
        for (const s of map.starts) expect(marked(map, mark, s.x, s.z), `${players}p seed ${seed}`).toBe(true);
        // The valley is under water now.
        let wet = 0;
        for (const v of fl.vertices) {
          const x = (v % map.hw) * map.heightRes;
          const z = Math.floor(v / map.hw) * map.heightRes;
          if (!map.nav.isWalkable(x, z)) wet++;
        }
        expect(wet / fl.vertices.length).toBeGreaterThan(0.6);
      }
    }
  });

  it('gives fair starts: 2 and 4 players in the corners, 3 well spaced', () => {
    for (const kind of MAP_KINDS) {
      for (const players of PLAYERS) {
        const { map } = gen(kind, players, 'normal', 5);
        const d = map.starts.map((a) => map.starts.map((b) => Math.hypot(a.x - b.x, a.z - b.z)));
        if (players === 2) {
          expect(map.starts[0]!.x).toBeLessThan(map.width / 2);
          expect(map.starts[0]!.z).toBeGreaterThan(map.depth / 2);
          expect(map.starts[1]!.x).toBeGreaterThan(map.width / 2);
          expect(map.starts[1]!.z).toBeLessThan(map.depth / 2);
        } else if (players === 4) {
          const quads = new Set(map.starts.map((s) => `${s.x < map.width / 2}${s.z < map.depth / 2}`));
          expect(quads.size).toBe(4);
          // Neighbours are all as far apart.
          expect(d[0]![2]!).toBeCloseTo(d[0]![3]!, 3);
        } else {
          const all = [d[0]![1]!, d[1]![2]!, d[0]![2]!];
          expect(Math.min(...all) / Math.max(...all)).toBeGreaterThan(0.75);
        }
      }
    }
  });

  it.skipIf(!process.env.PERF)('generates a large map in under 1.5 s', () => {
    for (const kind of MAP_KINDS) gen(kind, 4, 'large', 9);
    for (const kind of MAP_KINDS) {
      for (const players of PLAYERS) {
        const t0 = performance.now();
        gen(kind, players, 'large', 10 + players);
        expect(performance.now() - t0, `${kind} ${players}p`).toBeLessThan(1500);
      }
    }
  });
});
