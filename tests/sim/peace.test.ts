import { describe, expect, it } from 'vitest';
import { RAIDERS } from '../../src/data/events';
import { DEFAULT_RULES, type CombatRules } from '../../src/data/maps';
import { TRAP_ARM_TIME } from '../../src/data/traps';
import { aiOf } from '../../src/sim/ai';
import { areaGroups } from '../../src/sim/armies/groups';
import { captureProblem } from '../../src/sim/capture';
import { hostile } from '../../src/sim/cities/sides';
import { hurtSquad } from '../../src/sim/combat/damage';
import { poolHp } from '../../src/sim/combat/health';
import { combatStateOf } from '../../src/sim/combat/state';
import { civilTypeId } from '../../src/sim/economy';
import { placeBuilding } from '../../src/sim/economy/construction';
import { setupObjectives } from '../../src/sim/objectives';
import { objOf } from '../../src/sim/objectives/state';
import { atPeace, peaceRemaining, PEACE_REASON } from '../../src/sim/peace';
import { damageBuilding } from '../../src/sim/structures';
import type { SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { addBuilding, addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';

function start(rules: CombatRules = { peaceMinutes: 5 }, ai = false) {
  const w = new World(flat(400), {
    seed: 11, rules: { ...DEFAULT_RULES, ...rules },
    players: [FORT_PLAYERS[0]!, { ...FORT_PLAYERS[1]!, isHuman: !ai, difficulty: 'hard' }, { ...FORT_PLAYERS[2]!, neutral: true }],
  });
  const home = addCity(w, 0, 100, 100, 0, false);
  const enemy = addCity(w, 1, 300, 300, 0, false);
  w.player(0).governor = w.player(1).governor = 'off';
  rich(w, 0);
  return { w, home, enemy };
}

function run(w: World, seconds: number): SimEvent[] {
  const events: SimEvent[] = [];
  let seq = w.events.lastSeq;
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    w.step();
    seq = w.events.forEachSince(seq, e => { events.push(e); });
  }
  return events;
}

describe('opening peace treaty', () => {
  it('uses simulation time and resumes attacks at the end of the final protected tick', () => {
    const { w, home } = start();
    const hall = w.getBuilding(home.townHall)!;
    const sword = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 113 }, 0);
    const foe = w.spawnSquad(1, 'en_billman', { x: 100, z: 117 }, Math.PI);
    const neutral = w.spawnSquad(2, 'en_billman', { x: 103, z: 116 }, Math.PI);
    const men = [sword, foe, neutral];
    const hp = men.map(s => poolHp(s));
    expect(hostile(w, 0, 1)).toBe(true);
    expect(peaceRemaining(w)).toBe(300);
    damageBuilding(w, hall, 500, 'melee', 100, 0, 100, 1);
    hurtSquad(w, combatStateOf(w), sword, 10000, null, foe, 'melee', 100, 117, 0);
    const log = run(w, 4);
    expect(men.map(s => poolHp(s))).toEqual(hp);
    expect(men.every(s => s.target === -1 && !s.engaged)).toBe(true);
    expect(hall.integrity).toBe(hall.maxIntegrity);
    expect(w.projectiles).toHaveLength(0);
    expect(log.some(e => e.kind === 'wound' || e.kind === 'structureHit')).toBe(false);
    w.time = 300 - SIM_DT - 1e-9;
    expect(atPeace(w)).toBe(true);
    w.step();
    expect(atPeace(w)).toBe(false);
    w.issue({ kind: 'attack', squadIds: [sword.id], target: foe.id });
    run(w, 4);
    expect(men.some((s, i) => poolHp(s) < hp[i]!)).toBe(true);
  });

  it('refuses queued, army and area attacks without dropping civilian work or stopping construction', () => {
    const { w, home, enemy } = start();
    const squad = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 160, z: 100 }, 0);
    const target = w.spawnSquad(1, 'en_billman', { x: 190, z: 100 }, Math.PI);
    const farm = addBuilding(w, 'farm', 0, home.id, 120, 100);
    const farmer = w.spawnSquad(0, civilTypeId('japan', 'citizen'), farm, 0);
    const site = placeBuilding(w, 0, 'house', 80, 100, 0, home.id, false);
    const builder = w.spawnSquad(0, farmer.type.id, { x: 80, z: 106 }, 0);
    const squadIds = [squad.id];
    w.issue({ kind: 'work', player: 0, squadIds: [farmer.id], building: farm.id });
    w.issue({ kind: 'work', player: 0, squadIds: [builder.id], building: site.id });
    w.issue({ kind: 'attack', squadIds: [farmer.id], target: target.id });
    w.issue({ kind: 'attackBuilding', squadIds, target: enemy.townHall, queue: true });
    w.issue({ kind: 'attackMove', squadIds, target: enemy, facing: null, frontage: null, queue: true });
    w.issue({ kind: 'attackFieldwork', squadIds, fieldwork: 1 });
    w.issue({ kind: 'attackArea', player: 0, squadIds, x: 190, z: 100, r: 30 });
    w.issue({ kind: 'createArmy', player: 0, squadIds });
    w.step();
    const army = w.armies[0]!;
    w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'siege', city: enemy.id } });
    w.issue({ kind: 'sendAllArmies', player: 0, order: { kind: 'raid', region: enemy.region } });
    const events = run(w, 10);
    expect(events.filter(e => e.kind === 'refused' && e.reason === PEACE_REASON)).toHaveLength(2);
    expect(squad.queue).toHaveLength(0);
    expect(areaGroups(w)).toHaveLength(0);
    expect(army.order.kind).toBe('none');
    expect(farmer.job).toEqual({ kind: 'gather', building: farm.id });
    expect(w.player(0).stats.gathered.food).toBeGreaterThan(0);
    expect(site.progress).toBeGreaterThan(0);
  });

  it('keeps a city and a neutral objective uncontested without crediting peace time after expiry', () => {
    const { w } = start();
    const town = addCity(w, 1, 300, 100, 0, false);
    w.map.sites.push({ kind: 'sacredGrove', x: 160, z: 250, rot: 0, nation: '' });
    setupObjectives(w);
    const site = w.objectives.find(o => o.kind === 'sacredGrove')!;
    for (const z of [85, 115]) w.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z }, 0).stance = 'standGround';
    w.spawnSquad(0, 'jp_yari_ashigaru', site, 0).stance = 'standGround';
    run(w, 5);
    expect(captureProblem(w, 0, town.id)).toBe(PEACE_REASON);
    expect(town.capture).toBe(0);
    expect(site.capture).toBe(0);
    w.time = 300;
    run(w, 1);
    expect(town.capture).toBeGreaterThan(0);
    expect(site.capture).toBeGreaterThan(0);
    expect(site.capture).toBeLessThan(0.25);
  });

  it('arms traps while preserving their charges until the treaty ends', () => {
    const { w } = start();
    w.issue({ kind: 'placeTrap', player: 0, trap: 'spike_pit', x: 100, z: 130, host: -1 });
    w.step();
    const trap = w.traps[0]!;
    const charges = trap.charges;
    w.spawnSquad(1, 'en_billman', trap, 0).stance = 'standGround';
    run(w, TRAP_ARM_TIME + 1);
    expect(trap.state).toBe('armed');
    expect(trap.charges).toBe(charges);
    w.time = 300;
    run(w, 1);
    expect(trap.charges).toBeLessThan(charges);
  });

  it('allows a late-game AI to assemble troops but sends no attack waves or raiders', () => {
    const { w } = start({ peaceMinutes: 60 }, true);
    w.time = 1800;
    w.player(1).age = 4;
    rich(w, 1);
    for (let i = 0; i < 10; i++) {
      w.spawnSquad(1, 'en_billman', { x: 265 + i * 7, z: 320 }, Math.PI);
    }
    const events = run(w, 8);
    const mil = aiOf(w, 1)!.military;
    expect(mil.thinks).toBeGreaterThan(1);
    expect(mil.armies.homeSoldiers).toBeGreaterThan(0);
    expect(mil.armies.waves).toBe(0);
    expect(mil.armies.raid.id).toBe(-1);
    expect(events.some(e => e.kind === 'refused' && e.reason === PEACE_REASON)).toBe(false);
  });
});

