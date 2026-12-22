// Steady places: a holding army's squads keep theirs as recruits join (armies/places.ts), and its general does
// not run back and forth after the army's centre (armies/drive.ts tooSoon).

import { describe, expect, it } from 'vitest';
import type { Army, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, run } from './combatHelpers';

const FULL = ['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer'];

function army(w: World, owner: number, types: readonly string[], x: number, z: number, f: number): { a: Army; s: Squad[] } {
  const s = types.map((t, i) => w.spawnSquad(owner, t, { x: x + ((i % 4) - 1.5) * 14, z: z - Math.floor(i / 4) * 14 * Math.cos(f) }, f));
  w.issue({ kind: 'createArmy', player: owner, squadIds: s.map((q) => q.id) });
  w.step();
  return { a: w.armies.at(-1)!, s };
}

describe('Hold Area', () => {
  it('a recruit takes a place at the end or a free one, and nobody else moves', () => {
    const w = flatWorld(3, 400);
    const { a, s } = army(w, 0, FULL, 200, 200, 0);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'holdArea', x: 200, z: 200, r: 40 } });
    run(w, 50);
    const at = s.map((q) => ({ x: q.anchor.x, z: q.anchor.z }));
    const moved = (): number => Math.max(...s.map((q, i) => (q.army === a.id ? Math.hypot(q.anchor.x - at[i]!.x, q.anchor.z - at[i]!.z) : 0)));
    const recruit = (type: string): Squad => {
      const q = w.spawnSquad(0, type, { x: 200, z: 130 }, 0);
      w.issue({ kind: 'armyAdd', player: 0, army: a.id, squadIds: [q.id] });
      run(w, 30);
      return q;
    };
    for (const t of ['jp_samurai', 'jp_bushi_archer', 'jp_yari_ashigaru']) {
      const q = recruit(t);
      expect(moved()).toBeLessThan(3);
      expect(Math.hypot(q.anchor.x - 200, q.anchor.z - 200)).toBeLessThan(40);
    }
    // One leaves: the next recruit of his kind stands where he stood.
    const gone = s[3]!;
    w.issue({ kind: 'armyRemove', player: 0, squadIds: [gone.id] });
    w.issue({ kind: 'move', squadIds: [gone.id], target: { x: 60, z: 60 }, facing: null, frontage: null });
    run(w, 25);
    const q = recruit('jp_samurai');
    expect(moved()).toBeLessThan(3);
    expect(Math.hypot(q.anchor.x - at[3]!.x, q.anchor.z - at[3]!.z)).toBeLessThan(4);
  });
});

describe('the general', () => {
  it('turns back seldom in a field battle, never twice within 5 s, and does not walk far for nothing', () => {
    const w = flatWorld(3, 500);
    const { a, s } = army(w, 0, FULL, 250, 60, 0);
    const foe = army(w, 1, ['en_billman', 'en_billman', 'en_man_at_arms', 'en_man_at_arms', 'en_longbowman', 'en_knight'], 250, 300, Math.PI);
    w.issue({ kind: 'armyOrder', player: 1, army: foe.a.id, order: { kind: 'holdArea', x: 250, z: 300, r: 40 } });
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 250, z: 300, r: 55 } });
    const g = s[0]!;
    let from = { ...g.anchor };
    let last = { ...g.anchor };
    let way: { x: number; z: number } | null = null;
    let walked = 0;
    let turns = 0;
    let quick = 0;
    let turnAt = -Infinity;
    run(w, 240, () => {
      walked += Math.hypot(g.anchor.x - last.x, g.anchor.z - last.z);
      last = { ...g.anchor };
      const dx = g.anchor.x - from.x;
      const dz = g.anchor.z - from.z;
      if (Math.hypot(dx, dz) >= 4) {
        if (way !== null && dx * way.x + dz * way.z < 0) {
          turns++;
          if (w.time - turnAt < 5) quick++;
          turnAt = w.time;
        }
        way = { x: dx, z: dz };
        from = { ...g.anchor };
      }
      return g.destroyed;
    });
    console.log(`general walked ${Math.round(walked)} m, turns ${turns}, quick ${quick}`);
    expect(quick).toBe(0);
    expect(turns).toBeLessThanOrEqual(5);
    expect(walked).toBeLessThan(420);
  });
});

describe('the walking battle line', () => {
  // Two attacks that stopped 45 m short of the enemy and stood there for good before round 17.
  const CASES: [string[], string[]][] = [
    [
      ['jp_supply', 'en_knight', 'jp_yari_ashigaru', 'jp_bushi_archer', 'en_billman', 'jp_yari_ashigaru', 'en_billman', 'jp_supply', 'jp_samurai', 'jp_supply', 'en_knight', 'en_longbowman', 'en_man_at_arms'],
      ['jp_bushi_archer', 'jp_yari_ashigaru', 'jp_sohei', 'jp_mounted_samurai', 'jp_bushi_archer'],
    ],
    [
      ['jp_supply', 'jp_samurai', 'en_man_at_arms', 'jp_bushi_archer', 'en_knight', 'en_knight', 'jp_bushi_archer', 'jp_supply', 'en_billman', 'jp_bushi_archer', 'en_longbowman', 'en_man_at_arms'],
      ['jp_sohei', 'jp_mounted_samurai', 'jp_mounted_samurai', 'jp_bushi_archer'],
    ],
  ];
  const block = (w: World, owner: number, types: string[], z: number, f: number): Squad[] => {
    const rows = Math.ceil(types.length / 4);
    return types.map((t, i) => w.spawnSquad(owner, t, { x: 240 + ((i % 4) - 1.5) * 18, z: z + (Math.floor(i / 4) - (rows - 1) / 2) * 16 * (f === 0 ? -1 : 1) }, f));
  };

  it('goes in, however many archers, carts and riders stand behind its front', () => {
    for (const [own, foes] of CASES) {
      const w = flatWorld(3, 480);
      const s = block(w, 0, own, 150, 0);
      const e = block(w, 1, foes, 320, Math.PI);
      w.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
      w.issue({ kind: 'createArmy', player: 1, squadIds: e.map((q) => q.id) });
      w.step();
      const id = (o: number): number => w.armies.find((a) => a.owner === o)!.id;
      w.issue({ kind: 'armyOrder', player: 0, army: id(0), order: { kind: 'attackRegion', x: 240, z: 320, r: 40 } });
      w.issue({ kind: 'armyOrder', player: 1, army: id(1), order: { kind: 'holdArea', x: 240, z: 320, r: 40 } });
      let met = false;
      run(w, 150, () => (met = s.some((q) => q.engaged)));
      expect(met, own.join(' ')).toBe(true);
    }
  });
});
