// Army rules (docs/TECH.md section 24.2) at the edges: squads sent away are not losses for the AI
// General's fall-back check, a new army made from a whole army takes its place and name, Dig In leaves riders and the
// general out of the digging, a reinforcement walks to an idle army, a conquest waits for more units
// when the defenders it knows of outweigh the doctrine's engage ratio, and the army waiting for a
// breach does not run at defenders behind the shut walls.

import { describe, expect, it } from 'vitest';
import { ARMY } from '../../src/data/armies';
import { RANGED } from '../../src/data/weapons';
import type { PlayerInfo } from '../../src/data/players';
import { setFootprint } from '../../src/sim/cities/footprint';
import { setGate, structureDefaults } from '../../src/sim/structures';
import type { Army, ArmyOrder, Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity, flat, makeWorld } from './fortsHelpers';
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

function run(w: World, seconds: number, log: SimEvent[] = [], each?: () => boolean | void): SimEvent[] {
  let seq = w.events.lastSeq;
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => log.push(e));
    if (each?.() === true) break;
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

function spawn(w: World, owner: number, types: string[], x: number, z: number, f: number): Squad[] {
  return types.map((t, i) => w.spawnSquad(owner, t, { x: x + (i % 3) * 13, z: z + Math.floor(i / 3) * 14 }, f));
}

function makeArmy(w: World, squads: Squad[], player = 0): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

function order(w: World, a: Army, o: ArmyOrder): SimEvent[] {
  w.issue({ kind: 'armyOrder', player: a.owner, army: a.id, order: o });
  return run(w, 0.05);
}

const d = (sq: Squad, x: number, z: number): number => Math.hypot(sq.anchor.x - x, sq.anchor.z - z);

describe('membership', () => {
  it('squads the player takes out (or a garrison left behind) are not losses; added squads count', () => {
    const w = world();
    addCity(w, 0, 80, 120);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru'], 200, 240, 0);
    const a = makeArmy(w, s);
    const log = order(w, a, { kind: 'holdArea', x: 215, z: 250, r: 40 });
    expect(a.strength0).toBe(64);
    // Half the army leaves: by soldiers alone that is a 50 percent loss, past the methodical fall-back share (45).
    w.issue({ kind: 'armyRemove', player: 0, squadIds: [s[0]!.id, s[1]!.id] });
    run(w, 3, log);
    expect(a.strength0).toBe(32);
    expect(a.order.kind).toBe('holdArea');
    w.issue({ kind: 'armyAdd', player: 0, army: a.id, squadIds: [s[0]!.id] });
    run(w, 3, log);
    expect(a.strength0).toBe(48);
    expect(a.order.kind).toBe('holdArea');
    expect(ofKind(log, 'armyOrdered').map((e) => e.order)).toEqual(['holdArea']);
  });

  it('a new army made from every squad of another takes its place under the limit and its name', () => {
    const w = world();
    const singles: Squad[] = [];
    for (let i = 0; i < ARMY.maxArmies; i++) {
      const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 40 + i * 14, z: 100 }, 0);
      singles.push(sq);
      w.issue({ kind: 'createArmy', player: 0, squadIds: [sq.id] });
    }
    const log = run(w, 0.05);
    expect(w.armies).toHaveLength(ARMY.maxArmies);
    const third = w.armies.find((x) => x.name === '3rd Army')!;
    const moved = third.squads[0]!;
    w.issue({ kind: 'createArmy', player: 0, squadIds: [moved] });
    run(w, 0.05, log);
    expect(ofKind(log, 'refused')).toHaveLength(0);
    expect(w.armies).toHaveLength(ARMY.maxArmies);
    expect(w.getArmy(third.id)).toBeUndefined();
    const fresh = w.armies[w.armies.length - 1]!;
    expect(fresh.name).toBe('3rd Army');
    expect(fresh.squads).toEqual([moved]);
  });
});

