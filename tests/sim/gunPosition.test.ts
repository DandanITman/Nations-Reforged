import { describe, expect, it } from 'vitest';
import { RANGED } from '../../src/data/weapons';
import { flatWorld, ofKind, run } from './combatHelpers';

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
    run(world, 50, () => !piece.deployed && piece.setupLeft < 6);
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
});
