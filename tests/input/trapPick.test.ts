import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import {
  approachPoint,
  BUILDING_PICK_HEIGHT,
  FOUNDATION_PICK_HEIGHT,
  pickBuildingOnRay,
  pickHeightOf,
  PIECE_TOP,
} from '../../src/input/buildingPick';
import {
  canHostTrap,
  hostHint,
  TRAP_PICK_MAX,
  TRAP_PICK_MIN,
  trapAt,
  trapCount,
  trapHostFor,
  trapPickRadius,
  trapsOn,
  trapVisible,
} from '../../src/input/trapPick';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, Trap } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

function world(): World {
  return new World(flatMap(200), { players: PLAYERS, seed: 11 });
}

function building(w: World, type: BuildingTypeId, x: number, z: number, owner = 0): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity: 500,
    maxIntegrity: 500,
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

function trap(w: World, type: string, x: number, z: number, owner = 0, host = -1): Trap {
  const t: Trap = { id: w.newTrapId(), type, owner, x, z, host, state: 'armed', charges: 2, timer: 0, seenBy: 1 << owner };
  w.addTrap(t);
  return t;
}

describe('trap picking', () => {
  it('picks the nearest own step trap under the cursor', () => {
    const w = world();
    const a = trap(w, 'spike_pit', 50, 50);
    const b = trap(w, 'spike_pit', 52.5, 50);
    trap(w, 'spike_pit', 80, 80, 1);
    const gate = building(w, 'gate', 120, 120);
    trap(w, 'hot_oil', 120, 120, 0, gate.id);
    expect(trapAt(w, 0, 50.4, 50)).toBe(a);
    expect(trapAt(w, 0, 52, 50.2)).toBe(b);
    expect(trapAt(w, 0, 60, 60)).toBeNull();
    // Enemy traps and traps on a host are not picked on the ground.
    expect(trapAt(w, 0, 80, 80)).toBeNull();
    expect(trapAt(w, 0, 120, 120)).toBeNull();
    expect(trapPickRadius('spike_pit')).toBe(TRAP_PICK_MIN);
    expect(trapPickRadius('drone_mine')).toBeCloseTo(4.2 > TRAP_PICK_MAX ? TRAP_PICK_MAX : 4.2);
    expect(trapPickRadius('nope')).toBe(TRAP_PICK_MIN);
    expect(trapCount(w, 0)).toBe(3);
  });

  it('shows own traps and those revealed to the viewer', () => {
    const w = world();
    const t = trap(w, 'sand_pit', 10, 10, 1);
    expect(trapVisible(t, 1)).toBe(true);
    expect(trapVisible(t, 0)).toBe(false);
    t.seenBy |= 1 << 0;
    expect(trapVisible(t, 0)).toBe(true);
    expect(trapVisible(t, -1)).toBe(false);
  });
});

describe('trap hosts', () => {
  it('takes only own finished gates for gate traps and towers for tower traps', () => {
    const w = world();
    const gate = building(w, 'gate', 50, 50);
    const tower = building(w, 'tower', 70, 50);
    const enemyGate = building(w, 'gate', 90, 50, 1);
    const wall = building(w, 'wall', 110, 50);
    expect(canHostTrap(gate, 0, 'gate')).toBe(true);
    expect(canHostTrap(gate, 0, 'tower')).toBe(false);
    expect(canHostTrap(tower, 0, 'tower')).toBe(true);
    expect(trapHostFor(gate, 0, 'gate')).toBe(gate.id);
    expect(trapHostFor(tower, 0, 'gate')).toBe(-1);
    expect(trapHostFor(enemyGate, 0, 'gate')).toBe(-1);
    expect(trapHostFor(wall, 0, 'tower')).toBe(-1);
    expect(trapHostFor(null, 0, 'tower')).toBe(-1);
    // Step traps never take a host, even on a gate.
    expect(trapHostFor(gate, 0, 'step')).toBe(-1);
    gate.state = 'site';
    expect(trapHostFor(gate, 0, 'gate')).toBe(-1);
    gate.state = 'razed';
    expect(trapHostFor(gate, 0, 'gate')).toBe(-1);
    expect(hostHint('gate')).toBe('Put it on one of your finished gates');
    expect(hostHint('tower')).toBe('Put it on one of your finished towers');
    expect(hostHint('step')).toBe('');
  });

  it('lists the traps a host holds', () => {
    const w = world();
    const tower = building(w, 'tower', 70, 50);
    const a = trap(w, 'rock_drop', 70, 50, 0, tower.id);
    trap(w, 'spike_pit', 20, 20);
    const b = trap(w, 'fire_pots', 70, 50, 0, tower.id);
    const out: Trap[] = [];
    expect(trapsOn(w, tower.id, out)).toEqual([a, b]);
    expect(trapsOn(w, 999, out)).toEqual([]);
  });
});

