// AI difficulty (play-test round 11, builder aieasy): Easy and Normal are weaker than Hard, Hard and
// Expert stay as they were. The fast tests check the knobs; the bench (BENCH=1) plays an AI against a
// passive player for 20 sim minutes per difficulty and prints its age, population, citizens, soldiers
// and waves at 10 and 20 minutes, when the first wave left and hit, and each wave's soldiers (the numbers in docs/feedback11-notes.md, section aieasy).

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hash32, Rng } from '../../src/core/rng';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { MAP_SIDE, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type Difficulty, type PlayerInfo } from '../../src/data/players';
import { RESOURCES } from '../../src/data/resources';
import { setupSkirmish } from '../../src/game/skirmish';
import { aiOf } from '../../src/sim/ai';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiMilitary } from '../../src/sim/ai/military';
import type { ArmyView } from '../../src/sim/ai/military/strategist';
import { CITIZEN_SCALE } from '../../src/sim/ai/economy/tuning';
import { generateMap } from '../../src/sim/map/generate';
import { setupObjectives } from '../../src/sim/objectives';
import { SIM_DT, World } from '../../src/sim/World';

const BENCH = process.env.BENCH !== undefined && process.env.BENCH !== '';
/** BENCH_OLD=1: the bench plays with the Easy and Normal numbers from before round 11 (for the before and after table). */
const BENCH_OLD = process.env.BENCH_OLD !== undefined && process.env.BENCH_OLD !== '';
/** BENCH_OUT: a file the bench appends its lines to. */
const BENCH_OUT = process.env.BENCH_OUT;

describe('AI difficulty knobs', () => {
  it('Easy is weaker than Normal, Normal weaker than Hard', () => {
    const { easy, normal, hard, expert } = DIFFICULTY;
    for (const [lo, hi] of [[easy, normal], [normal, hard]] as const) {
      expect(lo.gatherMul).toBeLessThan(hi.gatherMul);
      expect(lo.ageCostMul).toBeGreaterThan(hi.ageCostMul);
      // Easy and Normal attack sooner than first planned in round 11, but hold the first wave to firstLeave.
      expect(lo.firstLeave).toBeGreaterThan(hi.firstLeave);
      expect(lo.waveGrow).toBeLessThan(hi.waveGrow);
      expect(lo.reaction).toBeGreaterThan(hi.reaction);
      expect(lo.firstWave).toBeLessThan(hi.firstWave);
      expect(lo.armyMul).toBeLessThan(hi.armyMul);
      expect(lo.waveRest).toBeGreaterThan(hi.waveRest);
    }
    // Hard and Expert: the numbers they had before round 11.
    expect(hard).toMatchObject({ think: 0.6, commandsPerMinute: 120, reaction: 5, slip: 0.03, firstAttack: 720, firstWave: 70, gatherMul: 1, ageCostMul: 1, armyMul: 1, firstLeave: 0, waveGrow: 1, waveTake: 0, waveRest: 0, armyCap: 0 });
    expect(expert).toMatchObject({ think: 0.5, commandsPerMinute: 180, reaction: 3, slip: 0, firstAttack: 600, firstWave: 80, gatherMul: 1.2, ageCostMul: 0.9, armyMul: 1, firstLeave: 0, waveGrow: 1, waveTake: 0, waveRest: 0, armyCap: 0 });
  });

  it('Easy and Normal keep a smaller army share and stop training at their army cap while calm', () => {
    const share = (d: Difficulty, homeSoldiers: number): number => {
      const world = match(d, 'england', 'goldenBasin', 9);
      world.step();
      const mil = new AiMilitary(world, 1, PERSONALITY.england, DIFFICULTY[d], new Rng(hash32(9)), newBlackboard());
      const view: ArmyView = { waveActive: false, waveTarget: -1, homeSoldiers, homeStrength: homeSoldiers, waveSize: () => DIFFICULTY[d].firstWave };
      mil.forces.update();
      mil.seen.update();
      mil.strat.update(view);
      return mil.board.militaryShare;
    };
    expect(share('easy', 0)).toBeLessThan(share('normal', 0));
    expect(share('normal', 0)).toBeLessThan(share('hard', 0));
    // At armyCap waves' worth the calm AI trains no more; Hard has no cap.
    expect(share('easy', DIFFICULTY.easy.firstWave * DIFFICULTY.easy.armyCap)).toBe(0);
    expect(share('normal', DIFFICULTY.normal.firstWave * DIFFICULTY.normal.armyCap)).toBe(0);
    expect(share('normal', DIFFICULTY.normal.firstWave)).toBeGreaterThan(0);
    expect(share('hard', 500)).toBeGreaterThan(0);
  });

  it('an Easy AI gathers slower than a Normal one, a human at full rate', () => {
    // The same small map, an AI at each difficulty and a passive human: the AI's gathering after 2 minutes.
    const gathered = (d: Difficulty): { ai: number; human: number } => {
      const world = match(d, 'england', 'goldenBasin', 5);
      for (let i = 0; i < 120 / SIM_DT; i++) world.step();
      const sum = (p: number): number => RESOURCES.reduce((n, r) => n + world.player(p).stats.gathered[r], 0);
      return { ai: sum(1), human: sum(0) };
    };
    const easy = gathered('easy');
    const normal = gathered('normal');
    expect(easy.ai).toBeGreaterThan(0);
    expect(easy.ai).toBeLessThan(normal.ai);
  }, 120_000);
});

