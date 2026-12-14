// Play-test round 4 balance (docs/TECH.md section 15): no kiting (a skirmisher backs away once, never
// shoots on the way back, in a melee or on a retreat), lighter archers and siege engines, faster
// siege engines, stronger cavalry that still loses to braced spears, and weaker city arrow fire.

import { describe, expect, it } from 'vitest';
import { TOWN_BELL } from '../../src/data/alerts';
import { BUILDINGS } from '../../src/data/buildings';
import { STRUCTURE_FIRE, TOWER_FIRE } from '../../src/data/forts';
import { getUnitType } from '../../src/data/units';
import { RANGED } from '../../src/data/weapons';
import { setFootprint } from '../../src/sim/cities/footprint';
import { SKIRMISH_COOLDOWN } from '../../src/sim/combat/constants';
import { mountedEdge } from '../../src/sim/combat/melee';
import { squadCombatOf } from '../../src/sim/combat/state';
import { shelteredIn } from '../../src/sim/fieldworks';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addCity, flat, makeWorld } from './fortsHelpers';
import { flatWorld, ofKind, run, type Logged } from './combatHelpers';

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;

/** Shot events fired by soldiers of `sq` in `log`. */
const shotsBy = (world: World, log: Logged[], sq: Squad) => ofKind(log, 'shot').filter((e) => world.squadOfSoldier(e.shooter) === sq);

/**
 * A fight of squad `a` (player 0) against squads `bs` (player 1) on open ground, `gap` m apart, each
 * side ordered at the other ('skirmish' or another stance for B). Runs until a side is gone or 400 s.
 * True when A won.
 */
function duel(seed: number, aType: string, bTypes: string[], bStance: 'skirmish' | 'standGround' | null, bAttack = true): boolean {
  const world = flatWorld(seed, 400);
  const a = world.spawnSquad(0, aType, { x: 200, z: 150 }, 0);
  const bs = bTypes.map((t, k) => world.spawnSquad(1, t, { x: 185 + k * 30, z: 250 }, Math.PI));
  if (bStance !== null) world.issue({ kind: 'setStance', squadIds: bs.map((b) => b.id), stance: bStance });
  world.issue({ kind: 'attack', squadIds: [a.id], target: bs[0]!.id });
  if (bAttack) for (const b of bs) world.issue({ kind: 'attack', squadIds: [b.id], target: a.id });
  for (let t = 0; t < 400; t++) {
    run(world, 1);
    if (a.destroyed || bs.every((b) => b.destroyed)) break;
    const next = bs.find((b) => !b.destroyed);
    if (a.order.kind !== 'attack' && next !== undefined) world.issue({ kind: 'attack', squadIds: [a.id], target: next.id });
  }
  return !a.destroyed && bs.every((b) => b.destroyed);
}

const wins = (f: (seed: number) => boolean): number => [1, 2, 3, 4, 5, 6].filter(f).length;

