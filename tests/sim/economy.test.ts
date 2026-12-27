// Economy (docs/TECH.md section 22): construction and gathering, caps, the governor, training,
// research and ages, line upgrades, cities, trade, supply, refunds, determinism.

import { afterEach, describe, expect, it } from 'vitest';
import { woundSquad, woundSteps } from '../../src/sim/combat/health';
import { localToWorld } from '../../src/core/math';
import { AGES } from '../../src/data/ages';
import { BUILDINGS, POP_PER_CITY_LEVEL, TERRITORY_RADIUS, type BuildingTypeId } from '../../src/data/buildings';
import { CAP_BASE, CAP_PER_CITY_LEVEL } from '../../src/data/resources';
import { ROSTER, type AgeRow } from '../../src/data/roster';
import { getUnitType } from '../../src/data/units';
import { checkPlacement } from '../../src/sim/cities';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { builderCap, civilPhase, countJobs, lineUpgradeFor, researchOffer, setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { refreshPlayer } from '../../src/sim/economy/players';
import { econOf } from '../../src/sim/economy/state';
import { ageUp } from '../../src/sim/economy/research';
import { LINE_UPGRADE_TIME, SUPPLY_GRACE } from '../../src/sim/economy/tuning';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

// ---- Fixtures ----

function econWorld(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions.push(
    { id: 0, name: 'Westmarch', x: size * 0.25, z: size * 0.75 },
    { id: 1, name: 'Eastreach', x: size * 0.75, z: size * 0.25 },
  );
  const world = new World(map, { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

/** Step `seconds`, collecting events. Stops early once `until` returns true for an event. */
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
const townHall = (world: World, p: number): Building => world.getBuilding(capitalOf(world, p).townHall)!;
const citizens = (world: World, p: number): Squad[] => world.squads.filter((s) => s.owner === p && s.type.role === 'citizen');
const local = (b: Building, lx: number, lz: number): { x: number; z: number } => localToWorld(b, b.rot, lx, lz);

function rich(world: World, p: number): void {
  const r = world.player(p).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = 5000;
}

/** The nearest spot to (x, z) where `type` may be placed (spiral scan with checkPlacement). */
function findSpot(world: World, p: number, type: BuildingTypeId, x: number, z: number, rot: number, maxR = 40): { x: number; z: number } {
  for (let r = 0; r <= maxR; r += 1.5) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 1.5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (checkPlacement(world, p, type, px, pz, rot).ok) return { x: px, z: pz };
    }
  }
  throw new Error(`no spot for ${type} near ${x}, ${z}`);
}

/** A ring of trees around (x, z). */
function forest(world: World, x: number, z: number, count: number, radius: number): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = radius + (i % 3) * 1.5;
    world.map.trees.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, scale: 1, kind: 0, rot: 0 });
  }
}

/** A finished building of `type` at (x, z), placed directly (no placement rules). */
function built(world: World, p: number, type: BuildingTypeId, x: number, z: number, rot: number, city: number): Building {
  const b = placeBuilding(world, p, type, x, z, rot, city, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

const lead = (sq: Squad): { x: number; z: number } => sq.soldiers.find((s) => s.alive)!.pos;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

// ---- Construction and gathering ----

describe('construction and gathering', () => {
  it('builds a woodcutter camp near trees and gathers timber', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    const c = local(th, 0, 36);
    forest(world, c.x, c.z, 12, 9);
    const spot = findSpot(world, 0, 'woodcutter', c.x, c.z, th.rot, 6);
    const crew = citizens(world, 0).slice(0, 3).map((s) => s.id);
    world.issue({ kind: 'build', player: 0, squadIds: crew, building: 'woodcutter', x: spot.x, z: spot.z, rot: th.rot });
    const log = run(world, 0.05);
    const site = world.buildings.find((b) => b.type === 'woodcutter')!;
    expect(site.state).toBe('site');
    expect(ofKind(log, 'buildingPlaced')).toHaveLength(1);
    expect(ps.resources.timber).toBe(300 - BUILDINGS.woodcutter.cost.timber!);
    // A solid site blocks its footprint on the nav grid at once.
    expect(world.map.nav.isWalkable(site.x, site.z)).toBe(false);
    for (const id of crew) expect(world.getSquad(id)!.job).toEqual({ kind: 'build', building: site.id });

    run(world, 120, log, (e) => e.kind === 'buildingDone');
    expect(site.state).toBe('done');
    expect(site.integrity).toBe(site.maxIntegrity);
    expect(site.resource).toBe('timber');
    // The builders stay on as woodcutters.
    for (const id of crew) expect(world.getSquad(id)!.job).toEqual({ kind: 'gather', building: site.id });

    const before = ps.resources.timber;
    run(world, 30);
    expect(ps.resources.timber - before).toBeGreaterThan(30);
    expect(ps.rates.timber).toBeGreaterThan(20);
    expect(ps.stats.gathered.timber).toBeGreaterThan(30);
    // Workers stand still beside trees near the camp (play-test round 5), not at the camp.
    const workers = world.squads.filter((s) => s.job?.kind === 'gather' && s.job.building === site.id);
    expect(workers.length).toBeGreaterThanOrEqual(3);
    for (const sq of workers) {
      const so = sq.soldiers[0]!;
      expect(civilPhase(world, sq)).toBe('working');
      expect(so.speed).toBeLessThan(0.3);
      expect(so.action).toBe('none');
      expect(dist(so.pos, site)).toBeLessThan(30);
      expect(Math.min(...world.map.trees.map((t) => dist(so.pos, t)))).toBeLessThan(3);
      expect(world.map.nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
    }
  });

  it('refuses a woodcutter camp without trees and a mine off a deposit', () => {
    const world = econWorld();
    const th = townHall(world, 0);
    const p = local(th, 0, 36);
    const log = run(world, 0.05);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'woodcutter', x: p.x, z: p.z, rot: th.rot });
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'mine', x: p.x, z: p.z, rot: th.rot });
    run(world, 0.05, log);
    const reasons = ofKind(log, 'refused').map((e) => e.reason);
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toMatch(/forest/i);
    expect(reasons[1]).toMatch(/deposit/i);
    expect(world.player(0).resources.timber).toBe(300);
  });

  it('mines the kind of its deposit', () => {
    const world = econWorld();
    const th = townHall(world, 0);
    const c = local(th, 0, 40);
    world.map.deposits.push({ id: 0, kind: 'metal', x: c.x, z: c.z, radius: 6 });
    // A mine goes beside its deposit (play-test round 5): the nearest spot that fits is off the outcrop.
    const spot = findSpot(world, 0, 'mine', c.x, c.z, th.rot, 20);
    expect(dist(spot, c)).toBeGreaterThan(6 + 3.5);
    const crew = citizens(world, 0).map((s) => s.id);
    world.issue({ kind: 'build', player: 0, squadIds: crew, building: 'mine', x: spot.x, z: spot.z, rot: th.rot });
    run(world, 120, [], (e) => e.kind === 'buildingDone');
    const mine = world.buildings.find((b) => b.type === 'mine')!;
    expect(mine.state).toBe('done');
    expect(mine.resource).toBe('metal');
    const before = world.player(0).resources.metal;
    run(world, 20);
    expect(world.player(0).resources.metal).toBeGreaterThan(before + 10);
    // Miners stand round the deposit's outcrop facing it, spread out, not at the mine.
    const miners = world.squads.filter((s) => s.job?.kind === 'gather' && s.job.building === mine.id);
    expect(miners.length).toBeGreaterThanOrEqual(3);
    for (const sq of miners) {
      const so = sq.soldiers[0]!;
      expect(civilPhase(world, sq)).toBe('working');
      const d = dist(so.pos, c);
      expect(d).toBeGreaterThan(6);
      expect(d).toBeLessThan(6 + 3);
      const face = Math.atan2(c.x - so.pos.x, c.z - so.pos.z);
      expect(Math.abs(Math.atan2(Math.sin(sq.facing - face), Math.cos(sq.facing - face)))).toBeLessThan(0.5);
    }
    for (let i = 0; i < miners.length; i++) {
      for (let j = i + 1; j < miners.length; j++) expect(dist(miners[i]!.soldiers[0]!.pos, miners[j]!.soldiers[0]!.pos)).toBeGreaterThan(1);
    }
  });

  it('caps gathering per minute and marks the resource capped', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    const city = capitalOf(world, 0);
    const camps = [20, 34, 48].map((d) => built(world, 0, 'woodcutter', local(th, 0, d).x, local(th, 0, d).z, th.rot, city.id));
    // Trees to cut beside each camp (play-test round 5).
    for (const b of camps) forest(world, b.x + 14, b.z, 16, 4);
    // 18 woodcutters: 18 x 0.8 x 60 = 864 timber a minute against a cap of 320.
    const crew: Squad[] = [];
    for (let i = 0; i < 18; i++) {
      const p = local(th, (i % 6) * 2 - 5, 12 + Math.floor(i / 6) * 2);
      crew.push(world.spawnSquad(0, 'jp_citizen', p, th.rot));
    }
    camps.forEach((b, k) => world.issue({ kind: 'work', player: 0, squadIds: crew.slice(k * 6, k * 6 + 6).map((s) => s.id), building: b.id }));
    run(world, 40);
    const cap = ps.caps.timber;
    expect(cap).toBe(CAP_BASE + CAP_PER_CITY_LEVEL * city.level);
    const working = crew.filter((s) => civilPhase(world, s) === 'working').length;
    expect(working).toBe(18);
    const before = ps.resources.timber;
    run(world, 60);
    const gained = ps.resources.timber - before;
    expect(gained).toBeGreaterThan(cap * 0.95);
    expect(gained).toBeLessThan(cap * 1.05);
    expect(ps.capped.timber).toBe(true);
    expect(ps.capped.food).toBe(false);
    expect(ps.rates.timber).toBeGreaterThan(cap * 0.95);
    expect(ps.rates.timber).toBeLessThan(cap * 1.05);
  });
});

