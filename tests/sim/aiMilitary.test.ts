// The AI's military (docs/TECH.md sections 25.1, 25.3, 25.5, 25.6), driven on its own (the slot has no
// difficulty, so World.step runs no AiPlayer for it; the test calls AiMilitary.think on the schedule):
// perception and scouting, the home army, the reaction to an attack on its town, raids by
// personality, the composition, targets, rate-limited messages, the command cap and determinism.

import { describe, expect, it } from 'vitest';
import { hash32, Rng } from '../../src/core/rng';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { DOCTRINES } from '../../src/data/armies';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { DEFAULT_RULES, MAP_SIDE, type GameRules } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type Difficulty, type PlayerInfo } from '../../src/data/players';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiMilitary, type KnownCity } from '../../src/sim/ai/military';
import { foeAtHome } from '../../src/sim/ai/military/defence';
import type { ThreatPoint } from '../../src/sim/ai/military/perception';
import { wantLines } from '../../src/sim/ai/military/composition';
import { targetScore, type ArmyView } from '../../src/sim/ai/military/strategist';
import { SCOUT_SHY } from '../../src/sim/ai/military/tuning';
import { flipCity } from '../../src/sim/capture/flip';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { placeBuilding } from '../../src/sim/economy/construction';
import { foundCity } from '../../src/sim/economy/growth';
import { econOf } from '../../src/sim/economy/state';
import { setupObjectives } from '../../src/sim/objectives';
import { generateMap } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import type { ArmyOrder, Command, SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap } from './helpers';

const AI = 1;
const HUMAN = 0;

interface Setup {
  world: World;
  mil: AiMilitary;
  period: number;
}

/** A human (player 0), an AI slot driven by hand (player 1) and the neutral side, both starts set up. */
function setup(map: MapData, nation: NationId, difficulty: Difficulty, seed = 5, rules: Partial<GameRules> = {}): Setup {
  const players: PlayerInfo[] = [
    { id: HUMAN, name: 'Human', nation: 'japan', color: 0x2f6fdb, isHuman: true },
    // No difficulty: World.step makes no AiPlayer for it; the test drives the military alone.
    { id: AI, name: 'AI', nation, color: 0xd63a2f, isHuman: false },
    { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
  ];
  const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, ...rules } });
  setupSkirmishPlayer(world, HUMAN);
  setupSkirmishPlayer(world, AI);
  world.recorder = [];
  const def = DIFFICULTY[difficulty];
  const mil = new AiMilitary(world, AI, PERSONALITY[nation], def, new Rng(hash32(seed)), newBlackboard());
  return { world, mil, period: def.think };
}

const smallMap = (seed: number): MapData => generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'goldenBasin', players: 2 });

/** Step the world for `seconds`, thinking on the difficulty's schedule; `each` runs after every tick. */
function run(s: Setup, seconds: number, each?: () => void): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    s.world.step();
    if (s.world.tick % Math.round(s.period / SIM_DT) === 0) s.mil.think(s.period);
    each?.();
  }
}

/** Spawn squads of the AI near its capital, in a row. */
function spawnAi(s: Setup, types: readonly string[], out = 18): number[] {
  const cap = s.world.getCity(s.world.player(AI).capital)!;
  const nav = s.world.map.nav;
  const ids: number[] = [];
  types.forEach((t, i) => {
    const p = nav.nearestWalkable({ x: cap.x + out + (i % 4) * 9, z: cap.z + out + Math.floor(i / 4) * 9 }, 40)!;
    ids.push(s.world.spawnSquad(AI, t, p, 0).id);
  });
  return ids;
}

/** Applied commands of the AI. */
function aiCommands(world: World): { tick: number; cmd: Command }[] {
  return world.recorder!.filter((r) => ('player' in r.cmd ? r.cmd.player === AI : r.cmd.squadIds.some((id) => world.getSquad(id)?.owner === AI)));
}

const ordersOf = (world: World, kind: ArmyOrder['kind']): { tick: number; order: ArmyOrder }[] =>
  aiCommands(world)
    .filter((r) => r.cmd.kind === 'armyOrder' && r.cmd.order.kind === kind)
    .map((r) => ({ tick: r.tick, order: (r.cmd as Extract<Command, { kind: 'armyOrder' }>).order }));

function exploredCells(world: World, player: number): number {
  const g = world.vision.exploredGrid(player)!;
  let n = 0;
  for (let i = 0; i < g.length; i++) if (g[i] !== 0) n++;
  return n;
}

