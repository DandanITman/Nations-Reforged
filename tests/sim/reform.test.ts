// Play-test round 16 pass 2 and 16b (battleline: re-form after the fight, src/sim/combat/reform.ts). A squad
// out of its fight closes its files when it lost men and faces the nearest threat, and none of that moves
// it: not off its spot, not out of a line the player drew, not out of a Stand Ground stand.

import { describe, expect, it } from 'vitest';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import type { Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, run } from './combatHelpers';
import { angleGap } from './helpers';

/** Kill `n` living men of the squad (arrows from nowhere). */
function lose(w: World, sq: Squad, n: number): void {
  const cs = combatStateOf(w);
  let left = n;
  for (const so of sq.soldiers) if (so.alive && left-- > 0) killSoldier(w, cs, so, sq, null, 'arrow', 0, 0, 0);
}

const alive = (sq: Squad): number => sq.soldiers.filter((so) => so.alive).length;
/** Ranks the living men stand in (front first packing). */
const ranks = (sq: Squad): number => Math.ceil(alive(sq) / sq.files);

describe('re-form after the fight (play-test round 16, battleline)', () => {
  it('a squad that lost men closes its files and keeps its ranks; its anchor does not move', () => {
    const w = flatWorld(1);
    const sq = w.spawnSquad(0, 'en_billman', { x: 120, z: 120 }, 0);
    run(w, 1);
    const files0 = sq.files;
    const ranks0 = ranks(sq);
    expect(ranks0).toBeGreaterThanOrEqual(2);
    lose(w, sq, Math.floor(sq.soldiers.length / 2));
    run(w, 8);
    expect(sq.files).toBeLessThan(files0);
    expect(ranks(sq)).toBe(ranks0);
    expect(Math.hypot(sq.anchor.x - 120, sq.anchor.z - 120)).toBeLessThan(0.01);
    // The men stand in their new places, close about the anchor.
    for (const so of sq.soldiers) if (so.alive) expect(Math.hypot(so.pos.x - 120, so.pos.z - 120)).toBeLessThan(sq.files * sq.type.spacing);
  });

  it('a full squad is never touched: a wide single rank the player drew stays as drawn', () => {
    const w = flatWorld(1);
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 120 }, 0);
    w.issue({ kind: 'move', squadIds: [sq.id], target: { x: 120, z: 120 }, facing: 0, frontage: 40 });
    run(w, 10);
    const files0 = sq.files;
    expect(ranks(sq)).toBe(1);
    run(w, 10);
    expect(sq.files).toBe(files0);
    // With losses the single rank stays a single rank, only shorter.
    lose(w, sq, 4);
    run(w, 8);
    expect(ranks(sq)).toBe(1);
    expect(sq.files).toBe(alive(sq));
  });

  it('Stand Ground keeps its files and its facing, to the man', () => {
    const w = flatWorld(1);
    const sq = w.spawnSquad(0, 'en_billman', { x: 120, z: 120 }, 0);
    w.issue({ kind: 'setStance', squadIds: [sq.id], stance: 'standGround' });
    run(w, 1);
    const files0 = sq.files;
    lose(w, sq, Math.floor(sq.soldiers.length / 2));
    // An enemy stands off its flank, out of reach.
    const foe = w.spawnSquad(1, 'jp_sohei', { x: 150, z: 120 }, 0);
    foe.stance = 'holdFire';
    run(w, 10);
    expect(sq.files).toBe(files0);
    expect(angleGap(sq.facing, 0)).toBeLessThan(0.01);
    expect(Math.hypot(sq.anchor.x - 120, sq.anchor.z - 120)).toBeLessThan(0.01);
  });

  it('an idle squad turns to face an enemy near its flank, and turns back once he is gone', () => {
    const w = flatWorld(1);
    const sq = w.spawnSquad(0, 'en_billman', { x: 120, z: 120 }, 0);
    w.issue({ kind: 'setStance', squadIds: [sq.id], stance: 'defensive' });
    run(w, 1);
    // 30 m east of it: outside a defensive squad's reach, so nobody fights.
    const foe = w.spawnSquad(1, 'jp_sohei', { x: 150, z: 120 }, Math.PI);
    foe.stance = 'holdFire';
    run(w, 12);
    expect(sq.engaged).toBe(false);
    expect(angleGap(sq.facing, Math.PI / 2)).toBeLessThan(0.2);
    expect(Math.hypot(sq.anchor.x - 120, sq.anchor.z - 120)).toBeLessThan(0.01);
    // He is gone: back to the facing it stood in.
    lose(w, foe, foe.soldiers.length);
    run(w, 12);
    expect(angleGap(sq.facing, 0)).toBeLessThan(0.2);
    expect(Math.hypot(sq.anchor.x - 120, sq.anchor.z - 120)).toBeLessThan(0.01);
  });
});
