// The AI's economy (docs/TECH.md section 25.4): the opening on a generated map, Easy against Hard,
// Fortify for the cities the military names, the town bell, the military's lines and units,
// determinism, and the think budget. The economy is driven here on its own (its player is marked human
// so World.step does not make a full AiPlayer); the test plays the military's part on the blackboard.

import { describe, expect, it } from 'vitest';
import { DIFFICULTY, PERSONALITY, planBuilding } from '../../src/data/ai';
import { TOWN_BELL } from '../../src/data/alerts';
import { hash32, Rng } from '../../src/core/rng';
import { CITY_MIN_SPACING } from '../../src/data/buildings';
import { DEFAULT_RULES, MAP_SIDE, type GameRules, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type Difficulty, type PlayerInfo } from '../../src/data/players';
import { RESOURCES } from '../../src/data/resources';
import { getTech } from '../../src/data/techs';
import { setupSkirmish } from '../../src/game/skirmish';
import { lineUpgradeFor, queuedAt, setupSkirmishPlayer } from '../../src/sim/economy';
import { ageUp } from '../../src/sim/economy/research';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import type { MapSite } from '../../src/sim/map/types';
import { flatMap } from './helpers';
import { newBlackboard, type AiBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { EconCtx } from '../../src/sim/ai/economy/ctx';
import { Defense } from '../../src/sim/ai/economy/defense';
import { BuildPlanner } from '../../src/sim/ai/economy/builds';
import { Learning } from '../../src/sim/ai/economy/learn';
import { People } from '../../src/sim/ai/economy/people';
import { Rares } from '../../src/sim/ai/economy/rares';
import { Builder } from '../../src/sim/ai/economy/spots';
import { BARE_AT, BARRACKS_AT, BELL_CALM, BELL_PAD, STORM_CALM, STORM_R } from '../../src/sim/ai/economy/tuning';
import { ringBell } from '../../src/sim/fieldworks';
import { applyFortCommand, upgradeOffer } from '../../src/sim/forts';
import { generateMap } from '../../src/sim/map/generate';
import { annexSite } from '../../src/sim/nations/annex';
import { setupObjectives } from '../../src/sim/objectives';
import type { Building, Command, SimEvent } from '../../src/sim/types';
import { SIM_DT, World, type CommandRecord } from '../../src/sim/World';

interface Run {
  world: World;
  eco: AiEconomy;
  board: AiBlackboard;
  /** Every event of the run (the log trims old ones). */
  log: SimEvent[];
  /** Wall-clock ms spent in thinks. */
  thinkMs: number;
  ticks: number;
  /** Step `seconds` of sim time (the AI thinks on its schedule); stops early when `until` holds. */
  step(seconds: number, until?: () => boolean): void;
}

interface Setup {
  nation: NationId;
  difficulty: Difficulty;
  seed: number;
  kind?: MapKind;
  rules?: Partial<GameRules>;
  objectives?: boolean;
}

/** A small generated map with the AI's player 0, a passive rival and the neutral side. */
function setup(o: Setup): Run {
  const players: PlayerInfo[] = [
    { id: 0, name: 'AI', nation: o.nation, color: 0x2f6fdb, isHuman: true, difficulty: o.difficulty },
    { id: 1, name: 'Rival', nation: o.nation === 'japan' ? 'england' : 'japan', color: 0xd63a2f, isHuman: true },
    { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
  ];
  const kind = o.kind ?? 'goldenBasin';
  const map = generateMap(o.seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: 2 });
  const world = new World(map, { players, seed: o.seed, rules: { ...DEFAULT_RULES, map: kind, size: 'small', ...o.rules } });
  world.recorder = [];
  setupSkirmish(world);
  if (o.objectives !== false) setupObjectives(world);
  return drive(world, o.nation, o.difficulty, o.seed);
}

/** Drive player 0's AI economy on a world (it thinks on its difficulty's schedule). */
function drive(world: World, nation: NationId, difficulty: Difficulty, seed: number): Run {
  const board = newBlackboard();
  const def = DIFFICULTY[difficulty];
  const eco = new AiEconomy(world, 0, PERSONALITY[nation], def, new Rng(hash32(seed ^ 0x9e3779b1)), board);
  let timer = 0;
  let seq = world.events.lastSeq;
  const run: Run = {
    world,
    eco,
    board,
    log: [],
    thinkMs: 0,
    ticks: 0,
    step(seconds, until) {
      const n = Math.round(seconds / SIM_DT);
      for (let i = 0; i < n; i++) {
        world.step();
        run.ticks++;
        seq = world.events.forEachSince(seq, (e) => run.log.push(e));
        timer -= SIM_DT;
        if (timer <= 0) {
          timer += def.think;
          const t0 = performance.now();
          eco.think(def.think);
          run.thinkMs += performance.now() - t0;
        }
        if (until?.()) return;
      }
    },
  };
  return run;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

const refusals = (run: Run): string[] => ofKind(run.log, 'refused').filter((e) => e.owner === 0).map((e) => e.reason);

const own = (world: World, type: Building['type'], state?: Building['state']): Building[] =>
  world.buildings.filter((b) => b.owner === 0 && b.type === type && (state === undefined ? b.state !== 'razed' : b.state === state));

/** Seconds into the run of the AI's first age-up, or Infinity. */
const ageUpAt = (run: Run): number => {
  const e = ofKind(run.log, 'ageUp').find((x) => x.owner === 0);
  return e === undefined ? Infinity : e.tick * SIM_DT;
};

const commandsOf = (world: World): CommandRecord[] => world.recorder ?? [];

describe('AI economy: the opening', () => {
  for (const [nation, kind, seed] of [
    ['england', 'goldenBasin', 7],
    ['japan', 'nileValley', 3],
  ] as const) {
    it(`a Normal ${nation} AI alone on a small map reaches the Classical age with farms, a woodcutter, a mine and a Barracks in 6 minutes`, () => {
      const run = setup({ nation, difficulty: 'normal', seed, kind });
      run.board.wantLines = ['spear', 'archers'];
      run.step(360);
      const world = run.world;
      const ps = world.player(0);
      expect(ps.age).toBeGreaterThanOrEqual(2);
      expect(own(world, 'farm', 'done').length).toBeGreaterThanOrEqual(3);
      expect(own(world, 'woodcutter', 'done').length).toBeGreaterThanOrEqual(1);
      expect(own(world, 'mine', 'done').length).toBeGreaterThanOrEqual(1);
      expect(own(world, 'library', 'done').length).toBe(1);
      expect(own(world, 'barracks', 'done').length).toBeGreaterThanOrEqual(1);
      // Citizens on repeat grew the people; the governor runs the AI's own weights.
      expect(world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').length).toBeGreaterThan(12);
      expect(ps.governor).toBe('custom');
      // Few refusals (it checks what it orders), and well inside its command share.
      expect(refusals(run).length).toBeLessThanOrEqual(3);
      expect(run.eco.refusals).toBe(refusals(run).length);
      expect(commandsOf(world).length).toBeLessThan((DIFFICULTY.normal.commandsPerMinute * 6) / 2 + 10);
      // The books stay straight.
      for (const r of RESOURCES) {
        expect(Number.isFinite(ps.resources[r])).toBe(true);
        expect(ps.resources[r]).toBeGreaterThanOrEqual(0);
      }
      expect(ps.pop).toBeLessThanOrEqual(ps.popCap);
    });
  }

  it('Easy plays slower than Hard', () => {
    // Ten minutes: long enough for planning depth (citizens kept, gatherers moved, pace) to show.
    const easy = setup({ nation: 'japan', difficulty: 'easy', seed: 3, kind: 'nileValley' });
    const hard = setup({ nation: 'japan', difficulty: 'hard', seed: 3, kind: 'nileValley' });
    easy.step(600);
    hard.step(600);
    // Both reach the Classical age, Hard sooner; Hard keeps more citizens, gathers and builds more.
    expect(ageUpAt(hard)).toBeLessThan(ageUpAt(easy));
    expect(ageUpAt(easy)).toBeLessThan(360);
    const gathered = (run: Run): number => RESOURCES.reduce((sum, r) => sum + run.world.player(0).stats.gathered[r], 0);
    const citizens = (run: Run): number => run.world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').length;
    expect(gathered(hard)).toBeGreaterThan(gathered(easy) * 1.15);
    expect(citizens(hard)).toBeGreaterThanOrEqual(citizens(easy) + 4);
    expect(hard.world.player(0).stats.buildings).toBeGreaterThanOrEqual(easy.world.player(0).stats.buildings);
  });

  it('is deterministic: the same seed gives the same commands', () => {
    const a = setup({ nation: 'egypt', difficulty: 'hard', seed: 11, kind: 'twinRivers' });
    const b = setup({ nation: 'egypt', difficulty: 'hard', seed: 11, kind: 'twinRivers' });
    a.board.wantLines = b.board.wantLines = ['archers', 'spear'];
    a.step(200);
    b.step(200);
    const ca = commandsOf(a.world);
    expect(ca.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(commandsOf(b.world))).toBe(JSON.stringify(ca));
    expect(b.world.player(0).resources).toEqual(a.world.player(0).resources);
  });
});

describe('AI economy: the military, walls and the bell', () => {
  it('trains the wanted lines on repeat and the wanted units, within the military share', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, rules: { startAge: 2 }, objectives: false });
    const ps = run.world.player(0);
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 1500;
    run.board.phase = 'build';
    run.board.militaryShare = 0.5;
    run.board.wantLines = ['spear'];
    run.board.wantUnits = ['en_general'];
    let repeat = false;
    run.step(300, () => {
      if (own(run.world, 'barracks', 'done').some((b) => b.repeat === ps.lineUnit.spear)) repeat = true;
      return false;
    });
    expect(repeat).toBe(true);
    const squads = run.world.squads.filter((s) => s.owner === 0 && s.type.role === 'military');
    expect(squads.filter((s) => s.type.line === 'spear').length).toBeGreaterThanOrEqual(2);
    expect(squads.filter((s) => s.type.id === 'en_general').length).toBe(1);
    // The list asks for one general: no second one is queued.
    expect(ofKind(run.log, 'unitTrained').filter((e) => run.world.getSquad(e.squad)?.type.id === 'en_general').length).toBe(1);
    expect(refusals(run).filter((r) => r !== 'Population cap reached. Build houses').length).toBeLessThanOrEqual(2);
  });

  it('researches a line upgrade at its Barracks once, and the line swaps when it is done', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, rules: { startAge: 2 }, objectives: false });
    const world = run.world;
    const ps = world.player(0);
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 3000;
    run.board.phase = 'build';
    run.board.militaryShare = 0.5;
    run.board.wantLines = ['spear'];
    run.step(300, () => own(world, 'barracks', 'done').length > 0);
    const barracks = own(world, 'barracks', 'done')[0]!;
    expect(barracks).toBeDefined();
    const old = ps.lineUnit.spear!;
    const hall = world.getBuilding(world.getCity(ps.capital)!.townHall)!;
    const squads = [world.spawnSquad(0, old, { x: hall.x + 20, z: hall.z + 20 }, 0), world.spawnSquad(0, old, { x: hall.x - 20, z: hall.z + 20 }, 0)];
    // A new age puts the upgrade on offer (when the AI's own age-ups have not yet); nothing swaps on its own.
    if (lineUpgradeFor(world, 0, 'spear') === null) ageUp(world, 0, null);
    const target = lineUpgradeFor(world, 0, 'spear')!.typeId;
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 3000;
    expect(ps.lineUnit.spear).toBe(old);
    let seen = false;
    run.step(150, () => {
      if (world.buildings.some((b) => b.owner === 0 && queuedAt(b, 'line:spear'))) seen = true;
      return ofKind(run.log, 'lineUpgraded').length > 0;
    });
    expect(seen).toBe(true);
    expect(ps.lineUnit.spear).toBe(target);
    for (const sq of squads) if (!sq.destroyed) expect(sq.type.id).toBe(target);
    // One order, at a building that trains the line, never repeated while it ran.
    const orders = (commandsOf(world).map((r) => r.cmd) as Command[]).filter((c) => c.kind === 'upgradeLine' && c.line === 'spear');
    expect(orders).toHaveLength(1);
    const at = orders[0]!.kind === 'upgradeLine' ? orders[0]!.building : undefined;
    expect(world.getBuilding(at ?? -1)?.type).toBe('barracks');
    expect(refusals(run).filter((r) => r.startsWith('Upgrade'))).toEqual([]);
  });

  it('fortifies a city the military names', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, objectives: false });
    const ps = run.world.player(0);
    ps.resources.timber = 4000;
    ps.resources.stone = 2000;
    const capital = ps.capital;
    run.board.fortify = [capital];
    run.step(60, () => ofKind(run.log, 'fortifyPlaced').length > 0);
    const placed = ofKind(run.log, 'fortifyPlaced');
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({ owner: 0, city: capital });
    const city = run.world.getCity(capital)!;
    expect(city.fortLayout).not.toBeNull();
    expect(run.world.buildings.filter((b) => b.owner === 0 && b.city === capital && b.fort !== null).length).toBeGreaterThan(4);
    // Asking again does not order another ring over the first.
    run.step(60);
    expect(ofKind(run.log, 'fortifyPlaced')).toHaveLength(1);
    expect(refusals(run)).toEqual([]);
  });

  it('keeps builders on its wall ring when no citizen is idle', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, objectives: false });
    const world = run.world;
    // Five minutes in, every citizen has work: the governor has nobody idle to send to a new site.
    run.step(300);
    const ps = world.player(0);
    ps.resources.timber += 4000;
    ps.resources.stone += 2000;
    run.board.fortify = [ps.capital];
    run.step(60, () => ofKind(run.log, 'fortifyPlaced').length > 0);
    expect(ofKind(run.log, 'fortifyPlaced')).toHaveLength(1);
    const pieces = (): Building[] => world.buildings.filter((b) => b.owner === 0 && b.fort !== null);
    const ids = new Set(pieces().map((b) => b.id));
    run.step(180);
    // It sent crews (work orders on the ring's pieces), and pieces got finished.
    const crews = (commandsOf(world).map((r) => r.cmd) as Command[]).filter((c) => c.kind === 'work' && ids.has(c.building));
    expect(crews.length).toBeGreaterThanOrEqual(1);
    expect(pieces().filter((b) => b.state === 'done').length).toBeGreaterThanOrEqual(3);
    expect(refusals(run).filter((r) => r !== 'Population cap reached. Build houses')).toEqual([]);
  });

  it.each([false, true])('uses savings to arm a finished tower only during a raid (bell %s)', (bell) => {
    const { world, board } = setup({ nation: 'england', difficulty: 'normal', seed: 7, objectives: false });
    const ps = world.player(0);
    ps.resources.timber = 4000;
    ps.resources.stone = 2000;
    applyFortCommand(world, { kind: 'fortify', player: 0, city: ps.capital, layout: 'tight' });
    const tower = own(world, 'tower')[0]!;
    finishBuilding(world, econOf(world), tower);
    const offer = upgradeOffer(world, ps.capital)!;
    expect(offer.armOnly).toBe(true);
    expect(tower.fort!.weapon).toBeNull();
    if (bell) ringBell(world, 0, ps.capital, true);
    const ctx = new EconCtx(world, 0, PERSONALITY.england, { ...DIFFICULTY.normal, slip: 0 }, new Rng(5), board);
    ctx.begin(1);
    ctx.bank.hold({ timber: ps.resources.timber });
    expect(ctx.bank.fits(offer.cost)).toBe(false);
    new Defense().walls(ctx);
    expect(ctx.bank.res.timber).toBe(ps.resources.timber - (bell ? offer.cost.timber! : 0));
    world.step();
    expect(tower.fort!.weapon).toBe(bell ? 'arrows' : null);
  });

  it('orders no wall ring while an enemy army is at the city, or just after a hit', () => {
    const { world, board } = setup({ nation: 'england', difficulty: 'normal', seed: 7, objectives: false });
    const ps = world.player(0);
    ps.resources.timber = 4000;
    ps.resources.stone = 2000;
    const city = world.getCity(ps.capital)!;
    const hall = world.getBuilding(city.townHall)!;
    board.fortify = [city.id];
    world.vision.revealAll = true;
    const enemy = world.spawnSquad(1, 'jp_sohei', { x: city.x + STORM_R - 20, z: city.z }, 0);
    const ctx = new EconCtx(world, 0, PERSONALITY.england, { ...DIFFICULTY.normal, slip: 0 }, new Rng(5), board);
    const defense = new Defense();
    const ordered = (): boolean => {
      for (let i = 0; i < 4; i++) {
        ctx.begin(1);
        defense.save(ctx);
        defense.walls(ctx);
        world.step();
      }
      return own(world, 'wall').length > 0;
    };
    expect(ordered()).toBe(false);
    enemy.anchor.x = city.x + STORM_R + 60;
    for (const so of enemy.soldiers) so.pos.x += 80;
    hall.hitAt = world.time;
    expect(ordered()).toBe(false);
    hall.hitAt = world.time - STORM_CALM - 1;
    expect(ordered()).toBe(true);
  });

  it('pays for the overdue first Barracks before a wall ring', () => {
    const { world, board } = setup({ nation: 'japan', difficulty: 'normal', seed: 7, objectives: false });
    const ps = world.player(0);
    ps.resources.timber = 4000;
    const city = world.getCity(ps.capital)!;
    board.fortify = [city.id];
    world.time = BARRACKS_AT;
    const ctx = new EconCtx(world, 0, PERSONALITY.japan, { ...DIFFICULTY.normal, slip: 0 }, new Rng(5), board);
    const defense = new Defense();
    const ordered = (): boolean => {
      for (let i = 0; i < 4; i++) {
        ctx.begin(1);
        defense.save(ctx);
        defense.walls(ctx);
        world.step();
      }
      return own(world, 'wall').length > 0;
    };
    expect(ordered()).toBe(false);
    expect(ctx.bank.holds).toBe(0);
    placeBuilding(world, 0, 'barracks', city.x + 30, city.z - 30, 0, city.id, true);
    expect(ordered()).toBe(true);
  });

  it('calls builders off a wall site an enemy army reaches, and sends none there', () => {
    const { world, board } = setup({ nation: 'england', difficulty: 'normal', seed: 7, objectives: false });
    const ps = world.player(0);
    ps.resources.timber = 4000;
    ps.resources.stone = 2000;
    applyFortCommand(world, { kind: 'fortify', player: 0, city: ps.capital, layout: 'tight' });
    const site = own(world, 'tower')[0]!;
    const worker = world.squads.find((s) => s.owner === 0 && s.type.role === 'citizen')!;
    world.issue({ kind: 'work', player: 0, squadIds: [worker.id], building: site.id });
    world.step();
    expect(worker.job).toEqual({ kind: 'build', building: site.id });
    world.vision.revealAll = true;
    world.spawnSquad(1, 'jp_sohei', { x: site.x + 25, z: site.z }, 0);
    const ctx = new EconCtx(world, 0, PERSONALITY.england, DIFFICULTY.normal, new Rng(5), board);
    ctx.begin(1);
    new BuildPlanner(new Builder(), new Rares()).upkeep(ctx);
    world.step();
    expect(worker.job).toBeNull();
    expect(world.squads.some((s) => s.owner === 0 && s.job?.kind === 'build' && s.job.building === site.id)).toBe(false);
  });

  it('releases sheltered workers when raiders remain visible only beyond the bell radius', () => {
    const { world, board } = setup({ nation: 'england', difficulty: 'normal', seed: 7, objectives: false });
    const city = world.getCity(world.player(0).capital)!;
    const raider = world.spawnSquad(1, 'jp_sohei', { x: city.x + TOWN_BELL.radius + BELL_PAD / 2, z: city.z }, 0);
    world.vision.revealAll = true;
    expect(world.vision.squadVisible(0, raider)).toBe(true);
    ringBell(world, 0, city.id, true);
    const ctx = new EconCtx(world, 0, PERSONALITY.england, DIFFICULTY.normal, new Rng(5), board);
    const defense = new Defense();
    const check = (): void => {
      world.time += BELL_CALM;
      ctx.begin(BELL_CALM);
      defense.bell(ctx);
      world.step();
    };
    check();
    expect(city.bell).toBe(true);
    check();
    expect(city.bell).toBe(false);
  });

  it('rings the town bell when its citizens are attacked, and releases it after', () => {
    const run = setup({ nation: 'japan', difficulty: 'normal', seed: 3, kind: 'nileValley', objectives: false });
    run.step(90);
    const world = run.world;
    const city = world.getCity(world.player(0).capital)!;
    const farm = own(world, 'farm', 'done')[0]!;
    expect(farm).toBeDefined();
    const raiders = [world.spawnSquad(1, 'en_briton_warband', { x: farm.x + 4, z: farm.z + 4 }, 0), world.spawnSquad(1, 'en_briton_warband', { x: farm.x - 4, z: farm.z + 4 }, 0)];
    run.step(30, () => city.bell);
    expect(city.bell).toBe(true);
    const rung = (commandsOf(world).map((r) => r.cmd) as Command[]).filter((c) => c.kind === 'ringBell');
    expect(rung).toEqual([{ kind: 'ringBell', player: 0, city: city.id, on: true }]);
    // The raiders leave (or fall to the Town Hall's arrows): the bell is released.
    world.issue({ kind: 'move', squadIds: raiders.map((s) => s.id), target: { x: world.map.width - 40, z: 40 }, facing: null, frontage: null });
    run.step(120, () => !city.bell);
    expect(city.bell).toBe(false);
  });
});

