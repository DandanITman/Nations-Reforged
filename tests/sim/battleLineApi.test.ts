// Play-test round 16b (battleline2): the battle line's API (src/sim/armies/deploy.ts), as other orders
// call it: form a line here facing there, is it formed, advance in line, release to fight, dress it again.
// The army has no order of its own (the idle brain leaves its squads be), and the test plays the order:
// it fills the think context and calls the API once a second.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { ctx, fillCtx, roleOf, type Ctx } from '../../src/sim/armies/ctx';
import { advanceLine, deployBusy, endLine, formLine, lineBattle, lineFormed, reformLine, releaseLine } from '../../src/sim/armies/deploy';
import { beginTold, wasTold } from '../../src/sim/armies/drive';
import { addTarget, beginFight, callBack } from '../../src/sim/armies/engage';
import { marchTo } from '../../src/sim/armies/march';
import { armiesOf, startTick } from '../../src/sim/armies/state';
import type { Army, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { run } from './combatHelpers';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'japan', color: 0xd63a2f, isHuman: true },
];

/** 5 foot, 2 archers, 2 knights: a front, a second line and two wings. */
const ARMY = ['en_man_at_arms', 'en_man_at_arms', 'en_man_at_arms', 'en_billman', 'en_billman', 'en_longbowman', 'en_longbowman', 'en_knight', 'en_knight'];

function scene(types: string[] = ARMY): { w: World; a: Army; squads: Squad[] } {
  const w = new World(flatMap(480), { players: PLAYERS, seed: 3 });
  w.vision.revealAll = true;
  // A loose heap facing south: nothing like a line.
  const squads = types.map((t, i) => w.spawnSquad(0, t, { x: 230 + (i % 3) * 12, z: 150 + Math.floor(i / 3) * 12 }, Math.PI));
  w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map((s) => s.id) });
  w.step();
  return { w, a: w.armies[w.armies.length - 1]!, squads };
}

/** One think of the test's own order: the context filled as the brain fills it, then `f`. */
function think<T>(w: World, a: Army, f: (c: Ctx) => T): T {
  const st = armiesOf(w);
  const b = st.brains.get(a.id)!;
  startTick(w, st);
  expect(fillCtx(w, st, a, b)).toBe(true);
  beginTold();
  beginFight();
  return f(ctx);
}

/** Along (toward `facing`) and across (to its right) of a squad's anchor from (x, z). */
function place(sq: Squad, x: number, z: number, facing: number): { along: number; across: number } {
  const dx = sq.anchor.x - x;
  const dz = sq.anchor.z - z;
  return { along: dx * Math.sin(facing) + dz * Math.cos(facing), across: dx * Math.cos(facing) - dz * Math.sin(facing) };
}

/** Call formLine once a second until it says formed (at most `cap` s). Returns the seconds it took, -1 when not formed. */
function form(w: World, a: Army, x: number, z: number, facing: number, cap = 40): number {
  for (let t = 0; t <= cap; t++) {
    if (think(w, a, (c) => formLine(c, x, z, facing))) return t;
    run(w, 1);
  }
  return -1;
}

