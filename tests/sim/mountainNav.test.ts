// Pathfinding on the generated maps (play-test round 8: "path finding on the mountain map is messed
// up"). Every start reaches every other start, every region, city-state, neutral fort, signal tower,
// the gold mine and both mouths of every pass, on foot, mounted (the heavy flag, with the owner's
// gates) and for engines (the heavy flag), by a sane path that ends on the goal. Squads ordered
// through a pass arrive about as fast as across open ground.

import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/core/math';
import { MAP_KINDS, MAP_SIDE, type MapKind, type MapSize } from '../../src/data/maps';
import { generateMapWithInfo, type MapGenInfo } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import type { NavGrid } from '../../src/sim/nav/NavGrid';
import type { Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const SIZES: MapSize[] = ['small', 'normal', 'large'];
const SLOW = 300_000;

type Gen = { map: MapData; info: MapGenInfo };
const gen = (kind: MapKind, players: number, size: MapSize, seed: number): Gen =>
  generateMapWithInfo(seed, { width: MAP_SIDE[size], depth: MAP_SIDE[size], kind, players });

/** The three nav layers: on foot, mounted (heavy, the start owner's gates open) and engines (heavy). */
const LAYERS = [
  { name: 'foot', heavy: false, owned: false },
  { name: 'cavalry', heavy: true, owned: true },
  { name: 'engines', heavy: true, owned: false },
] as const;

interface Target {
  name: string;
  x: number;
  z: number;
}

/** Everything a start must reach: the other starts, regions, the sites armies march to, both mouths of every pass. */
function targets({ map, info }: Gen): Target[] {
  const out: Target[] = [];
  map.starts.forEach((s, i) => out.push({ name: `start ${i}`, x: s.x, z: s.z }));
  map.regions.forEach((r, i) => out.push({ name: `region ${i} ${r.name}`, x: r.x, z: r.z }));
  for (const s of map.sites) {
    if (s.kind === 'cityState' || s.kind === 'neutralFort' || s.kind === 'signalTower' || s.kind === 'goldMine') out.push({ name: s.kind, x: s.x, z: s.z });
  }
  info.passes.forEach((p, k) => {
    for (const sg of [-1, 1]) {
      const off = (p.halfLength + 25) * sg;
      out.push({ name: `pass ${k} mouth ${sg}`, x: p.x + p.ax * off, z: p.z + p.az * off });
    }
  });
  return out;
}

function pathLength(from: Vec2, path: readonly Vec2[]): number {
  let len = 0;
  let prev = from;
  for (const q of path) {
    len += Math.hypot(q.x - prev.x, q.z - prev.z);
    prev = q;
  }
  return len;
}

/**
 * From every start to every target on every layer: a path that ends within 3 m of the target (or of
 * the open ground the target stands on), every leg walkable, not much longer than the straight line.
 */
function checkReach(g: Gen, label: string, all: boolean): void {
  const { map } = g;
  const nav: NavGrid = map.nav;
  const goals = targets(g);
  for (const layer of all ? LAYERS : LAYERS.slice(0, 1)) {
    map.starts.forEach((st, p) => {
      nav.heavy = layer.heavy;
      nav.mover = layer.owned ? p : -1;
      for (const t of goals) {
        const l = `${label} ${layer.name} start ${p} to ${t.name} at ${t.x.toFixed(0)},${t.z.toFixed(0)}`;
        const straight = Math.hypot(t.x - st.x, t.z - st.z);
        if (straight < 1) continue;
        const path = nav.findPath(st, t);
        expect(path, l).not.toBeNull();
        const end = path![path!.length - 1]!;
        expect(Math.hypot(end.x - t.x, end.z - t.z), l).toBeLessThan(3);
        let prev: Vec2 = st;
        for (const q of path!) {
          expect(nav.lineWalkable(prev, q), l).toBe(true);
          prev = q;
        }
        const len = pathLength(st, path!);
        if (t.name.startsWith('start')) expect(len / straight, l).toBeLessThan(1.25);
        else expect(len, l).toBeLessThan(straight * 1.6 + 60);
      }
    });
  }
  nav.heavy = false;
  nav.mover = -1;
}

/** 8 squads of every kind (foot, archers, cavalry, a gun) in a box at `from`, ordered to `to`. */
const GROUP = ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_sohei', 'jp_bushi_archer', 'jp_bushi_archer', 'jp_mounted_samurai', 'jp_mounted_samurai', 'en_saker'];

/** Seconds until every squad of the group stands still within 70 m of `to`, or Infinity after `limit` s. */
function march(map: MapData, players: number, from: Vec2, to: Vec2, limit: number): number {
  const ps = Array.from({ length: players }, (_, i) => ({ ...PLAYERS[i % 2]!, id: i }));
  const world = new World(map, { players: ps, seed: 1 });
  const f = Math.atan2(to.x - from.x, to.z - from.z);
  const squads: Squad[] = GROUP.map((type, i) => {
    const lx = ((i % 4) - 1.5) * 20;
    const lz = -Math.floor(i / 4) * 16;
    const x = from.x + lx * Math.cos(f) + lz * Math.sin(f);
    const z = from.z - lx * Math.sin(f) + lz * Math.cos(f);
    return world.spawnSquad(0, type, map.nav.nearestWalkable({ x, z }, 30) ?? from, f);
  });
  world.issue({ kind: 'move', squadIds: squads.map((s) => s.id), target: to, facing: f, frontage: null });
  for (let t = 0; t < limit; t += SIM_DT) {
    world.step(SIM_DT);
    if (squads.every((s) => !s.moving && Math.hypot(s.anchor.x - to.x, s.anchor.z - to.z) < 70)) return t + SIM_DT;
  }
  return Infinity;
}

describe('Mountain Passes pathfinding', { timeout: SLOW }, () => {
  it('reaches every start, region, site and pass mouth from every start on every nav layer', () => {
    for (const size of SIZES) {
      for (const players of [2, 3, 4]) {
        for (const seed of [1, 2, 3]) checkReach(gen('mountainPasses', players, size, seed), `mountainPasses ${players}p ${size} seed ${seed}`, true);
      }
    }
  });

  it('marches a mixed group through a pass about as fast as across open ground', () => {
    // The same group over the same distance on a flat map.
    const flat = flatMap(640);
    const reference = march(flat, 2, { x: 320, z: 170 }, { x: 320, z: 330 }, 300);
    expect(reference).toBeLessThan(150);
    for (const [size, players, seed] of [['small', 4, 1], ['normal', 3, 2], ['large', 2, 3]] as const) {
      const { map, info } = gen('mountainPasses', players, size, seed);
      for (let k = 0; k < info.passes.length; k++) {
        const p = info.passes[k]!;
        // From well out of one mouth to well out of the other: about 160 m, the reference distance.
        const off = Math.max(p.halfLength + 45, 80);
        const from = { x: p.x - p.ax * off, z: p.z - p.az * off };
        const to = { x: p.x + p.ax * off, z: p.z + p.az * off };
        const time = march(map, players, from, to, 300);
        const label = `${size} ${players}p seed ${seed} pass ${k}`;
        expect(time, label).toBeLessThan(reference * (Math.hypot(to.x - from.x, to.z - from.z) / 160) * 1.3 + 10);
      }
    }
  });
});

describe('pathfinding on every map kind', { timeout: SLOW }, () => {
  it('reaches every start, region and site from every start on foot (every layer on normal maps)', () => {
    for (const kind of MAP_KINDS) {
      if (kind === 'mountainPasses') continue;
      for (const size of SIZES) {
        for (const players of [2, 3, 4]) checkReach(gen(kind, players, size, 1), `${kind} ${players}p ${size} seed 1`, size === 'normal');
      }
    }
  });
});
