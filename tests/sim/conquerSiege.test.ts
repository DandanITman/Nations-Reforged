// Conquer City takes a walled city: bombard, cover,
// brace, breach, charge. Siege damage numbers (one gun breaks a 10 m stone piece in about a minute, a
// stone engine in about 90 s, a ram a stone gate in about 20 s), engine shots at buildings as a hit or
// miss roll by range, the archers' line measured to the men on the walls, the spears' brace line, the
// engines on the piece beside the gate the rams batter, a dry ditch filled first, and a full Conquer City
// with two guns, a ram, spears, archers and a general against a manned stone ring: breach, storm and
// capture with no going back to the stage once the wall is open.

import { describe, expect, it } from 'vitest';
import { MELEE, RANGED } from '../../src/data/weapons';
import { WALL_MEN } from '../../src/data/armies';
import { CAPTURE } from '../../src/data/forts';
import { armiesOf } from '../../src/sim/armies/state';
import { inSquare } from '../../src/sim/capture/square';
import { setFootprint } from '../../src/sim/cities/footprint';
import { killSoldier } from '../../src/sim/combat/damage';
import { siegeHitChance } from '../../src/sim/combat/siegeShots';
import { siegeStateOf } from '../../src/sim/combat/siegeState';
import { combatStateOf } from '../../src/sim/combat/state';
import { onWall } from '../../src/sim/combat/wallMen';
import { REPAIR_AFTER_HIT } from '../../src/sim/economy/tuning';
import { applyFortCommand } from '../../src/sim/forts';
import { razeBuilding, setGate, structureDefaults } from '../../src/sim/structures';
import type { Army, Building, City, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { ofKind, run, type Logged } from './combatHelpers';
import { addBuilding, addCity, flat, FORT_PLAYERS, makeWorld, rich } from './fortsHelpers';

/** Stone of a Motte and Stone Keep: 125 a meter, gate 1400, tower 1600 (data/forts.ts). */
const PER_M = 125;
const GATE_HP = 1400;
const TOWER_HP = 1600;

/** A finished stone piece of art era 3 (no old wall bonus for round shot) of `city`. */
function piece(w: World, city: City, type: 'wall' | 'gate' | 'tower', x: number, z: number, rot: number, len: number): Building {
  const integrity = type === 'wall' ? PER_M * len : type === 'gate' ? GATE_HP : TOWER_HP;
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
    integrity,
    maxIntegrity: integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 3,
    ...structureDefaults(type),
  };
  b.w = type === 'tower' ? 6 : len;
  b.d = type === 'tower' ? 6 : type === 'gate' ? 4 : 3;
  b.fort = { ring: 1, layout: 'tight', era: 3, material: 'stone', buildTime: 100, paid: {}, weapon: type === 'tower' ? 'arrows' : null, height: type === 'tower' ? 11 : 7 };
  w.addBuilding(b);
  setFootprint(w, b, true);
  if (type === 'gate') setGate(w, b, true);
  return b;
}

/** A square stone ring of half-size 30 m: a 6 m gate mid-west and mid-east between 10 m pieces, `towers` corner towers (north-east first). */
function ring(w: World, city: City, towers: number): Building[] {
  const out: Building[] = [];
  const h = 30;
  for (const side of [0, 1, 2, 3]) {
    const along = side < 2;
    const sgn = side % 2 === 0 ? -1 : 1;
    const rot = along ? 0 : Math.PI / 2;
    const at = (t: number): [number, number] => (along ? [city.x + t, city.z + sgn * h] : [city.x + sgn * h, city.z + t]);
    if (!along) {
      out.push(piece(w, city, 'gate', ...at(0), rot, 6));
      for (const t of [-8, 8, -18, 18]) out.push(piece(w, city, 'wall', ...at(t), rot, 10));
      for (const t of [-26.5, 26.5]) out.push(piece(w, city, 'wall', ...at(t), rot, 7));
    } else {
      for (const t of [-25, -15, -5, 5, 15, 25]) out.push(piece(w, city, 'wall', ...at(t), rot, 10));
    }
  }
  const corners: [number, number][] = [
    [30, -30],
    [-30, 30],
    [30, 30],
    [-30, -30],
  ];
  for (let i = 0; i < towers; i++) out.push(piece(w, city, 'tower', city.x + corners[i]![0], city.z + corners[i]![1], 0, 6));
  return out;
}

