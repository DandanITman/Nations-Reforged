// The AI and rare resources (docs/TECH.md sections 25 and 31, GDD 6.3). The economy alone (its player
// marked human so World.step makes no full AiPlayer; the test plays the military's part) on generated
// small maps whose rare sites the test places: a Market right after the first woodcutter and mine, a
// merchant on the site in its land, idle merchants sent again, only explored sites, shared sites (own land
// first, one merchant of its own per site), a border fort that takes a site just outside its land, a new
// city near a known site. Then whole AI players against each
// other on generated maps with their own rare sites: merchants work and wealth rises (6 minutes), both
// earn rare wealth and reach the Medieval age by 15 minutes (SOAK), the same seed gives the same match,
// and the think budget (PERF).

import { describe, expect, it } from 'vitest';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { hash32, Rng } from '../../src/core/rng';
import { BUILDINGS } from '../../src/data/buildings';
import { DEFAULT_RULES, MAP_SIDE, type GameRules, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type Difficulty, type PlayerInfo } from '../../src/data/players';
import { RARE_RADIUS, RARE_WEALTH, type RareKind } from '../../src/data/rares';
import { RESOURCES } from '../../src/data/resources';
import { setupSkirmish } from '../../src/game/skirmish';
import { aiOf, type AiPlayer } from '../../src/sim/ai';
import { newBlackboard, type AiBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { FORT_PUSH, fortGap, SITE_FREE, SITE_HELD, SITE_OUTSIDE, SITE_SHARED, SITE_UNKNOWN } from '../../src/sim/ai/economy/rares';
import { RARE_FORT_BACK, RARE_FORT_INSET } from '../../src/sim/ai/economy/tuning';
import { cityRadiusOf } from '../../src/sim/cities';
import { civilTypeId, rareSiteInfo } from '../../src/sim/economy';
import { spawnFor } from '../../src/sim/economy/players';
import { heightAt } from '../../src/sim/map/heightfield';
import { generateMap } from '../../src/sim/map/generate';
import { setupObjectives } from '../../src/sim/objectives';
import type { Building, Command, SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';

const SOAK = process.env.SOAK !== undefined && process.env.SOAK !== '';
const PERF = process.env.PERF !== undefined && process.env.PERF !== '';

// ---- The economy alone, on sites the test places ----

interface Run {
  world: World;
  eco: AiEconomy;
  board: AiBlackboard;
  log: SimEvent[];
  step(seconds: number, until?: () => boolean): void;
}

interface Setup {
  nation: NationId;
  difficulty: Difficulty;
  seed: number;
  kind: MapKind;
  rules?: Partial<GameRules>;
}

/** A small generated map with player 0's AI economy, a passive rival and the neutral side; no rare sites yet. */
function setup(o: Setup): Run {
  const players: PlayerInfo[] = [
    { id: 0, name: 'AI', nation: o.nation, color: 0x2f6fdb, isHuman: true, difficulty: o.difficulty },
    { id: 1, name: 'Rival', nation: o.nation === 'japan' ? 'england' : 'japan', color: 0xd63a2f, isHuman: true },
    { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
  ];
  const map = generateMap(o.seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: o.kind, players: 2 });
  // The test places its own sites (the map's are not part of these checks).
  map.rares.length = 0;
  const world = new World(map, { players, seed: o.seed, rules: { ...DEFAULT_RULES, map: o.kind, size: 'small', ...o.rules } });
  world.recorder = [];
  setupSkirmish(world);
  world.player(1).governor = 'off';
  const board = newBlackboard();
  const def = DIFFICULTY[o.difficulty];
  const eco = new AiEconomy(world, 0, PERSONALITY[o.nation], def, new Rng(hash32(o.seed ^ 0x9e3779b1)), board);
  let timer = 0;
  let seq = world.events.lastSeq;
  const run: Run = {
    world,
    eco,
    board,
    log: [],
    step(seconds, until) {
      const n = Math.round(seconds / SIM_DT);
      for (let i = 0; i < n; i++) {
        world.step();
        seq = world.events.forEachSince(seq, (e) => run.log.push(e));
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

/**
 * True when a rare site at (x, z) leaves room: dry walkable ground around it, clear of farm fields,
 * buildings, deposits, trees and rocks.
 */
function clearSpot(world: World, x: number, z: number): boolean {
  const map = world.map;
  const r = RARE_RADIUS + 3;
  if (x < 30 || z < 30 || x > map.width - 30 || z > map.depth - 30) return false;
  for (let i = 0; i < 9; i++) {
    const a = (i * Math.PI) / 4;
    const px = i === 8 ? x : x + Math.sin(a) * r;
    const pz = i === 8 ? z : z + Math.cos(a) * r;
    if (!map.nav.isWalkable(px, pz) || heightAt(map, px, pz) < map.waterLevel + 0.5) return false;
  }
  const field = BUILDINGS.farm.w * 0.75 + r;
  for (const c of world.cities) for (const s of c.farmSlots) if (Math.hypot(s.x - x, s.z - z) < field) return false;
  for (const b of world.buildings) if (Math.hypot(b.x - x, b.z - z) < Math.max(b.w, b.d) * 0.75 + r) return false;
  for (const d of map.deposits) if (Math.hypot(d.x - x, d.z - z) < d.radius + r + 4) return false;
  for (const t of map.trees) if (Math.hypot(t.x - x, t.z - z) < r) return false;
  for (const k of map.rocks) if (Math.hypot(k.x - x, k.z - z) < r) return false;
  return true;
}

/**
 * Place a rare site `dist` m from player `p`'s capital on clear ground: the clear bearing nearest to
 * the one away from the map centre (or toward it, or `bearing` when given); returns its index.
 */
function placeSite(world: World, p: number, dist: number, kind: RareKind = 'silk', toward = false, bearing?: number): number {
  const c = world.getCity(world.player(p).capital)!;
  const toCentre = Math.atan2(world.map.width / 2 - c.x, world.map.depth / 2 - c.z);
  for (let i = 0; i < 72; i++) {
    const a = (bearing ?? toCentre + (toward ? 0 : Math.PI)) + ((i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * Math.PI * 2) / 72;
    const x = c.x + Math.sin(a) * dist;
    const z = c.z + Math.cos(a) * dist;
    if (!clearSpot(world, x, z)) continue;
    const id = world.map.rares.length;
    world.map.rares.push({ id, kind, x, z });
    return id;
  }
  throw new Error(`no clear spot ${dist} m from player ${p}'s capital`);
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

const commands = (world: World): Command[] => (world.recorder ?? []).map((r) => r.cmd);

const placedAt = (run: Run, type: Building['type']): number => {
  for (const e of ofKind(run.log, 'buildingPlaced')) {
    if (e.owner === 0 && run.world.getBuilding(e.building)?.type === type) return e.tick;
  }
  return Infinity;
};

/** The site is worked by a merchant of player `p` standing at it. */
const workedBy = (world: World, site: number, p: number): boolean => {
  const info = rareSiteInfo(world, site);
  return info !== null && info.holder === p && info.worked;
};

describe('AI rare resources: the economy', () => {
  for (const [nation, kind, seed] of [
    ['england', 'goldenBasin', 7],
    ['japan', 'nileValley', 3],
  ] as const) {
    it(`a Normal ${nation} AI builds a Market after its first woodcutter and mine and works the rare site in its land`, () => {
      const run = setup({ nation, difficulty: 'normal', seed, kind });
      run.board.wantLines = ['spear', 'archers'];
      const world = run.world;
      const site = placeSite(world, 0, 50);
      run.step(420, () => workedBy(world, site, 0));
      expect(workedBy(world, site, 0)).toBe(true);
      // The Market came right after the first woodcutter camp and mine.
      const market = placedAt(run, 'market');
      expect(market).toBeLessThan(Infinity);
      expect(placedAt(run, 'woodcutter')).toBeLessThan(market);
      expect(placedAt(run, 'mine')).toBeLessThan(market);
      // One merchant, sent with workRare; the sim refused none of its orders there.
      const merchants = world.squads.filter((s) => s.owner === 0 && s.type.role === 'merchant');
      expect(merchants).toHaveLength(1);
      expect(commands(world).filter((c) => c.kind === 'workRare' && c.player === 0 && c.site === site).length).toBeGreaterThanOrEqual(1);
      const refused = ofKind(run.log, 'refused').filter((e) => e.owner === 0).map((e) => e.reason);
      expect(refused.filter((r) => r === 'Not in your land' || r.startsWith('Site full'))).toEqual([]);
      // It earns there: the wealth gathered grows by about RARE_WEALTH a minute.
      const ps = world.player(0);
      const before = ps.stats.gathered.wealth;
      run.step(60);
      expect(ps.stats.gathered.wealth - before).toBeGreaterThan(RARE_WEALTH * 0.8);
      // The opening still runs: the Classical age and a Barracks.
      run.step(Math.max(0, 360 - world.time));
      expect(ps.age).toBeGreaterThanOrEqual(2);
      expect(world.buildings.some((b) => b.owner === 0 && b.type === 'barracks')).toBe(true);
    });
  }

  it('counts only the rare sites its player has explored, and sends an idle merchant back to work', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, kind: 'goldenBasin' });
    const world = run.world;
    const site = placeSite(world, 0, 50);
    // A site beyond the rival's town, on ground player 0 has not seen.
    const far = placeSite(world, 1, cityRadiusOf(world.getCity(world.player(1).capital)!) + 30);
    const f = world.map.rares[far]!;
    run.step(3);
    expect(world.vision.explored(0, f.x, f.z)).toBe(false);
    expect(run.eco.rares.state[far]).toBe(SITE_UNKNOWN);
    expect([SITE_FREE, SITE_HELD]).toContain(run.eco.rares.state[site]);
    world.vision.reveal(0, f.x, f.z, 15, 2);
    run.step(3);
    expect(run.eco.rares.state[far]).toBe(SITE_OUTSIDE);
    run.step(420, () => workedBy(world, site, 0));
    expect(workedBy(world, site, 0)).toBe(true);
    // A direct move takes the merchant off its job; the AI sends it back.
    const merchant = world.squads.find((s) => s.owner === 0 && s.type.role === 'merchant')!;
    const c = world.getCity(world.player(0).capital)!;
    // Counted before the move: the AI may think (and send it back) in the very tick the move applies.
    const sends = commands(world).filter((cmd) => cmd.kind === 'workRare').length;
    world.issue({ kind: 'move', squadIds: [merchant.id], target: { x: c.x, z: c.z + 20 }, facing: null, frontage: null });
    run.step(0.05);
    expect(merchant.job).toBeNull();
    run.step(90, () => workedBy(world, site, 0));
    expect(commands(world).filter((cmd) => cmd.kind === 'workRare').length).toBeGreaterThan(sends);
    expect(workedBy(world, site, 0)).toBe(true);
    // Every workRare went to the site in its land, or (a second merchant, with no free site left) to the
    // explored site outside every territory.
    for (const cmd of commands(world)) if (cmd.kind === 'workRare') expect([site, far]).toContain(cmd.site);
  });

  it('with no free site, sends idle merchants to sites with room: own land first, one of its own per site', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, kind: 'goldenBasin' });
    const world = run.world;
    const capital = world.getCity(world.player(0).capital)!;
    // Allies for this test (its Town Hall would shoot an enemy merchant in its land: rares.test.ts has foes sharing).
    for (const p of world.players.slice(0, 2)) (p as { team?: number }).team = 1;
    // A site in its land the ally's merchant works, and one outside every territory.
    const shared = placeSite(world, 0, 50);
    const open = placeSite(world, 0, cityRadiusOf(capital) + 40, 'gems');
    const a = world.map.rares[shared]!;
    const b = world.map.rares[open]!;
    world.vision.reveal(0, b.x, b.z, 15, 2);
    expect(world.territory.ownerAt(a.x, a.z)).toBe(0);
    expect(world.territory.ownerAt(b.x, b.z)).toBe(-1);
    const rival = spawnFor(world, 1, civilTypeId('japan', 'merchant'), a.x + 8, a.z, 0);
    world.issue({ kind: 'workRare', player: 1, squadIds: [rival.id], site: shared });
    run.step(1);
    expect(rival.job).toEqual({ kind: 'rare', site: shared });
    expect(run.eco.rares.state[shared]).toBe(SITE_SHARED);
    // Two idle merchants of its own by its Town Hall.
    const hall = world.getBuilding(capital.townHall)!;
    const ms = [0, 1].map((i) => spawnFor(world, 0, civilTypeId('england', 'merchant'), hall.x + 10 + i * 2, hall.z + 10, 0));
    run.step(20, () => ms.every((m) => m.job !== null));
    // One joins the shared site in its land (45 a minute), the other takes the one outside (72).
    const sites = ms.map((m) => (m.job !== null && m.job.kind === 'rare' ? m.job.site : -1)).sort((x, y) => x - y);
    expect(sites).toEqual([shared, open].sort((x, y) => x - y));
    const first = commands(world).find((c) => c.kind === 'workRare' && c.player === 0);
    expect(first).toMatchObject({ site: shared });
    run.step(60, () => workedBy(world, open, 0) && rareSiteInfo(world, shared)!.working === 2);
    expect(rareSiteInfo(world, shared)).toMatchObject({ merchants: 2, working: 2 });
    expect(rival.job).toEqual({ kind: 'rare', site: shared });
    // A third idle merchant: no site left without one of its own (it never piles them on one site).
    const third = spawnFor(world, 0, civilTypeId('england', 'merchant'), hall.x + 14, hall.z + 10, 0);
    run.step(15);
    expect(third.job).toBeNull();
    const refused = ofKind(run.log, 'refused').filter((e) => e.owner === 0).map((e) => e.reason);
    expect(refused.filter((r) => r.startsWith('Site full'))).toEqual([]);
  });

  it('takes an explored rare site just outside its land with a border fort, then works it', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, kind: 'goldenBasin', rules: { startAge: 2 } });
    const world = run.world;
    const ps = world.player(0);
    run.board.phase = 'build';
    run.board.wantLines = ['spear'];
    const capital = world.getCity(ps.capital)!;
    // Beyond the land of a level 3 city (radius 90), in reach of a border fort from a level 2 one.
    const site = placeSite(world, 0, cityRadiusOf(capital) + 38);
    const s = world.map.rares[site]!;
    expect(world.territory.ownerAt(s.x, s.z)).toBe(-1);
    world.vision.reveal(0, s.x, s.z, 20, 10);
    // A rich player (the price is not what is tested): the bank is topped up as it goes.
    const topUp = (): void => {
      for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = Math.max(ps.resources[r], 800);
    };
    const fortOf = (): Building | undefined => world.buildings.find((b) => b.owner === 0 && b.type === 'border_fort');
    for (let t = 0; t < 600 && fortOf() === undefined; t += 10) {
      topUp();
      run.step(10, () => fortOf() !== undefined);
    }
    const fort = fortOf();
    expect(fort).toBeDefined();
    expect(Math.hypot(fort!.x - s.x, fort!.z - s.z)).toBeLessThan(50);
    // Its merchant may work the site (no one's land) before the fort's land takes it.
    const done = (): boolean => workedBy(world, site, 0) && world.territory.ownerAt(s.x, s.z) === 0;
    for (let t = 0; t < 400 && !done(); t += 10) {
      topUp();
      run.step(10, done);
    }
    expect(world.territory.ownerAt(s.x, s.z)).toBe(0);
    expect(workedBy(world, site, 0)).toBe(true);
    // One fort for one site.
    expect(world.buildings.filter((b) => b.owner === 0 && b.type === 'border_fort')).toHaveLength(1);
  });

  it('counts a site in reach of a border fort only when the farthest spot tried lies inside the land', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, kind: 'goldenBasin' });
    const c = run.world.getCity(run.world.player(0).capital)!;
    const inner = cityRadiusOf(c) - RARE_FORT_INSET;
    const back = Math.max(...RARE_FORT_BACK);
    expect(back).toBeLessThanOrEqual(FORT_PUSH);
    // The farthest spot tried lies `back` m from the site toward the city: inside `inner` exactly at gap 0.
    expect(fortGap(c, c.x + inner + back - 0.5, c.z)).toBeLessThan(0);
    expect(fortGap(c, c.x + inner + back + 0.5, c.z)).toBeGreaterThan(0);
    expect(fortGap(c, c.x, c.z + inner + FORT_PUSH - 0.5)).toBeGreaterThan(0);
  });

  it('founds its next city near an explored rare site no one holds', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, kind: 'goldenBasin', rules: { startAge: 2 } });
    const world = run.world;
    const ps = world.player(0);
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 2000;
    run.board.phase = 'build';
    // East of home, a fair way out (round 13: within founding reach, where the land has good sites a little
    // poorer than the AI's first pick without the rare site).
    const site = placeSite(world, 0, 150, 'spices', true, Math.PI / 2);
    const s = world.map.rares[site]!;
    world.vision.reveal(0, s.x, s.z, 40, 10);
    run.step(600, () => ofKind(run.log, 'cityFounded').some((e) => e.owner === 0) || world.buildings.some((b) => b.owner === 0 && b.type === 'town_hall' && b.city === -1));
    const hall = world.buildings.find((b) => b.owner === 0 && b.type === 'town_hall' && b.id !== world.getCity(ps.capital)!.townHall);
    expect(hall).toBeDefined();
    expect(Math.hypot(hall!.x - s.x, hall!.z - s.z)).toBeLessThan(62);
  });
});

