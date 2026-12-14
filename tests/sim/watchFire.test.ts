// Watch Fort arrows and burning men (play-test round 10, data/castle.ts, sim/forts/upgrades.ts,
// sim/combat/structureFire.ts stepWatchFire, sim/combat/burning.ts): the two upgrades and their
// refusals, a slitted watch tower shooting a small volley of tower arrows, fire arrows setting men
// alight, a burning man's wounds, spread and water, the same run twice, a replayed command record
// rebuilding the upgrades (saves replay commands), and the AI buying them.

import { describe, expect, it } from 'vitest';
import { hpPerMan } from '../../src/data/counters';
import { poolHp } from '../../src/sim/combat/health';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { BURN, PIECE_UPGRADES, WATCH_COST, WATCH_FIRE } from '../../src/data/castle';
import { Rng } from '../../src/core/rng';
import { worldHash } from '../../src/save/hash';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { EconCtx } from '../../src/sim/ai/economy/ctx';
import { Defense } from '../../src/sim/ai/economy/defense';
import { burningMen, ignite, isBurning } from '../../src/sim/combat/burning';
import { watchShots } from '../../src/sim/combat/structureFire';
import { upgradeOffers, upgradeProblem } from '../../src/sim/forts';
import { pieceUpgrades } from '../../src/sim/forts/upgradeState';
import { TerrainKind } from '../../src/sim/map/types';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, Command } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';
import { addBuilding, rich } from './fortsHelpers';

/** A finished Watch Fort of player 1 at (120, 120) in age `age`, rich. */
function watchFort(seed: number, age = 3): { world: World; fort: Building } {
  const world = flatWorld(seed);
  rich(world, 1);
  world.player(1).age = age;
  const fort = addBuilding(world, 'watch_fort', 1, -1, 120, 120);
  return { world, fort };
}

/** Buy `ids` in order on `fort`, each run to its end. */
function buy(world: World, fort: Building, ...ids: ('arrowSlits' | 'fireArrows')[]): void {
  for (const id of ids) {
    expect(upgradeProblem(world, 1, fort, id)).toBeNull();
    world.issue({ kind: 'upgradePiece', player: 1, building: fort.id, upgrade: id });
    run(world, PIECE_UPGRADES[id].time + 0.5);
  }
}

/** An enemy (player 0) spear squad `d` m north of the fort, holding its fire. */
function enemyAt(world: World, d: number, x = 120): number {
  const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x, z: 120 + d }, Math.PI);
  world.issue({ kind: 'setStance', squadIds: [sq.id], stance: 'holdFire' });
  return sq.id;
}

describe('watch fort upgrades', () => {
  it('offers arrow slits, then fire arrows (Medieval, after the slits), at their prices', () => {
    const { world, fort } = watchFort(41, 2);
    const offers = upgradeOffers(world, 1, fort);
    expect(offers.map((o) => o.id)).toEqual(['arrowSlits', 'fireArrows']);
    expect(offers[0]!.cost).toEqual(WATCH_COST.arrowSlits);
    expect(offers[1]!.cost).toEqual(WATCH_COST.fireArrows);
    expect(offers[0]!.problem).toBeNull();
    expect(offers[1]!.problem).toBe('Needs the Medieval Age');
    world.player(1).age = 3;
    expect(upgradeProblem(world, 1, fort, 'fireArrows')).toBe('Needs Arrow Slits');
    expect(upgradeProblem(world, 0, fort, 'arrowSlits')).toBe('Not yours');
    world.issue({ kind: 'upgradePiece', player: 1, building: fort.id, upgrade: 'arrowSlits' });
    run(world, 1);
    expect(upgradeProblem(world, 1, fort, 'fireArrows')).toBe('Busy with an upgrade');
    run(world, PIECE_UPGRADES.arrowSlits.time);
    expect(pieceUpgrades(world, fort)?.slits).toBe(true);
    expect(upgradeProblem(world, 1, fort, 'arrowSlits')).toBe('Already built');
    expect(upgradeProblem(world, 1, fort, 'fireArrows')).toBeNull();
  });

  it('pays the price at the order', () => {
    const { world, fort } = watchFort(42, 1);
    const before = { ...world.player(1).resources };
    world.issue({ kind: 'upgradePiece', player: 1, building: fort.id, upgrade: 'arrowSlits' });
    run(world, 0.1);
    expect(before.timber - world.player(1).resources.timber).toBe(WATCH_COST.arrowSlits.timber);
    expect(before.stone - world.player(1).resources.stone).toBe(WATCH_COST.arrowSlits.stone);
  });
});

