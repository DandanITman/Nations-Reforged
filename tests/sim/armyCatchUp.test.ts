// Play-test round 10: only squads in formation set a march's pace. A squad that joins an army far from its
// slot sprints to it (units/group.ts SPRINT) instead of slowing the main mass, both in the player's group
// moves and in the army brain's march legs; a joining squad does not make the box stop and re-form. Priests
// can join armies, stand behind the line and never set the pace. Add and remove refuse with a note.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { lineSlots, slotX, slotZ } from '../../src/sim/armies/layout';
import { joinsArmies } from '../../src/sim/armies/members';
import type { Army, SimEvent, Squad } from '../../src/sim/types';
import { groupOf, groupSlotOf, marchPace, setSprint, SPRINT, sprinting } from '../../src/sim/units/group';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

const mk = (seed = 5, size = 520): World => new World(flatMap(size), { players: PLAYERS, seed });

function run(w: World, seconds: number, log: SimEvent[] = [], each?: () => void): SimEvent[] {
  let seq = w.events.lastSeq;
  const n = Math.round(seconds / SIM_DT);
  for (let t = 0; t < n; t++) {
    w.step(SIM_DT);
    seq = w.events.forEachSince(seq, (e) => log.push(e));
    each?.();
  }
  return log;
}

/** Four sohei side by side at (x, z), facing +x. */
const block = (w: World, x: number, z: number): Squad[] =>
  [0, 1, 2, 3].map((i) => w.spawnSquad(0, 'jp_sohei', { x: x - (i >> 1) * 14, z: z - 12 + (i & 1) * 24 }, Math.PI / 2));

function makeArmy(w: World, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map((s) => s.id) });
  w.step(SIM_DT);
  return w.armies[w.armies.length - 1]!;
}

const meanX = (squads: readonly Squad[]): number => squads.reduce((t, s) => t + s.anchor.x, 0) / squads.length;

describe('group move: a joining squad sprints and does not slow the box', () => {
  it('the box marches off at once at full pace; the far squad sprints in and then keeps the pace', () => {
    const w = mk();
    const main = block(w, 100, 260);
    // The four form their box first.
    w.issue({ kind: 'move', squadIds: main.map((s) => s.id), target: { x: 140, z: 260 }, facing: Math.PI / 2, frontage: null });
    run(w, 40);
    for (const sq of main) expect(sq.moving).toBe(false);
    // Same kind as the box, 50 m behind it: at the box's pace it could never catch up without a sprint.
    const late = w.spawnSquad(0, 'jp_sohei', { x: meanX(main) - 50, z: 260 }, Math.PI / 2);
    const all = [...main, late];
    w.issue({ kind: 'move', squadIds: all.map((s) => s.id), target: { x: 440, z: 260 }, facing: null, frontage: null });
    w.step(SIM_DT);
    const g = groupOf(main[0]!)!;
    expect(g).not.toBeNull();
    expect(g.members).toHaveLength(5);
    // The box fits the four that stand together; the late one sprints and the box does not wait for it.
    expect(sprinting(late)).toBe(true);
    for (const sq of main) expect(sprinting(sq)).toBe(false);
    let t = 0;
    while (g.state === 'form' && t < 8) {
      w.step(SIM_DT);
      t += SIM_DT;
    }
    expect(g.state).toBe('march');
    expect(t).toBeLessThan(3);
    const slot0 = groupSlotOf(late)!;
    expect(Math.hypot(late.anchor.x - slot0.x, late.anchor.z - slot0.z)).toBeGreaterThan(12);
    const x0 = meanX(main);
    run(w, 10);
    // The main mass walks at about the sohei run speed, not held back by the late squad.
    const speed = (meanX(main) - x0) / 10;
    expect(speed).toBeGreaterThan(late.type.runSpeed * 0.85);
    // The late one catches up and drops back to the pace.
    let caught = false;
    run(w, 40, [], () => {
      const slot = groupSlotOf(late);
      if (slot !== null && Math.hypot(late.anchor.x - slot.x, late.anchor.z - slot.z) < 3 && !sprinting(late)) caught = true;
    });
    expect(caught).toBe(true);
  });

  it('a group spread out everywhere still forms up first', () => {
    const w = mk();
    const squads = [0, 1, 2, 3].map((i) => w.spawnSquad(0, 'jp_sohei', { x: 100 + i * 40, z: 200 + (i % 2) * 50 }, 0));
    w.issue({ kind: 'move', squadIds: squads.map((s) => s.id), target: { x: 200, z: 450 }, facing: null, frontage: null });
    w.step(SIM_DT);
    expect(groupOf(squads[0]!)!.state).toBe('form');
  });
});

