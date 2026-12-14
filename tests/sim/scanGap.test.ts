// The enemy gap pair loop in combat/scan.ts (rewritten for speed in play-test round 10, perf) must give
// what the plain loop over every squad pair gave: the same gap and, of equal gaps, the first squad.

import { describe, expect, it } from 'vitest';
import { len, prepare } from '../../src/sim/combat/scan';
import { foe } from '../../src/sim/combat/sides';
import { combatStateOf } from '../../src/sim/combat/state';
import { lateGame } from './lateGame';

describe('combat scan enemy gaps', () => {
  it('match the plain pair loop in a crowded late game', () => {
    const { world } = lateGame(7);
    for (let t = 0; t < 120; t++) world.step();
    const cs = combatStateOf(world);
    prepare(world, cs);
    const squads = world.squads;
    const scs = cs.scs;
    const gap = new Array<number>(squads.length).fill(Infinity);
    const near = new Array<number>(squads.length).fill(-1);
    for (let a = 0; a < squads.length; a++) {
      const ca = scs[a]!;
      if (ca.alive === 0) continue;
      for (let b = a + 1; b < squads.length; b++) {
        if (!foe(cs, squads[a]!.owner, squads[b]!.owner)) continue;
        const cb = scs[b]!;
        if (cb.alive === 0) continue;
        const g = Math.max(0, len(ca.cx - cb.cx, ca.cz - cb.cz) - ca.radius - cb.radius);
        if (g < gap[a]!) {
          gap[a] = g;
          near[a] = squads[b]!.id;
        }
        if (g < gap[b]!) {
          gap[b] = g;
          near[b] = squads[a]!.id;
        }
      }
    }
    let paired = 0;
    for (let q = 0; q < squads.length; q++) {
      expect(scs[q]!.enemyGap).toBe(gap[q]);
      expect(scs[q]!.nearestEnemy).toBe(near[q]);
      if (near[q] !== -1) paired++;
    }
    expect(paired).toBeGreaterThan(50);
  });
});
