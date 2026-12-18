// AI soak (docs/TECH.md section 25.7): whole AI players (economy and military) through World.step on
// generated small maps. Long runs are SOAK-gated (SOAK=1), each with a short version that runs by
// default; budgets are PERF-gated (PERF=1).
//  - A Hard AI against a passive player finds and attacks the enemy town within 15 sim minutes (the
//    short version: it scouts and forms an army).
//  - AI against AI at Normal for 15 sim minutes: no errors, both reach the Medieval age, at least one
//    attack, the same seed gives the same match (the short version: 5 minutes, no errors, the same match).
//  - Budget: the military averages under 0.3 ms a tick per AI; thinks stay under 4 ms (the median under
//    1 ms, and under 2 percent over 4 ms, as a busy machine can pause any thread now and then).

import { describe, expect, it } from 'vitest';
import { MAP_SIDE, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type Difficulty, type PlayerInfo } from '../../src/data/players';
import { RESOURCES } from '../../src/data/resources';
import { setupSkirmish } from '../../src/game/skirmish';
import { aiOf, type AiPlayer } from '../../src/sim/ai';
import { generateMap } from '../../src/sim/map/generate';
import { setupObjectives } from '../../src/sim/objectives';
import type { ArmyOrder } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';

const SOAK = process.env.SOAK !== undefined && process.env.SOAK !== '';
const PERF = process.env.PERF !== undefined && process.env.PERF !== '';

interface Slot {
  nation: NationId;
  /** null: a passive human. */
  difficulty: Difficulty | null;
}

function match(slots: readonly Slot[], kind: MapKind, seed: number): World {
  const players: PlayerInfo[] = slots.map((s, i) => {
    const p: PlayerInfo = { id: i, name: `P${i}`, nation: s.nation, color: 0x2f6fdb + i * 0x101010, isHuman: s.difficulty === null };
    if (s.difficulty !== null) p.difficulty = s.difficulty;
    return p;
  });
  players.push({ id: slots.length, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true });
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: slots.length });
  const world = new World(map, { players, seed });
  setupSkirmish(world);
  setupObjectives(world);
  world.recorder = [];
  return world;
}

/** What must hold at any time. */
function check(world: World): void {
  for (const p of world.players) {
    const ps = world.player(p.id);
    for (const r of RESOURCES) expect(Number.isFinite(ps.resources[r]) && ps.resources[r] >= -1e-6).toBe(true);
  }
  for (const sq of world.squads) {
    expect(Number.isFinite(sq.anchor.x) && Number.isFinite(sq.anchor.z)).toBe(true);
    if (sq.army >= 0) {
      const a = world.getArmy(sq.army);
      expect(a).toBeDefined();
      expect(a!.owner).toBe(sq.owner);
      expect(a!.squads).toContain(sq.id);
    }
  }
  for (const a of world.armies) expect(a.squads.length).toBeGreaterThan(0);
}

/** A short fingerprint of the match state. */
function fingerprint(world: World): string {
  const parts: string[] = [`t${world.tick}`];
  for (const sq of world.squads) {
    let alive = 0;
    for (const so of sq.soldiers) if (so.alive) alive++;
    parts.push(`${sq.id}/${sq.owner}/${sq.type.id}/${alive}/${sq.anchor.x.toFixed(3)},${sq.anchor.z.toFixed(3)}/${sq.army}`);
  }
  for (const b of world.buildings) parts.push(`${b.id}/${b.type}/${b.owner}/${b.state}/${b.integrity.toFixed(2)}`);
  for (const p of world.players) {
    const ps = world.player(p.id);
    parts.push(`${p.id}:${ps.age}:${RESOURCES.map((r) => ps.resources[r].toFixed(2)).join(',')}`);
  }
  return parts.join('|');
}

const ATTACKS: ReadonlySet<ArmyOrder['kind']> = new Set(['conquer', 'chainConquest', 'siege', 'attackRegion', 'raid', 'holdArea']);