describe('AI economy: the nation\'s own techs', () => {
  /** Rome in age 2 with a Forge, and what its AI researches there next. */
  function next(unit: string | null, techs: string[], wealth = 5000): string[] {
    const { world, board } = setup({ nation: 'rome', difficulty: 'normal', seed: 7, rules: { startAge: 2 }, objectives: false });
    const ps = world.player(0);
    for (const r of RESOURCES) ps.resources[r] = 5000;
    ps.resources.wealth = wealth;
    ps.techs.push(...techs);
    const city = world.getCity(ps.capital)!;
    placeBuilding(world, 0, 'forge', city.x + 40, city.z, 0, city.id, true);
    if (unit !== null) world.spawnSquad(0, unit, { x: city.x - 30, z: city.z }, 0);
    const ctx = new EconCtx(world, 0, PERSONALITY.rome, { ...DIFFICULTY.normal, slip: 0 }, new Rng(5), board);
    ctx.begin(60);
    const got: string[] = [];
    const issue = world.issue.bind(world);
    world.issue = (cmd): void => {
      if (cmd.kind === 'research') got.push(cmd.tech);
      issue(cmd);
    };
    for (let i = 0; i < 4; i++) {
      new Learning().techs(ctx);
      world.step();
    }
    return got;
  }

  it('buys Pila before the shared Forge tiers once a squad can throw them', () => {
    expect(next('ro_hastatus', [])[0]).toBe('pila');
  });

  it('waits for such a squad, at most until three shared Forge tiers are in', () => {
    expect(next(null, [])).not.toContain('pila');
    expect(next(null, ['bronze_edges', 'padded_coats', 'fletching'])).toContain('pila');
  });
});

