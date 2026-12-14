// Play-test round 10b balance (docs/IDEAS_round10.md section 1, docs/feedback10-notes.md "10b balance"):
// guns beat bows at equal price (B1), stone throwers break a Town Hall in about 200 s (B2), every
// Library track can be finished by age 5 (B3), Naffatun beside Egypt's archer line and horse archers kept
// after their line upgrade (B5), a thinner testudo (B6), early chariots checked (B8), spears no longer
// the best value against foot (B9), and out of supply squads fight worse instead of dying (attrition).

import { describe, expect, it } from 'vitest';
import { LAST_AGE } from '../../src/data/ages';
import { TESTUDO } from '../../src/data/rome';
import { EXTRA_UNITS, ROSTER, keptTrainable } from '../../src/data/roster';
import { TECHS } from '../../src/data/techs';
import { getUnitType } from '../../src/data/units';
import { RANGED } from '../../src/data/weapons';
import { setFootprint } from '../../src/sim/cities/footprint';
import { BRACE_MIN, SPEAR_FOOT_EDGE } from '../../src/sim/combat/constants';
import { mountedEdge, spearFootEdge } from '../../src/sim/combat/melee';
import { weaponStructure } from '../../src/sim/combat/structureHits';
import { supplyAim, supplySkill, supplyTire } from '../../src/sim/combat/supply';
import { shieldBlockOn, testudoBlock } from '../../src/sim/combat/tables';
import { applyLineUpgrade } from '../../src/sim/economy/lines';
import { refreshPlayer } from '../../src/sim/economy/players';
import { trainProblem } from '../../src/sim/economy/training';
import { NO_SUPPLY_ACCURACY, NO_SUPPLY_FATIGUE, NO_SUPPLY_SKILL, SUPPLY_GRACE } from '../../src/sim/economy/tuning';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { aliveOf, flatWorld, ofKind, run, type Logged } from './combatHelpers';

const costOf = (typeId: string): number => {
  const c = getUnitType(typeId).cost as Record<string, number>;
  let v = 0;
  for (const k in c) v += c[k]!;
  return v;
};

/**
 * `na` squads of `a` (player 0) against `nb` squads of `b` (player 1), `gap` m apart, each side ordered
 * at the other. Returns what each side has left, in resources (living men x price per man).
 */
function priceDuel(seed: number, a: string, na: number, b: string, nb: number, seconds: number, gap: number): [number, number] {
  const world = flatWorld(seed, 400);
  const A: Squad[] = [];
  const B: Squad[] = [];
  for (let i = 0; i < na; i++) A.push(world.spawnSquad(0, a, { x: 200 + (i - (na - 1) / 2) * 22, z: 150 }, 0));
  for (let i = 0; i < nb; i++) B.push(world.spawnSquad(1, b, { x: 200 + (i - (nb - 1) / 2) * 22, z: 150 + gap }, Math.PI));
  for (let i = 0; i < na; i++) world.issue({ kind: 'attack', squadIds: [A[i]!.id], target: B[Math.floor((i * nb) / na)]!.id });
  for (let i = 0; i < nb; i++) world.issue({ kind: 'attack', squadIds: [B[i]!.id], target: A[Math.floor((i * na) / nb)]!.id });
  run(world, seconds);
  const left = (list: Squad[], t: string): number => {
    let n = 0;
    for (const sq of list) n += aliveOf(world, sq.id);
    return (n * costOf(t)) / getUnitType(t).squadSize;
  };
  return [left(A, a), left(B, b)];
}

