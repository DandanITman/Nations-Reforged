import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import {
  acceptsWorker,
  builderSlots,
  civilUnitFor,
  idleIds,
  isIdleCivil,
  lastWorkerOf,
  MIN_WORK_SPOTS,
  nearestIdle,
  nextInCycle,
  workerRole,
  workerSlots,
} from '../../src/input/civilQueries';
import {
  buildCost,
  cityCount,
  GRID_FACING,
  everyCityHas,
  freeSlotCount,
  nearestFreeSlot,
  nearHallSite,
  ROT_STEP,
  rotateSteps,
  snapFarm,
  snapToGrid,
  unlockedSlots,
} from '../../src/input/placement';
import type { Building, City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { buildBlockReason } from '../../src/ui/BuildMenu';
import { lineUpgradeOf, queueKeyOf, unlockAge } from '../../src/ui/BuildingPanel';
import { fillTerritoryTint, BORDER_ALPHA, TINT_ALPHA } from '../../src/ui/minimapTerritory';
import { workplaceReadout } from '../../src/ui/WorkerBadge';
import { jobLabel } from '../../src/ui/squadStatus';
import { flatMap, PLAYERS } from '../sim/helpers';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';

function world(): World {
  return new World(flatMap(400), { players: PLAYERS, seed: 5 });
}

function building(w: World, type: BuildingTypeId, x: number, z: number, owner = 0, city = -1): Building {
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

function city(w: World, owner: number, x: number, z: number, hall: number): City {
  const c: City = {
    id: w.newCityId(),
    owner,
    name: `City ${owner}`,
    x,
    z,
    level: 1,
    capital: true,
    radius: 70,
    townHall: hall,
    region: 0,
    farmSlots: [
      { x: x + 30, z, rot: 0, building: -1 },
      { x: x - 30, z, rot: 0, building: -1 },
      { x, z: z + 30, rot: 0, building: -1 },
    ],
    founded: 0,
  ...cityDefaults(),
  };
  w.addCity(c);
  return c;
}

describe('idle citizens', () => {
  it('finds idle citizens in id order and cycles through them', () => {
    const w = world();
    const a = w.spawnSquad(0, 'jp_citizen', { x: 50, z: 50 }, 0);
    const b = w.spawnSquad(0, 'jp_citizen', { x: 90, z: 50 }, 0);
    const busy = w.spawnSquad(0, 'jp_citizen', { x: 60, z: 50 }, 0);
    busy.job = { kind: 'gather', building: 1 };
    w.spawnSquad(1, 'en_citizen', { x: 52, z: 50 }, 0);
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 70, z: 70 }, 0);
    expect(isIdleCivil(busy)).toBe(false);
    const ids = idleIds(w, 0, 'citizen', []);
    expect(ids).toEqual([a.id, b.id]);
    expect(nextInCycle(ids, -1)).toBe(a.id);
    expect(nextInCycle(ids, a.id)).toBe(b.id);
    expect(nextInCycle(ids, b.id)).toBe(a.id);
    expect(nextInCycle([], 3)).toBe(-1);
    expect(nearestIdle(w, 0, 'citizen', 85, 50)).toBe(b);
    expect(nearestIdle(w, 0, 'scholar', 85, 50)).toBeNull();
    b.moving = true;
    expect(idleIds(w, 0, 'citizen', [])).toEqual([a.id]);
  });

  it('labels civil jobs for the squad cards', () => {
    const w = world();
    const farm = building(w, 'farm', 100, 100);
    const sq = w.spawnSquad(0, 'jp_citizen', { x: 50, z: 50 }, 0);
    expect(jobLabel(w, sq)).toBe('Idle');
    sq.job = { kind: 'gather', building: farm.id };
    expect(jobLabel(w, sq)).toBe('Farming');
    sq.job = { kind: 'build', building: farm.id };
    expect(jobLabel(w, sq)).toBe('Repairing');
    farm.state = 'site';
    expect(jobLabel(w, sq)).toBe('Building');
    sq.job = { kind: 'trade', route: 1 };
    expect(jobLabel(w, sq)).toBe('Trading');
  });
});

