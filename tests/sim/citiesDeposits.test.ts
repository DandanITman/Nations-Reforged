// Deposit queries (play-test round 1, TECH 32): the deposit under a point, the mine on a deposit and whose
// mine a viewer may see (fog of war).

import { describe, expect, it } from 'vitest';
import { LAST_AGE } from '../../src/data/ages';
import { depositIndexAt, depositShown, fillSeenMineOwners, mineOn, OIL_FIRST_AGE, seenMineOwner } from '../../src/sim/cities';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding } from './depositFixtures';
import { flatMap, PLAYERS } from './helpers';

function world(): World {
  const map = flatMap(400);
  map.deposits.push(
    { id: 10, kind: 'stone', x: 100, z: 100, radius: 6 },
    { id: 11, kind: 'metal', x: 112, z: 100, radius: 5 },
    { id: 12, kind: 'gold', x: 300, z: 300, radius: 9 },
    { id: 13, kind: 'oil', x: 200, z: 300, radius: 6 },
  );
  return new World(map, { players: PLAYERS, seed: 3 });
}

describe('deposit queries', () => {
  it('shows oil only once its age is in the game', () => {
    expect(depositShown({ id: 0, kind: 'stone', x: 0, z: 0, radius: 5 })).toBe(true);
    expect(depositShown({ id: 0, kind: 'oil', x: 0, z: 0, radius: 5 })).toBe(LAST_AGE >= OIL_FIRST_AGE);
  });

  it('finds the nearest deposit within its radius plus the pad', () => {
    const w = world();
    expect(depositIndexAt(w.map, 100, 100)).toBe(0);
    expect(depositIndexAt(w.map, 107, 100, 0)).toBe(1);
    // 7.5 m from the stone and 4.5 m from the metal: the metal is nearer.
    expect(depositIndexAt(w.map, 107.5, 100, 2)).toBe(1);
    expect(depositIndexAt(w.map, 100, 107.5, 2)).toBe(0);
    expect(depositIndexAt(w.map, 100, 107.5, 1)).toBe(-1);
    expect(depositIndexAt(w.map, 50, 50)).toBe(-1);
    if (LAST_AGE < OIL_FIRST_AGE) expect(depositIndexAt(w.map, 200, 300)).toBe(-1);
  });

  it('finds the mine on a deposit and ignores razed mines', () => {
    const w = world();
    expect(mineOn(w, 2)).toBeNull();
    const m = addBuilding(w, 'mine', 301, 300, 1);
    expect(mineOn(w, 2)).toBe(m);
    expect(mineOn(w, 0)).toBeNull();
    m.state = 'razed';
    expect(mineOn(w, 2)).toBeNull();
    m.state = 'site';
    expect(mineOn(w, 2)).toBe(m);
  });

  it('shows an enemy mine only where the viewer has seen it', () => {
    const w = world();
    addBuilding(w, 'mine', 100, 100, 0);
    const enemy = addBuilding(w, 'mine', 300, 300, 1);
    let seen = false;
    Object.assign(w.vision, { buildingSeen: (_p: number, b: Building) => b !== enemy || seen });
    expect(seenMineOwner(w, 0, 0)).toBe(0);
    expect(seenMineOwner(w, 0, 2)).toBe(-1);
    expect(seenMineOwner(w, -1, 2)).toBe(1);
    const out = new Int16Array(4);
    fillSeenMineOwners(w, 0, out);
    expect(Array.from(out)).toEqual([0, -1, -1, -1]);
    seen = true;
    expect(seenMineOwner(w, 0, 2)).toBe(1);
    fillSeenMineOwners(w, 0, out);
    expect(Array.from(out)).toEqual([0, -1, 1, -1]);
  });
});
