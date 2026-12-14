// Main menu backdrop (play-test round 11, titlescreen): the Roman town laid out by direct sim calls, the
// loop round it and the legion column marching it. Sim only (the Backdrop itself needs WebGL).

import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../src/data/buildings';
import { MAP_SIDE } from '../src/data/maps';
import { PLAYER_COLORS, type PlayerInfo } from '../src/data/players';
import { COLUMN_HIGH, COLUMN_LOW, Column, legClear, loopAround, MARCH_PACE, MarchLoop } from '../src/menu/backdropMarch';
import { buildTown, TOWN_AGE, townSite } from '../src/menu/backdropTown';
import { pointInRect } from '../src/sim/cities/geometry';
import { townsfolkOf } from '../src/sim/economy';
import { generateMap } from '../src/sim/map/generate';
import { SIM_DT, World } from '../src/sim/World';

const SEEDS = [4207, 1337, 90210, 2718, 31415];

function scene(seed: number): { world: World; ms: number; hall: { x: number; z: number } } {
  const t0 = performance.now();
  const players: PlayerInfo[] = [
    { id: 0, name: 'Roma', nation: 'rome', color: PLAYER_COLORS[1]!, isHuman: true },
    { id: 1, name: 'None', nation: 'england', color: PLAYER_COLORS[0]!, isHuman: false },
  ];
  const side = MAP_SIDE.small;
  const map = generateMap(seed, { width: side, depth: side, kind: 'openPlains', players: 2 });
  const world = new World(map, { players, seed });
  const site = townSite(world, 0);
  const town = buildTown(world, 0, site.x, site.z, site.rot, 10);
  const ms = performance.now() - t0;
  return { world, ms, hall: { x: town.hall.x, z: town.hall.z } };
}

/** True when (x, z) lies inside the footprint of any solid building. */
function inSolid(world: World, x: number, z: number): boolean {
  for (const b of world.buildings) {
    if (!BUILDINGS[b.type].solid || b.state === 'razed') continue;
    if (pointInRect(x, z, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, 0)) return true;
  }
  return false;
}

describe('backdrop town', () => {
  it('lays out a finished, walled Roman capital at a high level, quickly', () => {
    for (const seed of SEEDS) {
      const { world, ms } = scene(seed);
      const city = world.cities[0]!;
      expect(world.player(0).age).toBe(TOWN_AGE);
      expect(city.level, `seed ${seed}`).toBeGreaterThanOrEqual(4);
      const own = world.buildings.filter((b) => b.owner === 0);
      expect(own.every((b) => b.state === 'done'), `seed ${seed}`).toBe(true);
      const types = new Set(own.map((b) => b.type));
      for (const t of ['town_hall', 'temple', 'market', 'barracks', 'stable', 'house', 'farm', 'wall', 'tower']) expect(types.has(t as never), `seed ${seed} ${t}`).toBe(true);
      expect(ms, `seed ${seed} build ms`).toBeLessThan(1500);
    }
  });
});

describe('backdrop march', () => {
  it('loops clear of the town and the column walks it at a walking pace, in order, never through a building', () => {
    for (const seed of SEEDS) {
      const { world, hall } = scene(seed);
      // Let the walls go onto the nav grid.
      world.step(SIM_DT);
      const pts = loopAround(world, 0, hall.x, hall.z);
      const loop = new MarchLoop(pts);
      for (const p of pts) expect(inSolid(world, p.x, p.z), `seed ${seed} loop point`).toBe(false);
      world.map.nav.mover = 0;
      // Every leg walkable straight down its middle; nearly all wide open for a squad's block.
      const next = (i: number): { x: number; z: number } => pts[(i + 1) % pts.length]!;
      const walkable = pts.filter((p, i) => world.map.nav.lineWalkableXZ(p.x, p.z, next(i).x, next(i).z)).length;
      const open = pts.filter((p, i) => legClear(world, p, next(i))).length;
      world.map.nav.mover = -1;
      expect(walkable, `seed ${seed} walkable legs`).toBe(pts.length);
      expect(open / pts.length, `seed ${seed} open legs`).toBeGreaterThan(0.8);
      expect(loop.length).toBeGreaterThan(150);
      const column = new Column(world, loop, 0, COLUMN_HIGH, 0);
      expect(column.squads.map((s) => s.type.id)).toEqual(COLUMN_HIGH);
      const start = column.headS;
      let running = 0;
      let samples = 0;
      const seconds = 60;
      for (let t = 0; t < seconds / SIM_DT; t++) {
        world.step(SIM_DT);
        column.step(SIM_DT);
        if (t % 20 !== 0) continue;
        for (const sq of column.squads) {
          expect(inSolid(world, sq.anchor.x, sq.anchor.z), `seed ${seed} squad ${sq.type.id} in a building`).toBe(false);
          for (const so of sq.soldiers) {
            samples++;
            if (so.gait === 'run') running++;
          }
        }
      }
      const walked = column.headS - start;
      expect(walked, `seed ${seed} head walked`).toBeGreaterThan(seconds * MARCH_PACE * 0.6);
      expect(walked, `seed ${seed} head walked`).toBeLessThan(seconds * MARCH_PACE * 1.3);
      // Still in column order, none lost far behind.
      const ss = (column as unknown as { marchers: { s: number }[] }).marchers.map((m) => m.s);
      for (let i = 1; i < ss.length; i++) {
        expect(ss[i]!, `seed ${seed} order`).toBeLessThan(ss[i - 1]!);
        expect(ss[i - 1]! - ss[i]!, `seed ${seed} gap`).toBeLessThan(20);
      }
      expect(running / samples, `seed ${seed} share running`).toBeLessThan(0.1);
    }
  });

  it('a short column for low quality starts with the general at its head', () => {
    const { world, hall } = scene(SEEDS[0]!);
    world.step(SIM_DT);
    const loop = new MarchLoop(loopAround(world, 0, hall.x, hall.z));
    const column = new Column(world, loop, 0, COLUMN_LOW, 10);
    expect(column.squads[0]!.type.id).toBe('ro_caesar');
    expect(column.squads[1]!.type.id).toBe('ro_legate');
    expect(column.squads.length).toBe(COLUMN_LOW.length);
  });

  it('houses bring their townsfolk out', () => {
    const { world } = scene(SEEDS[1]!);
    for (let t = 0; t < 200; t++) world.step(SIM_DT);
    expect((townsfolkOf(world) ?? []).length).toBeGreaterThan(0);
  });
});