describe('B1: guns against bows', () => {
  it('a gun squad costs 120 and reaches 39 m, short of the bows that outrange it', () => {
    expect(getUnitType('en_musketeer').cost).toEqual({ food: 70, metal: 40, wealth: 10 });
    expect(costOf('jp_teppo_ashigaru')).toBe(120);
    for (const w of [RANGED.musket, RANGED.matchlock]) {
      expect(w.range).toBe(39);
      expect(w.range).toBeLessThan(RANGED.composite.range);
      expect(w.range).toBeLessThan(RANGED.longbow.range);
    }
  });

  it('at equal price (5 gun squads against 6 bow squads, 600 each) the fight is close: neither side wins every time', () => {
    // Play-test round 16b (guns, docs/feedback16-notes.md): guns beat bows of the same price about 6 times
    // in 10 (tests/sim/scenarioGuns.test.ts measures it over many seeds). Before, the guns won every
    // fight (this test asked for 1.1 times the bows' value left over 8 fights), which left bows no use
    // against them. An even fight tips on a few percent, so the band here is wide (these 16 fights: 7 to the guns).
    let gunWins = 0;
    let fights = 0;
    for (const [g, b] of [
      ['en_musketeer', 'en_longbowman'],
      ['eg_tufekci', 'eg_composite_archer'],
      ['jp_teppo_ashigaru', 'jp_bushi_archer'],
      ['ro_handgunner', 'ro_toxotes'],
    ] as const) {
      expect(costOf(g) * 5).toBe(costOf(b) * 6);
      for (const seed of [521, 522, 523, 524]) {
        const [x, y] = priceDuel(seed, g, 5, b, 6, 180, 50);
        if (x > y) gunWins++;
        fights++;
      }
    }
    expect(gunWins).toBeGreaterThanOrEqual(fights * 0.25);
    expect(gunWins).toBeLessThanOrEqual(fights * 0.95);
  });
});

/** A finished level 1 Town Hall of `owner` at (x, z) in its own city. */
function townHall(world: World, owner: number, x: number, z: number): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type: 'town_hall',
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 240,
    integrity: 3000,
    maxIntegrity: 3000,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('town_hall'),
  };
  world.addBuilding(b);
  setFootprint(world, b, true);
  const city: City = { id: world.newCityId(), owner, name: 'Test', x, z, level: 1, capital: false, radius: 0, townHall: b.id, region: -1, farmSlots: [], founded: 0, ...cityDefaults() };
  world.addCity(city);
  b.city = city.id;
  return b;
}

describe('B2: stone throwers against buildings', () => {
  it('hit buildings and wall pieces alike: 320 a stone (play-test round 13, conquer; was 250 and 90)', () => {
    const w = RANGED.stone_thrower;
    expect(weaponStructure(w, { type: 'town_hall' } as Building)).toBe(320);
    expect(weaponStructure(w, { type: 'watch_fort' } as Building)).toBe(320);
    for (const type of ['wall', 'gate', 'tower'] as const) expect(weaponStructure(w, { type } as Building)).toBe(320);
    // Trebuchets hit buildings harder than stone throwers (lead, round 10b): 550 on everything since round 13.
    expect(weaponStructure(RANGED.trebuchet, { type: 'town_hall' } as Building)).toBe(550);
  });

  it('two stone throwers break a Town Hall in about two minutes (round 10b: about 200 s; was about 600 s)', () => {
    const times: number[] = [];
    for (const seed of [801, 802, 803]) {
      const world = flatWorld(seed, 400);
      world.player(0).age = 3;
      const th = townHall(world, 1, 200, 260);
      const a = world.spawnSquad(0, 'jp_ishihajiki', { x: 190, z: 180 }, 0);
      const b = world.spawnSquad(0, 'jp_ishihajiki', { x: 210, z: 180 }, 0);
      world.issue({ kind: 'attackBuilding', squadIds: [a.id, b.id], target: th.id });
      let seen = 0;
      let broke = false;
      run(world, 600, (log: Logged[]) => {
        for (; seen < log.length; seen++) if (log[seen]!.e.kind === 'hallBroken') broke = true;
        return broke;
      });
      expect(broke).toBe(true);
      times.push(world.time);
    }
    const mean = times.reduce((s, t) => s + t, 0) / times.length;
    // Play-test round 13 (conquer): 320 a stone (was 250).
    expect(mean).toBeGreaterThan(90);
    expect(mean).toBeLessThan(200);
  });
});