/** Every AI player of the world (made by now). */
const aisOf = (world: World): AiPlayer[] =>
  world.players.map((p) => aiOf(world, p.id)).filter((a): a is AiPlayer => a !== null);

describe('AI soak: a Hard AI against a passive player', () => {
  it('scouts and forms an army (short)', () => {
    const world = match([{ nation: 'japan', difficulty: null }, { nation: 'england', difficulty: 'hard' }], 'goldenBasin', 7);
    const ai = aiOf(world, 1)!;
    const cap = world.getCity(world.player(1).capital)!;
    const nav = world.map.nav;
    for (const [i, t] of ['en_briton_spear', 'en_briton_warband', 'en_briton_slinger'].entries()) {
      world.spawnSquad(1, t, nav.nearestWalkable({ x: cap.x + 20 + i * 9, z: cap.z + 20 }, 40)!, 0);
    }
    const scout = world.squads.find((q) => q.owner === 1 && q.type.role === 'scout')!;
    let far = 0;
    for (let i = 0; i < 150 / SIM_DT; i++) {
      world.step();
      far = Math.max(far, Math.hypot(scout.anchor.x - cap.x, scout.anchor.z - cap.z));
      if (i % 200 === 0) check(world);
    }
    expect(far).toBeGreaterThan(150);
    const home = world.getArmy(ai.military.armies.home.id);
    expect(home).toBeDefined();
    expect(home!.squads.length).toBeGreaterThanOrEqual(3);
    expect(home!.reinforce).toBe(true);
    expect(ai.board.wantLines.length).toBeGreaterThan(0);
  });

  for (const nation of ['japan', 'egypt', 'england', 'rome'] as const) {
    it.skipIf(!SOAK)(
      `finds and attacks the enemy town within 15 sim minutes (${nation})`,
      () => {
        const world = match([{ nation: 'japan', difficulty: null }, { nation, difficulty: 'hard' }], 'goldenBasin', 21);
        const ai = aiOf(world, 1)!;
        const enemy = world.getCity(world.player(0).capital)!;
        let foundAt = -1;
        let nearest = Infinity;
        for (let i = 0; i < 900 / SIM_DT; i++) {
          world.step();
          if (foundAt < 0 && ai.military.seen.city(enemy.id) !== undefined) foundAt = world.time;
          if (i % 20 === 0) {
            for (const sq of world.squads) {
              if (sq.owner !== 1 || sq.type.role !== 'military' || sq.army < 0) continue;
              nearest = Math.min(nearest, Math.hypot(sq.anchor.x - enemy.x, sq.anchor.z - enemy.z));
            }
          }
          if (i % 400 === 0) check(world);
        }
        const attacks = world.recorder!.filter((r) => r.cmd.kind === 'armyOrder' && r.cmd.player === 1 && ATTACKS.has(r.cmd.order.kind) && r.cmd.order.kind !== 'holdArea');
        expect(foundAt).toBeGreaterThan(0);
        expect(attacks.length).toBeGreaterThan(0);
        expect(ai.military.armies.attacks).toBeGreaterThan(0);
        // Its soldiers reached the enemy town.
        expect(nearest).toBeLessThan(150);
      },
      600_000,
    );
  }
});

/**
 * AI against AI for `seconds`: invariants every few seconds; returns the world, its fingerprint, the
 * military think time per AI and every think's time.
 */
function aiVsAi(seconds: number, seed: number): { world: World; print: string; ms: number[]; thinks: number[] } {
  const world = match([{ nation: 'japan', difficulty: 'normal' }, { nation: 'england', difficulty: 'normal' }], 'nileValley', seed);
  // Make the AIs now and time their military thinks.
  const ms = [0, 0];
  const thinks: number[] = [];
  for (const ai of aisOf(world)) {
    const mil = ai.military;
    const think = mil.think.bind(mil);
    mil.think = (dt: number): void => {
      const t0 = performance.now();
      think(dt);
      const t = performance.now() - t0;
      ms[ai.player] = ms[ai.player]! + t;
      thinks.push(t);
    };
  }
  for (let i = 0; i < seconds / SIM_DT; i++) {
    world.step();
    if (i % 100 === 0) check(world);
  }
  check(world);
  return { world, print: fingerprint(world), ms, thinks };
}

