// Capture and victory (docs/TECH.md section 23.2): the capture bar, flips with unrest and a shield,
// capitals that must burn down to their broken floor and are then captured (play-test round 12), defeat
// and victory, patriots, rebuild and water.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, POP_PER_CITY_LEVEL, type BuildingTypeId } from '../../src/data/buildings';
import { CAPTURE, PATRIOT_SQUADS, WATER } from '../../src/data/forts';
import { GATHER_RATE } from '../../src/data/resources';
import { TerrainKind } from '../../src/sim/map/types';
import { captureProblem, findWaterPoint, flipCity, rebuildOffer } from '../../src/sim/capture';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { damageBuilding, razeBuilding } from '../../src/sim/structures';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity } from './fortsHelpers';
import { flatMap, PLAYERS } from './helpers';

// ---- Fixtures ----

function captureWorld(seed = 1, carve?: (w: World) => void): World {
  const map = flatMap(480);
  const world = new World(map, { players: PLAYERS, seed });
  carve?.(world);
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

function run(world: World, seconds: number, log: SimEvent[] = [], until?: (e: SimEvent) => boolean): SimEvent[] {
  let seq = world.events.lastSeq;
  let done = false;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks && !done; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
      if (until?.(e)) done = true;
    });
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;

/** Events pushed while `fn` runs (direct calls, outside a tick). */
function during(world: World, log: SimEvent[], fn: () => void): void {
  const seq = world.events.lastSeq;
  fn();
  world.events.forEachSince(seq, (e) => log.push(e));
}

/** A finished building placed directly (no placement rules). */
function built(world: World, p: number, type: BuildingTypeId, x: number, z: number, rot: number, city: number): Building {
  const b = placeBuilding(world, p, type, x, z, rot, city, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

/** A second, non-capital city of `p` with a finished Town Hall at (x, z). */
function secondCity(world: World, p: number, x: number, z: number): City {
  const th = built(world, p, 'town_hall', x, z, 0, -1);
  return world.getCity(th.city)!;
}

/** A finished wall piece of a city's ring (Fortify places these; here by hand). */
function wallPiece(world: World, p: number, city: City, x: number, z: number): Building {
  const b = placeBuilding(world, p, 'wall', x, z, 0, city.id, false);
  b.maxIntegrity = 400;
  b.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 20, paid: { timber: 40 }, weapon: null, height: 3 };
  finishBuilding(world, econOf(world), b);
  return b;
}

/** Infantry of `p` around a city square, standing their ground, facing the Town Hall. */
function holdSquare(world: World, p: number, typeId: string, city: City, count: number): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const x = city.x + Math.sin(a) * 15;
    const z = city.z + Math.cos(a) * 15;
    const sq = world.spawnSquad(p, typeId, { x, z }, Math.atan2(city.x - x, city.z - z));
    sq.stance = 'standGround';
    out.push(sq);
  }
  return out;
}

// ---- Capture of an ordinary city ----

