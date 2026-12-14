// Play-test round 10 (combat feel): melee gang-up. Up to MAX_ATTACKERS men strike one enemy, soldiers
// with no foe in reach walk to the nearest fight instead of standing in their slots, and an isolated
// enemy dies fast to 2 or 3 men. Measures idle men per second, time to the first kill and fight length.

import { describe, expect, it } from 'vitest';
import { fight, type FightStats } from './combatHelpers';

function mean(xs: number[]): number {
  return xs.reduce((t, x) => t + x, 0) / xs.length;
}

const SEEDS = [1, 2, 3, 4];

/** Prints the numbers with FIGHT_LOG set (the notes quote them). */
function report(name: string, runs: FightStats[]): void {
  if (process.env.FIGHT_LOG === undefined) return;
  const r = (k: keyof FightStats): string => runs.map((x) => x[k].toFixed(k === 'idle' ? 2 : 1)).join(' ');
  process.stdout.write(`${name} length ${r('length')} | firstKill ${r('firstKill')} | half ${r('half')} | idle ${r('idle')}
`);
}

describe('melee gang-up (play-test round 10)', () => {
  it('a 12 vs 12 fight of equal squads ends in a believable time with few idle men', () => {
    const runs = SEEDS.map((s) => fight(s, ['en_man_at_arms'], 'en_man_at_arms'));
    const len = mean(runs.map((r) => r.length));
    const idle = mean(runs.map((r) => r.idle));
    report('1v1', runs);
    for (const r of runs) expect(r.length).toBeGreaterThan(0);
    expect(len).toBeGreaterThan(30);
    expect(len).toBeLessThan(120);
    expect(idle).toBeLessThan(0.35);
  });

  it('2 squads against 1 win fast', () => {
    const runs = SEEDS.map((s) => fight(s, ['en_man_at_arms', 'en_man_at_arms'], 'en_man_at_arms'));
    const len = mean(runs.map((r) => r.length));
    const idle = mean(runs.map((r) => r.idle));
    report('2v1', runs);
    for (const r of runs) expect(r.length).toBeGreaterThan(0);
    expect(len).toBeLessThan(45);
    // Twice the men round half the enemies: about half wait for a free slot at any time.
    expect(idle).toBeLessThan(0.7);
  });
});