// ---- Whole AI players on maps with their own rare sites ----

function match(seed: number, kind: MapKind = 'nileValley', difficulty: Difficulty = 'normal'): World {
  const nations: NationId[] = ['japan', 'england'];
  const players: PlayerInfo[] = nations.map((nation, i) => ({ id: i, name: `P${i}`, nation, color: 0x2f6fdb + i * 0x101010, isHuman: false, difficulty }));
  players.push({ id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true });
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: 2 });
  const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, map: kind, size: 'small' } });
  setupSkirmish(world);
  setupObjectives(world);
  world.recorder = [];
  return world;
}

interface Played {
  world: World;
  /** Wealth each AI earned at rare sites (worked merchant-seconds x RARE_WEALTH / 60). */
  rare: number[];
  /** Wealth gathered by each AI at 4 minutes in (stats). */
  gatheredAt4: number[];
  /** Wall-clock ms of every whole think (military and economy). */
  thinks: number[];
  print: string;
}

/** AI against AI for `seconds`; samples the rare sites once a second. */
function play(seconds: number, seed: number, kind?: MapKind): Played {
  const world = match(seed, kind);
  const ais = world.players.map((p) => aiOf(world, p.id)).filter((a): a is AiPlayer => a !== null);
  const thinks: number[] = [];
  for (const ai of ais) {
    const step = ai.step.bind(ai);
    ai.step = (dt: number): void => {
      const before = ai.military.thinks;
      const t0 = performance.now();
      step(dt);
      if (ai.military.thinks !== before) thinks.push(performance.now() - t0);
    };
  }
  const rare = [0, 0];
  const gatheredAt4 = [0, 0];
  const perTick = 1 / SIM_DT;
  for (let i = 0; i < seconds * perTick; i++) {
    world.step();
    if (i % perTick !== 0) continue;
    for (let k = 0; k < world.map.rares.length; k++) {
      const info = rareSiteInfo(world, k);
      if (info !== null && info.worked && info.holder >= 0 && info.holder < 2) rare[info.holder]! += RARE_WEALTH / 60;
    }
    if (i === 240 * perTick) for (let p = 0; p < 2; p++) gatheredAt4[p] = world.player(p).stats.gathered.wealth;
    for (const p of world.players) for (const r of RESOURCES) expect(world.player(p.id).resources[r]).toBeGreaterThanOrEqual(-1e-6);
  }
  const parts: string[] = [`t${world.tick}`];
  for (const sq of world.squads) parts.push(`${sq.id}/${sq.owner}/${sq.type.id}/${sq.anchor.x.toFixed(3)},${sq.anchor.z.toFixed(3)}/${sq.job === null ? '-' : sq.job.kind}`);
  for (const b of world.buildings) parts.push(`${b.id}/${b.type}/${b.owner}/${b.state}`);
  for (let p = 0; p < 2; p++) parts.push(`${p}:${world.player(p).age}:${RESOURCES.map((r) => world.player(p).resources[r].toFixed(2)).join(',')}`);
  return { world, rare, gatheredAt4, thinks, print: parts.join('|') };
}

