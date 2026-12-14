// Nation uniques about structures (play-test round 10b, sim/nations): England's Murder Holes and Network
// of Castles, Rome's Theodosian Walls. Each: the effect with the tech, nothing without it (or for another
// nation with the tech id forced in), and the same run twice gives the same world.

import { describe, expect, it } from 'vitest';
import type { NationId } from '../../src/data/nations';
import { baseHp } from '../../src/data/counters';
import { MURDER_HOLES, NETWORK, THEODOSIAN } from '../../src/data/nationTechs';
import { ARMOR_RANGED } from '../../src/data/weapons';
import type { PlayerInfo } from '../../src/data/players';
import { planFarmSlots } from '../../src/sim/cities';
import { poolHp } from '../../src/sim/combat/health';
import { structureDamage } from '../../src/sim/combat/structureHits';
import { applyFortCommand } from '../../src/sim/forts';
import { drop } from '../../src/sim/nations/murderHoles';
import { networkCovered, networkReload, networkSkill } from '../../src/sim/nations/network';
import { ringFinished, theodosianShot } from '../../src/sim/nations/theodosian';
import { worldHash } from '../../src/save/hash';
import type { Building, City, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { ofKind, run } from './combatHelpers';
import { addBuilding, addCity, flat, rich } from './fortsHelpers';
import { flatMap } from './helpers';

/** Player 0 of `nation`, player 1 its enemy (Japan, or Egypt when player 0 is Japan). */
function worldOf(nation: NationId, seed = 3, size = 240): World {
  const players: PlayerInfo[] = [
    { id: 0, name: 'Me', nation, color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'Foe', nation: nation === 'japan' ? 'egypt' : 'japan', color: 0xd63a2f, isHuman: false },
  ];
  return new World(size === 400 ? flat(400) : flatMap(size), { players, seed });
}

const holdFire = (world: World, sq: Squad): void => world.issue({ kind: 'setStance', squadIds: [sq.id], stance: 'holdFire' });

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;

// ---- Murder Holes ----

/** Player 0's lone gate at (120, 120) and an enemy spear squad standing at its south foot. */
function gateSetup(nation: NationId, tech: boolean, seed = 3): { world: World; gate: Building; foe: Squad } {
  const world = worldOf(nation, seed);
  const gate = addBuilding(world, 'gate', 0, -1, 120, 120);
  gate.integrity = gate.maxIntegrity = 2000;
  if (tech) world.player(0).techs.push('murder_holes');
  const foe = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 125 }, 0);
  holdFire(world, foe);
  return { world, gate, foe };
}

describe('Murder Holes', () => {
  it('an English gate drops on the enemy men at its foot: up to 3 men a drop, kills and wounds', () => {
    const { world, gate, foe } = gateSetup('england', true);
    run(world, 0.1);
    expect(drop(world, gate)).toBeLessThanOrEqual(MURDER_HOLES.men);
    expect(drop(world, gate)).toBeGreaterThan(0);
    const before = alive(foe);
    const log = run(world, 20);
    const stones = ofKind(log, 'death').filter((e) => e.cause === 'stone' && e.squad === foe.id);
    const wounds = ofKind(log, 'wound').filter((e) => e.cause === 'stone' && e.squad === foe.id);
    expect(stones.length + wounds.length).toBeGreaterThan(0);
    expect(alive(foe)).toBeLessThan(before);
  });

  it('round 13: a drop takes MURDER_HOLES.hit of a man, less his armour share, off the pool per man struck', () => {
    const { world, gate, foe } = gateSetup('england', true);
    run(world, 0.1);
    const before = poolHp(foe);
    const n = drop(world, gate);
    expect(n).toBeGreaterThan(0);
    const share = MURDER_HOLES.hit * (1 - Math.min(1, ARMOR_RANGED[foe.type.armor] * (1 - MURDER_HOLES.pierce)));
    expect(before - poolHp(foe)).toBeCloseTo(n * share * baseHp(foe.type), 6);
  });

  it('does nothing without the tech, or for another nation with the tech id forced in', () => {
    for (const [nation, tech] of [['england', false], ['rome', true]] as const) {
      const { world, foe } = gateSetup(nation, tech);
      const before = alive(foe);
      const log = run(world, 20);
      expect(ofKind(log, 'death').filter((e) => e.cause === 'stone')).toHaveLength(0);
      expect(ofKind(log, 'wound').filter((e) => e.cause === 'stone')).toHaveLength(0);
      expect(alive(foe)).toBe(before);
    }
  });

  it('runs the same twice', () => {
    const a = gateSetup('england', true, 9).world;
    const b = gateSetup('england', true, 9).world;
    run(a, 15);
    run(b, 15);
    expect(worldHash(b).all).toBe(worldHash(a).all);
  });
});

