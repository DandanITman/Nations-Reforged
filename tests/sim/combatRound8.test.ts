// Play-test round 8 combat balance (docs/feedback8-notes.md, combat-balance): shorter bows and engines,
// shields that stop most arrows (shield walls more), musket volleys that drop several men with balls
// that go on into the man behind, round shot that ploughs a file and rolls on, and melee that can
// close on archers.

import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { RANGED } from '../../src/data/weapons';
import { hitChanceLabel } from '../../src/sim/combat';
import { aimRoundShot } from '../../src/sim/combat/artillery';
import { combatStateOf } from '../../src/sim/combat/state';
import { HIT, inShieldWall } from '../../src/sim/combat/tables';
import type { Squad } from '../../src/sim/types';
import { aliveOf, flatWorld, ofKind, run } from './combatHelpers';

const costOf = (id: string): number => Object.values(getUnitType(id).cost).reduce((a, b) => a + (b ?? 0), 0);

/** Men a squad lost to death or wound in the log. */
const lossesOf = (log: ReturnType<typeof run>, sq: Squad): number =>
  ofKind(log, 'death').filter((e) => e.squad === sq.id).length + ofKind(log, 'wound').filter((e) => e.squad === sq.id).length;

describe('ranges (Rise of Nations ratios)', () => {
  it('foot bows shoot about as far as infantry see; slings, horse bows and short bows less; towers and engines farther', () => {
    const bows = ['yumi', 'composite', 'longbow', 'shortbow', 'horsebow', 'sling'] as const;
    for (const id of bows) expect(RANGED[id].range).toBeLessThanOrEqual(45);
    expect(RANGED.longbow.range).toBe(Math.max(...bows.map((b) => RANGED[b].range)));
    expect(RANGED.horsebow.range / RANGED.yumi.range).toBeCloseTo(0.8, 1);
    expect(RANGED.sling.range / RANGED.yumi.range).toBeLessThan(0.75);
    // Towers a little past field bows (height); engines 1.3 to 1.9 times a tower, so a siege works outside the arrows.
    expect(RANGED.tower_bow.range).toBeGreaterThan(RANGED.longbow.range);
    expect(RANGED.tower_bow.range).toBeLessThan(RANGED.longbow.range * 1.25);
    for (const id of ['great_crossbow', 'stone_thrower', 'trebuchet', 'warwolf', 'bombard', 'cannon'] as const) {
      expect(RANGED[id].range / RANGED.tower_bow.range).toBeGreaterThan(1.3);
      expect(RANGED[id].range / RANGED.tower_bow.range).toBeLessThan(1.9);
    }
    expect(RANGED.cannon.canisterRange).toBeLessThan(RANGED.cannon.range * 0.5);
  });
});

describe('shields against arrows', () => {
  it('a formed, standing squad with large shields is a shield wall; moving or in a melee it is not', () => {
    const world = flatWorld(81);
    const wall = world.spawnSquad(1, 'eg_tower_shield', { x: 120, z: 120 }, Math.PI);
    const bare = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 60, z: 120 }, Math.PI);
    run(world, 2);
    expect(inShieldWall(wall, wall.soldiers[0]!, world.time)).toBe(true);
    expect(inShieldWall(bare, bare.soldiers[0]!, world.time)).toBe(false);
    world.issue({ kind: 'move', squadIds: [wall.id], target: { x: 120, z: 60 }, facing: null, frontage: null });
    run(world, 1);
    expect(inShieldWall(wall, wall.soldiers[0]!, world.time)).toBe(false);
  });

  it('archers do clearly less to a large-shield squad than to the same squad without shields', () => {
    let shielded = 0;
    let bare = 0;
    for (const seed of [82, 83, 84]) {
      for (const type of ['eg_tower_shield', 'jp_yari_ashigaru']) {
        const world = flatWorld(seed);
        const archers = world.spawnSquad(0, 'eg_composite_archer', { x: 120, z: 60 }, 0);
        // Spearmen with the same armour, men and spacing; one with large shields, one without. They face the archers.
        const target = world.spawnSquad(1, type, { x: 120, z: 92 }, Math.PI);
        world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
        world.issue({ kind: 'attack', squadIds: [archers.id], target: target.id });
        const log = run(world, 60);
        expect(ofKind(log, 'shot').filter((s) => s.squad === archers.id).length).toBeGreaterThan(40);
        const lost = lossesOf(log, target);
        if (type === 'eg_tower_shield') {
          shielded += lost;
          expect(ofKind(log, 'impact').filter((i) => i.result === 'shield').length).toBeGreaterThan(10);
        } else bare += lost;
      }
    }
    expect(bare).toBeGreaterThan(10);
    expect(shielded).toBeLessThan(bare * 0.4);
  });

  it('the hit chance label reads lower on large shields facing the archers', () => {
    const world = flatWorld(85);
    const archers = world.spawnSquad(0, 'eg_composite_archer', { x: 120, z: 60 }, 0);
    const shields = world.spawnSquad(1, 'eg_tower_shield', { x: 100, z: 75 }, Math.PI);
    const bare = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 140, z: 75 }, Math.PI);
    for (const s of [shields, bare]) world.issue({ kind: 'setStance', squadIds: [s.id], stance: 'holdFire' });
    archers.stance = 'holdFire';
    run(world, 1);
    const rank = { Low: 0, Medium: 1, High: 2 };
    const a = hitChanceLabel(world, archers, shields);
    const b = hitChanceLabel(world, archers, bare);
    expect(a).toBe('Low');
    expect(rank[b!]).toBeGreaterThan(rank[a!]);
  });
});

