// Shared fixtures for the milestone 5 and 7 UI and input tests: a flat world with regions, cities, armies,
// objectives, relics and traps built by hand, and a vision that sees everything (the real vision module
// starts dark until it runs).

import type { BuildingTypeId } from '../../src/data/buildings';
import { leadsArmies } from '../../src/data/units';
import type { NewEvent } from '../../src/sim/events';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Army, Building, City, Objective, Relic, SimEvent, Squad, Trap } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

/** A 300 m flat world with two named regions, players A (0, Japan) and B (1, England). */
export function world(): World {
  const map = flatMap(300);
  map.regions.push({ id: 2, name: 'Pine Ridge', x: 60, z: 60 }, { id: 5, name: 'Salt Marsh', x: 240, z: 240 });
  const w = new World(map, { players: PLAYERS, seed: 3 });
  seeAll(w);
  return w;
}

/** Make the world's vision see everything (whatever the vision module does without its update). */
export function seeAll(w: World): void {
  const v = w.vision;
  v.visible = () => true;
  v.explored = () => true;
  v.squadVisible = () => true;
  v.buildingSeen = () => true;
}

export const ev = (e: NewEvent, tick = 0): SimEvent => ({ ...e, seq: 1, tick }) as SimEvent;

export function building(w: World, type: BuildingTypeId, owner: number, city: number, x = 70, z = 70): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity: 500,
    maxIntegrity: 500,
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
}

/** A city with its Town Hall at (x, z). */
export function city(w: World, owner: number, name: string, x: number, z: number, capital = false): City {
  const c: City = {
    id: w.newCityId(),
    owner,
    name,
    x,
    z,
    level: 1,
    capital,
    radius: 50,
    townHall: -1,
    region: 0,
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  w.addCity(c);
  const hall = building(w, 'town_hall', owner, c.id, x, z);
  c.townHall = hall.id;
  return c;
}

/** An army of the given squads (the first general among them leads it). */
export function army(w: World, owner: number, squads: Squad[], name = '1st Army'): Army {
  const general = squads.find((s) => leadsArmies(s.type));
  const a: Army = {
    id: w.newArmyId(),
    owner,
    name,
    squads: squads.map((s) => s.id),
    general: general ? general.id : -1,
    doctrine: 'methodical',
    order: { kind: 'none' },
    label: '',
    path: [],
    reinforce: false,
    autoSkills: { rally: true, inspire: false, forcedMarch: true },
    strength0: 0,
  };
  w.addArmy(a);
  for (const s of squads) s.army = a.id;
  return a;
}

export function objective(w: World, kind: Objective['kind'], x: number, z: number, extra: Partial<Objective> = {}): Objective {
  const o: Objective = {
    id: w.newObjectiveId(),
    kind,
    x,
    z,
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
    ...extra,
  };
  w.addObjective(o);
  return o;
}

export function relic(w: World, x: number, z: number, extra: Partial<Relic> = {}): Relic {
  const r: Relic = { id: w.newRelicId(), type: 'sun_disk', x, z, carrier: -1, temple: -1, owner: -1, ...extra };
  w.addRelic(r);
  return r;
}

export function trap(w: World, owner: number, x: number, z: number, seenBy = 0): Trap {
  const t: Trap = {
    id: w.newTrapId(),
    type: 'spike_pit',
    owner,
    x,
    z,
    host: -1,
    state: 'armed',
    charges: 1,
    timer: 0,
    seenBy: seenBy | (1 << owner),
  };
  w.addTrap(t);
  return t;
}