describe('watch fort arrows', () => {
  it('shoots nothing without slits', () => {
    const { world, fort } = watchFort(43);
    enemyAt(world, 30);
    const log = run(world, 30);
    expect(ofKind(log, 'structureShot').filter((s) => s.building === fort.id)).toHaveLength(0);
  });

  it('with slits shoots about 2 tower arrows every 6 s at men in range, and stops when razed', () => {
    const { world, fort } = watchFort(44);
    buy(world, fort, 'arrowSlits');
    expect(watchShots(world, fort)).toBe(WATCH_FIRE.shots);
    enemyAt(world, 30);
    const log = run(world, 60);
    const shots = ofKind(log, 'structureShot').filter((s) => s.building === fort.id);
    expect(shots.every((s) => s.weapon === 'tower_bow')).toBe(true);
    const expected = (60 / WATCH_FIRE.period) * WATCH_FIRE.shots;
    expect(shots.length).toBeGreaterThanOrEqual(expected * 0.7);
    expect(shots.length).toBeLessThanOrEqual(expected * 1.3);
    razeBuilding(world, fort);
    const after = run(world, 10);
    expect(ofKind(after, 'structureShot').filter((s) => s.building === fort.id)).toHaveLength(0);
    expect(pieceUpgrades(world, fort)).toBeUndefined();
  });

  it('does not shoot past tower bow range', () => {
    const { world, fort } = watchFort(45);
    buy(world, fort, 'arrowSlits');
    enemyAt(world, 80);
    const log = run(world, 20);
    expect(ofKind(log, 'structureShot').filter((s) => s.building === fort.id)).toHaveLength(0);
  });

  it('fire arrows fly flaming and set men alight; plain arrows never do', () => {
    const flaming = (fire: boolean): { flagged: boolean; lit: boolean; fireHurt: number } => {
      // Seed 47 (round 13): with the HP pool about half the arrows that strike kill, and only the others
      // can light a man (BURN.ignite); seed 46 drew no fire in the 180 s.
      const { world, fort } = watchFort(47);
      buy(world, fort, ...(fire ? (['arrowSlits', 'fireArrows'] as const) : (['arrowSlits'] as const)));
      enemyAt(world, 25);
      let flagged = false;
      let lit = false;
      const log = run(world, 180, () => {
        if (world.projectiles.some((p) => p.fire === true)) flagged = true;
        if (burningMen(world).length > 0) lit = true;
        return false;
      });
      const fireHurt = ofKind(log, 'wound').filter((e) => e.cause === 'fire').length + ofKind(log, 'death').filter((e) => e.cause === 'fire').length;
      return { flagged, lit, fireHurt };
    };
    const plain = flaming(false);
    expect(plain).toEqual({ flagged: false, lit: false, fireHurt: 0 });
    const hot = flaming(true);
    expect(hot.flagged).toBe(true);
    expect(hot.lit).toBe(true);
    expect(hot.fireHurt).toBeGreaterThan(0);
  });

  it('runs the same way twice (watch fire and burning use the world rng only)', () => {
    const one = (): string => {
      const { world, fort } = watchFort(47);
      buy(world, fort, 'arrowSlits', 'fireArrows');
      const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 200 }, Math.PI);
      world.issue({ kind: 'attackMove', squadIds: [sq.id], target: { x: 120, z: 128 }, facing: null, frontage: null });
      run(world, 60);
      return JSON.stringify(worldHash(world));
    };
    expect(one()).toBe(one());
  });
});

