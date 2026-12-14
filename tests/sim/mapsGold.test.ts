// The main gold mine on every map (GDD 12.2, docs/TECH.md section 30) and the odd relic of 2 player
// Nile Valley maps: every kind for 2, 3 and 4 players on every map size (a short set by default, every
// size and seed with SOAK=1). One large gold deposit under the goldMine site at a fair place (every
// start as far, by line and by marching time), where each map puts it, on open reachable ground that a
// mine and a nearby Town Hall can be built on; the landmark that shares the island or the high valley
// with it stays as fair as it can.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, TERRITORY_RADIUS } from '../../src/data/buildings';
import { MAP_KINDS, MAP_SIDE, type MapKind, type MapSize } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { RELICS_PER_SIZE } from '../../src/data/relics';
import { checkPlacement } from '../../src/sim/cities';
import { mineSpotBeside } from '../../src/sim/cities/deposits';
import { depositProblem, groundProblem } from '../../src/sim/cities/site';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { GOLD_FORD_GAP, placeKindDeposits } from '../../src/sim/map/deposits';
import { generateMapWithInfo, type MapGenInfo } from '../../src/sim/map/generate';
import { heightAt } from '../../src/sim/map/heightfield';
import { GOLD_RADIUS } from '../../src/sim/map/kinds/gold';
import { NAV_RADIUS } from '../../src/sim/map/kinds/sites';
import type { Deposit, MapData, MapSite } from '../../src/sim/map/types';
import type { NavGrid } from '../../src/sim/nav/NavGrid';
import { floodFill } from '../../src/sim/nav/connectivity';
import { World } from '../../src/sim/World';

const SIZES: MapSize[] = ['small', 'normal', 'large'];
const PLAYERS = [2, 3, 4];
const SEEDS = [3, 4];
const SLOW = 240_000;
const NATIONS: NationId[] = ['japan', 'egypt', 'england', 'japan'];

type Gen = { map: MapData; info: MapGenInfo };
const gen = (kind: MapKind, players: number, size: MapSize, seed: number): Gen =>
  generateMapWithInfo(seed, { width: MAP_SIDE[size], depth: MAP_SIDE[size], kind, players });

interface Combo {
  kind: MapKind;
  players: number;
  size: MapSize;
  seed: number;
  g: Gen;
  label: string;
}

/** Which maps a check runs on: kinds, player counts, and every size even in the short set. */
interface Pick {
  kinds?: readonly MapKind[];
  players?: readonly number[];
  everySize?: boolean;
}

/** Maps generated once and shared by the tests below. */
const cache = new Map<string, Gen>();

/**
 * The maps of a check. Full: every kind, player count, size and seed. Short (the default run): each
 * kind for each player count once on the first seed, the sizes taken in turn, so every kind meets
 * every size and every player count meets every size.
 */
function* combos(full: boolean, pick: Pick = {}): Generator<Combo> {
  for (const kind of pick.kinds ?? MAP_KINDS) {
    const k = MAP_KINDS.indexOf(kind);
    for (const players of pick.players ?? PLAYERS) {
      const sizes = full || pick.everySize === true ? SIZES : [SIZES[(k + players) % SIZES.length]!];
      for (const size of sizes) {
        for (const seed of full ? SEEDS : SEEDS.slice(0, 1)) {
          const label = `${kind} ${players}p ${size} seed ${seed}`;
          let g = cache.get(label);
          if (g === undefined) {
            g = gen(kind, players, size, seed);
            cache.set(label, g);
          }
          yield { kind, players, size, seed, g, label };
        }
      }
    }
  }
}

/** A check on the short set by default, and on the full sweep under SOAK. */
function sweep(name: string, check: (full: boolean) => void): void {
  it(name, () => check(false));
  it.skipIf(!process.env.SOAK)(`${name} (every size and seed)`, { timeout: 600_000 }, () => check(true));
}

const goldOf = (map: MapData): { site: MapSite; deposit: Deposit } => {
  const sites = map.sites.filter((s) => s.kind === 'goldMine');
  const deposits = map.deposits.filter((d) => d.kind === 'gold');
  expect(sites).toHaveLength(1);
  expect(deposits).toHaveLength(1);
  return { site: sites[0]!, deposit: deposits[0]! };
};