describe('capturing a city', () => {
  it('flips a non-capital city: owners, unrest, shield, walls razed, traps gone, cityCaptured', () => {
    const world = captureWorld();
    const city = secondCity(world, 1, 360, 330);
    expect(city.capital).toBe(false);
    const wall = wallPiece(world, 1, city, 360, 296);
    const barracks = built(world, 1, 'barracks', 328, 306, 0, city.id);
    barracks.queue.push({ typeId: 'en_briton_spear', progress: 0, time: 1000, paid: { food: 60, timber: 30 } });
    world.addTrap({ id: world.newTrapId(), type: 'spike_pit', owner: 1, x: 380, z: 352, host: -1, state: 'armed', charges: 2, timer: 0, seenBy: 2 });
    const slot = city.farmSlots[0]!;
    const farm = built(world, 1, 'farm', slot.x, slot.z, slot.rot, city.id);
    const farmer = world.spawnSquad(1, 'en_citizen', { x: slot.x, z: slot.z + 9 }, 0);
    world.issue({ kind: 'work', player: 1, squadIds: [farmer.id], building: farm.id });
    const ps0 = world.player(0);
    const ps1 = world.player(1);
    const food1 = ps1.resources.food - ps1.stats.gathered.food;

    holdSquare(world, 0, 'jp_yari_ashigaru', city, 5);
    const log = run(world, 2);
    expect(ofKind(log, 'captureStart')).toHaveLength(1);
    expect(ofKind(log, 'captureStart')[0]).toMatchObject({ city: city.id, owner: 1, by: 0 });
    expect(city.capturer).toBe(0);
    expect(city.capture).toBeGreaterThan(0);
    expect(captureProblem(world, 0, city.id)).toBeNull();
    expect(captureProblem(world, 1, city.id)).toBe('Your own city');

    run(world, CAPTURE.time + 10, log, (e) => e.kind === 'cityCaptured');
    const captured = ofKind(log, 'cityCaptured');
    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({ city: city.id, from: 1, to: 0 });
    expect(city.owner).toBe(0);
    expect(city.capture).toBe(0);
    expect(city.capturer).toBe(-1);
    expect(city.unrestUntil).toBeCloseTo(world.time + CAPTURE.unrest, 0);
    expect(city.shieldUntil).toBeCloseTo(world.time + CAPTURE.shield, 0);
    // Every building of the city changed hands; wall pieces are foundations of the new owner.
    for (const b of world.buildings.filter((x) => x.city === city.id)) expect(b.owner).toBe(0);
    expect(wall.state).toBe('razed');
    expect(ofKind(log, 'buildingRazed').some((e) => e.building === wall.id)).toBe(true);
    expect(world.getBuilding(city.townHall)!.state).toBe('done');
    expect(barracks.state).toBe('done');
    // Queues are dropped with no refund; workers lose their jobs; traps are gone.
    expect(barracks.queue).toHaveLength(0);
    expect(ps1.resources.food - ps1.stats.gathered.food).toBeCloseTo(food1, 6);
    expect(farmer.job).toBeNull();
    expect(world.traps).toHaveLength(0);
    // Territory, population caps and gather caps follow.
    expect(world.territory.ownerAt(city.x, city.z + 30)).toBe(0);
    expect(ps0.popCap).toBe(2 * POP_PER_CITY_LEVEL[1]!);
    expect(ps1.popCap).toBe(POP_PER_CITY_LEVEL[1]!);
    expect(ps0.caps.food).toBeGreaterThan(ps1.caps.food);
  });

  it('only infantry capture, defenders stop the bar and an empty square drains it', () => {
    const world = captureWorld(2);
    const city = secondCity(world, 1, 360, 330);
    // Cavalry alone do nothing.
    holdSquare(world, 0, 'jp_mounted_samurai', city, 2);
    const log = run(world, 3);
    expect(ofKind(log, 'captureStart')).toHaveLength(0);
    expect(city.capture).toBe(0);

    const foot = holdSquare(world, 0, 'jp_yari_ashigaru', city, 2);
    run(world, 6, log);
    const filled = city.capture;
    expect(filled).toBeGreaterThan(0.1);
    // A defending squad in the square holds the bar where it is.
    const guard = world.spawnSquad(1, 'en_briton_spear', { x: city.x, z: city.z - 14 }, 0);
    guard.stance = 'standGround';
    run(world, 0.3, log);
    expect(captureProblem(world, 0, city.id)).toBe('Defenders hold the square');
    const held = city.capture;
    run(world, 2, log);
    expect(city.capture).toBeCloseTo(held, 6);
    // Everyone leaves: the bar drains at the full rate and lets go of its capturer.
    for (const sq of [...foot, guard]) for (const so of sq.soldiers) so.pos.x = so.pos.z = 30;
    for (const sq of [...foot, guard]) sq.anchor.x = sq.anchor.z = 30;
    run(world, held * CAPTURE.time + 1, log);
    expect(city.capture).toBe(0);
    expect(city.capturer).toBe(-1);
    expect(city.owner).toBe(1);
  });

  it('a shielded city cannot be retaken until the shield runs out', () => {
    const world = captureWorld(3);
    const city = secondCity(world, 1, 360, 330);
    flipCity(world, city, 0);
    expect(city.owner).toBe(0);
    holdSquare(world, 1, 'en_briton_spear', city, 3);
    const log = run(world, 20);
    expect(captureProblem(world, 1, city.id)).toMatch(/shield/i);
    expect(city.capture).toBe(0);
    expect(ofKind(log, 'captureStart')).toHaveLength(0);
    // The shield ends: the bar fills for the old owner.
    city.shieldUntil = world.time;
    run(world, 3, log);
    expect(ofKind(log, 'captureStart')).toHaveLength(1);
    expect(city.capturer).toBe(1);
    expect(city.capture).toBeGreaterThan(0);
  });

  it('unrest halves the gathering of the city', () => {
    const world = captureWorld(4);
    const city = capitalOf(world, 0);
    const slot = city.farmSlots[0]!;
    const farm = built(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id);
    slot.building = farm.id;
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    const crew = world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').slice(0, 2);
    world.issue({ kind: 'work', player: 0, squadIds: crew.map((s) => s.id), building: farm.id });
    run(world, 30);
    const ps = world.player(0);
    let before = ps.stats.gathered.food;
    run(world, 20);
    const calm = ps.stats.gathered.food - before;
    expect(calm).toBeGreaterThan(2 * GATHER_RATE.food * 20 * 0.95);
    city.unrestUntil = world.time + 100;
    before = ps.stats.gathered.food;
    run(world, 20);
    const restless = ps.stats.gathered.food - before;
    expect(restless / calm).toBeGreaterThan(CAPTURE.unrestOutput - 0.03);
    expect(restless / calm).toBeLessThan(CAPTURE.unrestOutput + 0.03);
  });
});