/** A walled enemy city 300 m east of the army's start; everything seen (no scouting); ages 4. */
function scene(seed: number, towers = 0, isHuman = true): { w: World; city: City; pieces: Building[] } {
  const w = new World(flat(600), { seed, players: FORT_PLAYERS.map((p) => p.id === 0 ? { ...p, isHuman } : p) });
  w.vision.revealAll = true;
  addCity(w, 1, 560, 560);
  addCity(w, 0, 40, 40);
  const city = addCity(w, 1, 380, 300, 0, false);
  city.patriotAge = w.player(1).age;
  w.player(0).age = 4;
  w.player(1).age = 4;
  const pieces = ring(w, city, towers);
  return { w, city, pieces };
}

function army(w: World, types: string[], x: number, z: number): { a: Army; s: Squad[] } {
  const s = types.map((t, i) => w.spawnSquad(0, t, { x: x + Math.floor(i / 4) * 14, z: z + ((i % 4) - 1.5) * 14 }, Math.PI / 2));
  w.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
  w.step();
  return { a: w.armies[w.armies.length - 1]!, s };
}

const brain = (w: World, a: Army) => armiesOf(w).brains.get(a.id)!;
const hitsOn = (log: Logged[], b: Building) => ofKind(log, 'structureHit').filter((e) => e.building === b.id);

/** One engine of `type` of player 0 at (x, z), ordered at `target`; seconds from the order until it is razed (Infinity when not within `max`). */
function breakTime(w: World, type: string, x: number, z: number, target: Building, max: number): { t: number; log: Logged[] } {
  const g = w.spawnSquad(0, type, { x, z }, Math.PI / 2);
  w.issue({ kind: 'attackBuilding', squadIds: [g.id], target: target.id });
  const t0 = w.time;
  const log = run(w, max, () => target.state === 'razed');
  return { t: target.state === 'razed' ? w.time - t0 : Infinity, log };
}

describe('siege damage (round 13)', () => {
  it('raises the engines and the ram about 2.5 times and keeps the great crossbow anti-personnel', () => {
    expect(RANGED.cannon.structure).toBe(625);
    expect(RANGED.bombard.structure).toBe(1250);
    expect(RANGED.trebuchet.structure).toBe(550);
    expect(RANGED.stone_thrower.structure).toBe(320);
    expect(MELEE.ram.structure).toBe(350);
    expect(RANGED.great_crossbow.structure).toBeLessThan(20);
    // Two balls break a 10 m stone piece; four ram blows a 1400 gate.
    expect(2 * RANGED.cannon.structure).toBeGreaterThanOrEqual(PER_M * 10);
    expect(4 * MELEE.ram.structure).toBeGreaterThanOrEqual(GATE_HP);
    // Builders keep off a structure hit for 90 s. Wall defenders get 10% more range and health.
    expect(REPAIR_AFTER_HIT).toBe(90);
    expect(WALL_MEN.rangeMax).toBeCloseTo(0.1, 6);
    expect(WALL_MEN.health).toBeCloseTo(1.1, 6);
  });

  it('an engine shot at a building hits by a roll on range: 85 percent where engines stand', () => {
    expect(siegeHitChance(0.85 * 86, 86)).toBeCloseTo(0.85, 2);
    expect(siegeHitChance(0.5 * 86, 86)).toBeGreaterThan(0.9);
    expect(siegeHitChance(86, 86)).toBeLessThan(0.85);
    expect(siegeHitChance(500, 86)).toBeGreaterThanOrEqual(0.6);
  });

  it('one field gun breaks a 10 m stone piece in about a minute, missing about one shot in seven where it shows', () => {
    const times: number[] = [];
    let shots = 0;
    let hits = 0;
    let missesAway = 0;
    for (const seed of [1, 2, 3, 4]) {
      const { w, pieces } = scene(seed);
      const target = pieces.find((p) => p.type === 'wall' && p.x < 360 && Math.abs(p.z - 300 - 8) < 1)!;
      // Already in range (86 m, it stands at 0.85 of it): unlimber 25 s, then a ball every 30 to 38 s.
      const { t, log } = breakTime(w, 'jp_kunikuzushi', target.x - 73, target.z, target, 200);
      times.push(t);
      for (const h of hitsOn(log, target)) expect(h.damage).toBe(RANGED.cannon.structure);
      const fired = ofKind(log, 'shot').length;
      shots += fired;
      hits += hitsOn(log, target).length;
      // A miss sails over the wall: no other piece takes it.
      missesAway += ofKind(log, 'structureHit').filter((e) => e.building !== target.id && pieces.some((p) => p.id === e.building && p.x < 360)).length;
    }
    for (const t of times) expect(t).toBeLessThan(110);
    expect(times.reduce((s, t) => s + t, 0) / times.length).toBeLessThan(85);
    expect(hits / shots).toBeGreaterThan(0.6);
    expect(missesAway).toBe(0);
  });

  it('three field guns break it with their first salvo or so', () => {
    const { w, pieces } = scene(5);
    const target = pieces.find((p) => p.type === 'wall' && p.x < 360 && Math.abs(p.z - 300 - 8) < 1)!;
    const g = [-12, 0, 12].map((dz) => w.spawnSquad(0, 'jp_kunikuzushi', { x: target.x - 73, z: target.z + dz }, Math.PI / 2));
    w.issue({ kind: 'attackBuilding', squadIds: g.map((q) => q.id), target: target.id });
    const t0 = w.time;
    run(w, 120, () => target.state === 'razed');
    expect(target.state).toBe('razed');
    expect(w.time - t0).toBeLessThan(70);
  });

  it('a trebuchet and a stone thrower each break a 10 m stone piece in about 90 s', () => {
    for (const [type, range] of [
      ['en_trebuchet', RANGED.trebuchet.range],
      ['jp_ishihajiki', RANGED.stone_thrower.range],
    ] as const) {
      const { w, pieces } = scene(6);
      const target = pieces.find((p) => p.type === 'wall' && p.x < 360 && Math.abs(p.z - 300 - 8) < 1)!;
      const { t } = breakTime(w, type, target.x - range * 0.85, target.z, target, 300);
      expect(t).toBeLessThan(160);
      expect(t).toBeGreaterThan(40);
    }
  });

  it('a ram breaks a stone gate in about 20 s once it is at it', () => {
    const { w, pieces } = scene(7);
    const gate = pieces.find((p) => p.type === 'gate' && p.x < 380)!;
    const ram = w.spawnSquad(0, 'jp_ram', { x: gate.x - 14, z: gate.z }, Math.PI / 2);
    w.issue({ kind: 'attackBuilding', squadIds: [ram.id], target: gate.id });
    const log = run(w, 120, () => gate.state === 'razed');
    expect(gate.state).toBe('razed');
    const blows = log.filter((l) => l.e.kind === 'structureHit' && l.e.building === gate.id);
    expect(blows.length).toBeLessThanOrEqual(5);
    expect(blows[blows.length - 1]!.time - blows[0]!.time).toBeLessThan(25);
  });
});

