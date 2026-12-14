// England and Rome uniques of builder england-rome (play-test round 10b, sim/nations and the Longbow Palings
// ability): Longbow Palings, Bill Hooks, Warwolf Siege Train (England), Viae, Castra Aestiva, Cohort Drill,
// Marian Reforms (Rome). Each: the effect with the tech, nothing without it, and a replay of the commands
// to the same world. Murder Holes, Network of Castles and Theodosian Walls are in nationStructures.test.ts,
// Hollow Square in hollowSquare.test.ts, Pila in pila.test.ts.

import { describe, expect, it } from 'vitest';
import { PALINGS } from '../../src/data/abilities';
import { BUILDINGS } from '../../src/data/buildings';
import { SIEGE_CAMP } from '../../src/data/camps';
import { FIELDWORKS } from '../../src/data/fieldworks';
import type { NationId } from '../../src/data/nations';
import { COHORT_DRILL, MARCHING_CAMPS, MARIAN, VIAE, WARWOLF_TRAIN } from '../../src/data/nationTechs';
import type { PlayerInfo } from '../../src/data/players';
import { TESTUDO } from '../../src/data/rome';
import { getTech, siteTechs } from '../../src/data/techs';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { worldHash } from '../../src/save/hash';
import { abilityProblem, abilitiesOfSquad, slotOf } from '../../src/sim/abilities';
import { GENERAL_TOUGHNESS } from '../../src/data/armies';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { boostAll, refreshPlayer, spawnFor } from '../../src/sim/economy/players';
import { econOf } from '../../src/sim/economy/state';
import { researchProblem } from '../../src/sim/economy/research';
import { castSkill } from '../../src/sim/generals';
import { nationFx } from '../../src/sim/nations';
import { isDrilled, testudoPace } from '../../src/sim/nations/cohortDrill';
import { onViae } from '../../src/sim/nations/viae';
import type { TradeRoad } from '../../src/sim/economy/roads';
import type { Army, Squad } from '../../src/sim/types';
import { World, type CommandRecord } from '../../src/sim/World';
import { ofKind, run } from './combatHelpers';
import { addBuilding, addCity } from './fortsHelpers';
import { flatMap } from './helpers';

/** Player 0 of `nation`, player 1 its enemy (Japan, or Egypt when player 0 is Japan). */
function worldOf(nation: NationId, seed = 3, size = 240): World {
  const players: PlayerInfo[] = [
    { id: 0, name: 'Me', nation, color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'Foe', nation: nation === 'japan' ? 'egypt' : 'japan', color: 0xd63a2f, isHuman: false },
  ];
  return new World(flatMap(size), { players, seed });
}

/** Give `player` the tech as research would (fx, types and every squad's boosted type). */
function grant(world: World, player: number, tech: string): void {
  world.player(player).techs.push(tech);
  refreshPlayer(world, player);
  boostAll(world, player);
}

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;

/** An army led by the squads' nation's general, `side` m to the side of the first squad (the testudo needs him). */
function led(world: World, squads: Squad[], side = 12): Squad {
  const s0 = squads[0]!;
  const type = UNIT_TYPES.find((u) => u.nation === s0.type.nation && u.special === 'general')!;
  const general = world.spawnSquad(s0.owner, type.id, { x: s0.anchor.x + side, z: s0.anchor.z }, s0.facing);
  const army: Army = {
    id: world.newArmyId(),
    owner: s0.owner,
    name: '1st Legion',
    squads: [general.id, ...squads.map((q) => q.id)],
    general: general.id,
    doctrine: 'bold',
    order: { kind: 'none' },
    label: '',
    path: [],
    reinforce: false,
    autoSkills: { rally: false, inspire: false, forcedMarch: false },
    strength0: 0,
  };
  world.addArmy(army);
  for (const q of squads) q.army = army.id;
  general.army = army.id;
  return general;
}

