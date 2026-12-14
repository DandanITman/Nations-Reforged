// Play-test round 14 (surround): men sent at a building spread round its footprint, on all four sides and in
// rings, several squads sharing the rings, instead of one clump on the side they came from.

import { describe, expect, it, vi } from 'vitest';
import { setFootprint } from '../../src/sim/cities/footprint';
import { ringOut, ringPlace, ringPoint, surroundSpot } from '../../src/sim/combat/surround';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';

// The Town Hall does not shoot here: the men are counted without losses.
vi.mock('../../src/sim/combat/structureFire', async (orig) => ({ ...(await orig<object>()), stepStructureFire: () => undefined }));

/** A finished building of `owner`, blocking its cells, that the attackers cannot burn down here. */
function building(world: World, owner: number, type: 'town_hall' | 'market', x: number, z: number, rot = 0): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot,
    state: 'done',
    progress: 0,
    integrity: 0,
    maxIntegrity: 0,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  world.addBuilding(b);
  setFootprint(world, b, true);
  b.integrity = b.maxIntegrity = 1e6;
  return b;
}

/** A finished, shielded Town Hall of `owner` with its city (so the men round it never capture it). */
function townHall(world: World, owner: number, x: number, z: number, rot = 0): Building {
  const b = building(world, owner, 'town_hall', x, z, rot);
  const city: City = { id: world.newCityId(), owner, name: 'Test', x, z, level: 1, capital: false, radius: 0, townHall: b.id, region: -1, farmSlots: [], founded: 0, ...cityDefaults() };
  city.shieldUntil = Infinity;
  world.addCity(city);
  b.city = city.id;
  return b;
}

/** `n` squads of `type` for player 0 in a line south of `b`, ordered at it. */
function attackers(world: World, b: Building, n: number, type = 'jp_hoko_spear'): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < n; i++) out.push(world.spawnSquad(0, type, { x: b.x + (i - (n - 1) / 2) * 12, z: b.z - 30 - b.d / 2 }, 0));
  world.issue({ kind: 'attackBuilding', squadIds: out.map((s) => s.id), target: b.id });
  return out;
}

/** Side of `b` (0 +z, 1 +x, 2 -z, 3 -x, footprint-local) the point faces, by the axis it stands out farthest along. */
function sideOf(b: Building, x: number, z: number): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = (x - b.x) * c - (z - b.z) * s;
  const dz = (x - b.x) * s + (z - b.z) * c;
  const ex = Math.abs(dx) - b.w / 2;
  const ez = Math.abs(dz) - b.d / 2;
  if (ez >= ex) return dz >= 0 ? 0 : 2;
  return dx >= 0 ? 1 : 3;
}

/** Distance from (x, z) to `b`'s footprint, 0 inside. */
function gapTo(b: Building, x: number, z: number): number {
  const c = Math.cos(b.rot ?? 0);
  const s = Math.sin(b.rot ?? 0);
  const ox = Math.max(0, Math.abs((x - b.x) * c - (z - b.z) * s) - b.w / 2);
  const oz = Math.max(0, Math.abs((x - b.x) * s + (z - b.z) * c) - b.d / 2);
  return Math.hypot(ox, oz);
}

const alive = (list: Squad[]) => list.flatMap((sq) => sq.soldiers.filter((so) => so.alive));