describe('B3: research tracks', () => {
  it('every Library track has its levels on ages 1, 2, 4 and 5, all within the last age', () => {
    for (const track of ['military', 'civic', 'commerce', 'science'] as const) {
      const ages = TECHS.filter((t) => t.track === track).sort((a, b) => a.level - b.level).map((t) => t.minAge);
      expect(ages).toEqual([1, 2, 4, 5]);
    }
    for (const t of TECHS) expect(t.minAge).toBeLessThanOrEqual(LAST_AGE);
  });
});

describe('B5: units that change their job', () => {
  it('Egypt archers stay on the composite bow; Naffatun train beside them at the Barracks in ages 4 and 5', () => {
    expect(ROSTER.egypt.archers).not.toContain('eg_naffatun');
    expect(ROSTER.egypt.archers![2]).toBe('eg_fatimid_archer');
    expect(EXTRA_UNITS).toContainEqual({ id: 'eg_naffatun', building: 'barracks', minAge: 4, maxAge: 5, limit: 0 });
  });

  it('horse archers stay as they are after the line upgrade and can still be trained, not before it', () => {
    const world = flatWorld(9);
    // Player 1 plays Egypt here.
    world.players[1]!.nation = 'egypt';
    const ps = world.player(1);
    ps.age = 3;
    ps.lineUnit.heavyCav = 'eg_mamluk_horse_archer';
    const ha = world.spawnSquad(1, 'eg_mamluk_horse_archer', { x: 100, z: 100 }, 0);
    expect(keptTrainable('egypt', 'eg_mamluk_horse_archer', 'eg_heavy_chariot', 3)).toBe(false);
    expect(keptTrainable('egypt', 'eg_mamluk_horse_archer', 'eg_mamluk_horse_archer', 3)).toBe(false);
    ps.age = 4;
    applyLineUpgrade(world, 1, 'heavyCav', 'eg_burji_mamluk');
    expect(ps.lineUnit.heavyCav).toBe('eg_burji_mamluk');
    expect(ha.type.id).toBe('eg_mamluk_horse_archer');
    expect(keptTrainable('egypt', 'eg_mamluk_horse_archer', 'eg_burji_mamluk', 4)).toBe(true);
    expect(keptTrainable('egypt', 'eg_mamluk_horse_archer', 'eg_burji_mamluk', 6)).toBe(false);
    expect(keptTrainable('japan', 'jp_bushi_horse_archer', 'jp_kiba_raider', 4)).toBe(true);
    const stable = { type: 'stable', owner: 1, state: 'done', city: -1 } as Building;
    expect(trainProblem(world, stable, 'eg_mamluk_horse_archer')).toBe('');
    expect(trainProblem(world, stable, 'eg_burji_mamluk')).toBe('');
    expect(trainProblem(world, stable, 'eg_heavy_chariot')).toBe('Not available in this age');
  });
});

describe('B6: the testudo', () => {
  it('blocks 0.97 from the front and 0.75 from the flank, with no Roman guard on top while formed', () => {
    expect(TESTUDO.front).toBe(0.97);
    expect(TESTUDO.flank).toBe(0.75);
    const world = flatWorld(11);
    const leg = world.spawnSquad(1, 'ro_palatinus', { x: 100, z: 100 }, 0);
    const man = leg.soldiers[0]!;
    const bow = RANGED.composite;
    // A shot from straight in front of the man.
    const fx = man.pos.x + Math.sin(man.facing) * 30;
    const fz = man.pos.z + Math.cos(man.facing) * 30;
    const open = shieldBlockOn('arrow', bow, fx, fz, man, leg, world.time);
    leg.testudo = true;
    expect(shieldBlockOn('arrow', bow, fx, fz, man, leg, world.time)).toBeCloseTo(testudoBlock('arrow', bow, 'front'), 9);
    expect(testudoBlock('arrow', bow, 'front')).toBeGreaterThan(open);
  });
});

