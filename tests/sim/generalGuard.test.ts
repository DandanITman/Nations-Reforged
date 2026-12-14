// Play-test round 10b: guarded generals. A general (special 'general') has GENERAL_TOUGHNESS times a
// man's HP (round 13 pool, data/counters.ts), and no enemy may pick him as a target while an own
// military squad has a living man within GENERAL_SCREEN_RADIUS of him (combat/screen.ts): not stance
// targets, not melee foes, not shooters, not attack orders (they turn onto the guard), not the army brain.
// Once the guard is gone everything goes for him, the army brain first of all.

import { describe, expect, it } from 'vitest';
import { GENERAL_SCREEN_RADIUS, GENERAL_TOUGHNESS } from '../../src/data/armies';
import { baseHp, hpPerMan } from '../../src/data/counters';
import { worldHash } from '../../src/save/hash';
import { poolHp } from '../../src/sim/combat/health';
import { killSoldier, woundSoldier } from '../../src/sim/combat/damage';
import { GUARD_NOTE, guardOf, screened } from '../../src/sim/combat/screen';
import { combatStateOf } from '../../src/sim/combat/state';
import type { Army, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { squadState, tileTip } from '../../src/ui/squadStatus';
import { flatWorld, ofKind, run } from './combatHelpers';

const GENERAL = 'jp_taisho';
const SPEAR = 'jp_yari_ashigaru';
const SWORD = 'jp_samurai';
const BOW = 'jp_bushi_archer';

/** Kill every man of `sq` at once (a removal, so a general's toughness does not apply). */
function wipe(world: World, sq: Squad): void {
  const cs = combatStateOf(world);
  for (const so of sq.soldiers) if (so.alive) killSoldier(world, cs, so, sq, null, 'attrition', so.pos.x, so.pos.z, 0);
}

/** Enemy foot squads that strike or pick the general this run. */
function watch(world: World, g: Squad, foes: readonly Squad[], seconds: number): { picked: boolean; struck: boolean } {
  const gid = g.soldiers[0]!.id;
  let picked = false;
  const log = run(world, seconds, () => {
    for (const f of foes) if (f.target === g.id || (f.order.kind === 'attack' && f.order.target === g.id)) picked = true;
    return false;
  });
  const struck = ofKind(log, 'swing').some((s) => s.target === gid) || foes.some((f) => f.soldiers.some((so) => so.alive && so.foe === gid));
  return { picked, struck };
}

describe('general toughness', () => {
  // Round 13 (HP pool): his toughness is HP. He has GENERAL_TOUGHNESS times a rider's HP (data/counters.ts),
  // so it takes GENERAL_TOUGHNESS hits that would kill a rider (killSoldier: one man's HP) to bring him down,
  // and twice as many wounding ones (woundSoldier: half of it). A hit that leaves him standing is a flinch.
  it(`takes ${GENERAL_TOUGHNESS} killing hits to fall; the others are a flinch`, () => {
    expect(GENERAL_TOUGHNESS).toBe(4);
    const world = flatWorld(5);
    const g = world.spawnSquad(0, GENERAL, { x: 100, z: 100 }, 0);
    run(world, 0.1);
    expect(hpPerMan(g.type)).toBe(GENERAL_TOUGHNESS * baseHp(g.type));
    const cs = combatStateOf(world);
    const so = g.soldiers[0]!;
    const log: { kind: string }[] = [];
    let seq = world.events.lastSeq;
    const read = (): void => {
      seq = world.events.forEachSince(seq, (e) => log.push(e));
    };
    // Two wounding hits: one rider's HP.
    for (let i = 0; i < 2; i++) {
      expect(woundSoldier(world, cs, so, g, null, 'melee', 99, 99, 0.3)).toBe('wound');
      expect(so.action).toBe('hit');
    }
    // Two killing hits: three riders' HP, still standing.
    for (let i = 0; i < 2; i++) {
      killSoldier(world, cs, so, g, null, 'arrow', 99, 99, 0.3);
      expect(so.alive).toBe(true);
    }
    expect(poolHp(g)).toBeCloseTo(baseHp(g.type));
    read();
    expect(log.filter((e) => e.kind === 'death')).toHaveLength(0);
    killSoldier(world, cs, so, g, null, 'arrow', 99, 99, 0.3);
    expect(so.alive).toBe(false);
    read();
    expect(log.filter((e) => e.kind === 'death')).toHaveLength(1);
  });

  it('heroes and other soldiers are not changed', () => {
    const world = flatWorld(5);
    const hero = world.spawnSquad(0, 'ro_caesar', { x: 100, z: 100 }, 0);
    const foot = world.spawnSquad(0, SPEAR, { x: 140, z: 100 }, 0);
    run(world, 0.1);
    expect(hpPerMan(hero.type)).toBe(baseHp(hero.type));
    expect(hpPerMan(foot.type)).toBe(baseHp(foot.type));
    const cs = combatStateOf(world);
    // A hero takes only takenShare of each hit (his own spare, heroes/buffs.ts).
    let n = 0;
    while (hero.soldiers[0]!.alive && n < 10) {
      killSoldier(world, cs, hero.soldiers[0]!, hero, null, 'melee', 99, 99, 0.3);
      n++;
    }
    expect(hero.soldiers[0]!.alive).toBe(false);
    expect(n).toBeLessThan(GENERAL_TOUGHNESS);
    expect(woundSoldier(world, cs, foot.soldiers[0]!, foot, null, 'melee', 99, 99, 0.3)).toBe('wound');
    killSoldier(world, cs, foot.soldiers[1]!, foot, null, 'melee', 99, 99, 0.3);
    expect(foot.soldiers.filter((s) => s.alive)).toHaveLength(foot.type.squadSize - 1);
  });

  it('in a headless duel (fixed seed) he stands many landed blows, then falls once', () => {
    for (const seed of [11, 12, 13]) {
      const world = flatWorld(seed);
      const g = world.spawnSquad(0, GENERAL, { x: 100, z: 100 }, 0);
      const foe = world.spawnSquad(1, SWORD, { x: 100, z: 112 }, Math.PI);
      const gid = g.soldiers[0]!.id;
      const log = run(world, 240, () => !g.soldiers[0]!.alive);
      expect(g.soldiers[0]!.alive).toBe(false);
      void foe;
      // Every blow that landed on him took HP; the last one killed him.
      const landed = ofKind(log, 'swing').filter((s) => s.target === gid && s.result !== 'miss' && s.result !== 'parry');
      expect(landed.length).toBeGreaterThanOrEqual(2 * GENERAL_TOUGHNESS);
      expect(landed.filter((s) => s.result === 'kill')).toHaveLength(1);
      expect(ofKind(log, 'death').filter((d) => d.soldier === gid)).toHaveLength(1);
    }
  });
});

describe('screened by his guard', () => {
  /** A general with a guard squad standing its ground behind him (12 m by default), and enemies in front. */
  function scene(seed: number, foeType: string, foeZ: number, guardZ = 88): { world: World; g: Squad; guard: Squad; foe: Squad } {
    const world = flatWorld(seed);
    const g = world.spawnSquad(0, GENERAL, { x: 100, z: 100 }, 0);
    const guard = world.spawnSquad(0, SPEAR, { x: 100, z: guardZ }, 0);
    world.issue({ kind: 'setStance', squadIds: [guard.id], stance: 'standGround' });
    const foe = world.spawnSquad(1, foeType, { x: 100, z: foeZ }, Math.PI);
    run(world, 0.1);
    return { world, g, guard, foe };
  }

  it('is screened while a guard has a man within the radius, and the UI says Guarded', () => {
    const { world, g, guard } = scene(21, SWORD, 200);
    expect(screened(g)).toBe(true);
    expect(guardOf(world, g)).toBe(guard);
    expect(screened(guard)).toBe(false);
    expect(squadState(g)).toBe('Guarded');
    expect(tileTip(g, 'Japan', false, null)).toContain('Guarded');
    // The guard walks off past the radius: he is exposed.
    world.issue({ kind: 'move', squadIds: [guard.id], target: { x: 100, z: 100 - GENERAL_SCREEN_RADIUS - 30 }, facing: null, frontage: null });
    run(world, 30);
    expect(screened(g)).toBe(false);
    expect(squadState(g)).not.toBe('Guarded');
  });

  it('melee: an enemy next to him neither picks nor strikes him; he is fought once the guard is dead', () => {
    const { world, g, guard, foe } = scene(22, SWORD, 108);
    const first = watch(world, g, [foe], 25);
    expect(first.picked).toBe(false);
    expect(first.struck).toBe(false);
    expect(g.soldiers[0]!.alive).toBe(true);
    if (!guard.destroyed) wipe(world, guard);
    const after = watch(world, g, [foe], 25);
    expect(after.picked).toBe(true);
    expect(after.struck).toBe(true);
  });

  it('ranged: archers in range shoot the guard, never pick him; then they shoot him', () => {
    // Bows reach 40 m: the general stands 28 m off, the guard about 34 m.
    const { world, g, guard, foe } = scene(23, BOW, 128, 94);
    world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'standGround' });
    let atGuard = false;
    const first = watch(world, g, [foe], 1);
    run(world, 12, () => {
      if (foe.target === guard.id) atGuard = true;
      return false;
    });
    expect(first.picked).toBe(false);
    expect(atGuard).toBe(true);
    expect(watch(world, g, [foe], 8).picked).toBe(false);
    wipe(world, guard);
    const after = watch(world, g, [foe], 10);
    expect(after.picked).toBe(true);
  });

  it('a player attack order on him turns onto his nearest guard, with a note', () => {
    const { world, g, guard, foe } = scene(24, SWORD, 160);
    const log = run(world, 0.05);
    world.issue({ kind: 'attack', squadIds: [foe.id], target: g.id });
    run(world, 0.1, undefined, log);
    expect(ofKind(log, 'refused').some((r) => r.owner === 1 && r.reason === GUARD_NOTE)).toBe(true);
    expect(foe.order.kind).toBe('attack');
    expect((foe.order as { target: number }).target).toBe(guard.id);
    expect(foe.target).toBe(guard.id);
    // Once the guard is dead the same order goes at him.
    wipe(world, guard);
    run(world, 0.1);
    world.issue({ kind: 'attack', squadIds: [foe.id], target: g.id });
    run(world, 0.1);
    expect((foe.order as { target: number }).target).toBe(g.id);
  });
});