describe('workers', () => {
  it('repairs a damaged building, then the repairers go back to idle', () => {
    const world = econWorld();
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    const barracks = built(world, 0, 'barracks', p.x, p.z, th.rot, capitalOf(world, 0).id);
    barracks.integrity = barracks.maxIntegrity - 300;
    run(world, 2.2);
    const repairers = citizens(world, 0).filter((s) => s.job?.kind === 'build' && s.job.building === barracks.id);
    expect(repairers).toHaveLength(builderCap(BUILDINGS.barracks));
    // 300 integrity at 10 per worker-second with 4 workers: under 10 s of work after the walk.
    run(world, 40);
    expect(barracks.integrity).toBe(barracks.maxIntegrity);
    expect(repairers.every((s) => s.job === null)).toBe(true);
    expect(barracks.workers).toHaveLength(0);
  });

  it('scholars study at a university and nowhere else', () => {
    const world = econWorld();
    const ps = world.player(0);
    ps.age = 2;
    rich(world, 0);
    const th = townHall(world, 0);
    const city = capitalOf(world, 0);
    const p = local(th, 0, 34);
    const uni = built(world, 0, 'university', p.x, p.z, th.rot, city.id);
    expect(uni.resource).toBe('knowledge');
    const slot = city.farmSlots[0]!;
    const farm = built(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id);
    // No farming for anyone: scholars could only take the farm if the governor allowed it.
    const weights = { food: 0, timber: 1, stone: 1, metal: 1, wealth: 1, knowledge: 1, oil: 1 };
    world.issue({ kind: 'setGovernor', player: 0, focus: 'custom', weights });
    world.issue({ kind: 'train', player: 0, building: uni.id, typeId: 'jp_scholar', count: 3 });
    run(world, 3 * 15 + 3);
    const scholars = world.squads.filter((s) => s.owner === 0 && s.type.role === 'scholar');
    expect(scholars).toHaveLength(3);
    expect(countJobs(world, uni, 'gather')).toBe(3);
    expect(countJobs(world, farm, 'gather')).toBe(0);
    // A citizen cannot study, a scholar cannot farm.
    const log = run(world, 0.05);
    world.issue({ kind: 'work', player: 0, squadIds: [citizens(world, 0)[0]!.id], building: uni.id });
    world.issue({ kind: 'work', player: 0, squadIds: [scholars[0]!.id], building: farm.id });
    run(world, 0.05, log);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['No work for them there', 'No work for them there']);
    const before = ps.resources.knowledge;
    run(world, 20);
    expect(ps.resources.knowledge).toBeGreaterThan(before + 3 * 0.25 * 10);
  });

  it('sends a newly trained citizen straight to work and homes the workers of a lost building', () => {
    const world = econWorld();
    const th = townHall(world, 0);
    const city = capitalOf(world, 0);
    const rally = local(th, 40, 30);
    world.issue({ kind: 'setRally', player: 0, building: th.id, x: rally.x, z: rally.z });
    const slots = city.farmSlots.slice(0, 4);
    const farms = slots.map((s) => built(world, 0, 'farm', s.x, s.z, s.rot, city.id));
    run(world, 2.2);
    expect(citizens(world, 0).every((s) => s.job !== null)).toBe(true);
    world.issue({ kind: 'train', player: 0, building: th.id, typeId: 'jp_citizen', count: 1 });
    const log = run(world, 15, [], (e) => e.kind === 'unitTrained');
    const fresh = world.getSquad(ofKind(log, 'unitTrained')[0]!.squad)!;
    run(world, 2.2);
    const job = fresh.job;
    expect(job?.kind).toBe('gather');
    // It heads for its farm, not the rally point.
    const farm = world.getBuilding((job as { building: number }).building)!;
    run(world, 30);
    expect(dist(lead(fresh), farm)).toBeLessThan(10);
    expect(civilPhase(world, fresh)).toBe('working');

    // The farm is lost (razed and cleared by another system): its workers walk home.
    const workers = farm.workers.map((id) => world.getSquad(id)!);
    world.removeBuilding(farm.id);
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    run(world, 40);
    for (const w of workers) {
      expect(w.job).toBeNull();
      expect(dist(lead(w), th)).toBeLessThan(20);
    }
    void farms;
  });
});

