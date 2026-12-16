import { describe, expect, it } from 'vitest';
import { ctx, fillCtx } from '../../src/sim/armies/ctx';
import { formLine } from '../../src/sim/armies/deploy';
import { beginTold } from '../../src/sim/armies/drive';
import { armiesOf, startTick } from '../../src/sim/armies/state';
import { squadCombatOf } from '../../src/sim/combat/state';
import type { Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';

function attackArea(world: World, squad: Squad) {
  world.vision.revealAll = true;
  world.issue({ kind: 'createArmy', player: 0, squadIds: [squad.id] });
  world.step();
  const army = world.armies[0]!;
  world.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'attackRegion', x: 160, z: 180, r: 80 } });
  return army;
}

describe('Army firing positions', () => {
  it('a field gun fires from its position even with a higher priority target out of range', () => {
    const w = flatWorld(19, 400);
    const gun = w.spawnSquad(0, 'jp_kunikuzushi', { x: 150, z: 150 }, 0);
    const near = w.spawnSquad(1, 'en_billman', { x: 150, z: 205 }, Math.PI);
    near.stance = 'standGround';
    w.spawnSquad(1, 'jp_taisho', { x: 232, z: 150 }, Math.PI).stance = 'standGround';
    attackArea(w, gun);
    const shots = ofKind(run(w, 20), 'shot').filter(e => e.squad === gun.id);
    expect(shots.length).toBeGreaterThan(0);
    expect(gun.order).toMatchObject({ kind: 'attack', target: near.id });
    expect(Math.hypot(gun.anchor.x - 150, gun.anchor.z - 150)).toBeLessThan(1);
  });

  it.each([false, true])('reforming leaves a deployed gun firing until the target is gone (stand ground %s)', stand => {
    const w = flatWorld(19, 400);
    const gun = w.spawnSquad(0, 'jp_kunikuzushi', { x: 150, z: 150 }, 0);
    const enemy = w.spawnSquad(1, 'en_billman', { x: 150, z: 205 }, Math.PI);
    enemy.stance = 'standGround';
    const army = attackArea(w, gun);
    if (stand) w.issue({ kind: 'setStance', squadIds: [gun.id], stance: 'standGround' });
    run(w, 3);
    const form = () => {
      const st = armiesOf(w);
      startTick(w, st);
      expect(fillCtx(w, st, army, st.brains.get(army.id)!)).toBe(true);
      beginTold();
      return formLine(ctx, 150, 134, 0);
    };
    expect(gun.target).toBe(enemy.id);
    expect(gun.order.kind).toBe(stand ? 'hold' : 'attack');
    expect(form()).toBe(true);
    expect(gun.order.kind).toBe(stand ? 'hold' : 'attack');
    enemy.destroyed = true;
    expect(form()).toBe(false);
    expect(gun.order.kind).toBe('move');
  });

  it.each([false, true])('archers back away only when Skirmish was chosen (chosen %s)', skirmish => {
    const w = flatWorld(11, 400);
    const archers = w.spawnSquad(0, 'jp_bushi_archer', { x: 150, z: 150 }, 0);
    const enemy = w.spawnSquad(1, 'en_billman', { x: 150, z: 180 }, Math.PI);
    attackArea(w, archers);
    if (skirmish) w.issue({ kind: 'setStance', squadIds: [archers.id], stance: 'skirmish' });
    w.issue({ kind: 'attack', squadIds: [enemy.id], target: archers.id });
    run(w, 9);
    expect(archers.stance === 'skirmish').toBe(skirmish);
    expect(squadCombatOf(archers).skirmishAt > 0).toBe(skirmish);
  });
});