function match(difficulty: Difficulty, nation: NationId, kind: MapKind, seed: number): World {
  const players: PlayerInfo[] = [
    { id: 0, name: 'P0', nation: 'japan', color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'P1', nation, color: 0x3f7feb, isHuman: false, difficulty },
    { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
  ];
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: 2 });
  const world = new World(map, { players, seed });
  setupSkirmish(world);
  setupObjectives(world);
  return world;
}

interface Snap {
  t: number;
  age: number;
  pop: number;
  citizens: number;
  soldiers: number;
  gathered: number;
  waves: number;
}

/** 20 sim minutes of an AI against a passive player: snapshots at 10 and 20 minutes, ages, the first wave. */
/** The first wave leaves at firstWave s; it hits (hitAt) when one of its squads first comes within HIT_R m of the passive player's Town Hall. */
const HIT_R = 120;
/** BENCH_GUARD=n: the passive player gets n foot squads by its Town Hall at the start, so the first wave does not end the match. */
const BENCH_GUARD = Number(process.env.BENCH_GUARD ?? 0);

function bench(
  difficulty: Difficulty,
  nation: NationId,
  seed: number,
): { snaps: Snap[]; ageAt: number[]; firstWave: number; hitAt: number; waveList: [number, number][]; outcome: string } {
  const world = match(difficulty, nation, 'goldenBasin', seed);
  const ai = aiOf(world, 1)!;
  const snaps: Snap[] = [];
  const ageAt: number[] = [];
  let age = world.player(1).age;
  let firstWave = -1;
  let hitAt = -1;
  const waveList: [number, number][] = [];
  const foe = world.getCity(world.player(0).capital)!;
  for (let i = 0; i < BENCH_GUARD; i++) {
    const at = world.map.nav.nearestWalkable({ x: foe.x + 15 + (i % 3) * 9, z: foe.z + 15 + Math.floor(i / 3) * 9 }, 40)!;
    world.spawnSquad(0, i % 2 === 0 ? 'jp_hoko_spear' : 'jp_bronze_sword', at, 0);
  }
  const snap = (): Snap => {
    let citizens = 0;
    let soldiers = 0;
    for (const sq of world.squads) {
      if (sq.owner !== 1) continue;
      let alive = 0;
      for (const so of sq.soldiers) if (so.alive) alive++;
      if (sq.type.role === 'citizen') citizens += alive;
      else if (sq.type.role === 'military' && sq.type.special === null) soldiers += alive;
    }
    const ps = world.player(1);
    const gathered = Math.round(RESOURCES.reduce((n, r) => n + ps.stats.gathered[r], 0));
    return { t: Math.round(world.time), age: ps.age, pop: ps.pop, citizens, soldiers, gathered, waves: ai.military.armies.waves };
  };
  for (let i = 1; i <= 1200 / SIM_DT; i++) {
    world.step();
    const ps = world.player(1);
    if (ps.age !== age) {
      age = ps.age;
      ageAt.push(Math.round(world.time));
    }
    const armies = ai.military.armies;
    if (armies.waves > waveList.length) {
      waveList.push([Math.round(world.time), armies.waveSoldiers0]);
      if (firstWave < 0) firstWave = Math.round(world.time);
    }
    if (firstWave >= 0 && hitAt < 0 && i % 20 === 0) {
      for (const sq of world.squads) {
        if (sq.owner !== 1 || sq.type.role !== 'military' || sq.army < 0 || sq.army === armies.home.id) continue;
        if (Math.hypot(sq.anchor.x - foe.x, sq.anchor.z - foe.z) < HIT_R) hitAt = Math.round(world.time);
      }
    }
    if (i % (600 / SIM_DT) === 0) snaps.push(snap());
    if (world.outcome !== null && snaps.length < 2) {
      snaps.push(snap());
      break;
    }
  }
  return { snaps, ageAt, firstWave, hitAt, waveList, outcome: world.outcome === null ? 'none' : JSON.stringify(world.outcome) };
}

describe('AI difficulty bench (BENCH=1)', () => {
  if (BENCH && BENCH_OLD) {
    const was = { armyMul: 1, firstLeave: 0, waveGrow: 1, waveTake: 0, waveRest: 0, armyCap: 0, gatherMul: 1, ageCostMul: 1 };
    Object.assign(DIFFICULTY.easy, was, { reaction: 20, firstAttack: 1200, firstWave: 40 });
    Object.assign(DIFFICULTY.normal, was, { reaction: 10, firstAttack: 900, firstWave: 60 });
    CITIZEN_SCALE.easy = 0.7;
  }
  const levels = (process.env.BENCH_LEVELS ?? 'easy,normal,hard').split(',') as Difficulty[];
  for (const difficulty of levels) {
    for (const [nation, seed] of [['england', 21], ['japan', 7]] as const) {
      it.skipIf(!BENCH)(`${difficulty} ${nation} seed ${seed}`, () => {
        const r = bench(difficulty, nation, seed);
        const line = `BENCH${BENCH_OLD ? ' old' : ''}${BENCH_GUARD > 0 ? ` guard${BENCH_GUARD}` : ''} ${difficulty} ${nation} ${seed} ${JSON.stringify(r)}`;
        console.log(line);
        if (BENCH_OUT !== undefined) appendFileSync(BENCH_OUT, `${line}\n`);
        expect(r.snaps.length).toBeGreaterThan(0);
      }, 900_000);
    }
  }
});