// ---- Economy Governor ----

describe('economy governor', () => {
  it('sends idle citizens to sites first, then to gather buildings', () => {
    const world = econWorld();
    const th = townHall(world, 0);
    const city = capitalOf(world, 0);
    const slot = city.farmSlots[0]!;
    const farm = built(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id);
    slot.building = farm.id;
    const p = local(th, 0, 30);
    const site = placeBuilding(world, 0, 'market', p.x, p.z, th.rot, city.id, false);
    run(world, 2.2);
    expect(countJobs(world, site, 'build')).toBe(builderCap(BUILDINGS.market));
    expect(countJobs(world, farm, 'gather')).toBe(BUILDINGS.farm.workers);
    expect(citizens(world, 0).filter((s) => s.job === null)).toHaveLength(6 - builderCap(BUILDINGS.market) - BUILDINGS.farm.workers);
    // The scout is never assigned.
    expect(world.squads.find((s) => s.owner === 0 && s.type.role === 'scout')!.job).toBeNull();
  });

  it('leaves units alone when off and for a while after a direct order', () => {
    const world = econWorld();
    const city = capitalOf(world, 0);
    const slot = city.farmSlots[0]!;
    const farm = built(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id);
    slot.building = farm.id;
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    run(world, 4);
    expect(citizens(world, 0).every((s) => s.job === null)).toBe(true);

    // A direct move keeps the first two citizens out for 20 s.
    const [a, b] = citizens(world, 0);
    world.issue({ kind: 'move', squadIds: [a!.id, b!.id], target: lead(a!), facing: null, frontage: null });
    world.issue({ kind: 'setGovernor', player: 0, focus: 'balanced', weights: null });
    run(world, 2.2);
    expect(countJobs(world, farm, 'gather')).toBe(2);
    expect(a!.job).toBeNull();
    expect(b!.job).toBeNull();
  });

  it('does not call a citizen back who is still on the way where the player sent him (round 18)', () => {
    const world = econWorld();
    const city = capitalOf(world, 0);
    // Work for all of them.
    for (const slot of city.farmSlots.slice(0, 4)) slot.building = built(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id).id;
    const sq = citizens(world, 0)[0]!;
    const from = { x: sq.anchor.x, z: sq.anchor.z };
    const far = { x: from.x < world.map.width / 2 ? from.x + 130 : from.x - 130, z: from.z };
    world.issue({ kind: 'move', squadIds: [sq.id], target: far, facing: null, frontage: null });
    let t = 0;
    for (; t < 120 && (t === 0 || sq.order.kind === 'move'); t++) {
      run(world, 1);
      expect(sq.job).toBeNull();
    }
    expect(t).toBeGreaterThan(22);
    expect(Math.hypot(sq.anchor.x - far.x, sq.anchor.z - far.z)).toBeLessThan(10);
    // He stands there a while, then goes back to work.
    run(world, 15);
    expect(sq.job).toBeNull();
    run(world, 10);
    expect(sq.job).not.toBeNull();
  });

  it('follows custom weights', () => {
    const world = econWorld();
    const th = townHall(world, 0);
    const city = capitalOf(world, 0);
    const slot = city.farmSlots[0]!;
    const farm = built(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id);
    const p = local(th, 0, 30);
    const camp = built(world, 0, 'woodcutter', p.x, p.z, th.rot, city.id);
    // The governor sends woodcutters only to a camp with trees in reach (play-test round 5).
    forest(world, p.x, p.z, 12, 10);
    const w = { food: 0, timber: 1, stone: 0, metal: 0, wealth: 0, knowledge: 0, oil: 0 };
    world.issue({ kind: 'setGovernor', player: 0, focus: 'custom', weights: w });
    run(world, 2.2);
    expect(countJobs(world, farm, 'gather')).toBe(0);
    expect(countJobs(world, camp, 'gather')).toBe(6);
  });
});

// ---- Training ----

describe('training', () => {
  it('pays when queued, waits at the population cap, spawns and walks to the rally point', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    const rally = local(th, 0, 30);
    world.issue({ kind: 'setRally', player: 0, building: th.id, x: rally.x, z: rally.z });
    world.issue({ kind: 'train', player: 0, building: th.id, typeId: 'jp_citizen', count: 2 });
    const log = run(world, 0.05);
    expect(ps.resources.food).toBe(300 - 2 * getUnitType('jp_citizen').cost.food!);
    expect(th.queue).toHaveLength(2);
    expect(ps.pop).toBe(7);
    ps.popCap = 8;

    run(world, 30, log);
    const trained = ofKind(log, 'unitTrained');
    expect(trained).toHaveLength(1);
    expect(ps.pop).toBe(8);
    expect(ps.stats.trained).toBe(1);
    // The second is ready but waits for room.
    expect(th.queue).toHaveLength(1);
    expect(th.queue[0]!.progress).toBe(th.queue[0]!.time);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Population cap reached. Build houses']);

    ps.popCap = 30;
    run(world, 25, log);
    expect(ofKind(log, 'unitTrained')).toHaveLength(2);
    expect(ps.pop).toBe(9);
    for (const e of ofKind(log, 'unitTrained')) {
      const sq = world.getSquad(e.squad)!;
      expect(sq.type.id).toBe('jp_citizen');
      expect(e.building).toBe(th.id);
      expect(dist(lead(sq), rally)).toBeLessThan(9);
    }
  });

  it('trains the line unit of the age at a barracks and refuses others', () => {
    const world = econWorld();
    const ps = world.player(0);
    ps.age = 3;
    ps.lineUnit.spear = 'jp_yari_ashigaru';
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    const barracks = built(world, 0, 'barracks', p.x, p.z, th.rot, capitalOf(world, 0).id);
    const log = run(world, 0.05);
    world.issue({ kind: 'train', player: 0, building: barracks.id, typeId: 'en_billman', count: 1 });
    world.issue({ kind: 'train', player: 0, building: barracks.id, typeId: 'jp_sohei', count: 1 });
    world.issue({ kind: 'train', player: 0, building: th.id, typeId: 'jp_yari_ashigaru', count: 1 });
    world.issue({ kind: 'train', player: 0, building: barracks.id, typeId: 'jp_yari_ashigaru', count: 1 });
    run(world, 0.05, log);
    expect(ofKind(log, 'refused')).toHaveLength(3);
    const yari = getUnitType('jp_yari_ashigaru');
    expect(ps.resources.food).toBe(300 - yari.cost.food!);
    expect(ps.resources.timber).toBe(300 - yari.cost.timber!);
    run(world, yari.trainTime + 1, log);
    const e = ofKind(log, 'unitTrained')[0]!;
    const sq = world.getSquad(e.squad)!;
    expect(sq.type.id).toBe('jp_yari_ashigaru');
    expect(sq.soldiers).toHaveLength(yari.squadSize);
    expect(ps.pop).toBe(7 + yari.pop);
    // It came out of the door and walks out in front.
    run(world, 15);
    const door = local(barracks, 0, BUILDINGS.barracks.d / 2);
    expect(dist(sq.anchor, door)).toBeGreaterThan(3);
    expect(dist(sq.anchor, door)).toBeLessThan(25);
  });

  it('repeat keeps training while affordable', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    world.issue({ kind: 'setRepeat', player: 0, building: th.id, typeId: 'jp_citizen' });
    const log = run(world, 90);
    const cost = getUnitType('jp_citizen').cost.food!;
    expect(ofKind(log, 'unitTrained')).toHaveLength(300 / cost);
    expect(ps.resources.food).toBe(0);
    expect(th.queue).toHaveLength(0);
    expect(th.repeat).toBe('jp_citizen');
    // More food: it carries on.
    ps.resources.food = 100;
    run(world, 30, log);
    expect(ofKind(log, 'unitTrained')).toHaveLength(300 / cost + 2);
  });

  it('refunds a cancelled item', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    world.issue({ kind: 'train', player: 0, building: th.id, typeId: 'jp_citizen', count: 3 });
    run(world, 2);
    expect(ps.resources.food).toBe(150);
    world.issue({ kind: 'cancelTrain', player: 0, building: th.id, index: 2 });
    world.issue({ kind: 'cancelTrain', player: 1, building: th.id, index: 0 });
    run(world, 0.05);
    expect(ps.resources.food).toBe(200);
    expect(th.queue).toHaveLength(2);
    expect(th.queue[0]!.progress).toBeGreaterThan(1.5);
  });
});

