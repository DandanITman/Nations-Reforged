// Research queue (Library and Temple), one-off Library upgrades and Temple techs (data/techs.ts):
// queue order, paid when queued, refunds on cancel (with the items that needed the cancelled one),
// prerequisites met by queued items, where each tech is researched, and the wiring of new effects.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import { AGES } from '../../src/data/ages';
import { type BuildingTypeId } from '../../src/data/buildings';
import { getTech, LIBRARY_UPGRADES, TEMPLE_TECHS, TECHS } from '../../src/data/techs';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { checkPlacement } from '../../src/sim/cities';
import { refreshBonuses, setupSkirmishPlayer, trainTime } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { computeFx } from '../../src/sim/economy/fx';
import { spawnFor } from '../../src/sim/economy/players';
import { isCavalry } from '../../src/sim/economy/rares';
import { applyResearch, queueResearch, researchOffer, researchProblem } from '../../src/sim/economy/research';
import { econOf } from '../../src/sim/economy/state';
import { RESEARCH_QUEUE_MAX, UPGRADE_FX } from '../../src/sim/economy/tuning';
import type { Building, City, SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function econWorld(seed = 1, size = 480, nation: 'japan' | 'rome' = 'japan'): World {
  const map = flatMap(size);
  map.regions.push(
    { id: 0, name: 'Westmarch', x: size * 0.25, z: size * 0.75 },
    { id: 1, name: 'Eastreach', x: size * 0.75, z: size * 0.25 },
  );
  const world = new World(map, { players: [{ ...PLAYERS[0]!, nation }, PLAYERS[1]!], seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

function run(world: World, seconds: number, log: SimEvent[] = []): SimEvent[] {
  let seq = world.events.lastSeq;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
    });
  }
  return log;
}

const refused = (log: SimEvent[]): string[] =>
  log.filter((e): e is Extract<SimEvent, { kind: 'refused' }> => e.kind === 'refused').map((e) => e.reason);

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;
const townHall = (world: World, p: number): Building => world.getBuilding(capitalOf(world, p).townHall)!;

function rich(world: World, p: number): void {
  const r = world.player(p).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = 5000;
}

/** A finished building next to player 0's Town Hall (local offset). */
function built(world: World, type: BuildingTypeId, lx: number, lz: number): Building {
  const th = townHall(world, 0);
  const p = localToWorld(th, th.rot, lx, lz);
  const b = placeBuilding(world, 0, type, p.x, p.z, th.rot, capitalOf(world, 0).id, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

/** The nearest spot to (x, z) where player 0 may place `type`. */
function findSpot(world: World, type: BuildingTypeId, x: number, z: number, rot: number): { x: number; z: number } {
  for (let r = 0; r <= 40; r += 1.5) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 1.5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (checkPlacement(world, 0, type, px, pz, rot).ok) return { x: px, z: pz };
    }
  }
  throw new Error(`no spot for ${type}`);
}

const queueIds = (b: Building): string[] => (b.research === null ? [] : [b.research.id, ...b.researchQueue.map((q) => q.id)]);
const research = (world: World, b: Building, tech: string): void => world.issue({ kind: 'research', player: 0, building: b.id, tech });

describe('research queue', () => {
  it('pays each item when queued and researches them in order', () => {
    const world = econWorld();
    const ps = world.player(0);
    rich(world, 0);
    const lib = built(world, 'library', 0, 32);
    research(world, lib, 'military_1');
    research(world, lib, 'civic_1');
    research(world, lib, 'commerce_1');
    const log = run(world, 0.05);
    expect(refused(log)).toEqual([]);
    expect(queueIds(lib)).toEqual(['military_1', 'civic_1', 'commerce_1']);
    expect(ps.resources.food).toBe(5000 - 120 - 100);
    expect(ps.resources.timber).toBe(5000 - 80 - 100);
    expect(ps.resources.wealth).toBe(5000 - 80 - 60);
    run(world, 40 + 40 + 40 + 1, log);
    const done = log.filter((e): e is Extract<SimEvent, { kind: 'researchDone' }> => e.kind === 'researchDone').map((e) => e.tech);
    expect(done).toEqual(['military_1', 'civic_1', 'commerce_1']);
    expect(lib.research).toBeNull();
    expect(lib.researchQueue).toEqual([]);
  });

  it('holds at most RESEARCH_QUEUE_MAX items and refuses doubles', () => {
    const world = econWorld();
    rich(world, 0);
    world.player(0).age = 3;
    const lib = built(world, 'library', 0, 32);
    const want = ['military_1', 'civic_1', 'commerce_1', 'science_1', 'wheelbarrow', 'masonry'];
    for (const id of want) research(world, lib, id);
    research(world, lib, 'civic_1');
    const log = run(world, 0.05);
    expect(queueIds(lib)).toEqual(want.slice(0, RESEARCH_QUEUE_MAX));
    expect(refused(log)).toEqual(['Research queue is full', 'Research queue is full']);
    world.issue({ kind: 'cancelResearch', player: 0, building: lib.id, index: 4 });
    research(world, lib, 'civic_1');
    run(world, 0.05, log);
    expect(refused(log).slice(2)).toEqual(['Already queued']);
  });

  it('lets a queued level or age open the next item, and cancels what needed a cancelled item', () => {
    const world = econWorld(1, 480, 'rome'); // Both Architecture and Hoardings require Masonry.
    const ps = world.player(0);
    rich(world, 0);
    ps.age = 4;
    const lib = built(world, 'library', 0, 32);
    const lib2 = built(world, 'library', 32, 0);
    research(world, lib, 'military_1');
    research(world, lib, 'military_2');
    research(world, lib, 'masonry');
    research(world, lib, 'architecture');
    // Another library cannot lean on this one's queue.
    research(world, lib2, 'hoardings');
    research(world, lib2, 'military_1');
    const log = run(world, 0.05);
    expect(queueIds(lib)).toEqual(['military_1', 'military_2', 'masonry', 'architecture']);
    expect(refused(log)).toEqual(['Needs Masonry first', 'Being researched at another Library']);
    const before = { ...ps.resources };

    // Cancel Drill: Standing Army goes with it; Masonry starts with its full time.
    world.issue({ kind: 'cancelResearch', player: 0, building: lib.id, index: 0 });
    run(world, 0.05, log);
    expect(queueIds(lib)).toEqual(['masonry', 'architecture']);
    expect(ps.resources.food).toBeCloseTo(before.food + 120 + 300, 6);
    expect(ps.resources.knowledge).toBeCloseTo(before.knowledge + 60, 6);
    expect(lib.research!.time).toBeCloseTo(getTech('masonry')!.time, 6);

    // An older save's Library holding a queued age: its techs behind it wait for it, and cancelling the
    // age cancels them.
    const lib3 = built(world, 'library', -32, 0);
    ps.age = 1;
    queueResearch(world, lib3, 'age', researchOffer(world, 0, 'age')!);
    research(world, lib3, 'herbal_medicine');
    run(world, 0.05, log);
    expect(queueIds(lib3)).toEqual(['age', 'herbal_medicine']);
    const food = ps.resources.food;
    world.issue({ kind: 'cancelResearch', player: 0, building: lib3.id });
    run(world, 0.05, log);
    expect(queueIds(lib3)).toEqual([]);
    expect(ps.resources.food).toBeCloseTo(food + AGES[1]!.cost.food! + getTech('herbal_medicine')!.cost.food!, 6);
  });

  it('researches the next age at a Town Hall, one at a time per player, and not ahead of its techs', () => {
    const world = econWorld();
    const ps = world.player(0);
    rich(world, 0);
    const th = townHall(world, 0);
    const lib = built(world, 'library', 0, 32);
    research(world, lib, 'age');
    research(world, th, 'age');
    research(world, th, 'age');
    // A Library tech of the next age waits for the age itself.
    research(world, lib, 'herbal_medicine');
    const log = run(world, 0.05);
    expect(refused(log)).toEqual(['Ages are researched at a Town Hall', 'Already queued', 'Needs the Classical Age']);
    expect(queueIds(th)).toEqual(['age']);
    expect(queueIds(lib)).toEqual([]);
    // A second city's Town Hall cannot start another while the first is on it.
    expect(researchProblem(world, { ...th, id: -1, researchQueue: [], research: null }, 'age')).toBe('Another Town Hall is researching it');
    // Citizens train meanwhile: research and training run side by side.
    world.issue({ kind: 'train', player: 0, building: th.id, typeId: 'jp_citizen', count: 1 });
    run(world, AGES[1]!.time + 1, log);
    expect(ps.age).toBe(2);
    expect(th.research).toBeNull();
    expect(log.some((e) => e.kind === 'ageUp' && e.owner === 0 && e.age === 2)).toBe(true);
    expect(researchProblem(world, th, 'age')).toBe('');
  });

  it('researches each tech at its own building', () => {
    const world = econWorld();
    rich(world, 0);
    const lib = built(world, 'library', 0, 32);
    const temple = built(world, 'temple', 32, 0);
    research(world, lib, 'fervor');
    research(world, temple, 'military_1');
    research(world, temple, 'age');
    research(world, temple, 'fervor');
    const log = run(world, 0.05);
    expect(refused(log)).toEqual(['Researched at a Temple', 'Researched at a Library', 'Ages are researched at a Town Hall']);
    expect(queueIds(temple)).toEqual(['fervor']);
    run(world, getTech('fervor')!.time + 1, log);
    expect(world.player(0).techs).toContain('fervor');
  });

  it('every tech has a known prerequisite at the same site and an age the game reaches', () => {
    expect(LIBRARY_UPGRADES.length).toBeGreaterThanOrEqual(8);
    expect(TEMPLE_TECHS.length).toBeGreaterThanOrEqual(4);
    for (const t of TECHS) {
      if (t.requires !== null) expect(getTech(t.requires)?.at).toBe(t.at);
      if (t.track === null) expect(t.minAge).toBeLessThanOrEqual(5);
    }
  });
});

describe('upgrade and Temple tech effects', () => {
  it('works the new numbers into the player effects', () => {
    const world = econWorld();
    const ps = world.player(0);
    const plain = computeFx(ps);
    // Ballistics moved to the Forge in round 10b.
    ps.techs.push(...LIBRARY_UPGRADES.map((t) => t.id), ...TEMPLE_TECHS.map((t) => t.id), 'ballistics');
    const fx = computeFx(ps);
    expect(fx.gatherMul).toBeCloseTo(1 + UPGRADE_FX.wheelbarrow, 9);
    expect(fx.mineMul).toBeCloseTo(1 + UPGRADE_FX.shaftMining, 9);
    expect(fx.buildMul).toBeCloseTo(1 + UPGRADE_FX.architecture, 9);
    expect(fx.accuracy).toBeCloseTo(plain.accuracy + UPGRADE_FX.ballistics, 9);
    expect(fx.caravanMul).toBeCloseTo(plain.caravanMul + UPGRADE_FX.guilds, 9);
    expect(fx.trainMul).toBeCloseTo(1 - UPGRADE_FX.conscription, 9);
    expect(fx.popPerCity).toBe(plain.popPerCity + UPGRADE_FX.sanitation);
    expect(fx.cityHeal).toBeCloseTo(1 + UPGRADE_FX.herbalMedicine, 9);
    expect(fx.priestReach).toBe(UPGRADE_FX.benediction);
    expect(fx.relicMul).toBeCloseTo(1 + UPGRADE_FX.reliquary, 9);
  });

  it('speeds up priests (Fervor) and priest and cavalry training (Theocracy, Husbandry, Conscription)', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    const priest = spawnFor(world, 0, 'jp_priest', th.x + 20, th.z, 0);
    const base = getUnitType('jp_priest');
    const cav = UNIT_TYPES.find((t) => t.nation === 'japan' && isCavalry(t))!;
    const priestTime = trainTime(world, 0, base);
    const cavTime = trainTime(world, 0, cav);
    ps.techs.push('fervor', 'theocracy', 'husbandry', 'conscription');
    applyResearch(world, econOf(world), 0);
    expect(priest.type.runSpeed).toBeCloseTo(base.runSpeed * (1 + UPGRADE_FX.fervor), 9);
    expect(priest.type.walkSpeed).toBeCloseTo(base.walkSpeed * (1 + UPGRADE_FX.fervor), 9);
    expect(trainTime(world, 0, base)).toBeCloseTo(priestTime * (1 - UPGRADE_FX.theocracy) * (1 - UPGRADE_FX.conscription), 9);
    expect(trainTime(world, 0, cav)).toBeCloseTo(cavTime * (1 - UPGRADE_FX.husbandry) * (1 - UPGRADE_FX.conscription), 9);
  });

  it('raises Town Hall integrity (Masonry, Hoardings) and the population cap (Sanitation)', () => {
    const world = econWorld();
    const ps = world.player(0);
    const th = townHall(world, 0);
    refreshBonuses(world);
    const max = th.maxIntegrity;
    const cap = ps.popCap;
    ps.techs.push('masonry', 'hoardings', 'sanitation');
    applyResearch(world, econOf(world), 0);
    refreshBonuses(world);
    expect(th.maxIntegrity).toBeCloseTo(max * (1 + UPGRADE_FX.masonry) * (1 + UPGRADE_FX.hoardings), 6);
    expect(ps.popCap).toBe(cap + UPGRADE_FX.sanitation);
  });

  it('builds faster with Architecture', () => {
    const progressAfter = (techs: string[]): number => {
      const world = econWorld();
      rich(world, 0);
      world.player(0).techs.push(...techs);
      applyResearch(world, econOf(world), 0);
      const th = townHall(world, 0);
      const p = localToWorld(th, th.rot, 0, 26);
      const spot = findSpot(world, 'library', p.x, p.z, th.rot);
      const crew = world.squads.filter((sq) => sq.owner === 0 && sq.type.role === 'citizen').map((sq) => sq.id).slice(0, 1);
      world.issue({ kind: 'build', player: 0, squadIds: crew, building: 'library', x: spot.x, z: spot.z, rot: th.rot });
      run(world, 10);
      const site = world.buildings.find((b) => b.owner === 0 && b.type === 'library');
      return site !== undefined && site.state === 'site' ? site.progress : -1;
    };
    const plain = progressAfter([]);
    const fast = progressAfter(['masonry', 'architecture']);
    expect(plain).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(plain * 1.15);
  });
});