describe('AI military: scouting and the home army', () => {
  it('scouts the map toward the enemy and gathers its squads into a home army', () => {
    const s = setup(smallMap(7), 'england', 'hard');
    const ids = spawnAi(s, ['en_briton_spear', 'en_briton_spear', 'en_briton_warband', 'en_briton_slinger']);
    const cap = s.world.getCity(s.world.player(AI).capital)!;
    const scout = s.world.squads.find((q) => q.owner === AI && q.type.role === 'scout')!;
    run(s, 2);
    const explored0 = exploredCells(s.world, AI);
    let far = 0;
    run(s, 150, () => {
      far = Math.max(far, Math.hypot(scout.anchor.x - cap.x, scout.anchor.z - cap.z));
    });
    // The scout rode far out (toward the other side of the map) and the explored ground grew.
    expect(far).toBeGreaterThan(200);
    expect(exploredCells(s.world, AI)).toBeGreaterThan(explored0 * 3);
    // The enemy capital is known by now.
    const enemyCap = s.world.player(HUMAN).capital;
    expect(s.mil.seen.city(enemyCap)).toBeDefined();
    expect(s.mil.board.target).toBe(enemyCap);
    // The squads are one army that holds the rally point and takes reinforcements.
    const home = s.world.getArmy(s.mil.armies.home.id)!;
    expect(home).toBeDefined();
    expect([...home.squads].sort()).toEqual([...ids].sort());
    expect(home.reinforce).toBe(true);
    expect(home.doctrine).toBe(PERSONALITY.england.doctrine);
    expect(home.order.kind).toBe('holdArea');
    const o = home.order as Extract<ArmyOrder, { kind: 'holdArea' }>;
    expect(Math.hypot(o.x - cap.x, o.z - cap.z)).toBeLessThan(60);
    // Boom phase early on: a small military share, lines to train.
    expect(s.mil.board.phase).toBe('boom');
    expect(s.mil.board.wantLines.length).toBeGreaterThan(0);
  });

  it('gives up a spot its scout cannot get to, and goes on exploring', () => {
    const s = setup(smallMap(7), 'england', 'hard');
    const scout = s.world.squads.find((q) => q.owner === AI && q.type.role === 'scout')!;
    const goals = new Set<string>();
    // Every ride ends at once, as when no way there is found.
    run(s, 30, () => {
      const o = scout.order;
      if (o.kind === 'move') goals.add(`${Math.round(o.target.x)},${Math.round(o.target.z)}`);
      scout.order = { kind: 'hold' };
    });
    expect(goals.size).toBeGreaterThan(5);
  });

  it('keeps within its share of the difficulty command cap', () => {
    const s = setup(smallMap(9), 'japan', 'easy');
    spawnAi(s, ['jp_hoko_spear', 'jp_bronze_sword']);
    run(s, 240);
    // Apply the last think's commands; the human gives none, so every recorded command is the AI's.
    s.world.step();
    const n = s.world.recorder!.length;
    // Easy: 30 a minute in all; the military takes at most 60 percent of it, plus a small burst.
    expect(n).toBeLessThanOrEqual(DIFFICULTY.easy.commandsPerMinute * 0.6 * 4 + 6);
    expect(n).toBe(s.mil.budget.issued);
    // Its scout is still alive: it keeps out of the enemy Town Hall's reach.
    expect(s.world.squads.some((q) => q.owner === AI && q.type.role === 'scout')).toBe(true);
  });

  it('watches a known enemy city from outside its reach once nothing is left to explore', () => {
    const s = setup(smallMap(7), 'japan', 'normal');
    s.world.vision.revealAll = true;
    const scout = s.world.squads.find((q) => q.owner === AI && q.type.role === 'scout')!;
    run(s, 6);
    const hall = s.world.getBuilding(s.world.getCity(s.world.player(HUMAN).capital)!.townHall)!;
    const moves = aiCommands(s.world).filter((r) => r.cmd.kind === 'move' && r.cmd.squadIds.includes(scout.id));
    expect(moves.length).toBeGreaterThan(0);
    const to = (moves[moves.length - 1]!.cmd as Extract<Command, { kind: 'move' }>).target;
    const d = Math.hypot(to.x - hall.x, to.z - hall.z);
    // Beyond the reach it keeps from halls and towers, close enough to see what leaves the city.
    expect(d).toBeGreaterThan(SCOUT_SHY - 15);
    expect(d).toBeLessThan(SCOUT_SHY + 50);
    // A post is kept a while: no new orders every think.
    const n = moves.length;
    run(s, 20);
    expect(aiCommands(s.world).filter((r) => r.cmd.kind === 'move' && r.cmd.squadIds.includes(scout.id)).length).toBeLessThanOrEqual(n + 1);
  });

  it('follows its Chain Conquest down the list, and settles in a city it took before going on', () => {
    const map = generateMap(23, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'twinRivers', players: 2 });
    const start = (order: (cs: number, cap: number) => ArmyOrder): { s: Setup; army: number; cs: number; cap: number } => {
      const s = setup(map, 'england', 'hard', 23);
      setupObjectives(s.world);
      s.world.vision.revealAll = true;
      const cs = s.world.cities.find((c) => s.world.players[c.owner]?.neutral === true)!;
      expect(cs).toBeDefined();
      const cap = s.world.player(HUMAN).capital;
      const ids = spawnAi(s, ['en_general', 'en_briton_spear', 'en_briton_warband', 'en_briton_spear']);
      s.world.issue({ kind: 'createArmy', player: AI, squadIds: ids });
      s.world.step();
      const army = s.world.armies.find((a) => a.owner === AI)!;
      s.world.issue({ kind: 'armyOrder', player: AI, army: army.id, order: order(cs.id, cap) });
      run(s, 3);
      expect(s.mil.armies.wave.id).toBe(army.id);
      expect(s.mil.armies.waveTarget).toBe(cs.id);
      return { s, army: army.id, cs: cs.id, cap };
    };
    /** The city falls to the AI, its defenders gone (as after a real conquest). */
    const take = (s: Setup, id: number): void => {
      const city = s.world.getCity(id)!;
      for (const sq of s.world.squads) {
        if (sq.owner !== city.owner || Math.hypot(sq.anchor.x - city.x, sq.anchor.z - city.z) > city.radius + 40) continue;
        for (const so of sq.soldiers) so.alive = false;
        sq.destroyed = true;
      }
      flipCity(s.world, city, AI);
    };
    // A chain: once its first city is taken, the wave's target is the next one on the list.
    const chain = start((cs, cap) => ({ kind: 'chainConquest', cities: [cs, cap] }));
    take(chain.s, chain.cs);
    run(chain.s, 3);
    expect(chain.s.mil.armies.waveTarget).toBe(chain.cap);
    expect(chain.s.mil.armies.wave.id).toBe(chain.army);
    expect(chain.s.world.getArmy(chain.army)!.order.kind).toBe('chainConquest');
    // One city: the wave stays a while (its garrison, healing), then goes on or comes home.
    const one = start((cs) => ({ kind: 'conquer', city: cs }));
    take(one.s, one.cs);
    run(one.s, 8);
    expect(one.s.world.getArmy(one.army)!.order.kind).toBe('conquer');
    run(one.s, 20);
    // On to the next city (the capital), or home: never back at the one it holds.
    const next = one.s.world.getArmy(one.army)?.order;
    expect(next?.kind === 'conquer' ? next.city : -1).not.toBe(one.cs);
  });

  it('keeps the jobs of the armies it finds after a load (a wave out on Conquer City goes on)', () => {
    const s = setup(flatMap(480), 'england', 'hard');
    const wave = spawnAi(s, ['en_general', 'en_briton_spear', 'en_briton_warband', 'en_briton_spear']);
    const guard = spawnAi(s, ['en_briton_slinger', 'en_briton_spear'], -30);
    const enemy = s.world.player(HUMAN).capital;
    s.world.issue({ kind: 'createArmy', player: AI, squadIds: wave });
    s.world.issue({ kind: 'createArmy', player: AI, squadIds: guard });
    s.world.step();
    const [a, b] = s.world.armies.filter((x) => x.owner === AI);
    s.world.issue({ kind: 'armyOrder', player: AI, army: a!.id, order: { kind: 'conquer', city: enemy } });
    s.world.issue({ kind: 'armyOrder', player: AI, army: b!.id, order: { kind: 'holdArea', x: 360, z: 120, r: 30 } });
    for (let i = 0; i < 40; i++) s.world.step();
    expect(a!.order.kind).toBe('conquer');
    // A fresh AI (as after a load) takes over: the conquest is its wave, the other army its home army.
    const def = DIFFICULTY.hard;
    const fresh = new AiMilitary(s.world, AI, PERSONALITY.england, def, new Rng(hash32(99)), newBlackboard());
    const ticks = Math.round(def.think / SIM_DT);
    for (let i = 0; i < 20 * ticks; i++) {
      s.world.step();
      if (s.world.tick % ticks === 0) fresh.think(def.think);
    }
    expect(fresh.armies.wave.id).toBe(a!.id);
    expect(fresh.armies.waveTarget).toBe(enemy);
    expect(fresh.armies.home.id).toBe(b!.id);
    expect(s.world.getArmy(a!.id)!.order.kind).toBe('conquer');
    expect(fresh.board.phase).toBe('attack');
  });

  it('sends newly trained guns after a healthy siege and keeps the home guard in place', () => {
    const s = setup(flatMap(480), 'england', 'hard');
    const w = s.world;
    w.vision.revealAll = true;
    const target = w.getCity(w.player(HUMAN).capital)!;
    const wave = ['en_general', 'en_briton_spear', 'en_briton_warband', 'en_briton_spear']
      .map((type, i) => w.spawnSquad(AI, type, { x: 234 + i * 8, z: 246 }, 0).id);
    const guard = spawnAi(s, ['en_briton_slinger', 'en_briton_spear'], -28);
    w.issue({ kind: 'createArmy', player: AI, squadIds: wave });
    w.issue({ kind: 'createArmy', player: AI, squadIds: guard });
    w.step();
    const assault = w.getSquad(wave[0]!)!.army;
    const home = w.getSquad(guard[0]!)!.army;
    w.issue({ kind: 'armyOrder', player: AI, army: assault, order: { kind: 'siege', city: target.id } });
    run(s, 5);
    // No strong walls to starve out: the siege it was given turns into an assault at once.
    expect(s.mil.armies.wave.id).toBe(assault);
    expect(w.getArmy(assault)!.order.kind).toBe('conquer');
    const guns = spawnAi(s, ['en_bombard', 'en_saker'], -10);
    const distance = (id: number): number => {
      const at = w.getSquad(id)!.anchor;
      return Math.hypot(at.x - target.x, at.z - target.z);
    };
    const start = guns.map(distance);
    run(s, 12);
    // Two more guns finish while the first pair is still travelling. The train
    // only needs a third. The last gun remains available for the next wave.
    const more = spawnAi(s, ['en_bombard', 'en_saker'], -35);
    run(s, 23);
    expect(w.getSquad(more[0]!)!.army).toBe(assault);
    expect(w.getSquad(more[1]!)!.army).toBe(home);
    for (const id of guard) expect(w.getSquad(id)!.army).toBe(home);
    for (const [i, id] of guns.entries()) {
      expect(w.getSquad(id)!.army).toBe(assault);
      expect(distance(id)).toBeLessThan(start[i]! - 10);
    }
    expect(w.getArmy(assault)!.order.kind).toBe('conquer');
    expect(ordersOf(w, 'conquer')).toHaveLength(1);
  });

  it('presses on after losses with no enemy near, and calls a wave home once, when only a remnant is left', () => {
    const s = setup(flatMap(480), 'england', 'hard');
    const wave = spawnAi(s, ['en_general', 'en_briton_spear', 'en_briton_warband', 'en_briton_spear']);
    s.world.issue({ kind: 'createArmy', player: AI, squadIds: wave });
    s.world.step();
    const a = s.world.armies.find((x) => x.owner === AI)!;
    s.world.issue({ kind: 'armyOrder', player: AI, army: a.id, order: { kind: 'conquer', city: s.world.player(HUMAN).capital } });
    run(s, 4);
    expect(s.mil.armies.wave.id).toBe(a.id);
    expect(a.order.kind).toBe('conquer');
    const cs = combatStateOf(s.world);
    const lose = (share: number): void => {
      let alive = 0;
      const men = s.world.squads.filter((q) => wave.includes(q.id) && !q.destroyed && q.type.special !== 'general');
      for (const q of men) for (const so of q.soldiers) if (so.alive) alive++;
      let left = alive - Math.floor((a.strength0 - 1) * (1 - share));
      for (const q of men) for (const so of q.soldiers) if (so.alive && left-- > 0) killSoldier(s.world, cs, so, q, null, 'arrow', 0, 0, 0);
    };
    // Past the doctrine's fall-back share, but nobody stands in its way: it goes on (round 17).
    lose(DOCTRINES[a.doctrine].fallBackAt + 0.05);
    run(s, 6);
    expect(a.order.kind).toBe('conquer');
    expect(ordersOf(s.world, 'retreat')).toHaveLength(0);
    lose(0.95);
    run(s, 6);
    expect(ordersOf(s.world, 'retreat').length).toBeGreaterThanOrEqual(1);
    // Falling back, or already home and merged into the home army.
    expect(s.mil.armies.wave.returning || s.mil.armies.wave.id !== a.id).toBe(true);
    expect(s.mil.armies.strat.regroupUntil).toBeGreaterThan(s.world.time);
  });

  it('is deterministic', () => {
    const once = (): string => {
      const s = setup(smallMap(11), 'egypt', 'normal');
      spawnAi(s, ['eg_menfat_spear', 'eg_khopesh', 'eg_nubian_bow']);
      run(s, 100);
      const pos = s.world.squads.map((q) => `${q.id}:${q.anchor.x.toFixed(4)},${q.anchor.z.toFixed(4)}`).join('|');
      return JSON.stringify(s.world.recorder) + pos + JSON.stringify(s.mil.board);
    };
    expect(once()).toBe(once());
  });
});