const startDists = (map: MapData, x: number, z: number): number[] => map.starts.map((s) => Math.hypot(s.x - x, s.z - z));
const ratio = (v: number[]): number => Math.max(...v) / Math.min(...v);

/**
 * Marching time (s at speed 1) from (x, z) to every nav cell: Dijkstra on the 8-connected grid with
 * the pathfinder's step cost (step length x the mean of both cells' 1 / speed), no corner cutting.
 */
function marchFrom(nav: NavGrid, x: number, z: number): Float64Array {
  const { cols, rows, cell, speed } = nav;
  const cost = new Float64Array(cols * rows).fill(Infinity);
  const heapNode: number[] = [];
  const heapCost: number[] = [];
  const push = (i: number, c: number): void => {
    let k = heapNode.length;
    heapNode.push(i);
    heapCost.push(c);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapCost[p]! <= c) break;
      heapNode[k] = heapNode[p]!;
      heapCost[k] = heapCost[p]!;
      k = p;
    }
    heapNode[k] = i;
    heapCost[k] = c;
  };
  const pop = (): number => {
    const top = heapNode[0]!;
    const lastN = heapNode.pop()!;
    const lastC = heapCost.pop()!;
    const n = heapNode.length;
    if (n > 0) {
      let k = 0;
      for (;;) {
        let m = 2 * k + 1;
        if (m >= n) break;
        if (m + 1 < n && heapCost[m + 1]! < heapCost[m]!) m++;
        if (heapCost[m]! >= lastC) break;
        heapNode[k] = heapNode[m]!;
        heapCost[k] = heapCost[m]!;
        k = m;
      }
      heapNode[k] = lastN;
      heapCost[k] = lastC;
    }
    return top;
  };
  const s = nav.index(nav.cellX(x), nav.cellZ(z));
  cost[s] = 0;
  push(s, 0);
  while (heapNode.length > 0) {
    const c0 = heapCost[0]!;
    const i = pop();
    if (c0 > cost[i]!) continue;
    const cx = i % cols;
    const cz = (i - cx) / cols;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        const j = nz * cols + nx;
        if (speed[j] === 0) continue;
        if (dx !== 0 && dz !== 0 && (speed[cz * cols + nx] === 0 || speed[nz * cols + cx] === 0)) continue;
        const step = (dx !== 0 && dz !== 0 ? Math.SQRT2 : 1) * cell * 0.5 * (255 / speed[i]! + 255 / speed[j]!);
        const c = c0 + step;
        if (c < cost[j]!) {
          cost[j] = c;
          push(j, c);
        }
      }
    }
  }
  return cost;
}

/** Marching time from (x, z) to each start centre. */
function marchToStarts(map: MapData, x: number, z: number): number[] {
  const cost = marchFrom(map.nav, x, z);
  return map.starts.map((s) => cost[map.nav.index(map.nav.cellX(s.x), map.nav.cellZ(s.z))]!);
}

/** Every player's skirmish start (capital, farm slots, territory). */
function startWorld(map: MapData, n: number, seed: number): World {
  const players: PlayerInfo[] = Array.from({ length: n }, (_, i) => ({ id: i, name: `P${i}`, nation: NATIONS[i]!, color: 0x404040 + i * 0x202020, isHuman: i === 0 }));
  const w = new World(map, { players, seed });
  for (let p = 0; p < n; p++) setupSkirmishPlayer(w, p);
  return w;
}

/** Side of the directed polyline (xs, zs) that (x, z) lies on, and its distance to the centreline. */
function sideOf(xs: Float64Array, zs: Float64Array, x: number, z: number): { sign: number; dist: number } {
  let best = Infinity;
  let k = 0;
  for (let i = 0; i < xs.length; i++) {
    const d = Math.hypot(xs[i]! - x, zs[i]! - z);
    if (d < best) {
      best = d;
      k = i;
    }
  }
  const j = Math.min(k + 1, xs.length - 1);
  const i0 = j - 1;
  const cross = (xs[j]! - xs[i0]!) * (z - zs[i0]!) - (zs[j]! - zs[i0]!) * (x - xs[i0]!);
  return { sign: Math.sign(cross), dist: best };
}

