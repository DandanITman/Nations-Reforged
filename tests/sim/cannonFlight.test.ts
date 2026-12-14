// Play-test round 12 ("i see cannons shooting but no balls flying"): a field gun's ball flies at
// 100 m/s so its flight can be followed, and it strikes where and when it lands.

import { describe, expect, it } from 'vitest';
import { RANGED } from '../../src/data/weapons';
import { aimRoundShot } from '../../src/sim/combat/artillery';
import { SHOT_LOW } from '../../src/sim/combat/constants';
import { flightTime } from '../../src/sim/combat/projectiles';
import { combatStateOf } from '../../src/sim/combat/state';
import { firstTime, flatWorld, ofKind, run } from './combatHelpers';

describe('round shot flight (play-test round 12)', () => {
  it('a field gun ball takes most of a second to full range, a bombard ball a little more', () => {
    expect(flightTime('roundshot', RANGED.cannon.range, RANGED.cannon.speed)).toBeGreaterThan(0.65);
    expect(flightTime('roundshot', RANGED.cannon.range, RANGED.cannon.speed)).toBeLessThan(0.8);
    expect(flightTime('roundshot', RANGED.bombard.range, RANGED.bombard.speed)).toBeGreaterThan(0.7);
  });

  it('the ball lands at its aim point when its flight time is up, flying low enough to plough', () => {
    const world = flatWorld(31);
    const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 40 }, 0);
    world.issue({ kind: 'setStance', squadIds: [gun.id], stance: 'holdFire' });
    run(world, 0.1);
    const cs = combatStateOf(world);
    const t0 = world.time;
    aimRoundShot(world, cs, gun, gun.soldiers[0]!, RANGED.cannon, 120, 41.4, 120, 111);
    const p = world.projectiles[0]!;
    let top = 0;
    const log = run(world, 2, (l) => {
      if (world.projectiles.length > 0) top = Math.max(top, p.y - world.groundY(p.x, p.z));
      return ofKind(l, 'bounce').length > 0;
    });
    const bounce = ofKind(log, 'bounce')[0]!;
    expect(bounce).toBeDefined();
    // 69.6 m at 100 m/s: 0.70 s, to the tick (0.05 s).
    expect(firstTime(log, 'bounce') - t0).toBeGreaterThan(0.65);
    expect(firstTime(log, 'bounce') - t0).toBeLessThan(0.76);
    expect(bounce.z).toBeGreaterThan(109);
    expect(bounce.z).toBeLessThan(116);
    // Still a flat shot: it never rises out of the height where it strikes men.
    expect(top).toBeLessThan(SHOT_LOW);
  });
});