describe('AI military: defence', () => {
  for (const difficulty of ['normal', 'hard'] as const) {
    it(`answers an attack on its town with Defend City after the reaction delay (${difficulty})`, () => {
      const s = setup(flatMap(480), 'england', difficulty);
      spawnAi(s, ['en_briton_spear', 'en_briton_warband', 'en_briton_spear']);
      run(s, 10);
      const homeId = s.mil.armies.home.id;
      expect(homeId).toBeGreaterThanOrEqual(0);
      const cap = s.world.getCity(s.world.player(AI).capital)!;
      const hall = s.world.getBuilding(cap.townHall)!;
      // Enemy spearmen come into its territory and go for the Town Hall.
      const spawnAt = s.world.time;
      const enemy: number[] = [];
      for (let i = 0; i < 3; i++) enemy.push(s.world.spawnSquad(HUMAN, 'jp_hoko_spear', { x: cap.x - 40 + i * 10, z: cap.z - 45 }, 0).id);
      s.world.issue({ kind: 'attackBuilding', squadIds: enemy, target: hall.id });
      // Stop at the answer: faster defenders can win and end the incident within 45 s.
      for (let i = 0; i < 90 && ordersOf(s.world, 'defendCity').length === 0; i++) run(s, 0.5);
      const defend = ordersOf(s.world, 'defendCity');
      expect(defend.length).toBeGreaterThan(0);
      const first = defend[0]!;
      expect(first.order).toEqual({ kind: 'defendCity', city: cap.id });
      const at = first.tick * SIM_DT;
      const incident = s.mil.strat.incidentAt;
      const reaction = DIFFICULTY[difficulty].reaction;
      // The incident began once the enemy was seen in its land; the answer waited the reaction delay.
      expect(incident).toBeGreaterThanOrEqual(spawnAt - 1e-6);
      expect(incident).toBeLessThan(spawnAt + 2);
      expect(at).toBeGreaterThanOrEqual(incident + reaction - 1e-6);
      expect(at).toBeLessThanOrEqual(incident + reaction + 4 * DIFFICULTY[difficulty].think + 0.2);
      expect(s.mil.board.phase).toBe('defend');
      expect(s.mil.board.threat).not.toBeNull();
      expect(s.mil.board.fortify[0]).toBe(cap.id);
      expect(s.mil.armies.defendOrders).toBeGreaterThan(0);
    });
  }

  it('calls its wave back when its town is attacked and no army is at home', () => {
    const s = setup(flatMap(480), 'england', 'normal');
    const wave = spawnAi(s, ['en_general', 'en_briton_spear', 'en_briton_warband', 'en_briton_spear']);
    s.world.issue({ kind: 'createArmy', player: AI, squadIds: wave });
    s.world.step();
    const army = s.world.armies.find((a) => a.owner === AI)!;
    s.world.issue({ kind: 'armyOrder', player: AI, army: army.id, order: { kind: 'conquer', city: s.world.player(HUMAN).capital } });
    run(s, 5);
    // Every squad is out on the wave: nobody stays home.
    expect(s.mil.armies.wave.id).toBe(army.id);
    expect(s.mil.armies.home.id).toBe(-1);
    const cap = s.world.getCity(s.world.player(AI).capital)!;
    const enemy: number[] = [];
    for (let i = 0; i < 3; i++) enemy.push(s.world.spawnSquad(HUMAN, 'jp_hoko_spear', { x: cap.x - 40 + i * 10, z: cap.z - 45 }, 0).id);
    s.world.issue({ kind: 'attackBuilding', squadIds: enemy, target: cap.townHall });
    run(s, 30);
    const recall = ordersOf(s.world, 'defendCity');
    expect(recall.length).toBeGreaterThan(0);
    expect(recall[0]!.order).toEqual({ kind: 'defendCity', city: cap.id });
    expect(s.world.getArmy(army.id)!.order.kind).toBe('defendCity');
    expect(s.mil.armies.recalled).toBe(true);
  });

  it('goes back to its rally point when the land is quiet again', () => {
    const s = setup(flatMap(480), 'japan', 'hard');
    spawnAi(s, ['jp_hoko_spear', 'jp_bronze_sword', 'jp_hoko_spear', 'jp_bronze_sword']);
    run(s, 8);
    const cap = s.world.getCity(s.world.player(AI).capital)!;
    const intruder = s.world.spawnSquad(HUMAN, 'jp_hoko_spear', { x: cap.x - 30, z: cap.z - 40 }, 0);
    s.world.issue({ kind: 'attackBuilding', squadIds: [intruder.id], target: cap.townHall });
    run(s, 20);
    expect(s.mil.board.phase).toBe('defend');
    // The intruder is gone (killed or left): quiet land.
    for (const so of intruder.soldiers) so.alive = false;
    intruder.destroyed = true;
    run(s, 40);
    expect(s.mil.board.phase).not.toBe('defend');
    const home = s.world.getArmy(s.mil.armies.home.id)!;
    expect(home.order.kind).toBe('holdArea');
  });

  /** Enemy squads standing at (dx, dz) from the AI's capital, holding their fire and their ground. */
  const camp = (s: Setup, n: number, dx: number, dz: number): void => {
    const cap = s.world.getCity(s.world.player(AI).capital)!;
    for (let i = 0; i < n; i++) s.world.spawnSquad(HUMAN, 'jp_hoko_spear', { x: cap.x + dx + i * 10, z: cap.z + dz }, 0).stance = 'standGround';
  };

  it('goes out to an enemy army that keeps standing by its town once it is clearly stronger', () => {
    const s = setup(flatMap(480), 'england', 'hard');
    s.world.vision.revealAll = true;
    spawnAi(s, Array.from({ length: 9 }, () => 'en_briton_spear'));
    run(s, 4);
    camp(s, 3, 90, 90);
    run(s, 45);
    expect(ordersOf(s.world, 'attackRegion').length).toBeGreaterThan(0);
  });

  it('stays on the walls when the army outside is the stronger one', () => {
    const s = setup(flatMap(480), 'england', 'hard');
    s.world.vision.revealAll = true;
    spawnAi(s, ['en_briton_spear', 'en_briton_spear', 'en_briton_spear']);
    run(s, 4);
    camp(s, 6, 90, 90);
    run(s, 45);
    expect(ordersOf(s.world, 'attackRegion')).toHaveLength(0);
  });

  it('starts no attack while an enemy army stands by one of its cities', () => {
    const s = setup(flatMap(480), 'england', 'hard');
    s.world.vision.revealAll = true;
    camp(s, 3, 90, 90);
    run(s, 2);
    expect(foeAtHome(s.mil.armies, 30)).toBe(true);
    // The same men at home in their own land threaten nobody.
    const t = setup(flatMap(480), 'england', 'hard');
    t.world.vision.revealAll = true;
    run(t, 2);
    expect(foeAtHome(t.mil.armies, 30)).toBe(false);
  });

  it.each([[0, true], [14, false]])('weighs a city before it leaves: %i squads known in it, it goes: %s', (guards, goes) => {
    const s = setup(flatMap(480), 'england', 'hard');
    // Past the minutes in which a capital is left alone.
    s.world.tick = Math.round(520 / SIM_DT);
    s.world.time = 520;
    s.world.vision.revealAll = true;
    spawnAi(s, ['en_general', ...Array.from({ length: 9 }, () => 'en_briton_spear')]);
    const cap = s.world.getCity(s.world.player(HUMAN).capital)!;
    for (let i = 0; i < guards; i++) {
      s.world.spawnSquad(HUMAN, 'jp_hoko_spear', { x: cap.x - 30 + (i % 7) * 10, z: cap.z + 20 + Math.floor(i / 7) * 10 }, 0).stance = 'standGround';
    }
    // Room to grow: an army at the population limit goes whatever the odds.
    run(s, 40, () => (s.world.player(AI).popCap = 400));
    // It is not held back by its early quiet phase, only by the odds.
    expect(s.mil.board.phase).toBe(goes ? 'attack' : 'build');
    expect(s.mil.armies.wave.id >= 0).toBe(goes);
  });

  it('goes for a wonder that is about to win the match, first by choice and at the last call with everybody', () => {
    const s = setup(flatMap(480), 'england', 'hard', 5, { wonderVictory: true });
    const w = s.world;
    w.tick = Math.round(520 / SIM_DT);
    w.time = 520;
    w.vision.revealAll = true;
    const cap = w.getCity(w.player(HUMAN).capital)!;
    const home = w.getCity(w.player(AI).capital)!;
    // A second, open town of the human much nearer to the AI: the better target by itself.
    const hall = placeBuilding(w, HUMAN, 'town_hall', (cap.x + 2 * home.x) / 3, (cap.z + 2 * home.z) / 3, 0, -1, true);
    foundCity(w, econOf(w), hall, false);
    spawnAi(s, ['en_general', ...Array.from({ length: 5 }, () => 'en_briton_spear')]);
    for (let i = 0; i < 14; i++) w.spawnSquad(HUMAN, 'jp_hoko_spear', { x: cap.x - 30 + (i % 7) * 10, z: cap.z + 20 + Math.floor(i / 7) * 10 }, 0).stance = 'standGround';
    const roomy = (): number => (w.player(AI).popCap = 400);
    run(s, 4, roomy);
    expect(s.mil.board.target).toBe(hall.city);

    placeBuilding(w, HUMAN, 'wonder', cap.x + 50, cap.z, 0, cap.id, true, 'white_heron');
    run(s, 4, roomy);
    expect(w.countdowns).toHaveLength(1);
    expect(s.mil.board.target).toBe(cap.id);
    // Fourteen squads guard it and there is time: it does not run into them.
    expect(s.mil.armies.wave.id).toBe(-1);

    w.countdowns[0]!.endsAt = w.time + 200;
    run(s, 6, roomy);
    const wave = w.getArmy(s.mil.armies.wave.id)!;
    expect(s.mil.armies.waveTarget).toBe(cap.id);
    expect(w.squads.filter((q) => q.owner === AI && !q.destroyed && q.type.role === 'military' && q.army !== wave.id)).toEqual([]);
  });

  it('does not turn its attack round for a small raid on its capital', () => {
    const s = setup(flatMap(480), 'england', 'normal');
    const wave = spawnAi(s, ['en_general', ...Array.from({ length: 6 }, () => 'en_briton_spear')]);
    s.world.issue({ kind: 'createArmy', player: AI, squadIds: wave });
    s.world.step();
    const army = s.world.armies.find((a) => a.owner === AI)!;
    s.world.issue({ kind: 'armyOrder', player: AI, army: army.id, order: { kind: 'conquer', city: s.world.player(HUMAN).capital } });
    run(s, 5);
    const cap = s.world.getCity(s.world.player(AI).capital)!;
    const raider = s.world.spawnSquad(HUMAN, 'jp_hoko_spear', { x: cap.x - 40, z: cap.z - 45 }, 0);
    s.world.issue({ kind: 'attackBuilding', squadIds: [raider.id], target: cap.townHall });
    run(s, 30);
    expect(s.mil.armies.recalled).toBe(false);
    expect(s.world.getArmy(army.id)!.order.kind).toBe('conquer');
  });

  it('sends a general after an attack that left without one', () => {
    const s = setup(flatMap(480), 'england', 'hard');
    const w = s.world;
    const wave = ['en_briton_spear', 'en_briton_warband', 'en_briton_spear'].map((t, i) => w.spawnSquad(AI, t, { x: 234 + i * 8, z: 246 }, 0).id);
    const guard = spawnAi(s, ['en_briton_slinger', 'en_briton_spear'], -28);
    w.issue({ kind: 'createArmy', player: AI, squadIds: wave });
    w.issue({ kind: 'createArmy', player: AI, squadIds: guard });
    w.step();
    const out = w.getSquad(wave[0]!)!.army;
    w.issue({ kind: 'armyOrder', player: AI, army: out, order: { kind: 'attackRegion', x: 60, z: 60, r: 60 } });
    run(s, 4);
    expect(s.mil.armies.wave.id).toBe(out);
    s.mil.armies.waveTarget = w.player(HUMAN).capital;
    const [general] = spawnAi(s, ['en_general'], -10);
    run(s, 8);
    expect(w.getSquad(general!)!.army).toBe(out);
  });

  it('stays with the town it defends when a second one is hit no harder', () => {
    const s = setup(flatMap(480), 'england', 'hard');
    run(s, 2);
    const point = (city: number, strength: number): ThreatPoint => ({ x: city * 200, z: 0, first: 0, strength, city, region: -1, road: false });
    const strat = s.mil.strat as unknown as { updateThreat(time: number): void; threat: ThreatPoint };
    const threats = s.mil.seen.threats;
    const answer = (...list: ThreatPoint[]): number => {
      threats.length = 0;
      threats.push(...list);
      strat.updateThreat(1);
      return strat.threat.city;
    };
    expect(answer(point(901, 40), point(902, 30))).toBe(901);
    expect(answer(point(901, 40), point(902, 50))).toBe(901);
    expect(answer(point(901, 40), point(902, 70))).toBe(902);
    expect(answer(point(902, 40), point(s.world.player(AI).capital, 10))).toBe(s.world.player(AI).capital);
    expect(answer(point(901, 40))).toBe(901);
  });
});

