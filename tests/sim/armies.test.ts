// Armies (docs/TECH.md section 24.2): making armies, membership, order rules, the player's override,
// reinforcements, the Retreat order, fairness (the brain sees only what its owner sees), labels and
// paths, and determinism.

import { describe, expect, it } from 'vitest';
import { ARMY, DOCTRINES } from '../../src/data/armies';
import type { PlayerInfo } from '../../src/data/players';
import { armyStrength, orderProblem } from '../../src/sim/armies';
import { GENERAL_TOUGHNESS } from '../../src/data/armies';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import type { Army, ArmyOrder, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity } from './fortsHelpers';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

function world(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions = [
    { id: 0, name: 'West Field', x: 80, z: size / 2 },
    { id: 1, name: 'Red Ford', x: size - 100, z: size / 2 },
  ];
  return new World(map, { players: PLAYERS, seed });
}

/** Step `seconds`, logging events. */
function run(w: World, seconds: number, log: SimEvent[] = [], until?: () => boolean): SimEvent[] {
  let seq = w.events.lastSeq;
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => log.push(e));
    if (until?.()) break;
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

/** Squads of `owner` in a row at (x, z) facing `f`. */
function spawn(w: World, owner: number, types: string[], x: number, z: number, f: number): Squad[] {
  return types.map((t, i) => w.spawnSquad(owner, t, { x: x + (i % 4) * 12 * Math.cos(f), z: z - (i % 4) * 12 * Math.sin(f) + Math.floor(i / 4) * 14 }, f));
}

function makeArmy(w: World, squads: Squad[], player = 0): Army {
  const before = w.armies.length;
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  expect(w.armies.length).toBe(before + 1);
  return w.armies[w.armies.length - 1]!;
}

function order(w: World, a: Army, o: ArmyOrder): SimEvent[] {
  w.issue({ kind: 'armyOrder', player: a.owner, army: a.id, order: o });
  return run(w, 0.05);
}

const centre = (w: World, a: Army): { x: number; z: number } => {
  const s = a.squads.map((id) => w.getSquad(id)!).filter((q) => q !== undefined);
  return { x: s.reduce((t, q) => t + q.anchor.x, 0) / s.length, z: s.reduce((t, q) => t + q.anchor.z, 0) / s.length };
};

