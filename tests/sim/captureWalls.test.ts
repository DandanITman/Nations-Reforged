// The capture square of a walled city (docs/TECH.md section 30): only soldiers standing inside the
// city's wall rings count; a breach does not move the ring; a ring with no standing piece is gone; a
// Roomy ring that holds the whole square needs no soldier by soldier test.

import { describe, expect, it } from 'vitest';
import { CAPTURE } from '../../src/data/forts';
import { planFarmSlots } from '../../src/sim/cities';
import { inSquare } from '../../src/sim/capture';
import { captureOf } from '../../src/sim/capture/state';
import { applyFortCommand, cityInside, insideAt, terrainChanged } from '../../src/sim/forts';
import { circleSide } from '../../src/sim/forts/inside';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, makeWorld, rich, shapedMap } from './fortsHelpers';

const PIECES = new Set(['wall', 'gate', 'tower']);

/** Player 1's second city at (150, 200) inside a finished ring whose towers and Town Hall do not shoot. */
function walled(layout: 'tight' | 'roomy'): { world: World; city: City; pieces: Building[] } {
  const world = makeWorld(flat(400));
  addCity(world, 0, 330, 60);
  addCity(world, 1, 330, 330);
  const city = addCity(world, 1, 150, 200, 0, false);
  addBuilding(world, 'barracks', 1, city.id, 168, 196);
  addBuilding(world, 'market', 1, city.id, 134, 194);
  addBuilding(world, 'library', 1, city.id, 152, 180);
  city.farmSlots = planFarmSlots(world, city);
  city.level = 5;
  rich(world, 1);
  applyFortCommand(world, { kind: 'fortify', player: 1, city: city.id, layout });
  const pieces = world.buildings.filter((b) => b.city === city.id && PIECES.has(b.type));
  expect(pieces.length).toBeGreaterThan(0);
  for (const b of pieces) {
    b.state = b.type === 'tower' ? 'site' : 'done';
    b.integrity = b.maxIntegrity;
  }
  world.getBuilding(city.townHall)!.state = 'site';
  world.step();
  return { world, city, pieces };
}

function run(world: World, seconds: number): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = world.events.lastSeq;
  for (let t = 0; t < Math.round(seconds * 20); t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push(e));
  }
  return log;
}

const starts = (log: SimEvent[]): SimEvent[] => log.filter((e) => e.kind === 'captureStart');

/** The south wall piece (the side away from the gates in these fixtures) and a spot 3 m out from it. */
function outside(world: World, pieces: Building[]): { wall: Building; x: number; z: number } {
  const walls = pieces.filter((b) => b.type === 'wall' && b.w > 4 && Math.cos(b.rot) > 0.9);
  walls.sort((a, b) => Math.abs(a.x - 150) - Math.abs(b.x - 150) || a.id - b.id);
  const wall = walls[0]!;
  const out = wall.d * 0.5 + 3;
  return { wall, x: wall.x + Math.sin(wall.rot) * out, z: wall.z + Math.cos(wall.rot) * out };
}

/** Infantry of player 0 at (x, z), facing `facing`, standing their ground. */
function infantry(world: World, x: number, z: number, facing: number): Squad {
  const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x, z }, facing);
  sq.stance = 'standGround';
  return sq;
}

const inCircle = (city: City, world: World, x: number, z: number): boolean => {
  const th = world.getBuilding(city.townHall)!;
  return Math.hypot(x - th.x, z - th.z) <= CAPTURE.squareRadius;
};