describe('the England and Rome tech rows', () => {
  it('each nation has its six uniques at the buildings section 2 names (Enclosures and Kavallarioi swapped)', () => {
    const ids = (nation: NationId): string[] =>
      ['town_hall', 'barracks', 'forge', 'siege_works', 'stable', 'farm'].flatMap((s) => siteTechs(s, nation, true).map((t) => t.id));
    expect(ids('england').sort()).toEqual(['bill_hooks', 'hollow_square', 'longbow_palings', 'murder_holes', 'network_of_castles', 'warwolf_train']);
    expect(ids('rome').sort()).toEqual(['cohort_drill', 'marching_camps', 'marian_reforms', 'pila', 'theodosian_walls', 'viae']);
    expect(getTech('warwolf_train')!.at).toBe('siege_works');
    expect(getTech('viae')!.at).toBe('town_hall');
  });

  it('a Town Hall and a Siege Works research their nation techs; another nation cannot', () => {
    const world = worldOf('rome');
    const city = addCity(world, 0, 100, 100);
    const hall = world.getBuilding(city.townHall)!;
    world.player(0).age = 2;
    expect(researchProblem(world, hall, 'viae')).toBe('');
    expect(researchProblem(world, hall, 'murder_holes')).toBe('Not for this nation');
    const eng = worldOf('england');
    const works = addBuilding(eng, 'siege_works', 0, -1, 100, 100);
    eng.player(0).age = 4;
    expect(researchProblem(eng, works, 'warwolf_train')).toBe('');
  });

  it('a tech only counts for its own nation', () => {
    const world = worldOf('japan');
    grant(world, 0, 'viae');
    expect(nationFx(world, 0).viae).toBe(false);
  });
});

describe('Longbow Palings (England)', () => {
  /** An English longbow squad facing an enemy squad 60 m away. */
  function setup(tech: boolean, seed = 5): { world: World; bows: Squad } {
    const world = worldOf('england', seed);
    world.player(0).resources.timber = 0;
    if (tech) grant(world, 0, 'longbow_palings');
    const bows = world.spawnSquad(0, 'en_longbowman', { x: 120, z: 90 }, 0);
    world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 150 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [bows.id], stance: 'holdFire' });
    return { world, bows };
  }

  it('drives 3 free stakes in 8 s, and the paid Plant Stakes is greyed out', () => {
    const { world, bows } = setup(true);
    run(world, 0.1);
    expect(abilityProblem(world, bows, slotOf(bows, 'plantStakes')!)).toBe('Longbow Palings replace it');
    world.issue({ kind: 'ability', player: 0, squadIds: [bows.id], ability: 'palings', mode: 'use' });
    run(world, 0.2);
    const sites = world.fieldworks.filter((f) => f.kind === 'stakes' && f.owner === 0);
    expect(sites.length).toBe(PALINGS.pieces);
    expect(world.player(0).resources.timber).toBe(0);
    run(world, PALINGS.time);
    expect(world.fieldworks.filter((f) => f.kind === 'stakes' && f.state === 'done').length).toBe(PALINGS.pieces);
    // Cooldown 45 s.
    world.issue({ kind: 'ability', player: 0, squadIds: [bows.id], ability: 'palings', mode: 'use' });
    const log = run(world, 0.2);
    expect(ofKind(log, 'refused')[0]?.reason).toMatch(/^Ready in/);
  });

  it('without the tech the button is refused and nothing is laid', () => {
    const { world, bows } = setup(false);
    world.issue({ kind: 'ability', player: 0, squadIds: [bows.id], ability: 'palings', mode: 'use' });
    const log = run(world, 3);
    expect(ofKind(log, 'refused')[0]?.reason).toBe('Needs Longbow Palings');
    expect(world.fieldworks.length).toBe(0);
  });

  it('the AI drives them by itself after a halt facing enemies', () => {
    const players: PlayerInfo[] = [
      { id: 0, name: 'Me', nation: 'japan', color: 0x2f6fdb, isHuman: true },
      { id: 1, name: 'AI', nation: 'england', color: 0xd63a2f, isHuman: false },
    ];
    const world = new World(flatMap(240), { players, seed: 7 });
    world.player(1).resources.timber = 0;
    grant(world, 1, 'longbow_palings');
    const bows = world.spawnSquad(1, 'en_longbowman', { x: 120, z: 150 }, Math.PI);
    world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 80 }, 0);
    world.issue({ kind: 'setStance', squadIds: [bows.id], stance: 'holdFire' });
    run(world, 6);
    expect(world.fieldworks.filter((f) => f.kind === 'stakes' && f.owner === 1).length).toBe(PALINGS.pieces);
  });
});

