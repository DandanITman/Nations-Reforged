import { expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { ELITE_OF, HERO_OF } from '../../src/data/heroes';
import { campRoster, ROSTER, unitForAge } from '../../src/data/roster';
import { trainProblem } from '../../src/sim/economy/training';
import { World } from '../../src/sim/World';
import { trainList } from '../../src/ui/trainList';
import { trainTip } from '../../src/ui/trainGrid';
import { FORT_PLAYERS, addBuilding, addCity, flat } from '../sim/fortsHelpers';

it.each(['haudenosaunee','inca'] as const)('%s offers four field roles and keeps commanders at the town center', (nation) => {
  const world = new World(flat(), {players:[{...FORT_PLAYERS[0]!,nation}],seed:18});
  const city = addCity(world,0,200,200);
  const ps = world.player(0);
  const barracks = addBuilding(world,'barracks',0,city.id,160,200);
  const hall = world.getBuilding(city.townHall)!;
  const lines = ['spear','shock','archers','siege'] as const;
  expect(Object.keys(ROSTER[nation])).toEqual(lines);
  for (const age of [1,2,3,4]) {
    ps.age = age;
    for (const line of lines) {
      const id = unitForAge(nation,line,age);
      if (id) ps.lineUnit[line] = id;
    }
    const tiles = trainList(ps,nation,BUILDINGS.barracks);
    expect(tiles.map(e=>e.type.line)).toEqual(lines);
    expect(tiles[3]!.unlock).toBe(age === 1 ? 2 : 0);
    for (const tile of tiles) {
      expect(trainProblem(world,barracks,tile.type.id)==='').toBe(tile.unlock === 0);
    }
    if (age === 1) expect(trainTip(tiles[0]!.type,ps,1,5)).toMatch(/automatically/);
    if (age >= 3) {
      expect(tiles.filter(e=>e.type.id===ELITE_OF[nation])).toHaveLength(1);
      expect(trainProblem(world,hall,HERO_OF[nation])).toBe('');
    }
    expect(trainList(ps,nation,BUILDINGS.town_hall).map(e=>e.type.special)).toEqual(expect.arrayContaining(['general','hero']));
    expect(campRoster(nation,ps.lineUnit.siege)).toEqual([]);
    for (const type of ['stable','siege_works','siege_camp'] as const) expect(trainList(ps,nation,BUILDINGS[type])).toEqual([]);
  }
});
