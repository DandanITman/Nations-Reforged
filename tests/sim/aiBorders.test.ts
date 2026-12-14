// Play-test round 13 (Rise of Nations borders): the AI's city sites keep the founding rule (own land or
// at most FOUND_REACH past it), it still founds its extra cities in a normal match, a site just past
// reach is kept as the target a border fort steps toward, and it wants a Temple early while it expands.
// The economy is driven on its own like tests/sim/aiEconomy.test.ts (its player is marked human so
// World.step does not make a full AiPlayer; the rival is passive).

import { describe, expect, it } from 'vitest';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { hash32, Rng } from '../../src/core/rng';
import { CITY_MIN_SPACING, FOUND_REACH } from '../../src/data/buildings';
import { STANDALONE } from '../../src/data/forts';
import { DEFAULT_RULES, MAP_SIDE, type GameRules, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { newBlackboard, type AiBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { CitySites } from '../../src/sim/ai/economy/sites';
import type { Builder } from '../../src/sim/ai/economy/spots';
import { SITE_STEP_GAP } from '../../src/sim/ai/economy/tuning';
import { checkPlacement, foundingInReach } from '../../src/sim/cities';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { generateMap } from '../../src/sim/map/generate';
import type { SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';

interface Run {
  world: World;
  eco: AiEconomy;
  board: AiBlackboard;
  log: SimEvent[];
  /** Gap past own land of each Town Hall site the AI placed, when it was placed. */
  hallGaps: number[];
  step(seconds: number, until?: () => boolean): void;
}

function setup(nation: NationId, seed: number, kind: MapKind, rules: Partial<GameRules> = {}): Run {
  const players: PlayerInfo[] = [
    { id: 0, name: 'AI', nation, color: 0x2f6fdb, isHuman: true, difficulty: 'normal' },
    { id: 1, name: 'Rival', nation: nation === 'japan' ? 'england' : 'japan', color: 0xd63a2f, isHuman: true },
    { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
  ];
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: 2 });
  const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, map: kind, size: 'small', ...rules } });
  world.recorder = [];
  setupSkirmish(world);
  world.player(1).governor = 'off';
  const board = newBlackboard();
  const def = DIFFICULTY.normal;
  const eco = new AiEconomy(world, 0, PERSONALITY[nation], def, new Rng(hash32(seed ^ 0x9e3779b1)), board);
  let timer = 0;
  let seq = world.events.lastSeq;
  const run: Run = {
    world,
    eco,
    board,
    log: [],
    hallGaps: [],
    step(seconds, until) {
      const n = Math.round(seconds / SIM_DT);
      for (let i = 0; i < n; i++) {
        world.step();
        seq = world.events.forEachSince(seq, (e) => {
          run.log.push(e);
          if (e.kind !== 'buildingPlaced' || e.owner !== 0) return;
          const b = world.getBuilding(e.building);
          if (b?.type === 'town_hall') run.hallGaps.push(world.territory.gapTo(0, b.x, b.z, 400));
        });
        timer -= SIM_DT;
        if (timer <= 0) {
          timer += def.think;
          eco.think(def.think);
        }
        if (until?.()) return;
      }
    },
  };
  return run;
}

const founded = (run: Run): number => run.log.filter((e) => e.kind === 'cityFounded' && e.owner === 0).length;

