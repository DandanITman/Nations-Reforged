import { expect, it } from 'vitest';
import { hpPerMan } from '../../src/data/counters';
import { KENNELS } from '../../src/data/guards';
import { getUnitType } from '../../src/data/units';
import { soldierWeight } from '../../src/sim/armies/strength';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

// Isolate the pack. No Town Hall fire, wall towers, other defenders or kennel replacements.
function bout(seed: number, side: number, count: number) {
  const players = PLAYERS.map(p => ({ ...p, nation: p.id === side ? 'egypt' as const : 'england' as const }));
  const world = new World(flatMap(), { seed, players });
  world.player(0).age = world.player(1).age = 2;
  const pack = world.spawnSquad(side, KENNELS.egypt.unit, { x: 100, z: side ? 110 : 90 }, side ? Math.PI : 0);
  pack.stance = 'standGround';
  const enemies = Array.from({ length: count }, (_, i) =>
    world.spawnSquad(1 - side, 'en_huscarl', { x: 100 + (i - (count - 1) / 2) * 10, z: side ? 90 : 110 }, side ? 0 : Math.PI));
  world.issue({ kind: 'attack', squadIds: enemies.map(e => e.id), target: pack.id });
  let target = -1;
  let seq = world.events.lastSeq;
  const strikes: number[] = [], victims: number[] = [];
  for (let t = 0; t < 65 / SIM_DT && !pack.destroyed; t++) {
    const next = enemies.find(e => !e.destroyed);
    if (!next) break;
    if (target !== next.id) {
      target = next.id;
      world.issue({ kind: 'attack', squadIds: [pack.id], target });
    }
    world.step();
    seq = world.events.forEachSince(seq, e => {
      if (e.kind === 'swing' && e.result === 'kill' && world.squadOfSoldier(e.attacker) === pack) strikes.push(e.target);
      if (e.kind === 'death' && e.maul) victims.push(e.soldier);
    });
  }
  expect(victims).toEqual(strikes);
  expect(victims.length).toBe(pack.kills);
  return enemies.every(e => e.destroyed);
}

it('three lions usually beat two Classical infantry squads, but three squads usually overwhelm them', () => {
  const wins = (count: number) => [11, 23, 37, 53, 67, 79, 101, 131]
    .flatMap(seed => [bout(seed, 0, count), bout(seed, 1, count)]).filter(Boolean).length;
  expect(wins(2)).toBeGreaterThan(8);
  expect(wins(3)).toBeLessThan(8);
}, 30000);

it('the four guard families trade speed and cost for durability, including inherited kennels', () => {
  const packs = [KENNELS.chinese, KENNELS.rome, KENNELS.england, KENNELS.egypt];
  const types = packs.map(p => getUnitType(p.unit));
  expect(types.map(soldierWeight)).toEqual([1, 1.14, 1.3, 10]);
  const hp = types.map(t => hpPerMan(t) * t.squadSize);
  for (let i = 1; i < packs.length; i++) {
    expect(hp[i]).toBeGreaterThan(hp[i - 1]);
    expect(packs[i].cost.food!).toBeGreaterThan(packs[i - 1].cost.food!);
  }
  expect(types[0].runSpeed).toBeGreaterThan(types[2].runSpeed);
  for (const pen of [KENNELS.khmer, KENNELS.persians]) {
    expect(getUnitType(pen.unit).melee).toBe('claw');
    expect(pen.cost).toEqual(KENNELS.egypt.cost);
  }
});
