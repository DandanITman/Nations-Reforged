// Torches and building fires (play-test round 2, TECH 33.x): any enemy building can be attacked,
// soldiers throw torches that do a little damage and light a fire, fire burns by material and
// strength, and the burn times hit their targets roughly.

import { describe, expect, it, vi } from 'vitest';
import type { WallMaterial } from '../../src/data/forts';
import { TORCH } from '../../src/data/weapons';
import { setFootprint } from '../../src/sim/cities/footprint';
import { combatStateOf } from '../../src/sim/combat/state';
import { addFire, buildingFire, burnShare, douseFire, stepTorches, throwsTorches, torchDamage, torchMaterial } from '../../src/sim/combat/torches';
import { cityDefaults, isTarget, structureDefaults } from '../../src/sim/structures';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run, type Logged } from './combatHelpers';

// Towers and Town Halls do not shoot here: the burn times are measured without losses.
vi.mock('../../src/sim/combat/structureFire', async (orig) => ({ ...(await orig<object>()), stepStructureFire: () => undefined }));

/** A finished wall piece of `owner`, blocking its cells. */
function piece(world: World, owner: number, type: 'wall' | 'gate' | 'tower', x: number, z: number, material: WallMaterial, integrity: number, w = type === 'wall' ? 8.5 : 5, d = type === 'wall' ? 2.5 : 5): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity,
    maxIntegrity: integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 2,
    ...structureDefaults(type),
  };
  b.w = w;
  b.d = d;
  b.fort = { ring: 1, layout: 'tight', era: 2, material, buildTime: 100, paid: {}, weapon: type === 'tower' ? 'arrows' : null, height: type === 'tower' ? 8 : 5 };
  world.addBuilding(b);
  setFootprint(world, b, true);
  return b;
}

/** A finished normal building of `owner` (its type's integrity), or a site at `progress` share. */
function building(world: World, owner: number, type: BuildingTypeId, x: number, z: number, site = -1): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: site >= 0 ? 'site' : 'done',
    progress: 0,
    integrity: 0,
    maxIntegrity: 0,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  world.addBuilding(b);
  setFootprint(world, b, true);
  return b;
}

/** A finished Town Hall of `owner` with its city. */
function townHall(world: World, owner: number, x: number, z: number): Building {
  const b = building(world, owner, 'town_hall', x, z);
  b.integrity = b.maxIntegrity = 3000;
  const city: City = { id: world.newCityId(), owner, name: 'Test', x, z, level: 1, capital: false, radius: 0, townHall: b.id, region: -1, farmSlots: [], founded: 0, ...cityDefaults() };
  // Shielded: the attackers in its square do not capture it while the times are measured.
  city.shieldUntil = Infinity;
  world.addCity(city);
  b.city = city.id;
  return b;
}

function setHp(b: Building, hp: number, max = hp): Building {
  b.integrity = hp;
  b.maxIntegrity = max;
  return b;
}

/** Spawn `n` squads of `type` for player 0 south of `b` and order them at it. */
function attackers(world: World, b: Building, n: number, type = 'jp_hoko_spear', dist = 25): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < n; i++) {
    const x = b.x + (i - (n - 1) / 2) * 14;
    out.push(world.spawnSquad(0, type, { x, z: b.z - dist - b.d / 2 }, 0));
  }
  world.issue({ kind: 'attackBuilding', squadIds: out.map((s) => s.id), target: b.id });
  return out;
}

/**
 * Seconds from the first torch thrown until `b` is razed (or down to `share` of its integrity), at
 * most `max` from now: the walk to the building does not count.
 */
function burnTime(world: World, b: Building, max: number, share = 0): number {
  let first = -1;
  run(world, max, (log) => {
    if (first < 0 && log.some((l) => l.e.kind === 'torchThrown')) first = world.time;
    return b.state === 'razed' || b.integrity <= share * b.maxIntegrity + 1e-6;
  });
  return first < 0 ? Infinity : world.time - first;
}

const hitsOn = (log: Logged[], b: Building) => ofKind(log, 'structureHit').filter((e) => e.building === b.id);

