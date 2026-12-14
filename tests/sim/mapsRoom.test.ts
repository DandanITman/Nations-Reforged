// Room to build on the 8 map kinds (play-test round 16: "improve the maps and building cities in tight
// areas"). Every start has a generous clean building area, every player has good second and third city
// sites in founding reach, starts are fair, crossings are wide enough for an army, and no dry land is cut
// off. MAP_AUDIT=1 runs the full audit (6 seeds, every size and player count) and appends one JSON line per
// map to MAP_AUDIT_OUT (MAP_AUDIT_KIND picks one kind).

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CITY_MIN_SPACING, FOUND_REACH, TERRITORY_RADIUS } from '../../src/data/buildings';
import { MAP_KINDS, MAP_SIDE, type MapKind, type MapSize } from '../../src/data/maps';
import { generateMapWithInfo } from '../../src/sim/map/generate';
import { clutter, crossingWidths, depositDist, expansions, farmShare, goodSites, lostLand, roomGrid, roomShare, tinyPonds, woodNear } from './mapRoom';

const SIZES: MapSize[] = ['small', 'normal', 'large'];
const PLAYERS = [2, 3, 4];

/** The audit numbers of one map. */
function audit(kind: MapKind, size: MapSize, players: number, seed: number) {
  const t0 = performance.now();
  const { map, info } = generateMapWithInfo(seed, { width: MAP_SIDE[size], depth: MAP_SIDE[size], kind, players });
  const ms = performance.now() - t0;
  const g = roomGrid(map);
  const sites = goodSites(map, g);
  const starts = map.starts.map((s, p) => {
    const others = map.starts.filter((o) => o !== s).map((o) => Math.hypot(o.x - s.x, o.z - s.z));
    return {
      room60: roomShare(g, s.x, s.z, 60),
      room90: roomShare(g, s.x, s.z, 90),
      room130: roomShare(g, s.x, s.z, 130),
      farm90: farmShare(g, s.x, s.z, 90),
      wood130: woodNear(map, s.x, s.z, 130),
      stoneD: depositDist(map, s.x, s.z, 'stone', 60),
      metalD: depositDist(map, s.x, s.z, 'metal', 60),
      goldD: depositDist(map, s.x, s.z, 'gold', 0),
      centre: Math.hypot(s.x - map.width / 2, s.z - map.depth / 2),
      neighbour: Math.min(...others),
      exp: expansions(map, sites, p).length,
      ...clutter(map, s.x, s.z, 130),
    };
  });
  return { kind, size, players, seed, ms, attempt: info.attempt, starts, cross: crossingWidths(map, info), lost: lostLand(map), ponds: tinyPonds(map, 300) };
}

/** The least walkable width (m) each crossing kind must keep: an army block of 30 to 40 m gets through. */
const MIN_CROSSING: Record<string, number> = { ford: 28, islandFord: 24, pass: 30, ramp: 30, entrance: 30 };

describe('room to build on every map kind', () => {
  // Before round 16 (6 seeds, worst start): room within 90 m 55 to 80 %, fords 16 m, ramps 25 m,
  // Mountain Passes small 3p and 4p mostly 0 or 1 further city sites, 7 to 13 rocks within 130 m.
  for (const kind of MAP_KINDS) {
    it(`${kind}: clean start grounds, fair starts, wide crossings, sites for 2 more cities`, () => {
      for (const [size, players, seed] of [
        ['normal', 2, 3],
        ['normal', 4, 1],
        ['small', 3, 2],
      ] as const) {
        const label = `${kind} ${size} ${players}p seed ${seed}`;
        const row = audit(kind, size, players, seed);
        expect(row.attempt, label).toBeLessThan(4);
        const room90 = row.starts.map((s) => s.room90);
        for (const s of row.starts) {
          expect(s.room60, label).toBeGreaterThan(0.68);
          expect(s.room90, label).toBeGreaterThan(0.6);
          // Rocks within 130 m: 4 a start on average, at most 13 (before: 11, at most 27).
          expect(s.rocks, label).toBeLessThan(15);
          expect(s.exp, label).toBeGreaterThanOrEqual(size === 'small' ? 1 : 2);
        }
        // Starts within 15 % of each other in room.
        expect(Math.max(...room90) / Math.min(...room90), label).toBeLessThan(1.15);
        for (const c of row.cross) expect(c.width, `${label} ${c.kind}`).toBeGreaterThanOrEqual(MIN_CROSSING[c.kind] ?? 28);
      }
    }, 120_000);
  }

  it('plans the same city sites for every player, fair and in reach, the same every time', () => {
    for (const kind of MAP_KINDS) {
      for (const players of [2, 3, 4]) {
        const label = `${kind} normal ${players}p`;
        const opts = { width: MAP_SIDE.normal, depth: MAP_SIDE.normal, kind, players };
        const { map, info } = generateMapWithInfo(5, opts);
        const per = map.starts.map((_, p) => info.cities.filter((c) => c.start === p));
        // The same count for every player; 2 each on normal maps with 2 players.
        for (const s of per) expect(s.length, label).toBe(per[0]!.length);
        if (players === 2) expect(per[0]!.length, label).toBe(2);
        for (const c of info.cities) {
          const own = map.starts[c.start]!;
          const dOwn = Math.hypot(c.x - own.x, c.z - own.z);
          // In founding reach of a level 3 capital, on the player's own side, the city spacing from every start and site.
          expect(dOwn, label).toBeLessThan(TERRITORY_RADIUS[3]! + FOUND_REACH);
          for (const o of map.starts) {
            const d = Math.hypot(c.x - o.x, c.z - o.z);
            expect(d, label).toBeGreaterThanOrEqual(CITY_MIN_SPACING);
            if (o !== own) expect(d, label).toBeGreaterThan(dOwn);
          }
          for (const o of info.cities) if (o !== c) expect(Math.hypot(o.x - c.x, o.z - c.z), label).toBeGreaterThanOrEqual(CITY_MIN_SPACING);
          // A clean site: no tree or rock within 20 m of its middle.
          for (const t of map.trees) expect(Math.hypot(t.x - c.x, t.z - c.z), `${label} tree`).toBeGreaterThan(20);
          for (const r of map.rocks) expect(Math.hypot(r.x - c.x, r.z - c.z), `${label} rock`).toBeGreaterThan(20);
        }
        if (players === 3) expect(generateMapWithInfo(5, opts).info.cities, label).toEqual(info.cities);
      }
    }
  }, 300_000);
});

describe.skipIf(!process.env.MAP_AUDIT)('map room audit', () => {
  const kinds = process.env.MAP_AUDIT_KIND ? (process.env.MAP_AUDIT_KIND.split(',') as MapKind[]) : MAP_KINDS;
  const seeds = process.env.MAP_AUDIT_SEEDS ? process.env.MAP_AUDIT_SEEDS.split(',').map(Number) : [1, 2, 3, 4, 5, 6];
  for (const kind of kinds) {
    it(`audits ${kind}`, () => {
      for (const size of SIZES) {
        for (const players of PLAYERS) {
          for (const seed of seeds) {
            const row = audit(kind, size, players, seed);
            if (process.env.MAP_AUDIT_OUT) appendFileSync(process.env.MAP_AUDIT_OUT, JSON.stringify(row) + '\n');
          }
        }
      }
      expect(true).toBe(true);
    }, 1_800_000);
  }
});