describe('burning men', () => {
  it('a burning man is wounded or killed by fire within a few seconds, then goes out', () => {
    const world = flatWorld(48);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const men = sq.soldiers.slice(0, 20);
    for (const so of men) expect(ignite(world, so, sq)).toBe(true);
    // Already burning: no second fire.
    expect(ignite(world, men[0]!, sq)).toBe(false);
    expect(isBurning(world, men[0]!.id)).toBe(true);
    const log = run(world, BURN.duration + 0.2);
    // 5 rolls at 30%, each half a man's HP off the pool (round 13): about 0.75 of a man per burning man.
    const lost = (sq.soldiers.length * hpPerMan(sq.type) - poolHp(sq)) / hpPerMan(sq.type);
    expect(lost).toBeGreaterThanOrEqual(0.4 * men.length);
    expect(ofKind(log, 'death').some((e) => e.cause === 'fire')).toBe(true);
    for (const e of ofKind(log, 'wound')) expect(e.cause).toBe('fire');
    // The first men are out; any lit later by spreading burn out too.
    for (const so of men) expect(isBurning(world, so.id)).toBe(false);
    run(world, BURN.duration * 3);
    expect(burningMen(world)).toHaveLength(0);
  });

  it('spreads now and then to a man of the same squad', () => {
    const world = flatWorld(49);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const lit = new Set<number>();
    for (const so of sq.soldiers.slice(0, 10)) {
      ignite(world, so, sq);
      lit.add(so.id);
    }
    let spread = false;
    run(world, BURN.duration + 0.2, () => {
      if (burningMen(world).some((m) => !lit.has(m.so.id))) spread = true;
      return false;
    });
    expect(spread).toBe(true);
  });

  it('water puts a burning man out, and a man in water does not catch', () => {
    const world = flatWorld(50);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const so = sq.soldiers[0]!;
    expect(ignite(world, so, sq)).toBe(true);
    // Flood the ground under the squad.
    const map = world.map;
    for (let iz = 0; iz < map.hd; iz++) {
      for (let ix = 0; ix < map.hw; ix++) {
        const x = ix * map.heightRes;
        const z = iz * map.heightRes;
        if (Math.abs(x - 60) < 20 && Math.abs(z - 60) < 20) map.kinds[iz * map.hw + ix] = TerrainKind.Shallow;
      }
    }
    run(world, 0.1);
    expect(isBurning(world, so.id)).toBe(false);
    expect(ignite(world, sq.soldiers[1]!, sq)).toBe(false);
  });
});

describe('save by replay', () => {
  it('a replayed command record rebuilds the upgrades and the same match', () => {
    const setup = (): { world: World; fort: Building } => {
      const s = watchFort(51);
      s.world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 150 }, Math.PI);
      return s;
    };
    const a = setup();
    a.world.recorder = [];
    a.world.issue({ kind: 'upgradePiece', player: 1, building: a.fort.id, upgrade: 'arrowSlits' });
    run(a.world, PIECE_UPGRADES.arrowSlits.time + 1);
    a.world.issue({ kind: 'upgradePiece', player: 1, building: a.fort.id, upgrade: 'fireArrows' });
    run(a.world, PIECE_UPGRADES.fireArrows.time + 20);
    const record = a.world.recorder;
    expect(record.filter((r) => r.cmd.kind === 'upgradePiece')).toHaveLength(2);

    const b = setup();
    let k = 0;
    while (b.world.tick < a.world.tick) {
      while (k < record.length && record[k]!.tick === b.world.tick) b.world.issue(record[k++]!.cmd as Command);
      b.world.step();
    }
    const u = pieceUpgrades(b.world, b.fort);
    expect(u?.slits).toBe(true);
    expect(u?.fireArrows).toBe(true);
    expect(worldHash(b.world)).toEqual(worldHash(a.world));
  });
});

describe('AI', () => {
  it('buys arrow slits, then fire arrows, for its own watch fort when it can pay', () => {
    const { world, fort } = watchFort(52);
    // The AI player here is player 1 (it owns the fort).
    const ctx = new EconCtx(world, 1, PERSONALITY.england, { ...DIFFICULTY.hard, slip: 0 }, new Rng(5), newBlackboard());
    const def = new Defense();
    const issued: string[] = [];
    const issue = world.issue.bind(world);
    world.issue = (cmd): void => {
      if (cmd.kind === 'upgradePiece') issued.push(cmd.upgrade);
      issue(cmd);
    };
    for (let k = 0; k < 3; k++) {
      ctx.begin(1);
      def.watchArrows(ctx);
      run(world, 31);
    }
    expect(issued).toEqual(['arrowSlits', 'fireArrows']);
    expect(pieceUpgrades(world, fort)?.fireArrows).toBe(true);
  });
});