describe('torch rules', () => {
  it('every player building is a target; map sites are not', () => {
    const world = flatWorld(1);
    for (const type of ['farm', 'market', 'barracks', 'town_hall', 'wall', 'gate', 'tower', 'border_fort', 'wonder'] as const) {
      expect(isTarget(building(world, 1, type, 60, 60))).toBe(true);
    }
    expect(isTarget(building(world, 1, 'signal_tower', 60, 60))).toBe(false);
  });

  it('materials: wood burns fast, earth and mudbrick slow, stone slow; Town Halls stone; sites as wood x siteMult', () => {
    const world = flatWorld(2);
    const wood = piece(world, 1, 'wall', 60, 60, 'wood', 340);
    const stone = piece(world, 1, 'wall', 80, 60, 'stone', 935);
    const mud = piece(world, 1, 'wall', 100, 60, 'mudbrick', 600);
    const earth = piece(world, 1, 'wall', 120, 60, 'earth', 1300);
    const gate = piece(world, 1, 'gate', 140, 60, 'stone', 1100);
    const market = setHp(building(world, 1, 'market', 60, 120), 1200);
    const hall = townHall(world, 1, 120, 140);
    expect(torchMaterial(market)).toBe('wood');
    expect(torchMaterial(hall)).toBe('stone');
    expect(torchMaterial(stone)).toBe('stone');
    expect(burnShare(wood)).toBeGreaterThan(burnShare(mud));
    expect(burnShare(mud)).toBeGreaterThan(burnShare(stone));
    expect(burnShare(earth)).toBeLessThan(burnShare(mud));
    expect(burnShare(stone)).toBeGreaterThan(0);
    expect(burnShare(hall)).toBe(burnShare(stone));
    expect(torchDamage(wood)).toBe(TORCH.damage);
    expect(torchDamage(stone)).toBeCloseTo(TORCH.damage / 3);
    // A stone gate's timber leaves burn faster than its wall.
    expect(burnShare(gate)).toBeGreaterThan(burnShare(stone));
    const site = building(world, 1, 'tower', 160, 60, 0.2);
    site.fort = { ...stone.fort! };
    expect(torchDamage(site)).toBe(TORCH.damage * TORCH.siteMult);
    expect(burnShare(site)).toBe(TORCH.burn.wood * TORCH.siteMult);
  });

  it('who throws: foot and cavalry and archers; never rams, ladders, engines, guns, fire pot throwers or civil units', () => {
    const world = flatWorld(3);
    const yes = ['jp_hoko_spear', 'en_huscarl', 'en_knight', 'en_longbowman'];
    const no = ['en_ram', 'eg_ladder_crew', 'en_trebuchet', 'eg_naffatun', 'en_citizen'];
    for (const t of yes) expect(throwsTorches(world.spawnSquad(0, t, { x: 50, z: 50 }, 0))).toBe(true);
    for (const t of no) expect(throwsTorches(world.spawnSquad(0, t, { x: 50, z: 50 }, 0))).toBe(false);
  });

  it('wall fires burn integrity down by material and go out by themselves in 28 s', () => {
    const world = flatWorld(4);
    const wood = piece(world, 1, 'wall', 60, 60, 'wood', 1000);
    const stone = piece(world, 1, 'wall', 120, 60, 'stone', 1000);
    addFire(world, wood, 1, 0);
    addFire(world, stone, 1, 0);
    expect(buildingFire(world, wood)).toBe(1);
    // Ten seconds of full-ish fire: wood loses far more than stone.
    for (let i = 0; i < 200; i++) stepTorches(world, 0.05);
    const woodLost = 1000 - wood.integrity;
    const stoneLost = 1000 - stone.integrity;
    expect(woodLost).toBeGreaterThan(120);
    expect(woodLost).toBeLessThan(220);
    expect(stoneLost).toBeGreaterThan(20);
    expect(stoneLost).toBeLessThan(woodLost / 4);
    expect(buildingFire(world, wood)).toBeCloseTo(1 - 10 * TORCH.decay, 2);
    for (let i = 0; i < 18 * 20; i++) stepTorches(world, 0.05);
    expect(buildingFire(world, wood)).toBe(0);
    expect(buildingFire(world, stone)).toBe(0);
    const left = wood.integrity;
    for (let i = 0; i < 100; i++) stepTorches(world, 0.05);
    expect(wood.integrity).toBe(left);
  });

  it('ordinary buildings sustain fire until doused below the threshold, but an armed keep cools on its own', () => {
    const world = flatWorld(41);
    const house = setHp(building(world, 1, 'house', 60, 60), 400);
    const keep = setHp(building(world, 1, 'royal_keep', 120, 60), 4500);
    addFire(world, house, TORCH.sustained, 0);
    addFire(world, keep, 1, 0);
    for (let i = 0; i < 200; i++) stepTorches(world, 0.05);
    expect(buildingFire(world, house)).toBe(TORCH.sustained);
    expect(buildingFire(world, keep)).toBeCloseTo(1 - 10 * TORCH.decay, 5);
    douseFire(world, house, 0.1);
    expect(buildingFire(world, house)).toBeGreaterThan(0);
    for (let i = 0; i < 400; i++) stepTorches(world, 0.05);
    expect(buildingFire(world, house)).toBe(0);
    expect(buildingFire(world, keep)).toBe(0);
    expect(house.state).toBe('done');
    expect(keep.state).toBe('done');
  });

  it('builders put a fire out faster', () => {
    const world = flatWorld(5);
    const b = piece(world, 1, 'wall', 60, 60, 'wood', 1000);
    addFire(world, b, 1, 0);
    for (let i = 0; i < 20; i++) douseFire(world, b, 0.05);
    expect(buildingFire(world, b)).toBeCloseTo(1 - TORCH.douse, 5);
    for (let i = 0; i < 20; i++) douseFire(world, b, 0.05);
    expect(buildingFire(world, b)).toBe(0);
  });

  it('burn damage goes through damageBuilding with the attacker: a Town Hall holds at its break share', () => {
    const world = flatWorld(6);
    const hall = townHall(world, 1, 120, 120);
    hall.integrity = 320;
    addFire(world, hall, 1, 0);
    const log = run(world, 30);
    const fire = hitsOn(log, hall).filter((h) => h.cause === 'fire');
    expect(fire.length).toBeGreaterThan(10);
    expect(hall.state).toBe('done');
    expect(hall.integrity).toBeGreaterThanOrEqual(300 - 1e-6);
  });
});