describe('Dig In', () => {
  it('only foot squads are told to dig: riders and the general hold, with no refusal for them', () => {
    const w = world(14);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_mounted_samurai', 'jp_taisho'], 140, 230, Math.PI / 2);
    const a = makeArmy(w, s);
    const log = order(w, a, { kind: 'digIn', x: 200, z: 240, facing: Math.PI / 2 });
    run(w, 90, log);
    expect(w.fieldworks.filter((f) => f.owner === 0).length).toBeGreaterThan(0);
    expect(ofKind(log, 'refused')).toHaveLength(0);
    // A dig is a direct order (manualAt): the riders and the general were never given one.
    expect(s[2]!.manualAt).toBe(-Infinity);
    expect(s[3]!.manualAt).toBe(-Infinity);
    expect(s[0]!.manualAt).toBeGreaterThan(0);
    for (const q of s) expect(d(q, 200, 240)).toBeLessThan(40);
  });
});

describe('reinforcements', () => {
  it.each(['Reinforce', 'Add'])('%s brings troops, priests and wagons all the way to an idle army', (how) => {
    const w = world();
    const a = makeArmy(w, spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru'], 300, 300, 0));
    if (how === 'Reinforce') w.issue({ kind: 'armySettings', player: 0, army: a.id, doctrine: null, reinforce: true, autoSkills: null });
    run(w, 2);
    expect(a.order.kind).toBe('none');
    const fresh = spawn(w, 0, ['jp_bushi_archer', 'jp_priest', 'jp_supply'], 120, 200, 0);
    if (how === 'Reinforce') {
      for (const sq of fresh) w.events.push({ kind: 'unitTrained', squad: sq.id, building: -1, owner: 0 }, w.tick);
    } else {
      w.issue({ kind: 'armyAdd', player: 0, army: a.id, squadIds: fresh.map((sq) => sq.id) });
    }
    run(w, 150);
    for (const sq of fresh) {
      expect(sq.army).toBe(a.id);
      expect(d(sq, 306, 300), sq.type.id).toBeLessThan(30);
    }
  });
});

describe('Conquer City engage ratio', () => {
  it.each([false, true])('only the computer general waits when the known defenders are too strong (player %s)', (isHuman) => {
    const w = new World(flat(480), { players: [{ ...PLAYERS[0]!, isHuman }, PLAYERS[1]!], seed: 4 });
    w.vision.revealAll = true;
    addCity(w, 0, 40, 40);
    const city = addCity(w, 1, 330, 330, 0, false);
    city.patriotAge = w.player(1).age;
    const th = w.getBuilding(city.townHall)!;
    // A strong garrison stands in the city by its hall and does not come out (play-test round 8: the
    // hall's arrows reach 48 m, so the stage stands nearer the city than it did).
    const guards = spawn(w, 1, ['en_billman', 'en_billman', 'en_billman', 'en_man_at_arms', 'en_man_at_arms', 'en_billman'], th.x + 8, th.z + 12, Math.PI);
    for (const g of guards) g.stance = 'standGround';
    const s = spawn(w, 0, ['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru'], 80, 80, Math.PI / 4);
    const a = makeArmy(w, s);
    const log = order(w, a, { kind: 'conquer', city: city.id });
    let waited = false;
    let closest = Infinity;
    run(w, 240, log, () => {
      if (a.label.startsWith('Waiting for') || a.label.startsWith('Enemy too strong')) waited = true;
      for (const q of s) closest = Math.min(closest, d(q, th.x, th.z));
    });
    expect(waited).toBe(!isHuman);
    if (isHuman) {
      expect(closest).toBeLessThan(RANGED.tower_bow.range);
      expect(ofKind(log, 'armyFellBack')).toHaveLength(0);
      expect(s.slice(1).every((sq) => sq.destroyed) || city.owner === 0).toBe(true);
      return;
    }
    // Round 16b (guard): guards that stand more than 30 m out from the hall are a field force (assault.ts
    // openField): the army weighs them before it comes near and holds back out of reach, with that label.
    expect(a.label).toMatch(/^(Waiting for \d+ more units?|Enemy too strong: holding back)$/);
    // It never went in: the stage is out of the Town Hall's reach.
    expect(closest).toBeGreaterThan(RANGED.tower_bow.range + 5);
    expect(ofKind(log, 'cityCaptured')).toHaveLength(0);
    expect(a.order.kind).toBe('conquer');
  });
});

/** A finished wooden wall piece of `city`. */
function piece(w: World, city: City, type: 'wall' | 'gate', x: number, z: number, rot: number, len: number): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner: city.owner,
    city: city.id,
    x,
    z,
    rot,
    state: 'done',
    progress: 0,
    integrity: 300,
    maxIntegrity: 300,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  b.w = len;
  b.d = type === 'gate' ? 4 : 3;
  b.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 60, paid: {}, weapon: null, height: 4 };
  w.addBuilding(b);
  setFootprint(w, b, true);
  if (type === 'gate') setGate(w, b, true);
  return b;
}