describe('Bill Hooks (England)', () => {
  /** Riders knocked down or killed in a melee of 2 billmen squads against a knight squad, over seeds. */
  function pulls(tech: boolean): { knock: number; knightsLost: number } {
    let knock = 0;
    let knightsLost = 0;
    for (const seed of [1, 2, 3, 4]) {
      const world = worldOf('england', seed);
      if (tech) grant(world, 0, 'bill_hooks');
      const bills = world.spawnSquad(0, 'en_billman', { x: 120, z: 110 }, 0);
      const knights = world.spawnSquad(1, 'jp_mounted_samurai', { x: 120, z: 116 }, Math.PI);
      world.issue({ kind: 'attack', squadIds: [knights.id], target: bills.id });
      world.issue({ kind: 'attack', squadIds: [bills.id], target: knights.id });
      const log = run(world, 25);
      const riders = new Set(knights.soldiers.map((s) => s.id));
      knock += ofKind(log, 'knockdown').filter((e) => riders.has(e.soldier)).length;
      knightsLost += knights.soldiers.length - alive(knights);
    }
    return { knock, knightsLost };
  }

  it('billmen with the tech pull riders down; without it they do not', () => {
    const on = pulls(true);
    const off = pulls(false);
    expect(on.knock).toBeGreaterThan(off.knock + 4);
    expect(on.knightsLost).toBeGreaterThanOrEqual(off.knightsLost);
  });
});

describe('Warwolf Siege Train (England)', () => {
  it('runs at 1.5 m/s and sets up in 35 s with the tech, 1.1 and 60 without', () => {
    for (const tech of [true, false]) {
      const world = worldOf('england');
      if (tech) grant(world, 0, 'warwolf_train');
      const ww = spawnFor(world, 0, 'en_warwolf', 100, 100, 0);
      expect(ww.type.runSpeed).toBeCloseTo(tech ? WARWOLF_TRAIN.run : getUnitType('en_warwolf')!.runSpeed, 5);
      world.issue({ kind: 'move', squadIds: [ww.id], target: { x: 100, z: 120 }, facing: null, frontage: null });
      run(world, 4);
      world.issue({ kind: 'stop', squadIds: [ww.id] });
      run(world, 0.2);
      // Setting up: counts down from 35 (60 without).
      expect(ww.gun!.deployed).toBe(false);
      expect(ww.gun!.setupLeft).toBeLessThanOrEqual(tech ? WARWOLF_TRAIN.setup : 60);
      expect(ww.gun!.setupLeft).toBeGreaterThan(tech ? WARWOLF_TRAIN.setup - 1 : 59 - 1);
      run(world, 36);
      expect(ww.gun!.deployed).toBe(tech);
    }
  });
});

describe('Viae (Rome)', () => {
  it('Roman squads move faster in own territory and faster still on an own trade road; not without the tech', () => {
    for (const tech of [true, false]) {
      const world = worldOf('rome');
      addCity(world, 0, 120, 120);
      if (tech) grant(world, 0, 'viae');
      const home = world.spawnSquad(0, 'ro_hastatus', { x: 130, z: 120 }, 0);
      const road = world.spawnSquad(0, 'ro_hastatus', { x: 30, z: 200 }, 0);
      const wild = world.spawnSquad(0, 'ro_hastatus', { x: 30, z: 30 }, 0);
      const base = home.type.runSpeed;
      (econOf(world).roads as TradeRoad[]).push({
        route: 99,
        owner: 0,
        from: 0,
        to: 0,
        points: [
          { x: 10, z: 200 },
          { x: 80, z: 200 },
        ],
        trips: 1,
        started: true,
        removed: false,
        fade: 1,
        laidA: 70,
        laidB: 0,
        version: 1,
      } as unknown as TradeRoad);
      run(world, 1);
      if (tech) {
        expect(home.type.runSpeed).toBeCloseTo(base * VIAE.land, 5);
        expect(road.type.runSpeed).toBeCloseTo(base * VIAE.road, 5);
        expect(onViae(wild)).toBe(false);
        expect(home.type.id).toBe('ro_hastatus');
      } else {
        expect(home.type.runSpeed).toBe(base);
        expect(road.type.runSpeed).toBe(base);
      }
    }
  });
});