describe('AI military: raids by personality', () => {
  const raidOrders = (nation: NationId): number => {
    const s = setup(smallMap(13), nation, 'normal', 13, { startAge: 2 });
    const ps = s.world.player(AI);
    const rider = ps.lineUnit.lightCav!;
    spawnAi(s, [rider, rider, rider, ps.lineUnit.spear!, ps.lineUnit.shock!]);
    // Let the AI see the whole map: the enemy capital is known from the start.
    s.world.vision.revealAll = true;
    run(s, 90);
    return ordersOf(s.world, 'raid').length;
  };

  it('Japan (raider) sends riders to raid an enemy region on its own', () => {
    expect(raidOrders('japan')).toBeGreaterThan(0);
  });

  it('England (trader) raids only beside a wave', () => {
    expect(raidOrders('england')).toBe(0);
  });
});

describe('AI military: composition and targets', () => {
  it('prioritizes cavalry against unsupported gun lines, then responds to a pike screen', () => {
    const s = setup(flatMap(480), 'england', 'normal');
    const ps = s.world.player(AI);
    ps.age = 4;
    ps.lineUnit.heavyCav = 'en_knight';
    ps.lineUnit.gunpowder = 'en_musketeer';
    s.mil.seen.lines.gunpowder = 48;
    wantLines(s.mil, false, false);
    expect(s.mil.board.wantLines[0]).toBe('heavyCav');
    s.mil.seen.lines.spear = 48;
    wantLines(s.mil, false, false);
    expect(s.mil.board.wantLines[0]).toBe('gunpowder');
  });

  it('trains more spears when it has seen enemy cavalry', () => {
    const wanted = (cavalry: boolean): string => {
      const s = setup(flatMap(480), 'england', 'normal');
      s.world.vision.revealAll = true;
      if (cavalry) {
        const cap = s.world.getCity(s.world.player(HUMAN).capital)!;
        for (let i = 0; i < 4; i++) s.world.spawnSquad(HUMAN, 'jp_mounted_samurai', { x: cap.x + 20 + i * 12, z: cap.z + 25 }, 0);
      }
      run(s, 3);
      return s.mil.board.wantLines[0]!;
    };
    expect(wanted(false)).not.toBe('spear');
    expect(wanted(true)).toBe('spear');
  });

  it('prefers a weak outlying city to a capital until it has siege that can breach the hall', () => {
    const city = (over: Partial<KnownCity>): KnownCity => ({
      id: 1,
      owner: 0,
      name: 'X',
      neutral: false,
      capital: false,
      x: 300,
      z: 300,
      region: 0,
      pieces: 0,
      towers: 0,
      gates: 0,
      wallHp: 0,
      wallR: 0,
      hallShare: 1,
      defence: 0,
      reach: 1,
      reachAt: 0,
      reachOut: 30,
      live: true,
      ...over,
    });
    const capital = city({ capital: true, x: 250, z: 250 });
    const outlying = city({ x: 320, z: 320, defence: 10 });
    expect(targetScore(outlying, 0, 0, false)).toBeLessThan(targetScore(capital, 0, 0, false));
    // Strong walls and towers make a city a worse target.
    expect(targetScore(city({ towers: 4, pieces: 20 }), 0, 0, false)).toBeGreaterThan(targetScore(city({}), 0, 0, false));
    // A city-state on its side of the map is a fair target; one beyond is a side goal.
    expect(targetScore(city({ neutral: true }), 0, 0, false, true)).toBeLessThan(targetScore(city({ neutral: true }), 0, 0, false, false));
  });

  it('lists each wanted extra unit as many times as it wants of it in all', () => {
    const s = setup(smallMap(19), 'egypt', 'hard', 19, { startAge: 3 });
    const view: ArmyView = { waveActive: true, waveTarget: -1, homeSoldiers: 0, homeStrength: 0, waveSize: () => 70 };
    s.world.step();
    s.mil.forces.update();
    s.mil.seen.update();
    s.mil.strat.update(view);
    const count = (id: string): number => s.mil.board.wantUnits.filter((u) => u === id).length;
    // A wave is out in the Medieval age: a general for home and one for the wave, and 2 supply wagons.
    expect(s.mil.board.phase).toBe('attack');
    expect(count(s.mil.forces.ids.general)).toBe(2);
    expect(count(s.mil.forces.ids.supply)).toBe(2);
  });

  it('asks for no general in the Ancient age and one in the Classical age (play-test round 11)', () => {
    const view: ArmyView = { waveActive: true, waveTarget: -1, homeSoldiers: 0, homeStrength: 0, waveSize: () => 70 };
    const wants = (startAge: number): number => {
      const s = setup(smallMap(19), 'egypt', 'hard', 19, { startAge });
      const ps = s.world.player(AI);
      for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 3000;
      s.world.step();
      s.mil.forces.update();
      s.mil.seen.update();
      s.mil.strat.update(view);
      expect(s.mil.board.phase).toBe('attack');
      return s.mil.board.wantUnits.filter((u) => u === s.mil.forces.ids.general).length;
    };
    expect(wants(1)).toBe(0);
    expect(wants(2)).toBe(1);
  });

  it('asks for a general and supply wagons once it builds up', () => {
    const s = setup(smallMap(17), 'egypt', 'expert', 17, { startAge: 3 });
    const ps = s.world.player(AI);
    spawnAi(s, [ps.lineUnit.spear!, ps.lineUnit.shock!, ps.lineUnit.archers!, ps.lineUnit.spear!, ps.lineUnit.shock!, ps.lineUnit.archers!]);
    s.world.vision.revealAll = true;
    // Past the boom.
    run(s, DIFFICULTY.expert.firstAttack * 0.4);
    expect(s.mil.board.phase).not.toBe('boom');
    expect(s.mil.board.wantUnits).toContain('eg_commander');
  });
});