describe('the army brain and an exposed general', () => {
  function army(world: World, types: string[], x: number, z: number): { a: Army; s: Squad[] } {
    const s = types.map((t, i) => world.spawnSquad(0, t, { x, z: z + (i - (types.length - 1) / 2) * 16 }, Math.PI / 2));
    world.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
    world.step();
    return { a: world.armies[world.armies.length - 1]!, s };
  }

  it('does not send squads at a screened general, and goes for him once his guard is gone', () => {
    const world = flatWorld(31, 300);
    world.vision.revealAll = true;
    const { a, s } = army(world, [SWORD, SWORD, SWORD], 100, 150);
    // Enemy: a general on the near side with a guard behind him.
    const g = world.spawnSquad(1, GENERAL, { x: 150, z: 150 }, -Math.PI / 2);
    const guard = world.spawnSquad(1, SPEAR, { x: 165, z: 150 }, -Math.PI / 2);
    world.issue({ kind: 'setStance', squadIds: [g.id, guard.id], stance: 'standGround' });
    world.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'holdArea', x: 140, z: 150, r: 60 } });
    let early = false;
    run(world, 15, () => {
      for (const q of s) if (q.order.kind === 'attack' && q.order.target === g.id) early = true;
      return false;
    });
    expect(early).toBe(false);
    expect(g.soldiers[0]!.alive).toBe(true);
    wipe(world, guard);
    let went = false;
    run(world, 30, () => {
      for (const q of s) if (q.order.kind === 'attack' && q.order.target === g.id) went = true;
      return went;
    });
    expect(went).toBe(true);
  });
});

describe('determinism', () => {
  it('the same seed and commands give the same world hash', () => {
    const play = (): string => {
      const world = flatWorld(41);
      const g = world.spawnSquad(0, GENERAL, { x: 100, z: 100 }, 0);
      const guard = world.spawnSquad(0, SPEAR, { x: 100, z: 90 }, 0);
      const foes = [world.spawnSquad(1, SWORD, { x: 100, z: 125 }, Math.PI), world.spawnSquad(1, BOW, { x: 120, z: 150 }, Math.PI)];
      run(world, 2);
      world.issue({ kind: 'attack', squadIds: foes.map((f) => f.id), target: g.id });
      run(world, 60);
      void guard;
      return JSON.stringify(worldHash(world));
    };
    expect(play()).toBe(play());
  });
});