describe('torch squads', () => {
  it('a spear squad throws staggered torches that fly, land, hurt and light a market', () => {
    const world = flatWorld(7);
    const market = setHp(building(world, 1, 'market', 120, 140), 1200);
    const [sq] = attackers(world, market, 1);
    const log = run(world, 12);
    const thrown = ofKind(log, 'torchThrown').filter((e) => e.squad === sq!.id);
    expect(thrown.length).toBeGreaterThan(8);
    // Staggered: not all in one tick.
    expect(new Set(thrown.map((e) => Math.round(e.t * 1000) + e.tx)).size).toBe(thrown.length);
    for (const e of thrown) {
      expect(e.building).toBe(market.id);
      expect(e.t).toBeGreaterThan(0.3);
      expect(e.t).toBeLessThan(2);
      expect(Math.hypot(e.tx - e.x, e.tz - e.z)).toBeLessThan(TORCH.range + 8);
    }
    const hits = hitsOn(log, market);
    expect(hits.some((h) => h.cause === 'torch')).toBe(true);
    expect(hits.some((h) => h.cause === 'fire')).toBe(true);
    for (const h of hits.filter((x) => x.cause === 'torch')) expect(h.damage).toBe(TORCH.damage);
    expect(buildingFire(world, market)).toBeGreaterThan(0.5);
    // Soldiers played the torch action.
    expect(sq!.soldiers.some((s) => s.action === 'torch' || s.actionDur === TORCH.clip)).toBe(true);
  });

  it('ranged infantry shoot defenders by the building first, then throw torches', () => {
    const world = flatWorld(8);
    const market = setHp(building(world, 1, 'market', 120, 150), 1e6);
    const guard = world.spawnSquad(1, 'en_billman', { x: 120, z: 160 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [guard.id], stance: 'holdFire' });
    const archers = world.spawnSquad(0, 'en_longbowman', { x: 120, z: 60 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [archers.id], target: market.id });
    const log = run(world, 25);
    expect(archers.target).toBe(guard.id);
    expect(ofKind(log, 'torchThrown').filter((e) => e.squad === archers.id)).toHaveLength(0);
    const cs = combatStateOf(world);
    for (const so of guard.soldiers) if (so.alive) so.alive = false;
    guard.destroyed = true;
    void cs;
    const log2 = run(world, 40);
    expect(ofKind(log2, 'torchThrown').filter((e) => e.squad === archers.id).length).toBeGreaterThan(3);
  });

  it('archers resume a detour to the hall when their target takes shelter', () => {
    const world = flatWorld(18);
    const hall = townHall(world, 1, 120, 150);
    // The direct line to torch range is blocked. Getting around the wall takes a path search.
    piece(world, 1, 'wall', 120, 132, 'stone', 9000, 16);
    world.step(); // Let navigation incorporate the new buildings before the approach.
    const archers = world.spawnSquad(0, 'en_longbowman', { x: 120, z: 114 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [archers.id], target: hall.id });
    run(world, 0.5);
    expect(archers.path.length).toBeGreaterThan(0);
    const citizen = world.spawnSquad(1, 'en_citizen', { x: 120, z: 140 }, Math.PI);
    run(world, 2, () => archers.target === citizen.id);
    expect(archers.target).toBe(citizen.id);
    expect(archers.path).toHaveLength(0);
    citizen.garrison = hall.id;
    world.step();
    expect(archers.target).toBe(-1);
    const log = run(world, 25);
    expect(hitsOn(log, hall).some((hit) => hit.cause === 'torch')).toBe(true);
  });

  it('sites and freshly placed pieces fall in a few seconds', () => {
    const world = flatWorld(9);
    // A stone wall piece just placed by Fortify: a site at 10 percent.
    const fresh = piece(world, 1, 'wall', 60, 140, 'stone', 935);
    fresh.state = 'site';
    fresh.integrity = 93.5;
    attackers(world, fresh, 1);
    const a = burnTime(world, fresh, 30);
    expect(fresh.state).toBe('razed');
    // A market site half built.
    const w2 = flatWorld(10);
    const site = building(w2, 1, 'market', 120, 140, 0.5);
    setHp(site, 660, 1200);
    attackers(w2, site, 1);
    const b = burnTime(w2, site, 40);
    expect(site.state).toBe('razed');
    // eslint-disable-next-line no-console
    console.log(`torch timing: fresh stone wall site ${a.toFixed(1)} s, half-built market site ${b.toFixed(1)} s`);
    expect(a).toBeLessThan(4);
    expect(b).toBeLessThan(8);
  });
});

