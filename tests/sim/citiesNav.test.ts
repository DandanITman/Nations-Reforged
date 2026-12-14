import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { MAP_KINDS } from '../../src/data/maps';
import { checkPlacement, footprintCells, setFootprint } from '../../src/sim/cities';
import { generateMap } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import { floodFill } from '../../src/sim/nav/connectivity';
import { NavGrid } from '../../src/sim/nav/NavGrid';
import { firstBlockedLeg, repairPath, segmentHitsBox } from '../../src/sim/nav/repair';
import type { Building } from '../../src/sim/types';
import { orderMove } from '../../src/sim/units/orders';
import { stepMovement } from '../../src/sim/units/movement';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';

const world = (map: MapData = flatMap(200)): World => new World(map, { players: PLAYERS, seed: 1 });

function site(w: World, type: BuildingTypeId, x: number, z: number, rot = 0): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner: 0,
    city: -1,
    x,
    z,
    rot,
    state: 'site',
    progress: 0,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
  ...structureDefaults(type),
  };
  w.addBuilding(b);
  return b;
}

/** One movement tick with the start-of-tick copies World.step makes (movement only, no combat or economy). */
function moveTick(w: World): void {
  for (const sq of w.squads) {
    sq.prevAnchor.x = sq.anchor.x;
    sq.prevAnchor.z = sq.anchor.z;
    for (const so of sq.soldiers) {
      so.prevPos.x = so.pos.x;
      so.prevPos.z = so.pos.z;
      so.prevFacing = so.facing;
    }
  }
  stepMovement(w, SIM_DT);
}

/** Every leg of a path (from `from`) crosses only walkable cells. */
function pathWalkable(nav: NavGrid, from: { x: number; z: number }, path: { x: number; z: number }[]): boolean {
  let a = from;
  for (const p of path) {
    if (!nav.lineWalkable(a, p)) return false;
    a = p;
  }
  return true;
}

describe('NavGrid dynamic obstacles', () => {
  it('blocks cells, nests obstacles, restores terrain speed and bumps the version', () => {
    const nav = new NavGrid(10, 10, 2);
    nav.setCell(3, 3, 0.75);
    const i = nav.index(3, 3);
    const j = nav.index(4, 3);
    const v0 = nav.version;
    nav.addObstacle([i, j]);
    expect(nav.version).toBe(v0 + 1);
    expect(nav.cellWalkable(3, 3)).toBe(false);
    expect(nav.hasObstacle(i)).toBe(true);
    expect(nav.terrainSpeed(i)).toBe(191);
    nav.addObstacle([i]);
    nav.removeObstacle([i, j]);
    expect(nav.cellWalkable(3, 3)).toBe(false);
    expect(nav.cellWalkable(4, 3)).toBe(true);
    nav.removeObstacle([i]);
    expect(nav.speed[i]).toBe(191);
    expect(nav.hasObstacle(i)).toBe(false);
    expect(nav.version).toBe(v0 + 4);
    // Removing more than was added is harmless.
    nav.removeObstacle([i]);
    expect(nav.speed[i]).toBe(191);
  });

  it('segment and box tests', () => {
    expect(segmentHitsBox(0, 0, 10, 10, 4, 4, 6, 6)).toBe(true);
    expect(segmentHitsBox(0, 0, 10, 0, 4, 4, 6, 6)).toBe(false);
    expect(segmentHitsBox(5, 0, 5, 3, 4, 4, 6, 6)).toBe(false);
    expect(segmentHitsBox(5, 0, 5, 30, 4, 4, 6, 6)).toBe(true);
  });

  it('repairs only the blocked stretch of a path, or plans it again', () => {
    const nav = new NavGrid(60, 60, 1);
    const from = { x: 5.5, z: 30.5 };
    const path = nav.findPath(from, { x: 55.5, z: 30.5 })!;
    expect(path).toHaveLength(1);
    expect(repairPath(nav, from, path, 0, 0, 60, 60)).toBe('clear');
    // A wall across the straight line: the local repair goes round it and ends at the same goal.
    const cells: number[] = [];
    for (let z = 22; z < 40; z++) for (let x = 28; x < 32; x++) cells.push(nav.index(x, z));
    nav.addObstacle(cells);
    expect(firstBlockedLeg(nav, from, path, 28, 22, 32, 40)).toBe(0);
    // A box that misses the wall leaves the path alone.
    expect(repairPath(nav, from, path, 0, 0, 10, 10)).toBe('clear');
    expect(repairPath(nav, from, path, 28, 22, 32, 40)).toBe('local');
    expect(path[path.length - 1]).toEqual({ x: 55.5, z: 30.5 });
    expect(pathWalkable(nav, from, path)).toBe(true);
    // A goal sealed inside a box: the whole path is planned again to the nearest reachable point.
    const ring: number[] = [];
    for (let z = 0; z < 60; z++) ring.push(nav.index(45, z));
    nav.addObstacle(ring);
    const r = repairPath(nav, from, path, 44, 0, 47, 60);
    expect(r).toBe('full');
    expect(pathWalkable(nav, from, path)).toBe(true);
    expect(path[path.length - 1]!.x).toBeLessThan(45);
  });
});