describe('AI soak: AI against AI at Normal', () => {
  it('plays 5 minutes without errors, the same way twice', () => {
    const a = aiVsAi(300, 31);
    const b = aiVsAi(300, 31);
    expect(a.print).toBe(b.print);
    expect(JSON.stringify(a.world.recorder)).toBe(JSON.stringify(b.world.recorder));
    // Both AIs played: commands, a known enemy or a scout that rode out, a plan on the blackboard.
    for (const ai of aisOf(a.world)) {
      expect(ai.military.budget.issued).toBeGreaterThan(0);
      expect(ai.board.wantLines.length).toBeGreaterThan(0);
    }
  }, 120_000);

  it.skipIf(!SOAK)(
    'plays 15 minutes: no errors, both reach the Medieval age, at least one attack, the same way twice',
    () => {
      const a = aiVsAi(900, 33);
      // Soft, so the attack and determinism checks still run when an economy falls short.
      for (const ai of aisOf(a.world)) expect.soft(a.world.player(ai.player).age, `player ${ai.player} age`).toBeGreaterThanOrEqual(3);
      const attacks = aisOf(a.world).reduce((n, ai) => n + ai.military.armies.attacks, 0);
      expect(attacks).toBeGreaterThan(0);
      const b = aiVsAi(900, 33);
      expect(a.print).toBe(b.print);
      expect(JSON.stringify(a.world.recorder)).toBe(JSON.stringify(b.world.recorder));
    },
    600_000,
  );

  it.skipIf(!PERF)('keeps the military under 0.3 ms a tick per AI, thinks under 4 ms', () => {
    // A warm-up match first, so the timings are of compiled code.
    aiVsAi(120, 34);
    const seconds = 600;
    const r = aiVsAi(seconds, 35);
    const ticks = seconds / SIM_DT;
    for (const ms of r.ms) expect(ms / ticks).toBeLessThan(0.3);
    // A think is a fraction of a millisecond; a busy machine can still pause the thread inside one
    // (seen as rare 10 to 30 ms thinks without any garbage collection), so the rule is checked as: the
    // median well under a millisecond, and under 2 percent of thinks over 4 ms.
    const sorted = r.thinks.slice().sort((a, b) => a - b);
    const over = sorted.filter((t) => t > 4).length;
    expect(sorted[Math.floor(sorted.length / 2)]!).toBeLessThan(1);
    expect(over / sorted.length).toBeLessThan(0.02);
  }, 300_000);
});

// Opt-in comparison of progress, independent of victory. Record unfinished ages as missing.
describe.skipIf(process.env.AGE_PACE !== '1')('Age progression', () => {
  for (const [a, b, seed, kind] of [
    ['japan', 'england', 33, 'nileValley'],
    ['chinese', 'rome', 47, 'openPlains'],
  ] as const) {
    for (const nations of [[a, b], [b, a]]) {
      it(`${kind} ${seed} · ${nations.join(' vs ')}`, () => {
        const world = match(nations.map(nation => ({ nation, difficulty: 'normal' })), kind, seed);
        const reached: number[][] = [[0], [0]];
        for (let i = 0; i < 900 / SIM_DT; i++) {
          world.step();
          for (let p = 0; p < nations.length; p++) {
            if (world.player(p).age > reached[p]!.length) reached[p]!.push(Math.round(world.time));
          }
        }
        check(world);
        for (const [p, nation] of nations.entries()) {
          const ps = world.player(p);
          expect(ps.age).toBeGreaterThanOrEqual(2);
          console.log('ages', nation, seed, p, reached[p], 'pop', ps.pop, ps.popCap, 'knowledge', Math.round(ps.stats.gathered.knowledge));
        }
      }, 300_000);
    }
  }
});
