// Wonders (docs/TECH.md sections 26.2 to 26.4, GDD 5.9 and 13.2): built through the build command with
// a variant (size, cost, build time and integrity from the WonderDef, one per wonder per player, the
// owner's nation and age), their bonuses while they stand, and the Great Wonder countdown that razing
// or capturing stops.

import { describe, expect, it } from 'vitest';
import { AGES } from '../../src/data/ages';
import { DEFAULT_RULES, type GameRules } from '../../src/data/maps';
import { getWonder, WONDER_COUNTDOWN, WONDER_CREW } from '../../src/data/wonders';
import { flipCity } from '../../src/sim/capture';
import { checkPlacement } from '../../src/sim/cities';
import { bonusOf, builderCapFor, buildTimeOf, researchOffer, setupSkirmishPlayer, sightMul } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { setupObjectives } from '../../src/sim/objectives';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City, SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function wonderWorld(rules: Partial<GameRules> = {}): World {
  const world = new World(flatMap(640), { players: PLAYERS, seed: 4, rules: { ...DEFAULT_RULES, ...rules } });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  setupObjectives(world);
  for (const ps of world.playerStates) {
    ps.governor = 'off';
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 20000;
  }
  return world;
}

function run(world: World, seconds: number, log: SimEvent[] = []): SimEvent[] {
  let seq = world.events.lastSeq;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push(e));
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;

/** A spot in the capital's territory where `variant` may be built (searched on rings). */
function spotFor(world: World, p: number, variant: string): { x: number; z: number; rot: number } {
  const c = capitalOf(world, p);
  for (let r = 25; r < 70; r += 3) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const x = c.x + Math.sin(a) * r;
      const z = c.z + Math.cos(a) * r;
      if (checkPlacement(world, p, 'wonder', x, z, 0, variant).ok) return { x, z, rot: 0 };
    }
  }
  throw new Error('no spot');
}

/** A finished wonder of `p`: in its capital where the rules allow it, or by hand at (x, z) in `city`. */
function wonderOf(world: World, p: number, variant: string, at?: { x: number; z: number; city: number }): Building {
  const s = at ?? { ...spotFor(world, p, variant), city: capitalOf(world, p).id };
  const b = placeBuilding(world, p, 'wonder', s.x, s.z, 0, s.city, false, variant);
  finishBuilding(world, econOf(world), b);
  return b;
}

describe('building wonders', () => {
  it('a build order with a variant places a wonder site with the WonderDef size, price and build time', () => {
    const world = wonderWorld();
    const ps = world.player(0);
    ps.age = 3;
    const def = getWonder('white_heron')!;
    const s = spotFor(world, 0, def.id);
    const citizens = world.squads.filter((q) => q.owner === 0 && q.type.role === 'citizen').map((q) => q.id);
    const before = { ...ps.resources };
    world.issue({ kind: 'build', player: 0, squadIds: citizens, building: 'wonder', x: s.x, z: s.z, rot: 0, variant: def.id });
    const log = run(world, 0.1);
    expect(ofKind(log, 'refused')).toEqual([]);
    const site = world.buildings.find((b) => b.type === 'wonder')!;
    expect(site.variant).toBe(def.id);
    expect([site.w, site.d]).toEqual([def.w, def.d]);
    expect(site.maxIntegrity).toBe(def.integrity);
    expect(site.state).toBe('site');
    expect(buildTimeOf(site)).toBe(def.buildTime);
    expect(builderCapFor(site)).toBe(WONDER_CREW);
    expect(ps.resources.stone).toBe(before.stone - def.cost.stone!);
    // 10 minutes with a full crew (GDD 13.2).
    expect(def.buildTime / WONDER_CREW).toBe(600);
    // One per wonder per player; the owner's nation; its age.
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'wonder', x: s.x + 60, z: s.z, rot: 0, variant: def.id });
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'wonder', x: s.x, z: s.z, rot: 0, variant: 'great_pyramid' });
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'wonder', x: s.x, z: s.z, rot: 0, variant: 'dejima' });
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'wonder', x: s.x, z: s.z, rot: 0, variant: 'nope' });
    const refused = ofKind(run(world, 0.1), 'refused').map((e) => e.reason);
    expect(refused).toEqual(['Already built', 'Not your nation', `Needs the ${AGES[4]!.name}`, 'Unknown wonder']);
    // Finished: wonderDone.
    const done = run(world, 0);
    finishBuilding(world, econOf(world), site);
    world.events.forEachSince(0, (e) => done.push(e));
    expect(ofKind(done, 'wonderDone')).toEqual([expect.objectContaining({ building: site.id, owner: 0, wonder: def.id })]);
  });
});

