// The stance the player picks for an army's squads sticks (play-test round 16b). Before, the army's
// brain set its own stance again at its next think, so a click on Aggressive with the whole army
// selected flipped back for the melee squads and the button showed a mixed state.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { holdFireToggle, shownStance } from '../../src/input/combatOrders';
import { stanceFor } from '../../src/sim/armies/orders/common';
import type { Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

function world(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions = [
    { id: 0, name: 'West Field', x: 80, z: size / 2 },
    { id: 1, name: 'Red Ford', x: size - 100, z: size / 2 },
  ];
  return new World(map, { players: PLAYERS, seed });
}

function run(w: World, seconds: number): void {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) w.step();
}

function army(w: World): Squad[] {
  const types = ['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer'];
  const s = types.map((t, i) => w.spawnSquad(0, t, { x: 120 - Math.floor(i / 3) * 14, z: 240 + ((i % 3) - 1) * 14 }, Math.PI / 2));
  w.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
  w.step();
  return s;
}

describe('the stance the player picks for an army sticks', () => {
  it('a marching army keeps Aggressive on every squad through the brain thinks', () => {
    const w = world(4);
    const s = army(w);
    const a = w.armies[0]!;
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'holdArea', x: 360, z: 240, r: 40 } });
    run(w, 3);
    // The brain marches the melee squads on Defensive when the player has not chosen.
    expect(s.some((q) => q.stance !== 'aggressive')).toBe(true);
    w.issue({ kind: 'setStance', squadIds: s.map((q) => q.id), stance: 'aggressive' });
    for (let t = 0; t < 30; t++) {
      run(w, 1);
      for (const q of s) {
        expect(q.stanceWish, `squad ${q.id} wish at ${t} s`).toBe('aggressive');
        expect(shownStance(q), `squad ${q.id} shown at ${t} s`).toBe('aggressive');
        expect(q.stance, `squad ${q.id} stance at ${t} s`).toBe('aggressive');
      }
    }
  });

  it('a task that needs its own stance keeps it, the buttons still show the chosen one, and it comes back', () => {
    const w = world(5);
    const s = army(w);
    w.issue({ kind: 'setStance', squadIds: s.map((q) => q.id), stance: 'aggressive' });
    w.step();
    const melee = s[3]!;
    stanceFor(melee, 'square');
    expect(melee.stance).toBe('standGround');
    expect(shownStance(melee)).toBe('aggressive');
    stanceFor(melee, 'hold');
    expect(melee.stance).toBe('defensive');
    stanceFor(melee, 'march');
    expect(melee.stance).toBe('aggressive');
  });

  it('Hold Fire is kept in every task, and its toggle reads the chosen stance', () => {
    const w = world(6);
    const s = army(w);
    w.issue({ kind: 'setStance', squadIds: s.map((q) => q.id), stance: 'holdFire' });
    w.step();
    const archer = s[5]!;
    for (const mode of ['march', 'hold', 'square', 'retreat'] as const) {
      stanceFor(archer, mode);
      expect(archer.stance, mode).toBe('holdFire');
    }
    expect(holdFireToggle(s)).toBe('aggressive');
  });

  it('a squad the player never set keeps the brain stances', () => {
    const w = world(7);
    const s = army(w);
    const melee = s[3]!;
    expect(melee.stanceWish).toBeNull();
    stanceFor(melee, 'march');
    expect(melee.stance).toBe('defensive');
  });
});