const merchantsAtWork = (world: World, p: number): number => {
  let n = 0;
  for (let k = 0; k < world.map.rares.length; k++) if (workedBy(world, k, p)) n++;
  return n;
};

describe('AI rare resources: AI against AI at Normal', () => {
  it('6 minutes: both AIs put merchants on rare sites and their wealth rises', () => {
    const r = play(360, 109, 'goldenBasin');
    expect(r.world.map.rares.length).toBeGreaterThan(0);
    for (let p = 0; p < 2; p++) {
      const ps = r.world.player(p);
      // A Market, a merchant sent with workRare, at work on a site in its land.
      expect(r.world.buildings.some((b) => b.owner === p && b.type === 'market'), `player ${p} market`).toBe(true);
      expect((r.world.recorder ?? []).some((c) => c.cmd.kind === 'workRare' && c.cmd.player === p), `player ${p} workRare`).toBe(true);
      expect(merchantsAtWork(r.world, p), `player ${p} merchants at work`).toBeGreaterThanOrEqual(1);
      expect(r.rare[p]!, `player ${p} rare wealth`).toBeGreaterThan(0);
      expect(ps.stats.gathered.wealth, `player ${p} wealth gathered`).toBeGreaterThan(r.gatheredAt4[p]!);
    }
  }, 120_000);

  it('is deterministic: the same seed gives the same match', () => {
    const a = play(200, 43);
    const b = play(200, 43);
    expect(b.print).toBe(a.print);
    expect(JSON.stringify(b.world.recorder)).toBe(JSON.stringify(a.world.recorder));
  }, 120_000);

  it.skipIf(!SOAK)(
    '15 minutes: both AIs earn wealth at rare sites and reach the Medieval age',
    () => {
      for (const [seed, kind] of [
        [33, 'nileValley'],
        [47, 'goldenBasin'],
      ] as const) {
        const r = play(900, seed, kind);
        for (let p = 0; p < 2; p++) {
          expect.soft(r.rare[p]!, `seed ${seed} player ${p} rare wealth`).toBeGreaterThan(RARE_WEALTH * 6);
          expect.soft(r.world.player(p).age, `seed ${seed} player ${p} age`).toBeGreaterThanOrEqual(3);
        }
      }
    },
    600_000,
  );

  it.skipIf(!PERF)('thinks stay under 4 ms (median, and under 2 percent over)', () => {
    // A warm-up match first, so the timings are of compiled code.
    play(120, 44);
    // The match is deterministic, so each think does the same work in two runs of it: its time is the
    // better of the two, and a pause of a busy machine (seen as 20 to 35 ms thinks anywhere, even in
    // trivial parts) in one run does not count as the AI's.
    const a = play(600, 45);
    const b = play(600, 45);
    expect(b.thinks.length).toBe(a.thinks.length);
    const sorted = a.thinks.map((t, i) => Math.min(t, b.thinks[i]!)).sort((x, y) => x - y);
    const over = sorted.filter((t) => t > 4).length;
    expect(sorted[Math.floor(sorted.length / 2)]!).toBeLessThan(4);
    expect(over / sorted.length).toBeLessThan(0.02);
  }, 300_000);
});