// ---- Research and ages ----

describe('research and ages', () => {
  it('researches a tech and applies it to squads', () => {
    const world = econWorld();
    const ps = world.player(0);
    rich(world, 0);
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    const lib = built(world, 0, 'library', p.x, p.z, th.rot, capitalOf(world, 0).id);
    world.issue({ kind: 'research', player: 0, building: lib.id, tech: 'military_1' });
    const log = run(world, 0.05);
    expect(lib.research?.id).toBe('military_1');
    expect(ps.resources.food).toBe(5000 - 120);
    // A second item queues behind the first (paid now).
    world.issue({ kind: 'research', player: 0, building: lib.id, tech: 'civic_1' });
    run(world, 0.05, log);
    expect(lib.researchQueue.map((q) => q.id)).toEqual(['civic_1']);
    expect(ps.resources.food).toBe(5000 - 120 - 100);
    const cap = ps.popCap;
    run(world, 40, log);
    expect(ofKind(log, 'refused')).toEqual([]);
    expect(ofKind(log, 'researchDone')).toEqual([expect.objectContaining({ owner: 0, tech: 'military_1' })]);
    expect(ps.techs).toEqual(['military_1']);
    expect(ps.popCap).toBe(cap + 8);
    expect(lib.research?.id).toBe('civic_1');
    const cit = citizens(world, 0)[0]!;
    const base = getUnitType('jp_citizen');
    expect(cit.type.skill).toBeCloseTo(base.skill + 0.05, 10);

    // Civic 1: one more city and 10 more population per city.
    run(world, 41, log);
    expect(ps.cityLimit).toBe(3);
    expect(ps.popCap).toBe(cap + 8 + 10);
  });

  it('checks the age and the level before', () => {
    const world = econWorld();
    rich(world, 0);
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    const lib = built(world, 0, 'library', p.x, p.z, th.rot, capitalOf(world, 0).id);
    const log = run(world, 0.05);
    world.issue({ kind: 'research', player: 0, building: lib.id, tech: 'military_2' });
    run(world, 0.05, log);
    world.player(0).age = 2;
    world.issue({ kind: 'research', player: 0, building: lib.id, tech: 'commerce_2' });
    world.issue({ kind: 'research', player: 0, building: th.id, tech: 'commerce_1' });
    run(world, 0.05, log);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Needs the Classical Age', 'Needs Trade Routes first', 'Research happens at a Library']);
    expect(lib.research).toBeNull();
  });

  it('ages up with the bonus, an ageUp event at the capital and a refund on cancel', () => {
    const world = econWorld();
    const ps = world.player(0);
    rich(world, 0);
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    const lib = built(world, 0, 'library', p.x, p.z, th.rot, capitalOf(world, 0).id);
    // Play-test round 10: the age is researched at the Town Hall; the Library refuses it.
    world.issue({ kind: 'research', player: 0, building: lib.id, tech: 'age' });
    expect(ofKind(run(world, 0.05), 'refused').map((e) => e.reason)).toEqual(['Ages are researched at a Town Hall']);
    expect(lib.research).toBeNull();
    world.issue({ kind: 'research', player: 0, building: th.id, tech: 'age' });
    run(world, 1);
    expect(ps.resources.food).toBe(5000 - AGES[1]!.cost.food!);
    world.issue({ kind: 'cancelResearch', player: 0, building: th.id });
    run(world, 0.05);
    expect(ps.resources.food).toBe(5000);
    expect(th.research).toBeNull();

    world.issue({ kind: 'research', player: 0, building: th.id, tech: 'age' });
    const log = run(world, AGES[1]!.time + 1);
    expect(ps.age).toBe(2);
    const up = ofKind(log, 'ageUp');
    expect(up).toHaveLength(1);
    const cap = capitalOf(world, 0);
    expect(up[0]).toMatchObject({ owner: 0, age: 2, x: cap.x, z: cap.z });
    expect(ps.resources.food).toBe(5000 - AGES[1]!.cost.food! + AGES[1]!.bonus.food!);
    expect(ps.resources.timber).toBe(5000 + AGES[1]!.bonus.timber!);
    expect(world.player(1).age).toBe(1);

    // Science 3 and 4 make age-ups 20 percent cheaper.
    ps.techs.push('science_3', 'science_4');
    refreshPlayer(world, 0);
    expect(researchOffer(world, 0, 'age')!.cost.food).toBe(Math.round(AGES[2]!.cost.food! * 0.8));
  });
});

// ---- Line upgrades ----