describe('making armies', () => {
  it('creates, adds, removes and disbands, keeping Squad.army in step', () => {
    const w = world();
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer', 'jp_taisho'], 60, 200, Math.PI / 2);
    const citizen = w.spawnSquad(0, 'jp_citizen', { x: 60, z: 260 }, 0);
    const enemy = w.spawnSquad(1, 'en_billman', { x: 400, z: 200 }, 0);
    const log: SimEvent[] = [];
    w.issue({ kind: 'createArmy', player: 0, squadIds: [s[0]!.id, s[1]!.id, citizen.id, enemy.id, s[0]!.id] });
    run(w, 0.05, log);
    expect(w.armies).toHaveLength(1);
    const a1 = w.armies[0]!;
    expect(a1.name).toBe('1st Army');
    expect(a1.owner).toBe(0);
    expect(a1.squads).toEqual([s[0]!.id, s[1]!.id]);
    expect(a1.general).toBe(-1);
    expect(a1.strength0).toBe(32);
    expect(s[0]!.army).toBe(a1.id);
    expect(citizen.army).toBe(-1);
    expect(enemy.army).toBe(-1);
    expect(ofKind(log, 'armyCreated')).toEqual([expect.objectContaining({ army: a1.id, owner: 0 })]);

    // A second army takes a squad from the first; the general squad becomes its general.
    w.issue({ kind: 'createArmy', player: 0, squadIds: [s[1]!.id, s[3]!.id] });
    run(w, 0.05, log);
    const a2 = w.armies[1]!;
    expect(a2.name).toBe('2nd Army');
    expect(a2.general).toBe(s[3]!.id);
    expect(a1.squads).toEqual([s[0]!.id]);
    expect(s[1]!.army).toBe(a2.id);

    w.issue({ kind: 'armyAdd', player: 0, army: a1.id, squadIds: [s[2]!.id, s[3]!.id, citizen.id] });
    run(w, 0.05, log);
    expect(a1.squads).toEqual([s[0]!.id, s[2]!.id, s[3]!.id]);
    expect(a1.general).toBe(s[3]!.id);
    expect(a2.general).toBe(-1);
    expect(a2.squads).toEqual([s[1]!.id]);

    // Another player cannot touch the army.
    w.issue({ kind: 'armyRemove', player: 1, squadIds: [s[0]!.id] });
    w.issue({ kind: 'disbandArmy', player: 1, army: a1.id });
    run(w, 0.05, log);
    expect(w.armies).toHaveLength(2);

    w.issue({ kind: 'armyRemove', player: 0, squadIds: [s[3]!.id] });
    run(w, 0.05, log);
    expect(a1.general).toBe(-1);
    expect(s[3]!.army).toBe(-1);

    // Removing the last squad disbands the army.
    w.issue({ kind: 'armyRemove', player: 0, squadIds: [s[1]!.id] });
    run(w, 0.05, log);
    expect(w.getArmy(a2.id)).toBeUndefined();
    expect(ofKind(log, 'armyDisbanded').map((e) => e.army)).toEqual([a2.id]);

    w.issue({ kind: 'disbandArmy', player: 0, army: a1.id });
    run(w, 0.05, log);
    expect(w.armies).toHaveLength(0);
    for (const q of s) expect(q.army).toBe(-1);
    // The lowest free name is used again.
    w.issue({ kind: 'createArmy', player: 0, squadIds: [s[2]!.id] });
    run(w, 0.05, log);
    expect(w.armies[0]!.name).toBe('1st Army');
  });

  it('refuses armies of civil units and more than ARMY.maxArmies', () => {
    const w = world();
    const citizen = w.spawnSquad(0, 'jp_citizen', { x: 60, z: 260 }, 0);
    const log: SimEvent[] = [];
    w.issue({ kind: 'createArmy', player: 0, squadIds: [citizen.id] });
    run(w, 0.05, log);
    expect(w.armies).toHaveLength(0);
    expect(ofKind(log, 'refused')).toHaveLength(1);
    for (let i = 0; i < ARMY.maxArmies + 1; i++) {
      const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 40 + i * 14, z: 100 }, 0);
      w.issue({ kind: 'createArmy', player: 0, squadIds: [sq.id] });
    }
    run(w, 0.05, log);
    expect(w.armies).toHaveLength(ARMY.maxArmies);
    expect(w.armies.map((a) => a.name)).toContain('9th Army');
    expect(ofKind(log, 'refused').at(-1)!.reason).toBe(`At most ${ARMY.maxArmies} armies`);
  });

  it('a destroyed squad leaves its army, a dead general leaves Army.general -1, an empty army is disbanded', () => {
    const w = world();
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_taisho'], 60, 200, 0);
    const a = makeArmy(w, s);
    expect(a.general).toBe(s[1]!.id);
    const cs = combatStateOf(w);
    // Round 10b: a general takes GENERAL_TOUGHNESS hits for one to count.
    for (let i = 0; i < GENERAL_TOUGHNESS; i++) for (const so of s[1]!.soldiers) killSoldier(w, cs, so, s[1]!, null, 'melee', 0, 0, 0);
    expect(s[1]!.destroyed).toBe(true);
    const log = run(w, 0.2);
    expect(a.squads).toEqual([s[0]!.id]);
    expect(a.general).toBe(-1);
    for (const so of s[0]!.soldiers) killSoldier(w, cs, so, s[0]!, null, 'melee', 0, 0, 0);
    run(w, 0.2, log);
    expect(w.getArmy(a.id)).toBeUndefined();
    expect(ofKind(log, 'armyDisbanded')).toHaveLength(1);
  });

  it('settings: doctrine, reinforce and auto-cast', () => {
    const w = world();
    const a = makeArmy(w, spawn(w, 0, ['jp_yari_ashigaru'], 60, 200, 0));
    expect(a.doctrine).toBe('methodical');
    w.issue({ kind: 'armySettings', player: 0, army: a.id, doctrine: 'bold', reinforce: true, autoSkills: { inspire: false } });
    run(w, 0.05);
    expect(a.doctrine).toBe('bold');
    expect(a.reinforce).toBe(true);
    expect(a.autoSkills).toEqual({ rally: true, inspire: false, forcedMarch: true });
    w.issue({ kind: 'armySettings', player: 0, army: a.id, doctrine: 'nonsense' as never, reinforce: null, autoSkills: null });
    run(w, 0.05);
    expect(a.doctrine).toBe('bold');
    expect(armyStrength(w, a)).toEqual({ soldiers: 16, strength: 16 });
  });
});