describe('B8: early chariots (watch item)', () => {
  it('two Heavy Chariot squads do not beat two braced Fyrd spear squads', () => {
    for (const seed of [701, 702, 703]) {
      const world = flatWorld(seed, 400);
      const ch = [world.spawnSquad(1, 'eg_heavy_chariot', { x: 190, z: 150 }, 0), world.spawnSquad(1, 'eg_heavy_chariot', { x: 215, z: 150 }, 0)];
      const sp = [world.spawnSquad(0, 'en_fyrd_spear', { x: 190, z: 210 }, Math.PI), world.spawnSquad(0, 'en_fyrd_spear', { x: 215, z: 210 }, Math.PI)];
      world.issue({ kind: 'setStance', squadIds: sp.map((s) => s.id), stance: 'standGround' });
      for (let i = 0; i < 2; i++) world.issue({ kind: 'attack', squadIds: [ch[i]!.id], target: sp[i]!.id });
      run(world, 120);
      const chariots = aliveOf(world, ch[0]!.id) + aliveOf(world, ch[1]!.id);
      const spears = aliveOf(world, sp[0]!.id) + aliveOf(world, sp[1]!.id);
      expect(spears).toBeGreaterThan(sp[0]!.soldiers.length);
      expect(chariots).toBeLessThanOrEqual(2);
    }
  });

  it('a Briton Chariot squad needs well over half a minute to cut down five citizens', () => {
    for (const seed of [711, 712, 713, 714]) {
      const world = flatWorld(seed, 400);
      const ch = world.spawnSquad(1, 'en_briton_chariot', { x: 200, z: 150 }, 0);
      const cits = [0, 1, 2, 3, 4].map((k) => world.spawnSquad(0, 'jp_citizen', { x: 190 + k * 5, z: 200 }, Math.PI));
      world.issue({ kind: 'attack', squadIds: [ch.id], target: cits[0]!.id });
      const log = run(world, 40);
      const dead = ofKind(log, 'death').filter((d) => cits.some((c) => c.id === d.squad)).length;
      expect(dead).toBeLessThan(5);
    }
  });
});

describe('B9: spears against shock infantry', () => {
  it('a spear or pike on foot loses land chance against foot without one; riders and spear on spear are untouched', () => {
    const world = flatWorld(13);
    const spear = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    const shock = world.spawnSquad(1, 'jp_sohei', { x: 80, z: 50 }, 0);
    const spear2 = world.spawnSquad(1, 'en_fyrd_spear', { x: 110, z: 50 }, 0);
    const knight = world.spawnSquad(1, 'en_knight', { x: 140, z: 50 }, 0);
    expect(spearFootEdge(spear, shock)).toBe(SPEAR_FOOT_EDGE);
    expect(spearFootEdge(shock, spear)).toBe(0);
    expect(spearFootEdge(spear, spear2)).toBe(0);
    expect(spearFootEdge(spear, knight)).toBe(0);
    // Spears still meet riders point first.
    expect(mountedEdge(spear, knight)).toBeGreaterThan(0);
    expect(BRACE_MIN).toBeLessThan(0.9);
  });

  it('at equal price (4 spear squads against 3 shock squads, 360 each) spears no longer win clearly', () => {
    let spearWins = 0;
    let duels = 0;
    for (const [sp, sh] of [
      ['en_fyrd_spear', 'en_huscarl'],
      ['jp_yari_ashigaru', 'jp_sohei'],
      ['eg_fatimid_spear', 'eg_fatimid_guard'],
      ['ro_triarius', 'ro_legionary'],
    ] as const) {
      expect(costOf(sp) * 4).toBe(costOf(sh) * 3);
      for (const seed of [601, 602, 603, 604, 605, 606, 607, 608]) {
        const [x, y] = priceDuel(seed, sp, 4, sh, 3, 120, 30);
        if (x > y) spearWins++;
        duels++;
      }
    }
    // Before round 10b the spears won every one of these, keeping about 260 of their 360.
    expect(spearWins).toBeLessThanOrEqual(duels * 0.75);
    expect(spearWins).toBeGreaterThanOrEqual(duels * 0.25);
  });
});