describe('musket volleys', () => {
  it('a 12-man musket squad volleying into a packed line drops several men; each ball strikes one man at most (round 13)', () => {
    let deaths = 0;
    for (const seed of [86, 87, 88]) {
      const world = flatWorld(seed);
      const guns = world.spawnSquad(0, 'eg_tufekci', { x: 120, z: 80 }, 0);
      // A packed spear block 2 ranks deep, 22 m off.
      const line = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 104 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [line.id], stance: 'holdFire' });
      world.issue({ kind: 'attack', squadIds: [guns.id], target: line.id });
      // Both ranks fire once (the second one cadence, about 4.5 s, after the first: play-test round 12).
      const log = run(world, 7.5);
      const shots = ofKind(log, 'shot').filter((s) => s.squad === guns.id);
      expect(shots.length).toBeGreaterThanOrEqual(10);
      expect(shots.length).toBeLessThanOrEqual(12);
      deaths += ofKind(log, 'death').filter((d) => d.squad === line.id).length;
      // Round 13: one hit roll per ball, no pass-on; a ball strikes at most one man.
      const ids = new Set(shots.map((s) => s.projectile));
      const per = new Map<number, number>();
      for (const i of ofKind(log, 'impact')) if (ids.has(i.projectile) && i.target >= 0) per.set(i.projectile, (per.get(i.projectile) ?? 0) + 1);
      for (const n of per.values()) expect(n).toBe(1);
    }
    // About 5 or more men dead per 12-ball volley of the squad.
    expect(deaths / 3).toBeGreaterThanOrEqual(4.5);
  });

  it('per cost, more kills than bows on unshielded men, and far more on large shields (play-test round 9)', () => {
    // Kills per 100 resources in 20 s (before the bows empty the block).
    const kills = (shooter: string, target: string): number => {
      let n = 0;
      for (const seed of [89, 90]) {
        const world = flatWorld(seed);
        const s = world.spawnSquad(0, shooter, { x: 120, z: 80 }, 0);
        const line = world.spawnSquad(1, target, { x: 120, z: 106 }, Math.PI);
        world.issue({ kind: 'setStance', squadIds: [line.id], stance: 'holdFire' });
        world.issue({ kind: 'attack', squadIds: [s.id], target: line.id });
        run(world, 20);
        n += line.soldiers.length - aliveOf(world, line.id);
      }
      return (n * 100) / costOf(shooter);
    };
    const gunsBare = kills('eg_tufekci', 'jp_yari_ashigaru');
    const bowsBare = kills('eg_composite_archer', 'jp_yari_ashigaru');
    // Play-test round 16b (guns): on bare, light foot bows and guns are about even per cost (archers thin
    // light foot, GDD 9.1; was guns ahead by 1.1). The gun's job is armour and shields, below.
    expect(gunsBare).toBeGreaterThan(bowsBare * 0.8);
    const gunsShield = kills('eg_tufekci', 'eg_tower_shield');
    const bowsShield = kills('eg_composite_archer', 'eg_tower_shield');
    expect(gunsShield).toBeGreaterThan(bowsShield * 1.5);
    // Round 16b: and far more on heavy armour (a ball loses 7 percent to plate, an arrow about half).
    const gunsPlate = kills('eg_tufekci', 'jp_samurai');
    const bowsPlate = kills('eg_composite_archer', 'jp_samurai');
    expect(gunsPlate).toBeGreaterThan(bowsPlate * 1.5);
  });
});