describe('order rules', () => {
  it('smart orders are refused without a general; unknown targets are refused', () => {
    const w = world();
    const city = addCity(w, 1, 380, 240);
    const own = addCity(w, 0, 80, 240);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru'], 60, 200, 0);
    const a = makeArmy(w, s);
    const log: SimEvent[] = [];
    for (const o of [
      { kind: 'conquer', city: city.id },
      { kind: 'siege', city: city.id },
      { kind: 'chainConquest', cities: [city.id] },
      { kind: 'frontLine', points: [{ x: 200, z: 100 }, { x: 200, z: 300 }], push: false },
    ] as ArmyOrder[]) {
      w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: o });
    }
    run(w, 0.05, log);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Needs a general', 'Needs a general', 'Needs a general', 'Needs a general']);
    expect(ofKind(log, 'armyOrdered')).toHaveLength(0);
    expect(a.order.kind).toBe('none');

    expect(orderProblem(w, a, { kind: 'attackRegion', x: Number.NaN, z: 3, r: 30 })).toBe('Unknown target');
    expect(orderProblem(w, a, { kind: 'attackRegion', x: 3, z: 3, r: 0 })).toBe('Unknown target');
    expect(orderProblem(w, a, { kind: 'defendCity', city: city.id })).toBe('Not your city');
    expect(orderProblem(w, a, { kind: 'defendCity', city: 999 })).toBe('Unknown city');
    expect(orderProblem(w, a, { kind: 'escort', squad: s[0]!.id })).toBe('Already in this army');
    expect(orderProblem(w, a, { kind: 'patrol', points: [] })).toBe('No route');
    expect(orderProblem(w, a, { kind: 'holdArea', x: Number.NaN, z: 3, r: 0 })).toBe('Unknown target');
    expect(orderProblem(w, a, { kind: 'defendCity', city: own.id })).toBeNull();

    // With a general the smart orders pass; an own city is not a conquest target.
    const g = w.spawnSquad(0, 'jp_taisho', { x: 70, z: 230 }, 0);
    w.issue({ kind: 'armyAdd', player: 0, army: a.id, squadIds: [g.id] });
    run(w, 0.05);
    expect(orderProblem(w, a, { kind: 'conquer', city: city.id })).toBeNull();
    expect(orderProblem(w, a, { kind: 'conquer', city: own.id })).toBe('Not an enemy city');
    const ev = order(w, a, { kind: 'siege', city: city.id });
    expect(ofKind(ev, 'armyOrdered')).toEqual([expect.objectContaining({ army: a.id, owner: 0, order: 'siege' })]);
    expect(a.order).toEqual({ kind: 'siege', city: city.id });
    expect(a.strength0).toBe(33);
  });

  it('sendAllArmies gives every army of the player the order, skips the ones that cannot take it', () => {
    const w = world();
    const a1 = makeArmy(w, spawn(w, 0, ['jp_yari_ashigaru'], 60, 200, 0));
    const a2 = makeArmy(w, spawn(w, 0, ['jp_bushi_archer'], 60, 260, 0));
    const b1 = makeArmy(w, spawn(w, 1, ['en_billman'], 400, 200, 0), 1);
    const city = addCity(w, 1, 380, 240);
    const log: SimEvent[] = [];
    w.issue({ kind: 'sendAllArmies', player: 0, order: { kind: 'attackRegion', x: 380, z: 240, r: 35 } });
    w.issue({ kind: 'sendAllArmies', player: 0, order: { kind: 'conquer', city: city.id } });
    run(w, 0.05, log);
    expect(a1.order).toEqual({ kind: 'attackRegion', x: 380, z: 240, r: 35 });
    expect(a2.order).toEqual({ kind: 'attackRegion', x: 380, z: 240, r: 35 });
    expect(b1.order.kind).toBe('none');
    expect(ofKind(log, 'armyOrdered').map((e) => e.army)).toEqual([a1.id, a2.id]);
    // No army has a general: the conquest is refused once.
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Needs a general']);
    // With a general in the second army, only that one takes it.
    const g = w.spawnSquad(0, 'jp_taisho', { x: 70, z: 280 }, 0);
    w.issue({ kind: 'armyAdd', player: 0, army: a2.id, squadIds: [g.id] });
    w.issue({ kind: 'sendAllArmies', player: 0, order: { kind: 'conquer', city: city.id } });
    const log2 = run(w, 0.05);
    expect(a1.order.kind).toBe('attackRegion');
    expect(a2.order).toEqual({ kind: 'conquer', city: city.id });
    expect(ofKind(log2, 'refused')).toHaveLength(0);
  });
});