describe('out of supply (no attrition deaths)', () => {
  it('the penalty numbers: melee skill -0.06, hit chance -15 percent, fatigue 30 percent faster; Military 3 halves them', () => {
    const world = flatWorld(15);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    expect([supplySkill(sq), supplyAim(sq), supplyTire(sq)]).toEqual([0, 1, 1]);
    sq.supplyCut = 1;
    expect(supplySkill(sq)).toBeCloseTo(NO_SUPPLY_SKILL, 9);
    expect(supplyAim(sq)).toBeCloseTo(1 - NO_SUPPLY_ACCURACY, 9);
    expect(supplyTire(sq)).toBeCloseTo(1 + NO_SUPPLY_FATIGUE, 9);
    expect([NO_SUPPLY_SKILL, NO_SUPPLY_ACCURACY, NO_SUPPLY_FATIGUE]).toEqual([0.06, 0.15, 0.3]);
  });

  it('comes after the grace time in unowned land, goes away by an own supply wagon, and never kills', () => {
    // A flat test map has no cities: all of it is unowned land.
    const world = flatWorld(17, 300);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150, z: 150 }, 0);
    const log = run(world, SUPPLY_GRACE - 2);
    expect(sq.unsupplied).toBeGreaterThan(0);
    expect(sq.supplyCut).toBe(0);
    run(world, 4, undefined, log);
    expect(sq.supplyCut).toBe(1);
    // A supply wagon 15 m behind: supplied again within a visit (once a second).
    const wagon = world.spawnSquad(0, 'jp_supply', { x: 150, z: 135 }, 0);
    run(world, 1.5, undefined, log);
    expect(sq.supplyCut).toBe(0);
    expect(sq.unsupplied).toBe(0);
    // The wagon itself is not military: never cut.
    expect(wagon.supplyCut).toBe(0);
    // The wagon drives off: the grace time starts again.
    world.issue({ kind: 'move', squadIds: [wagon.id], target: { x: 150, z: 40 }, facing: Math.PI, frontage: null });
    run(world, SUPPLY_GRACE + 25, undefined, log);
    expect(sq.supplyCut).toBe(1);
    expect(ofKind(log, 'death')).toHaveLength(0);
  });

  it('Military 3 (Logistics) halves the penalty', () => {
    const world = flatWorld(19, 300);
    world.player(0).techs.push('military_1', 'military_2', 'military_3');
    refreshPlayer(world, 0);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150, z: 150 }, 0);
    run(world, SUPPLY_GRACE + 2);
    expect(sq.supplyCut).toBe(0.5);
  });

  it('an out of supply squad loses a melee it would otherwise draw', () => {
    let cutWins = 0;
    let cutLeft = 0;
    let fedLeft = 0;
    // Round 13 (HP pool): one mirror melee is close to a coin toss, so the penalty shows over 20 seeds.
    for (let seed = 31; seed < 51; seed++) {
      const world = flatWorld(seed, 300);
      const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150, z: 140 }, 0);
      const b = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 150, z: 160 }, Math.PI);
      // Player 1 keeps a wagon beside its squad; player 0 has none.
      world.spawnSquad(1, 'jp_supply', { x: 150, z: 180 }, Math.PI);
      run(world, SUPPLY_GRACE + 1);
      expect(a.supplyCut).toBe(1);
      expect(b.supplyCut).toBe(0);
      world.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
      world.issue({ kind: 'attack', squadIds: [b.id], target: a.id });
      run(world, 90);
      cutLeft += aliveOf(world, a.id);
      fedLeft += aliveOf(world, b.id);
      if (aliveOf(world, a.id) > aliveOf(world, b.id)) cutWins++;
    }
    expect(fedLeft).toBeGreaterThan(cutLeft * 1.2);
    expect(cutWins).toBeLessThanOrEqual(9);
  });
});
