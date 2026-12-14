// Soldier actions for animation, target picking and suppression (TECH 15.2, 15.3, 15.6).

import { describe, expect, it } from 'vitest';
import { HIT_DUR, KNOCKDOWN_DUR, SWING_DUR } from '../../src/sim/combat/constants';
import { knockDown, woundSoldier } from '../../src/sim/combat/damage';
import { pickTarget } from '../../src/sim/combat/ranged';
import { combatStateOf } from '../../src/sim/combat/state';
import type { SoldierAction } from '../../src/sim/types';
import { flatWorld, ofKind, run } from './combatHelpers';

describe('target picking', () => {
  it('picks only living soldiers in range, biased to the nearer ones', () => {
    const world = flatWorld(40);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 100 }, Math.PI);
    // Kill the front rank's left half; the shooter stands 20 m in front.
    for (let i = 0; i < 4; i++) target.soldiers[i]!.alive = false;
    const picks = new Map<number, number>();
    for (let n = 0; n < 4000; n++) {
      const so = pickTarget(world, target, 120, 80, 22)!;
      expect(so).not.toBeNull();
      expect(so.alive).toBe(true);
      expect(Math.hypot(so.pos.x - 120, so.pos.z - 80)).toBeLessThanOrEqual(22);
      picks.set(so.id, (picks.get(so.id) ?? 0) + 1);
    }
    // Front rank (z = 100) is nearer than the rear rank (z = 101.3): it gets most picks.
    let front = 0;
    let rear = 0;
    for (const so of target.soldiers) {
      const c = picks.get(so.id) ?? 0;
      if (so.slot < 8) front += c;
      else rear += c;
    }
    expect(front).toBeGreaterThan(rear);
    expect(pickTarget(world, target, 120, 20, 30)).toBeNull();
  });
});

describe('actions for animation', () => {
  it('shooters go aim, fire, reload; the reload lasts until the next aim', () => {
    const world = flatWorld(41);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 120, z: 60 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 100 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    const seen = new Map<number, SoldierAction[]>();
    for (let t = 0; t < 20 * 30; t++) {
      // Round 13: the pool would finish the billmen inside the 30 s; keep them standing to watch the cycle.
      target.hurt = 0;
      world.step();
      for (const so of archers.soldiers) {
        const list = seen.get(so.id) ?? [];
        if (list[list.length - 1] !== so.action) list.push(so.action);
        seen.set(so.id, list);
        if (so.action === 'aim') expect(so.actionDur).toBeGreaterThan(0.5);
        if (so.action === 'fire') expect(so.actionDur).toBe(0);
      }
    }
    let cycles = 0;
    for (const list of seen.values()) {
      for (let i = 0; i + 2 < list.length; i++) {
        if (list[i] === 'aim' && list[i + 1] === 'fire' && list[i + 2] === 'reload') cycles++;
      }
    }
    expect(cycles).toBeGreaterThan(12);
  });

  it('melee plays swings, blocks on parries and shield hits, and a hit flinch on wounds', () => {
    const world = flatWorld(42);
    const a = world.spawnSquad(0, 'en_man_at_arms', { x: 120, z: 80 }, 0);
    const b = world.spawnSquad(1, 'eg_fatimid_guard', { x: 120, z: 104 }, Math.PI);
    world.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
    const actions = new Set<SoldierAction>();
    for (let t = 0; t < 20 * 40; t++) {
      world.step();
      for (const sq of [a, b]) {
        for (const so of sq.soldiers) {
          if (!so.alive) continue;
          actions.add(so.action);
          // The clip plays on (follow-through) even when the foe fell meanwhile.
          if (so.action === 'swing') expect(so.actionDur).toBe(SWING_DUR);
          if (so.action !== 'none' && so.actionDur > 0) expect(world.time).toBeLessThan(so.actionStart + so.actionDur + 0.051);
        }
      }
    }
    expect(actions.has('swing')).toBe(true);
    expect(actions.has('block')).toBe(true);
  });

  it('a wound flinches for 0.4 s and a knockdown lasts 2.5 s, then both clear', () => {
    const world = flatWorld(43);
    const sq = world.spawnSquad(0, 'jp_sohei', { x: 120, z: 120 }, 0);
    const cs = combatStateOf(world);
    run(world, 0.1);
    const a = sq.soldiers[0]!;
    const b = sq.soldiers[1]!;
    expect(woundSoldier(world, cs, a, sq, null, 'arrow', 120, 100, 0.2)).toBe('wound');
    expect(a.action).toBe('hit');
    expect(a.actionDur).toBe(HIT_DUR);
    knockDown(world, cs, b, sq, 120, 100, 0.5);
    expect(b.action).toBe('knockdown');
    expect(b.actionDur).toBe(KNOCKDOWN_DUR);
    const at = { ...b.pos };
    run(world, 0.5);
    expect(a.action).toBe('none');
    expect(b.action).toBe('knockdown');
    expect(b.pos).toEqual(at);
    run(world, 2.1);
    expect(b.action).toBe('none');
    // A second wound kills.
    expect(woundSoldier(world, cs, a, sq, null, 'arrow', 120, 100, 0.2)).toBe('kill');
    expect(a.alive).toBe(false);
  });

  it('a gun crew shows the reload time and plays reload until the gun is loaded', () => {
    const world = flatWorld(44);
    const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 30 }, 0);
    const far = world.spawnSquad(1, 'en_billman', { x: 120, z: 86 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [far.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [gun.id], target: far.id });
    const shots = run(world, 3, (l) => l.some((x) => x.e.kind === 'shot'));
    expect(ofKind(shots, 'shot')).toHaveLength(1);
    run(world, 1);
    const crew = gun.soldiers.filter((s) => s.alive);
    for (const so of crew) {
      expect(so.action).toBe('reload');
      expect(so.reload).toBeGreaterThan(20);
      expect(so.reload).toBeLessThanOrEqual(38);
    }
  });
});

describe('suppression', () => {
  it('bullets passing close add suppression, which decays', () => {
    const world = flatWorld(45);
    const guns = world.spawnSquad(0, 'en_musketeer', { x: 120, z: 80 }, 0);
    const target = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 112 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'holdFire' });
    world.issue({ kind: 'attack', squadIds: [guns.id], target: target.id });
    const log = run(world, 6, (l) => l.filter((x) => x.e.kind === 'impact').length >= 6);
    expect(ofKind(log, 'impact').length).toBeGreaterThanOrEqual(6);
    const peak = target.suppression;
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThanOrEqual(6 * 0.04 + 1e-9);
    // The rear rank adds more suppression just after the first burst. Measure the silence after both.
    const rear = run(world, 2);
    expect(ofKind(rear, 'impact').length).toBeGreaterThan(0);
    const afterBoth = target.suppression;
    run(world, 2);
    expect(target.suppression).toBeLessThan(afterBoth);
  });
});
