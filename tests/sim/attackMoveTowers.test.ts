// Play-test round 16b (weigh; guard's item 5): an attack move by hand walked its squads under enemy towers.
// It now keeps out from under seen enemy shooting structures unless it is strong enough to go in, the way an
// army on Attack Area does (src/sim/combat/towerShy.ts, sweep.ts), and the player gets a card.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { structureShots, structureWeapon } from '../../src/sim/combat/structureFire';
import { SHORT_TEXT, towerReach } from '../../src/sim/combat/towerShy';
import { applyFortCommand } from '../../src/sim/forts';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { warNoteFor } from '../../src/ui/notifyWar';
import { addBuilding, addCity, flat, rich } from './fortsHelpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: true },
];

const Z = 400;
const TOWN_X = 520;

/** A walled stone town of player 1 with towers, finished. */
function town(w: World): City {
  const city = addCity(w, 1, TOWN_X, Z, 0, false);
  addBuilding(w, 'barracks', 1, city.id, TOWN_X + 18, Z - 4);
  city.level = 5;
  city.patriotAge = 4;
  w.player(1).age = 4;
  rich(w, 1);
  applyFortCommand(w, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
  applyFortCommand(w, { kind: 'upgradeWalls', player: 1, city: city.id });
  for (const b of w.buildings) {
    if (b.city !== city.id || (b.type !== 'wall' && b.type !== 'gate' && b.type !== 'tower')) continue;
    b.state = 'done';
    b.progress = b.fort!.buildTime;
    b.integrity = b.maxIntegrity;
  }
  w.step();
  return city;
}

function setup(seen: boolean): { w: World; city: City } {
  const w = new World(flat(800), { players: PLAYERS, seed: 7 });
  addCity(w, 0, 60, Z);
  w.player(0).age = 4;
  const city = town(w);
  if (seen) w.vision.reveal(0, TOWN_X, Z, 90, 2);
  for (let k = 0; k < 20; k++) w.step();
  return { w, city };
}

function run(w: World, seconds: number, log: SimEvent[]): void {
  let seq = w.events.lastSeq;
  for (let k = 0; k < Math.round(seconds * 20); k++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => log.push(e));
  }
}

const alive = (list: readonly Squad[]): number => list.reduce((n, q) => n + q.soldiers.filter((s) => s.alive).length, 0);

/** Shooting structures of the town that reach (x, z). */
const towersOver = (w: World, x: number, z: number): Building[] =>
  w.buildings.filter((b) => b.owner === 1 && b.state === 'done' && structureShots(w, b) > 0 && Math.hypot(b.x - x, b.z - z) <= structureWeapon(b).range + 6);

describe('round 16b (weigh): a hand attack move and enemy towers', () => {
  it('a small party stops out of the reach of seen towers over its goal, says so, and loses nobody', () => {
    const { w } = setup(true);
    expect(towersOver(w, TOWN_X, Z).length).toBeGreaterThan(0);
    const own = [w.spawnSquad(0, 'jp_samurai', { x: 300, z: Z - 8 }, Math.PI / 2), w.spawnSquad(0, 'jp_samurai', { x: 300, z: Z + 8 }, Math.PI / 2)];
    const men0 = alive(own);
    const log: SimEvent[] = [];
    w.issue({ kind: 'attackMove', squadIds: own.map((q) => q.id), target: { x: TOWN_X, z: Z }, facing: null, frontage: null });
    run(w, 70, log);
    const short = log.filter((e) => e.kind === 'attackMoveShort');
    expect(short.length).toBe(1);
    const e = short[0]!;
    if (e.kind !== 'attackMoveShort') throw new Error('kind');
    // The new goal is out of every tower's reach, between the squads and the town.
    expect(towerReach(w, 0, e.x, e.z)).toBe(0);
    expect(e.x).toBeLessThan(TOWN_X);
    // They walked there and stand out of reach: nobody under the towers, nobody lost.
    for (const q of own) {
      expect(Math.hypot(q.anchor.x - e.x, q.anchor.z - e.z)).toBeLessThan(20);
      expect(towersOver(w, q.anchor.x, q.anchor.z).length).toBe(0);
    }
    expect(alive(own)).toBe(men0);
    // The player's card.
    const note = warNoteFor(w, e, 0);
    expect(note?.text).toBe(SHORT_TEXT);
    expect(warNoteFor(w, e, 1)).toBeNull();
  });

  it('towers the player has not seen do not stop it (it cannot know them)', () => {
    const { w } = setup(false);
    const own = [w.spawnSquad(0, 'jp_samurai', { x: 300, z: Z }, Math.PI / 2)];
    const log: SimEvent[] = [];
    w.issue({ kind: 'attackMove', squadIds: own.map((q) => q.id), target: { x: TOWN_X - 30, z: Z }, facing: null, frontage: null });
    run(w, 1, log);
    expect(log.some((e) => e.kind === 'attackMoveShort')).toBe(false);
    const o = own[0]!.order;
    expect(o.kind === 'move' && o.sweep !== undefined ? o.sweep.x : Number.NaN).toBeCloseTo(TOWN_X - 30, 0);
  });

  it('a force strong enough for the towers and the men there goes in', () => {
    const { w } = setup(true);
    const own: Squad[] = [];
    for (let i = 0; i < 24; i++) own.push(w.spawnSquad(0, 'jp_samurai', { x: 300 - Math.floor(i / 6) * 14, z: Z + ((i % 6) - 2.5) * 16 }, Math.PI / 2));
    const log: SimEvent[] = [];
    w.issue({ kind: 'attackMove', squadIds: own.map((q) => q.id), target: { x: TOWN_X - 30, z: Z }, facing: null, frontage: null });
    run(w, 1, log);
    expect(log.some((e) => e.kind === 'attackMoveShort')).toBe(false);
  });

  it('on its way and at its goal it leaves alone an enemy that stands under the towers, and fights one that comes out', () => {
    const { w } = setup(true);
    // A goal just out of the towers' reach, with an enemy squad 25 m from it, under the towers.
    let gx = TOWN_X - 60;
    while (towerReach(w, 0, gx, Z, 6) > 0) gx -= 2;
    gx -= 4;
    let ex = gx + 20;
    while (towerReach(w, 0, ex, Z) === 0) ex += 2;
    ex += 4;
    const foe = w.spawnSquad(1, 'en_billman', { x: ex, z: Z }, -Math.PI / 2);
    foe.stance = 'standGround';
    w.vision.reveal(0, ex, Z, 30, 2);
    const own = [w.spawnSquad(0, 'jp_samurai', { x: gx - 120, z: Z }, Math.PI / 2)];
    const log: SimEvent[] = [];
    w.issue({ kind: 'attackMove', squadIds: own.map((q) => q.id), target: { x: gx, z: Z }, facing: null, frontage: null });
    run(w, 50, log);
    expect(log.some((e) => e.kind === 'attackMoveShort')).toBe(false);
    // It did not go after the billmen under the towers (not on the way, nor idle at its goal: targeting.ts acquire).
    expect(own[0]!.engaged).toBe(false);
    expect(towersOver(w, own[0]!.anchor.x, own[0]!.anchor.z).length).toBe(0);
    // The billmen come out at it: it fights them.
    w.issue({ kind: 'attackMove', squadIds: [foe.id], target: { x: own[0]!.anchor.x, z: Z }, facing: null, frontage: null });
    let fought = false;
    for (let k = 0; k < 30 * 20 && !fought; k++) {
      w.step();
      if (own[0]!.engaged) fought = true;
    }
    expect(fought).toBe(true);
  });
});
