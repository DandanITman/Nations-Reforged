// Play-test round 9 (docs/feedback9-notes.md, gunpowder): musket and matchlock squads fire real rank
// volleys (the whole rank within a fraction of a second, the next rank one cadence later: volleyCadence in ranged.ts), a
// rank's volley drops several men of a block at 25 m, a gun squad beats a bow squad at range and
// cuts down a charge as it closes, but cavalry that reaches the line still wins the melee.

import { describe, expect, it } from 'vitest';
import { RANGED } from '../../src/data/weapons';
import { VOLLEY_JITTER } from '../../src/sim/combat/constants';
import { volleyCadence } from '../../src/sim/combat/ranged';
import { World } from '../../src/sim/World';
import { aliveOf, flatWorld, ofKind, run, type Logged } from './combatHelpers';
import { flatMap, PLAYERS } from './helpers';

/** Shots of squad `id` in the log grouped into volleys (shots less than 1 s apart): [start time, shots]. */
function volleys(log: Logged[], id: number): { t: number; shots: { time: number; shooter: number }[] }[] {
  const out: { t: number; shots: { time: number; shooter: number }[] }[] = [];
  for (const l of log) {
    if (l.e.kind !== 'shot' || l.e.squad !== id) continue;
    const last = out[out.length - 1];
    const s = { time: l.time, shooter: l.e.shooter };
    if (last !== undefined && l.time - last.t < 1) last.shots.push(s);
    else out.push({ t: l.time, shots: [s] });
  }
  return out;
}

describe('gunpowder volleys', () => {
  it('weapons: a 12 to 14 s reload, a ball that mostly kills, still short of a longbow', () => {
    for (const w of [RANGED.musket, RANGED.matchlock]) {
      expect(w.volley).toBe(true);
      expect(w.reloadMin).toBeGreaterThanOrEqual(12);
      expect(w.reloadMax).toBeLessThanOrEqual(14);
      expect(w.killShare).toBeGreaterThanOrEqual(0.75);
      // Round 13: a ball that hits takes a whole man's HP (100) or more.
      expect(w.damage).toBeGreaterThanOrEqual(100);
      expect(w.range).toBeLessThan(RANGED.longbow.range);
    }
    // Gun towers keep the round 8 musket numbers.
    expect(RANGED.tower_gun.accuracy).toBe(0.55);
    expect(RANGED.tower_gun.projectile).toBe('bullet');
  });

  for (const type of ['en_musketeer', 'eg_tufekci', 'ro_handgunner', 'jp_teppo_ashigaru']) {
    it(`${type}: the front rank fires as one, the next rank fires over it`, () => {
      const world = flatWorld(301);
      const guns = world.spawnSquad(0, type, { x: 120, z: 80 }, 0);
      const block = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 105 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [block.id], stance: 'holdFire' });
      world.issue({ kind: 'attack', squadIds: [guns.id], target: block.id });
      const v = volleys(run(world, 8), guns.id);
      expect(v.length).toBeGreaterThanOrEqual(2);
      for (const volley of v.slice(0, 2)) {
        // A whole rank, within the aim jitter of each other (under 0.3 s).
        expect(volley.shots.length).toBe(guns.files);
        const spread = volley.shots[volley.shots.length - 1]!.time - volley.shots[0]!.time;
        expect(spread).toBeLessThanOrEqual(VOLLEY_JITTER + 0.05);
        expect(new Set(volley.shots.map((s) => s.shooter)).size).toBe(guns.files);
      }
      const ranks = Math.ceil(guns.soldiers.length / guns.files);
      const cadence = volleyCadence(RANGED[guns.type.ranged!], ranks);
      expect(v[1]!.t - v[0]!.t).toBeGreaterThan(cadence - 0.15);
      expect(v[1]!.t - v[0]!.t).toBeLessThan(cadence + 0.15);
      // Two different ranks: no man fires in both volleys.
      const first = new Set(v[0]!.shots.map((s) => s.shooter));
      for (const s of v[1]!.shots) expect(first.has(s.shooter)).toBe(false);
    });
  }

  it('one rank volley at an enemy block 25 m off kills several men on average', () => {
    let firstVolley = 0;
    let bothRanks = 0;
    const seeds = [311, 312, 313, 314, 315, 316];
    for (const seed of seeds) {
      const world = flatWorld(seed);
      const guns = world.spawnSquad(0, 'en_musketeer', { x: 120, z: 80 }, 0);
      const block = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 105 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [block.id], stance: 'holdFire' });
      world.issue({ kind: 'attack', squadIds: [guns.id], target: block.id });
      const log = run(world, 7);
      const v = volleys(log, guns.id);
      const deaths = log.filter((l) => l.e.kind === 'death' && l.e.squad === block.id);
      // Balls fly 25 m in under 0.1 s: the first volley's dead fall before the second volley starts.
      firstVolley += deaths.filter((d) => d.time < v[1]!.t).length;
      bothRanks += deaths.length;
      for (const d of ofKind(log, 'death')) expect(d.cause).toBe('bullet');
    }
    expect(firstVolley / seeds.length).toBeGreaterThanOrEqual(4);
    expect(bothRanks / seeds.length).toBeGreaterThanOrEqual(8);
  });
});

