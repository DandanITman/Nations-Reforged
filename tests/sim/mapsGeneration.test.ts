import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, MAP_KINDS, MAP_SIDE } from '../../src/data/maps';
import { createMatch } from '../../src/game/match';
import type { GameOptions } from '../../src/game/Game';
import { checkReplay, checkSnapshot } from '../../src/save/check';
import { generateMapWithInfo } from '../../src/sim/map/generate';
import { terrainAt } from '../../src/sim/map/heightfield';
import { TerrainKind } from '../../src/sim/map/types';
import type { MapData } from '../../src/sim/map/types';
import { floodFill } from '../../src/sim/nav/connectivity';
import { roomGrid, roomShare } from './mapRoom';

function fingerprint(map: MapData): string {
  const { nav, heights, kinds, ...data } = map;
  return createHash('sha256').update(JSON.stringify(data)).update(new Uint8Array(heights.buffer)).update(kinds).update(nav.speed).digest('hex');
}

const LEGACY = {
  nileValley: '376bcb3519c544cb243c429ee129127ba5d6855d8fee3097b170e1ce2ceba88a',
  mountainPasses: '79d07703bdc11738acf2bd661c3224f14ce7432d9b9333f65bd1c5072280735e',
  goldenBasin: '121d4ea7141c29b6c5ffa0d03ef4b47510e9428eba380190937929ad55b5d715',
  twinRivers: '4f6fcb951dff13197d66480cfacf929c83e1f9df24b430e3888c35096ccf71d4',
  openPlains: 'd327f43f398d0ff66664241ed998bb448bad744515c434963cfdcdc45e43ccff',
  rollingHills: '280b27e46aa8d87a2554398d569399153b0f00fd37e3419f888025fcc7201442',
  lakelands: '6413e4e664667b34df9265e093da070fdb4e41fa467ab1e9ef8461354acd181d',
  desert: '0ceb65095ecd28850761f2405d0c321d636283d0ff71d981542da0df5e8f5941',
};

it('keeps unversioned legacy maps unchanged for existing saves', () => {
  for (const kind of MAP_KINDS) {
    const { map } = generateMapWithInfo(1337, { kind, width: 520, depth: 520, players: 2 });
    expect(fingerprint(map), kind).toBe(LEGACY[kind]);
  }
}, 60000);

describe('varied battlefields', () => {
  for (const kind of MAP_KINDS) {
    it(`${kind}: every size and player count retains connected, buildable, supplied starts`, () => {
      for (const [size, side] of Object.entries(MAP_SIDE)) {
        for (const players of [2, 3, 4]) {
          const seed = [0, 424242, 4294967295][players - 2]!;
          const { map, info } = generateMapWithInfo(seed, { kind, width: side, depth: side, players, generation: 2 });
          const label = `${kind} ${size} ${players}p seed ${seed}`;
          expect(info.attempt, `${label}: ${info.rerolls.join(', ')}`).toBeLessThan(4);
          const mark = new Uint8Array(map.nav.speed.length);
          const first = map.starts[0]!;
          const reached = floodFill(map.nav, map.nav.cellX(first.x), map.nav.cellZ(first.z), mark);
          expect(reached, label).toBe(map.nav.speed.reduce((n, v) => n + (v > 0 ? 1 : 0), 0));
          const reachable = (x: number, z: number): boolean => mark[map.nav.index(map.nav.cellX(x), map.nav.cellZ(z))] === 1;
          const room = roomGrid(map);
          const shares: number[] = [];
          for (const [p, start] of map.starts.entries()) {
            expect(reachable(start.x, start.z), label).toBe(true);
            expect(map.nav.findPath(first, start), label).not.toBeNull();
            for (const other of map.starts) if (other !== start) expect(Math.hypot(other.x - start.x, other.z - start.z), label).toBeGreaterThan(250);
            const share = roomShare(room, start.x, start.z, 90);
            shares.push(share);
            expect(share, label).toBeGreaterThan(0.6);
            const kit = info.starts[p]!;
            expect([kit.x, kit.z], label).toEqual([start.x, start.z]);
            expect(reachable(kit.woodcutter.x, kit.woodcutter.z), label).toBe(true);
            expect(map.trees.filter((t) => Math.hypot(t.x - kit.woodcutter.x, t.z - kit.woodcutter.z) < 25).length, label).toBeGreaterThanOrEqual(8);
            for (const resource of ['stone', 'metal']) {
              expect(map.deposits.some((d) => d.kind === resource && Math.hypot(d.x - start.x, d.z - start.z) >= 35 && Math.hypot(d.x - start.x, d.z - start.z) <= 55), `${label} ${resource}`).toBe(true);
            }
          }
          expect(Math.max(...shares) / Math.min(...shares), label).toBeLessThan(1.15);
          for (const d of map.deposits) expect(reachable(d.x, d.z), `${label} ${d.kind}`).toBe(true);
          for (const s of map.sites) if (s.kind !== 'dam') expect(reachable(s.x, s.z), `${label} ${s.kind}`).toBe(true);
          for (const c of info.crossings) {
            expect(reachable(c.x, c.z), `${label} ford`).toBe(true);
            expect(terrainAt(map, c.x, c.z), label).toBe(TerrainKind.Shallow);
          }
          if (map.flood !== null) {
            const dam = map.sites.find((s) => s.kind === 'dam')!;
            expect([map.flood.damX, map.flood.damZ], label).toEqual([dam.x, dam.z]);
            expect(map.flood.vertices.every((v) => v >= 0 && v < map.heights.length), label).toBe(true);
          }
        }
      }
    }, 120000);
  }

  it('varies actual starting geometry and terrain, and repeats a given seed exactly', () => {
    const options = { kind: 'nileValley' as const, width: 640, depth: 640, players: 2, generation: 2 as const };
    const maps = [1, 2, 3, 4].map((seed) => generateMapWithInfo(seed, options).map);
    const starts = maps.map((m) => JSON.stringify(m.starts));
    const spacing = maps.map((m) => Math.round(Math.hypot(m.starts[1]!.x - m.starts[0]!.x, m.starts[1]!.z - m.starts[0]!.z)));
    expect(new Set(starts).size).toBe(4);
    expect(new Set(spacing).size).toBeGreaterThan(2);
    expect(fingerprint(generateMapWithInfo(1, options).map)).toBe(fingerprint(maps[0]!));
  }, 60000);

  it('preserves generation selection through a save replay, including old options without it', () => {
    for (const generation of [undefined, 2] as const) {
      const options: GameOptions = { seed: 73, mode: 'skirmish', debug: false, rules: { ...DEFAULT_RULES, size: 'small' }, mapGeneration: generation };
      const { world } = createMatch(options);
      for (let tick = 0; tick < 80; tick++) world.step();
      const result = checkReplay(checkSnapshot(world, JSON.parse(JSON.stringify(options)) as GameOptions));
      expect(result.ok, `generation ${generation}: ${result.diff.join(', ')}`).toBe(true);
      expect(result.mismatches).toBe(0);
    }
  }, 60000);

  it('retains requested dimensions when a rectangular map changes orientation', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { map } = generateMapWithInfo(seed, { kind: 'openPlains', width: 640, depth: 520, players: 2, generation: 2 });
      expect([map.width, map.depth]).toEqual([640, 520]);
      expect([map.hw, map.hd]).toEqual([161, 131]);
      expect([map.nav.cols, map.nav.rows]).toEqual([320, 260]);
    }
  }, 60000);
});
