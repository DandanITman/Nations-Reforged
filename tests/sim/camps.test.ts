// Siege camps (play-test round 5, sim/camps): the general's Siege Camp skill and its rules (still, no
// enemies near, the price, one camp per general and Strike Camp), the camp going up, healing, refills,
// rest and supply inside it, packing up when the general leaves or falls, burning, and the AI's use.

import { describe, expect, it, vi } from 'vitest';
import { woundSquad, woundSteps } from '../../src/sim/combat/health';
import { GENERAL_SKILLS } from '../../src/data/armies';
import { BUILDINGS } from '../../src/data/buildings';
import { SIEGE_CAMP } from '../../src/data/camps';
import { stepCamp } from '../../src/sim/ai/military/camp';
import type { ArmyManager } from '../../src/sim/ai/military/armies';
import { campAt, campOf } from '../../src/sim/camps';
import { GENERAL_TOUGHNESS } from '../../src/data/armies';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { cityHealCamp, setupSkirmishPlayer } from '../../src/sim/economy';
import { needsBuilders } from '../../src/sim/economy/work';
import { castSkill, skillCooldown, skillProblem } from '../../src/sim/generals';
import type { Army, Building, Command, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { worldHash } from '../../src/save/hash';
import { flatWorld, ofKind, run } from './combatHelpers';
import { flatMap, PLAYERS } from './helpers';

// Town Halls do not shoot here: squads stand in enemy land by a hall without losses to its arrows.
vi.mock('../../src/sim/combat/structureFire', async (orig) => ({ ...(await orig<object>()), stepStructureFire: () => undefined }));

const spear = 'jp_yari_ashigaru';

function rich(world: World, p = 0): void {
  const r = world.player(p).resources;
  r.food = 1000;
  r.timber = 1000;
  r.wealth = 1000;
}

/** A general standing at (x, z) with resources to spare. */
function general(world: World, x = 100, z = 100, owner = 0): Squad {
  rich(world, owner);
  return world.spawnSquad(owner, 'jp_taisho', { x, z }, 0);
}

function stand(sq: Squad): Squad {
  sq.stance = 'standGround';
  return sq;
}

const campBuilding = (world: World): Building | undefined => world.buildings.find((b) => b.type === 'siege_camp');

/** Pitch a camp for `g` and let it go up. */
function pitched(world: World, g: Squad): Building {
  run(world, 0.1);
  expect(castSkill(world, g, 'siegeCamp')).toBe(true);
  run(world, BUILDINGS.siege_camp.buildTime + 0.2);
  const b = campBuilding(world)!;
  expect(b.state).toBe('done');
  return b;
}

describe('Siege Camp skill', () => {
  it('pitches a camp where the general stands: paid, goes up in its build time, then cools down', () => {
    const world = flatWorld(1);
    const g = general(world);
    run(world, 0.1);
    const food = world.player(0).resources.food;
    const timber = world.player(0).resources.timber;
    world.issue({ kind: 'generalSkill', player: 0, squad: g.id, skill: 'siegeCamp' });
    const log = run(world, 0.05);
    expect(ofKind(log, 'skillUsed')).toEqual([expect.objectContaining({ squad: g.id, skill: 'siegeCamp' })]);
    expect(world.player(0).resources.food).toBeCloseTo(food - (SIEGE_CAMP.cost.food ?? 0));
    expect(world.player(0).resources.timber).toBeCloseTo(timber - (SIEGE_CAMP.cost.timber ?? 0));
    const b = campBuilding(world)!;
    expect(b.state).toBe('site');
    expect(b.owner).toBe(0);
    expect(b.city).toBe(-1);
    expect(Math.hypot(b.x - g.soldiers[0]!.pos.x, b.z - g.soldiers[0]!.pos.z)).toBeLessThan(0.01);
    // No citizen builds or repairs it.
    expect(needsBuilders(b)).toBe(false);
    // Not up yet: it heals no one.
    expect(campAt(world, 0, b.x, b.z)).toBeNull();
    const up = run(world, BUILDINGS.siege_camp.buildTime + 0.2);
    expect(b.state).toBe('done');
    expect(b.integrity).toBe(b.maxIntegrity);
    expect(b.maxIntegrity).toBe(400);
    expect(ofKind(up, 'buildingDone').map((e) => e.building)).toEqual([b.id]);
    expect(campAt(world, 0, b.x + SIEGE_CAMP.radius - 1, b.z)).toBe(b);
    expect(campAt(world, 0, b.x + SIEGE_CAMP.radius + 1, b.z)).toBeNull();
    expect(campAt(world, 1, b.x, b.z)).toBeNull();
  });

  it('needs the general standing still, no enemy near and the price', () => {
    const world = flatWorld(2);
    const g = general(world);
    run(world, 0.1);
    world.issue({ kind: 'move', squadIds: [g.id], target: { x: 100, z: 160 }, facing: 0, frontage: null });
    run(world, 0.5);
    expect(skillProblem(world, g, 'siegeCamp')).toBe('The general must stand still');
    run(world, 40);
    expect(skillProblem(world, g, 'siegeCamp')).toBeNull();
    world.player(0).resources.food = 50;
    expect(skillProblem(world, g, 'siegeCamp')).toMatch(/^Not enough/);
    world.issue({ kind: 'generalSkill', player: 0, squad: g.id, skill: 'siegeCamp' });
    const log = run(world, 0.05);
    expect(ofKind(log, 'refused')[0]?.reason).toMatch(/^Not enough/);
    expect(campBuilding(world)).toBeUndefined();
    // Not a general.
    const sq = world.spawnSquad(0, spear, { x: 160, z: 160 }, 0);
    expect(skillProblem(world, sq, 'siegeCamp')).toBe('Not a general');
  });

  it('refuses with an enemy squad within SIEGE_CAMP.clear, not with one further off', () => {
    const world = flatWorld(21);
    const g = general(world);
    stand(world.spawnSquad(1, spear, { x: 100 + SIEGE_CAMP.clear - 8, z: 100 }, 0));
    run(world, 0.1);
    expect(skillProblem(world, g, 'siegeCamp')).toBe('Enemies are too close');
    const w2 = flatWorld(21);
    const g2 = general(w2);
    stand(w2.spawnSquad(1, spear, { x: 100 + SIEGE_CAMP.clear + 15, z: 100 }, 0));
    run(w2, 0.1);
    expect(skillProblem(w2, g2, 'siegeCamp')).toBeNull();
  });

  it('one camp per general: casting again strikes it, and a new one waits for the cooldown', () => {
    const world = flatWorld(3);
    const g = general(world);
    const b = pitched(world, g);
    expect(campOf(world, g.id)?.b).toBe(b);
    // With a camp the button is Strike Camp: ready at once.
    expect(skillCooldown(world, g.id, 'siegeCamp')).toBe(0);
    expect(skillProblem(world, g, 'siegeCamp')).toBeNull();
    world.issue({ kind: 'generalSkill', player: 0, squad: g.id, skill: 'siegeCamp' });
    const log = run(world, 0.05);
    expect(ofKind(log, 'campStruck')).toEqual([expect.objectContaining({ building: b.id, reason: 'order', squad: g.id })]);
    expect(ofKind(log, 'skillUsed')).toHaveLength(0);
    expect(world.getBuilding(b.id)).toBeUndefined();
    expect(campOf(world, g.id)).toBeUndefined();
    const left = skillCooldown(world, g.id, 'siegeCamp');
    expect(left).toBeGreaterThan(GENERAL_SKILLS.siegeCamp.cooldown - BUILDINGS.siege_camp.buildTime - 1);
    expect(skillProblem(world, g, 'siegeCamp')).toMatch(/^Ready in/);
    run(world, left + 0.1);
    expect(castSkill(world, g, 'siegeCamp')).toBe(true);
    // Two generals, two camps.
    const g2 = world.spawnSquad(0, 'jp_taisho', { x: 180, z: 180 }, 0);
    run(world, 0.1);
    expect(castSkill(world, g2, 'siegeCamp')).toBe(true);
    expect(world.buildings.filter((x) => x.type === 'siege_camp')).toHaveLength(2);
  });
});

describe('Siege camp effects', () => {
  it('heals and refills resting squads inside it, a little slower than a city, and rests them', () => {
    const world = flatWorld(4);
    const g = general(world);
    const b = pitched(world, g);
    const inside = stand(world.spawnSquad(0, spear, { x: b.x + 12, z: b.z }, 0));
    const outside = stand(world.spawnSquad(0, spear, { x: b.x + 70, z: b.z + 40 }, 0));
    run(world, 2);
    for (const sq of [inside, outside]) {
      woundSquad(sq, 4);
      for (const so of sq.soldiers) so.fatigue = 0.8;
    }
    run(world, 5);
    // Extra rest: about SIEGE_CAMP.rest a second more.
    const mean = (sq: Squad): number => sq.soldiers.reduce((s, so) => s + so.fatigue, 0) / sq.soldiers.length;
    expect(mean(outside) - mean(inside)).toBeGreaterThan(SIEGE_CAMP.rest * 3.5);
    expect(cityHealCamp(world, inside)).toBe(b.id);
    expect(cityHealCamp(world, outside)).toBe(-1);
    run(world, 20);
    const wounded = (sq: Squad): number => woundSteps(sq);
    expect(wounded(inside)).toBe(0);
    expect(wounded(outside)).toBe(4);
    // A missing soldier joins for his share of the price.
    const cs = combatStateOf(world);
    killSoldier(world, cs, inside.soldiers[0]!, inside, null, 'melee', b.x + 12, b.z + 1, 0.2);
    const n = inside.soldiers.filter((so) => so.alive).length;
    const log = run(world, 25);
    expect(ofKind(log, 'reinforced').filter((e) => e.squad === inside.id).length).toBeGreaterThan(0);
    expect(inside.soldiers.filter((so) => so.alive).length).toBe(n + 1);
  });

  it('a wound heals in about 1 / SIEGE_CAMP.heal of the city time', () => {
    const world = flatWorld(5);
    const g = general(world);
    const b = pitched(world, g);
    const sq = stand(world.spawnSquad(0, spear, { x: b.x - 10, z: b.z }, 0));
    run(world, 2);
    woundSquad(sq, 2);
    const log = run(world, 14);
    const heals = log.filter((l) => l.e.kind === 'healed' && l.e.squad === sq.id).map((l) => l.time);
    expect(heals.length).toBeGreaterThanOrEqual(2);
    // City: one every 4 s; camp: one every 4 / 0.75, about 5.3 s (visits are once a second).
    expect(heals[1]! - heals[0]!).toBeGreaterThanOrEqual(5 - 1e-6);
    expect(heals[1]! - heals[0]!).toBeLessThanOrEqual(6 + 1e-6);
  });

  it('supplies its radius: in supply in enemy land inside the camp, out of supply outside', () => {
    const world = new World(flatMap(640), { players: PLAYERS, seed: 6 });
    for (const p of world.players) setupSkirmishPlayer(world, p.id);
    for (const ps of world.playerStates) ps.governor = 'off';
    const enemy = world.getCity(world.player(1).capital)!;
    const hall = world.getBuilding(enemy.townHall)!;
    // In the enemy's land (70 m round its hall here), out of the hall's reach (the camp needs 40 m clear).
    const dir = Math.atan2(world.getCity(world.player(0).capital)!.x - hall.x, world.getCity(world.player(0).capital)!.z - hall.z);
    const x = hall.x + Math.sin(dir) * 50;
    const z = hall.z + Math.cos(dir) * 50;
    expect(world.territory.ownerAt(x, z)).toBe(1);
    const g = general(world, x, z);
    const b = pitched(world, g);
    const inside = stand(world.spawnSquad(0, spear, { x: b.x - Math.sin(dir) * 6, z: b.z - Math.cos(dir) * 6 }, 0));
    // The same in enemy land, out of the camp: on the far side of the hall.
    const out = stand(world.spawnSquad(0, spear, { x: hall.x - Math.sin(dir) * 45, z: hall.z - Math.cos(dir) * 45 }, 0));
    run(world, 0.1);
    for (const sq of [inside, out]) for (const so of sq.soldiers) expect(world.territory.ownerAt(so.pos.x, so.pos.z)).toBe(1);
    const n = (sq: Squad): number => sq.soldiers.filter((so) => so.alive).length;
    const n0 = n(out);
    const log = run(world, 60);
    // Round 10b: no attrition deaths; the squad outside the camp fights worse instead.
    expect(ofKind(log, 'death').filter((e) => e.squad === inside.id || e.squad === out.id)).toHaveLength(0);
    expect(inside.supplyCut).toBe(0);
    expect(inside.unsupplied).toBe(0);
    expect(out.supplyCut).toBe(1);
    expect(n(inside)).toBe(inside.type.squadSize);
    expect(n(out)).toBe(n0);
  });
});

describe('Siege camp packing up', () => {
  it('packs up when the general goes more than SIEGE_CAMP.leash away', () => {
    const world = flatWorld(7);
    const g = general(world, 60, 60);
    const b = pitched(world, g);
    world.issue({ kind: 'move', squadIds: [g.id], target: { x: 60, z: 200 }, facing: 0, frontage: null });
    const log = run(world, 60, (l) => l.some((x) => x.e.kind === 'campStruck'));
    const struck = ofKind(log, 'campStruck');
    expect(struck).toEqual([expect.objectContaining({ building: b.id, reason: 'moved' })]);
    const lead = g.soldiers[0]!;
    expect(Math.hypot(lead.pos.x - b.x, lead.pos.z - b.z)).toBeGreaterThan(SIEGE_CAMP.leash);
    expect(Math.hypot(lead.pos.x - b.x, lead.pos.z - b.z)).toBeLessThan(SIEGE_CAMP.leash + 3);
    expect(world.getBuilding(b.id)).toBeUndefined();
    expect(campAt(world, 0, b.x, b.z)).toBeNull();
  });

  it('packs up when the general falls', () => {
    const world = flatWorld(8);
    const g = general(world);
    const b = pitched(world, g);
    const cs = combatStateOf(world);
    // Round 10b: a general takes GENERAL_TOUGHNESS hits for one to count.
    for (let i = 0; i < GENERAL_TOUGHNESS; i++) for (const so of g.soldiers) if (so.alive) killSoldier(world, cs, so, g, null, 'melee', 99, 99, 0.3);
    const log = run(world, 0.2);
    expect(ofKind(log, 'campStruck')).toEqual([expect.objectContaining({ building: b.id, reason: 'died' })]);
    expect(world.getBuilding(b.id)).toBeUndefined();
  });
});

describe('Burning a siege camp', () => {
  it('enemy foot torch it down; its ashes go after SIEGE_CAMP.ashTime', () => {
    const world = flatWorld(9);
    const g = general(world, 100, 100);
    const b = pitched(world, g);
    const foe = world.spawnSquad(1, spear, { x: 100, z: 160 }, Math.PI);
    world.issue({ kind: 'attackBuilding', squadIds: [foe.id], target: b.id });
    const log = run(world, 180, (l) => l.some((x) => x.e.kind === 'campStruck'));
    expect(ofKind(log, 'torchThrown').length).toBeGreaterThan(0);
    const razed = log.find((l) => l.e.kind === 'buildingRazed' && l.e.building === b.id);
    expect(razed).toBeDefined();
    const struck = log.find((l) => l.e.kind === 'campStruck');
    expect(struck?.e).toEqual(expect.objectContaining({ building: b.id, reason: 'burned' }));
    expect(struck!.time - razed!.time).toBeGreaterThanOrEqual(SIEGE_CAMP.ashTime - 0.06);
    expect(world.getBuilding(b.id)).toBeUndefined();
    expect(campOf(world, g.id)).toBeUndefined();
  });
});

describe('Siege camp determinism', () => {
  it('two worlds given the same commands stay equal', () => {
    const play = (): string => {
      const world = flatWorld(10);
      const g = general(world);
      const s = stand(world.spawnSquad(0, spear, { x: 110, z: 100 }, 0));
      run(world, 0.5);
      woundSquad(s, 3);
      world.issue({ kind: 'generalSkill', player: 0, squad: g.id, skill: 'siegeCamp' });
      run(world, 30);
      world.issue({ kind: 'move', squadIds: [g.id], target: { x: 100, z: 200 }, facing: 0, frontage: null });
      run(world, 40);
      return JSON.stringify(worldHash(world));
    };
    expect(play()).toBe(play());
  });
});

describe('AI siege camps', () => {
  /** A stand-in ArmyManager with just what stepCamp reads. */
  function manager(world: World, army: Army, city: number, danger: number[] = []): { mgr: ArmyManager; issued: Command[] } {
    const issued: Command[] = [];
    const slot = { id: army.id };
    const mgr = {
      m: {
        world,
        me: army.owner,
        seen: { danger },
        issue: (cmd: Command): boolean => {
          issued.push(cmd);
          world.issue(cmd);
          return true;
        },
      },
      wave: slot,
      waveTarget: city,
      armyOf: (s: unknown) => (s === slot ? army : undefined),
    } as unknown as ArmyManager;
    return { mgr, issued };
  }

  function setup(seed: number, distance: number): { world: World; g: Squad; army: Army; city: number; hall: Building } {
    const world = new World(flatMap(640), { players: PLAYERS, seed });
    for (const p of world.players) setupSkirmishPlayer(world, p.id);
    for (const ps of world.playerStates) ps.governor = 'off';
    const enemy = world.getCity(world.player(1).capital)!;
    const hall = world.getBuilding(enemy.townHall)!;
    const home = world.getCity(world.player(0).capital)!;
    const dir = Math.atan2(home.x - hall.x, home.z - hall.z);
    const g = general(world, hall.x + Math.sin(dir) * distance, hall.z + Math.cos(dir) * distance);
    const army: Army = {
      id: world.newArmyId(),
      owner: 0,
      name: '1st Army',
      squads: [g.id],
      general: g.id,
      doctrine: 'bold',
      // Set to Conquer City by each test just before stepCamp (the army brain would march him off).
      order: { kind: 'none' },
      label: '',
      path: [],
      reinforce: false,
      autoSkills: { rally: false, inspire: false, forcedMarch: false },
      strength0: 0,
    };
    world.addArmy(army);
    g.army = army.id;
    return { world, g, army, city: enemy.id, hall };
  }

  it('a wave general near the target and out of tower reach pitches a camp', () => {
    const { world, g, army, city, hall } = setup(11, 150);
    run(world, 0.2);
    army.order = { kind: 'conquer', city };
    const { mgr, issued } = manager(world, army, city, [hall.x, hall.z]);
    expect(stepCamp(mgr)).toBe(true);
    expect(issued).toEqual([{ kind: 'generalSkill', player: 0, squad: g.id, skill: 'siegeCamp' }]);
    run(world, 0.1);
    expect(campOf(world, g.id)).toBeDefined();
    // Asks once: a camp stands now.
    run(world, 10);
    expect(stepCamp(mgr)).toBe(false);
  });

  it('not within tower reach, not far from the target, not on other orders', () => {
    const near = setup(12, 80);
    run(near.world, 0.2);
    near.army.order = { kind: 'conquer', city: near.city };
    expect(stepCamp(manager(near.world, near.army, near.city, [near.hall.x, near.hall.z]).mgr)).toBe(false);
    const far = setup(13, 300);
    run(far.world, 0.2);
    far.army.order = { kind: 'siege', city: far.city };
    expect(stepCamp(manager(far.world, far.army, far.city, []).mgr)).toBe(false);
    const hold = setup(14, 150);
    hold.army.order = { kind: 'holdArea', x: 0, z: 0, r: 40 };
    run(hold.world, 0.2);
    expect(stepCamp(manager(hold.world, hold.army, hold.city, []).mgr)).toBe(false);
  });
});