describe('work orders', () => {
  it('sends citizens to sites, repairs and gathering, scholars to the university', () => {
    const w = world();
    const farm = building(w, 'farm', 100, 100);
    const uni = building(w, 'university', 150, 100);
    const barracks = building(w, 'barracks', 200, 100);
    expect(acceptsWorker(farm, 'citizen')).toBe(true);
    expect(acceptsWorker(farm, 'scholar')).toBe(false);
    expect(acceptsWorker(uni, 'scholar')).toBe(true);
    expect(acceptsWorker(uni, 'citizen')).toBe(false);
    expect(acceptsWorker(barracks, 'citizen')).toBe(false);
    barracks.integrity = 100;
    expect(acceptsWorker(barracks, 'citizen')).toBe(true);
    barracks.state = 'site';
    expect(acceptsWorker(barracks, 'citizen')).toBe(true);
    expect(acceptsWorker(barracks, 'military')).toBe(false);
    expect(workerRole(uni)).toBe('scholar');
    expect(workerRole(barracks)).toBe('citizen');
    expect(workerSlots(farm)).toBe(2);
    expect(workerSlots(barracks)).toBe(0);
    barracks.municipal = 'cityfort';
    expect(acceptsWorker(barracks, 'citizen')).toBe(false);
    expect(workerRole(barracks)).toBeNull();
    expect(builderSlots(barracks)).toBe(0);
    expect(civilUnitFor('egypt', 'citizen')!.id).toBe('eg_citizen');
  });

  it('sends caravans to a finished market only', () => {
    const w = world();
    const market = building(w, 'market', 100, 100);
    const farm = building(w, 'farm', 150, 100);
    expect(acceptsWorker(market, 'caravan')).toBe(true);
    expect(acceptsWorker(farm, 'caravan')).toBe(false);
    expect(acceptsWorker(market, 'merchant')).toBe(false);
    market.state = 'site';
    expect(acceptsWorker(market, 'caravan')).toBe(false);
  });

  it('finds the last squad still working at a building, and the builder limit of a site', () => {
    const w = world();
    const farm = building(w, 'farm', 100, 100);
    const other = building(w, 'farm', 150, 100);
    const a = w.spawnSquad(0, 'jp_citizen', { x: 90, z: 100 }, 0);
    const b = w.spawnSquad(0, 'jp_citizen', { x: 92, z: 100 }, 0);
    a.job = { kind: 'gather', building: farm.id };
    b.job = { kind: 'gather', building: farm.id };
    farm.workers.push(a.id, b.id);
    expect(lastWorkerOf(w, farm)).toBe(b);
    // b left for another farm, but the sim has not pruned the list yet: a is the last one working here.
    b.job = { kind: 'gather', building: other.id };
    expect(lastWorkerOf(w, farm)).toBe(a);
    a.job = null;
    expect(lastWorkerOf(w, farm)).toBeNull();
    expect(builderSlots(building(w, 'barracks', 200, 200))).toBe(MIN_WORK_SPOTS);
    expect(builderSlots(building(w, 'university', 250, 200))).toBe(Math.max(7, MIN_WORK_SPOTS));
  });
});

describe('workplace readout', () => {
  it('shows capacity before construction and counts gather jobs separately from builders', () => {
    const w = world();
    const mine = building(w, 'mine', 100, 100);
    const citizen = w.spawnSquad(0, 'jp_citizen', { x: 90, z: 100 }, 0);
    expect(workplaceReadout(w, 'mine', 100, 100)).toMatchObject({ slots: 6, assigned: 0 });
    mine.state = 'site';
    citizen.job = { kind: 'build', building: mine.id };
    mine.workers.push(citizen.id);
    expect(workplaceReadout(w, 'mine', 100, 100, mine)).toMatchObject({ slots: 6, assigned: 0 });
    mine.state = 'done';
    citizen.job = { kind: 'gather', building: mine.id };
    expect(workplaceReadout(w, 'mine', 100, 100, mine)).toMatchObject({ slots: 6, assigned: 1 });
    citizen.job = null;
    expect(workplaceReadout(w, 'mine', 100, 100, mine).assigned).toBe(0);
  });

  it('shows the placement threshold separately from capacity and uses the correct staffing roles', () => {
    const w = world();
    expect(workplaceReadout(w, 'woodcutter', 100, 100)).toMatchObject({ slots: 6, detail: '0 trees within 25 m · 8 needed' });
    expect(workplaceReadout(w, 'university', 100, 100).label).toBe('7 scholar slots');
    expect(workplaceReadout(w, 'farm', 100, 100).slots).toBe(2);
  });
});

