// A city-state's Town Hall shows its capture state once (docs/TECH.md section 30): the objective card beside
// the building panel shows the bar when the selected objective is that city-state.

import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { ObjectiveKind } from '../../src/data/objectives';
import type { PlayerInfo } from '../../src/data/players';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City, Objective } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { captureOnObjectiveCard } from '../../src/ui/cityText';
import { flatMap } from '../sim/helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'Blue', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'Red', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true },
];

function city(w: World, owner: number, x: number, z: number): City {
  const c: City = {
    id: w.newCityId(),
    owner,
    name: `City ${x}`,
    x,
    z,
    level: 1,
    capital: false,
    radius: 60,
    townHall: -1,
    region: -1,
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  w.addCity(c);
  return c;
}

function bld(w: World, type: BuildingTypeId, owner: number, cityId: number, x: number, z: number): Building {
  const b = {
    id: w.newBuildingId(),
    type,
    owner,
    city: cityId,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 1,
    integrity: 100,
    maxIntegrity: 100,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  } as Building;
  w.addBuilding(b);
  return b;
}

function obj(w: World, kind: ObjectiveKind, over: Partial<Objective> = {}): Objective {
  const o: Objective = {
    id: w.newObjectiveId(),
    kind,
    x: 0,
    z: 0,
    region: -1,
    owner: -1,
    building: -1,
    city: -1,
    capture: 0,
    capturer: -1,
    sight: 0,
    used: false,
    timer: 0,
    unit: '',
    reward: null,
    questBy: -1,
    questLeft: 0,
    ...over,
  };
  w.addObjective(o);
  return o;
}

describe('captureOnObjectiveCard', () => {
  it('is true only for the Town Hall of the selected city-state', () => {
    const w = new World(flatMap(300), { players: PLAYERS, seed: 2 });
    const cs = city(w, 2, 100, 100);
    const hall = bld(w, 'town_hall', 2, cs.id, 100, 100);
    const temple = bld(w, 'temple', 2, cs.id, 120, 100);
    const site = obj(w, 'cityState', { x: 100, z: 100, owner: 2, building: hall.id, city: cs.id });
    expect(captureOnObjectiveCard(w, site.id, hall)).toBe(true);
    // Nothing selected, another kind, another building of the city, or another city's Town Hall: no.
    expect(captureOnObjectiveCard(w, -1, hall)).toBe(false);
    expect(captureOnObjectiveCard(w, site.id, temple)).toBe(false);
    const fort = obj(w, 'neutralFort', { x: 100, z: 100, owner: 2, building: hall.id, city: cs.id });
    expect(captureOnObjectiveCard(w, fort.id, hall)).toBe(false);
    const red = city(w, 1, 220, 220);
    const redHall = bld(w, 'town_hall', 1, red.id, 220, 220);
    expect(captureOnObjectiveCard(w, site.id, redHall)).toBe(false);
    expect(captureOnObjectiveCard(w, 999, hall)).toBe(false);
    // Once taken, the city-state's hall changes hands with its city: still one capture state.
    hall.owner = 0;
    expect(captureOnObjectiveCard(w, site.id, hall)).toBe(true);
  });
});
