// The world hash (docs/TECH.md section 17) covers the sim state a replay must rebuild: attack move goals
// and skip timers, city rest timers and a Town Hall volley in progress. Hashing changes nothing.

import { describe, expect, it } from 'vitest';
import { RESOURCES } from '../../src/data/resources';
import { worldHash } from '../../src/save/hash';
import { peekShooter, shooterOf } from '../../src/sim/combat/siegeState';
import { econOf, peekCityHeal, type CityHealRec } from '../../src/sim/economy/state';
import { peekTrees, plantTrees, treesOf } from '../../src/sim/economy/trees';
import { flatWorld } from './combatHelpers';
import { addCity } from './fortsHelpers';

describe('world hash', () => {
  it('tracks local upgrade progress, specializations, planting cooldowns and Council reinforcements', () => {
    const w = flatWorld(4, 300);
    const hall = w.getBuilding(addCity(w, 0, 150, 150).townHall)!;
    const hashes = new Set([worldHash(w).buildings]);
    for (const change of [
      { project: { id: 'sow', progress: 1, time: 30 } },
      { project: { id: 'sow', progress: 2, time: 30 } },
      { project: undefined, gardenSections: 2 },
      { gardenSections: 3 },
      { practice: 'fur' },
      { plantReadyAt: 70 },
      { council: { wardens: [], due: 80 } },
      { council: { wardens: [42], due: 80 } },
      { council: { wardens: [42], due: 90 } },
    ]) {
      Object.assign(hall, change);
      const hash = worldHash(w).buildings;
      expect(hashes.has(hash)).toBe(false);
      hashes.add(hash);
    }
  });

  it('sees where a grove was planted and when it will mature without creating tree state', () => {
    const w = flatWorld(4, 300);
    const before = worldHash(w).world;
    expect(peekTrees(w)).toBeUndefined();
    const tree = { x: 60, z: 60, scale: 1, kind: 1, rot: 0 } as const;
    plantTrees(w, [tree], 35);
    const planted = worldHash(w).world;
    expect(planted).not.toBe(before);
    const other = flatWorld(4, 300);
    plantTrees(other, [{ ...tree, x: 62 }], 35);
    expect(worldHash(other).world).not.toBe(planted);
    treesOf(w).due[0] += 1;
    expect(worldHash(w).world).not.toBe(planted);
  });

  it('sees the attack move goal and its skip timer', () => {
    const w = flatWorld(4, 300);
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 150 }, 0);
    w.issue({ kind: 'attackMove', squadIds: [sq.id], target: { x: 200, z: 150 }, facing: null, frontage: null });
    w.step();
    const sw = sq.order.sweep!;
    expect(sw).toBeDefined();
    const h0 = worldHash(w);
    sw.x += 5;
    const h1 = worldHash(w);
    expect(h1.squads).not.toBe(h0.squads);
    sw.skipUntil += 3;
    expect(worldHash(w).squads).not.toBe(h1.squads);
  });

  it('sees the city rest timers', () => {
    const w = flatWorld(4, 300);
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 150 }, 0);
    const h0 = worldHash(w);
    expect(peekCityHeal(w, sq)).toBeUndefined();
    const rec: CityHealRec = { t: 0, at: -1, city: -1, need: null };
    econOf(w).cityHeal.set(sq, rec);
    // A fresh record hashes like none.
    expect(worldHash(w).squads).toBe(h0.squads);
    rec.t = 2;
    const h1 = worldHash(w);
    expect(h1.squads).not.toBe(h0.squads);
    rec.need = RESOURCES[0]!;
    expect(worldHash(w).squads).not.toBe(h1.squads);
  });

  it('sees a Town Hall volley in progress without making fire state', () => {
    const w = flatWorld(4, 300);
    const city = addCity(w, 0, 150, 150);
    const th = w.getBuilding(city.townHall)!;
    const h0 = worldHash(w);
    expect(peekShooter(th)).toBeUndefined();
    const sh = shooterOf(th);
    expect(worldHash(w).buildings).toBe(h0.buildings);
    sh.size = 4;
    sh.left = 3;
    const h1 = worldHash(w);
    expect(h1.buildings).not.toBe(h0.buildings);
    sh.left = 2;
    expect(worldHash(w).buildings).not.toBe(h1.buildings);
  });
});