describe('no kiting', () => {
  it('a skirmisher backs away from melee at most once a cooldown and never shoots on the way', () => {
    for (const seed of [1, 2, 3]) {
      const world = flatWorld(seed, 400);
      const foot = world.spawnSquad(0, 'eg_fatimid_guard', { x: 200, z: 120 }, 0);
      const bows = world.spawnSquad(1, 'en_longbowman', { x: 200, z: 200 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [bows.id], stance: 'skirmish' });
      world.issue({ kind: 'attack', squadIds: [bows.id], target: foot.id });
      world.issue({ kind: 'attack', squadIds: [foot.id], target: bows.id });
      const sc = squadCombatOf(bows);
      let backOffs = 0;
      let was = false;
      const log: Logged[] = [];
      for (let t = 0; t < (SKIRMISH_COOLDOWN - 1) * 20 && !foot.destroyed && !bows.destroyed; t++) {
        const before = log.length;
        run(world, 0.05, undefined, log);
        if (sc.fleeRun && !was) backOffs++;
        was = sc.fleeRun;
        // A tick that ends on the way back had no shot from the archers.
        if (sc.fleeRun) expect(shotsBy(world, log.slice(before), bows)).toHaveLength(0);
      }
      expect(backOffs).toBeLessThanOrEqual(1);
      expect(shotsBy(world, log, bows).length).toBeGreaterThan(0);
    }
  });

  it('a ranged squad walking away from its target does not shoot; walking toward it, it does', () => {
    const shots = (away: boolean): number => {
      const world = flatWorld(5, 400);
      const bows = world.spawnSquad(0, 'eg_fatimid_archer', { x: 200, z: 200 }, 0);
      const target = world.spawnSquad(1, 'en_billman', { x: 200, z: 240 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'holdFire' });
      run(world, 0.1);
      world.issue({ kind: 'move', squadIds: [bows.id], target: { x: 200, z: away ? 172 : 216 }, facing: null, frontage: null });
      const log = run(world, 7, () => bows.path.length === 0);
      return shotsBy(world, log, bows).length;
    };
    expect(shots(true)).toBe(0);
    expect(shots(false)).toBeGreaterThan(0);
  });

  it('a ranged squad in a melee does not shoot', () => {
    const world = flatWorld(6, 400);
    const bows = world.spawnSquad(0, 'eg_fatimid_archer', { x: 200, z: 200 }, 0);
    const foot = world.spawnSquad(1, 'en_man_at_arms', { x: 200, z: 230 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [bows.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [foot.id], target: bows.id });
    let engagedTicks = 0;
    for (let t = 0; t < 60 * 20 && !bows.destroyed; t++) {
      const log = run(world, 0.05);
      if (!bows.engaged) continue;
      engagedTicks++;
      expect(shotsBy(world, log, bows)).toHaveLength(0);
    }
    expect(engagedTicks).toBeGreaterThan(20);
  });

  it('a squad on the Retreat order does not shoot', () => {
    const world = makeWorld(flat(600), 3);
    addCity(world, 0, 60, 60);
    const bows = world.spawnSquad(0, 'eg_fatimid_archer', { x: 300, z: 300 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 300, z: 340 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'holdFire' });
    const before = run(world, 15);
    expect(shotsBy(world, before, bows).length).toBeGreaterThan(0);
    world.issue({ kind: 'retreat', player: 0, squadIds: [bows.id] });
    run(world, 0.05);
    expect(bows.retreating).toBe(true);
    // Arrows already on the string when the order came are not loosed either.
    const after = run(world, 10);
    expect(shotsBy(world, after, bows)).toHaveLength(0);
  });
});

describe('ranged and siege numbers', () => {
  it('keep the bows in order and the siege engines in reach of walls but short of old ranges', () => {
    expect(RANGED.longbow.range).toBeGreaterThan(RANGED.composite.range);
    expect(RANGED.composite.range).toBeGreaterThan(RANGED.yumi.range);
    expect(RANGED.yumi.range).toBeGreaterThan(RANGED.shortbow.range);
    expect(RANGED.shortbow.range).toBeGreaterThan(RANGED.sling.range);
    expect(RANGED.longbow.pierce).toBeGreaterThan(RANGED.yumi.pierce);
    // Engines still outrange city arrows, so a siege can work from out of their reach.
    for (const id of ['stone_thrower', 'trebuchet', 'warwolf', 'bombard', 'great_crossbow'] as const) {
      expect(RANGED[id].range).toBeGreaterThan(RANGED.tower_bow.range);
    }
    expect(RANGED.warwolf.structure).toBeGreaterThan(RANGED.trebuchet.structure);
  });

  it('siege engines move faster than before, archers a little faster than other foot', () => {
    expect(getUnitType('en_trebuchet').runSpeed).toBeGreaterThanOrEqual(1.7);
    expect(getUnitType('jp_ram').runSpeed).toBeGreaterThanOrEqual(1.8);
    expect(getUnitType('en_bombard').runSpeed).toBeGreaterThanOrEqual(2);
    expect(getUnitType('en_warwolf').runSpeed).toBeGreaterThanOrEqual(1.05);
    expect(getUnitType('en_longbowman').runSpeed).toBeGreaterThan(getUnitType('en_man_at_arms').runSpeed);
  });
});

describe('cavalry', () => {
  it('riders strike foot better, except spears and pikes, who meet riders well', () => {
    const world = flatWorld(1);
    const knight = world.spawnSquad(0, 'en_knight', { x: 50, z: 50 }, 0);
    const sword = world.spawnSquad(1, 'en_man_at_arms', { x: 80, z: 50 }, 0);
    const spear = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 110, z: 50 }, 0);
    const knight2 = world.spawnSquad(1, 'jp_mounted_samurai', { x: 140, z: 50 }, 0);
    expect(mountedEdge(knight, sword)).toBeGreaterThan(0);
    expect(mountedEdge(sword, knight)).toBe(0);
    expect(mountedEdge(knight, spear)).toBe(0);
    expect(mountedEdge(spear, knight)).toBeGreaterThan(0);
    expect(mountedEdge(knight, knight2)).toBe(0);
  });

  it('heavy cavalry beats an archer squad and shock infantry in the open, and loses to braced spears', () => {
    expect(wins((s) => duel(s, 'en_knight', ['eg_fatimid_archer'], 'skirmish'))).toBeGreaterThanOrEqual(5);
    expect(wins((s) => duel(s, 'en_knight', ['eg_fatimid_guard'], null))).toBeGreaterThanOrEqual(4);
    // Round 13 (HP pool, counters): at equal price, two spear squads (180) against one knight squad (200).
    expect(wins((s) => duel(s, 'en_knight', ['jp_yari_ashigaru', 'jp_yari_ashigaru'], 'standGround', false))).toBeLessThanOrEqual(1);
  });

  it('light cavalry beats an archer squad and loses to braced spears', () => {
    expect(wins((s) => duel(s, 'en_saxon_rider', ['en_saxon_archer'], 'skirmish'))).toBeGreaterThanOrEqual(5);
    expect(wins((s) => duel(s, 'en_saxon_rider', ['en_fyrd_spear'], 'standGround', false))).toBeLessThanOrEqual(1);
  });

  it('shock infantry that reaches an archer squad beats it (the archers cannot kite)', () => {
    expect(wins((s) => duel(s, 'en_man_at_arms', ['eg_fatimid_archer'], 'skirmish'))).toBeGreaterThanOrEqual(5);
  });
});