describe('the army brain', () => {
  it('labels and plans: marching shows a dotted path; Army.path starts at the army centre', () => {
    const w = world();
    const a = makeArmy(w, spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer'], 60, 230, Math.PI / 2));
    order(w, a, { kind: 'attackRegion', x: 380, z: 240, r: 35 });
    run(w, 3);
    expect(a.label).toBe('Marching to the area');
    expect(a.path.length).toBeGreaterThanOrEqual(2);
    const c = centre(w, a);
    expect(Math.hypot(a.path[0]!.x - c.x, a.path[0]!.z - c.z)).toBeLessThan(15);
    const end = a.path[a.path.length - 1]!;
    expect(Math.hypot(end.x - 380, end.z - 240)).toBeLessThan(5);
  });

  it('a squad the player orders by hand leaves the army order until the army gets a new one (play-test round 8)', () => {
    const w = world();
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru'], 200, 240, 0);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'holdArea', x: 210, z: 250, r: 40 });
    run(w, 20);
    expect(Math.hypot(s[0]!.anchor.x - 210, s[0]!.anchor.z - 250)).toBeLessThan(40);
    // The player sends one squad away: only part of the army, so the army keeps its order.
    w.issue({ kind: 'move', squadIds: [s[0]!.id], target: { x: 330, z: 250 }, facing: null, frontage: null });
    run(w, ARMY.overrideHold + 45);
    expect(a.order.kind).toBe('holdArea');
    expect(s[0]!.army).toBe(a.id);
    // Long after the old override hold it still stands where the player sent it.
    expect(Math.hypot(s[0]!.anchor.x - 330, s[0]!.anchor.z - 250)).toBeLessThan(15);
    // The others still hold the area.
    expect(Math.hypot(s[1]!.anchor.x - 210, s[1]!.anchor.z - 250)).toBeLessThan(40);
    // A new army order takes every squad again.
    order(w, a, { kind: 'holdArea', x: 210, z: 250, r: 40 });
    run(w, 45);
    expect(Math.hypot(s[0]!.anchor.x - 210, s[0]!.anchor.z - 250)).toBeLessThan(45);
  });

  it('a hand order to the whole army ends its order: it stands idle at the new spot', () => {
    const w = world();
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_taisho'], 200, 240, 0);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'holdArea', x: 210, z: 250, r: 40 });
    run(w, 10);
    // Every squad but the general: still the whole army.
    const log: SimEvent[] = [];
    w.issue({ kind: 'move', squadIds: [s[0]!.id, s[1]!.id], target: { x: 330, z: 250 }, facing: null, frontage: null });
    run(w, 0.05, log);
    expect(a.order.kind).toBe('none');
    expect(ofKind(log, 'armyOrdered').map((e) => e.order)).toEqual(['none']);
    run(w, ARMY.overrideHold + 40);
    expect(a.label).toBe('Idle');
    for (const q of [s[0]!, s[1]!]) expect(Math.hypot(q.anchor.x - 330, q.anchor.z - 250)).toBeLessThan(25);
  });

  it('hand orders to every squad in turn, a Shift queue or an attack also end the army order', () => {
    const w = world();
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru'], 200, 240, 0);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'holdArea', x: 210, z: 250, r: 40 });
    run(w, 2);
    // A Shift-queued move on one squad marks it; a stop on the other leaves no squad on the order.
    w.issue({ kind: 'move', squadIds: [s[0]!.id], target: { x: 300, z: 250 }, facing: null, frontage: null, queue: true });
    run(w, 0.05);
    expect(a.order.kind).toBe('holdArea');
    w.issue({ kind: 'stop', squadIds: [s[1]!.id] });
    run(w, 0.05);
    expect(a.order.kind).toBe('none');
    // An attack on an enemy by the whole army ends a new order too.
    order(w, a, { kind: 'holdArea', x: 210, z: 250, r: 40 });
    const enemy = w.spawnSquad(1, 'en_billman', { x: 260, z: 250 }, Math.PI);
    w.issue({ kind: 'attack', squadIds: s.map((q) => q.id), target: enemy.id });
    run(w, 0.05);
    expect(a.order.kind).toBe('none');
    // Stance and formation are not direct orders: the order stands.
    order(w, a, { kind: 'holdArea', x: 210, z: 250, r: 40 });
    w.issue({ kind: 'setStance', squadIds: s.map((q) => q.id), stance: 'defensive' });
    w.issue({ kind: 'setFormation', squadIds: s.map((q) => q.id), formation: 'loose' });
    run(w, 0.05);
    expect(a.order.kind).toBe('holdArea');
  });

  it('a new army order right after a hand order takes the squad back at once (queue and sweep end)', () => {
    const w = world();
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru'], 200, 240, 0);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'holdArea', x: 210, z: 250, r: 40 });
    run(w, 5);
    w.issue({ kind: 'attackMove', squadIds: [s[0]!.id], target: { x: 360, z: 250 }, facing: null, frontage: null });
    w.issue({ kind: 'move', squadIds: [s[0]!.id], target: { x: 360, z: 300 }, facing: null, frontage: null, queue: true });
    run(w, 3);
    expect(s[0]!.order.sweep).toBeDefined();
    expect(s[0]!.queue).toHaveLength(1);
    // Well inside the old override hold: the new order wins now.
    order(w, a, { kind: 'holdArea', x: 210, z: 250, r: 40 });
    expect(s[0]!.queue).toHaveLength(0);
    expect(s[0]!.order.sweep).toBeUndefined();
    run(w, ARMY.overrideHold - 5);
    expect(Math.hypot(s[0]!.anchor.x - 210, s[0]!.anchor.z - 250)).toBeLessThan(45);
  });

  it('a squad removed and added again follows the order; the same commands give the same result', () => {
    const play = (): string => {
      const w = world(7);
      const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru'], 200, 240, 0);
      const a = makeArmy(w, s);
      order(w, a, { kind: 'holdArea', x: 210, z: 250, r: 40 });
      run(w, 2);
      w.issue({ kind: 'move', squadIds: [s[0]!.id], target: { x: 330, z: 250 }, facing: null, frontage: null });
      run(w, 25);
      w.issue({ kind: 'armyRemove', player: 0, squadIds: [s[0]!.id] });
      w.issue({ kind: 'armyAdd', player: 0, army: a.id, squadIds: [s[0]!.id] });
      run(w, 45);
      expect(a.order.kind).toBe('holdArea');
      expect(Math.hypot(s[0]!.anchor.x - 210, s[0]!.anchor.z - 250)).toBeLessThan(45);
      return s.map((q) => `${q.anchor.x.toFixed(4)},${q.anchor.z.toFixed(4)}`).join(';');
    };
    expect(play()).toBe(play());
  });

  it('Reinforce sends newly trained troops, priests and wagons to the first accepting army', () => {
    const w = world();
    const a1 = makeArmy(w, spawn(w, 0, ['jp_yari_ashigaru'], 100, 100, 0));
    const a2 = makeArmy(w, spawn(w, 0, ['jp_yari_ashigaru'], 300, 300, 0));
    w.issue({ kind: 'armySettings', player: 0, army: a2.id, doctrine: null, reinforce: true, autoSkills: null });
    order(w, a2, { kind: 'holdArea', x: 300, z: 300, r: 40 });
    run(w, 2);
    const fresh = spawn(w, 0, ['jp_bushi_archer', 'jp_priest', 'jp_supply'], 120, 200, 0);
    const civil = spawn(w, 0, ['jp_citizen', 'jp_scout'], 120, 170, 0);
    for (const sq of [...fresh, ...civil]) w.events.push({ kind: 'unitTrained', squad: sq.id, building: -1, owner: 0 }, w.tick);
    run(w, 2);
    for (const sq of fresh) {
      expect(sq.army).toBe(a2.id);
      expect(a2.squads).toContain(sq.id);
      expect(a1.squads).not.toContain(sq.id);
    }
    for (const sq of civil) expect(sq.army).toBe(-1);
    run(w, 150);
    for (const sq of fresh) expect(Math.hypot(sq.anchor.x - 300, sq.anchor.z - 300), sq.type.id).toBeLessThan(45);

    w.issue({ kind: 'armySettings', player: 0, army: a2.id, doctrine: null, reinforce: false, autoSkills: null });
    w.step();
    const later = spawn(w, 0, ['jp_priest', 'jp_supply'], 120, 200, 0);
    for (const sq of later) w.events.push({ kind: 'unitTrained', squad: sq.id, building: -1, owner: 0 }, w.tick);
    w.step();
    for (const sq of later) expect(sq.army).toBe(-1);
  });

  it('no retreat rule: losses never send a player army back; Retreat runs it to the nearest own city, then it defends it', () => {
    const w = world();
    const home = addCity(w, 0, 80, 120);
    addCity(w, 0, 420, 420);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru'], 200, 240, Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'attackRegion', x: 380, z: 240, r: 35 });
    expect(a.strength0).toBe(48);
    run(w, 3);
    // Far past the doctrine's share (methodical 45 percent): the army keeps its order.
    const cs = combatStateOf(w);
    let killed = 0;
    for (const q of s) {
      for (const so of q.soldiers) {
        if (killed >= 30) break;
        killSoldier(w, cs, so, q, null, 'arrow', 0, 0, 0);
        killed++;
      }
    }
    const log = run(w, 3);
    expect(DOCTRINES.methodical.fallBackAt).toBeLessThan(30 / 48);
    expect(a.order.kind).toBe('attackRegion');
    order(w, a, { kind: 'retreat' });
    run(w, 1.5, log);
    expect(a.order.kind).toBe('retreat');
    expect(a.label).toBe(`Retreating to ${home.name}`);
    for (const q of s) if (!q.destroyed) expect(q.retreating).toBe(true);
    run(w, 120, log);
    const c = centre(w, a);
    const th = w.getBuilding(home.townHall)!;
    expect(Math.hypot(c.x - th.x, c.z - th.z)).toBeLessThan(45);
    for (const q of s) expect(q.retreating).toBe(false);
    expect(a.order).toEqual({ kind: 'defendCity', city: home.id });
  });

  it('fairness: an army does not react to an enemy its owner cannot see', () => {
    const scenario = (visible: boolean): { moved: number; attacked: boolean } => {
      const w = world(5);
      // Seen: the fog is lifted. Hidden: a vision override that never shows the enemy.
      if (visible) w.vision.revealAll = true;
      else w.vision.squadVisible = (p: number, sq: Squad) => sq.owner === p;
      const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer'], 360, 240, Math.PI / 2);
      const a = makeArmy(w, s);
      order(w, a, { kind: 'defendRegion', region: 1 });
      run(w, 20);
      const before = centre(w, a);
      // An enemy squad walks into the region 70 m from the army and stops.
      const foe = w.spawnSquad(1, 'en_longbowman', { x: 420, z: 175 }, 0);
      foe.stance = 'holdFire';
      let attacked = false;
      for (let t = 0; t < 20 * 15; t++) {
        w.step();
        if (s.some((q) => q.order.kind === 'attack')) attacked = true;
      }
      const after = centre(w, a);
      return { moved: Math.hypot(after.x - before.x, after.z - before.z), attacked };
    };
    const seen = scenario(true);
    const hidden = scenario(false);
    expect(seen.attacked).toBe(true);
    expect(hidden.attacked).toBe(false);
    expect(hidden.moved).toBeLessThan(5);
  });

  it('is deterministic', () => {
    const play = (): string => {
      const w = world(9);
      const a = makeArmy(w, spawn(w, 0, ['jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer', 'jp_taisho'], 60, 230, Math.PI / 2));
      spawn(w, 1, ['en_billman', 'en_longbowman'], 380, 240, -Math.PI / 2);
      order(w, a, { kind: 'attackRegion', x: 380, z: 240, r: 35 });
      run(w, 220);
      const parts = [a.label];
      for (const q of w.squads) parts.push(`${q.id}:${q.anchor.x.toFixed(4)},${q.anchor.z.toFixed(4)},${q.soldiers.filter((so) => so.alive).length}`);
      return parts.join('|');
    };
    expect(play()).toBe(play());
  });
});
