// Box select priority (play-test round 1): a box over troops and civil units takes only the troops.

import { describe, expect, it } from 'vitest';
import { armyFirst, isArmyKind } from '../../src/input/squadQueries';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

function world(): World {
  return new World(flatMap(300), { players: PLAYERS, seed: 5 });
}

function spawn(w: World, typeId: string, i: number): number {
  return w.spawnSquad(0, typeId, { x: 20 + i * 8, z: 20 }, 0).id;
}

describe('box select priority', () => {
  it('counts troops, generals, engineers, siege, field guns, priests and wagons as army kinds', () => {
    const w = world();
    const army = ['jp_yari_ashigaru', 'jp_taisho', 'jp_kanahori', 'jp_ram', 'jp_oyumi', 'jp_kunikuzushi', 'jp_priest', 'jp_supply'];
    const civil = ['jp_citizen', 'jp_merchant', 'jp_scout', 'jp_scholar', 'jp_caravan'];
    let i = 0;
    for (const t of army) expect(isArmyKind(w.getSquad(spawn(w, t, i++))!), t).toBe(true);
    for (const t of civil) expect(isArmyKind(w.getSquad(spawn(w, t, i++))!), t).toBe(false);
  });

  it('keeps only the army kinds of a mixed box, in order, in the same array', () => {
    const w = world();
    const types = ['jp_yari_ashigaru', 'jp_citizen', 'jp_merchant', 'jp_priest', 'jp_taisho', 'jp_scout', 'jp_supply', 'jp_ram'];
    const ids = types.map((t, i) => spawn(w, t, i));
    const list = ids.slice();
    const out = armyFirst(w, list);
    expect(out).toBe(list);
    expect(out).toEqual([ids[0], ids[3], ids[4], ids[6], ids[7]]);
  });

  it('keeps a civil-only box as it is', () => {
    const w = world();
    const ids = ['jp_citizen', 'jp_merchant', 'jp_scholar', 'jp_scout'].map((t, i) => spawn(w, t, i));
    expect(armyFirst(w, ids.slice())).toEqual(ids);
  });

  it('handles empty lists and unknown ids', () => {
    const w = world();
    expect(armyFirst(w, [])).toEqual([]);
    const cit = spawn(w, 'jp_citizen', 0);
    expect(armyFirst(w, [cit, 9999])).toEqual([cit, 9999]);
    const spear = spawn(w, 'jp_yari_ashigaru', 1);
    expect(armyFirst(w, [9999, cit, spear])).toEqual([spear]);
  });

  it('a retreating squad does not win the box over civil units', () => {
    const w = world();
    const [spear, cit, merchant] = ['jp_yari_ashigaru', 'jp_citizen', 'jp_merchant'].map((t, i) => spawn(w, t, i));
    w.getSquad(spear!)!.retreating = true;
    expect(armyFirst(w, [spear!, cit!, merchant!])).toEqual([cit, merchant]);
    // Beside troops that are not retreating, it stays with them.
    const bow = spawn(w, 'jp_bushi_archer', 3);
    expect(armyFirst(w, [spear!, cit!, bow])).toEqual([spear, bow]);
    // Retreating troops alone are still picked.
    expect(armyFirst(w, [spear!])).toEqual([spear]);
  });
});