// ---- Capitals, defeat and victory ----

describe('capitals', () => {
  it('cannot be captured until the Town Hall burns down to its floor, then is captured: defeat, victory, outcome', () => {
    const world = captureWorld(5);
    const capital = capitalOf(world, 1);
    const own = capitalOf(world, 0);
    const th = world.getBuilding(capital.townHall)!;
    const other = secondCity(world, 1, 360, 330);
    const floor = CAPTURE.hallBreakShare * th.maxIntegrity;
    holdSquare(world, 0, 'jp_yari_ashigaru', capital, 5);
    const log = run(world, 10);
    expect(captureProblem(world, 0, capital.id)).toBe('Burn the Town Hall down to 10 percent first');
    expect(capital.capture).toBe(0);
    expect(ofKind(log, 'captureStart')).toHaveLength(0);

    // Burnt to 40 percent (the old breach line was 50): still not enough.
    during(world, log, () => damageBuilding(world, th, th.integrity - 0.4 * th.maxIntegrity, 'torch', th.x, 5, th.z, 0));
    run(world, 5, log);
    expect(captureProblem(world, 0, capital.id)).toBe('Burn the Town Hall down to 10 percent first');
    expect(capital.capture).toBe(0);

    // Every kind of hit, however hard, stops at the floor: the hall is never destroyed.
    for (const cause of ['fire', 'torch', 'stone', 'ram', 'roundshot', 'melee'] as const) {
      during(world, log, () => expect(damageBuilding(world, th, th.maxIntegrity * 10, cause, th.x, 5, th.z, 0)).toBe(false));
      expect(th.state).toBe('done');
      expect(th.integrity).toBeCloseTo(floor, 6);
    }
    expect(ofKind(log, 'hallBroken')).toHaveLength(1);

    // The square (or the broken hall's countdown) takes it: captured, not razed.
    run(world, CAPTURE.time + 10, log, (e) => e.kind === 'victory');
    expect(ofKind(log, 'cityDestroyed')).toHaveLength(0);
    expect(ofKind(log, 'cityCaptured')).toEqual([expect.objectContaining({ city: capital.id, from: 1, to: 0, capital: true })]);
    expect(capital.ruined).toBe(false);
    expect(capital.owner).toBe(0);
    expect(capital.capital).toBe(false);
    expect(th.state).toBe('done');
    expect(th.owner).toBe(0);
    expect(th.integrity).toBeCloseTo(floor, 6);
    for (const b of world.buildings.filter((x) => x.city === capital.id)) expect(b.owner).toBe(0);
    expect(capital.unrestUntil).toBeGreaterThan(world.time);
    expect(capital.shieldUntil).toBeGreaterThan(world.time);
    expect(world.territory.ownerAt(capital.x, capital.z)).toBe(0);
    expect(world.territory.ownerAt(other.x, other.z)).toBe(1);
    // The captor keeps its own capital.
    expect(world.player(0).capital).toBe(own.id);
    expect(own.capital).toBe(true);
    const ps1 = world.player(1);
    expect(ps1.defeated).toBe(true);
    expect(ps1.popCap).toBe(POP_PER_CITY_LEVEL[1]!);
    expect(ofKind(log, 'patriots')).toHaveLength(0);
    expect(ofKind(log, 'playerDefeated')).toEqual([expect.objectContaining({ player: 1, by: 0 })]);
    expect(ofKind(log, 'victory')).toEqual([expect.objectContaining({ player: 0 })]);
    expect(world.outcome).not.toBeNull();
    expect(world.outcome!.winner).toBe(0);
    expect(world.outcome!.time).toBeGreaterThan(0);
    // The loser's squads and other city stay in the world; the new owner can repair the hall.
    expect(world.squads.some((s) => s.owner === 1)).toBe(true);
    expect(other.owner).toBe(1);
    expect(captureProblem(world, 0, capital.id)).toBe('Your own city');
    run(world, 5, log);
    expect(ofKind(log, 'victory')).toHaveLength(1);
  });

  it('victory comes when the last enemy capital is captured', () => {
    const players = [...PLAYERS, { id: 2, name: 'C', nation: 'egypt' as const, color: 0x30a040, isHuman: false }];
    const world = new World(flatMap(480), { players, seed: 9 });
    const caps = [addCity(world, 0, 80, 80), addCity(world, 1, 400, 80), addCity(world, 2, 240, 400)];
    for (const c of caps) expect(c.capital).toBe(true);
    const log: SimEvent[] = [];
    during(world, log, () => flipCity(world, caps[1]!, 0));
    expect(world.player(1).defeated).toBe(true);
    expect(world.player(2).defeated).toBe(false);
    expect(world.outcome).toBeNull();
    expect(caps[1]!.capital).toBe(false);
    expect(caps[1]!.owner).toBe(0);
    during(world, log, () => flipCity(world, caps[2]!, 0));
    expect(world.player(2).defeated).toBe(true);
    expect(world.outcome?.winner).toBe(0);
    expect(ofKind(log, 'cityCaptured').map((e) => e.capital)).toEqual([true, true]);
    expect(ofKind(log, 'victory')).toEqual([expect.objectContaining({ player: 0 })]);
    // An ordinary city taken after that is no capital and defeats nobody.
    expect(world.player(0).capital).toBe(caps[0]!.id);
    expect(world.cities.filter((c) => c.capital).map((c) => c.id)).toEqual([caps[0]!.id]);
  });
});