describe('AI city sites and the founding rule', () => {
  it('scans only sites in own land or within FOUND_REACH past it, and keeps the best one a little farther as a step target', () => {
    const run = setup('england', 7, 'goldenBasin', { startAge: 2 });
    const world = run.world;
    world.step();
    const home = world.getCity(world.player(0).capital)!;
    // The scan's internals: a whole scan at once.
    const sites = new CitySites() as unknown as {
      startScan(ctx: unknown, x: number, z: number): void;
      scanSlice(ctx: unknown): void;
      cursor: number;
      best: { x: number; z: number; score: number }[];
      tried: number;
      stepTarget(): { x: number; z: number } | null;
    };
    const ctx = { world, player: 0, time: 0 };
    sites.startScan(ctx, home.x, home.z);
    while (sites.cursor >= 0) sites.scanSlice(ctx);
    expect(sites.best.length).toBeGreaterThan(0);
    for (const c of sites.best) {
      expect(world.territory.gapTo(0, c.x, c.z, FOUND_REACH)).toBeLessThanOrEqual(FOUND_REACH);
      expect(Math.hypot(c.x - home.x, c.z - home.z)).toBeGreaterThanOrEqual(CITY_MIN_SPACING);
    }
    // Once every candidate was tried and none passed, the best site past reach is the step target.
    expect(sites.stepTarget()).toBeNull();
    sites.tried = sites.best.length;
    const step = sites.stepTarget();
    expect(step).not.toBeNull();
    const gap = world.territory.gapTo(0, step!.x, step!.z, 400);
    expect(gap).toBeGreaterThan(FOUND_REACH);
    expect(gap).toBeLessThanOrEqual(FOUND_REACH + SITE_STEP_GAP);
  });

  for (const [nation, kind, seed] of [
    ['england', 'goldenBasin', 7],
    ['japan', 'nileValley', 3],
    ['egypt', 'twinRivers', 5],
  ] as const) {
    it(`a Normal ${nation} AI founds its next city in a normal match, within the founding rule`, () => {
      const run = setup(nation, seed, kind);
      run.board.wantLines = ['spear', 'archers'];
      run.step(1200, () => founded(run) > 0);
      expect(founded(run)).toBeGreaterThanOrEqual(1);
      expect(run.hallGaps.length).toBeGreaterThanOrEqual(1);
      for (const g of run.hallGaps) expect(g).toBeLessThanOrEqual(FOUND_REACH);
      const refused = run.log.filter((e) => e.kind === 'refused' && e.owner === 0 && e.reason === 'Too far from your border');
      expect(refused).toHaveLength(0);
    }, 120_000);
  }

  it('steps its land toward a site past founding reach with a border fort', () => {
    const run = setup('england', 7, 'goldenBasin', { startAge: 2 });
    const world = run.world;
    run.step(2);
    const home = world.getCity(world.player(0).capital)!;
    // A target toward the map centre, a little past founding reach.
    const d = Math.hypot(world.map.width / 2 - home.x, world.map.depth / 2 - home.z);
    const ux = (world.map.width / 2 - home.x) / d;
    const uz = (world.map.depth / 2 - home.z) / d;
    const tx = home.x + ux * (home.radius + FOUND_REACH + 24);
    const tz = home.z + uz * (home.radius + FOUND_REACH + 24);
    expect(foundingInReach(world, 0, tx, tz)).toBe(false);
    const eco = run.eco as unknown as { ctx: Parameters<Builder['begin']>[0]; builder: Builder };
    let spot: { x: number; z: number; rot: number } | null = null;
    for (let k = 0; k < 20 && spot === null; k++) {
      eco.builder.begin(eco.ctx);
      spot = eco.builder.step.find(eco.ctx, eco.builder, tx, tz);
    }
    expect(spot).not.toBeNull();
    expect(world.territory.ownerAt(spot!.x, spot!.z)).toBe(0);
    expect(Math.hypot(spot!.x - tx, spot!.z - tz)).toBeLessThanOrEqual(STANDALONE.borderTerritory - 8 + FOUND_REACH);
    expect(checkPlacement(world, 0, 'border_fort', spot!.x, spot!.z, spot!.rot).ok).toBe(true);
    // Once the fort stands, the target is within founding reach.
    const fort = placeBuilding(world, 0, 'border_fort', spot!.x, spot!.z, spot!.rot, world.territory.cityAt(spot!.x, spot!.z), false);
    finishBuilding(world, econOf(world), fort);
    expect(foundingInReach(world, 0, tx, tz)).toBe(true);
  }, 120_000);

  it('scans city sites again at once when its land grows (a Temple), not after SITE_RESCAN', () => {
    const run = setup('england', 7, 'goldenBasin', { startAge: 2 });
    const world = run.world;
    run.step(5);
    const home = world.getCity(world.player(0).capital)!;
    const sites = (run.eco as unknown as { builder: { sites: { nextScanAt: number } } }).builder.sites;
    // A scan that found nothing rests until nextScanAt.
    sites.nextScanAt = 1e9;
    const land = world.territory.landOf(0);
    const temple = placeBuilding(world, 0, 'temple', home.x, home.z + 40, 0, home.id, false);
    finishBuilding(world, econOf(world), temple);
    expect(world.territory.landOf(0)).toBeGreaterThan(land);
    run.step(2);
    expect(sites.nextScanAt).toBeLessThan(1e9);
  }, 120_000);

  it('wants a Temple early while it wants another city', () => {
    const run = setup('england', 7, 'goldenBasin', { startAge: 2 });
    const world = run.world;
    const ps = world.player(0);
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 3000;
    let ageAtTemple = 0;
    run.step(240, () => {
      if (!world.buildings.some((b) => b.owner === 0 && b.type === 'temple')) return false;
      ageAtTemple = ps.age;
      return true;
    });
    // Placed in the Classical age (before round 13 it waited for the Medieval age).
    expect(ageAtTemple).toBe(2);
  }, 120_000);
});