/** A finished Town Hall city of `owner` at (x, z). */
function hallCity(world: World, owner: number, x: number, z: number): { c: City; th: Building } {
  const id = world.newCityId();
  const def = BUILDINGS.town_hall;
  const th: Building = {
    id: world.newBuildingId(),
    type: 'town_hall',
    owner,
    city: id,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('town_hall'),
  };
  world.addBuilding(th);
  setFootprint(world, th, true);
  const c: City = { id, owner, name: 'Testburg', x, z, level: 1, capital: false, radius: 60, townHall: th.id, region: -1, farmSlots: [], founded: 0, ...cityDefaults() };
  world.addCity(c);
  world.territory.rebuild(world.cities);
  return { c, th };
}

/** A finished wooden arrow tower of `owner` in city `city`. */
function tower(world: World, owner: number, city: number, x: number, z: number): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type: 'tower',
    owner,
    city,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity: 800,
    maxIntegrity: 800,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('tower'),
  };
  b.w = 5;
  b.d = 5;
  b.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 100, paid: {}, weapon: 'arrows', height: 8 };
  world.addBuilding(b);
  setFootprint(world, b, true);
  return b;
}

describe('city arrow fire', () => {
  it('towers and forts shoot fewer arrows per volley than in round 2', () => {
    expect(TOWER_FIRE.arrows.shots).toBe(4);
    expect(STRUCTURE_FIRE.tower?.shots).toBe(4);
    expect(STRUCTURE_FIRE.border_fort?.shots).toBe(6);
    expect(RANGED.tower_bow.accuracy).toBeLessThan(0.5);
    expect(RANGED.tower_bow.killShare).toBeLessThan(0.5);
  });

  it('a 6-squad army takes a city with 3 arrow towers and a full Town Hall, with losses', () => {
    for (const seed of [1, 2]) {
      const world = flatWorld(seed, 400);
      const { c, th } = hallCity(world, 0, 200, 200);
      const towers = ([[170, 175], [230, 175], [200, 165]] as const).map(([x, z]) => tower(world, 0, c.id, x, z));
      for (let i = 0; i < TOWN_BELL.capacity; i++) world.spawnSquad(0, 'jp_citizen', { x: 185 + (i % 6) * 2.5, z: 225 + Math.floor(i / 6) * 2.5 }, 0);
      world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
      run(world, 60, () => shelteredIn(world, th.id) === TOWN_BELL.capacity);
      expect(shelteredIn(world, th.id)).toBe(TOWN_BELL.capacity);
      const types = ['en_fyrd_spear', 'en_fyrd_spear', 'en_man_at_arms', 'en_man_at_arms', 'en_huscarl', 'en_huscarl'];
      const army = types.map((t, k) => world.spawnSquad(1, t, { x: 140 + k * 24, z: 60 }, 0));
      const start = army.reduce((n, q) => n + alive(q), 0);
      world.issue({ kind: 'attackBuilding', squadIds: army.map((s) => s.id), target: th.id });
      const log = run(world, 150, () => world.getCity(c.id)?.owner === 1 || army.every((q) => q.destroyed));
      expect(world.getCity(c.id)?.owner).toBe(1);
      const shooters = new Set(ofKind(log, 'structureShot').map((e) => e.building));
      for (const b of [th, ...towers]) expect(shooters.has(b.id)).toBe(true);
      const left = army.reduce((n, q) => n + alive(q), 0);
      // Pooled HP and shorter, outward tower fire supersede round 4's casualty percentage.
      // All defenses fire; the attack takes real losses, but most of its soldiers survive.
      expect(left).toBeLessThan(start);
      expect(left).toBeGreaterThan(start * 0.5);
    }
  });
});