// ---- Patriots ----

describe('patriots', () => {
  it('spawn at the nearest remaining city, once per city per age', () => {
    const world = captureWorld(6);
    const capital = capitalOf(world, 1);
    const city = secondCity(world, 1, 360, 330);
    const ps1 = world.player(1);
    const spear = ps1.lineUnit.spear!;
    const count = (): number => world.squads.filter((s) => s.owner === 1 && s.type.id === spear).length;
    const log: SimEvent[] = [];
    during(world, log, () => flipCity(world, city, 0));
    expect(count()).toBe(PATRIOT_SQUADS);
    const ev = ofKind(log, 'patriots');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ city: capital.id, owner: 1 });
    expect(Math.hypot(ev[0]!.x - capital.x, ev[0]!.z - capital.z)).toBeLessThan(25);
    expect(city.patriotAge).toBe(ps1.age);
    for (const sq of world.squads.filter((s) => s.owner === 1 && s.type.id === spear)) {
      expect(Math.hypot(sq.anchor.x - capital.x, sq.anchor.z - capital.z)).toBeLessThan(40);
    }

    // Lost again in the same age: nobody comes.
    during(world, log, () => {
      flipCity(world, city, 1);
      flipCity(world, city, 0);
    });
    expect(ofKind(log, 'patriots')).toHaveLength(1);
    expect(count()).toBe(PATRIOT_SQUADS);
    // A new age: they come once more.
    ps1.age = 2;
    during(world, log, () => {
      flipCity(world, city, 1);
      flipCity(world, city, 0);
    });
    expect(ofKind(log, 'patriots')).toHaveLength(2);
    expect(count()).toBe(2 * PATRIOT_SQUADS);
    expect(city.patriotAge).toBe(2);
  });
});