describe('gunpowder against bows and charges', () => {
  it('a gun squad beats a bow squad of its nation in a fire fight', () => {
    for (const [gun, bow] of [
      ['en_musketeer', 'en_longbowman'],
      ['eg_tufekci', 'eg_composite_archer'],
      ['jp_teppo_ashigaru', 'jp_bushi_archer'],
    ] as const) {
      let guns = 0;
      let bows = 0;
      // Six seeds (play-test round 12: with more, less certain balls, two seeds were a coin toss).
      for (const seed of [321, 322, 323, 324, 325, 326]) {
        const world = flatWorld(seed, 300);
        const a = world.spawnSquad(0, gun, { x: 150, z: 80 }, 0);
        const b = world.spawnSquad(1, bow, { x: 150, z: 130 }, Math.PI);
        world.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
        world.issue({ kind: 'attack', squadIds: [b.id], target: a.id });
        run(world, 90);
        guns += aliveOf(world, a.id);
        bows += aliveOf(world, b.id);
      }
      expect(guns).toBeGreaterThan(bows + 18);
    }
  });

  it('a melee squad charging the line loses many men to the volleys as it closes', () => {
    let shot = 0;
    const seeds = [331, 332, 333];
    for (const seed of seeds) {
      const world = flatWorld(seed, 300);
      const guns = world.spawnSquad(0, 'en_musketeer', { x: 150, z: 80 }, 0);
      const bills = world.spawnSquad(1, 'en_billman', { x: 150, z: 130 }, Math.PI);
      world.issue({ kind: 'attack', squadIds: [guns.id], target: bills.id });
      world.issue({ kind: 'attack', squadIds: [bills.id], target: guns.id });
      const log = run(world, 40);
      shot += ofKind(log, 'death').filter((d) => d.squad === bills.id && d.cause === 'bullet').length;
    }
    // A quarter or more of a 16-man block shot down.
    expect(shot / seeds.length).toBeGreaterThanOrEqual(4);
  });

  it('cavalry that charges home still beats the gunners', () => {
    // Both sides human: the AI of player 1 would pull its riders out of the melee and decide the fight
    // (play-test round 12). Over 10 seeds, as one melee is close to a coin flip for the 8 samurai.
    const humans = PLAYERS.map((p) => ({ ...p, isHuman: true }));
    for (const [gun, cav, least] of [
      ['en_musketeer', 'en_knight', 8],
      ['jp_teppo_ashigaru', 'jp_mounted_samurai', 5],
    ] as const) {
      let wins = 0;
      for (let seed = 341; seed <= 350; seed++) {
        const world = new World(flatMap(300), { players: humans, seed });
        const guns = world.spawnSquad(0, gun, { x: 150, z: 80 }, 0);
        const horse = world.spawnSquad(1, cav, { x: 150, z: 130 }, Math.PI);
        world.issue({ kind: 'attack', squadIds: [guns.id], target: horse.id });
        world.issue({ kind: 'attack', squadIds: [horse.id], target: guns.id });
        run(world, 60);
        if (aliveOf(world, horse.id) > aliveOf(world, guns.id) && aliveOf(world, horse.id) >= 2) wins++;
      }
      expect(wins).toBeGreaterThanOrEqual(least);
    }
  });
});