describe('AI economy: the buildings and squads a nation needs first', () => {
  function readied(nation: NationId, difficulty: Difficulty = 'normal') {
    const { world, board } = setup({ nation, difficulty, seed: 7, rules: { startAge: 2 }, objectives: false });
    const ps = world.player(0);
    const city = world.getCity(ps.capital)!;
    const barracks = placeBuilding(world, 0, 'barracks', city.x + 40, city.z, 0, city.id, true);
    const ctx = new EconCtx(world, 0, PERSONALITY[nation], { ...DIFFICULTY[difficulty], slip: 0 }, new Rng(5), board);
    return { world, board, ps, barracks, ctx };
  }

  /** The order a rich AI in the Classical age puts up its first Stable and Siege Works in. */
  function order(nation: NationId): string[] {
    const run = setup({ nation, difficulty: 'hard', seed: 7, rules: { startAge: 2 }, objectives: false });
    const kinds = ['stable', 'siege_works'] as const;
    const got: string[] = [];
    run.step(600, () => {
      for (const r of RESOURCES) run.world.player(0).resources[r] = 3000;
      for (const k of kinds) if (!got.includes(k) && own(run.world, k).length > 0) got.push(k);
      return got.length === kinds.length;
    });
    return got;
  }

  it('puts up the Siege Works early for a nation of engines, and the Stable first for one of riders', () => {
    expect(order('rome')).toEqual(['siege_works', 'stable']);
    expect(order('persians')).toEqual(['stable', 'siege_works']);
    expect(order('byzantines')).toEqual(['stable', 'siege_works']);
  });

  it('names the building of the line a plan is built round, and none for a plan without one', () => {
    expect(planBuilding(PERSONALITY.mongols)).toBe('stable');
    expect(planBuilding(PERSONALITY.khmer)).toBe('stable');
    expect(planBuilding(PERSONALITY.mexica)).toBe('barracks');
    expect(planBuilding(PERSONALITY.rome)).toBeNull();
  });

  it('keeps the next squad paid for when no soldier is left, but not on Easy or early on', () => {
    const kept = (difficulty: Difficulty, time: number, soldiers: boolean): boolean => {
      const { world, board, ps, barracks, ctx } = readied('england', difficulty);
      world.time = time;
      board.militaryShare = 0.05;
      board.wantLines = ['spear'];
      for (const r of RESOURCES) ps.resources[r] = 0;
      ps.resources.food = 60;
      ps.resources.timber = 30;
      if (soldiers) world.spawnSquad(0, 'en_fyrd_spear', { x: barracks.x, z: barracks.z + 20 }, 0);
      ctx.begin(1);
      new People().muster(ctx);
      return ctx.bank.keep.food >= 60 && ctx.bank.keep.timber >= 30;
    };
    expect(kept('normal', BARE_AT, false)).toBe(true);
    expect(kept('hard', BARE_AT, false)).toBe(true);
    expect(kept('normal', BARE_AT, true)).toBe(false);
    expect(kept('normal', BARE_AT - 10, false)).toBe(false);
    expect(kept('easy', BARE_AT, false)).toBe(false);
  });
});

