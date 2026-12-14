// Play-test round 13 (combat builder): the Rise of Nations style squad HP pool and percentage hits.
// Pool chunks, no zero-HP live squad, the heal cap, save and replay, the counter table, cannon splash
// with no friendly fire, and the balance targets (docs/feedback13-notes.md, combat).

import { describe, expect, it } from 'vitest';
import { counter, hpPerMan, unitClass } from '../../src/data/counters';
import { GENERAL_TOUGHNESS } from '../../src/data/armies';
import { getUnitType } from '../../src/data/units';
import { RANGED } from '../../src/data/weapons';
import { aimRoundShot } from '../../src/sim/combat/artillery';
import { hurtSquad, killSoldier, takeHp } from '../../src/sim/combat/damage';
import { healSquad, poolHp, squadHealth } from '../../src/sim/combat/health';
import { combatStateOf } from '../../src/sim/combat/state';
import { HIT } from '../../src/sim/combat/tables';
import type { Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { aliveOf, flatWorld, ofKind, run } from './combatHelpers';

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;

describe('squad HP pool', () => {
  it('starts at alive x hpPerMan; each chunk the pool drops past kills exactly one man', () => {
    const world = flatWorld(1);
    const sq = world.spawnSquad(1, 'jp_sohei', { x: 120, z: 120 }, 0);
    const cs = combatStateOf(world);
    const h = hpPerMan(sq.type);
    expect(h).toBe(100);
    expect(squadHealth(sq)).toEqual({ hp: 12 * h, max: 12 * h, share: 1 });
    // Under one chunk: no one dies, the pool drops.
    expect(hurtSquad(world, cs, sq, 0.6 * h, sq.soldiers[3]!, null, 'arrow', 0, 0, 0)).toBe(0);
    expect(alive(sq)).toBe(12);
    expect(poolHp(sq)).toBeCloseTo(11.4 * h);
    // Past the boundary: exactly one, the man struck.
    expect(hurtSquad(world, cs, sq, 0.6 * h, sq.soldiers[3]!, null, 'arrow', 0, 0, 0)).toBe(1);
    expect(sq.soldiers[3]!.alive).toBe(false);
    expect(alive(sq)).toBe(11);
    expect(poolHp(sq)).toBeCloseTo(10.8 * h);
    // A big hit takes several chunks: one man per chunk.
    expect(hurtSquad(world, cs, sq, 3 * h, null, null, 'roundshot', 0, 0, 0)).toBe(3);
    expect(alive(sq)).toBe(8);
    expect(poolHp(sq)).toBeCloseTo(7.8 * h);
  });

  it('never leaves living men with no HP, nor HP with no men', () => {
    const world = flatWorld(2);
    const cs = combatStateOf(world);
    const sq = world.spawnSquad(1, 'en_billman', { x: 120, z: 120 }, 0);
    const rng = world.rng;
    for (let i = 0; i < 2000 && !sq.destroyed; i++) {
      const before = alive(sq);
      const n = hurtSquad(world, cs, sq, rng.range(0.1, 140), null, null, 'melee', 0, 0, 0);
      expect(alive(sq)).toBe(before - n);
      const hp = poolHp(sq);
      if (alive(sq) > 0) {
        expect(hp).toBeGreaterThan(0);
        expect(hp).toBeLessThanOrEqual(alive(sq) * 100 + 1e-6);
        expect(hp).toBeGreaterThan((alive(sq) - 1) * 100 - 1e-6);
      } else expect(hp).toBe(0);
    }
    expect(sq.destroyed).toBe(true);
    expect(squadHealth(sq).hp).toBe(0);
    expect(squadHealth(sq).share).toBe(0);
  });

  it('healing restores the pool up to alive x hpPerMan, never past it; a refill comes at full HP', () => {
    const world = flatWorld(3);
    const sq = world.spawnSquad(1, 'jp_sohei', { x: 120, z: 120 }, 0);
    // takeHp only counts the men a hit kills: kill them as the pool says.
    expect(takeHp(world, sq, 250)).toBe(2);
    const cs = combatStateOf(world);
    killSoldier(world, cs, sq.soldiers[0]!, sq, null, 'attrition', 0, 0, 0);
    killSoldier(world, cs, sq.soldiers[1]!, sq, null, 'attrition', 0, 0, 0);
    expect(poolHp(sq)).toBeCloseTo(950);
    expect(healSquad(sq, 20)).toBeCloseTo(20);
    expect(poolHp(sq)).toBeCloseTo(970);
    healSquad(sq);
    expect(poolHp(sq)).toBe(1000);
    expect(healSquad(sq)).toBe(0);
    world.addSoldier(sq, 120, 118, 0);
    expect(poolHp(sq)).toBe(1100);
    expect(squadHealth(sq).share).toBeCloseTo(1100 / 1200);
  });

  it('a general keeps his toughness as HP: GENERAL_TOUGHNESS old style kills to bring him down', () => {
    const world = flatWorld(4);
    const cs = combatStateOf(world);
    const g = world.spawnSquad(1, 'en_general', { x: 120, z: 120 }, 0);
    expect(hpPerMan(g.type)).toBe(GENERAL_TOUGHNESS * 200);
    for (let i = 0; i < GENERAL_TOUGHNESS - 1; i++) killSoldier(world, cs, g.soldiers[0]!, g, null, 'melee', 0, 0, 0);
    expect(g.soldiers[0]!.alive).toBe(true);
    killSoldier(world, cs, g.soldiers[0]!, g, null, 'melee', 0, 0, 0);
    expect(g.soldiers[0]!.alive).toBe(false);
  });

  it('a retreating squad takes RETREAT.damage of each hit', () => {
    const world = flatWorld(5);
    const sq = world.spawnSquad(1, 'jp_sohei', { x: 120, z: 120 }, 0);
    sq.retreating = true;
    takeHp(world, sq, 100);
    expect(poolHp(sq)).toBeCloseTo(1200 - 75);
  });

  it('the pool rides through save and replay: the same commands give the same pool', () => {
    const play = (): number[] => {
      const world = flatWorld(6);
      const a = world.spawnSquad(0, 'jp_yumi_archer', { x: 120, z: 90 }, 0);
      const b = world.spawnSquad(1, 'jp_sohei', { x: 120, z: 120 }, Math.PI);
      b.stance = 'standGround';
      world.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
      run(world, 12);
      return [b.hurt, poolHp(b), aliveOf(world, b.id)];
    };
    const one = play();
    expect(one[1]).toBeLessThan(1200);
    expect(play()).toEqual(one);
  });
});

describe('counters', () => {
  const t = (id: string) => getUnitType(id);
  it('classes and the table: spears vs horse, horse vs missile men, archers vs light foot, guns vs horse, cannon vs blocks', () => {
    expect(unitClass(t('en_billman'))).toBe('spear');
    expect(unitClass(t('en_knight'))).toBe('cav');
    expect(unitClass(t('en_longbowman'))).toBe('archer');
    expect(unitClass(t('en_musketeer'))).toBe('gun');
    expect(unitClass(t('en_saker'))).toBe('siege');
    expect(unitClass(t('jp_sohei'))).toBe('foot');
    expect(counter('spear', t('en_knight'), true)).toBeGreaterThan(1);
    expect(counter('cav', t('en_longbowman'), true)).toBeGreaterThan(1.2);
    expect(counter('cav', t('en_musketeer'), true)).toBeGreaterThan(1.2);
    expect(counter('cav', t('en_saker'), true)).toBeGreaterThan(1.5);
    expect(counter('cav', t('en_billman'), true)).toBeLessThan(counter('cav', t('en_longbowman'), true));
    // The gun line punishes packed infantry more than dispersed archers.
    expect(counter('gun', t('en_longbowman'), false)).toBeLessThan(counter('gun', t('jp_sohei'), false));
    expect(counter('archer', t('en_musketeer'), false)).toBeLessThan(1);
    expect(counter('foot', t('en_longbowman'), true)).toBeGreaterThan(1);
    expect(counter('archer', t('jp_sohei'), false)).toBeGreaterThan(1);
    expect(counter('gun', t('en_knight'), false)).toBeLessThan(1);
    expect(counter('gun', t('jp_sohei'), false)).toBeGreaterThan(1);
    expect(counter('gun', t('en_billman'), false)).toBeGreaterThan(1);
    expect(counter('siege', t('jp_sohei'), false)).toBeGreaterThan(1);
    expect(counter('siege', t('en_knight'), false)).toBeLessThan(1);
    expect(counter('foot', t('jp_sohei'), true)).toBe(1);
  });
});

/** A ball fired by `gun` straight down onto (tx, tz) from 40 m south, marked as a hit on `tsq`. */
function ballAt(world: World, gun: Squad, tsq: Squad, tx: number, tz: number): void {
  const cs = combatStateOf(world);
  aimRoundShot(world, cs, gun, gun.soldiers[0]!, RANGED.cannon, tx, tz - 40, tx, tz, tsq, HIT);
}

describe('round shot', () => {
  it('a hit on a block kills about 2 to 4 men, the men nearest the ball line', () => {
    let total = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const world = flatWorld(seed);
      const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 60 }, 0);
      gun.stance = 'holdFire';
      const b = world.spawnSquad(1, 'en_billman', { x: 120, z: 120 }, Math.PI);
      b.stance = 'standGround';
      world.step();
      ballAt(world, gun, b, 120, 121);
      const log = run(world, 3);
      const dead = 16 - aliveOf(world, b.id);
      expect(dead).toBeGreaterThanOrEqual(2);
      expect(dead).toBeLessThanOrEqual(4);
      total += dead;
      // Each death comes with an impact on the same man, first.
      const deaths = ofKind(log, 'death');
      const impacts = ofKind(log, 'impact').filter((e) => e.target >= 0 && e.result === 'kill');
      expect(impacts.map((e) => e.target).sort()).toEqual(deaths.map((e) => e.soldier).sort());
      // The dead stood near the ball's line (x = 120).
      for (const d of deaths) expect(Math.abs(world.soldier(d.soldier)!.pos.x - 120)).toBeLessThan(2.5);
    }
    expect(total / 5).toBeGreaterThan(2);
  });

  it('splashes half onto other enemy squads close by, and never hurts a friend', () => {
    const world = flatWorld(7);
    const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 60 }, 0);
    gun.stance = 'holdFire';
    const b = world.spawnSquad(1, 'en_billman', { x: 120, z: 120 }, Math.PI);
    // b's men stand 116 to 124 m across; c's from 125 m.
    const c = world.spawnSquad(1, 'en_billman', { x: 129, z: 120 }, Math.PI);
    // A friend of the gun standing in the ball's path, before the target.
    const f = world.spawnSquad(0, 'jp_sohei', { x: 124, z: 100 }, 0);
    for (const s of [b, c, f]) s.stance = 'standGround';
    world.step();
    ballAt(world, gun, b, 123.8, 121);
    run(world, 3);
    expect(aliveOf(world, f.id)).toBe(12);
    expect(f.hurt).toBe(0);
    expect(aliveOf(world, b.id)).toBeLessThan(16);
    // c's nearest man stands within SHOT_SPLASH of the strike: it took some of it.
    expect(poolHp(c)).toBeLessThan(1600);
    expect(1600 - poolHp(c)).toBeLessThan(1600 - poolHp(b));
  });

  it('a ball that missed hurts no one', () => {
    const world = flatWorld(8);
    const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 60 }, 0);
    gun.stance = 'holdFire';
    const b = world.spawnSquad(1, 'en_billman', { x: 120, z: 120 }, Math.PI);
    b.stance = 'standGround';
    world.step();
    aimRoundShot(world, combatStateOf(world), gun, gun.soldiers[0]!, RANGED.cannon, 120, 80, 120, 121, b, 'miss');
    run(world, 3);
    expect(poolHp(b)).toBe(1600);
  });
});

describe('balance targets (round 13)', () => {
  it('one archer squad shoots down a light infantry squad in about 20 to 35 s', () => {
    for (const seed of [1, 2]) {
      const world = flatWorld(seed);
      const a = world.spawnSquad(0, 'eg_composite_archer', { x: 120, z: 80 }, 0);
      const b = world.spawnSquad(1, 'jp_sohei', { x: 120, z: 108 }, Math.PI);
      a.stance = 'standGround';
      b.stance = 'standGround';
      world.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
      const log = run(world, 120, (l) => l.some((x) => x.e.kind === 'squadDestroyed'));
      const first = log.find((l) => l.e.kind === 'shot')!.time;
      const end = log.find((l) => l.e.kind === 'squadDestroyed')!.time;
      expect(end - first).toBeGreaterThan(15);
      expect(end - first).toBeLessThan(40);
    }
  });
});