describe('line upgrades', () => {
  const saved = { ...ROSTER.japan };
  afterEach(() => {
    ROSTER.japan.spear = saved.spear;
  });

  /** A test roster with two defined spear units (Ancient and Medieval), a world at the Medieval age with a barracks. */
  function medievalSpears(): { world: World; th: Building; barracks: Building } {
    ROSTER.japan.spear = ['eg_fatimid_spear', null, 'jp_yari_ashigaru', null, null, null, null, null] as AgeRow;
    const world = econWorld();
    const ps = world.player(0);
    expect(ps.lineUnit.spear).toBe('eg_fatimid_spear');
    expect(lineUpgradeFor(world, 0, 'spear')).toBeNull();
    // Reaching a new age upgrades nothing on its own (play-test round 12): the upgrade just comes on offer.
    ageUp(world, 0, null);
    ageUp(world, 0, null);
    expect(ps.age).toBe(3);
    expect(ps.lineUnit.spear).toBe('eg_fatimid_spear');
    expect(lineUpgradeFor(world, 0, 'spear')?.typeId).toBe('jp_yari_ashigaru');
    rich(world, 0);
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    const barracks = built(world, 0, 'barracks', p.x, p.z, th.rot, capitalOf(world, 0).id);
    return { world, th, barracks };
  }

  it('is researched at the barracks, then swaps every squad of the line in place and new training uses it', () => {
    const { world, th, barracks } = medievalSpears();
    const ps = world.player(0);
    const a = world.spawnSquad(0, 'eg_fatimid_spear', local(th, -20, 40), th.rot);
    const b = world.spawnSquad(0, 'eg_fatimid_spear', local(th, 20, 40), th.rot);

    const offer = lineUpgradeFor(world, 0, 'spear')!;
    const yari = getUnitType('jp_yari_ashigaru');
    const time = LINE_UPGRADE_TIME[yari.age - 1]!;
    expect(time).toBeGreaterThanOrEqual(30);
    expect(time).toBeLessThanOrEqual(60);
    expect(offer).toEqual({ typeId: yari.id, cost: { food: yari.cost.food! * 1.5, timber: yari.cost.timber! * 1.5 }, time });
    expect(researchOffer(world, 0, 'line:spear')).toEqual({ cost: offer.cost, time });

    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear', building: barracks.id });
    const log = run(world, 0.05);
    // Paid and running: nothing swapped yet.
    expect(ofKind(log, 'lineUpgraded')).toEqual([]);
    expect(ps.resources.food).toBe(5000 - offer.cost.food!);
    expect(barracks.research).toEqual(expect.objectContaining({ id: 'line:spear', typeId: yari.id, time }));
    expect(ps.lineUnit.spear).toBe('eg_fatimid_spear');
    expect(a.type.id).toBe('eg_fatimid_spear');
    // Not twice: not here, not at a second barracks, not by an order that names no building.
    const q = local(th, 0, -36);
    const second = built(world, 0, 'barracks', q.x, q.z, th.rot, capitalOf(world, 0).id);
    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear', building: barracks.id });
    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear', building: second.id });
    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear' });
    expect(ofKind(run(world, 0.05), 'refused').map((e) => e.reason)).toEqual([
      'Upgrade in progress',
      'Upgrade in progress at another Barracks',
      'Upgrade in progress',
    ]);
    expect(second.research).toBeNull();
    expect(ps.resources.food).toBe(5000 - offer.cost.food!);

    // Training queued meanwhile follows the line when the research is done.
    barracks.queue.push({ typeId: 'eg_fatimid_spear', progress: 0, time: 999, paid: {} });
    barracks.repeat = 'eg_fatimid_spear';
    expect(ofKind(run(world, time - 1), 'lineUpgraded')).toEqual([]);
    // Living soldiers stay (losses taken just before it finishes, so the city does not refill them).
    const cs = combatStateOf(world);
    for (let i = 0; i < 3; i++) killSoldier(world, cs, a.soldiers[i]!, a, null, 'melee', 0, 0, 0);
    const done = run(world, 2, [], (e) => e.kind === 'lineUpgraded');
    expect(ofKind(done, 'lineUpgraded')).toEqual([expect.objectContaining({ owner: 0, line: 'spear', typeId: yari.id })]);
    expect(ofKind(done, 'researchDone')).toEqual([]);
    expect(barracks.research).toBeNull();
    expect(ps.lineUnit.spear).toBe(yari.id);
    for (const sq of [a, b]) {
      expect(sq.type.id).toBe(yari.id);
      expect(sq.name).toContain(yari.name);
    }
    expect(a.soldiers.filter((s) => s.alive)).toHaveLength(yari.squadSize - 3);
    expect(b.soldiers.filter((s) => s.alive)).toHaveLength(yari.squadSize);
    expect(barracks.queue[0]!.typeId).toBe(yari.id);
    expect(barracks.repeat).toBe(yari.id);
    expect(lineUpgradeFor(world, 0, 'spear')).toBeNull();
    // The swapped squads settle into their new layout.
    run(world, 10);
    expect(a.moving).toBe(false);
    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear' });
    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear', building: barracks.id });
    expect(ofKind(run(world, 0.05), 'refused').map((e) => e.reason)).toEqual(['Nothing to upgrade', 'Nothing to upgrade']);
  });

  it('cancels with a full refund, waits in the research queue, and needs a building that trains the line', () => {
    const { world, th, barracks } = medievalSpears();
    const ps = world.player(0);
    const spear = lineUpgradeFor(world, 0, 'spear')!;
    const at = local(th, 30, -10);
    const lib = built(world, 0, 'library', at.x, at.z, th.rot, capitalOf(world, 0).id);
    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear', building: lib.id });
    expect(ofKind(run(world, 0.05), 'refused').map((e) => e.reason)).toEqual(['Upgraded where the line is trained']);

    // The shock line's upgrade first: the spear upgrade queues behind it at the same barracks, its bar at 0.
    expect(lineUpgradeFor(world, 0, 'shock')).not.toBeNull();
    world.issue({ kind: 'upgradeLine', player: 0, line: 'shock' });
    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear' });
    run(world, 2);
    expect(barracks.research?.id).toBe('line:shock');
    expect(barracks.researchQueue.map((i) => i.id)).toEqual(['line:spear']);
    expect(barracks.researchQueue[0]!.progress).toBe(0);

    // Cancel the spear upgrade: its price comes back and nothing changes.
    world.issue({ kind: 'cancelResearch', player: 0, building: barracks.id, index: 1 });
    run(world, 0.05);
    expect(barracks.researchQueue).toEqual([]);
    expect(barracks.research?.id).toBe('line:shock');
    expect(ps.lineUnit.spear).toBe('eg_fatimid_spear');

    // Queue it again, then cancel the one in front: the spear upgrade is kept and moves up.
    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear' });
    run(world, 0.05);
    world.issue({ kind: 'cancelResearch', player: 0, building: barracks.id, index: 0 });
    run(world, 0.05);
    expect(barracks.research?.id).toBe('line:spear');
    expect(barracks.researchQueue).toEqual([]);
    expect(ps.resources.food).toBe(5000 - spear.cost.food!);
    expect(ps.resources.timber).toBe(5000 - spear.cost.timber!);
    const log = run(world, spear.time + 1, [], (e) => e.kind === 'lineUpgraded');
    expect(ofKind(log, 'lineUpgraded').map((e) => e.line)).toEqual(['spear']);
    expect(ps.lineUnit.spear).toBe('jp_yari_ashigaru');
    expect(lineUpgradeFor(world, 0, 'shock')).not.toBeNull();
  });

  it('keeps the unit it was bought for when an age comes in meanwhile', () => {
    ROSTER.japan.spear = ['eg_fatimid_spear', 'jp_sakimori_guard', 'jp_yari_ashigaru', null, null, null, null, null] as AgeRow;
    const world = econWorld();
    const ps = world.player(0);
    ageUp(world, 0, null);
    rich(world, 0);
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    const barracks = built(world, 0, 'barracks', p.x, p.z, th.rot, capitalOf(world, 0).id);
    world.issue({ kind: 'upgradeLine', player: 0, line: 'spear', building: barracks.id });
    run(world, 1);
    expect(barracks.research?.typeId).toBe('jp_sakimori_guard');
    ageUp(world, 0, null);
    expect(ps.lineUnit.spear).toBe('eg_fatimid_spear');
    run(world, LINE_UPGRADE_TIME[getUnitType('jp_sakimori_guard').age - 1]! + 1, [], (e) => e.kind === 'lineUpgraded');
    expect(ps.lineUnit.spear).toBe('jp_sakimori_guard');
    // The next step is on offer again.
    expect(lineUpgradeFor(world, 0, 'spear')?.typeId).toBe('jp_yari_ashigaru');
  });
});

