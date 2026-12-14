// Fixtures for the forts tests: worlds with hand-placed cities and small shaped maps.

import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import type { PlayerInfo } from '../../src/data/players';
import { nextCityName, planFarmSlots, regionAt, setFootprint, cityBorderRadius } from '../../src/sim/cities';
import { buildNavGrid } from '../../src/sim/nav/buildNav';
import { NavGrid } from '../../src/sim/nav/NavGrid';
import { TerrainKind, type MapData } from '../../src/sim/map/types';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City, SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';

export const FORT_PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'C', nation: 'egypt', color: 0xe0b81f, isHuman: false },
];

export const WATER_Y = 1.5;

/** A map of `size` m whose ground height is h(x, z); water below WATER_Y; nav built like generated maps. */
export function shapedMap(size: number, h: (x: number, z: number) => number): MapData {
  const res = 4;
  const hw = size / res + 1;
  const heights = new Float32Array(hw * hw);
  const kinds = new Uint8Array(hw * hw);
  for (let iz = 0; iz < hw; iz++) {
    for (let ix = 0; ix < hw; ix++) {
      const y = h(ix * res, iz * res);
      heights[iz * hw + ix] = y;
      kinds[iz * hw + ix] = y < WATER_Y - 0.6 ? TerrainKind.Deep : y < WATER_Y ? TerrainKind.Shallow : TerrainKind.Grass;
    }
  }
  const map: MapData = {
    seed: 0,
    width: size,
    depth: size,
    heightRes: res,
    hw,
    hd: hw,
    heights,
    kinds,
    waterLevel: WATER_Y,
    trees: [],
    rocks: [],
    bridges: [],
    deposits: [],
    regions: [],
    starts: [
      { x: size * 0.25, z: size * 0.75, radius: 20 },
      { x: size * 0.75, z: size * 0.25, radius: 20 },
    ],
    kind: 'nileValley',
    sites: [],
    flood: null,
    rares: [],
    nav: new NavGrid(size / 2, size / 2, 2),
  };
  buildNavGrid(map, { shallowMax: 0.6 });
  return map;
}

export const flat = (size = 400): MapData => shapedMap(size, () => 5);

export function makeWorld(map: MapData, seed = 1): World {
  return new World(map, { players: FORT_PLAYERS, seed });
}

/** A finished (or other state) building with its footprint on the nav grid. */
export function addBuilding(
  w: World,
  type: BuildingTypeId,
  owner: number,
  city: number,
  x: number,
  z: number,
  rot = 0,
  state: Building['state'] = 'done',
): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city,
    x,
    z,
    rot,
    state,
    progress: def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: def.gathers,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  w.addBuilding(b);
  if (state !== 'razed') setFootprint(w, b, true);
  return b;
}

/** A city with a finished Town Hall at (x, z), its territory and (unless `slots` is false) its farm slots. */
export function addCity(w: World, owner: number, x: number, z: number, rot = 0, slots = true): City {
  const id = w.newCityId();
  const th = addBuilding(w, 'town_hall', owner, id, x, z, rot);
  const c: City = {
    id,
    owner,
    name: nextCityName(w, owner),
    x,
    z,
    level: 1,
    capital: w.cities.every((o) => o.owner !== owner),
    radius: 0,
    townHall: th.id,
    region: regionAt(w.map, x, z),
    farmSlots: [],
    founded: w.time,
    ...cityDefaults(),
  };
  w.addCity(c);
  c.radius = cityBorderRadius(w, c);
  if (w.player(owner).capital < 0) w.player(owner).capital = id;
  w.territory.rebuild(w.cities);
  if (slots) c.farmSlots = planFarmSlots(w, c);
  return c;
}

/** Plenty of every resource. */
export function rich(w: World, p: number, n = 100000): void {
  const r = w.player(p).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = n;
}

/** Step only the forts module (and the clock), so other modules mid-tick do not interfere. Returns the events. */
export function fortTicks(w: World, ticks: number, step: (w: World, dt: number) => void): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = w.events.lastSeq;
  for (let i = 0; i < ticks; i++) {
    w.events.trim(w.tick);
    step(w, 0.05);
    seq = w.events.forEachSince(seq, (e) => log.push(e));
    w.tick++;
    w.time += 0.05;
  }
  return log;
}

/** Events of one kind from a log. */
export const ofKind = <K extends SimEvent['kind']>(log: readonly SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];