// ---- Rebuild ----

describe('rebuild', () => {
  it('turns razed foundations into half-price sites that citizens build in full time', () => {
    const world = captureWorld(7);
    const city = secondCity(world, 1, 360, 330);
    const wall = wallPiece(world, 1, city, 360, 296);
    const barracks = built(world, 1, 'barracks', 328, 306, 0, city.id);
    flipCity(world, city, 0);
    razeBuilding(world, barracks);
    expect(wall.state).toBe('razed');
    const ps = world.player(0);
    const offer = rebuildOffer(world, city.id)!;
    expect(offer.count).toBe(2);
    expect(offer.cost.timber).toBe(BUILDINGS.barracks.cost.timber! / 2 + 20);
    expect(offer.problem).toBeNull();

    // Unaffordable: refused with the reason, nothing changes.
    const timber = ps.resources.timber;
    ps.resources.timber = 10;
    const log = run(world, 0.05);
    world.issue({ kind: 'rebuild', player: 0, city: city.id });
    run(world, 0.05, log);
    expect(rebuildOffer(world, city.id)!.problem).toMatch(/timber/i);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Not enough Timber']);
    expect(barracks.state).toBe('razed');

    ps.resources.timber = timber;
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    world.issue({ kind: 'rebuild', player: 0, city: city.id });
    run(world, 0.05, log);
    expect(ps.resources.timber).toBeCloseTo(timber - offer.cost.timber!, 6);
    expect(barracks.state).toBe('site');
    expect(barracks.progress).toBe(0);
    expect(wall.state).toBe('site');
    expect(world.map.nav.isWalkable(barracks.x, barracks.z)).toBe(false);
    expect(ofKind(log, 'buildingPlaced').map((e) => e.building).sort()).toEqual([wall.id, barracks.id].sort());
    expect(rebuildOffer(world, city.id)).toBeNull();

    // One citizen builds the barracks with its full build time.
    const builder = world.spawnSquad(0, 'jp_citizen', { x: barracks.x, z: barracks.z + 9 }, Math.PI);
    world.issue({ kind: 'work', player: 0, squadIds: [builder.id], building: barracks.id });
    run(world, BUILDINGS.barracks.buildTime * 0.9, log);
    expect(barracks.state).toBe('site');
    expect(barracks.progress).toBeLessThan(BUILDINGS.barracks.buildTime * 0.9);
    run(world, BUILDINGS.barracks.buildTime + 30, log, (e) => e.kind === 'buildingDone' && e.building === barracks.id);
    expect(barracks.state).toBe('done');
    expect(barracks.progress).toBe(BUILDINGS.barracks.buildTime);
    expect(barracks.owner).toBe(0);
  });

  it('a cancelled rebuilt site refunds only what the rebuild cost', () => {
    const world = captureWorld(8);
    const city = capitalOf(world, 0);
    const barracks = built(world, 0, 'barracks', city.x + 30, city.z - 30, 0, city.id);
    razeBuilding(world, barracks);
    const ps = world.player(0);
    const timber = ps.resources.timber;
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    world.issue({ kind: 'rebuild', player: 0, city: city.id });
    run(world, 0.05);
    expect(ps.resources.timber).toBe(timber - BUILDINGS.barracks.cost.timber! / 2);
    world.issue({ kind: 'cancelSite', player: 0, building: barracks.id });
    run(world, 0.05);
    expect(ps.resources.timber).toBe(timber);
    expect(world.getBuilding(barracks.id)).toBeUndefined();
  });
});

