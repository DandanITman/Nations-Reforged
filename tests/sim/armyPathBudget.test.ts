// Army move orders pay their path searches from a per-tick node budget (play-test round 10, perf): once
// it is spent, later move orders wait for a later think instead of stacking long searches in one tick.

import { describe, expect, it } from 'vitest';
import { moveTo } from '../../src/sim/armies/drive';
import { armiesOf, ORDER_NODES, startTick } from '../../src/sim/armies/state';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

describe('army order path budget', () => {
  it('charges each move order its search and refuses orders once the tick budget is spent', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 3 });
    // A long wall with one gap: paths round it cost a real search.
    for (let z = 0; z < 180; z++) world.map.nav.setCell(100, z, 0);
    const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const b = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 90 }, 0);
    const st = armiesOf(world);
    startTick(world, st);
    expect(st.pathLeft).toBe(ORDER_NODES);
    expect(moveTo(world, st, a, 300, 60, Number.NaN)).toBe(true);
    expect(st.pathLeft).toBeLessThan(ORDER_NODES);
    st.pathLeft = 0;
    expect(moveTo(world, st, b, 300, 90, Number.NaN)).toBe(false);
    expect(b.order.kind).not.toBe('move');
    // The next tick has a fresh budget.
    world.step();
    startTick(world, st);
    expect(moveTo(world, st, b, 300, 90, Number.NaN)).toBe(true);
    expect(b.order.kind).toBe('move');
  });
});
