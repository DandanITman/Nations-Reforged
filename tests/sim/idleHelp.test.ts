// Idle squads help a friend who fights near them, and go back to their place after it (targeting.ts helpFriend).

import { describe, expect, it } from 'vitest';
import type { Squad, Stance } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';

const away = (sq: Squad, x: number, z: number): number => Math.hypot(sq.anchor.x - x, sq.anchor.z - z);

/** A friend who stands his ground `gap` m ahead of the helper at (100, 100) is attacked from the far side: the enemy stays out of the helper's own reach (40 m). */
function fight(stance: Stance, helper: string, gap = 42): { w: World; idle: Squad; friend: Squad; foe: Squad } {
  const w = flatWorld(7, 300);
  const idle = w.spawnSquad(0, helper, { x: 100, z: 100 }, 0);
  const friend = w.spawnSquad(0, 'jp_samurai', { x: 100, z: 100 + gap }, 0);
  const foe = w.spawnSquad(1, 'en_billman', { x: 100, z: 140 + gap }, Math.PI);
  w.issue({ kind: 'setStance', squadIds: [idle.id], stance });
  w.issue({ kind: 'setStance', squadIds: [friend.id], stance: 'standGround' });
  w.issue({ kind: 'attack', squadIds: [foe.id], target: friend.id });
  return { w, idle, friend, foe };
}

describe('an idle squad and a friend in a fight', () => {
  it.each(['aggressive', 'defensive'] as const)('on %s it helps, and walks back to its place', (stance) => {
    const { w, idle, foe } = fight(stance, 'jp_samurai');
    let most = 0;
    let fought = false;
    run(w, 90, () => {
      most = Math.max(most, away(idle, 100, 100));
      fought ||= idle.engaged;
      return foe.destroyed;
    });
    expect(fought).toBe(true);
    expect(most).toBeGreaterThan(15);
    if (!foe.destroyed) w.issue({ kind: 'move', squadIds: [foe.id], target: { x: 290, z: 290 }, facing: null, frontage: null });
    run(w, 60);
    expect(away(idle, 100, 100)).toBeLessThan(3);
  });

  it.each(['standGround', 'holdFire'] as const)('on %s it stays put', (stance) => {
    const { w, idle } = fight(stance, 'jp_samurai');
    run(w, 40);
    expect(away(idle, 100, 100)).toBeLessThan(2);
  });

  it('a shooter walks into range', () => {
    const { w, idle, foe } = fight('defensive', 'jp_yumi_archer');
    const log = run(w, 60, () => idle.target === foe.id && idle.path.length === 0 && away(idle, 100, 100) > 5);
    expect(away(idle, 100, 100)).toBeGreaterThan(5);
    expect(ofKind(run(w, 15, undefined, log), 'shot').length).toBeGreaterThan(0);
  });

  it('a fight too far off is not its fight', () => {
    const { w, idle } = fight('aggressive', 'jp_samurai', 90);
    run(w, 40);
    expect(away(idle, 100, 100)).toBeLessThan(2);
  });
});