// ---- Water access ----

/** A pond east of player 1's capital: dry bank at x = 444, water from x = 448 (out of Town Hall bow range). */
function pond(world: World): void {
  const map = world.map;
  for (let iz = 0; iz < map.hd; iz++) {
    for (let ix = 0; ix < map.hw; ix++) {
      const x = ix * map.heightRes;
      const z = iz * map.heightRes;
      if (x >= 448 && x <= 470 && z >= 96 && z <= 144) {
        map.heights[iz * map.hw + ix] = -2;
        map.kinds[iz * map.hw + ix] = TerrainKind.Deep;
      }
    }
  }
}

describe('water access', () => {
  it('finds the bank, is cut by enemies holding it, tires the garrison, and is retaken', () => {
    const world = captureWorld(9, pond);
    const capital = capitalOf(world, 1);
    const point = findWaterPoint(world, capital.x, capital.z)!;
    expect(point).not.toBeNull();
    expect(point.x).toBe(444);
    expect(Math.abs(point.z - capital.z)).toBeLessThanOrEqual(4);
    expect(findWaterPoint(world, capitalOf(world, 0).x, capitalOf(world, 0).z)).toBeNull();

    const guard = world.spawnSquad(1, 'en_briton_spear', { x: capital.x - 20, z: capital.z + 20 }, 0);
    guard.stance = 'standGround';
    const raiders = world.spawnSquad(0, 'jp_yari_ashigaru', { x: point.x - 2, z: point.z }, Math.PI / 2);
    raiders.stance = 'standGround';
    const log = run(world, WATER.holdTime * 0.7);
    expect(capital.water).toEqual(point);
    expect(capital.waterCut).toBe(false);
    run(world, WATER.holdTime * 0.5, log, (e) => e.kind === 'waterCut');
    expect(capital.waterCut).toBe(true);
    expect(ofKind(log, 'waterCut')[0]).toMatchObject({ city: capital.id, owner: 1, cut: true });

    // The garrison grows thirsty: its fatigue cannot rest below a floor that rises WATER.thirst a second.
    run(world, 10, log);
    const floor = Math.min(WATER.thirstMax, 9 * WATER.thirst);
    for (const so of guard.soldiers) if (so.alive) expect(so.fatigue).toBeGreaterThanOrEqual(floor);
    // Squads outside the city do not thirst.
    for (const so of raiders.soldiers) if (so.alive) expect(so.fatigue).toBeLessThan(floor);

    // The raiders leave and a defender stands at the water: it is retaken.
    for (const so of raiders.soldiers) so.pos.x = so.pos.z = 30;
    raiders.anchor.x = raiders.anchor.z = 30;
    const relief = world.spawnSquad(1, 'en_briton_spear', { x: point.x - 3, z: point.z }, 0);
    relief.stance = 'standGround';
    run(world, 1, log);
    expect(capital.waterCut).toBe(false);
    expect(ofKind(log, 'waterCut').map((e) => e.cut)).toEqual([true, false]);
  });
});
