import { describe, expect, it } from 'vitest';
import { MELEE } from '../../src/data/weapons';
import { lineClear } from '../../src/sim/combat/ranged';
import { combatStateOf } from '../../src/sim/combat/state';
import { gunRank, volleyStatus } from '../../src/ui/squadStatus';
import { flatWorld, ofKind, run } from './combatHelpers';

describe('rank fire in battle', () => {
  for (const type of ['en_musketeer', 'eg_tufekci', 'jp_teppo_ashigaru', 'ro_handgunner']) {
    it(`${type} fires from two fixed ranks, then defends itself during the reload`, () => {
      const w = flatWorld(822);
      const guns = w.spawnSquad(0, type, { x: 120, z: 80 }, 0);
      const target = w.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 104 }, Math.PI, 32);
      w.issue({ kind: 'setStance', squadIds: [target.id], stance: 'holdFire' });
      w.issue({ kind: 'attack', squadIds: [guns.id], target: target.id });
      const front = guns.soldiers.filter((s) => s.slot < guns.files);
      const rear = guns.soldiers.filter((s) => s.slot >= guns.files);
      expect(volleyStatus(guns)).toBe('Loaded');
      const a = run(w, 2.2);
      expect(ofKind(a, 'shot').length).toBe(front.length);
      expect(front.every((s) => s.action === 'reload')).toBe(true);
      expect(rear.every((s) => s.action === 'aim')).toBe(true);
      expect(volleyStatus(guns)).toBe('Rear rank aiming');
      expect(gunRank(guns, false).progress).toBeLessThan(0.2);
      expect(gunRank(guns, true).label).toBe('Aiming');
      const b = run(w, 1.25);
      expect(ofKind(b, 'shot').length).toBe(rear.length);
      expect(guns.soldiers.every((s) => s.reload > 8)).toBe(true);
      expect(volleyStatus(guns)).toMatch(/^Reloading \d+s$/);
      expect(guns.type.melee).toBe('bayonet');
      expect(MELEE[guns.type.melee].reach).toBeGreaterThan(MELEE.sidearm.reach);
      const rush = w.spawnSquad(1, 'jp_samurai', { x: 120, z: 83 }, Math.PI);
      w.issue({ kind: 'attack', squadIds: [rush.id], target: guns.id });
      run(w, 2, () => guns.engaged);
      expect(volleyStatus(guns)).toBe('Bayonets');
      expect(gunRank(guns, false).label).toBe('Bayonets');
      const duel = run(w, 4);
      expect(ofKind(duel, 'swing').some((e) => guns.soldiers.some((s) => s.id === e.attacker))).toBe(true);
      expect(ofKind(duel, 'shot')).toHaveLength(0);
    });
  }

  it('a nearby friend still blocks a shot when distant squads trigger the spatial index', () => {
    const w = flatWorld(351, 500);
    const guns = w.spawnSquad(0, 'en_musketeer', { x: 100, z: 100 }, 0);
    const ally = w.spawnSquad(0, 'en_pikeman', { x: 100, z: 106 }, 0);
    const clear = (x: number): boolean => lineClear(w, combatStateOf(w), guns, x, 100, x, 110);
    w.step();
    const x = ally.soldiers[0]!.pos.x;
    expect(clear(x)).toBe(false);
    expect(clear(x + 16)).toBe(true);
    for (let i = 0; i < 40; i++) w.spawnSquad(0, 'en_pikeman', { x: 50 + i * 10, z: 300 }, 0);
    w.step();
    expect(clear(x)).toBe(false);
    expect(clear(x + 16)).toBe(true);
  });
});