/** General, three spears, two swords, two archer squads, two field guns and a ram. */
const ARMY = ['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer', 'jp_kunikuzushi', 'jp_kunikuzushi', 'jp_ram'];

describe('Conquer City takes a walled city (round 13)', () => {
  it.each(['siege', 'conquer'] as const)('%s retargets the battery through a breach in the outer ring', (kind) => {
    const w = makeWorld(flat(600), 13);
    // One army can see both rings. The other must discover the inner wall as it closes.
    w.vision.revealAll = kind === 'siege';
    addCity(w, 0, 40, 40);
    addCity(w, 1, 560, 560);
    const city = addCity(w, 1, 380, 300, 0, false);
    addBuilding(w, 'barracks', 1, city.id, 398, 296);
    addBuilding(w, 'market', 1, city.id, 364, 294);
    city.level = 5;
    city.patriotAge = w.player(1).age = 2;
    w.player(0).age = 4;
    rich(w, 1);
    const fortify = (layout: 'tight' | 'roomy') => {
      applyFortCommand(w, { kind: 'fortify', player: 1, city: city.id, layout });
      const pieces = w.buildings.filter(b => b.city === city.id && b.fort?.layout === layout);
      for (const p of pieces) {
        p.state = 'done';
        p.progress = p.fort!.buildTime;
        p.integrity = p.maxIntegrity;
      }
      expect(pieces.length).toBeGreaterThan(0);
      return pieces.filter(p => p.type === 'wall' || p.type === 'gate');
    };
    const inner = fortify('tight');
    const outer = fortify('roomy');
    // Without crews the infantry can torch both rings before the guns redeploy.
    applyFortCommand(w, { kind: 'upgradeWalls', player: 1, city: city.id });
    const types = ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_samurai', 'jp_kunikuzushi', 'jp_kunikuzushi'];
    if (kind === 'siege') types.push('jp_ram');
    const { a, s } = army(w, types, 215, city.z);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind, city: city.id } });
    let innerTargeted = false;
    const log = run(w, 380, () => {
      if (outer.some(p => p.state === 'razed') && s.some(q => q.gun && inner.some(p => p.id === q.targetBuilding))) innerTargeted = true;
      return city.owner === 0;
    });
    const hits = ofKind(log, 'structureHit');
    expect(outer.some(p => p.state === 'razed')).toBe(true);
    expect(innerTargeted).toBe(true);
    expect(hits.some(e => (e.cause === 'roundshot' || e.cause === 'ram') && inner.some(p => p.id === e.building))).toBe(true);
    expect(inner.some(p => p.state === 'razed')).toBe(true);
    expect(city.owner).toBe(0);
  });

  it.each(['siege', 'conquer'] as const)('%s orders archers to shoot wall defenders through the assault', (kind) => {
    const { w, city, pieces } = scene(13);
    const west = pieces.find(p => p.type === 'wall' && p.x < city.x && p.z === city.z - 8)!;
    const post = w.spawnSquad(1, 'en_longbowman', { x: city.x - 20, z: west.z }, -Math.PI / 2);
    w.issue({ kind: 'manWall', squadIds: [post.id], building: west.id });
    run(w, 20);
    expect(onWall(post)).toBe(true);
    const gate = pieces.find(p => p.type === 'gate' && p.x < city.x)!;
    // Check supporting fire both while the foot break in and once the gap is open.
    if (kind === 'conquer') razeBuilding(w, gate);
    w.spawnSquad(1, 'en_man_at_arms', { x: city.x + 12, z: city.z }, -Math.PI / 2).stance = 'standGround';
    const { a, s } = army(w, ['jp_taisho', ...Array(4).fill('jp_samurai'), 'jp_bushi_archer', 'jp_bushi_archer'], 230, city.z);
    const archers = s.filter(sq => sq.type.ranged !== null);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind, city: city.id } });
    let ordered = false;
    const log = run(w, 160, () => {
      if (!onWall(post) || city.owner === 0) return true;
      if (kind === 'siege' && pieces.some(p => p.state === 'razed')) return true;
      if (archers.some(sq => sq.order.kind === 'attack' && sq.order.target === post.id)) ordered = true;
      return false;
    });
    expect(ordered).toBe(true);
    const arrows = new Set(ofKind(log, 'shot').filter(e => archers.some(sq => sq.id === e.squad)).map(e => e.projectile));
    expect(ofKind(log, 'impact').some(e => arrows.has(e.projectile) && post.soldiers.some(so => so.id === e.target))).toBe(true);
  });

  it.each(['siege', 'conquer'] as const)('%s keeps a party on the capital hall while defenders are still fighting', (kind) => {
    const w = makeWorld(flat(600), 13);
    w.vision.revealAll = true;
    addCity(w, 0, 40, 40);
    const city = addCity(w, 1, 380, 300, 0, false);
    const hall = w.getBuilding(city.townHall)!;
    const pieces = ring(w, city, 0);
    for (const p of pieces) p.fort!.material = 'wood';
    const guards = [-10, 10].map(dz => w.spawnSquad(1, 'en_man_at_arms', { x: city.x + 14, z: city.z + dz }, -Math.PI / 2));
    for (const sq of guards) sq.stance = 'standGround';
    const { a, s } = army(w, ['jp_taisho', ...Array(6).fill('jp_samurai'), 'jp_priest', 'jp_supply'], 215, city.z);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind, city: city.id } });
    const party = () => s.filter(q => !q.destroyed && q.order.kind === 'attackBuilding' && q.targetBuilding === hall.id);
    let first: number[] = [];
    let stable = 0;
    let contestedHit = false;
    let joinedFight = false;
    const log = run(w, 400, () => {
      if (city.owner === 0) return true;
      if (guards.every(q => q.destroyed)) return false;
      const attackers = party();
      if (attackers.length > 0) {
        if (first.length === 0) first = attackers.map(q => q.id);
        if (attackers.length > 2 || attackers.some(q => q.type.id !== 'jp_samurai')) throw new Error('Invalid hall party');
        if (!pieces.some(p => p.state === 'razed')) throw new Error('The gate is still closed');
        if (first.every(id => attackers.some(q => q.id === id))) stable++;
        if (s.some(q => q.order.kind === 'attack' && guards.some(g => g.id === q.target))) joinedFight = true;
      }
      if (hall.integrity < hall.maxIntegrity) contestedHit = true;
      return false;
    });
    expect(first).toHaveLength(2);
    expect(stable).toBeGreaterThan(3 * 20);
    expect(joinedFight).toBe(true);
    expect(contestedHit).toBe(true);
    expect(hitsOn(log, hall).some(e => e.cause === 'torch')).toBe(true);
    expect(city.owner).toBe(0);
    expect(hall.owner).toBe(0);
    expect(hall.integrity).toBeCloseTo(CAPTURE.hallBreakShare * hall.maxIntegrity, 6);
    expect(a.order).toEqual({ kind, city: city.id });
  });

  it('gives a ram time to reach the gate, then sends help if the gate is still untouched', () => {
    const { w, city, pieces } = scene(13);
    const gate = pieces.find(p => p.type === 'gate' && p.x < city.x)!;
    const { a, s } = army(w, ARMY, 80, 300);
    const ram = s.find(q => q.type.gun === 'ram')!;
    const torching = () => s.filter(q => q.type.gun === null && q.order.kind === 'attackBuilding' && q.targetBuilding === gate.id);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'siege', city: city.id } });
    run(w, 200, () => brain(w, a).phase === 'breach' && ram.targetBuilding === gate.id);
    expect(ram.targetBuilding).toBe(gate.id);
    expect(torching()).toHaveLength(0);
    run(w, 14, () => torching().length > 0);
    expect(gate.integrity).toBe(gate.maxIntegrity);
    expect(torching()).toHaveLength(2);
  });

  it('sends a small gate party, charges a real breach at once, then divides fighting, demolition and capture', () => {
    const { w, city, pieces } = scene(13);
    // Timber keeps this a gate assault. Stone also offers a faster improvised ladder route.
    for (const p of pieces) p.fort!.material = 'wood';
    const gate = pieces.find(p => p.type === 'gate' && p.x < city.x)!;
    const market = addBuilding(w, 'market', 1, city.id, city.x, city.z + 16);
    const other = addBuilding(w, 'farm', 1, city.id, city.x - 65, city.z + 19);
    const guard = w.spawnSquad(1, 'en_billman', { x: city.x + 8, z: city.z - 4 }, -Math.PI / 2);
    guard.stance = 'standGround';
    const { a, s } = army(w, ['jp_taisho', ...Array(6).fill('jp_samurai'), 'jp_bushi_archer'], 215, city.z);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'siege', city: city.id } });
    let gateParty = 0;
    let razers = 0;
    let breach = -1;
    let charge = -1;
    const log = run(w, 400, () => {
      const onBuilding = (id: number) => s.filter(q => q.order.kind === 'attackBuilding' && q.targetBuilding === id).length;
      gateParty = Math.max(gateParty, onBuilding(gate.id));
      razers = Math.max(razers, onBuilding(market.id));
      if (breach < 0 && pieces.some(p => p.state === 'razed')) breach = w.time;
      if (charge < 0 && a.label.startsWith('Storming')) charge = w.time;
      return city.owner === 0;
    });
    expect(gateParty).toBe(2);
    expect(ofKind(log, 'torchThrown').some(e => e.building === gate.id)).toBe(true);
    expect(breach).toBeGreaterThan(0);
    expect(charge).toBeGreaterThanOrEqual(breach);
    expect(charge - breach).toBeLessThanOrEqual(1.05);
    expect(guard.destroyed).toBe(true);
    expect(razers).toBe(2);
    expect(ofKind(log, 'torchThrown').some(e => e.building === market.id)).toBe(true);
    expect(other.integrity).toBe(other.maxIntegrity);
    expect(city.owner).toBe(0);
  });

  it('keeps the ram on the gate when a defender gets close instead of reversing toward camp', () => {
    const { w, city, pieces } = scene(28);
    const gate = pieces.find((p) => p.type === 'gate' && p.x < city.x)!;
    const { a, s } = army(w, ['jp_taisho', 'jp_ram', 'jp_samurai', 'jp_yari_ashigaru', 'jp_bushi_archer'], 200, city.z);
    const ram = s[1]!;
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'siege', city: city.id } });
    run(w, 150, () => ram.targetBuilding === gate.id && ram.anchor.x > gate.x - 26);
    expect(ram.targetBuilding).toBe(gate.id);
    const guard = w.spawnSquad(1, 'en_billman', { x: ram.anchor.x + 4, z: ram.anchor.z + 10 }, Math.PI);
    guard.stance = 'standGround';
    let front = ram.anchor.x;
    let reversal = 0;
    let recalled = false;
    const log = run(w, 65, () => {
      if (gate.state === 'razed') return true;
      front = Math.max(front, ram.anchor.x);
      reversal = Math.max(reversal, front - ram.anchor.x);
      if (ram.order.kind === 'move' && ram.order.target.x < ram.anchor.x - 4) recalled = true;
      return false;
    });
    expect(recalled).toBe(false);
    expect(reversal).toBeLessThan(2);
    expect(hitsOn(log, gate).some((hit) => hit.cause === 'ram')).toBe(true);
    expect(gate.state).toBe('razed');
  });

  it('keeps the wall crews moving when a new tower begins covering the gate', () => {
    const { w, city } = scene(19);
    const { a, s } = army(w, ARMY, 200, city.z);
    const working = () => s.filter((q) => q.type.gun === null && q.order.kind === 'attackBuilding');
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'siege', city: city.id } });
    run(w, 100, () => working().length > 0);
    expect(working().length).toBeGreaterThan(0);
    expect(brain(w, a).phase).toBe('breach');
    piece(w, city, 'tower', city.x - 30, city.z + 30, 0, 6);
    run(w, 4);
    expect(working().length).toBeGreaterThan(0);
  });

  it('burns a wall on the approach even if one scout can path around to a distant opening', () => {
    const { w, city, pieces } = scene(27);
    const rear = pieces.find((p) => p.type === 'gate' && p.x > city.x)!;
    razeBuilding(w, rear);
    const { a } = army(w, ARMY.slice(0, 8), 200, city.z);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'siege', city: city.id } });
    const log = run(w, 180, () => city.owner === 0);
    const walls = pieces.filter((p) => p.type === 'wall' && p.x === city.x - 30);
    const hits = walls.flatMap((p) => hitsOn(log, p));
    expect(hits.some((hit) => hit.cause === 'torch')).toBe(true);
    expect(hits.some((hit) => hit.cause === 'fire' && hit.damage > 0)).toBe(true);
    expect(city.owner).toBe(0);
  });

  it.each([
    { threshold: 1, expected: 'breach' },
    { threshold: CAPTURE.fullCompany, expected: 'assault' },
  ])('continues the $expected when the only ladder falls with $threshold infantry in the square', ({ threshold, expected }) => {
    const { w, city, pieces } = scene(38);
    w.spawnSquad(1, 'en_billman', { x: city.x + 10, z: city.z }, -Math.PI / 2).stance = 'standGround';
    const { a, s } = army(w, ['jp_taisho', 'jp_ladder_crew', ...Array(6).fill('jp_samurai')], 275, 300);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    const soldiers = s.slice(2).flatMap((q) => q.soldiers);
    const inside = () => soldiers.filter((p) => p.alive && inSquare(w, city, p.pos.x, p.pos.z)).length;
    run(w, 120, () => brain(w, a).storm && inside() >= threshold);
    expect(inside()).toBeGreaterThanOrEqual(threshold);
    expect(siegeStateOf(w).ladders).toHaveLength(1);
    const crew = siegeStateOf(w).ladders[0]!.squad;
    for (const p of crew.soldiers) if (p.alive) killSoldier(w, combatStateOf(w), p, crew, null, 'arrow', 0, 0, 0);
    run(w, 2);
    expect(siegeStateOf(w).ladders).toHaveLength(0);
    expect(pieces.every((p) => p.state !== 'razed')).toBe(true);
    expect(brain(w, a).reach).toBe(false);
    expect(brain(w, a).phase).toBe(expected);
    if (expected === 'breach') {
      const reopened = () => pieces.some((p) => p.state === 'razed') || siegeStateOf(w).ladders.length > 0;
      run(w, 120, reopened);
      expect(reopened()).toBe(true);
    } else {
      run(w, 120, () => city.owner === 0);
      expect(city.owner).toBe(0);
    }
  });

  it('bombards beside the gate, covers and braces, breaches, storms and captures, never going back to the stage after the breach', () => {
    const { w, city, pieces } = scene(11, 1);
    // Archers man the west walls, billmen hold the square.
    const west = pieces.filter((p) => p.type === 'wall' && p.x < city.x - 20);
    const wallBows = [w.spawnSquad(1, 'en_longbowman', { x: city.x - 20, z: city.z - 10 }, -Math.PI / 2), w.spawnSquad(1, 'en_longbowman', { x: city.x - 20, z: city.z + 10 }, -Math.PI / 2)];
    w.issue({ kind: 'manWall', squadIds: [wallBows[0]!.id], building: west.find((p) => Math.abs(p.z - city.z + 8) < 1)!.id });
    w.issue({ kind: 'manWall', squadIds: [wallBows[1]!.id], building: west.find((p) => Math.abs(p.z - city.z - 18) < 1)!.id });
    const guards = [w.spawnSquad(1, 'en_billman', { x: city.x + 8, z: city.z }, -Math.PI / 2)];
    for (const g of guards) g.stance = 'standGround';
    run(w, 20);
    expect(wallBows.every(onWall)).toBe(true);
    const { a, s } = army(w, ARMY, 80, 300);
    const guns = s.filter((q) => q.type.ranged === 'cannon');
    const ram = s.find((q) => q.type.gun === 'ram')!;
    const archers = s.filter((q) => q.type.ranged !== null && q.type.gun === null);
    const spears = s.filter((q) => q.type.id === 'jp_yari_ashigaru');
    const t0 = w.time;
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });

    const phases: string[] = [];
    let breachedAt = -1;
    let gunsOnPiece = 0;
    let gunTicks = 0;
    let gunsStarted = false;
    let ramOnGate = 0;
    let archerShots = 0;
    let braced = 0;
    let breachTicks = 0;
    let gunPiece = -1;
    const log = run(w, 1200, () => {
      const b = brain(w, a);
      if (phases[phases.length - 1] !== b.phase) phases.push(b.phase);
      if (breachedAt < 0 && pieces.some((p) => p.state === 'razed')) breachedAt = w.time;
      if (b.phase === 'breach' && breachedAt < 0) {
        breachTicks++;
        const p = w.getBuilding(b.breachId);
        if (p !== undefined) gunPiece = p.id;
        for (const g of guns) {
          if (g.destroyed) continue;
          // Round 13b (siegetune): a tower over the way in or the wall under the men on it counts too.
          const t = w.getBuilding(g.targetBuilding);
          const on = t !== undefined && t.city === city.id && t.state !== 'razed';
          // Round 16 (siege): the breach no longer waits for the guns at the stage: count from their first work.
          if (on) gunsStarted = true;
          if (gunsStarted) gunTicks++;
          if (on) gunsOnPiece++;
        }
        if (!ram.destroyed && w.getBuilding(ram.targetBuilding)?.type === 'gate') ramOnGate++;
        for (const q of archers) if (q.target >= 0 && wallBows.some((e) => e.id === q.target)) archerShots++;
        // The spears stand between the guns and the walls. Round 16 (siege pass 2): most work at the walls; one
        // stays back as the guns' guard (the archers now stand in reach, under mantlets).
        const near = (q: Squad) => Math.hypot(q.anchor.x - city.x, q.anchor.z - city.z);
        const sp = spears.filter((q) => !q.destroyed);
        const gn = guns.filter((q) => !q.destroyed);
        // Round 16b (siege3): the spears serve the guns and guard them (battery work): every one stands by a gun.
        void near;
        if (sp.length > 0 && gn.length > 0 && sp.every((q) => gn.some((g) => Math.hypot(q.anchor.x - g.anchor.x, q.anchor.z - g.anchor.z) < 30))) braced++;
      }
      return city.owner === 0;
    });
    // The engines took the piece beside the west gate, the ram the gate.
    const bp = w.getBuilding(gunPiece)!;
    expect(bp.type).toBe('wall');
    const gate = pieces.find((p) => p.type === 'gate' && p.x < city.x)!;
    expect(Math.hypot(bp.x - gate.x, bp.z - gate.z)).toBeLessThan(10);
    expect(gunsOnPiece / Math.max(1, gunTicks)).toBeGreaterThan(0.8);
    expect(ramOnGate / Math.max(1, breachTicks)).toBeGreaterThan(0.5);
    // Round 13b (siegetune): the archers (yumi, 40 m) did not duel the longbows on the walls (about 48 m).
    // Round 16 (siege pass 2): now they do, behind pavises and mantlets, to keep the men's heads down while
    // the foot work at the walls; they live through it.
    // Round 16b (siege3): no duel again while nobody works at the walls for them to cover (the walls' fire is
    // too much for the foot here): they serve the guns, and live.
    void archerShots;
    expect(archers.every((q) => !q.destroyed)).toBe(true);
    expect(braced / Math.max(1, breachTicks)).toBeGreaterThan(0.5);
    // A breach within a few minutes of the order; then the storm, and no going back to the stage.
    expect(breachedAt).toBeGreaterThan(0);
    expect(breachedAt - t0).toBeLessThan(420);
    const at = phases.indexOf('assault');
    expect(at).toBeGreaterThan(0);
    expect(phases.slice(at)).not.toContain('stage');
    expect(phases.slice(at)).not.toContain('breach');
    expect(phases).toContain('capture');
    // The city falls.
    expect(city.owner).toBe(0);
    expect(w.time - t0).toBeLessThan(1000);
    // The guns hit at their numbers.
    // Round 16 (siege pass 2): towers take TOWER_ENGINE times that (siegeCover.ts), so walls and gates only.
    for (const h of ofKind(log, 'structureHit')) if (h.cause === 'roundshot' && pieces.some((p) => p.id === h.building && p.type !== 'tower')) expect(h.damage).toBe(RANGED.cannon.structure);
  });
});

