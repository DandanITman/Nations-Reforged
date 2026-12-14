// Timing probe (TECH 15.10): stepCombat with about 1,000 soldiers in melee and shooting.
// Prints numbers; asserts only loose ceilings so a slow machine does not flake.

import { describe, expect, it } from 'vitest';
import type { Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

/** One army: a front line of melee squads, archers and guns behind, cavalry and cannon on the wings. */
const FRONT = ['spear', 'shock', 'spear', 'shock', 'spear', 'shock', 'spear', 'shock', 'spear', 'shock', 'spear', 'shock', 'spear', 'shock', 'spear', 'shock', 'spear', 'shock', 'spear', 'shock'];
const BACK = ['archers', 'gun', 'archers', 'gun', 'archers', 'gun', 'archers', 'gun', 'archers', 'gun', 'archers', 'gun', 'archers', 'archers'];
const TYPES: Record<string, [string, string]> = {
  spear: ['jp_yari_ashigaru', 'en_billman'],
  shock: ['jp_sohei', 'en_man_at_arms'],
  archers: ['jp_bushi_archer', 'en_longbowman'],
  gun: ['jp_teppo_ashigaru', 'en_musketeer'],
  cav: ['jp_mounted_samurai', 'en_knight'],
  cannon: ['jp_kunikuzushi', 'en_saker'],
};

function army(world: World, owner: 0 | 1, z: number, facing: number): Squad[] {
  const out: Squad[] = [];
  const back = owner === 0 ? -1 : 1;
  FRONT.forEach((k, i) => out.push(world.spawnSquad(owner, TYPES[k]![owner], { x: 40 + i * 16, z }, facing)));
  BACK.forEach((k, i) => out.push(world.spawnSquad(owner, TYPES[k]![owner], { x: 60 + i * 20, z: z + back * 14 }, facing)));
  for (let i = 0; i < 4; i++) out.push(world.spawnSquad(owner, TYPES.cav![owner], { x: i < 2 ? 12 + i * 10 : 370 + (i - 2) * 10, z }, facing));
  for (let i = 0; i < 2; i++) out.push(world.spawnSquad(owner, TYPES.cannon![owner], { x: 120 + i * 120, z: z + back * 26 }, facing));
  return out;
}

/** Two armies of about 500 facing each other 55 m apart; our front line and cavalry attack. */
function battle(seed: number): { world: World; mine: Squad[]; theirs: Squad[] } {
  const world = new World(flatMap(420), { players: PLAYERS, seed });
  const mine = army(world, 0, 170, 0);
  const theirs = army(world, 1, 225, Math.PI);
  for (let i = 0; i < FRONT.length; i++) {
    world.issue({ kind: 'attack', squadIds: [mine[i]!.id], target: theirs[i]!.id });
  }
  const cav = mine.filter((s) => s.type.line === 'heavyCav');
  for (const c of cav) world.issue({ kind: 'attack', squadIds: [c.id], target: theirs[FRONT.length]!.id });
  return { world, mine, theirs };
}

describe('combat perf', () => {
  it('stepCombat with about 1,000 soldiers fighting', () => {
    // Warm the JIT up on a first battle, as a long game would, then time a fresh one.
    const warm = battle(3).world;
    for (let t = 0; t < 1200; t++) warm.step();
    const { world, mine, theirs } = battle(4);
    const soldiers = world.squads.reduce((n, s) => n + s.soldiers.length, 0);

    const ticks = 1200;
    const combat: number[] = [];
    const total: number[] = [];
    let maxDuels = 0;
    let maxProjectiles = 0;
    let events = 0;
    let seq = 0;
    for (let t = 0; t < ticks; t++) {
      const t0 = performance.now();
      world.step();
      total.push(performance.now() - t0);
      combat.push(world.timings.combat);
      let duels = 0;
      for (const sq of world.squads) for (const so of sq.soldiers) if (so.alive && so.foe !== -1) duels++;
      maxDuels = Math.max(maxDuels, duels);
      maxProjectiles = Math.max(maxProjectiles, world.projectiles.length);
      seq = world.events.forEachSince(seq, () => events++);
    }
    const stats = (xs: number[]): string => {
      const steady = xs.slice(40);
      const sorted = [...steady].sort((a, b) => a - b);
      const mean = steady.reduce((s, v) => s + v, 0) / steady.length;
      return `mean ${mean.toFixed(3)} ms, p95 ${sorted[Math.floor(sorted.length * 0.95)]!.toFixed(3)} ms, max ${sorted[sorted.length - 1]!.toFixed(3)} ms`;
    };
    const alive = world.squads.reduce((n, s) => n + s.soldiers.filter((so) => so.alive).length, 0);
    console.log(
      `stepCombat (after a warm-up battle), ${soldiers} soldiers in ${mine.length + theirs.length} squads, ${ticks} ticks: ${stats(combat)}. ` +
        `Whole tick: ${stats(total)}. Peak ${maxDuels} soldiers in duels, ${maxProjectiles} projectiles in flight, ` +
        `${events} events, ${alive} alive at the end.`,
    );
    expect(soldiers).toBeGreaterThanOrEqual(950);
    expect(maxDuels).toBeGreaterThan(200);
    expect(maxProjectiles).toBeGreaterThan(20);
    const steady = combat.slice(40);
    const mean = steady.reduce((s, v) => s + v, 0) / steady.length;
    expect(mean).toBeLessThan(5);
  });

  it('stepCombat with about 1,000 soldiers in one big melee', () => {
    const melee = (seed: number): World => {
      const world = new World(flatMap(420), { players: PLAYERS, seed });
      const kinds: [string, string][] = [
        ['jp_yari_ashigaru', 'en_billman'],
        ['jp_sohei', 'en_man_at_arms'],
        ['eg_fatimid_guard', 'eg_fatimid_spear'],
      ];
      for (const owner of [0, 1] as const) {
        const z = owner === 0 ? 190 : 214;
        const back = owner === 0 ? -9 : 9;
        for (let i = 0; i < 22; i++) world.spawnSquad(owner, kinds[i % 3]![owner], { x: 30 + i * 16.5, z }, owner === 0 ? 0 : Math.PI);
        for (let i = 0; i < 17; i++) world.spawnSquad(owner, kinds[(i + 1) % 3]![owner], { x: 50 + i * 19, z: z + back }, owner === 0 ? 0 : Math.PI);
      }
      const a = world.squads.filter((s) => s.owner === 0);
      const b = world.squads.filter((s) => s.owner === 1);
      for (let i = 0; i < 22; i++) world.issue({ kind: 'attack', squadIds: [a[i]!.id], target: b[i]!.id });
      return world;
    };
    const warm = melee(5);
    for (let t = 0; t < 1200; t++) warm.step();
    const world = melee(6);
    const soldiers = world.squads.reduce((n, s) => n + s.soldiers.length, 0);
    const combat: number[] = [];
    let maxDuels = 0;
    for (let t = 0; t < 1200; t++) {
      world.step();
      combat.push(world.timings.combat);
      let duels = 0;
      for (const sq of world.squads) for (const so of sq.soldiers) if (so.alive && so.foe !== -1) duels++;
      maxDuels = Math.max(maxDuels, duels);
    }
    const sorted = [...combat].sort((x, y) => x - y);
    const mean = combat.reduce((s, v) => s + v, 0) / combat.length;
    console.log(
      `stepCombat, ${soldiers} soldiers in one melee, 1200 ticks: mean ${mean.toFixed(3)} ms, ` +
        `p95 ${sorted[Math.floor(sorted.length * 0.95)]!.toFixed(3)} ms, max ${sorted[sorted.length - 1]!.toFixed(3)} ms. Peak ${maxDuels} soldiers in duels.`,
    );
    expect(soldiers).toBeGreaterThanOrEqual(1000);
    expect(maxDuels).toBeGreaterThan(400);
    expect(mean).toBeLessThan(5);
  });
});