describe('the square of a walled city', () => {
  it('counts only soldiers inside the ring: men at the wall foot do not capture, men inside do', () => {
    const { world, city, pieces } = walled('tight');
    const region = cityInside(world, city)!;
    expect(region).not.toBeNull();
    const th = world.getBuilding(city.townHall)!;
    expect(insideAt(region, th.x, th.z + th.d * 0.5 + 2)).toBe(true);
    expect(insideAt(region, th.x, th.z + 60)).toBe(false);
    // The ring is close: part of the square circle lies outside the walls.
    expect(captureOf(world).cities.get(city.id)!.clip).toBe(region);

    const spot = outside(world, pieces);
    expect(inCircle(city, world, spot.x, spot.z)).toBe(true);
    expect(insideAt(region, spot.x, spot.z)).toBe(false);
    expect(inSquare(world, city, spot.x, spot.z)).toBe(false);
    const out = infantry(world, spot.x, spot.z, spot.wall.rot + Math.PI);
    let log = run(world, 3);
    const alive = out.soldiers.filter((s) => s.alive);
    expect(alive.some((s) => inCircle(city, world, s.pos.x, s.pos.z))).toBe(true);
    expect(alive.every((s) => !insideAt(region, s.pos.x, s.pos.z))).toBe(true);
    expect(starts(log)).toHaveLength(0);
    expect(city.capture).toBe(0);

    // Men at the Town Hall door are inside: the bar fills.
    const door = { x: th.x, z: th.z + th.d * 0.5 + 3 };
    expect(inSquare(world, city, door.x, door.z)).toBe(true);
    infantry(world, door.x, door.z, Math.PI);
    log = run(world, 3);
    expect(starts(log)).toHaveLength(1);
    expect(city.capturer).toBe(0);
    expect(city.capture).toBeGreaterThan(0);
  });

  it('a breach does not move the ring; a ring with no standing piece is gone', () => {
    const { world, city, pieces } = walled('tight');
    const region = cityInside(world, city)!;
    const spot = outside(world, pieces);
    razeBuilding(world, spot.wall);
    run(world, 0.5);
    // Same pieces, same ring: the region is the cached one.
    expect(cityInside(world, city)).toBe(region);
    infantry(world, spot.x, spot.z, spot.wall.rot + Math.PI);
    const log = run(world, 3);
    expect(starts(log)).toHaveLength(0);
    expect(city.capture).toBe(0);
    // Every piece razed: no walls, the square is the plain circle again.
    for (const b of pieces) razeBuilding(world, b);
    expect(cityInside(world, city)).toBeNull();
    expect(inSquare(world, city, spot.x, spot.z)).toBe(true);
    const after = run(world, 3);
    expect(starts(after)).toHaveLength(1);
    expect(captureOf(world).cities.get(city.id)!.region).toBeNull();
  });

  it('a Roomy ring holds the whole square: the plain circle count stands', () => {
    const { world, city } = walled('roomy');
    const cap = captureOf(world).cities.get(city.id)!;
    expect(cap.region).not.toBeNull();
    expect(cap.clip).toBeNull();
    const th = world.getBuilding(city.townHall)!;
    infantry(world, th.x, th.z + th.d * 0.5 + 3, Math.PI);
    const log = run(world, 3);
    expect(starts(log)).toHaveLength(1);
  });

  it('settles whole circles wholly inside or outside the walls correctly', () => {
    const { world, city } = walled('tight');
    const region = cityInside(world, city)!;
    let inside = 0;
    let outside = 0;
    for (let x = 100; x <= 200; x += 3) {
      for (let z = 150; z <= 250; z += 3) {
        for (const r of [1, 3, 6]) {
          const side = circleSide(region, x, z, r);
          if (side === 0) continue;
          if (side > 0) inside++;
          else outside++;
          // Every point of the circle agrees.
          for (let a = 0; a < 16; a++) {
            for (const f of [0, 0.5, 1]) {
              const px = x + Math.sin((a / 16) * Math.PI * 2) * r * f;
              const pz = z + Math.cos((a / 16) * Math.PI * 2) * r * f;
              expect(insideAt(region, px, pz), `${x},${z} r ${r}`).toBe(side > 0);
            }
          }
        }
      }
    }
    expect(inside).toBeGreaterThan(20);
    expect(outside).toBeGreaterThan(20);
  });

  it('a ring with water as its back wall keeps the ground far past its last piece', () => {
    // A round island joined to the west by a neck: Teikaku walls the neck and leaves the shore open.
    const neck = (24 * Math.PI) / 180;
    const world = makeWorld(
      shapedMap(400, (x, z) => {
        const dx = x - 200;
        const dz = z - 200;
        return Math.hypot(dx, dz) < 48 || Math.abs(Math.abs(Math.atan2(dz, dx)) - Math.PI) < neck ? 5 : -1;
      }),
    );
    world.player(0).age = 3;
    const city = addCity(world, 0, 200, 200, 0, false);
    addBuilding(world, 'barracks', 0, city.id, 218, 196);
    addBuilding(world, 'market', 0, city.id, 184, 194);
    addBuilding(world, 'library', 0, city.id, 202, 180);
    city.farmSlots = planFarmSlots(world, city);
    city.level = 5;
    rich(world, 0);
    applyFortCommand(world, { kind: 'fortify', player: 0, city: city.id, layout: 'teikaku' });
    const pieces = world.buildings.filter((b) => b.city === city.id && PIECES.has(b.type));
    expect(pieces.length).toBeGreaterThan(0);
    for (const b of pieces) b.state = 'done';
    world.step();
    const region = cityInside(world, city);
    expect(region).not.toBeNull();
    // Every piece stands on the west side; the east shore, 40 m past the last of them, is inside.
    const east = Math.max(...pieces.map((b) => b.x));
    expect(east).toBeLessThan(200);
    expect(insideAt(region!, 238, 200)).toBe(true);
    expect(insideAt(region!, 200, 238)).toBe(true);
    // West of the walls, on the neck, is outside.
    const west = Math.min(...pieces.map((b) => b.x));
    expect(insideAt(region!, west - 6, 200)).toBe(false);
    expect(inSquare(world, city, 210, 205)).toBe(true);
  });

  it('is cached until the rings or the terrain change', () => {
    const { world, city } = walled('tight');
    const a = cityInside(world, city)!;
    expect(cityInside(world, city)).toBe(a);
    terrainChanged(world);
    const b = cityInside(world, city)!;
    expect(b).not.toBe(a);
    expect(b.count).toBe(a.count);
    expect(Array.from(b.mask)).toEqual(Array.from(a.mask));
    // A city without walls has no region.
    const plain = world.cities.find((c) => c.owner === 0)!;
    expect(cityInside(world, plain)).toBeNull();
  });
});
