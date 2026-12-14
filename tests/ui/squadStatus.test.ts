import { describe, expect, it } from 'vitest';
import { World } from '../../src/sim/World';
import {
  aliveCount,
  rankOf,
  RANK_NAMES,
  squadState,
  hurtShare,
  woundedCount,
} from '../../src/ui/squadStatus';
import { hpPerMan } from '../../src/data/counters';
import { flatMap, PLAYERS } from '../sim/helpers';

function squad() {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 5 });
  return world.spawnSquad(0, 'jp_sohei', { x: 100, z: 100 }, 0);
}

describe('squad card status', () => {
  it('state label: retreating beats charging beats engaged beats ready', () => {
    const sq = squad();
    expect(sq.retreating).toBe(false);
    expect(squadState(sq)).toBe('Ready');
    sq.engaged = true;
    expect(squadState(sq)).toBe('Engaged');
    sq.charging = true;
    expect(squadState(sq)).toBe('Charging');
    sq.retreating = true;
    expect(squadState(sq)).toBe('Retreating');
  });

  it('counts the living, and the one hurt man of the HP pool as wounded (round 13)', () => {
    const sq = squad();
    const size = sq.soldiers.length;
    expect(aliveCount(sq)).toBe(size);
    expect(woundedCount(sq)).toBe(0);
    expect(hurtShare(sq)).toBe(0);
    sq.soldiers[1]!.alive = false;
    sq.soldiers[2]!.alive = false;
    expect(aliveCount(sq)).toBe(size - 2);
    expect(woundedCount(sq)).toBe(0);
    // Half a man's HP lost: one wounded man, and the stripe is half a man of the full pool.
    sq.hurt = 0.5 * hpPerMan(sq.type);
    expect(woundedCount(sq)).toBe(1);
    expect(hurtShare(sq)).toBeCloseTo(0.5 / sq.type.squadSize);
    sq.destroyed = true;
    expect(woundedCount(sq)).toBe(0);
  });

  it('clamps rank for display', () => {
    const sq = squad();
    expect(rankOf(sq)).toBe(0);
    sq.rank = 2;
    expect(RANK_NAMES[rankOf(sq)]).toBe('Veteran');
    sq.rank = 7;
    expect(rankOf(sq)).toBe(3);
  });
});