describe('placement rules', () => {
  it('starts aligned to the world grid and turns in 15 degree steps', () => {
    expect(GRID_FACING).toBe(0);
    expect(rotateSteps(GRID_FACING, 6)).toBeCloseTo(Math.PI / 2);
    expect(rotateSteps(0, 2)).toBeCloseTo(2 * ROT_STEP);
    expect(rotateSteps(Math.PI - ROT_STEP / 2, 1)).toBeCloseTo(-Math.PI + ROT_STEP / 2);
    expect(snapToGrid(10.26)).toBeCloseTo(10.5);
    expect(snapToGrid(10.24)).toBeCloseTo(10);
  });

  it('snaps farms to a free slot under the cursor of the nearest own city', () => {
    const w = world();
    const hall = building(w, 'town_hall', 200, 200);
    const c = city(w, 0, 200, 200, hall.id);
    expect(freeSlotCount(w, c)).toBe(3);
    expect(snapFarm(w, 0, 235, 205)).toBe(c.farmSlots[0]);
    // Away from every free slot the farm goes where the cursor is (placed by hand).
    expect(snapFarm(w, 0, 215, 185)).toBeNull();
    const farm = building(w, 'farm', 230, 200, 0, c.id);
    c.farmSlots[0]!.building = farm.id;
    expect(freeSlotCount(w, c)).toBe(2);
    expect(snapFarm(w, 0, 235, 205)).toBeNull();
    expect(snapFarm(w, 0, 203, 226)).toBe(c.farmSlots[2]);
    // A ruin still holds its slot; a cleared farm frees it.
    farm.state = 'razed';
    expect(nearestFreeSlot(w, c, 235, 205)).toBe(c.farmSlots[2]);
    w.removeBuilding(farm.id);
    expect(nearestFreeSlot(w, c, 235, 205)).toBe(c.farmSlots[0]);
    // A skipped slot (just placed) is passed over.
    expect(nearestFreeSlot(w, c, 235, 205, (s) => s === c.farmSlots[0])).toBe(c.farmSlots[2]);
    // Only the slots the city level opens count (level 1 opens 4 of them).
    for (let i = 0; i < 5; i++) c.farmSlots.push({ x: 0, z: 0, rot: 0, building: -1 });
    expect(unlockedSlots(c)).toBe(4);
    expect(freeSlotCount(w, c)).toBe(4);
    c.level = 0;
    expect(freeSlotCount(w, c)).toBe(0);
    expect(snapFarm(w, 0, 235, 205)).toBeNull();
    c.level = 1;
    expect(snapFarm(w, 0, 231, 199)).toBe(c.farmSlots[0]);
    // Out of reach, or another player's city: no snap.
    expect(snapFarm(w, 0, 390, 390)).toBeNull();
    expect(snapFarm(w, 1, 231, 199)).toBeNull();
  });
});

describe('build menu reasons', () => {
  it('greys by age, city limit, one per city and price', () => {
    const w = world();
    const ps = w.player(0);
    ps.resources.timber = 1000;
    ps.resources.stone = 1000;
    ps.resources.wealth = 1000;
    ps.cityLimit = 2;
    expect(buildBlockReason(w, 0, ps, 'university')).toBe('Needs the Classical Age');
    expect(buildBlockReason(w, 0, ps, 'barracks')).toBe('');
    const hall = building(w, 'town_hall', 100, 100);
    const c = city(w, 0, 100, 100, hall.id);
    expect(cityCount(w, 0)).toBe(1);
    const site = building(w, 'town_hall', 300, 300);
    site.state = 'site';
    expect(cityCount(w, 0)).toBe(2);
    expect(buildBlockReason(w, 0, ps, 'town_hall')).toBe('City limit reached (2)');
    expect(everyCityHas(w, 0, 'library')).toBe(false);
    building(w, 'library', 120, 100, 0, c.id);
    expect(everyCityHas(w, 0, 'library')).toBe(true);
    expect(buildBlockReason(w, 0, ps, 'library')).toBe('Only one Library per city');
    ps.resources.timber = 10;
    expect(buildBlockReason(w, 0, ps, 'barracks')).toBe('Need 140 more Timber');
  });

  it('the first new Town Hall needs no wealth; after one city is founded it does', () => {
    const w = world();
    const ps = w.player(0);
    ps.resources.timber = 1000;
    ps.resources.stone = 1000;
    ps.resources.wealth = 0;
    const hall = building(w, 'town_hall', 100, 100);
    city(w, 0, 100, 100, hall.id);
    expect(buildCost(w, 0, 'town_hall').wealth).toBeUndefined();
    expect(buildBlockReason(w, 0, ps, 'town_hall')).toBe('');
    ps.citiesFounded = 1;
    expect(buildCost(w, 0, 'town_hall').wealth).toBe(100);
    expect(buildBlockReason(w, 0, ps, 'town_hall')).toBe('Need 100 more Wealth');
    expect(buildCost(w, 0, 'barracks')).toEqual({ timber: 150 });
  });

  it('greys farms when no own city has a free open farm slot', () => {
    const w = world();
    const ps = w.player(0);
    ps.resources.timber = 1000;
    expect(buildBlockReason(w, 0, ps, 'farm')).toBe('No free farm slots');
    const hall = building(w, 'town_hall', 200, 200);
    const c = city(w, 0, 200, 200, hall.id);
    expect(buildBlockReason(w, 0, ps, 'farm')).toBe('');
    for (const s of c.farmSlots) s.building = building(w, 'farm', s.x, s.z, 0, c.id).id;
    expect(buildBlockReason(w, 0, ps, 'farm')).toBe('No free farm slots');
    // Level 1 opens 4 slots: a fifth one waits for the next level.
    c.farmSlots.push({ x: 0, z: 0, rot: 0, building: -1 }, { x: 0, z: 0, rot: 0, building: -1 });
    expect(buildBlockReason(w, 0, ps, 'farm')).toBe('');
    c.farmSlots[3]!.building = building(w, 'farm', 10, 10, 0, c.id).id;
    expect(buildBlockReason(w, 0, ps, 'farm')).toBe('More farm slots open at the next city level');
  });

  it('keeps new Town Halls away from rising ones', () => {
    const w = world();
    const site = building(w, 'town_hall', 100, 100, 1);
    site.state = 'site';
    expect(nearHallSite(w, 200, 100)).toBe(true);
    expect(nearHallSite(w, 260, 100)).toBe(false);
    site.state = 'done';
    expect(nearHallSite(w, 200, 100)).toBe(false);
  });
});

