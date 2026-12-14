// Regression tests from the milestone 2 combat review: rank volleys with a short rear rank,
// reload clips that resume after an interruption, re-targeting an approach, Hold Fire squads
// under an attack order, and round shot suppression counted once per squad.

import { describe, expect, it } from 'vitest';
import { RANGED } from '../../src/data/weapons';
import { aimRoundShot } from '../../src/sim/combat/artillery';
import { killSoldier, woundSoldier } from '../../src/sim/combat/damage';
import { combatStateOf, squadCombatOf } from '../../src/sim/combat/state';
import type { Squad } from '../../src/sim/types';
import { flatWorld, ofKind, run, type Logged } from './combatHelpers';

function centroid(sq: Squad): { x: number; z: number } {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    x += so.pos.x;
    z += so.pos.z;
    n++;
  }
  return { x: x / n, z: z / n };
}

/** Shot times grouped into volleys (shots less than 1 s apart): [start time, shots]. */
function volleys(log: Logged[]): [number, number][] {
  const out: [number, number][] = [];
  for (const l of log) {
    if (l.e.kind !== 'shot') continue;
    const last = out[out.length - 1];
    if (last !== undefined && l.time - last[0] < 1) last[1]++;
    else out.push([l.time, 1]);
  }
  return out;
}

describe('rank volley', () => {
  it('a short rear rank does not stall the next volley', () => {
    const world = flatWorld(50, 300);
    const guns = world.spawnSquad(0, 'jp_teppo_ashigaru', { x: 150, z: 80 }, 0);
    const target = world.spawnSquad(1, 'en_man_at_arms', { x: 150, z: 108 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [guns.id], target: target.id });
    run(world, 0.05);
    // 11 men in 6 files leave a short rear rank.
    killSoldier(world, combatStateOf(world), guns.soldiers[11]!, guns, null, 'melee', 150, 70, 0.3);
    const v = volleys(run(world, 45));
    expect(v.length).toBeGreaterThanOrEqual(2);
    expect(v[1]![0] - v[0]![0]).toBeLessThan(1.6);
    expect(v[1]![1]).toBeGreaterThanOrEqual(4);
  });
});

describe('reload clips', () => {
  it('a musketeer flinching mid-reload goes back to reloading', () => {
    const world = flatWorld(51);
    const guns = world.spawnSquad(0, 'en_musketeer', { x: 120, z: 80 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 110 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [guns.id], target: target.id });
    const log = run(world, 10, (l) => l.some((x) => x.e.kind === 'shot'));
    const shot = ofKind(log, 'shot')[0]!;
    run(world, 1);
    const so = world.soldier(shot.shooter)!;
    expect(so.action).toBe('reload');
    woundSoldier(world, combatStateOf(world), so, guns, null, 'arrow', 120, 120, 0.2);
    expect(so.action).toBe('hit');
    run(world, 0.6);
    expect(so.reload).toBeGreaterThan(5);
    expect(so.action).toBe('reload');
    // The clip ends when the reload does (to within a tick).
    expect(Math.abs(world.time + so.reload - (so.actionStart + so.actionDur))).toBeLessThan(0.11);
  });

  it('a gun crewman back from a flinch helps load the gun again', () => {
    const world = flatWorld(52);
    const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 30 }, 0);
    const far = world.spawnSquad(1, 'en_billman', { x: 120, z: 30 + 0.8 * RANGED.cannon.range }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [far.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [gun.id], target: far.id });
    run(world, 5, (l) => l.some((x) => x.e.kind === 'shot'));
    run(world, 1);
    const so = gun.soldiers.find((s) => s.alive && s.action === 'reload')!;
    expect(so).toBeDefined();
    woundSoldier(world, combatStateOf(world), so, gun, null, 'arrow', 120, 60, 0.2);
    expect(so.action).toBe('hit');
    run(world, 0.6);
    expect(so.action).toBe('reload');
  });
});

describe('attack orders', () => {
  it('a new target replaces the approach to the old one at once', () => {
    const world = flatWorld(53, 300);
    const a = world.spawnSquad(0, 'jp_sohei', { x: 150, z: 40 }, 0);
    const x = world.spawnSquad(1, 'en_billman', { x: 100, z: 160 }, Math.PI);
    const y = world.spawnSquad(1, 'en_billman', { x: 200, z: 160 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [x.id, y.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [a.id], target: x.id });
    run(world, 5);
    expect(a.path.length).toBeGreaterThan(0);
    world.issue({ kind: 'attack', squadIds: [a.id], target: y.id });
    run(world, 0.05);
    const end = a.path[a.path.length - 1]!;
    const yc = centroid(y);
    expect(Math.hypot(end.x - yc.x, end.z - yc.z)).toBeLessThan(3);
    // The squad heads for its new target from now on.
    const d0 = Math.hypot(a.anchor.x - yc.x, a.anchor.z - yc.z);
    run(world, 3);
    expect(Math.hypot(a.anchor.x - yc.x, a.anchor.z - yc.z)).toBeLessThan(d0 - 2);
  });

  it('a Hold Fire squad under an attack order still strikes in melee', () => {
    const world = flatWorld(54);
    const a = world.spawnSquad(0, 'en_man_at_arms', { x: 120, z: 80 }, 0);
    const b = world.spawnSquad(1, 'eg_fatimid_guard', { x: 120, z: 104 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [a.id, b.id], stance: 'holdFire' });
    world.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
    const log = run(world, 30);
    const mine = ofKind(log, 'swing').filter((s) => world.squadOfSoldier(s.attacker) === a);
    expect(mine.length).toBeGreaterThan(5);
  });
});

describe('round shot suppression', () => {
  it('counts once per squad per ball, even with other fire landing in between', () => {
    const world = flatWorld(55);
    const gun = world.spawnSquad(0, 'en_saker', { x: 150, z: 30 }, 0);
    // Side-on to the line of fire: the ball runs along the block for several ticks.
    const x = world.spawnSquad(1, 'en_billman', { x: 153, z: 120 }, Math.PI / 2);
    world.issue({ kind: 'setStance', squadIds: [gun.id], stance: 'holdFire' });
    world.issue({ kind: 'setStance', squadIds: [x.id], stance: 'standGround' });
    run(world, 0.05);
    const cs = combatStateOf(world);
    // The ball passes 1.7 m and more beside the spearmen: no hits, but low and close enough to suppress.
    aimRoundShot(world, cs, gun, gun.soldiers[0]!, RANGED.cannon, 150, 31.4, 150, 200);
    let peak = 0;
    for (let t = 0; t < 30; t++) {
      // Other fire (an arrow, a bullet) touched the squad since the last tick.
      squadCombatOf(x).suppressedBy = -99;
      world.step();
      peak = Math.max(peak, x.suppression);
    }
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThanOrEqual(0.15 + 1e-9);
    expect(x.soldiers.every((s) => s.alive)).toBe(true);
  });
});