// ---- Network of Castles ----

/** Player 0's tower at (120, 100), its longbowmen 25 m south, and an enemy squad holding its fire `foeAt` m south of the tower. */
function networkSetup(nation: NationId, tech: boolean, foeAt = 42, seed = 3): { world: World; tower: Building; own: Squad; foe: Squad } {
  const world = worldOf(nation, seed);
  const tower = addBuilding(world, 'tower', 0, -1, 120, 100);
  tower.integrity = tower.maxIntegrity = 2000;
  if (tech) world.player(0).techs.push('network_of_castles');
  const own = world.spawnSquad(0, nation === 'england' ? 'en_longbowman' : 'jp_yari_ashigaru', { x: 120, z: 125 }, 0);
  const foe = world.spawnSquad(1, nation === 'japan' ? 'eg_fatimid_spear' : 'jp_yari_ashigaru', { x: 120, z: 100 + foeAt }, Math.PI);
  holdFire(world, foe);
  world.issue({ kind: 'setStance', squadIds: [own.id], stance: 'holdFire' });
  return { world, tower, own, foe };
}

describe('Network of Castles', () => {
  it('own squads near an English tower with an enemy in range shoot faster and fight better', () => {
    const { world, own } = networkSetup('england', true);
    run(world, 1.1);
    expect(networkCovered(own)).toBe(true);
    expect(networkReload(own)).toBe(NETWORK.reload);
    expect(networkSkill(own)).toBe(NETWORK.skill);
  });

  it('a covered bow squad gets more shots off in the same time', () => {
    const shots = (tech: boolean): number => {
      const { world, own } = networkSetup('england', tech, 42, 5);
      world.issue({ kind: 'setStance', squadIds: [own.id], stance: 'aggressive' });
      // Round 13: 15 s, before the HP pool lets tower and bows finish the spearmen (then both stop shooting).
      const log = run(world, 15);
      return ofKind(log, 'shot').filter((e) => e.squad === own.id).length;
    };
    expect(shots(true)).toBeGreaterThan(shots(false));
  });

  it('covers nobody with no enemy in range, without the tech, or for another nation', () => {
    const far = networkSetup('england', true, 110);
    run(far.world, 1.1);
    expect(networkCovered(far.own)).toBe(false);
    for (const [nation, tech] of [['england', false], ['japan', true]] as const) {
      const { world, own } = networkSetup(nation, tech);
      run(world, 1.1);
      expect(networkCovered(own)).toBe(false);
      expect(networkReload(own)).toBe(1);
      expect(networkSkill(own)).toBe(0);
    }
  });

  it('runs the same twice', () => {
    const a = networkSetup('england', true, 42, 9).world;
    const b = networkSetup('england', true, 42, 9).world;
    run(a, 15);
    run(b, 15);
    expect(worldHash(b).all).toBe(worldHash(a).all);
  });
});

// ---- Theodosian Walls ----

const PIECES = new Set(['wall', 'gate', 'tower']);

