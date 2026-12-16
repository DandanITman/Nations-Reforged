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

  it('holding, marching and capture tasks all use the player stance shown on the button', () => {
    const w = world(5);
    const s = army(w);
    w.issue({ kind: 'setStance', squadIds: s.map((q) => q.id), stance: 'aggressive' });
    w.step();
    const melee = s[3]!;
    stanceFor(melee, 'square');
    expect(melee.stance).toBe('aggressive');
    expect(shownStance(melee)).toBe('aggressive');
    stanceFor(melee, 'hold');
    expect(melee.stance).toBe('aggressive');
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

  it.each(['aggressive', 'defensive', 'standGround', 'holdFire', 'skirmish'] as const)(
    'applies %s to all members and future additions while leaving a local exception intact',
    stance => {
      const w = world(21);
      const s = army(w);
      const a = w.armies[0]!;
      w.issue({ kind: 'setStance', squadIds: s.map(q => q.id), stance });
      w.issue({ kind: 'armySettings', army: a.id, player: 0, reinforce: true, doctrine: null, autoSkills: null });
      w.step();
      expect(a.stance).toBe(stance);
      const override = stance === 'holdFire' ? 'standGround' : 'holdFire';
      w.issue({ kind: 'setStance', squadIds: [s[1]!.id], stance: override });
      const gun = w.spawnSquad(0, 'jp_kunikuzushi', { x: 75, z: 239 }, 0);
      const recruit = w.spawnSquad(0, 'jp_bushi_archer', { x: 60, z: 222 }, 0);
      w.issue({ kind: 'armyAdd', army: a.id, player: 0, squadIds: [gun.id] });
      w.events.push({ kind: 'unitTrained', squad: recruit.id, building: -1, owner: 0 }, w.tick);
      w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'holdArea', x: 180, z: 240, r: 50 } });
      run(w, 5);
      expect(a.stance).toBe(stance);
      for (const q of [...s, gun, recruit]) {
        expect(q.army).toBe(a.id);
        expect(q.stanceWish).toBe(q === s[1] ? override : stance);
        expect(q.stance).toBe(q.stanceWish);
      }
      w.issue({ kind: 'setStance', squadIds: a.squads.slice(), stance: 'defensive' });
      run(w, 1);
      expect(a.stance).toBe('defensive');
      expect([...s, gun, recruit].every(q => q.stance === 'defensive')).toBe(true);
    },
  );

  it('uses the destination army stance on transfer, including when the stance predates Make Army', () => {
    const w = world(22);
    const s = army(w);
    const original = w.armies[0]!;
    const second = w.spawnSquad(0, 'jp_taisho', { x: 280, z: 212 }, 0);
    w.issue({ kind: 'setStance', squadIds: s.map(q => q.id), stance: 'holdFire' });
    w.issue({ kind: 'setStance', squadIds: [second.id], stance: 'standGround' });
    w.issue({ kind: 'createArmy', player: 0, squadIds: [second.id] });
    w.step();
    const dest = w.getArmy(second.army)!;
    w.issue({ kind: 'armyAdd', army: dest.id, player: 0, squadIds: [s[2]!.id] });
    w.step();
    expect(s[2]!.stance).toBe('standGround');
    expect(s[2]!.stanceWish).toBe('standGround');
    expect(original.stance).toBe('holdFire');
    expect(dest.stance).toBe('standGround');
  });

  it('stops an army chase on Stand Ground while an individual attack still takes priority', () => {
    const w = world(23);
    w.vision.revealAll = true;
    const squad = w.spawnSquad(0, 'jp_samurai', { x: 200, z: 240 }, 0);
    const enemy = w.spawnSquad(1, 'en_billman', { x: 200, z: 280 }, Math.PI);
    enemy.stance = 'standGround';
    w.issue({ kind: 'createArmy', player: 0, squadIds: [squad.id] });
    w.step();
    w.issue({ kind: 'armyOrder', player: 0, army: squad.army, order: { kind: 'holdArea', x: 200, z: 240, r: 65 } });
    run(w, 1.2);
    expect(squad.order.kind).toBe('attack');
    w.issue({ kind: 'setStance', squadIds: [squad.id], stance: 'standGround' });
    run(w, 5);
    expect(squad.stance).toBe('standGround');
    expect(squad.order.kind).not.toBe('attack');
    expect(squad.anchor.z).toBeLessThan(250);
    w.issue({ kind: 'attack', squadIds: [squad.id], target: enemy.id });
    w.issue({ kind: 'setStance', squadIds: [squad.id], stance: 'defensive' });
    run(w, 1);
    expect(squad.order).toMatchObject({ kind: 'attack', target: enemy.id });
  });
});