/** A square wooden ring of half-size 30 m around the city with a gate mid-west and mid-east. */
function ring(w: World, city: City): void {
  const h = 30;
  for (const side of [0, 1, 2, 3]) {
    const along = side < 2;
    const sgn = side % 2 === 0 ? -1 : 1;
    const rot = along ? 0 : Math.PI / 2;
    const at = (t: number): [number, number] => (along ? [city.x + t, city.z + sgn * h] : [city.x + sgn * h, city.z + t]);
    for (const t of [-25, -15, 15, 25]) piece(w, city, 'wall', ...at(t), rot, 10);
    if (!along) {
      piece(w, city, 'gate', ...at(0), rot, 10);
      piece(w, city, 'wall', ...at(-7.5), rot, 5);
      piece(w, city, 'wall', ...at(7.5), rot, 5);
    } else {
      piece(w, city, 'wall', ...at(-5), rot, 10);
      piece(w, city, 'wall', ...at(5), rot, 10);
    }
  }
}

describe('Conquer City breach', () => {
  it('while the ram breaks the gate, the foot wait out of reach instead of running at defenders behind it', () => {
    const w = makeWorld(flat(480), 2);
    w.vision.revealAll = true;
    addCity(w, 1, 420, 420);
    addCity(w, 0, 40, 40);
    const city = addCity(w, 1, 260, 240, 0, false);
    city.patriotAge = w.player(1).age;
    ring(w, city);
    // Defenders just inside the west gate, within reach of the ram at work there.
    const guards = ['en_billman', 'en_billman'].map((t, i) => w.spawnSquad(1, t, { x: 245 + i * 12, z: 232 }, -Math.PI / 2));
    for (const g of guards) g.stance = 'standGround';
    const types = ['jp_taisho', 'jp_ram', 'jp_ram', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai'];
    const s = types.map((t, i) => w.spawnSquad(0, t, { x: 60 + (i % 4) * 14, z: 80 + Math.floor(i / 4) * 14 }, Math.PI / 2));
    const a = makeArmy(w, s);
    w.issue({ kind: 'armySettings', player: 0, army: a.id, doctrine: null, reinforce: null, autoSkills: null });
    const log = order(w, a, { kind: 'conquer', city: city.id });
    let breaking = 0;
    let attacks = 0;
    run(w, 400, log, () => {
      const gateShut = w.buildings.some((b) => b.city === city.id && b.type === 'gate' && b.state !== 'razed' && b.x < city.x);
      if ((a.label !== 'Breaking wall' && a.label !== 'Breaking gate') || !gateShut) return;
      breaking++;
      for (const q of s) if (!q.destroyed && q.type.gun === null && q.order.kind === 'attack') attacks++;
    });
    expect(breaking).toBeGreaterThan(200);
    expect(attacks).toBe(0);
  });
});