describe('the battle line API (play-test round 16b, battleline2)', () => {
  it('formLine forms a line here facing there: foot in front, bows behind, riders on both wings', () => {
    const { w, a, squads } = scene();
    const x = 240;
    const z = 230;
    const f = 0;
    expect(think(w, a, (c) => lineFormed(c, x, z, f))).toBe(false);
    const took = form(w, a, x, z, f);
    expect(took).toBeGreaterThan(0);
    expect(took).toBeLessThan(40);
    expect(think(w, a, (c) => lineFormed(c, x, z, f))).toBe(true);
    run(w, 4);
    const at = squads.map((sq) => ({ role: roleOf(sq), ...place(sq, x, z, f) }));
    const foot = at.filter((p) => p.role === 'melee' || p.role === 'spear');
    const bows = at.filter((p) => p.role === 'ranged');
    const riders = at.filter((p) => p.role === 'cavalry');
    // The front row stands on the point's line; the bows a line behind it.
    for (const p of foot) expect(Math.abs(p.along)).toBeLessThan(3);
    for (const p of bows) expect(p.along).toBeLessThan(-8);
    // One rider squad on each wing, outside every foot squad.
    const left = Math.min(...foot.map((p) => p.across));
    const right = Math.max(...foot.map((p) => p.across));
    expect(riders.filter((p) => p.across < left).length).toBe(1);
    expect(riders.filter((p) => p.across > right).length).toBe(1);
    // Everybody faces the way asked.
    for (const sq of squads) expect(Math.abs(Math.atan2(Math.sin(sq.facing - f), Math.cos(sq.facing - f)))).toBeLessThan(0.2);
    // No order of the army's own ran: the line is not "busy" (no fight wants a re-form).
    expect(think(w, a, (c) => deployBusy(c))).toBe(false);
  });

  it('formLine holds foot past the front the enemy needs in a reserve row behind the front', () => {
    const types = ['en_man_at_arms', 'en_billman', 'en_man_at_arms', 'en_billman', 'en_man_at_arms', 'en_billman', 'en_man_at_arms', 'en_billman', 'en_longbowman', 'en_longbowman'];
    const { w, a, squads } = scene(types);
    // Two enemy foot blocks in sight: the front takes 2 + 2 squads, the other 4 foot stand behind.
    w.spawnSquad(1, 'jp_sohei', { x: 232, z: 300 }, Math.PI).stance = 'standGround';
    w.spawnSquad(1, 'jp_sohei', { x: 248, z: 300 }, Math.PI).stance = 'standGround';
    run(w, 1);
    expect(form(w, a, 240, 225, 0)).toBeGreaterThanOrEqual(0);
    run(w, 4);
    const foot = squads.filter((sq) => roleOf(sq) === 'melee' || roleOf(sq) === 'spear').map((sq) => place(sq, 240, 225, 0));
    expect(foot.filter((p) => Math.abs(p.along) < 3).length).toBe(4);
    const back = foot.filter((p) => p.along < -8);
    expect(back.length).toBe(4);
    // About 12 to 15 m behind the front.
    for (const p of back) expect(p.along).toBeGreaterThan(-16);
  });

  it('advanceLine walks on in line, releaseLine sends the line in, reformLine dresses it again', () => {
    const { w, a, squads } = scene();
    expect(form(w, a, 240, 215, 0)).toBeGreaterThanOrEqual(0);
    const z0 = squads.reduce((n, sq) => n + sq.anchor.z, 0) / squads.length;
    for (let t = 0; t < 12; t++) {
      think(w, a, (c) => advanceLine(c, 240, 400));
      run(w, 1);
    }
    const z1 = squads.reduce((n, sq) => n + sq.anchor.z, 0) / squads.length;
    expect(z1 - z0).toBeGreaterThan(15);
    // Still a line: the foot stand side by side (wider than deep), the bows behind them.
    const foot = squads.filter((sq) => roleOf(sq) === 'melee' || roleOf(sq) === 'spear');
    const xs = foot.map((sq) => sq.anchor.x);
    const zs = foot.map((sq) => sq.anchor.z);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(3 * (Math.max(...zs) - Math.min(...zs)));
    for (const sq of squads) if (roleOf(sq) === 'ranged') expect(sq.anchor.z).toBeLessThan(Math.min(...zs));

    // An enemy line 40 m ahead: release to fight.
    const foes = [0, 1, 2].map((i) => w.spawnSquad(1, 'jp_sohei', { x: 226 + i * 14, z: z1 + 45 }, Math.PI));
    run(w, 1);
    const sent = think(w, a, (c) => {
      for (const e of c.contacts) if (e.visible) addTarget(e);
      return releaseLine(c);
    });
    expect(sent).toBeGreaterThanOrEqual(5);
    const ids = new Set(foes.map((f) => f.id));
    const attacking = foot.filter((sq) => sq.order.kind === 'attack' && ids.has(sq.order.target));
    expect(attacking.length).toBe(5);
    // The foot spread over the enemy blocks: every block has a squad on it.
    expect(new Set(attacking.map((sq) => (sq.order.kind === 'attack' ? sq.order.target : -1))).size).toBe(3);
    // No line fight is run by an order here, so the line is still not "busy".
    for (let t = 0; t < 90 && foes.some((f) => !f.destroyed); t++) {
      think(w, a, (c) => {
        for (const e of c.contacts) if (e.visible) addTarget(e);
        return releaseLine(c);
      });
      run(w, 1);
    }
    expect(foes.every((f) => f.destroyed)).toBe(true);

    // Dress the line where the army stands: true while it dresses, false once done, and false from then on.
    let dressing = 0;
    let done = -1;
    for (let t = 0; t < 30 && done < 0; t++) {
      if (think(w, a, (c) => reformLine(c, 0))) dressing++;
      else done = t;
      run(w, 1);
    }
    expect(dressing).toBeGreaterThan(0);
    expect(done).toBeGreaterThan(0);
    run(w, 3);
    for (let t = 0; t < 5; t++) {
      expect(think(w, a, (c) => reformLine(c, 0))).toBe(false);
      run(w, 1);
    }
    const live = squads.filter((sq) => !sq.destroyed);
    const lf = live.filter((sq) => roleOf(sq) === 'melee' || roleOf(sq) === 'spear');
    const fx = lf.map((sq) => sq.anchor.x);
    const fz = lf.map((sq) => sq.anchor.z);
    expect(Math.max(...fx) - Math.min(...fx)).toBeGreaterThan(3 * (Math.max(...fz) - Math.min(...fz)));
    // Round 16c: riders start their ride earlier (cavalry.ts LINES_MEET 35), so one may still be riding back to its wing.
    for (const sq of live) if (!(roleOf(sq) === 'cavalry' && sq.moving)) expect(Math.abs(Math.atan2(Math.sin(sq.facing), Math.cos(sq.facing)))).toBeLessThan(0.3);
    think(w, a, (c) => endLine(c));
    expect(think(w, a, (c) => deployBusy(c))).toBe(false);
  }, 60_000);

  it('a general or wagon that stands well behind the fight counts as told, so no line moves it to and fro (round 18)', () => {
    const { w, a, squads } = scene(['en_man_at_arms', 'en_man_at_arms', 'en_billman', 'en_supply']);
    const wagon = squads[3]!;
    for (let i = 0; i < 3; i++) w.spawnSquad(1, 'jp_sohei', { x: 230 + i * 12, z: 200 }, Math.PI);
    run(w, 1);
    let told = 0;
    for (let t = 0; t < 6; t++) {
      think(w, a, (c) => {
        for (const e of c.contacts) if (e.visible) addTarget(e);
        expect(releaseLine(c)).toBeGreaterThan(0);
        if (wasTold(wagon)) told++;
      });
      run(w, 0.5);
    }
    expect(told).toBe(6);
  });

  it('a squad called back to the army is not sent straight out again, unless the enemy is on it (round 18)', () => {
    const { w, a, squads } = scene(['en_man_at_arms', 'en_man_at_arms', 'en_billman', 'en_billman']);
    for (let i = 0; i < 4; i++) w.spawnSquad(1, 'jp_sohei', { x: 220 + i * 14, z: 215 }, Math.PI).stance = 'standGround';
    run(w, 1);
    const go = (): number => think(w, a, (c) => {
      for (const e of c.contacts) if (e.visible) addTarget(e);
      return releaseLine(c);
    });
    const sq = squads[0]!;
    think(w, a, () => callBack(sq, w.time));
    go();
    expect(sq.order.kind).not.toBe('attack');
    expect(squads[1]!.order.kind).toBe('attack');
    run(w, 6);
    go();
    expect(sq.order.kind).toBe('attack');
    // With an enemy at its side it fights at once.
    const b = squads[1]!;
    w.spawnSquad(1, 'jp_sohei', { x: b.anchor.x, z: b.anchor.z + 9 }, Math.PI);
    run(w, 0.1);
    think(w, a, () => callBack(b, w.time));
    go();
    expect(b.order.kind).toBe('attack');
  });

  it('a line given up for lack of an enemy is not formed again at once for one at the edge of sight (round 18)', () => {
    const { w, a } = scene();
    // The army's centre stands near z 162.
    const foes = (z: number): Squad[] => [0, 1, 2, 3].map((i) => w.spawnSquad(1, 'jp_sohei', { x: 215 + i * 14, z }, Math.PI));
    const gone = (list: Squad[]): void => list.forEach((f) => { f.destroyed = true; });
    const battle = (): boolean => think(w, a, (c) => lineBattle(c, false));
    let list = foes(258);
    run(w, 1);
    expect(battle()).toBe(true);
    gone(list);
    let t = 0;
    for (; t < 12 && battle(); t++) run(w, 1);
    expect(t).toBeLessThan(12);
    list = foes(258);
    run(w, 1);
    expect(battle()).toBe(false);
    gone(list);
    // One that comes near is met in line all the same.
    foes(228);
    run(w, 1);
    expect(battle()).toBe(true);
  });

  it('a march waits a moment after a fight on the way before it goes on (round 18)', () => {
    const { w, a, squads } = scene();
    const foe = w.spawnSquad(1, 'jp_sohei', { x: 240, z: 205 }, Math.PI);
    run(w, 1);
    const march = (): string => think(w, a, (c) => marchTo(c, 240, 420, { gather: false, facing: Number.NaN }));
    expect(march()).toBe('march');
    const moving = (): number => squads.filter((sq) => sq.order.kind === 'move').length;
    expect(moving()).toBeGreaterThan(5);
    think(w, a, (c) => {
      for (const e of c.contacts) if (e.visible) addTarget(e);
      expect(releaseLine(c)).toBeGreaterThan(0);
    });
    foe.destroyed = true;
    run(w, 1);
    const orders = squads.map((sq) => sq.order);
    march();
    expect(squads.every((sq, i) => sq.order === orders[i])).toBe(true);
    run(w, 3);
    march();
    expect(moving()).toBeGreaterThan(5);
  });

  it('lineBattle does it all in one call: forms, advances, fights and dresses the line, then says it is done', () => {
    const { w, a, squads } = scene();
    const foes = ['jp_sohei', 'jp_sohei', 'jp_yari_ashigaru', 'jp_bushi_archer'].map((t, i) => {
      const sq = w.spawnSquad(1, t, { x: 220 + i * 14, z: 240 }, Math.PI);
      sq.stance = 'standGround';
      return sq;
    });
    run(w, 1);
    const labels = new Set<string>();
    let spent = 0;
    let over = -1;
    for (let t = 0; t < 200 && over < 0; t++) {
      const busy = think(w, a, (c) => lineBattle(c, false));
      if (busy) {
        spent++;
        labels.add(a.label);
      } else if (foes.every((f) => f.destroyed)) over = t;
      run(w, 1);
    }
    expect(spent).toBeGreaterThan(10);
    expect(foes.every((f) => f.destroyed)).toBe(true);
    expect(over).toBeGreaterThan(0);
    for (const l of ['Forming the battle line', 'Advancing in line', 'Fighting the enemy line', 'Re-forming the line']) expect(labels.has(l)).toBe(true);
    // After the fight the army stands in a line again and the line is no longer busy.
    expect(think(w, a, (c) => deployBusy(c))).toBe(false);
    const lf = squads.filter((sq) => !sq.destroyed && (roleOf(sq) === 'melee' || roleOf(sq) === 'spear'));
    expect(lf.length).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it('lineBattle says no when there is no enemy force, or too few hand-to-hand squads for a front', () => {
    const { w, a } = scene();
    expect(think(w, a, (c) => lineBattle(c, false))).toBe(false);
    const small = scene(['en_man_at_arms', 'en_billman', 'en_longbowman', 'en_longbowman']);
    for (let i = 0; i < 3; i++) small.w.spawnSquad(1, 'jp_sohei', { x: 226 + i * 14, z: 250 }, Math.PI).stance = 'standGround';
    run(small.w, 1);
    expect(think(small.w, small.a, (c) => lineBattle(c, false))).toBe(false);
  });
});