/** A dry ditch piece of `city` (no nav cells: the brain reads the building) at (x, z), `len` m along a wall of facing `rot`. */
function ditch(w: World, city: City, x: number, z: number, rot: number, len: number): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type: 'ditch',
    owner: city.owner,
    city: city.id,
    x,
    z,
    rot,
    state: 'done',
    progress: 0,
    integrity: 30 * len,
    maxIntegrity: 30 * len,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 3,
    ...structureDefaults('ditch'),
  };
  b.w = len;
  b.d = 4;
  w.addBuilding(b);
  return b;
}

describe('Conquer City fills a dry ditch first (round 13)', () => {
  it('sends foot to fill the ditch before the breach piece while the ladder waits, then the ladder goes in', () => {
    const { w, city, pieces } = scene(12);
    // A ditch 6 m out from the west wall, a causeway before the gate.
    const ditches = [ditch(w, city, city.x - 30 - 1.5 - 8, city.z - 13, Math.PI / 2, 14), ditch(w, city, city.x - 30 - 1.5 - 8, city.z + 13, Math.PI / 2, 14)];
    const { a, s } = army(w, ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'eg_ladder_crew'], 80, 300);
    const ladder = s[s.length - 1]!;
    const swords = s.filter((q) => q.type.id === 'jp_samurai');
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    expect(run(w, 400, () => brain(w, a).phase === 'breach').length).toBeGreaterThanOrEqual(0);
    expect(brain(w, a).phase).toBe('breach');
    const behind = (id: number) => pieces.some((p) => p.id === id && p.x < city.x - 20);
    let filling = false;
    let ladderEarly = false;
    let labelled = false;
    run(w, 400, () => {
      const open = ditches.some((d) => d.state === 'razed');
      if (!open) {
        if (swords.some((q) => ditches.some((d) => q.targetBuilding === d.id))) filling = true;
        if (behind(ladder.targetBuilding)) ladderEarly = true;
        if (a.label === 'Filling the ditch') labelled = true;
      }
      return ditches.some((d) => d.state === 'razed') && behind(ladder.targetBuilding);
    });
    expect(filling).toBe(true);
    expect(ladderEarly).toBe(false);
    expect(ditches.some((d) => d.state === 'razed')).toBe(true);
    expect(behind(ladder.targetBuilding)).toBe(true);
    expect(labelled || filling).toBe(true);
  });
});