describe('round shot', () => {
  it('ploughs down a file killing several, an impact for each man in order, then rolls on and stops', () => {
    let deaths = 0;
    for (const seed of [91, 92, 93]) {
      const world = flatWorld(seed);
      const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 40 }, 0);
      const col = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 100 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [gun.id], stance: 'holdFire' });
      world.issue({ kind: 'setStance', squadIds: [col.id], stance: 'standGround' });
      // A column 2 files wide, 8 men deep, end on to the gun.
      world.issue({ kind: 'move', squadIds: [col.id], target: { x: 120, z: 100 }, facing: Math.PI, frontage: 1 });
      run(world, 30, () => !col.moving);
      const file = col.soldiers.filter((s) => s.alive && Math.abs(s.pos.x - col.soldiers[0]!.pos.x) < 0.3);
      expect(file.length).toBeGreaterThanOrEqual(6);
      const cs = combatStateOf(world);
      const mx = gun.gun!.pos.x;
      const mz = gun.gun!.pos.z + 1.4;
      // Aimed to land just short of the file's head, down the line of it.
      const head = file.reduce((a, b) => (a.pos.z < b.pos.z ? a : b));
      // Round 13: the hit roll is made at the gun (fireRoundShot); this ball is marked as a hit on the column.
      aimRoundShot(world, cs, gun, gun.soldiers[0]!, RANGED.cannon, mx, mz, head.pos.x, head.pos.z - 3, col, HIT);
      const pid = world.projectiles[world.projectiles.length - 1]!.id;
      let rolled = 0;
      let seq = world.events.lastSeq;
      const log: { kind: string; target?: number; z?: number; result?: string }[] = [];
      for (let t = 0; t < 20 * 8; t++) {
        world.step();
        const p = world.projectiles.find((q) => q.id === pid);
        if (p !== undefined && p.vy === 0 && Math.abs(p.y - world.groundY(p.x, p.z)) < 1e-6) rolled++;
        seq = world.events.forEachSince(seq, (e) => {
          if (e.kind === 'impact' && e.projectile === pid) log.push({ kind: 'impact', target: e.target, z: e.z, result: e.result });
          if (e.kind === 'death' && e.cause === 'roundshot') log.push({ kind: 'death', target: e.soldier });
          if (e.kind === 'bounce' && e.projectile === pid) log.push({ kind: 'bounce' });
        });
      }
      expect(world.projectiles.some((q) => q.id === pid)).toBe(false);
      const men = log.filter((l) => l.kind === 'impact' && l.target! >= 0);
      const dead = log.filter((l) => l.kind === 'death');
      deaths += dead.length;
      // Every death has its impact first, and the impacts run along the ball's path (away from the gun).
      for (const d of dead) {
        const i = log.findIndex((l) => l.kind === 'impact' && l.target === d.target);
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThan(log.indexOf(d));
      }
      for (let k = 1; k < men.length; k++) expect(men[k]!.z!).toBeGreaterThanOrEqual(men[k - 1]!.z! - 1.5);
      expect(men.filter((m) => m.result === 'kill').length).toBe(dead.length);
      // It bounced, rolled a while on the ground, and its last event is the ground impact where it stopped.
      expect(log.some((l) => l.kind === 'bounce')).toBe(true);
      expect(rolled).toBeGreaterThan(2);
      expect(log.filter((l) => l.kind === 'impact').at(-1)!.target).toBe(-1);
    }
    expect(deaths / 3).toBeGreaterThanOrEqual(3);
  });

  it('canister up close is a deadly cone', () => {
    let dead = 0;
    for (const seed of [94, 95]) {
      const world = flatWorld(seed);
      const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 40 }, 0);
      const near = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 58 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [near.id], stance: 'holdFire' });
      world.issue({ kind: 'attack', squadIds: [gun.id], target: near.id });
      const log = run(world, 12, (l) => l.some((x) => x.e.kind === 'canister'));
      run(world, 0.1, undefined, log);
      expect(ofKind(log, 'canister')).toHaveLength(1);
      dead += ofKind(log, 'death').filter((d) => d.cause === 'canister').length;
    }
    expect(dead / 2).toBeGreaterThanOrEqual(4);
  });
});

describe('melee against archers', () => {
  it('a melee squad of the same cost charging archers from their full range reaches them and wins', () => {
    expect(Math.abs(costOf('jp_sakimori_guard') - costOf('jp_yumi_archer'))).toBeLessThanOrEqual(10);
    let wins = 0;
    for (const seed of [96, 97, 98]) {
      const world = flatWorld(seed);
      const archers = world.spawnSquad(0, 'jp_yumi_archer', { x: 120, z: 60 }, 0);
      // The spearmen's front stands at the bow's full range.
      const spears = world.spawnSquad(1, 'jp_sakimori_guard', { x: 120, z: 60 + RANGED.yumi.range + 2 }, Math.PI);
      world.issue({ kind: 'attack', squadIds: [archers.id], target: spears.id });
      world.issue({ kind: 'attack', squadIds: [spears.id], target: archers.id });
      const log = run(world, 300, (l) => l.some((x) => x.e.kind === 'squadDestroyed'));
      const shots = ofKind(log, 'shot').filter((s) => s.squad === archers.id).length;
      expect(shots).toBeGreaterThan(10);
      // They reached the archers and fought hand to hand.
      expect(ofKind(log, 'swing').some((s) => world.squadOfSoldier(s.attacker)?.id === spears.id)).toBe(true);
      if (archers.destroyed && !spears.destroyed) wins++;
    }
    expect(wins).toBe(3);
  });
});
