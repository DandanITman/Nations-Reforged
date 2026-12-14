// Cannons at a city (play-test round 12: "cannons I told to fire to help capture a city were not doing
// much"): three field guns batter a stone gate down in a time a player would wait, lay on the wall piece
// in the way of a Town Hall (all three on one piece), keep on their piece under a tower's fire (round 13), send
// splinters into the men on the wall they strike, turn canister on enemies that come close, and the
// same seed gives the same siege.

import { describe, expect, it } from 'vitest';
import { RANGED } from '../../src/data/weapons';
import { isHurt, squadHealth } from '../../src/sim/combat/health';
import { setFootprint } from '../../src/sim/cities/footprint';
import { siegeOf } from '../../src/sim/combat/siegeState';
import { setGate, structureDefaults } from '../../src/sim/structures';
import { worldHash } from '../../src/save/hash';
import type { Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { ofKind, run, type Logged } from './combatHelpers';
import { addCity, flat, makeWorld } from './fortsHelpers';

/** Wall line of the test city: pieces along z = WALL_Z, the gate in the middle at x = 200. */
const WALL_Z = 190;

/**
 * A finished stone piece of art era 3 (so no old wall bonus for round shot) of `city`, with the
 * integrity of a Hill Citadel style (110 per m, gate 1300, tower 1400) rounded up.
 */
function piece(w: World, city: City, type: 'wall' | 'gate' | 'tower', x: number, z: number, weapon: 'arrows' | 'cannon' = 'arrows'): Building {
  const integrity = type === 'wall' ? 1320 : type === 'gate' ? 1400 : 1600;
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner: city.owner,
    city: city.id,
    x,
    z,
    rot: 0,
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
  b.w = type === 'wall' ? 12 : type === 'gate' ? 6 : 6;
  b.d = type === 'wall' ? 3 : type === 'gate' ? 5 : 6;
  b.fort = { ring: 1, layout: 'tight', era: 3, material: 'stone', buildTime: 100, paid: {}, weapon: type === 'tower' ? weapon : null, height: type === 'tower' ? 11 : 7 };
  w.addBuilding(b);
  setFootprint(w, b, true);
  if (type === 'gate') setGate(w, b, true);
  return b;
}

/** Player 1's city at (200, 225) behind a straight stone wall line at WALL_Z: gate at x 200, walls either side. */
function city(seed: number): { w: World; c: City; gate: Building; walls: Building[]; hall: Building } {
  const w = makeWorld(flat(400), seed);
  addCity(w, 0, 40, 40);
  const c = addCity(w, 1, 200, 225, 0, false);
  const gate = piece(w, c, 'gate', 200, WALL_Z);
  const walls: Building[] = [];
  for (const x of [191, 179, 167, 155, 209, 221, 233, 245]) walls.push(piece(w, c, 'wall', x, WALL_Z));
  w.player(0).age = 4;
  w.player(1).age = 4;
  return { w, c, gate, walls, hall: w.getBuilding(c.townHall)! };
}

/** Three field guns of player 0 at z, 12 m apart around x. */
const guns = (w: World, x: number, z: number): Squad[] => [-12, 0, 12].map((dx) => w.spawnSquad(0, 'en_saker', { x: x + dx, z }, 0));

const hitsOn = (log: Logged[], b: Building) => ofKind(log, 'structureHit').filter((e) => e.building === b.id);

describe('cannons at a city (play-test round 12)', () => {
  it('three field guns ordered at a stone gate break it within two and a half minutes of the order', () => {
    const { w, gate } = city(1);
    // Out of range: they walk up, unlimber, lay and fire.
    const g = guns(w, 200, WALL_Z - 100);
    w.issue({ kind: 'attackBuilding', squadIds: g.map((q) => q.id), target: gate.id });
    const log = run(w, 150, () => gate.state === 'razed');
    // 1400 integrity at 250 a ball: 6 balls; the old 150 a ball and the field scatter (half the balls
    // into the next pieces) needed some 20 shots, over three and a half minutes of fire.
    expect(gate.integrity).toBeLessThanOrEqual(gate.maxIntegrity * 0.5);
    expect(gate.state).toBe('razed');
    const hits = hitsOn(log, gate);
    expect(hits.length).toBeGreaterThanOrEqual(Math.ceil(gate.maxIntegrity / RANGED.cannon.structure));
    for (const h of hits) expect(h.damage).toBe(RANGED.cannon.structure);
    // Most balls strike the gate itself (the tighter error on a standing target).
    const ids = new Set(g.map((q) => q.id));
    const shots = ofKind(log, 'shot').filter((s) => ids.has(s.squad));
    expect(hits.length / shots.length).toBeGreaterThan(0.6);
  });

  it('ordered at a Town Hall behind the wall, the guns move aside to a clear line (or shoot the piece in the way), then strike the hall', () => {
    const { w, hall, walls } = city(2);
    const g = guns(w, 200, WALL_Z - 70);
    w.issue({ kind: 'attackBuilding', squadIds: g.map((q) => q.id), target: hall.id });
    const log = run(w, 150, (l) => hitsOn(l, hall).length > 0);
    // Round 13b (siegetune): a gun with a wall piece in its line steps aside (up to 60 degrees around the
    // hall's face) to a clear line; the outer two go round the ends of this short wall line, the middle
    // one has no clear spot and shoots through the wall in the way.
    const moved = g.filter((q) => Math.abs(q.anchor.x - 200) > 40);
    expect(moved.length).toBeGreaterThan(0);
    for (const e of ofKind(log, 'structureHit')) {
      const b = w.getBuilding(e.building)!;
      expect(b === hall || walls.includes(b) || b.type === 'gate').toBe(true);
    }
    expect(w.time).toBeLessThan(120);
    // Then the hall itself takes the balls, at the hall's own integrity.
    expect(hitsOn(log, hall).length).toBeGreaterThan(0);
    // Within three minutes of the order the hall has taken at least two balls.
    run(w, 180 - w.time);
    expect(hall.integrity).toBeLessThanOrEqual(hall.maxIntegrity - 2 * RANGED.cannon.structure);
    for (const q of g) expect(q.order.kind).toBe('attackBuilding');
  });

  it('a cannon tower that shoots at the guns does not pull them off the ordered gate (play-test round 13)', () => {
    const { w, c, gate } = city(3);
    // An outlying cannon tower off to the west, inside 44 m of the guns' stand.
    const tower = piece(w, c, 'tower', 165, WALL_Z - 45, 'cannon');
    const g = guns(w, 200, WALL_Z - 100);
    w.issue({ kind: 'attackBuilding', squadIds: g.map((q) => q.id), target: gate.id });
    let laid = false;
    const log = run(w, 150, () => {
      laid ||= g.some((q) => siegeOf(q).shoot === tower.id);
      return gate.state === 'razed';
    });
    // Round 12 turned the guns on the tower; round 13 keeps them on their piece: the gate falls first.
    expect(ofKind(log, 'structureShot').some((s) => s.building === tower.id)).toBe(true);
    expect(laid).toBe(false);
    expect(hitsOn(log, tower)).toHaveLength(0);
    expect(gate.state).toBe('razed');
  });

  it('a ball that strikes a manned wall piece hurts the defenders on its walk', () => {
    const { w, walls } = city(4);
    const piece = walls[0]!;
    const bows = w.spawnSquad(1, 'en_longbowman', { x: piece.x, z: WALL_Z + 10 }, Math.PI);
    w.issue({ kind: 'manWall', squadIds: [bows.id], building: piece.id });
    run(w, 25);
    // Round 13c (siege2): the squad HP pool, not Soldier.wounds (always 0 since round 13).
    const before = squadHealth(bows).hp;
    const g = guns(w, piece.x, WALL_Z - 95);
    w.issue({ kind: 'attackBuilding', squadIds: g.map((q) => q.id), target: piece.id });
    const log = run(w, 150, () => piece.state === 'razed');
    const mine = new Set(bows.soldiers.map((s) => s.id));
    const hurt = [...ofKind(log, 'death'), ...ofKind(log, 'wound')].filter((e) => mine.has(e.soldier) && e.cause === 'roundshot');
    expect(hitsOn(log, piece).length).toBeGreaterThan(0);
    expect(hurt.length).toBeGreaterThan(0);
    expect(squadHealth(bows).hp).toBeLessThan(before);
    expect(isHurt(bows) || bows.soldiers.some((s) => !s.alive)).toBe(true);
  });

  it('under a structure order a field gun turns its canister on enemies that come close', () => {
    const { w, gate } = city(5);
    // A gate that outlasts the test.
    gate.integrity = gate.maxIntegrity = 50000;
    const g = guns(w, 200, WALL_Z - 80);
    w.issue({ kind: 'attackBuilding', squadIds: g.map((q) => q.id), target: gate.id });
    run(w, 40);
    const foes = w.spawnSquad(1, 'en_billman', { x: 260, z: WALL_Z - 120 }, -Math.PI / 2);
    w.issue({ kind: 'attack', squadIds: [foes.id], target: g[2]!.id });
    const ids = new Set(g.map((q) => q.id));
    let ordered = false;
    const log = run(w, 60, (l) => {
      const fired = ofKind(l, 'canister').some((e) => ids.has(e.squad));
      // Still under the gate order when it fired.
      if (fired) ordered = g.some((q) => q.targetBuilding === gate.id);
      return fired;
    });
    expect(ofKind(log, 'canister').some((e) => ids.has(e.squad))).toBe(true);
    expect(ordered).toBe(true);
  });

  it('the same seed gives the same cannon siege', () => {
    const scenario = (): string => {
      const { w, walls, hall } = city(6);
      const bows = w.spawnSquad(1, 'en_longbowman', { x: walls[0]!.x, z: WALL_Z + 10 }, Math.PI);
      w.issue({ kind: 'manWall', squadIds: [bows.id], building: walls[0]!.id });
      const g = guns(w, 195, WALL_Z - 90);
      w.issue({ kind: 'attackBuilding', squadIds: g.map((q) => q.id), target: hall.id });
      const log = run(w, 120);
      return `${ofKind(log, 'structureHit').length}#${worldHash(w).all}`;
    };
    expect(scenario()).toBe(scenario());
  });
});