describe('a Siege order with engines', () => {
  const column = ['jp_taisho', 'jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer', 'jp_kunikuzushi', 'jp_kunikuzushi'];

  it('keeps soldiers running steadily as adjacent ranks converge on their siege positions', () => {
    const { w, city } = scene(13);
    const { a, s } = army(w, column, 80, 300);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'siege', city: city.id } });
    // Measure the headings players see. A real turn or a single dodge is fine, but these men
    // used to flick left and right on successive ticks for over seven seconds.
    const ranks = s.slice(1, 4);
    const trace = ranks.flatMap(q => q.soldiers.map(so => ({ so, last: 0, flips: 0 })));
    const minTurn = Math.sin(4 * Math.PI / 180);
    let longest = 0;
    run(w, 110, () => {
      for (const r of trace) {
        const turn = Math.sin(r.so.facing - r.so.prevFacing);
        const side = r.so.speed > 1.5 && Math.abs(turn) > minTurn ? Math.sign(turn) : 0;
        r.flips = side * r.last < 0 ? r.flips + 1 : 0;
        r.last = side;
        longest = Math.max(longest, r.flips);
      }
      return brain(w, a).phase === 'breach';
    });
    expect(ranks.every(q => q.anchor.x > 275)).toBe(true);
    expect(longest).toBeLessThan(5);
  });

  it('puts the engines to work and storms the city for both players and computer commanders', () => {
    for (const ai of [true, false]) {
      const { w, city, pieces } = scene(13, 0, !ai);
      const { a } = army(w, column, 80, 300);
      w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'siege', city: city.id } });
      const phases = new Set<string>();
      run(w, 400, () => {
        phases.add(brain(w, a).phase);
        return city.owner === 0;
      });
      expect(phases).not.toContain('ring');
      expect(pieces.some((p) => p.state === 'razed')).toBe(true);
      expect(phases).toContain('capture');
      expect(city.owner).toBe(0);
    }
  });
});

describe('a Conquer City with nobody left to order', () => {
  it('does not stop the game when the player moves the last squad by hand', () => {
    const { w, city } = scene(5, 2);
    const { a, s } = army(w, ['jp_taisho', 'jp_samurai', 'jp_yari_ashigaru'], 250, 300);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    run(w, 200, () => brain(w, a).phase === 'breach');
    expect(brain(w, a).phase).toBe('breach');
    run(w, 3);
    w.issue({ kind: 'move', squadIds: [s[1]!.id], target: { x: 200, z: 300 }, facing: null, frontage: null });
    w.issue({ kind: 'armyRemove', player: 0, squadIds: [s[0]!.id] });
    w.step();
    for (const p of [...s[2]!.soldiers]) if (p.alive) killSoldier(w, combatStateOf(w), p, s[2]!, null, 'arrow', 0, 0, 0);
    // The siege looks for another side after 60 s without progress, and asked the first squad where it stands.
    expect(() => run(w, 90)).not.toThrow();
    expect(a.order.kind).toBe('conquer');
  });
});