describe('march pace', () => {
  it('only squads in formation set it; a straggler too slow to catch up sprinting still caps it; priests never do', () => {
    const w = mk();
    const foot = w.spawnSquad(0, 'jp_sohei', { x: 100, z: 100 }, 0);
    const horse = w.spawnSquad(0, 'jp_mounted_samurai', { x: 110, z: 100 }, 0);
    const priest = w.spawnSquad(0, 'jp_priest', { x: 120, z: 100 }, 0);
    const ram = w.spawnSquad(0, 'jp_ram', { x: 130, z: 100 }, 0);
    // Orders are what the sprint mark is tied to: give each one of its own.
    for (const sq of [foot, horse, priest, ram]) sq.order = { kind: 'move', target: { x: 300, z: 100 }, facing: 0, frontage: null };
    expect(marchPace([foot, horse])).toBeCloseTo(foot.type.runSpeed);
    // A tired foot squad sets the pace in formation; sprinting after the box, it leaves the pace to the rest.
    const tired = w.spawnSquad(0, 'jp_sohei', { x: 90, z: 100 }, 0);
    tired.order = { kind: 'move', target: { x: 300, z: 100 }, facing: 0, frontage: null };
    tired.speedMult = 0.9;
    expect(marchPace([foot, tired])).toBeCloseTo(tired.type.runSpeed * 0.9);
    setSprint(tired, true);
    expect(marchPace([foot, tired])).toBeCloseTo(foot.type.runSpeed);
    // Foot sprinting after horse cannot catch up: it keeps the pace at its run speed.
    setSprint(foot, true);
    expect(marchPace([foot, horse])).toBeCloseTo(foot.type.runSpeed);
    setSprint(foot, false);
    // A priest never sets it, sprinting or not.
    priest.speedMult = 0.5;
    expect(marchPace([horse, priest])).toBeCloseTo(horse.type.runSpeed);
    // A ram behind the foot cannot catch up even sprinting: it caps the pace at its run speed.
    setSprint(ram, true);
    expect(ram.type.runSpeed * SPRINT).toBeLessThan(foot.type.runSpeed * 1.1);
    expect(marchPace([foot, ram])).toBeCloseTo(ram.type.runSpeed);
  });
});

describe('army march legs: a squad that joins mid-march sprints in', () => {
  /** An army of four marching east; after 15 s a fifth squad (or none) joins 50 m behind. Main mass x after 20 s more. */
  function march(join: boolean): { x: number; late: Squad | null; sprinted: boolean; gap: number } {
    const w = mk(9);
    const main = block(w, 80, 260);
    const a = makeArmy(w, main);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'holdArea', x: 470, z: 260, r: 30 } });
    run(w, 15);
    let late: Squad | null = null;
    if (join) {
      late = w.spawnSquad(0, 'jp_sohei', { x: meanX(main) - 55, z: 260 }, Math.PI / 2);
      w.issue({ kind: 'armyAdd', player: 0, army: a.id, squadIds: [late.id] });
    }
    let sprinted = false;
    run(w, 20, [], () => {
      if (late !== null && sprinting(late)) sprinted = true;
    });
    const x = meanX(main);
    run(w, 40);
    return { x, late, sprinted, gap: late === null ? 0 : meanX(main) - late.anchor.x };
  }

  it('the main mass keeps its pace and the late squad catches up', () => {
    const alone = march(false);
    const joined = march(true);
    expect(joined.late!.army).toBeGreaterThanOrEqual(0);
    expect(joined.sprinted).toBe(true);
    // The box is not held back by the squad that joined (within a few meters of the march without it).
    expect(joined.x).toBeGreaterThan(alone.x - 8);
    // And the late squad is with the box again (its slot is somewhere in the box).
    expect(Math.abs(joined.gap)).toBeLessThan(40);
  });
});