describe('queue list key', () => {
  it('changes with the queued types, and with repeat when the queue is empty', () => {
    const w = world();
    const b = building(w, 'barracks', 100, 100);
    expect(queueKeyOf(b)).toBe('empty');
    b.repeat = 'jp_yari_ashigaru';
    expect(queueKeyOf(b)).toBe('repeat');
    b.queue.push({ typeId: 'jp_yari_ashigaru', progress: 0, time: 30, paid: {} });
    expect(queueKeyOf(b)).toBe('jp_yari_ashigaru,');
  });
});

describe('line units', () => {
  it('offers an upgrade only for a line that has an older unit', () => {
    const w = world();
    const ps = w.player(0);
    ps.age = 3;
    ps.lineUnit = {};
    expect(lineUpgradeOf(ps, 'japan', 'spear')).toBeNull();
    // The Medieval spear unit is already the newest for the Medieval age.
    ps.lineUnit.spear = 'jp_yari_ashigaru';
    expect(lineUpgradeOf(ps, 'japan', 'spear')).toBeNull();
    // The Gunpowder age brings Nagae pikes; the Ancient Hoko spears go straight to the newest one.
    ps.age = 4;
    expect(lineUpgradeOf(ps, 'japan', 'spear')).toBe('jp_nagae_pike');
    ps.lineUnit.spear = 'jp_hoko_spear';
    expect(lineUpgradeOf(ps, 'japan', 'spear')).toBe('jp_nagae_pike');
    ps.lineUnit.spear = 'jp_nagae_pike';
    expect(lineUpgradeOf(ps, 'japan', 'spear')).toBeNull();
    // A line with an outdated unit id gets the newest defined one.
    ps.lineUnit.gunpowder = 'jp_old_gun';
    expect(lineUpgradeOf(ps, 'japan', 'gunpowder')).toBe('jp_teppo_ashigaru');
  });

  it('finds the age a line first has a unit', () => {
    // The Ancient to Gunpowder units are all defined, so lines open in the age the roster names.
    expect(unlockAge('japan', 'spear', 1)).toBe(2);
    expect(unlockAge('japan', 'spear', 3)).toBe(4);
    expect(unlockAge('japan', 'gunpowder', 1)).toBe(4);
    expect(unlockAge('japan', 'lightCav', 1)).toBe(2);
    expect(unlockAge('japan', 'heavyCav', 1)).toBe(3);
    expect(unlockAge('egypt', 'heavyCav', 1)).toBe(2);
    expect(unlockAge('england', 'siege', 1)).toBe(2);
    expect(unlockAge('japan', 'support', 1)).toBe(0);
  });
});

describe('territory tint', () => {
  it('tints owned cells and marks borders stronger', () => {
    const cols = 4;
    const rows = 3;
    const owner = new Int8Array([0, 0, 0, -1, 0, 0, 0, -1, 1, 1, 1, 1]);
    const out = new Uint8ClampedArray(cols * rows * 4);
    fillTerritoryTint(owner, cols, rows, (o) => (o === 0 ? 0x2f6fdb : 0xd63a2f), out);
    // Cell (1, 0): neighbours all owner 0 or the edge, and (1, 1) below is 0: inner.
    expect(out[(0 * cols + 1) * 4 + 3]).toBe(TINT_ALPHA);
    // Cell (2, 0) touches the unowned (3, 0): border.
    expect(out[(0 * cols + 2) * 4 + 3]).toBe(BORDER_ALPHA);
    // Cell (0, 1) sits over owner 1 at (0, 2): border. Colour is the owner's.
    expect(out[(1 * cols + 0) * 4 + 3]).toBe(BORDER_ALPHA);
    expect(out[(1 * cols + 0) * 4]).toBe(0x2f);
    // Unowned cells are clear.
    expect(out[(0 * cols + 3) * 4 + 3]).toBe(0);
    expect(out[(2 * cols + 3) * 4]).toBe(0xd6);
  });
});
