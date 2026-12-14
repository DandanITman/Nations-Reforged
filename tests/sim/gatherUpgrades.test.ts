// Gather upgrades (play-test round 6, like Rise of Nations): three steps each at the Woodcutter Camp,
// the Mine and the Farm, one per age from the Classical, each needing the one before, bought at the
// building and counting for every one the player owns. Prerequisites, where they are researched, the
// gather rate they add, and the AI buying them.

import { describe, expect, it } from 'vitest';
import { hash32, Rng } from '../../src/core/rng';
import { localToWorld } from '../../src/core/math';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { type BuildingTypeId } from '../../src/data/buildings';
import { DEFAULT_RULES, MAP_SIDE } from '../../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { costValue } from '../../src/sim/ai/economy/budget';
import { GATHER_UPGRADES, getTech, isGatherSite, LIBRARY_UPGRADES, TECHS } from '../../src/data/techs';
import { setupSkirmish } from '../../src/game/skirmish';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { computeFx, lineMulOf } from '../../src/sim/economy/fx';
import { applyResearch, researchProblem } from '../../src/sim/economy/research';
import { econOf } from '../../src/sim/economy/state';
import { GATHER_LINE } from '../../src/sim/economy/tuning';
import { generateMap } from '../../src/sim/map/generate';
import type { Building, City, SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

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

function rich(world: World, p: number): void {
  const r = world.player(p).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = 5000;
}

/** A finished building next to player 0's Town Hall (local offset). */
function built(world: World, type: BuildingTypeId, lx: number, lz: number): Building {
  const th = world.getBuilding(capitalOf(world, 0).townHall)!;
  const p = localToWorld(th, th.rot, lx, lz);
  const b = placeBuilding(world, 0, type, p.x, p.z, th.rot, capitalOf(world, 0).id, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

const research = (world: World, b: Building, tech: string): void => world.issue({ kind: 'research', player: 0, building: b.id, tech });

describe('gather upgrade data', () => {
  it('has three steps per line, one per age from the Classical, each needing the one before, costs rising', () => {
    for (const site of ['woodcutter', 'mine', 'farm'] as const) {
      const steps = GATHER_UPGRADES[site];
      expect(steps.map((t) => t.id)).toEqual([`${site}_1`, `${site}_2`, `${site}_3`]);
      expect(steps.map((t) => t.minAge)).toEqual([2, 3, 4]);
      expect(steps.map((t) => t.requires)).toEqual([null, `${site}_1`, `${site}_2`]);
      for (const t of steps) expect(t.at).toBe(site);
      expect(costValue(steps[1]!.cost)).toBeGreaterThan(costValue(steps[0]!.cost));
      expect(costValue(steps[2]!.cost)).toBeGreaterThan(costValue(steps[1]!.cost));
    }
    // Names are not shared with the Library upgrades (Wheelbarrow, Shaft Mining stay where they are).
    const names = TECHS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(LIBRARY_UPGRADES.some((t) => isGatherSite(t.at))).toBe(false);
    expect(getTech('wheelbarrow')!.at).toBe('library');
    expect(getTech('shaft_mining')!.at).toBe('library');
  });
});

describe('gather upgrade research', () => {
  it('is researched at its own building, needs its age and the step before, and counts once for the player', () => {
    const world = econWorld();
    const ps = world.player(0);
    rich(world, 0);
    const camp = built(world, 'woodcutter', 0, 32);
    const camp2 = built(world, 'woodcutter', 32, 0);
    const lib = built(world, 'library', -32, 0);
    expect(researchProblem(world, camp, 'woodcutter_1')).toBe('Needs the Classical Age');
    expect(researchProblem(world, camp, 'mine_1')).toBe('Researched at a Mine');
    expect(researchProblem(world, lib, 'woodcutter_1')).toBe('Researched at a Woodcutter Camp');
    expect(researchProblem(world, camp, 'wheelbarrow')).toBe('Researched at a Library');
    expect(researchProblem(world, camp, 'age')).toBe('Ages are researched at a Town Hall');
    ps.age = 3;
    expect(researchProblem(world, camp, 'woodcutter_1')).toBe('');
    expect(researchProblem(world, camp, 'woodcutter_2')).toBe('Needs Iron Axes first');
    expect(researchProblem(world, camp, 'woodcutter_3')).toBe('Needs the Gunpowder Age');

    research(world, camp, 'woodcutter_1');
    research(world, camp, 'woodcutter_2');
    research(world, camp2, 'woodcutter_1');
    const log = run(world, 0.05);
    expect(refused(log)).toEqual(['Being researched at another Woodcutter Camp']);
    const step1 = getTech('woodcutter_1')!;
    const step2 = getTech('woodcutter_2')!;
    expect(ps.resources.food).toBe(5000 - (step1.cost.food ?? 0) - (step2.cost.food ?? 0));
    run(world, step1.time + step2.time + 1, log);
    expect(ps.techs).toContain('woodcutter_1');
    expect(ps.techs).toContain('woodcutter_2');
    expect(camp.research).toBeNull();
    expect(researchProblem(world, camp2, 'woodcutter_2')).toBe('Already researched');
    // Both camps (and every later one) gather at the raised rate.
    const fx = econOf(world).players[0]!.fx;
    expect(lineMulOf(fx, 'woodcutter')).toBeCloseTo(1 + 2 * GATHER_LINE.woodcutter, 9);
  });

  it('raises the gather multiplier of its own building type only', () => {
    const world = econWorld();
    const ps = world.player(0);
    const plain = computeFx(ps);
    expect([plain.woodLineMul, plain.mineLineMul, plain.farmLineMul]).toEqual([1, 1, 1]);
    ps.techs.push('mine_1', 'mine_2', 'mine_3', 'farm_1');
    const fx = computeFx(ps);
    expect(lineMulOf(fx, 'mine')).toBeCloseTo(1 + 3 * GATHER_LINE.mine, 9);
    expect(lineMulOf(fx, 'farm')).toBeCloseTo(1 + GATHER_LINE.farm, 9);
    expect(lineMulOf(fx, 'woodcutter')).toBe(1);
    expect(lineMulOf(fx, 'university')).toBe(1);
    // The Library upgrades are untouched.
    expect(fx.gatherMul).toBe(plain.gatherMul);
    expect(fx.mineMul).toBe(plain.mineMul);
  });

  it('makes farmers gather more food', () => {
    const world = econWorld(4);
    const city = capitalOf(world, 0);
    const slot = city.farmSlots[0]!;
    const farm = placeBuilding(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id, false);
    finishBuilding(world, econOf(world), farm);
    slot.building = farm.id;
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    const crew = world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').slice(0, 2);
    world.issue({ kind: 'work', player: 0, squadIds: crew.map((s) => s.id), building: farm.id });
    run(world, 30);
    const ps = world.player(0);
    // Caps out of the way: only the rate is measured.
    const open = (): void => {
      for (const r of Object.keys(ps.caps) as (keyof typeof ps.caps)[]) ps.caps[r] = 1e6;
    };
    open();
    let before = ps.stats.gathered.food;
    run(world, 20);
    const plain = ps.stats.gathered.food - before;
    expect(plain).toBeGreaterThan(0);
    ps.techs.push('farm_1', 'farm_2');
    applyResearch(world, econOf(world), 0);
    open();
    before = ps.stats.gathered.food;
    run(world, 20);
    const raised = ps.stats.gathered.food - before;
    expect(raised / plain).toBeGreaterThan(1 + 2 * GATHER_LINE.farm - 0.04);
    expect(raised / plain).toBeLessThan(1 + 2 * GATHER_LINE.farm + 0.04);
  });
});

describe('gather upgrades and the AI', () => {
  it('buys gather upgrades at its worked camps, mines and farms', () => {
    const players: PlayerInfo[] = [
      { id: 0, name: 'AI', nation: 'england', color: 0x2f6fdb, isHuman: true, difficulty: 'normal' },
      { id: 1, name: 'Rival', nation: 'japan', color: 0xd63a2f, isHuman: true },
      { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
    ];
    const seed = 11;
    const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'goldenBasin', players: 2 });
    const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, map: 'goldenBasin', size: 'small', startAge: 2 } });
    world.recorder = [];
    setupSkirmish(world);
    const ps = world.player(0);
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 3000;
    const def = DIFFICULTY.normal;
    const board = newBlackboard();
    const eco = new AiEconomy(world, 0, PERSONALITY.england, def, new Rng(hash32(seed ^ 0x9e3779b1)), board);
    let timer = 0;
    const n = Math.round((6 * 60) / SIM_DT);
    for (let i = 0; i < n; i++) {
      world.step();
      timer -= SIM_DT;
      if (timer <= 0) {
        timer += def.think;
        eco.think(def.think);
      }
    }
    const bought = (world.recorder ?? [])
      .map((r) => r.cmd)
      .filter((c): c is Extract<typeof c, { kind: 'research' }> => c.kind === 'research')
      .filter((c) => isGatherSite(getTech(c.tech)?.at ?? ''));
    expect(bought.length).toBeGreaterThanOrEqual(2);
    // Each was bought at a building of its own line.
    for (const c of bought) expect(world.getBuilding(c.building)?.type).toBe(getTech(c.tech)!.at);
    expect(ps.techs.filter((t) => isGatherSite(getTech(t)?.at ?? '')).length).toBeGreaterThanOrEqual(2);
  }, 60_000);
});