describe('setFootprint', () => {
  it('blocks the cells under a solid footprint and frees exactly them again', () => {
    const w = world();
    const nav = w.map.nav;
    nav.setCell(nav.cellX(101), nav.cellZ(101), 0.75);
    const before = Uint8Array.from(nav.speed);
    const b = site(w, 'town_hall', 100, 100);
    const v = nav.version;
    setFootprint(w, b, true);
    expect(nav.version).toBe(v + 1);
    const cells = footprintCells(w, b.id);
    // A 12 by 12 m Town Hall centred on a cell corner covers exactly 6 by 6 cells.
    expect(cells).toHaveLength(36);
    for (let cz = 0; cz < nav.rows; cz++) {
      for (let cx = 0; cx < nav.cols; cx++) {
        const inside = Math.abs((cx + 0.5) * 2 - 100) < 6 && Math.abs((cz + 0.5) * 2 - 100) < 6;
        expect(nav.cellWalkable(cx, cz)).toBe(inside ? false : before[nav.index(cx, cz)]! > 0);
      }
    }
    // Blocking twice holds the cells once.
    setFootprint(w, b, true);
    setFootprint(w, b, false);
    expect(Array.from(nav.speed)).toEqual(Array.from(before));
    expect(footprintCells(w, b.id)).toHaveLength(0);
    // Farms never block.
    const f = site(w, 'farm', 60, 60);
    setFootprint(w, f, true);
    expect(Array.from(nav.speed)).toEqual(Array.from(before));
  });

  it('blocks a rotated footprint inside its rectangle', () => {
    const w = world();
    const nav = w.map.nav;
    const b = site(w, 'barracks', 101.3, 99.2, 0.7);
    setFootprint(w, b, true);
    const cells = footprintCells(w, b.id);
    // About the footprint's area in 4 m2 cells.
    expect(cells.length).toBeGreaterThan(((11 * 9) / 4) * 0.8);
    expect(cells.length).toBeLessThan(((11 * 9) / 4) * 1.25);
    const c = Math.cos(0.7);
    const s = Math.sin(0.7);
    for (const i of cells) {
      const x = ((i % nav.cols) + 0.5) * 2 - 101.3;
      const z = (Math.floor(i / nav.cols) + 0.5) * 2 - 99.2;
      expect(Math.abs(x * c - z * s)).toBeLessThanOrEqual(5.5 + 1e-6);
      expect(Math.abs(x * s + z * c)).toBeLessThanOrEqual(4.5 + 1e-6);
    }
  });

  it('pushes soldiers caught inside to walkable ground and re-paths squads crossing the site', () => {
    const w = world();
    const nav = w.map.nav;
    // A squad standing right where the site goes.
    const inside = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    // A squad walking straight through it, and one walking past it.
    const through = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 100 }, Math.PI / 2);
    const past = w.spawnSquad(1, 'jp_yari_ashigaru', { x: 40, z: 160 }, Math.PI / 2);
    orderMove(nav, [through], { kind: 'move', squadIds: [through.id], target: { x: 160, z: 100 }, facing: null, frontage: null });
    orderMove(nav, [past], { kind: 'move', squadIds: [past.id], target: { x: 160, z: 160 }, facing: null, frontage: null });
    expect(through.path).toHaveLength(1);
    const pastPath = past.path.map((p) => ({ ...p }));
    const b = site(w, 'town_hall', 100, 100);
    setFootprint(w, b, true);
    for (const so of inside.soldiers) {
      expect(nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
      expect(so.prevPos).toEqual(so.pos);
      // Pushed out to the edge, not far away.
      expect(Math.max(Math.abs(so.pos.x - 100), Math.abs(so.pos.z - 100))).toBeLessThan(10);
    }
    expect(nav.isWalkable(inside.anchor.x, inside.anchor.z)).toBe(true);
    expect(through.path.length).toBeGreaterThan(1);
    expect(pathWalkable(nav, through.anchor, through.path)).toBe(true);
    expect(through.path[through.path.length - 1]).toEqual({ x: 160, z: 100 });
    expect(past.path).toEqual(pastPath);
  });

  it('walks a squad round a site placed across its route without a soldier entering it', () => {
    const w = world();
    const nav = w.map.nav;
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 100 }, Math.PI / 2);
    orderMove(nav, [sq], { kind: 'move', squadIds: [sq.id], target: { x: 160, z: 100 }, facing: Math.PI / 2, frontage: null });
    for (let t = 0; t < 40; t++) moveTick(w);
    const b = site(w, 'barracks', 100, 100, 0.3);
    setFootprint(w, b, true);
    const blocked = new Set(footprintCells(w, b.id));
    let t = 0;
    for (; t < 2400 && (sq.moving || sq.path.length > 0); t++) {
      moveTick(w);
      for (const so of sq.soldiers) expect(blocked.has(nav.index(nav.cellX(so.pos.x), nav.cellZ(so.pos.z)))).toBe(false);
      expect(blocked.has(nav.index(nav.cellX(sq.anchor.x), nav.cellZ(sq.anchor.z)))).toBe(false);
    }
    expect(t).toBeLessThan(2400);
    expect(Math.hypot(sq.anchor.x - 160, sq.anchor.z - 100)).toBeLessThan(1);
  });

  it.each(['classic', ...MAP_KINDS] as const)('never cuts the map apart: placed buildings keep every walkable cell reachable (%s)', (kind) => {
    const map = kind === 'classic' ? generateMap(42) : generateMap(42, { width: 640, depth: 640, kind, players: 2 });
    const w = world(map);
    const st = map.starts[0]!;
    // A capital with a wide territory so buildings can crowd the start and the land around it.
    const th = site(w, 'town_hall', st.x, st.z);
    setFootprint(w, th, true);
    w.addCity({
      id: 1, owner: 0, name: 'Kyo', x: st.x, z: st.z, level: 5, capital: true, radius: 150,
      townHall: th.id, region: 0, farmSlots: [], founded: 0,
    ...cityDefaults(),
    });
    th.city = 1;
    w.territory.rebuild(w.cities);
    const types: BuildingTypeId[] = ['barracks', 'woodcutter', 'library', 'market', 'temple', 'barracks', 'mine'];
    let placed = 0;
    let seed = 7;
    const rnd = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 4294967296;
    };
    for (let k = 0; k < 4000 && placed < 60; k++) {
      const type = types[k % types.length]!;
      const x = st.x + (rnd() - 0.5) * 280;
      const z = st.z + (rnd() - 0.5) * 280;
      const rot = rnd() * Math.PI * 2;
      if (!checkPlacement(w, 0, type, x, z, rot).ok) continue;
      const b = site(w, type, x, z, rot);
      b.city = 1;
      setFootprint(w, b, true);
      placed++;
    }
    expect(placed).toBeGreaterThan(30);
    const nav = map.nav;
    const mark = new Uint8Array(nav.cols * nav.rows);
    const reached = floodFill(nav, nav.cellX(map.starts[1]!.x), nav.cellZ(map.starts[1]!.z), mark);
    let walkable = 0;
    for (const s of nav.speed) if (s > 0) walkable++;
    expect(reached).toBe(walkable);
  }, 60_000);
});