describe('AI economy: the first own tech and the Khmer courtyards', () => {
  it('holds the price of the first own tech from the Medieval age, once three squads are out', () => {
    const kept = (squads: number, age: number, techs: string[] = []): number => {
      const { world, board } = setup({ nation: 'england', difficulty: 'hard', seed: 7, rules: { startAge: age }, objectives: false });
      const ps = world.player(0);
      const city = world.getCity(ps.capital)!;
      for (const r of RESOURCES) ps.resources[r] = 0;
      ps.techs.push(...techs);
      for (let i = 0; i < squads; i++) world.spawnSquad(0, 'en_fyrd_spear', { x: city.x + 25 + i * 8, z: city.z + 25 }, 0);
      const ctx = new EconCtx(world, 0, PERSONALITY.england, DIFFICULTY.hard, new Rng(5), board);
      ctx.begin(60);
      new Learning().ownTech(ctx);
      return ctx.bank.keep.stone;
    };
    const price = getTech('murder_holes')!.cost.stone!;
    expect(kept(3, 3)).toBe(price);
    expect(kept(2, 3)).toBe(0);
    expect(kept(3, 2)).toBe(0);
    expect(kept(3, 3, ['murder_holes'])).toBe(0);
  });

  it('puts the Khmer Temple where a Market, Stable, Barracks and Forge fit round it', () => {
    for (const [seed, kind] of [[43, 'goldenBasin'], [7, 'goldenBasin'], [21, 'rollingHills']] as const) {
      const { world, board } = setup({ nation: 'khmer', difficulty: 'hard', seed, kind, rules: { startAge: 2 }, objectives: false });
      const city = world.getCity(world.player(0).capital)!;
      const ctx = new EconCtx(world, 0, PERSONALITY.khmer, DIFFICULTY.hard, new Rng(5), board);
      const builder = new Builder();
      let spot = null;
      for (let i = 0; i < 300 && spot === null; i++) {
        ctx.begin(1);
        builder.begin(ctx);
        spot = builder.ring(ctx, ctx.view.capital!, 'temple', null);
      }
      expect(spot).not.toBeNull();
      const temple = placeBuilding(world, 0, 'temple', spot!.x, spot!.z, spot!.rot, city.id, true);
      for (const type of ['market', 'stable', 'barracks', 'forge'] as const) {
        const at = annexSite(world, temple, type);
        expect(typeof at, `${type} on ${kind} ${seed}`).toBe('object');
        const site = at as { x: number; z: number; rot: number };
        placeBuilding(world, 0, type, site.x, site.z, site.rot, city.id, true).annexOf = temple.id;
      }
    }
  });
});