// ---- Cities ----

describe('cities', () => {
  it('founds a second city from a Town Hall site and levels it up', () => {
    const world = econWorld();
    const ps = world.player(0);
    const capital = capitalOf(world, 0);
    const spot = findSpot(world, 0, 'town_hall', capital.x, capital.z - 150, 0, 30);
    world.issue({ kind: 'build', player: 0, squadIds: citizens(world, 0).map((s) => s.id), building: 'town_hall', x: spot.x, z: spot.z, rot: 0 });
    const log = run(world, 0.05);
    expect(ps.resources.timber).toBe(300 - BUILDINGS.town_hall.cost.timber!);
    // The first city a player founds costs no wealth; the stone is still paid.
    expect(ps.resources.wealth).toBe(0);
    expect(ps.resources.stone).toBe(150 - BUILDINGS.town_hall.cost.stone!);
    const site = world.buildings.find((b) => b.type === 'town_hall' && b.owner === 0 && b.state === 'site')!;
    expect(site.city).toBe(-1);

    run(world, 240, log, (e) => e.kind === 'cityFounded');
    const founded = ofKind(log, 'cityFounded');
    expect(founded).toHaveLength(1);
    const city = world.getCity(founded[0]!.city)!;
    expect(city.owner).toBe(0);
    expect(city.capital).toBe(false);
    expect(city.townHall).toBe(site.id);
    expect(site.city).toBe(city.id);
    expect(ps.capital).toBe(capital.id);
    expect(city.name).not.toBe(capital.name);
    expect(world.territory.ownerAt(city.x, city.z)).toBe(0);
    expect(city.farmSlots.length).toBeGreaterThan(0);
    expect(ps.popCap).toBe(2 * POP_PER_CITY_LEVEL[1]!);
    expect(ps.caps.food).toBe(CAP_BASE + CAP_PER_CITY_LEVEL * 2);

    // City limit 2: a third Town Hall is refused.
    rich(world, 0);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'town_hall', x: 300, z: 400, rot: 0 });
    expect(ofKind(run(world, 0.05), 'refused').map((e) => e.reason)).toEqual(['City limit reached']);

    // 5 finished buildings (the Town Hall counts) make level 2.
    const seq = world.events.lastSeq;
    for (let i = 0; i < 4; i++) {
      expect(city.level).toBe(1);
      const p = localToWorld(city, 0, -30 + i * 16, -40);
      built(world, 0, 'barracks', p.x, p.z, 0, city.id);
    }
    const levels: SimEvent[] = [];
    world.events.forEachSince(seq, (e) => levels.push(e));
    expect(ofKind(levels, 'cityLevel')).toEqual([expect.objectContaining({ city: city.id, owner: 0, level: 2 })]);
    expect(city.level).toBe(2);
    expect(city.radius).toBe(TERRITORY_RADIUS[2]);
    expect(ps.popCap).toBe(POP_PER_CITY_LEVEL[1]! + POP_PER_CITY_LEVEL[2]!);
    expect(ps.caps.food).toBe(CAP_BASE + CAP_PER_CITY_LEVEL * 3);
    expect(world.territory.ownerAt(city.x + TERRITORY_RADIUS[2]! - 4, city.z)).toBe(0);
  });

  it('refuses a Town Hall too close to another city', () => {
    const world = econWorld();
    rich(world, 0);
    const capital = capitalOf(world, 0);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'town_hall', x: capital.x, z: capital.z - 90, rot: 0 });
    expect(ofKind(run(world, 0.05), 'refused').map((e) => e.reason)).toEqual(['Too close to another city']);
  });

  it('places Auto Farms on the unlocked slots, one per click, and builds them', () => {
    const world = econWorld();
    const ps = world.player(0);
    const city = capitalOf(world, 0);
    // One click: one farm, on the best slot (slots are sorted best first).
    world.issue({ kind: 'autoFarms', player: 0, city: city.id });
    const log = run(world, 0.05);
    expect(world.buildings.filter((b) => b.type === 'farm' && b.owner === 0)).toHaveLength(1);
    expect(city.farmSlots[0]!.building).toBeGreaterThan(0);
    // Three more clicks fill the 4 slots level 1 opens; a fifth is refused.
    for (let k = 0; k < 4; k++) {
      world.issue({ kind: 'autoFarms', player: 0, city: city.id });
      run(world, 0.05, log);
    }
    expect(ofKind(log, 'refused')).toEqual([expect.objectContaining({ reason: 'No free farm slots' })]);
    const farms = world.buildings.filter((b) => b.type === 'farm' && b.owner === 0);
    expect(farms).toHaveLength(4);
    expect(ps.resources.timber).toBe(300 - 4 * BUILDINGS.farm.cost.timber!);
    for (const f of farms) expect(city.farmSlots.some((s) => s.building === f.id && s.x === f.x && s.z === f.z)).toBe(true);
    expect(ofKind(log, 'buildingPlaced')).toHaveLength(4);
    run(world, 120, log);
    // Builders of each farm stay on as its workers: 6 citizens build and work 3 farms, the 4th site waits
    // for a new idle citizen.
    expect(farms.filter((f) => f.state === 'done')).toHaveLength(3);
    const th = world.getBuilding(city.townHall)!;
    for (let k = 0; k < 2; k++) world.spawnSquad(0, 'jp_citizen', { x: th.x + 8 + k * 2, z: th.z + 9 }, 0);
    run(world, 90, log);
    expect(farms.every((f) => f.state === 'done')).toBe(true);
    // Town Hall and 4 farms: level 2.
    expect(city.level).toBe(2);
    expect(ofKind(log, 'cityLevel')).toEqual([expect.objectContaining({ city: city.id, level: 2 })]);
    const food = ps.resources.food;
    run(world, 20);
    expect(ps.resources.food).toBeGreaterThan(food + 20);
  });
});