describe('Castra Aestiva (Rome)', () => {
  function pitch(tech: boolean): { world: World; g: Squad; food: number } {
    const world = worldOf('rome', 4);
    if (tech) grant(world, 0, 'marching_camps');
    const r = world.player(0).resources;
    r.food = 1000;
    r.timber = 1000;
    r.wealth = 1000;
    const g = world.spawnSquad(0, 'ro_legate', { x: 120, z: 120 }, 0);
    run(world, 0.1);
    expect(castSkill(world, g, 'siegeCamp')).toBe(true);
    return { world, g, food: 1000 - r.food };
  }
  const camp = (world: World) => world.buildings.find((b) => b.type === 'siege_camp')!;

  it('goes up in 8 s, costs no food and gets a ring of 4 stakes that goes when the camp is struck', () => {
    const { world, g, food } = pitch(true);
    expect(food).toBe(0);
    run(world, MARCHING_CAMPS.pitch + 0.2);
    expect(camp(world).state).toBe('done');
    const ring = world.fieldworks.filter((f) => f.kind === 'stakes' && f.owner === 0 && f.state === 'done');
    expect(ring.length).toBe(MARCHING_CAMPS.stakes);
    // Each stake stands outside the camp's footprint.
    for (const f of ring) expect(Math.hypot(f.x - camp(world).x, f.z - camp(world).z)).toBeGreaterThan(BUILDINGS.siege_camp.w / 2);
    // Strike Camp (casting the skill again) pulls them up.
    world.issue({ kind: 'move', squadIds: [g.id], target: { x: 120, z: 200 }, facing: null, frontage: null });
    run(world, 30);
    expect(world.buildings.some((b) => b.type === 'siege_camp' && b.state !== 'razed')).toBe(false);
    expect(world.fieldworks.filter((f) => f.kind === 'stakes').length).toBe(0);
  });

  it('without the tech: 15 s, food paid, no stakes', () => {
    const { world, food } = pitch(false);
    expect(food).toBe(SIEGE_CAMP.cost.food);
    run(world, MARCHING_CAMPS.pitch + 0.2);
    expect(camp(world).state).toBe('site');
    run(world, BUILDINGS.siege_camp.buildTime);
    expect(camp(world).state).toBe('done');
    expect(world.fieldworks.length).toBe(0);
    expect(FIELDWORKS.stakes.antiCav).toBe(true);
  });
});

describe('Cohort Drill (Rome)', () => {
  /** A legionary block standing its ground, led, shot at by archers. */
  function block(tech: boolean): { world: World; leg: Squad; general: Squad } {
    const world = worldOf('rome', 361);
    if (tech) grant(world, 0, 'cohort_drill');
    const leg = world.spawnSquad(0, 'ro_legionary', { x: 120, z: 100 }, Math.PI);
    const general = led(world, [leg]);
    world.issue({ kind: 'setStance', squadIds: [leg.id], stance: 'standGround' });
    run(world, 1);
    expect(leg.testudo).toBe(true);
    return { world, leg, general };
  }

  it('moves faster formed, and holds 8 s after the general falls', () => {
    const { world, leg, general } = block(true);
    expect(isDrilled(leg)).toBe(true);
    expect(testudoPace(leg)).toBe(COHORT_DRILL.pace);
    // Round 10b: a general takes GENERAL_TOUGHNESS hits for one to count.
    for (let i = 0; i < GENERAL_TOUGHNESS; i++) killSoldier(world, combatStateOf(world), general.soldiers[0]!, general, null, 'melee', 99, 99, 0.3);
    run(world, 0.5);
    expect(leg.testudo).toBe(true);
    run(world, COHORT_DRILL.hold);
    expect(leg.testudo).toBe(false);
    // It never forms again without him.
    run(world, 3);
    expect(leg.testudo).toBe(false);
  });

  it('without the tech: the slow pace, and the block opens at once when the general falls', () => {
    const { world, leg, general } = block(false);
    expect(isDrilled(leg)).toBe(false);
    expect(testudoPace(leg)).toBe(TESTUDO.pace);
    // Round 10b: a general takes GENERAL_TOUGHNESS hits for one to count.
    for (let i = 0; i < GENERAL_TOUGHNESS; i++) killSoldier(world, combatStateOf(world), general.soldiers[0]!, general, null, 'melee', 99, 99, 0.3);
    run(world, 0.2);
    expect(leg.testudo).toBe(false);
  });

  it('closes up when an enemy comes within 1.5 times the usual distance', () => {
    for (const tech of [true, false]) {
      const world = worldOf('rome', 362);
      if (tech) grant(world, 0, 'cohort_drill');
      const leg = world.spawnSquad(0, 'ro_legionary', { x: 120, z: 100 }, 0);
      led(world, [leg], -12);
      // A foe 15 m away (gap between the blocks), standing still: inside 18 m, outside 12 m.
      const foe = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 100 + 15 + 8 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [foe.id, leg.id], stance: 'holdFire' });
      leg.target = foe.id;
      run(world, 1);
      expect(leg.testudo).toBe(tech);
    }
  });
});