describe('structure picking', () => {
  it('uses the building own footprint and keeps foundations low', () => {
    const w = world();
    // A long wall piece: 10 m along local x, 2 m thick, far bigger than its type's nominal size would say.
    const wall = building(w, 'wall', 100, 100);
    wall.w = 30;
    wall.d = 2;
    wall.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 60, paid: {}, weapon: null, height: 3 };
    expect(pickHeightOf(wall)).toBe(3 + PIECE_TOP.wall);
    // Straight down at x = 113: inside the 30 m wall, outside the 10 m nominal one.
    expect(pickBuildingOnRay(w, 113, 40, 100, 0, -1, 0)).toBe(wall);
    wall.state = 'razed';
    expect(pickHeightOf(wall)).toBe(FOUNDATION_PICK_HEIGHT);
    expect(pickBuildingOnRay(w, 113, 40, 100, 0, -1, 0)).toBeNull();
    expect(pickBuildingOnRay(w, 113, 40, 100, 0, -1, 0, undefined, true)).toBe(wall);
    // A standing building wins over a foundation along the same ray, even behind it.
    const hall = building(w, 'town_hall', 100, 130);
    expect(pickBuildingOnRay(w, 100, 5.8, 60, 0, 0, 1, undefined, true)).toBe(hall);
    expect(pickBuildingOnRay(w, 113, 40, 100, 0, -1, 0, undefined, true)).toBe(wall);
    expect(pickBuildingOnRay(w, 100, 9, 60, 0, 0, 1, undefined, true)).toBe(hall);
    // A filter hides a building (a concealed enemy fort).
    expect(pickBuildingOnRay(w, 100, 9, 60, 0, 0, 1, (b) => b !== hall, true)).toBeNull();
    // A tall style is capped by the type's model height.
    const tower = building(w, 'tower', 50, 50);
    tower.fort = { ring: 1, layout: 'tight', era: 2, material: 'stone', buildTime: 60, paid: {}, weapon: 'guns', height: 40 };
    expect(pickHeightOf(tower)).toBe(BUILDING_PICK_HEIGHT.tower);
    expect(pickHeightOf(hall)).toBe(BUILDING_PICK_HEIGHT.town_hall);
  });

  it('walks up to the near side of an enemy building', () => {
    const w = world();
    const b = building(w, 'barracks', 100, 100);
    // Barracks 11 by 9; from the west, 4 m outside the west face.
    const p = approachPoint(b, 40, 100, 4, { x: 0, z: 0 });
    expect(p.x).toBeCloseTo(100 - 5.5 - 4);
    expect(p.z).toBeCloseTo(100);
    // Turned 90 degrees, the 11 m side runs along map z.
    b.rot = Math.PI / 2;
    const q = approachPoint(b, 100, 40, 4, { x: 0, z: 0 });
    expect(q.x).toBeCloseTo(100);
    expect(q.z).toBeCloseTo(100 - 5.5 - 4);
    // Already close: stays put.
    const r = approachPoint(b, 103, 98, 4, { x: 0, z: 0 });
    expect(r.x).toBeCloseTo(103);
    expect(r.z).toBeCloseTo(98);
  });
});