// ---- Trade ----

/** Player 0 gets a second city and a Market in the capital; returns the route. */
function tradeSetup(world: World): { market: Building; second: City } {
  const capital = capitalOf(world, 0);
  const spot = findSpot(world, 0, 'town_hall', capital.x, capital.z - 160, 0, 30);
  built(world, 0, 'town_hall', spot.x, spot.z, 0, -1);
  const second = world.cities.find((c) => c.owner === 0 && !c.capital)!;
  const th = townHall(world, 0);
  const p = local(th, 0, 32);
  const market = built(world, 0, 'market', p.x, p.z, th.rot, capital.id);
  return { market, second };
}

describe('trade', () => {
  it('opens a route, alerts while it has no caravan, and a caravan earns wealth', () => {
    const world = econWorld();
    const ps = world.player(0);
    const { market, second } = tradeSetup(world);
    const capital = capitalOf(world, 0);
    const log = run(world, 0.05);
    expect(world.routes).toHaveLength(1);
    const route = world.routes[0]!;
    expect(route).toMatchObject({ owner: 0, from: capital.id, to: second.id, caravan: -1 });
    // At least as long as the straight line from the Market to the far Town Hall, minus their sizes.
    expect(route.length).toBeGreaterThan(dist(market, second) - 15);
    expect(route.length).toBeLessThan(dist(market, second) * 1.2);

    run(world, 11, log);
    const missing = ofKind(log, 'routeMissing');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ owner: 0, route: route.id, region: capital.region, x: capital.x, z: capital.z });
    expect(capital.region).toBe(0);
    run(world, 30, log);
    expect(ofKind(log, 'routeMissing')).toHaveLength(2);

    rich(world, 0);
    world.issue({ kind: 'train', player: 0, building: market.id, typeId: 'jp_caravan', count: 1 });
    run(world, getUnitType('jp_caravan').trainTime + 0.5, log);
    const caravan = world.getSquad(ofKind(log, 'unitTrained').at(-1)!.squad)!;
    expect(caravan.job).toEqual({ kind: 'trade', route: route.id });
    expect(route.caravan).toBe(caravan.id);
    const missed = ofKind(log, 'routeMissing').length;

    const wealth = ps.resources.wealth;
    run(world, 300, log, (e) => e.kind === 'tradeArrived');
    const arrived = ofKind(log, 'tradeArrived');
    expect(arrived).toHaveLength(1);
    expect(arrived[0]!.amount).toBeCloseTo(0.035 * route.length, 6);
    expect(ps.resources.wealth - wealth).toBeCloseTo(arrived[0]!.amount, 6);
    expect(dist(arrived[0]!, second)).toBeLessThan(25);
    expect(ofKind(log, 'routeMissing')).toHaveLength(missed);

    // It turns round and comes back; a killed caravan frees its route.
    run(world, 20);
    expect(caravan.path.length).toBeGreaterThan(0);
    killSoldier(world, combatStateOf(world), caravan.soldiers[0]!, caravan, null, 'melee', 0, 0, 0);
    run(world, 0.1);
    expect(route.caravan).toBe(-1);
    const after = run(world, 11);
    expect(ofKind(after, 'routeMissing')).toHaveLength(1);
  });

  it('a caravan that gives up short of the end earns nothing and heads for the other end', () => {
    const world = econWorld();
    const { second } = tradeSetup(world);
    run(world, 0.05);
    const route = world.routes[0]!;
    const caravan = world.spawnSquad(0, 'jp_caravan', localToWorld(townHall(world, 0), townHall(world, 0).rot, 0, 40), 0);
    run(world, 2.1);
    expect(caravan.job).toEqual({ kind: 'trade', route: route.id });
    // Stuck halfway out: no path left and out of tries.
    const c = econOf(world).civ.get(caravan)!;
    const far = { x: c.sx, z: c.sz };
    const capital = capitalOf(world, 0);
    const mid = { x: (capital.x + second.x) / 2, z: (capital.z + second.z) / 2 };
    const so = caravan.soldiers[0]!;
    so.pos.x = so.prevPos.x = caravan.anchor.x = mid.x;
    so.pos.z = so.prevPos.z = caravan.anchor.z = mid.z;
    caravan.path = [];
    caravan.order = { kind: 'hold' };
    caravan.moving = false;
    c.tries = 3;
    c.legPays = true;
    const log = run(world, 0.05);
    expect(ofKind(log, 'tradeArrived')).toHaveLength(0);
    expect(c.legPays).toBe(false);
    // It now walks to the other end (the market), and that arrival does not pay either.
    expect(dist({ x: c.sx, z: c.sz }, far)).toBeGreaterThan(50);
    expect(caravan.path.length).toBeGreaterThan(0);
  });

  it('drops routes when their Market is razed by another system', () => {
    const world = econWorld();
    const { market } = tradeSetup(world);
    run(world, 0.05);
    const caravan = world.spawnSquad(0, 'jp_caravan', local(market, 0, 10), 0);
    run(world, 2.1);
    expect(caravan.job?.kind).toBe('trade');
    market.state = 'razed';
    run(world, 1.1);
    expect(world.routes).toHaveLength(0);
    expect(caravan.job).toBeNull();
  });

  it('routes go to the 2 nearest other cities', () => {
    const world = econWorld(2, 600);
    world.player(0).cityLimit = 4;
    const capital = capitalOf(world, 0);
    const spots = [
      findSpot(world, 0, 'town_hall', capital.x + 150, capital.z, 0, 30),
      findSpot(world, 0, 'town_hall', capital.x, capital.z - 150, 0, 30),
    ];
    for (const s of spots) built(world, 0, 'town_hall', s.x, s.z, 0, -1);
    // Round 13: within founding reach of the first new city, and still the farthest from the capital.
    const far = findSpot(world, 0, 'town_hall', capital.x + 150, capital.z - 125, 0, 30);
    built(world, 0, 'town_hall', far.x, far.z, 0, -1);
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    built(world, 0, 'market', p.x, p.z, th.rot, capital.id);
    run(world, 0.05);
    expect(world.routes).toHaveLength(2);
    const farCity = world.cities.find((c) => c.townHall === world.buildings.find((b) => b.x === far.x && b.z === far.z)!.id)!;
    expect(world.routes.some((r) => r.to === farCity.id)).toBe(false);
  });
});