describe('Marian Reforms (Rome)', () => {
  it('Roman foot squads come with 2 more men and squads standing refill to the new size; half the supply penalty', () => {
    const world = worldOf('rome');
    const before = spawnFor(world, 0, 'ro_legionary', 100, 100, 0);
    const size = getUnitType('ro_legionary')!.squadSize;
    expect(before.soldiers.length).toBe(size);
    grant(world, 0, 'marian_reforms');
    expect(before.type.squadSize).toBe(size + MARIAN.men);
    const after = spawnFor(world, 0, 'ro_legionary', 140, 100, 0);
    expect(after.soldiers.length).toBe(size + MARIAN.men);
    // Riders and crews are not foot.
    expect(spawnFor(world, 0, 'ro_eques', 60, 60, 0).soldiers.length).toBe(getUnitType('ro_eques')!.squadSize);
    // Out of supply on enemy-free open ground (no own territory here): half the penalty.
    run(world, 25);
    expect(after.supplyCut).toBeCloseTo(0.5, 5);
  });

  it('without the tech: the old size and the full penalty', () => {
    const world = worldOf('rome');
    const sq = spawnFor(world, 0, 'ro_legionary', 100, 100, 0);
    expect(sq.soldiers.length).toBe(getUnitType('ro_legionary')!.squadSize);
    run(world, 25);
    expect(sq.supplyCut).toBe(1);
  });

  it('a city refills a standing squad to its new size', () => {
    const world = worldOf('rome');
    const city = addCity(world, 0, 120, 120);
    void city;
    const r = world.player(0).resources;
    r.food = 5000;
    r.metal = 5000;
    r.wealth = 5000;
    r.timber = 5000;
    const sq = spawnFor(world, 0, 'ro_legionary', 130, 130, 0);
    grant(world, 0, 'marian_reforms');
    run(world, 90);
    expect(alive(sq)).toBe(getUnitType('ro_legionary')!.squadSize + MARIAN.men);
  });
});

describe('save replay', () => {
  it('replays a match of these uniques to the same world', () => {
    const setup = (w: World): Squad[] => {
      for (const t of ['longbow_palings', 'bill_hooks', 'warwolf_train']) grant(w, 0, t);
      w.player(0).resources.timber = 500;
      return [
        w.spawnSquad(0, 'en_longbowman', { x: 120, z: 90 }, 0),
        w.spawnSquad(0, 'en_billman', { x: 150, z: 100 }, 0),
        w.spawnSquad(1, 'jp_mounted_samurai', { x: 150, z: 170 }, Math.PI),
      ];
    };
    const a = worldOf('england', 21);
    const [bows, bills, riders] = setup(a);
    a.recorder = [];
    for (let t = 0; t < 700; t++) {
      if (t === 5) a.issue({ kind: 'ability', player: 0, squadIds: [bows!.id], ability: 'palings', mode: 'use' });
      if (t === 200) a.issue({ kind: 'attack', squadIds: [riders!.id], target: bills!.id });
      a.step();
    }
    const records: CommandRecord[] = a.recorder;
    expect(records.some((r) => r.cmd.kind === 'ability')).toBe(true);
    const b = worldOf('england', 21);
    setup(b);
    let i = 0;
    for (let t = 0; t < 700; t++) {
      while (i < records.length && records[i]!.tick === b.tick) b.issue(records[i++]!.cmd);
      b.step();
    }
    expect(worldHash(b).all).toBe(worldHash(a).all);
    expect(abilitiesOfSquad(b, b.getSquad(bows!.id)!).slots.map((s) => s.def.id)).toContain('palings');
  });

  it('a Roman run with every Rome unique of this file is the same twice', () => {
    const once = (): string => {
      const w = worldOf('rome', 31);
      addCity(w, 0, 120, 120);
      for (const t of ['viae', 'marching_camps', 'cohort_drill', 'marian_reforms']) grant(w, 0, t);
      const r = w.player(0).resources;
      r.food = 1000;
      r.timber = 1000;
      const leg = spawnFor(w, 0, 'ro_legionary', 120, 150, 0);
      const g = led(w, [leg]);
      w.spawnSquad(1, 'jp_yumi_archer', { x: 120, z: 200 }, Math.PI);
      run(w, 0.2);
      castSkill(w, g, 'siegeCamp');
      w.issue({ kind: 'attack', squadIds: [leg.id], target: w.squads[w.squads.length - 1]!.id });
      run(w, 40);
      return worldHash(w).all;
    };
    expect(once()).toBe(once());
  });
});