describe('the main gold mine', { timeout: SLOW }, () => {
  sweep('lies on every map: one large gold deposit under the gold mine site, on open ground every start reaches', (full) => {
    for (const { g, label } of combos(full)) {
      const { map } = g;
      const { site, deposit } = goldOf(map);
      expect(deposit.radius, label).toBe(GOLD_RADIUS);
      expect(GOLD_RADIUS, label).toBeGreaterThanOrEqual(8);
      expect(Math.hypot(site.x - deposit.x, site.z - deposit.z), label).toBeLessThan(1e-6);
      // Open, dry, gentle ground under the whole outcrop, reachable from every start.
      const nav = map.nav;
      const mark = new Uint8Array(nav.cols * nav.rows);
      floodFill(nav, nav.cellX(map.starts[0]!.x), nav.cellZ(map.starts[0]!.z), mark);
      let lo = Infinity;
      let hi = -Infinity;
      for (let dz = -deposit.radius; dz <= deposit.radius; dz += 1) {
        for (let dx = -deposit.radius; dx <= deposit.radius; dx += 1) {
          if (dx * dx + dz * dz > deposit.radius * deposit.radius) continue;
          const x = deposit.x + dx;
          const z = deposit.z + dz;
          expect(nav.speed[nav.index(nav.cellX(x), nav.cellZ(z))], `${label} at ${dx},${dz}`).toBe(255);
          expect(mark[nav.index(nav.cellX(x), nav.cellZ(z))], label).toBe(1);
          const h = heightAt(map, x, z);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      }
      expect(lo, label).toBeGreaterThan(map.waterLevel + 0.5);
      expect(hi - lo, label).toBeLessThan(2.5);
      for (const t of map.trees) expect(Math.hypot(t.x - deposit.x, t.z - deposit.z), label).toBeGreaterThan(deposit.radius + 5);
      for (const r of map.rocks) expect(Math.hypot(r.x - deposit.x, r.z - deposit.z) - r.radius, label).toBeGreaterThan(deposit.radius);
      // Well away from every start, and the other deposits clear of it.
      for (const d of startDists(map, site.x, site.z)) expect(d, label).toBeGreaterThan(150);
      for (const d of map.deposits) if (d !== deposit) expect(Math.hypot(d.x - deposit.x, d.z - deposit.z) - d.radius - deposit.radius, label).toBeGreaterThan(10);
      // Other sites keep their walkable ground off the outcrop.
      for (const s of map.sites) {
        if (s === site || s.kind === 'dam') continue;
        expect(Math.hypot(s.x - deposit.x, s.z - deposit.z), `${label} ${s.kind}`).toBeGreaterThan(NAV_RADIUS[s.kind] + deposit.radius);
      }
    }
  });

  it('is placed on the last attempt at a map even where its ground does not fit', () => {
    const { map, info } = cache.get('nileValley 2p normal seed 3') ?? gen('nileValley', 2, 'normal', 3);
    const r = info.rivers[0]!;
    const k = Math.floor(r.xs.length / 2);
    const wet = { x: r.xs[k]!, z: r.zs[k]!, r: GOLD_RADIUS };
    const plan = { starts: [], orbits: 0, gold: wet, avoid: [], goldAvoid: [], fords: [] };
    expect(placeKindDeposits(map, plan).filter((d) => d.kind === 'gold'), 'in the river').toHaveLength(0);
    expect(placeKindDeposits(map, { ...plan, forceGold: true })).toEqual([{ id: 0, kind: 'gold', x: wet.x, z: wet.z, radius: GOLD_RADIUS }]);
  });

  sweep('is fair: every start as far from it, by line and by marching time', (full) => {
    for (const { kind, players, size, g, label } of combos(full)) {
      const { map } = g;
      const { site } = goldOf(map);
      const line = ratio(startDists(map, site.x, site.z));
      const march = ratio(marchToStarts(map, site.x, site.z));
      // The 3 player Twin Rivers triangle: the spot as far from all 3 starts lies north of the band
      // between the rivers; the gold goes as near it as the northern river allows (on small maps it
      // stops well short).
      const triangle = kind === 'twinRivers' && players === 3;
      expect(line, label).toBeLessThan(triangle ? (size === 'small' ? 1.2 : 1.15) : 1.001);
      expect(march, label).toBeLessThan(triangle ? (size === 'small' ? 1.25 : 1.1) : 1.15);
    }
  });

  sweep('leaves the landmark beside it as fair as one spot off the middle can be', (full) => {
    for (const { kind, players, g, label } of combos(full, { kinds: ['nileValley', 'mountainPasses'] })) {
      const { map } = g;
      const lm = map.sites.find((s) => s.kind === 'landmark')!;
      const line = ratio(startDists(map, lm.x, lm.z));
      const march = ratio(marchToStarts(map, lm.x, lm.z));
      if (players === 2) {
        // Along the arm between the 2 starts: as far from both.
        expect(line, label).toBeLessThan(1.001);
        expect(march, label).toBeLessThan(1.1);
      } else if (kind === 'nileValley' && players === 4) {
        // Toward a river arm: the 2 starts on each bank cross to the island at the same crossing.
        expect(march, label).toBeLessThan(1.1);
      } else {
        expect(line, label).toBeLessThan(1.25);
        expect(march, label).toBeLessThan(1.3);
      }
    }
  });

  sweep('lies where each map puts it', (full) => {
    for (const { kind, g, label } of combos(full)) {
      const { map, info } = g;
      const { site } = goldOf(map);
      const lm = map.sites.find((s) => s.kind === 'landmark');
      if (kind === 'nileValley') {
        // In the middle of the island; the landmark beside it on the island, its building clear of the outcrop.
        const isl = info.island!;
        expect(Math.hypot(site.x - isl.x, site.z - isl.z), label).toBeLessThan(1);
        expect(Math.hypot(lm!.x - isl.x, lm!.z - isl.z), label).toBeLessThan(isl.radius - 12);
        expect(Math.hypot(lm!.x - site.x, lm!.z - site.z), label).toBeGreaterThan(7 * Math.SQRT2 + GOLD_RADIUS + 2);
      } else if (kind === 'mountainPasses') {
        // In the middle of the high valley, above every ramp foot; the landmark beside it in the valley.
        const hub = info.hub!;
        expect(Math.hypot(site.x - hub.x, site.z - hub.z), label).toBeLessThan(1);
        for (const r of hub.ramps) expect(heightAt(map, site.x, site.z) - heightAt(map, r.x, r.z), label).toBeGreaterThan(3);
        expect(Math.hypot(lm!.x - hub.x, lm!.z - hub.z), label).toBeLessThan(hub.radius - 12);
        expect(Math.hypot(lm!.x - site.x, lm!.z - site.z), label).toBeGreaterThan(7 * Math.SQRT2 + GOLD_RADIUS + 2);
      } else if (kind === 'goldenBasin') {
        const b = info.basin!;
        expect(Math.hypot(site.x - b.x, site.z - b.z), label).toBeLessThan(1);
        expect(heightAt(map, site.x, site.z), label).toBeLessThan(b.floor + 1.5);
      } else if (kind === 'openPlains' || kind === 'rollingHills' || kind === 'lakelands' || kind === 'desert') {
        // In the open middle, clear of the streams and their fords; on Rolling Hills the landmark beside it.
        expect(Math.hypot(site.x - map.width / 2, site.z - map.depth / 2), label).toBeLessThan(1);
        for (const r of info.rivers) expect(sideOf(r.xs, r.zs, site.x, site.z).dist, label).toBeGreaterThan(GOLD_RADIUS + 40);
        if (kind === 'rollingHills') {
          expect(Math.hypot(lm!.x - site.x, lm!.z - site.z), label).toBeGreaterThan(7 * Math.SQRT2 + GOLD_RADIUS + 2);
          expect(Math.hypot(lm!.x - site.x, lm!.z - site.z), label).toBeLessThan(40);
        } else expect(lm, label).toBeUndefined();
      } else {
        // Between the rivers (they run the same way: left of one, right of the other), away from the
        // city-states and the supply depots.
        const sides = info.rivers.map((r) => sideOf(r.xs, r.zs, site.x, site.z));
        for (const s of sides) expect(s.dist, label).toBeGreaterThan(GOLD_RADIUS + 20);
        expect(sides[0]!.sign, label).toBe(-sides[1]!.sign);
        for (const c of map.sites.filter((s) => s.kind === 'cityState')) expect(Math.hypot(c.x - site.x, c.z - site.z), label).toBeGreaterThan(85);
        for (const c of map.sites.filter((s) => s.kind === 'supplyDepot')) expect(Math.hypot(c.x - site.x, c.z - site.z), label).toBeGreaterThan(30);
        for (const f of info.crossings) expect(Math.hypot(f.x - site.x, f.z - site.z), label).toBeGreaterThan(GOLD_RADIUS + GOLD_FORD_GAP);
      }
    }
  });
});

describe('Nile Valley relics', { timeout: SLOW }, () => {
  sweep('puts the odd relic of a 2 player map on the island, where both banks are as far from it', (full) => {
    for (const { size, g, label } of combos(full, { kinds: ['nileValley'], players: [2], everySize: true })) {
      const { map, info } = g;
      const relics = map.sites.filter((s) => s.kind === 'relicSite');
      expect(relics, label).toHaveLength(RELICS_PER_SIZE[size]);
      const isl = info.island!;
      const onIsland = relics.filter((r) => Math.hypot(r.x - isl.x, r.z - isl.z) < isl.radius);
      expect(onIsland, label).toHaveLength(RELICS_PER_SIZE[size] % 2);
      for (const r of onIsland) {
        const [a, b] = startDists(map, r.x, r.z);
        expect(Math.abs(a! - b!), label).toBeLessThan(0.5);
        expect(ratio(marchToStarts(map, r.x, r.z)), label).toBeLessThan(1.15);
        // Clear of the gold and the landmark.
        for (const s of map.sites) if (s !== r) expect(Math.hypot(s.x - r.x, s.z - r.z), `${label} ${s.kind}`).toBeGreaterThan(20);
      }
    }
  });
});

// Last: it builds the skirmish starts on the shared maps (their nav grids gain the capitals), then drops them.
describe('the main gold mine, built on', { timeout: SLOW }, () => {
  sweep('can be mined: a mine fits on it, and a Town Hall whose level 2 territory covers it fits near it', (full) => {
    for (const { players, seed, g, label } of combos(full)) {
      const { map } = g;
      // The capitals change the map's nav grid: a later check generates it again.
      cache.delete(label);
      const { deposit } = goldOf(map);
      const w = startWorld(map, players, seed);
      // The landmark beside it stands right on its site, clear of the outcrop.
      const lm = map.sites.find((s) => s.kind === 'landmark');
      if (lm !== undefined) {
        const half = BUILDINGS.landmark.w / 2;
        expect(groundProblem(w, lm.x, lm.z, half, half, lm.rot, true, false), `${label} landmark`).toBe('');
        expect(depositProblem(map, lm.x, lm.z, half, half, lm.rot, null), `${label} landmark`).toBe('');
      }
      // Its territory (the capital's, so it is a city's ground): the mine goes on the gold. Marked first
      // (round 13): a new Town Hall must stand within FOUND_REACH of own land.
      const t = w.territory;
      for (let cz = 0; cz < t.rows; cz++) {
        for (let cx = 0; cx < t.cols; cx++) {
          if (Math.hypot((cx + 0.5) * t.cell - deposit.x, (cz + 0.5) * t.cell - deposit.z) < deposit.radius + 16) {
            t.owner[cz * t.cols + cx] = 0;
            t.city[cz * t.cols + cx] = w.player(0).capital;
          }
        }
      }
      // A Town Hall near enough, on ground no other site needs.
      const reach = TERRITORY_RADIUS[2]! - 14;
      const th = BUILDINGS.town_hall;
      const thRadius = Math.hypot(th.w, th.d) / 2;
      let spot: { x: number; z: number } | null = null;
      for (let r = 14; r <= reach && spot === null; r += 3) {
        for (let a = 0; a < Math.PI * 2 && spot === null; a += 3 / r) {
          const x = deposit.x + Math.sin(a) * r;
          const z = deposit.z + Math.cos(a) * r;
          if (map.sites.some((s) => s.kind !== 'goldMine' && Math.hypot(s.x - x, s.z - z) < NAV_RADIUS[s.kind] + thRadius + 1)) continue;
          if (checkPlacement(w, 0, 'town_hall', x, z, Math.atan2(deposit.x - x, deposit.z - z)).reason === '') spot = { x, z };
        }
      }
      expect(spot, label).not.toBeNull();
      expect(mineSpotBeside(w, 0, deposit, 0, { x: 0, z: 0, rot: 0 }), label).toBe(true);
    }
  });
});
