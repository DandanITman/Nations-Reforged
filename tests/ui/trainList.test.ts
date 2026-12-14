import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { BORDER_WALL_REACH, borderWallTargets } from '../../src/ui/BuildingPanel';
import { trainList } from '../../src/ui/trainList';
import { flatMap, PLAYERS } from '../sim/helpers';

const ids = (list: ReturnType<typeof trainList>): string[] => list.map((e) => `${e.type.id}${e.unlock ? `@${e.unlock}` : ''}${e.extra ? '+' : ''}`);

describe('train buttons', () => {
  it('put the extras after the line units, greyed until their age', () => {
    const w = new World(flatMap(100), { players: PLAYERS, seed: 1 });
    const ps = w.player(1);
    ps.age = 2;
    ps.lineUnit = { siege: 'en_ballista' };
    // England's Siege Works in the Classical age: the ballista, cannons later, then rams now, and the Warwolf
    // and the sappers (milestone 5 engineers) from the Medieval age.
    expect(ids(trainList(ps, 'england', BUILDINGS.siege_works))).toEqual(['en_ballista', 'en_saker@4', 'en_ram+', 'en_warwolf@3+', 'en_sapper@3+']);
    ps.age = 3;
    ps.lineUnit = { siege: 'en_trebuchet' };
    expect(ids(trainList(ps, 'england', BUILDINGS.siege_works))).toEqual(['en_trebuchet', 'en_saker@4', 'en_ram+', 'en_warwolf+', 'en_sapper+']);
    // Past the Gunpowder age, rams and the Warwolf are gone; the sappers stay.
    ps.age = 5;
    ps.lineUnit = { siege: 'en_bombard', artillery: 'en_nine_pounder' };
    expect(trainList(ps, 'england', BUILDINGS.siege_works).filter((e) => e.extra).map((e) => e.type.id)).toEqual(['en_sapper']);
  });

  it('give each nation its own extras at the right buildings', () => {
    const w = new World(flatMap(100), { players: PLAYERS, seed: 1 });
    const ps = w.player(0);
    ps.age = 3;
    ps.lineUnit = { siege: 'jp_ishihajiki', spear: 'jp_yari_ashigaru' };
    const extras = trainList(ps, 'japan', BUILDINGS.siege_works).filter((e) => e.extra);
    expect(extras.map((e) => e.type.id)).toEqual(['jp_ram', 'jp_kanahori']);
    // The barracks trains the nation's general beside its lines (milestone 5) and, from the Medieval
    // age, Japan's Iga Shinobi (play-test round 4); the Stable trains the hero.
    expect(trainList(ps, 'japan', BUILDINGS.barracks).filter((e) => e.extra).map((e) => e.type.id)).toEqual(['jp_taisho', 'jp_iga_shinobi']);
    expect(trainList(ps, 'japan', BUILDINGS.stable).filter((e) => e.extra).map((e) => e.type.id)).toEqual(['jp_yoshitsune']);
    // Civil roles come last.
    const hall = trainList(ps, 'japan', BUILDINGS.town_hall);
    expect(hall.map((e) => e.type.role)).toEqual(['citizen', 'scout']);
    const supply = trainList(ps, 'egypt', BUILDINGS.supply_fort);
    expect(supply.map((e) => e.type.id)).toEqual(['eg_supply']);
  });
});

describe('border wall targets', () => {
  it('list the nearest own finished forts in reach', () => {
    const w = new World(flatMap(1000), { players: PLAYERS, seed: 1 });
    const fort = (type: BuildingTypeId, x: number, z: number, owner = 0, state: Building['state'] = 'done'): Building => {
      const b: Building = {
        id: w.newBuildingId(),
        type,
        owner,
        city: -1,
        x,
        z,
        rot: 0,
        state,
        progress: 0,
        integrity: 1000,
        maxIntegrity: 1000,
        resource: null,
        workers: [],
        queue: [],
        repeat: null,
        rally: null,
        research: null,
        era: 1,
        ...structureDefaults(type),
      };
      w.addBuilding(b);
      return b;
    };
    const home = fort('watch_fort', 100, 100);
    const near = fort('border_fort', 300, 100);
    const nearer = fort('watch_fort', 100, 220);
    fort('supply_fort', 100, 120, 0, 'site');
    fort('watch_fort', 150, 100, 1);
    fort('river_fort', 600, 100);
    fort('barracks', 120, 100);
    const third = fort('siege_fort', 380, 120);
    fort('watch_fort', 90, 480);
    expect(borderWallTargets(w, home).map((b) => b.id)).toEqual([nearer.id, near.id, third.id]);
    expect(borderWallTargets(w, home, 1)).toEqual([nearer]);
    expect(BORDER_WALL_REACH).toBe(400);
  });
});