describe('AI military: messages', () => {
  it('sends at most one message a minute, the most important waiting one first', () => {
    const s = setup(flatMap(480), 'egypt', 'normal');
    const said: { at: number; text: string }[] = [];
    let seq = s.world.events.lastSeq;
    const collect = (): void => {
      seq = s.world.events.forEachSince(seq, (e: SimEvent) => {
        if (e.kind === 'aiMessage' && e.owner === AI) said.push({ at: s.world.time, text: e.text });
      });
    };
    const push = (e: Parameters<World['events']['push']>[0]): void => s.world.events.push(e, s.world.tick);
    run(s, 1, collect);
    // The human ages up: a taunt now.
    push({ kind: 'ageUp', owner: HUMAN, age: 2, x: 0, z: 0 });
    run(s, 4, collect);
    expect(said).toHaveLength(1);
    // Again 15 s later: it would come too soon and is dropped after waiting.
    run(s, 15, collect);
    push({ kind: 'ageUp', owner: HUMAN, age: 3, x: 0, z: 0 });
    // A wonder countdown of the human 25 s later: it waits for the gap and is said then.
    run(s, 25, collect);
    push({ kind: 'countdown', countdown: 'wonder', player: HUMAN, endsAt: 1000, on: true });
    run(s, 60, collect);
    expect(said).toHaveLength(2);
    expect(said[1]!.at - said[0]!.at).toBeGreaterThanOrEqual(60 - 1e-6);
    expect(said[1]!.at - said[0]!.at).toBeLessThan(62);
    // Egypt's voice, about the wonder.
    expect(said[1]!.text.toLowerCase()).toContain('wonder');
    for (const m of said) expect(m.text).not.toMatch(/[\u2013\u2014]/);
  });

  it('says goodbye on its defeat', () => {
    const s = setup(flatMap(480), 'japan', 'normal');
    run(s, 2);
    s.world.events.push({ kind: 'playerDefeated', player: AI, by: HUMAN }, s.world.tick);
    let text = '';
    let seq = 0;
    run(s, 3, () => {
      seq = s.world.events.forEachSince(seq, (e) => {
        if (e.kind === 'aiMessage' && e.owner === AI) text = e.text;
      });
    });
    expect(text.length).toBeGreaterThan(0);
  });
});
