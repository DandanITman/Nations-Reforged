// Play-test round 10: on the march of Conquer City and Siege the squads that are hit (or have an enemy at
// their side) stop and fight back, on a short leash from the route (orders/common.ts addThreats and
// fightBack, engage.ts setReach), instead of walking on while the enemy cuts them down; the rest wait,
// the engines walk on; once it is quiet the march goes on. Enemies off the route that leave the army
// alone are not chased.

import { describe, expect, it } from 'vitest';
import { SELF_LEASH } from '../../src/sim/armies/orders/common';
import { armiesOf } from '../../src/sim/armies/state';
import type { Army, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addCity, flat, makeWorld } from './fortsHelpers';

function run(w: World, seconds: number, each?: () => boolean | void): boolean {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    if (each?.() === true) return true;
  }
  return false;
}

function army(w: World, types: string[], x: number, z: number): { a: Army; s: Squad[] } {
  const s = types.map((t, i) => w.spawnSquad(0, t, { x: x + Math.floor(i / 4) * 14, z: z + ((i % 4) - 1.5) * 14 }, Math.PI / 2));
  w.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
  w.step();
  return { a: w.armies[w.armies.length - 1]!, s };
}

const brain = (w: World, a: Army) => armiesOf(w).brains.get(a.id)!;

/** General, three spears, a sword squad, two archer squads and a stone engine. */
const ARMY = ['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer', 'jp_ishihajiki'];

/** An open enemy city 400 m east of the army's start (z = 300); the owner sees everything. */
function scene(seed = 3): { w: World; city: City } {
  const w = makeWorld(flat(700), seed);
  w.vision.revealAll = true;
  addCity(w, 1, 640, 640);
  addCity(w, 0, 40, 40);
  const city = addCity(w, 1, 520, 300, 0, false);
  return { w, city };
}

const attacking = (q: Squad, foes: readonly Squad[]): boolean => q.order.kind === 'attack' && foes.some((e) => e.id === (q.order as { target: number }).target);

describe('self-defence on the march', () => {
  for (const kind of ['conquer', 'siege'] as const) {
    it(`${kind}: squads hit on the way fight back, the far ones do not chase, then the march goes on`, () => {
      const { w, city } = scene();
      const { a, s } = army(w, ARMY, 80, 300);
      w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind, city: city.id } });
      // Well on the way.
      expect(run(w, 120, () => brain(w, a).phase === 'approach' && s[1]!.anchor.x > 170)).toBe(true);
      // An enemy squad falls on the flank of the column, 20 m off it. (Play-test round 16b, armybrain: a force
      // of 30 percent of the army's strength or more turns the whole army, field.ts meetThreat; two billman
      // squads were that against this army. A weaker one is still answered on the short leash, as here.)
      const foot = s.filter((q) => q.type.gun === null && q.type.special === null);
      const target = foot.reduce((m, q) => (q.anchor.z > m.anchor.z ? q : m));
      const foes = [w.spawnSquad(1, 'en_billman', { x: target.anchor.x + 6, z: target.anchor.z + 22 }, Math.PI)];
      w.issue({ kind: 'attack', squadIds: foes.map((q) => q.id), target: target.id });
      const startX = Math.max(...foot.map((q) => q.anchor.x));
      let fought = false;
      let farSent = 0;
      let sent = 0;
      let maxOff = 0;
      const was = new Set<number>();
      run(w, 90, () => {
        if (a.label.startsWith('Fighting near')) fought = true;
        for (const q of foot) {
          maxOff = Math.max(maxOff, Math.abs(q.anchor.z - 300));
          if (!attacking(q, foes)) {
            was.delete(q.id);
            continue;
          }
          if (was.has(q.id)) continue;
          was.add(q.id);
          // When sent at a foe the squad stood within the leash of it (slack for a think's walking).
          sent++;
          const e = foes.find((f) => f.id === (q.order as { target: number }).target)!;
          if (Math.hypot(e.anchor.x - q.anchor.x, e.anchor.z - q.anchor.z) > SELF_LEASH + 8) farSent++;
        }
        return foes.every((q) => q.destroyed);
      });
      expect(fought).toBe(true);
      expect(foes.every((q) => q.destroyed)).toBe(true);
      expect(sent).toBeGreaterThan(0);
      expect(farSent).toBe(0);
      // Nobody ran far off the route.
      expect(maxOff).toBeLessThan(90);
      // While they fought the army did not walk on to the city.
      expect(Math.max(...foot.filter((q) => !q.destroyed).map((q) => q.anchor.x))).toBeLessThan(startX + 60);
      // Then the march goes on.
      const before = brain(w, a).phase;
      expect(before === 'approach' || before === 'stage' || before === 'ring' || before === 'assault').toBe(true);
      expect(run(w, 200, () => brain(w, a).phase !== 'approach')).toBe(true);
    });
  }

  it('an enemy squad off the route that leaves the army alone is not chased', () => {
    const { w, city } = scene(4);
    const { a, s } = army(w, ARMY, 80, 300);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    expect(run(w, 120, () => brain(w, a).phase === 'approach' && s[1]!.anchor.x > 150)).toBe(true);
    // Standing 70 m off the route, on hold.
    const idle = w.spawnSquad(1, 'en_billman', { x: s[1]!.anchor.x + 60, z: 370 }, Math.PI);
    w.issue({ kind: 'setStance', squadIds: [idle.id], stance: 'standGround' });
    let chased = false;
    run(w, 60, () => {
      for (const q of s) if (attacking(q, [idle])) chased = true;
    });
    expect(chased).toBe(false);
  });

  it('enemy archers shooting at the column from beyond the old 35 m reach are answered, not walked past', () => {
    const { w, city } = scene(5);
    const { a, s } = army(w, ARMY, 80, 300);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    expect(run(w, 120, () => brain(w, a).phase === 'approach' && s[1]!.anchor.x > 170)).toBe(true);
    const foot = s.filter((q) => q.type.gun === null && q.type.special === null);
    const target = foot.reduce((m, q) => (q.anchor.z > m.anchor.z ? q : m));
    // Longbowmen (44 m) on the flank, ahead of the column, shooting at it.
    const bows = w.spawnSquad(1, 'en_longbowman', { x: target.anchor.x + 20, z: target.anchor.z + 40 }, Math.PI);
    w.issue({ kind: 'attack', squadIds: [bows.id], target: target.id });
    let answered = 0;
    let maxOff = 0;
    let firstAt = Infinity;
    const t0 = w.time;
    run(w, 90, () => {
      for (const q of foot) {
        if (attacking(q, [bows])) {
          if (answered === 0) firstAt = w.time - t0;
          answered++;
        }
        maxOff = Math.max(maxOff, Math.abs(q.anchor.z - 300));
      }
      return bows.destroyed;
    });
    // Answered within a few thinks (before round 10 the column walked on for some 20 s).
    expect(answered).toBeGreaterThan(0);
    expect(firstAt).toBeLessThan(8);
    expect(bows.destroyed).toBe(true);
    expect(maxOff).toBeLessThan(110);
  });
});
