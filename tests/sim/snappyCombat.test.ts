// Play-test round 18, "the combat feels snappy": a hand order in a melee is obeyed at once, a man whose foe
// fell goes on to the next one, and an ability used by hand answers the click.

import { describe, expect, it } from 'vitest';
import { abilitiesOfSquad } from '../../src/sim/abilities';
import { releaseCombat } from '../../src/sim/combat';
import { FOLLOW_MAX, SHORT_REACH_DELAY } from '../../src/sim/combat/constants';
import { combatStateOf } from '../../src/sim/combat/state';
import type { Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';

const noAuto = (w: World, ...sqs: Squad[]): void => {
  for (const sq of sqs) for (const s of abilitiesOfSquad(w, sq).slots) s.auto = false;
};

/** Two squads fighting for `settle` s. */
function melee(seed: number, type: string, settle = 6): { w: World; a: Squad; b: Squad } {
  const w = flatWorld(seed);
  const a = w.spawnSquad(0, type, { x: 110, z: 110 }, 0);
  const b = w.spawnSquad(1, 'en_billman', { x: 110, z: 122 }, Math.PI);
  noAuto(w, a, b);
  w.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
  for (let i = 0; i < 400 && !a.engaged; i++) w.step();
  run(w, settle);
  expect(a.engaged).toBe(true);
  return { w, a, b };
}

/** Seconds until the men of `a` have gone 5 m on average from where they stand. */
function away(w: World, a: Squad): number {
  const from = a.soldiers.map((s) => ({ s, x: s.pos.x, z: s.pos.z }));
  const t0 = w.time;
  while (w.time - t0 < 12) {
    w.step();
    const live = from.filter((f) => f.s.alive);
    if (live.reduce((n, f) => n + Math.hypot(f.s.pos.x - f.x, f.s.pos.z - f.z), 0) / live.length >= 5) break;
  }
  return w.time - t0;
}

describe('hand orders in a melee', () => {
  it('a move order breaks off in about 2 s, at the price of a parting blow', () => {
    for (const type of ['jp_samurai', 'jp_yari_ashigaru', 'ro_legionary']) {
      const { w, a, b } = melee(3, type);
      w.issue({ kind: 'move', squadIds: [a.id], target: { x: 110, z: 80 }, facing: null, frontage: null });
      const seq = w.events.lastSeq;
      const t = away(w, a);
      expect(t, type).toBeLessThan(2.4);
      let blows = 0;
      w.events.forEachSince(seq, (e) => {
        if (e.kind === 'swing' && b.soldiers.some((s) => s.id === e.attacker)) blows++;
      });
      expect(blows, type).toBeGreaterThan(0);
    }
  });

  it("an army's own release stays a slow walk out of the fight", () => {
    const speed = (dash: boolean): number => {
      const { w, a } = melee(3, 'jp_samurai');
      releaseCombat(w, [a], dash);
      a.order = { kind: 'move' } as Squad['order'];
      a.path = [{ x: 110, z: 80 }];
      return away(w, a);
    };
    expect(speed(false)).toBeGreaterThan(speed(true) + 0.7);
  });

  it('a new target is obeyed: the squad lets go of its foes and fights the ordered squad', () => {
    for (const type of ['jp_samurai', 'jp_yari_ashigaru', 'ro_legionary']) {
      const { w, a } = melee(5, type);
      const c = w.spawnSquad(1, 'en_billman', { x: 128, z: 112 }, -Math.PI / 2);
      noAuto(w, c);
      w.issue({ kind: 'setStance', squadIds: [c.id], stance: 'standGround' });
      w.step();
      w.issue({ kind: 'attack', squadIds: [a.id], target: c.id });
      w.step();
      // From the first tick nobody fights the old squad.
      for (const s of a.soldiers) if (s.alive && s.foe !== -1) expect(w.squadOfSoldier(s.foe)).toBe(c);
      const at = (): number => a.soldiers.filter((s) => s.alive && s.foe !== -1 && w.squadOfSoldier(s.foe) === c).length;
      const t0 = w.time;
      while (at() === 0 && w.time - t0 < 12) w.step();
      expect(w.time - t0, type).toBeLessThan(9);
    }
  });
});

describe('after a foe falls', () => {
  it('a man with the next foe in reach follows through (the shorter weapon still waits its reach delay)', () => {
    const { w, a, b } = melee(7, 'jp_samurai', 0);
    const cs = combatStateOf(w);
    let seen = 0;
    const foe = new Map(a.soldiers.map((s) => [s.id, s.foe]));
    for (let i = 0; i < 600 && a.engaged && b.soldiers.some((s) => s.alive); i++) {
      w.step();
      for (const s of a.soldiers) {
        const was = foe.get(s.id)!;
        if (s.alive && s.foe !== -1 && s.foe !== was && was !== -1 && w.soldier(was)?.alive === false) {
          seen++;
          expect(cs.swingT[s.id]!).toBeLessThanOrEqual(FOLLOW_MAX + SHORT_REACH_DELAY);
        }
        foe.set(s.id, s.foe);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('abilities answer the click', () => {
  const use = (type: string, ability: 'charge' | 'setSpears' | 'stampede', mode: 'use' | 'on' = 'use'): { w: World; a: Squad; b: Squad; log: ReturnType<typeof run> } => {
    const w = flatWorld(9);
    w.player(0).age = 5;
    const a = w.spawnSquad(0, type, { x: 110, z: 110 }, 0);
    const b = w.spawnSquad(1, 'en_billman', { x: 110, z: 136 }, Math.PI);
    noAuto(w, a, b);
    w.issue({ kind: 'setStance', squadIds: [b.id], stance: 'standGround' });
    w.step();
    if (mode === 'use') w.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
    run(w, 0.5);
    w.issue({ kind: 'ability', player: 0, squadIds: [a.id], ability, mode });
    return { w, a, b, log: run(w, 0.1) };
  };

  it('a cast by hand tells of itself on the same tick, once', () => {
    const used = ofKind(use('jp_sohei', 'charge').log, 'abilityUsed');
    expect(used).toHaveLength(1);
    expect(used[0]!.ability).toBe('charge');
    expect(ofKind(use('jp_yari_ashigaru', 'setSpears', 'on').log, 'abilityUsed')).toHaveLength(1);
    // A war move has its own event.
    const { log } = use('kh_elite', 'stampede');
    expect(ofKind(log, 'warMove')).toHaveLength(1);
    expect(ofKind(log, 'abilityUsed')).toHaveLength(0);
  });

  it('a stampede runs flat out from the start', () => {
    const { w, a, b } = use('kh_elite', 'stampede');
    run(w, 1.2);
    expect(Math.hypot(a.anchor.x - b.anchor.x, a.anchor.z - b.anchor.z)).toBeGreaterThan(12);
    expect(Math.max(...a.soldiers.map((s) => s.speed))).toBeGreaterThan(a.type.runSpeed * 1.4);
  });
});
