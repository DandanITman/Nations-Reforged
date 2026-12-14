// Rare resource sites and placement (docs/TECH.md section 31): no building footprint may overlap a
// site (RARE_RADIUS round it), and Auto Farms slots keep off them.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { RARE_RADIUS } from '../../src/data/rares';
import { checkPlacement, nextCityName, planFarmSlots, rareProblem, regionAt, setFootprint, cityBorderRadius } from '../../src/sim/cities';
import { circleHitsRect } from '../../src/sim/cities/geometry';
import type { MapData, RareSite } from '../../src/sim/map/types';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const RARE = 'Too close to a rare resource';

function mapWith(sites: { x: number; z: number }[]): MapData {
  const map = flatMap(400);
  map.rares = sites.map((s, id): RareSite => ({ id, kind: 'gems', x: s.x, z: s.z }));
  return map;
}

/** A capital with a finished Town Hall at (x, z) facing `rot`, its territory and farm slots. */
function capital(w: World, x: number, z: number, rot = 0): City {
  const id = w.newCityId();
  const def = BUILDINGS.town_hall;
  const th: Building = {
    id: w.newBuildingId(),
    type: 'town_hall',
    owner: 0,
    city: id,
    x,
    z,
    rot,
    state: 'done',
    progress: def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('town_hall'),
  };
  w.addBuilding(th);
  setFootprint(w, th, true);
  const c: City = {
    id,
    owner: 0,
    name: nextCityName(w, 0),
    x,
    z,
    level: 1,
    capital: true,
    radius: 0,
    townHall: th.id,
    region: regionAt(w.map, x, z),
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  w.addCity(c);
  c.radius = cityBorderRadius(w, c);
  w.territory.rebuild(w.cities);
  c.farmSlots = planFarmSlots(w, c);
  return c;
}

const reason = (w: World, type: BuildingTypeId, x: number, z: number, rot = 0): string => checkPlacement(w, 0, type, x, z, rot).reason;

describe('rare sites and placement', () => {
  it('refuses any footprint over a site, and only within its radius', () => {
    const site = { x: 150, z: 200 };
    const w = new World(mapWith([site]), { players: PLAYERS, seed: 1 });
    capital(w, 200, 200);
    const hw = BUILDINGS.barracks.w / 2;
    expect(reason(w, 'barracks', site.x, site.z)).toBe(RARE);
    // Footprint edge 1 m inside the circle, then 0.5 m clear of it (local +x is world +x at rot 0).
    expect(reason(w, 'barracks', site.x - RARE_RADIUS - hw + 1, site.z)).toBe(RARE);
    expect(reason(w, 'barracks', site.x - RARE_RADIUS - hw - 0.5, site.z)).not.toBe(RARE);
    // A Town Hall in open land too.
    const far = new World(mapWith([{ x: 320, z: 320 }]), { players: PLAYERS, seed: 1 });
    expect(reason(far, 'town_hall', 320, 324)).toBe(RARE);
    expect(reason(far, 'town_hall', 320, 360)).toBe('');
  });

  it('rareProblem tests a rotated footprint against every site', () => {
    const map = mapWith([
      { x: 100, z: 100 },
      { x: 300, z: 300 },
    ]);
    expect(rareProblem(map, 300, 300 + RARE_RADIUS + 2.5, 2, 2, 0)).toBe('');
    expect(rareProblem(map, 300, 300 + RARE_RADIUS + 1.5, 2, 2, 0)).toBe(RARE);
    // A long thin footprint along world x reaches the site; turned 90 degrees it does not.
    expect(rareProblem(map, 100 + RARE_RADIUS + 4, 100, 5, 0.5, 0)).toBe(RARE);
    expect(rareProblem(map, 100 + RARE_RADIUS + 4, 100, 5, 0.5, Math.PI / 2)).toBe('');
    expect(rareProblem(flatMap(200), 50, 50, 10, 10, 0)).toBe('');
  });

  it('Auto Farms slots keep off rare sites', () => {
    const plain = new World(flatMap(400), { players: PLAYERS, seed: 1 });
    const before = capital(plain, 200, 200).farmSlots;
    expect(before.length).toBeGreaterThan(4);
    // Sites right where the first and fourth fields would have gone.
    const sites = [before[0]!, before[3]!].map((s) => ({ x: s.x, z: s.z }));
    const w = new World(mapWith(sites), { players: PLAYERS, seed: 1 });
    const slots = capital(w, 200, 200).farmSlots;
    expect(slots.length).toBe(before.length);
    const h = BUILDINGS.farm.w / 2;
    for (const s of slots) {
      for (const r of sites) expect(circleHitsRect(r.x, r.z, RARE_RADIUS, s.x, s.z, h, h, s.rot, 0)).toBe(false);
      expect(checkPlacement(w, 0, 'farm', s.x, s.z, s.rot).reason).not.toBe(RARE);
    }
  });
});
