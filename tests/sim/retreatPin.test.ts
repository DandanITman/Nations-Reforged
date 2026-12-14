// Retreat pin (play-test round 10, sim/combat/pin.ts): pursuers that reach a retreating squad catch it
// now and then. A caught squad stands and fights back for PIN_HOLD s, then runs on; it is caught at most
// once per PIN_COOLDOWN s, with PIN_MOUNTED for riders and PIN_FOOT for men on foot, so most retreats
// still get away.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { PIN_COOLDOWN, PIN_FOOT, PIN_HOLD, PIN_MOUNTED } from '../../src/sim/combat/constants';
import { pinChance } from '../../src/sim/combat/pin';
import { squadCombatOf } from '../../src/sim/combat/state';
import type { SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity } from './fortsHelpers';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

function world(seed: number): World {
  const w = new World(flatMap(900), { players: PLAYERS, seed });
  addCity(w, 0, 80, 450);
  // Player 1 runs home to a city far to the east: a long chase.
  addCity(w, 1, 840, 450);
  return w;
}

interface Chase {
  log: SimEvent[];
  runner: Squad;
  /** Anchor travel (m) during each catch's hold, and whether a runner's man held a foe in it. */
  holds: { moved: number; fought: boolean }[];
}

/** A squad of player 1 retreats east; `pursuer` of player 0 starts right behind it with an attack order. */
function chase(seed: number, pursuer: string, seconds = 70): Chase {
  const w = world(seed);
  const runner = w.spawnSquad(1, 'en_billman', { x: 300, z: 450 }, Math.PI / 2);
  const p = w.spawnSquad(0, pursuer, { x: 284, z: 450 }, Math.PI / 2);
  w.issue({ kind: 'retreat', player: 1, squadIds: [runner.id] });
  w.step();
  expect(runner.retreating).toBe(true);
  w.issue({ kind: 'attack', squadIds: [p.id], target: runner.id });
  const log: SimEvent[] = [];
  const holds: { moved: number; fought: boolean }[] = [];
  let seq = w.events.lastSeq;
  let hold: { x: number; z: number; end: number; fought: boolean } | null = null;
  for (let t = 0; t < seconds * 20 && !runner.destroyed && runner.retreating; t++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => {
      log.push(e);
      if (e.kind === 'retreatCaught' && e.squad === runner.id) hold = { x: runner.anchor.x, z: runner.anchor.z, end: w.time + PIN_HOLD - 0.1, fought: false };
    });
    if (hold !== null) {
      const h = hold as { x: number; z: number; end: number; fought: boolean };
      if (runner.soldiers.some((so) => so.alive && so.foe !== -1)) h.fought = true;
      if (w.time >= h.end) {
        holds.push({ moved: Math.hypot(runner.anchor.x - h.x, runner.anchor.z - h.z), fought: h.fought });
        hold = null;
      }
    }
  }
  return { log, runner, holds };
}

const caughtOf = (log: SimEvent[]): Extract<SimEvent, { kind: 'retreatCaught' }>[] =>
  log.filter((e) => e.kind === 'retreatCaught') as Extract<SimEvent, { kind: 'retreatCaught' }>[];

describe('retreat pin (play-test round 10)', () => {
  it('riders catch more often than men on foot, and the chances are small', () => {
    const w = world(1);
    const horse = w.spawnSquad(0, 'jp_mounted_samurai', { x: 200, z: 200 }, 0);
    const foot = w.spawnSquad(0, 'jp_samurai', { x: 200, z: 240 }, 0);
    expect(pinChance(horse)).toBe(PIN_MOUNTED);
    expect(pinChance(foot)).toBe(PIN_FOOT);
    expect(PIN_MOUNTED).toBeGreaterThan(PIN_FOOT);
    expect(PIN_MOUNTED).toBeLessThanOrEqual(0.3);
  });

  it('riders on its heels catch a retreat now and then: it stands and fights a moment, then runs on', () => {
    let catches = 0;
    let chases = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const c = chase(seed, 'jp_mounted_samurai');
      chases++;
      const caught = caughtOf(c.log);
      catches += caught.length;
      for (const e of caught) {
        expect(e.squad).toBe(c.runner.id);
        expect(e.owner).toBe(1);
      }
      for (const h of c.holds) {
        // Held in place (the men shuffle, the anchor stays) and fighting back.
        expect(h.moved).toBeLessThan(0.5);
        expect(h.fought).toBe(true);
      }
      // Still retreating after the catch (it runs on), unless the riders cut it down.
      if (!c.runner.destroyed) expect(squadCombatOf(c.runner).caughtUntil).toBeLessThan(Infinity);
    }
    expect(catches).toBeGreaterThan(0);
    // 70 s of chase is at most 4 catches per runner by the cooldown.
    expect(catches).toBeLessThanOrEqual(chases * Math.ceil(70 / PIN_COOLDOWN));
  });

  it('catches of one squad are at least PIN_COOLDOWN apart', () => {
    for (const seed of [7, 8, 9]) {
      const w = world(seed);
      const runner = w.spawnSquad(1, 'en_billman', { x: 300, z: 450 }, Math.PI / 2);
      const p = w.spawnSquad(0, 'jp_mounted_samurai', { x: 284, z: 450 }, Math.PI / 2);
      w.issue({ kind: 'retreat', player: 1, squadIds: [runner.id] });
      w.step();
      w.issue({ kind: 'attack', squadIds: [p.id], target: runner.id });
      const times: number[] = [];
      let seq = w.events.lastSeq;
      for (let t = 0; t < 80 * 20 && !runner.destroyed && runner.retreating; t++) {
        w.step();
        seq = w.events.forEachSince(seq, (e) => {
          if (e.kind === 'retreatCaught') times.push(w.time);
        });
      }
      for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(PIN_COOLDOWN - 0.06);
    }
  });

  it('a retreat nobody chases is never caught, and the same seed gives the same catches', () => {
    const w = world(3);
    const runner = w.spawnSquad(1, 'en_billman', { x: 300, z: 450 }, Math.PI / 2);
    // An enemy stands right next to the path but does not pursue (Hold Fire).
    const idle = w.spawnSquad(0, 'jp_mounted_samurai', { x: 320, z: 458 }, 0);
    w.issue({ kind: 'setStance', squadIds: [idle.id], stance: 'holdFire' });
    w.issue({ kind: 'retreat', player: 1, squadIds: [runner.id] });
    const log: SimEvent[] = [];
    let seq = w.events.lastSeq;
    for (let t = 0; t < 30 * 20; t++) {
      w.step();
      seq = w.events.forEachSince(seq, (e) => log.push(e));
    }
    expect(caughtOf(log)).toHaveLength(0);
    const a = caughtOf(chase(4, 'jp_mounted_samurai').log).map((e) => e.x.toFixed(3));
    const b = caughtOf(chase(4, 'jp_mounted_samurai').log).map((e) => e.x.toFixed(3));
    expect(a).toEqual(b);
  });
});
