import { expect, it } from 'vitest';
import { BUILDINGS, gatherLimit } from '../../src/data/buildings';
import { claimFarmSlot, farmSiteAt, planFarmSlots } from '../../src/sim/cities/farms';
import { placeBuilding } from '../../src/sim/economy/construction';
import { applyProject, stepProject } from '../../src/sim/nations/projects';
import { World } from '../../src/sim/World';
import { FORT_PLAYERS, addCity, flat } from './fortsHelpers';

it('reserves a triple-size garden, charges by section and limits each city to one, two or three', () => {
  const w = new World(flat(), {players: [{...FORT_PLAYERS[0]!, nation: 'haudenosaunee'}], seed: 22});
  const city = addCity(w, 0, 200, 200);
  expect(city.farmSlots).toHaveLength(1);
  const s = city.farmSlots[0]!;
  const site = farmSiteAt(w, 0, s.x, s.z, s.rot);
  if (typeof site === 'string') throw new Error(site);
  const farm = placeBuilding(w, 0, 'farm', s.x, s.z, s.rot, city.id, true);
  claimFarmSlot(w, site, farm);
  expect(farm.w * farm.d).toBeCloseTo(3 * BUILDINGS.farm.w * BUILDINGS.farm.d);
  expect(farmSiteAt(w, 0, 200, 230, 0)).toBe('No free farm slots');
  expect(gatherLimit(farm)).toBe(2);
  const player = w.player(0);
  player.resources.timber = 180 - BUILDINGS.farm.cost.timber!;
  const sow = () => applyProject(w, { kind: 'districtProject', player: 0, building: farm.id, project: 'sow' });
  sow();
  sow();
  expect(player.resources.timber).toBe(60);
  stepProject(w, farm, 14.95);
  expect(gatherLimit(farm)).toBe(2);
  stepProject(w, farm, .05);
  expect(gatherLimit(farm)).toBe(4);
  sow();
  stepProject(w, farm, 15);
  expect(gatherLimit(farm)).toBe(6);
  expect(player.resources.timber).toBe(0);
  player.resources.timber = 100;
  sow();
  expect(player.resources.timber).toBe(100);
  for (const level of [2, 3, 4, 5, 6]) {
    city.level = level;
    city.farmSlots = planFarmSlots(w, city);
    expect(city.farmSlots.length).toBe(Math.ceil(level / 2));
    expect(city.farmSlots[0]!.building).toBe(farm.id);
    for (const other of city.farmSlots.slice(1)) {
      expect(Math.max(Math.abs(other.x - farm.x), Math.abs(other.z - farm.z))).toBeGreaterThanOrEqual(farm.w);
    }
  }
});