/** Player 0's city at (200, 200) inside a finished Tight ring of its age 3 style (player 1 far away). */
function walled(nation: NationId, seed = 3): { world: World; city: City; pieces: Building[] } {
  const world = worldOf(nation, seed, 400);
  world.player(0).age = 3;
  addCity(world, 1, 60, 330);
  const city = addCity(world, 0, 200, 200, 0, false);
  addBuilding(world, 'barracks', 0, city.id, 218, 196);
  addBuilding(world, 'market', 0, city.id, 184, 194);
  city.farmSlots = planFarmSlots(world, city);
  city.level = 5;
  rich(world, 0);
  applyFortCommand(world, { kind: 'fortify', player: 0, city: city.id, layout: 'tight' });
  const pieces = world.buildings.filter((b) => b.city === city.id && PIECES.has(b.type));
  expect(pieces.length).toBeGreaterThan(0);
  for (const b of pieces) {
    b.state = 'done';
    b.progress = b.fort!.buildTime;
    b.integrity = b.maxIntegrity;
  }
  world.step();
  return { world, city, pieces };
}

const ditches = (world: World, city: City): Building[] => world.buildings.filter((b) => b.type === 'ditch' && b.city === city.id);

describe('Theodosian Walls', () => {
  it('Roman masonry walls get +25 percent integrity, half damage from round shot and a free dug ditch', () => {
    const { world, city, pieces } = walled('rome');
    expect(THEODOSIAN.materials).toContain(pieces[0]!.fort!.material);
    expect(ringFinished(world, city)).toBe(true);
    const wall = pieces.find((b) => b.type === 'wall')!;
    const before = wall.maxIntegrity;
    const shot = structureDamage(world, wall, 100, 'roundshot', 1);
    const stock = { ...world.player(0).resources };
    world.player(0).techs.push('theodosian_walls');
    run(world, 2.1);
    expect(wall.maxIntegrity).toBeCloseTo(before * THEODOSIAN.integrity, 3);
    expect(wall.integrity).toBeCloseTo(wall.maxIntegrity, 3);
    expect(theodosianShot(world, wall)).toBe(THEODOSIAN.roundshot);
    expect(structureDamage(world, wall, 100, 'roundshot', 1)).toBeCloseTo(shot * THEODOSIAN.roundshot, 6);
    const ditch = ditches(world, city);
    expect(ditch.length).toBeGreaterThan(0);
    expect(ditch.every((b) => b.state === 'done')).toBe(true);
    const nav = world.map.nav;
    const d0 = ditch[0]!;
    expect(nav.hasDitch(nav.index(nav.cellX(d0.x), nav.cellZ(d0.z)))).toBe(true);
    // Free: the stock did not pay for it.
    expect(world.player(0).resources.wealth).toBeGreaterThanOrEqual(stock.wealth - 1e-6);
    // Once per ring: no second ditch later.
    const n = ditch.length;
    run(world, 2.1);
    expect(ditches(world, city)).toHaveLength(n);
  });

  it('does nothing without the tech, or for another nation with the tech id forced in', () => {
    for (const [nation, tech] of [['rome', false], ['england', true]] as const) {
      const { world, city, pieces } = walled(nation);
      const wall = pieces.find((b) => b.type === 'wall')!;
      const before = wall.maxIntegrity;
      const shot = structureDamage(world, wall, 100, 'roundshot', 1);
      if (tech) world.player(0).techs.push('theodosian_walls');
      run(world, 2.1);
      expect(wall.maxIntegrity).toBeCloseTo(before, 6);
      expect(structureDamage(world, wall, 100, 'roundshot', 1)).toBeCloseTo(shot, 6);
      expect(ditches(world, city)).toHaveLength(0);
    }
  });

  it('runs the same twice', () => {
    const go = (): World => {
      const { world } = walled('rome', 9);
      world.player(0).techs.push('theodosian_walls');
      run(world, 5);
      return world;
    };
    expect(worldHash(go()).all).toBe(worldHash(go()).all);
  });
});