describe('wonder bonuses', () => {
  it('give their bonus while they stand', () => {
    const world = wonderWorld();
    // Japan (player 0): the Great Shrine's melee skill and the Great Buddha Hall's research.
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 200, z: 400 }, 0);
    const base = sq.type.skill;
    const shrine = wonderOf(world, 0, 'great_shrine');
    world.player(0).age = 3;
    const hall = wonderOf(world, 0, 'great_buddha_hall', { x: 300, z: 420, city: -1 });
    run(world, 1.1);
    expect(sq.type.skill).toBeCloseTo(base + getWonder('great_shrine')!.value, 9);
    expect(world.spawnSquad(0, 'jp_yari_ashigaru', { x: 210, z: 400 }, 0).type.skill).toBe(base);
    expect(bonusOf(world, 0).research).toBeCloseTo(1.2, 6);
    razeBuilding(world, shrine);
    razeBuilding(world, hall);
    run(world, 1.1);
    expect(sq.type.skill).toBe(base);
    expect(bonusOf(world, 0).research).toBe(1);

    // England (player 1): Stonehenge's cheaper ages and the Tower of London's integrity.
    const offer = researchOffer(world, 1, 'age')!;
    const th = world.getBuilding(capitalOf(world, 1).townHall)!;
    const max = th.maxIntegrity;
    wonderOf(world, 1, 'stonehenge');
    world.player(1).age = 3;
    const tower = wonderOf(world, 1, 'tower_of_london', { x: 400, z: 260, city: -1 });
    run(world, 1.1);
    const cheaper = researchOffer(world, 1, 'age')!;
    expect(cheaper.cost.food).toBeLessThan(AGES[3]!.cost.food!);
    expect(offer.cost.food).toBe(AGES[1]!.cost.food);
    expect(th.maxIntegrity).toBeCloseTo(max * 1.25, 6);
    expect(th.integrity).toBeCloseTo(max * 1.25, 6);
    razeBuilding(world, tower);
    run(world, 1.1);
    expect(th.maxIntegrity).toBeCloseTo(max, 6);
    // The Lighthouse's sight is the vision module's to use.
    expect(sightMul(world, 0)).toBe(1);
  });
});

describe('wonder victory', () => {
  it('a finished Great Wonder starts the countdown, and razing it stops it', () => {
    const world = wonderWorld({ wonderVictory: true });
    world.player(0).age = 3;
    const b = wonderOf(world, 0, 'white_heron');
    const log = run(world, 1.1);
    expect(ofKind(log, 'countdown')).toEqual([expect.objectContaining({ countdown: 'wonder', player: 0, on: true })]);
    const c = world.countdowns[0]!;
    expect(c.building).toBe(b.id);
    expect(c.endsAt - world.time).toBeGreaterThan(WONDER_COUNTDOWN - 2);
    razeBuilding(world, b);
    run(world, 1.1, log);
    expect(ofKind(log, 'countdown').map((e) => e.on)).toEqual([true, false]);
    expect(world.countdowns).toHaveLength(0);
    expect(world.outcome).toBeNull();
  });

  it('runs out to a win, and capturing the city stops it', () => {
    const world = wonderWorld({ wonderVictory: true });
    world.player(0).age = 3;
    // A second city of player 0 holds the wonder.
    const th = placeBuilding(world, 0, 'town_hall', 300, 330, 0, -1, false);
    finishBuilding(world, econOf(world), th);
    const city = world.getCity(th.city)!;
    const b = placeBuilding(world, 0, 'wonder', 300, 370, 0, city.id, false, 'white_heron');
    finishBuilding(world, econOf(world), b);
    run(world, 1.1);
    expect(world.countdowns).toHaveLength(1);
    flipCity(world, city, 1);
    const log = run(world, 1.1);
    expect(ofKind(log, 'countdown')).toEqual([expect.objectContaining({ countdown: 'wonder', player: 0, on: false })]);
    // Player 1 holds another nation's Great Wonder: no countdown for them.
    expect(world.countdowns).toHaveLength(0);

    // Player 1's own Great Wonder, kept standing for the whole countdown.
    world.player(1).age = 3;
    const w1 = placeBuilding(world, 1, 'wonder', 480, 230, 0, world.player(1).capital, false, 'westminster');
    finishBuilding(world, econOf(world), w1);
    run(world, 1.1);
    expect(world.countdowns).toHaveLength(1);
    expect(world.countdowns[0]!.player).toBe(1);
    run(world, WONDER_COUNTDOWN, log);
    expect(world.outcome?.winner).toBe(1);
    expect(ofKind(log, 'victory')).toEqual([expect.objectContaining({ player: 1 })]);
  });
});