describe('burn time targets (one squad of 16 unless noted)', () => {
  const cases: { name: string; make: (w: World) => Building; squads: number; lo: number; hi: number; share?: number }[] = [
    { name: 'a market (1200, wood)', make: (w) => setHp(building(w, 1, 'market', 120, 140), 1200), squads: 1, lo: 25, hi: 50 },
    { name: 'a wooden wall piece (340)', make: (w) => piece(w, 1, 'wall', 120, 140, 'wood', 340), squads: 1, lo: 8, hi: 17 },
    { name: 'a stone wall piece (935)', make: (w) => piece(w, 1, 'wall', 120, 140, 'stone', 935), squads: 1, lo: 20, hi: 40 },
    { name: 'a long stone span (3000), 2 squads', make: (w) => piece(w, 1, 'wall', 120, 140, 'stone', 3000, 25), squads: 2, lo: 12, hi: 28 },
    { name: 'a stone tower (1400)', make: (w) => piece(w, 1, 'tower', 120, 140, 'stone', 1400), squads: 1, lo: 40, hi: 80 },
    { name: 'a Town Hall to 10 percent, 3 squads', make: (w) => townHall(w, 1, 120, 140), squads: 3, lo: 100, hi: 190, share: 0.1 },
  ];
  for (const c of cases) {
    it(`${c.name}`, () => {
      const world = flatWorld(20);
      const b = c.make(world);
      attackers(world, b, c.squads);
      const burn = burnTime(world, b, 300, c.share ?? 0);
      // eslint-disable-next-line no-console
      console.log(`torch timing: ${c.name}: ${burn.toFixed(1)} s after the first torch`);
      expect(burn).toBeGreaterThan(c.lo);
      expect(burn).toBeLessThan(c.hi);
    });
  }
});
