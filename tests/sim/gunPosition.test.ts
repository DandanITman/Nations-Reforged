import { describe, expect, it } from 'vitest';
import { RANGED } from '../../src/data/weapons';
import { flatWorld, ofKind, run } from './combatHelpers';
import { addBuilding, makeWorld, shapedMap } from './fortsHelpers';

describe('Crews keep a firing position under direct attack orders', () => {
  it.each(['en_saker', 'en_bombard', 'en_ballista'])('%s fires near maximum range without packing up', type => {
    const world = flatWorld(12);
    const gun = world.spawnSquad(0, type, { x: 120, z: 40 }, 0);
    const range = RANGED[gun.type.ranged!].range;
    const target = world.spawnSquad(1, 'jp_samurai', { x: 120, z: 40 + range - 1 }, Math.PI);
    target.stance = 'holdFire';
    world.issue({ kind: 'attack', squadIds: [gun.id], target: target.id });
    const shots = ofKind(run(world, 3), 'shot');
    expect(gun.anchor).toEqual({ x: 120, z: 40 });
    expect(gun.gun!.deployed).toBe(true);
    expect(shots.some(s => s.squad === gun.id)).toBe(true);
  });

  it('closes with a distant target once and keeps setup progress when switching to another in range', () => {
    const world = flatWorld(13);
    const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 40 }, 0);
    const far = world.spawnSquad(1, 'jp_samurai', { x: 120, z: 160 }, Math.PI);
    far.stance = 'holdFire';
    world.issue({ kind: 'attack', squadIds: [gun.id], target: far.id });
    const piece = gun.gun!;
    run(world, 50, () => !piece.deployed && piece.setupLeft < 2);
    expect(gun.anchor.z).toBeGreaterThan(40);
    expect(gun.path).toHaveLength(0);
    expect(piece.deployed).toBe(false);
    const stand = { ...gun.anchor };
    const side = world.spawnSquad(1, 'jp_samurai', { x: stand.x + 18, z: stand.z + 66 }, Math.PI);
    side.stance = 'holdFire';
    world.issue({ kind: 'attack', squadIds: [gun.id], target: side.id });
    const shots = ofKind(run(world, 10), 'shot');
    expect(gun.anchor).toEqual(stand);
    expect(shots.some(s => s.squad === gun.id)).toBe(true);
  });

  it.each(['squad', 'building'])('finds firing range around water when the planned stand for a %s is submerged', target => {
    const w = makeWorld(shapedMap(240, (x, z) => x > 84 && x < 156 && z > 112 && z < 168 ? 0 : 5), 45);
    w.vision.revealAll = true;
    const gun = w.spawnSquad(0, 'eg_culverin', { x: 120, z: 40 }, 0);
    if (target === 'building') {
      const b = addBuilding(w, 'barracks', 1, -1, 120, 195);
      w.issue({ kind: 'attackBuilding', squadIds: [gun.id], target: b.id });
    } else {
      const enemy = w.spawnSquad(1, 'en_billman', { x: 120, z: 195 }, Math.PI);
      enemy.stance = 'holdFire';
      w.issue({ kind: 'attack', squadIds: [gun.id], target: enemy.id });
    }
    const log = run(w, 75, () => gun.gun!.firedAt >= 0);
    expect(ofKind(log, 'shot').some(s => s.squad === gun.id)).toBe(true);
    expect(gun.anchor.z).toBeGreaterThan(112);
    expect(Math.abs(gun.anchor.x - 120)).toBeGreaterThan(35);
  });

  it.each(['en_saker', 'en_bombard'])('%s lays a shot while setting up and keeps progress at full range', type => {
    const w = flatWorld(13);
    const gun = w.spawnSquad(0, type, { x: 110, z: 120 }, -Math.PI / 2);
    const piece = gun.gun!;
    w.issue({ kind: 'move', squadIds: [gun.id], target: { x: 100, z: 120 }, facing: -Math.PI / 2, frontage: null });
    run(w, 20, () => !piece.deployed && piece.setupLeft <= 2);
    expect(piece.deployed).toBe(false);
    const stand = { ...gun.anchor };
    const range = RANGED[gun.type.ranged!].range;
    const b = addBuilding(w, 'barracks', 1, -1, stand.x + range + 5, stand.z);
    // Even a short additional approach would reset the remaining setup.
    w.issue({ kind: 'attackBuilding', squadIds: [gun.id], target: b.id });
    const log = run(w, 5.2);
    expect(gun.anchor).toEqual(stand);
    expect(ofKind(log, 'shot').some(s => s.squad === gun.id)).toBe(true);
  });
});