// ---- Supply ----

describe('supply', () => {
  it('an unsupplied squad in enemy territory fights worse after the grace, never dies of it; wagons supply and heal', () => {
    const world = econWorld(5);
    const th = townHall(world, 1);
    // Town Halls shoot from milestone 4: this one lies razed, its city keeps the ground.
    razeBuilding(world, th);
    // Behind the enemy Town Hall, away from its citizens (who never look for a fight).
    const lone = world.spawnSquad(0, 'jp_yari_ashigaru', local(th, -28, -26), th.rot);
    const fed = world.spawnSquad(0, 'jp_yari_ashigaru', local(th, 30, -30), th.rot);
    const wagon = world.spawnSquad(0, 'jp_supply', local(th, 30, -36), th.rot);
    const home = world.spawnSquad(0, 'jp_yari_ashigaru', local(townHall(world, 0), 0, 30), 0);
    world.issue({ kind: 'setStance', squadIds: [lone.id, fed.id, home.id], stance: 'holdFire' });
    expect(world.territory.ownerAt(lone.anchor.x, lone.anchor.z)).toBe(1);
    expect(world.territory.ownerAt(fed.anchor.x, fed.anchor.z)).toBe(1);
    expect(dist(lone.anchor, wagon.anchor)).toBeGreaterThan(40);
    const last = lone.soldiers.length - 1;
    woundSquad(lone, 1);
    woundSquad(fed, 1);

    // Inside the grace time nobody is cut off yet.
    const log = run(world, SUPPLY_GRACE - 3);
    expect(lone.unsupplied).toBeGreaterThan(0);
    expect(lone.supplyCut).toBe(0);
    run(world, 8, log);
    expect(woundSteps(fed)).toBe(0);
    expect(woundSteps(lone)).toBe(1);
    expect(lone.supplyCut).toBe(1);
    for (const sq of [fed, home, wagon]) {
      expect(sq.unsupplied).toBe(0);
      expect(sq.supplyCut).toBe(0);
    }

    run(world, 270, log);
    // Round 10b: no attrition deaths at all.
    expect(ofKind(log, 'death')).toHaveLength(0);
    expect(world.player(0).stats.lost).toBe(0);
    expect(lone.supplyCut).toBe(1);
  });
});

// ---- Construction refunds and refusals ----

describe('refunds and refusals', () => {
  it('cancels a site with a full refund before work and half after', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'market', x: p.x, z: p.z, rot: th.rot });
    run(world, 0.05);
    const site = world.buildings.find((b) => b.type === 'market')!;
    expect(ps.resources.timber).toBe(150);
    world.issue({ kind: 'cancelSite', player: 0, building: site.id });
    run(world, 0.05);
    expect(world.getBuilding(site.id)).toBeUndefined();
    expect(ps.resources.timber).toBe(300);
    expect(world.map.nav.isWalkable(site.x, site.z)).toBe(true);

    world.issue({ kind: 'build', player: 0, squadIds: [citizens(world, 0)[0]!.id], building: 'market', x: p.x, z: p.z, rot: th.rot });
    run(world, 15);
    const site2 = world.buildings.find((b) => b.type === 'market')!;
    expect(site2.state).toBe('site');
    expect(site2.progress).toBeGreaterThan(0);
    world.issue({ kind: 'cancelSite', player: 0, building: site2.id });
    run(world, 0.05);
    expect(ps.resources.timber).toBe(150 + 75);
    expect(citizens(world, 0).every((s) => s.job === null || s.job.kind !== 'build')).toBe(true);
  });

  it('refuses orders it cannot pay or place, and other players orders', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    const p = local(th, 0, 32);
    ps.resources.timber = 10;
    const log = run(world, 0.05);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'market', x: p.x, z: p.z, rot: th.rot });
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'stable', x: p.x, z: p.z, rot: th.rot });
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'university', x: p.x, z: p.z, rot: th.rot });
    // Player 1 cannot use player 0's Town Hall or citizens.
    world.issue({ kind: 'train', player: 1, building: th.id, typeId: 'en_citizen', count: 1 });
    world.issue({ kind: 'build', player: 1, squadIds: citizens(world, 0).map((s) => s.id), building: 'farm', x: p.x, z: p.z, rot: 0 });
    run(world, 0.05, log);
    const reasons = ofKind(log, 'refused').map((e) => [e.owner, e.reason]);
    expect(reasons.slice(0, 3)).toEqual([
      [0, 'Not enough Timber'],
      [0, 'Needs the Classical Age'],
      [0, 'Needs the Classical Age'],
    ]);
    // Player 1's order on player 0's Town Hall is ignored; its farm off its own fields is refused.
    expect(reasons.slice(3).every(([owner]) => owner === 1)).toBe(true);
    expect(world.buildings.filter((b) => b.type === 'farm')).toHaveLength(0);
    expect(th.queue).toHaveLength(0);
    expect(citizens(world, 0).every((s) => s.job === null)).toBe(true);
  });

  it('queues at the population cap and waits, with a notice when the unit is ready', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    ps.popCap = 7;
    world.issue({ kind: 'train', player: 0, building: th.id, typeId: 'jp_citizen', count: 1 });
    const log = run(world, 1);
    expect(th.queue).toHaveLength(1);
    expect(ps.resources.food).toBe(250);
    expect(ofKind(log, 'refused')).toHaveLength(0);
    run(world, 20, log);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Population cap reached. Build houses']);
    expect(ofKind(log, 'unitTrained')).toHaveLength(0);
    expect(ps.pop).toBe(7);
  });
});

// ---- Determinism ----

describe('determinism', () => {
  it('the same seed and orders give the same economy', () => {
    const play = (): string => {
      const world = econWorld(9);
      const th = townHall(world, 0);
      world.issue({ kind: 'autoFarms', player: 0, city: capitalOf(world, 0).id });
      world.issue({ kind: 'autoFarms', player: 1, city: capitalOf(world, 1).id });
      world.issue({ kind: 'train', player: 0, building: th.id, typeId: 'jp_citizen', count: 2 });
      world.issue({ kind: 'setRepeat', player: 1, building: townHall(world, 1).id, typeId: 'en_citizen' });
      run(world, 90);
      return JSON.stringify({
        players: world.playerStates,
        buildings: world.buildings,
        cities: world.cities,
        squads: world.squads.map((s) => [s.id, s.job, s.soldiers.map((so) => [so.pos.x, so.pos.z])]),
        rng: world.rng.state,
      });
    };
    expect(play()).toBe(play());
  });
});