describe('AI economy: budget', () => {
  it.skipIf(!process.env.PERF)('thinks in under 0.2 ms per tick on average', () => {
    const run = setup({ nation: 'england', difficulty: 'expert', seed: 7 });
    run.board.wantLines = ['spear', 'archers', 'lightCav'];
    run.step(600);
    expect(run.thinkMs / run.ticks).toBeLessThan(0.2);
  });
});

describe('AI economy: personality', () => {
  /** A flat test map with relic sites, Egypt's AI at player 0 and a quiet rival. */
  function relicRun(sites: MapSite[]): Run {
    const map = flatMap(640);
    map.sites = sites;
    const players: PlayerInfo[] = [
      { id: 0, name: 'AI', nation: 'egypt', color: 0x2f6fdb, isHuman: true, difficulty: 'normal' },
      { id: 1, name: 'Rival', nation: 'japan', color: 0xd63a2f, isHuman: true },
      { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
    ];
    const world = new World(map, { players, seed: 9, rules: { ...DEFAULT_RULES, relicVictory: false } });
    world.recorder = [];
    for (const p of world.players) setupSkirmishPlayer(world, p.id);
    setupObjectives(world);
    world.player(1).governor = 'off';
    return drive(world, 'egypt', 'normal', 9);
  }

  it('Egypt sends priests for the relics and houses them in a temple outside the capital', () => {
    const run = relicRun([{ kind: 'relicSite', x: 230, z: 420, rot: 0, nation: '' }]);
    const world = run.world;
    const ps = world.player(0);
    ps.resources.wealth = 400;
    // A second city with a finished temple, as if it had grown there.
    const hall = placeBuilding(world, 0, 'town_hall', 260, 360, 0, -1, false);
    finishBuilding(world, econOf(world), hall);
    const temple = placeBuilding(world, 0, 'temple', 260, 390, 0, hall.city, false);
    finishBuilding(world, econOf(world), temple);
    run.step(240, () => ofKind(run.log, 'relicHoused').length > 0);
    const housed = ofKind(run.log, 'relicHoused');
    expect(housed).toHaveLength(1);
    expect(housed[0]).toMatchObject({ owner: 0, building: temple.id });
    expect(world.squads.filter((s) => s.owner === 0 && s.type.role === 'priest').length).toBe(1);
  });

  it('Egypt raises its Great Wonder when Wonder victory is on', () => {
    const run = setup({ nation: 'egypt', difficulty: 'normal', seed: 5, kind: 'twinRivers', rules: { startAge: 3, wonderVictory: true }, objectives: false });
    const ps = run.world.player(0);
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth', 'knowledge'] as const) ps.resources[r] = 4000;
    run.step(240, () => own(run.world, 'wonder').length > 0);
    const wonders = own(run.world, 'wonder');
    expect(wonders).toHaveLength(1);
    expect(wonders[0]!.variant).toBe('great_pyramid');
  });

  it('England founds a second city at a good site, then trades between them', () => {
    const run = setup({ nation: 'england', difficulty: 'normal', seed: 7, rules: { startAge: 2 }, objectives: false });
    const world = run.world;
    const ps = world.player(0);
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 2000;
    run.step(600, () => world.squads.some((s) => s.owner === 0 && s.type.role === 'caravan'));
    const founded = ofKind(run.log, 'cityFounded').filter((e) => e.owner === 0);
    expect(founded.length).toBeGreaterThanOrEqual(1);
    const capital = world.getCity(ps.capital)!;
    const town = world.getCity(founded[0]!.city)!;
    expect(Math.hypot(town.x - capital.x, town.z - capital.z)).toBeGreaterThanOrEqual(CITY_MIN_SPACING);
    expect(own(world, 'market').length).toBeGreaterThanOrEqual(1);
    expect(world.squads.some((s) => s.owner === 0 && s.type.role === 'caravan')).toBe(true);
    expect(refusals(run).filter((r) => r !== 'Population cap reached. Build houses').length).toBeLessThanOrEqual(2);
  });
});

describe('AI economy: soak', () => {
  /** Books that must hold at any time. */
  function checkBooks(world: World): void {
    const ps = world.player(0);
    for (const r of RESOURCES) {
      expect(Number.isFinite(ps.resources[r])).toBe(true);
      expect(ps.resources[r]).toBeGreaterThanOrEqual(0);
    }
    expect(ps.pop).toBeLessThanOrEqual(ps.popCap);
    for (const b of world.buildings) if (b.owner === 0) expect(Number.isFinite(b.integrity)).toBe(true);
  }

  /** A match of `minutes` with the blackboard moved the way a military part would. */
  function soak(nation: NationId, difficulty: Difficulty, kind: MapKind, seed: number, minutes: number, rich: boolean): Run {
    const run = setup({ nation, difficulty, seed, kind, rules: { wonderVictory: true, relicVictory: true, startAge: rich ? 2 : 1 } });
    const ps = run.world.player(0);
    if (rich) for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 3000;
    run.board.wantLines = nation === 'japan' ? ['lightCav', 'spear', 'archers'] : ['spear', 'archers', 'shock'];
    run.board.wantUnits = [nation === 'japan' ? 'jp_taisho' : nation === 'egypt' ? 'eg_commander' : 'en_general'];
    for (let s = 0; s < minutes * 60; s += 10) {
      const t = s / 60;
      run.board.phase = t < 4 ? 'boom' : t < 10 ? 'build' : 'attack';
      run.board.militaryShare = t < 4 ? 0.15 : t < 10 ? 0.3 : 0.6;
      if (t >= (rich ? 0.5 : 8)) run.board.fortify = [ps.capital];
      run.step(10);
      checkBooks(run.world);
    }
    expect(refusals(run).filter((r) => r !== 'Population cap reached. Build houses').length).toBeLessThanOrEqual(minutes * 2);
    return run;
  }

  it('a rich Japan walls its capital and puts tower traps on it', () => {
    const run = soak('japan', 'expert', 'mountainPasses', 3, 6, true);
    expect(ofKind(run.log, 'fortifyPlaced').filter((e) => e.owner === 0)).toHaveLength(1);
    expect(run.world.traps.filter((t) => t.owner === 0).length).toBeGreaterThanOrEqual(1);
  });

  it.skipIf(!process.env.SOAK)(
    'plays 20 minutes for each nation without errors',
    () => {
      for (const [nation, difficulty, kind, seed] of [
        ['england', 'hard', 'goldenBasin', 7],
        ['egypt', 'normal', 'twinRivers', 5],
        ['japan', 'expert', 'mountainPasses', 3],
      ] as const) {
        const run = soak(nation, difficulty, kind, seed, 20, false);
        expect(run.world.player(0).age).toBeGreaterThanOrEqual(2);
        expect(run.thinkMs / run.ticks).toBeLessThan(process.env.PERF ? 0.2 : 1);
      }
    },
    600_000,
  );
});

describe('AI economy: wiring', () => {
  it('runs inside World.step for an AI slot, and stays quiet while a save replays', () => {
    const players: PlayerInfo[] = [
      { id: 0, name: 'AI', nation: 'egypt', color: 0x2f6fdb, isHuman: false, difficulty: 'hard' },
      { id: 1, name: 'Human', nation: 'japan', color: 0xd63a2f, isHuman: true },
      { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
    ];
    const map = generateMap(5, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'twinRivers', players: 2 });
    const world = new World(map, { players, seed: 5, rules: { ...DEFAULT_RULES, map: 'twinRivers', size: 'small' } });
    world.recorder = [];
    setupSkirmish(world);
    world.replaying = true;
    for (let i = 0; i < 200; i++) world.step();
    expect(world.recorder).toEqual([]);
    world.replaying = false;
    for (let i = 0; i < 1200; i++) world.step();
    const mine = (world.recorder ?? []).map((r) => r.cmd).filter((c) => 'player' in c && c.player === 0);
    expect(mine.some((c) => c.kind === 'autoFarms')).toBe(true);
    expect(mine.some((c) => c.kind === 'setRepeat')).toBe(true);
    // The human and the neutral side get no AI.
    expect((world.recorder ?? []).some((r) => 'player' in r.cmd && r.cmd.player !== 0)).toBe(false);
  });
});