describe('surround', () => {
  it('a place round the ring and the point there agree all the way round', () => {
    const hw = 6;
    const hd = 4;
    const off = 2.5;
    const L = 2 * (hw * 2 + hd * 2) + Math.PI * 2 * off;
    for (let t = 0.05; t < L; t += 0.37) {
      ringPoint(hw, hd, off, t);
      // On the ring: `off` out from the footprint, the outward direction a unit vector.
      expect(gapTo({ x: 0, z: 0, w: hw * 2, d: hd * 2 } as Building, ringOut.lx, ringOut.lz)).toBeCloseTo(off, 6);
      expect(Math.hypot(ringOut.nx, ringOut.nz)).toBeCloseTo(1, 6);
      expect(ringPlace(hw, hd, off, ringOut.lx, ringOut.lz)).toBeCloseTo(t, 6);
      // A point farther out along the outward direction has the same place.
      expect(ringPlace(hw, hd, off, ringOut.lx + ringOut.nx * 5, ringOut.lz + ringOut.nz * 5)).toBeCloseTo(t, 6);
    }
  });

  it('an army sent at a Town Hall from one side spreads round all four sides of it', () => {
    const world = flatWorld(41);
    const hall = townHall(world, 1, 120, 140);
    const squads = attackers(world, hall, 4);
    run(world, 45);
    const men = alive(squads);
    expect(men.length).toBeGreaterThan(40);
    const sides = [0, 0, 0, 0];
    const octants = new Set<number>();
    for (const so of men) {
      sides[sideOf(hall, so.pos.x, so.pos.z)]!++;
      octants.add(Math.floor(((Math.atan2(so.pos.x - hall.x, so.pos.z - hall.z) + Math.PI) / (Math.PI * 2)) * 8) % 8);
      // Round it, not in it, and near enough to throw.
      expect(gapTo(hall, so.pos.x, so.pos.z)).toBeGreaterThan(0.5);
      expect(gapTo(hall, so.pos.x, so.pos.z)).toBeLessThan(9);
    }
    // eslint-disable-next-line no-console
    console.log(`surround: ${men.length} men by side (+z, +x, -z, -x): ${sides.join(', ')}`);
    // Every side has a fair share (they came from -z): an even spread puts a quarter on each.
    for (const n of sides) expect(n).toBeGreaterThan(men.length * 0.15);
    expect(octants.size).toBe(8);
  });

  it('torches fly from every side', () => {
    const world = flatWorld(42);
    const hall = townHall(world, 1, 120, 140);
    attackers(world, hall, 4);
    run(world, 30);
    const log = run(world, 20);
    const sides = new Set(ofKind(log, 'torchThrown').map((e) => sideOf(hall, e.x, e.z)));
    expect(sides.size).toBe(4);
  });

  it('a big army stands in rings, squads sharing them: no two men on one spot', () => {
    const world = flatWorld(43);
    const hall = townHall(world, 1, 120, 140);
    const squads = attackers(world, hall, 10);
    run(world, 60);
    const men = alive(squads);
    expect(men.length).toBeGreaterThan(120);
    // More men than one ring holds: some stand farther out, behind the inner ring.
    const gaps = men.map((so) => gapTo(hall, so.pos.x, so.pos.z));
    expect(gaps.filter((g) => g < 3).length).toBeGreaterThan(30);
    expect(gaps.filter((g) => g > 3.2).length).toBeGreaterThan(30);
    // Squads share the rings: each squad's men on at least two sides (not one block per side).
    for (const sq of squads) {
      const s = new Set(sq.soldiers.filter((so) => so.alive).map((so) => sideOf(hall, so.pos.x, so.pos.z)));
      expect(s.size).toBeGreaterThanOrEqual(2);
    }
    // No clump: few men stand closer than half a body width to another.
    let close = 0;
    for (let i = 0; i < men.length; i++) {
      for (let j = i + 1; j < men.length; j++) if (Math.hypot(men[i]!.pos.x - men[j]!.pos.x, men[i]!.pos.z - men[j]!.pos.z) < 0.45) close++;
    }
    expect(close).toBeLessThan(men.length * 0.05);
    const sides = [0, 0, 0, 0];
    for (const so of men) sides[sideOf(hall, so.pos.x, so.pos.z)]!++;
    // eslint-disable-next-line no-console
    console.log(`surround: ${men.length} men by side: ${sides.join(', ')}; inner ring ${gaps.filter((g) => g < 3).length}`);
    for (const n of sides) expect(n).toBeGreaterThan(men.length * 0.15);
  });

  it('a turned Town Hall with a market beside it: the men go round both, on the open ground', () => {
    const world = flatWorld(45);
    const hall = townHall(world, 1, 120, 140, 0.6);
    // The market stands 3 m off the hall's east corner: the ground between holds few men.
    const market = building(world, 1, 'market', 135, 140);
    const squads = attackers(world, hall, 4);
    run(world, 50);
    const men = alive(squads);
    const sides = [0, 0, 0, 0];
    for (const so of men) {
      expect(gapTo(hall, so.pos.x, so.pos.z)).toBeGreaterThan(0.3);
      // Beside the market is fine (its cells end at its walls), in it is not.
      expect(gapTo(market, so.pos.x, so.pos.z)).toBeGreaterThan(0);
      expect(gapTo(hall, so.pos.x, so.pos.z)).toBeLessThan(9);
      sides[sideOf(hall, so.pos.x, so.pos.z)]!++;
    }
    // eslint-disable-next-line no-console
    console.log(`surround: turned hall, ${men.length} men by side: ${sides.join(', ')}`);
    expect(sides.filter((n) => n > men.length * 0.12).length).toBeGreaterThanOrEqual(3);
  });

  it('riders spread round a market too, wider apart', () => {
    const world = flatWorld(46);
    const market = building(world, 1, 'market', 120, 140);
    const squads = attackers(world, market, 2, 'en_knight');
    run(world, 40);
    const men = alive(squads);
    const sides = new Set(men.map((so) => sideOf(market, so.pos.x, so.pos.z)));
    expect(sides.size).toBe(4);
    for (const so of men) expect(gapTo(market, so.pos.x, so.pos.z)).toBeGreaterThan(0.3);
  });

  it('a move order ends the spots at once, and the same start gives the same spots', () => {
    const a = flatWorld(44);
    const b = flatWorld(44);
    const ha = townHall(a, 1, 120, 140);
    const hb = townHall(b, 1, 120, 140);
    const sa = attackers(a, ha, 2);
    const sb = attackers(b, hb, 2);
    run(a, 30);
    run(b, 30);
    const pa = alive(sa).map((so) => [so.pos.x, so.pos.z]);
    const pb = alive(sb).map((so) => [so.pos.x, so.pos.z]);
    expect(pa).toEqual(pb);
    const out = { x: 0, z: 0, f: 0 };
    expect(surroundSpot(sa[0]!, 0, out)).toBe(true);
    a.issue({ kind: 'move', squadIds: [sa[0]!.id], target: { x: 60, z: 40 }, facing: null, frontage: null });
    run(a, 0.1);
    expect(surroundSpot(sa[0]!, 0, out)).toBe(false);
  });
});
