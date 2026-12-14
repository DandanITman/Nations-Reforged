// Teams in combat (docs/TECH.md section 24.4): allies never target, strike, shoot or splash each other;
// the neutral side fights everyone; enemies on other teams still fight.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { RANGED } from '../../src/data/weapons';
import { hitChanceLabel } from '../../src/sim/combat';
import { poolHp } from '../../src/sim/combat/health';
import { launchFrom } from '../../src/sim/combat/projectiles';
import { combatStateOf } from '../../src/sim/combat/state';
import { World } from '../../src/sim/World';
import { ofKind, run } from './combatHelpers';
import { flatMap } from './helpers';

const TEAM_PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true, team: 1 },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false, team: 1 },
  { id: 2, name: 'C', nation: 'egypt', color: 0xe0b81f, isHuman: false, team: 2 },
  { id: 3, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true },
];

const teamWorld = (seed: number): World => new World(flatMap(240), { players: TEAM_PLAYERS, seed });

describe('teams in combat', () => {
  it('allies standing together never fight or shoot each other', () => {
    const world = teamWorld(1);
    const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    const b = world.spawnSquad(1, 'en_billman', { x: 100, z: 103 }, Math.PI);
    const archers = world.spawnSquad(1, 'en_longbowman', { x: 100, z: 140 }, Math.PI);
    const log = run(world, 15);
    expect(ofKind(log, 'swing')).toHaveLength(0);
    expect(ofKind(log, 'shot')).toHaveLength(0);
    expect(ofKind(log, 'death')).toHaveLength(0);
    expect(a.target).toBe(-1);
    expect(b.target).toBe(-1);
    expect(archers.target).toBe(-1);
    expect(hitChanceLabel(world, archers, a)).toBeNull();
    // An attack order on an ally is ignored.
    world.issue({ kind: 'attack', squadIds: [b.id], target: a.id });
    run(world, 2);
    expect(b.order.kind).not.toBe('attack');
  });

  it('enemies of another team fight', () => {
    const world = teamWorld(2);
    const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    const c = world.spawnSquad(2, 'eg_fatimid_guard', { x: 100, z: 106 }, Math.PI);
    const log = run(world, 15);
    expect(ofKind(log, 'swing').length).toBeGreaterThan(0);
    expect(a.target === c.id || c.target === a.id).toBe(true);
  });

  it('the neutral side is hostile to everyone', () => {
    const world = teamWorld(3);
    const n = world.spawnSquad(3, 'en_man_at_arms', { x: 100, z: 100 }, 0);
    const b = world.spawnSquad(1, 'en_billman', { x: 100, z: 106 }, Math.PI);
    const log = run(world, 15);
    expect(ofKind(log, 'swing').some((e) => world.squadOfSoldier(e.attacker)?.owner === 3)).toBe(true);
    expect(ofKind(log, 'swing').some((e) => world.squadOfSoldier(e.attacker)?.owner === 1)).toBe(true);
    expect(n.engaged || b.engaged || ofKind(log, 'death').length > 0).toBe(true);
  });

  it('fire pots burn enemies only, never allies', () => {
    const world = teamWorld(4);
    const ally = world.spawnSquad(1, 'en_billman', { x: 80, z: 100 }, 0);
    const enemy = world.spawnSquad(2, 'eg_fatimid_spear', { x: 160, z: 100 }, 0);
    ally.stance = 'holdFire';
    enemy.stance = 'holdFire';
    const cs = combatStateOf(world);
    const w = RANGED.firepot;
    const allyHp = poolHp(ally);
    const enemyHp = poolHp(enemy);
    for (let k = 0; k < 12; k++) {
      for (const sq of [ally, enemy]) {
        const so = sq.soldiers[k % sq.soldiers.length]!;
        const y = world.groundY(so.pos.x, so.pos.z);
        launchFrom(world, cs, 'firepot', w, 0, -1, null, -1, so.pos.x, y + 6, so.pos.z - 20, so.pos.x, y, so.pos.z, 1.5, null, null, 'miss');
      }
      run(world, 0.25);
    }
    run(world, 2);
    // HP lost from each squad's pool (round 13: burns hurt the pool, a death takes a man's whole chunk).
    expect(poolHp(ally)).toBe(allyHp);
    expect(poolHp(enemy)).toBeLessThan(enemyHp);
  });
});