describe('priests in armies', () => {
  it('may join an army (not make one alone) and stand behind the front line', () => {
    const w = mk();
    const main = block(w, 140, 260);
    const priest = w.spawnSquad(0, 'jp_priest', { x: 120, z: 300 }, 0);
    const citizen = w.spawnSquad(0, 'jp_citizen', { x: 120, z: 320 }, 0);
    expect(joinsArmies(priest)).toBe(true);
    expect(joinsArmies(citizen)).toBe(false);
    const log: SimEvent[] = [];
    w.issue({ kind: 'createArmy', player: 0, squadIds: [priest.id] });
    run(w, SIM_DT, log);
    expect(w.armies).toHaveLength(0);
    expect(log.some((e) => e.kind === 'refused')).toBe(true);
    const a = makeArmy(w, [...main, priest]);
    expect(priest.army).toBe(a.id);
    // Battle line facing +x at (300, 260): the front is at x 300, the priest well behind it.
    const list = [...main, priest];
    lineSlots(list, 300, 260, Math.PI / 2);
    for (let i = 0; i < main.length; i++) expect(slotX[i]!).toBeCloseTo(300);
    expect(slotX[4]!).toBeLessThan(300 - 10);
    // Priests alone in a line still do not stand at the front point.
    lineSlots([priest], 300, 260, Math.PI / 2);
    expect(slotX[0]!).toBeLessThan(300 - 10);
    expect(Math.abs(slotZ[0]! - 260)).toBeLessThan(5);
  });
});

describe('Add and Remove', () => {
  it('add moves a squad from another army, refuses enemy and civil squads; remove refuses squads in no army', () => {
    const w = mk();
    const a1 = makeArmy(w, block(w, 140, 260));
    const other = w.spawnSquad(0, 'jp_sohei', { x: 300, z: 300 }, 0);
    const a2 = makeArmy(w, [other, w.spawnSquad(0, 'jp_sohei', { x: 320, z: 300 }, 0)]);
    const enemy = w.spawnSquad(1, 'en_billman', { x: 400, z: 100 }, 0);
    const citizen = w.spawnSquad(0, 'jp_citizen', { x: 120, z: 320 }, 0);
    const log: SimEvent[] = [];
    w.issue({ kind: 'armyAdd', player: 0, army: a1.id, squadIds: [other.id] });
    run(w, SIM_DT, log);
    expect(other.army).toBe(a1.id);
    expect(a2.squads).not.toContain(other.id);
    w.issue({ kind: 'armyAdd', player: 0, army: a1.id, squadIds: [enemy.id] });
    w.issue({ kind: 'armyAdd', player: 0, army: a1.id, squadIds: [citizen.id] });
    w.issue({ kind: 'armyRemove', player: 0, squadIds: [citizen.id] });
    run(w, SIM_DT, log);
    const reasons = log.filter((e): e is Extract<SimEvent, { kind: 'refused' }> => e.kind === 'refused').map((e) => e.reason);
    expect(reasons).toContain('Only your own squads can join');
    expect(reasons).toContain('Only troops, supply wagons and priests can join an army');
    expect(reasons).toContain('Select squads of an army');
    expect(enemy.army).toBe(-1);
    expect(citizen.army).toBe(-1);
    // Remove: the squad stands where it is, out of the army.
    const at = { x: other.anchor.x, z: other.anchor.z };
    w.issue({ kind: 'armyRemove', player: 0, squadIds: [other.id] });
    run(w, SIM_DT);
    expect(other.army).toBe(-1);
    expect(Math.hypot(other.anchor.x - at.x, other.anchor.z - at.z)).toBeLessThan(1);
  });
});