describe('neutral raids', () => {
  it('preserves old defaults and defers warnings as well as raiders, then starts a normal wave', () => {
    for (const peaceMinutes of [undefined, 10]) {
      const { w } = start({ peaceMinutes });
      setupObjectives(w);
      const state = objOf(w);
      expect(state.nextRaid).toBe((peaceMinutes ?? 0) * 60 + RAIDERS.first);
      w.time = state.nextRaid - 1;
      run(w, .5);
      expect(state.raids).toHaveLength(0);
      w.time = state.nextRaid;
      w.step();
      expect(state.raids).toHaveLength(1);
      const raid = state.raids[0]!;
      expect(raid.event.state).toBe('announced');
      expect(raid.squads).toHaveLength(0);
      w.time = raid.event.startAt;
      w.step();
      expect(raid.squads.length).toBeGreaterThan(0);
    }
  });

  it('blocks player and quest raids independently of gold rushes and city-state garrisons', () => {
    for (const rules of [{ raiders: false }, { peaceMinutes: 15 }]) {
      const { w } = start(rules);
      w.map.sites.push({ kind: 'cityState', x: 300, z: 100, rot: 0, nation: 'england' },
        { kind: 'goldMine', x: 180, z: 200, rot: 0, nation: '' });
      w.map.deposits.push({ id: 1, kind: 'gold', x: 180, z: 200, radius: 9 });
      setupObjectives(w);
      const state = objOf(w);
      const town = w.objectives.find(o => o.kind === 'cityState')!;
      const mine = w.objectives.find(o => o.kind === 'goldMine')!;
      town.timer = state.nextRaid = state.nextRush = 0;
      mine.owner = 0;
      const events = run(w, 2);
      expect(events.filter(e => e.kind === 'eventAnnounced').map(e => e.eventKind)).toEqual(['goldRush']);
      expect(town.questLeft).toBe(0);
      expect(state.raids).toHaveLength(0);
      expect(w.squads.some(s => s.owner === 2)).toBe(true);
    }
  });
});
