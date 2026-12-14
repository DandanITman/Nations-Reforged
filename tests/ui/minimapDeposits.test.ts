// Deposit marks on the minimap and the deposit hover note (play-test round 1, TECH 32).

import { describe, expect, it } from 'vitest';
import { LAST_AGE } from '../../src/data/ages';
import type { PlayerInfo } from '../../src/data/players';
import { OIL_FIRST_AGE } from '../../src/sim/cities';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { depositTipText } from '../../src/ui/depositText';
import { collectDepositMarks, type DepositMark } from '../../src/ui/minimapDeposits';
import { addBuilding } from '../sim/depositFixtures';
import { flatMap } from '../sim/helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'Blue', nation: 'japan', color: 0x2f6fdb, isHuman: true, team: 1 },
  { id: 1, name: 'Red', nation: 'england', color: 0xd63a2f, isHuman: false, team: 2 },
  { id: 2, name: 'Green', nation: 'england', color: 0x2fd63a, isHuman: false, team: 1 },
];

function world(): World {
  const map = flatMap(400);
  map.deposits.push(
    { id: 1, kind: 'stone', x: 100, z: 100, radius: 6 },
    { id: 2, kind: 'metal', x: 200, z: 100, radius: 6 },
    { id: 3, kind: 'gold', x: 300, z: 300, radius: 9 },
    { id: 4, kind: 'oil', x: 100, z: 300, radius: 6 },
  );
  return new World(map, { players: PLAYERS, seed: 3 });
}

describe('minimap deposit marks', () => {
  it('keeps explored deposits only, skips oil before its age and reuses the pool', () => {
    const w = world();
    const explored = new Set<number>([100, 300]);
    Object.assign(w.vision, { explored: (p: number, x: number) => p !== 0 || explored.has(x) });
    const pool: DepositMark[] = [];
    let n = collectDepositMarks(w, 0, pool);
    const oil = LAST_AGE >= OIL_FIRST_AGE;
    expect(n).toBe(oil ? 3 : 2);
    expect(pool.slice(0, n).map((m) => m.kind)).toEqual(oil ? ['stone', 'gold', 'oil'] : ['stone', 'gold']);
    const first = pool[0];
    n = collectDepositMarks(w, 0, pool);
    expect(pool[0]).toBe(first);
    n = collectDepositMarks(w, -1, pool);
    expect(n).toBe(oil ? 4 : 3);
    expect(pool[1]!.kind).toBe('metal');
    expect(pool[1]!.deposit).toBe(1);
  });
});

describe('deposit hover note', () => {
  it('names the kind, what it gives and whose mine the viewer may see', () => {
    const w = world();
    expect(depositTipText(w, 0, 1)).toBe('Metal deposit: a mine next to it gathers Metal. Never runs out. No mine yet.');
    addBuilding(w, 'mine', 100, 100, 0);
    expect(depositTipText(w, 0, 0)).toBe('Stone deposit: a mine next to it gathers Stone. Never runs out. Your mine.');
    const enemy = addBuilding(w, 'mine', 300, 300, 1);
    let seen = false;
    Object.assign(w.vision, { buildingSeen: (_p: number, b: Building) => b !== enemy || seen });
    expect(depositTipText(w, 0, 2)).toBe('Gold deposit: a mine next to it gathers Wealth. Never runs out. No mine yet.');
    seen = true;
    expect(depositTipText(w, 0, 2)).toBe("Gold deposit: a mine next to it gathers Wealth. Never runs out. Red's mine.");
    addBuilding(w, 'mine', 200, 100, 2);
    expect(depositTipText(w, 0, 1)).toBe("Metal deposit: a mine next to it gathers Metal. Never runs out. Green's mine (ally).");
  });
});
