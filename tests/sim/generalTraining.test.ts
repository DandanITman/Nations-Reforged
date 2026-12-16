// Play-test round 11: generals unlock at their recruitment site from the Classical age (age 2), never in the
// Ancient age. The whole path for each nation: the train list and its tile (data/roster EXTRA_UNITS,
// ui/trainList, ui/trainGrid), the sim's rule (trainProblem) and a train command that puts a general on
// the field.

import { describe, expect, it } from 'vitest';
import { GENERAL_LIMIT } from '../../src/data/armies';
import { BUILDINGS } from '../../src/data/buildings';
import { horizonId } from '../../src/data/horizonUnits';
import { fromKits, type NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { EXTRA_UNITS, extrasFor } from '../../src/data/roster';
import { getUnitType } from '../../src/data/units';
import { setupSkirmishPlayer, trainProblem } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { trainBlockReason, unitTileSpec } from '../../src/ui/trainGrid';
import { trainList } from '../../src/ui/trainList';
import { ofKind, run } from './combatHelpers';
import { flatMap } from './helpers';

const GENERAL = fromKits<string>({ japan: 'jp_taisho', egypt: 'eg_commander', england: 'en_general', rome: 'ro_legate' }, (id, nation) => horizonId(nation, id));
const NATIONS = Object.keys(GENERAL) as NationId[];
const generalSite = (nation: NationId) => nation === 'inca' || nation === 'haudenosaunee' ? 'town_hall' : 'barracks';

/** A skirmish world where player 0 of `nation` is at `age` with a finished recruitment site and plenty of everything. */
function recruitmentSiteAt(nation: NationId, age: number): { world: World; b: Building } {
  const players: PlayerInfo[] = [
    { id: 0, name: 'A', nation, color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'B', nation: nation === 'japan' ? 'england' : 'japan', color: 0xd63a2f, isHuman: false },
  ];
  const world = new World(flatMap(480), { players, seed: 1 });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  const ps = world.player(0);
  ps.age = age;
  const city = world.getCity(ps.capital)!;
  const b = generalSite(nation) === 'town_hall' ? world.getBuilding(city.townHall)!
    : placeBuilding(world, 0, 'barracks', city.x - 30, city.z + 30, 0, city.id, false);
  if (b.state !== 'done') finishBuilding(world, econOf(world), b);
  for (const k of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[k] = 5000;
  return { world, b };
}

const generalsOf = (world: World): number => world.squads.filter((s) => s.owner === 0 && !s.destroyed && s.type.special === 'general').length;

describe('generals from the Classical age', () => {
  it('data: minAge 2 at the recruitment site, a Classical unit, none allowed in the Ancient age', () => {
    expect(GENERAL_LIMIT[1]).toBe(0);
    expect(GENERAL_LIMIT[2]).toBeGreaterThanOrEqual(1);
    for (const nation of NATIONS) {
      const id = GENERAL[nation];
      expect(EXTRA_UNITS.find((e) => e.id === id), id).toMatchObject({ building: generalSite(nation), minAge: 2, maxAge: 8 });
      expect(getUnitType(id).age, id).toBe(2);
      expect(extrasFor(nation, generalSite(nation), 1).map((e) => e.id)).not.toContain(id);
      expect(extrasFor(nation, generalSite(nation), 2).map((e) => e.id)).toContain(id);
    }
  });

  for (const nation of NATIONS) {
    const id = GENERAL[nation];

    it(`${nation}: the ${generalSite(nation)} shows ${id} locked in the Ancient age and refuses to train him`, () => {
      const { world, b } = recruitmentSiteAt(nation, 1);
      const entry = trainList(world.player(0), nation, BUILDINGS[b.type]).find((e) => e.type.id === id);
      expect(entry).toBeDefined();
      expect(entry!.unlock).toBe(2);
      expect(unitTileSpec(entry!, 'KeyQ')).toMatchObject({ age: 2, locked: true, key: '' });
      expect(trainBlockReason(world, b, entry!.type, entry!.unlock, 5)).toMatch(/Classical/);
      expect(trainProblem(world, b, id)).toBe('Needs the Classical Age');
      world.issue({ kind: 'train', player: 0, building: b.id, typeId: id, count: 1 });
      const log = run(world, getUnitType(id).trainTime + 2);
      expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Needs the Classical Age']);
      expect(b.queue).toHaveLength(0);
      expect(generalsOf(world)).toBe(0);
    });

    it(`${nation}: the ${generalSite(nation)} trains ${id} in the Classical age, one at a time`, () => {
      const { world, b } = recruitmentSiteAt(nation, 2);
      const entry = trainList(world.player(0), nation, BUILDINGS[b.type]).find((e) => e.type.id === id);
      expect(entry).toBeDefined();
      expect(entry!.unlock).toBe(0);
      expect(unitTileSpec(entry!, 'KeyQ')).toMatchObject({ age: 2, locked: false, key: 'KeyQ' });
      expect(trainBlockReason(world, b, entry!.type, entry!.unlock, 5)).toBe('');
      expect(trainProblem(world, b, id)).toBe('');
      world.issue({ kind: 'train', player: 0, building: b.id, typeId: id, count: 2 });
      const log = run(world, getUnitType(id).trainTime + 2);
      // GENERAL_LIMIT[2] is 1: the second is refused.
      expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual([`Only one ${getUnitType(id).name} at a time`]);
      expect(generalsOf(world)).toBe(1);
    });
  }
});
