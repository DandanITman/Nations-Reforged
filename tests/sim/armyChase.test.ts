// The let-go rule (armies/chase.ts): an enemy the army cannot catch is let go, and an army with nobody left to order chases nobody.

import { describe, expect, it } from 'vitest';
import { ctx, fillCtx } from '../../src/sim/armies/ctx';
import { hunts, letGo, noteChases } from '../../src/sim/armies/chase';
import { armiesOf, startTick } from '../../src/sim/armies/state';
import type { Army, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, run } from './combatHelpers';

function scene(): { w: World; a: Army; wagon: Squad; foot: Squad; foe: Squad } {
  const w = flatWorld(9, 400);
  w.vision.revealAll = true;
  const wagon = w.spawnSquad(0, 'jp_supply', { x: 200, z: 60 }, 0);
  const foot = w.spawnSquad(0, 'jp_samurai', { x: 200, z: 74 }, 0);
  const foe = w.spawnSquad(1, 'en_knight', { x: 200, z: 150 }, 0);
  w.issue({ kind: 'createArmy', player: 0, squadIds: [wagon.id, foot.id] });
  w.step();
  const a = w.armies.at(-1)!;
  w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 200, z: 160, r: 55 } });
  w.step();
  return { w, a, wagon, foot, foe };
}

describe('an army that chases', () => {
  it('goes on when it is only a supply wagon on the run, with a chase on its list', () => {
    const { w, a, wagon, foot, foe } = scene();
    w.issue({ kind: 'armyRemove', player: 0, squadIds: [foot.id] });
    run(w, 1);
    expect(a.squads).toEqual([wagon.id]);
    const st = armiesOf(w);
    const b = st.brains.get(a.id)!;
    const think = (hunt: boolean): void => {
      startTick(w, st);
      expect(fillCtx(w, st, a, b)).toBe(true);
      if (hunt) hunts(ctx.contacts.find((e) => e.id === foe.id)!);
      noteChases(ctx);
    };
    think(true);
    // The enemy is on the list; the wagon runs, so the brain has no squad left to order.
    wagon.retreating = true;
    expect(() => think(false)).not.toThrow();
    expect(ctx.squads).toHaveLength(0);
  });

  it('lets riders go who ride away from it, and does not follow them over the map', () => {
    const { w, a, foot, foe } = scene();
    const b = armiesOf(w).brains.get(a.id)!;
    let gone = false;
    let far = 0;
    run(w, 90, () => {
      const d = Math.hypot(foe.anchor.x - foot.anchor.x, foe.anchor.z - foot.anchor.z);
      if (w.tick % 20 === 0 && d < 45) w.issue({ kind: 'move', squadIds: [foe.id], target: { x: 200, z: Math.min(385, foe.anchor.z + 50) }, facing: null, frontage: null });
      startTick(w, armiesOf(w));
      if (fillCtx(w, armiesOf(w), a, b)) {
        const e = ctx.contacts.find((q) => q.id === foe.id);
        gone ||= e !== undefined && letGo(e);
      }
      far = Math.max(far, foot.anchor.z);
      return false;
    });
    expect(gone).toBe(true);
    expect(far).toBeLessThan(260);
  });

  it('lets riders go and reaches its goal in a battle line, also with other armies on the map', () => {
    const w = flatWorld(9, 900);
    w.vision.revealAll = true;
    const own = ['jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_yari_ashigaru'].map((t, i) => w.spawnSquad(0, t, { x: 180 + i * 14, z: 100 }, 0));
    const foes = [0, 1, 2].map((i) => w.spawnSquad(1, 'en_knight', { x: 185 + i * 16, z: 190 }, Math.PI));
    const others = [820, 850].map((x) => w.spawnSquad(0, 'jp_samurai', { x, z: 40 }, 0));
    for (const squads of [own, [others[0]!], [others[1]!]]) w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map((q) => q.id) });
    w.step();
    const a = w.armies.find((q) => q.squads.includes(own[0]!.id))!;
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 200, z: 420, r: 40 } });
    let there = false;
    run(w, 150, () => {
      if (w.tick % 20 === 0) {
        for (const f of foes) {
          const d = Math.min(...own.map((q) => Math.hypot(q.anchor.x - f.anchor.x, q.anchor.z - f.anchor.z)));
          if (d < 60 && f.order.kind !== 'move') w.issue({ kind: 'move', squadIds: [f.id], target: { x: Math.min(880, f.anchor.x + 45), z: f.anchor.z + 12 }, facing: null, frontage: null });
        }
      }
      there = own.every((q) => Math.hypot(q.anchor.x - 200, q.anchor.z - 420) < 60);
      return there;
    });
    // The chase list was one for all armies: the next army to think wiped it, and this one followed the riders to the map's edge.
    expect(there).toBe(true);
  });

  /** Archers who shoot from inside their range, run 30 m when somebody comes within 24 m, and come back. */
  const snipe = (w: World, foe: Squad, own: Squad[]): void => {
    if (w.tick % 20 !== 0 || foe.destroyed) return;
    const near = own.filter((q) => !q.destroyed).sort((p, q) => gap(p, foe) - gap(q, foe) || p.id - q.id)[0];
    if (near === undefined || (foe.order.kind === 'move' && gap(near, foe) < 60)) return;
    const d = gap(near, foe);
    const target = { x: foe.anchor.x + ((foe.anchor.x - near.anchor.x) / d) * 30, z: foe.anchor.z + ((foe.anchor.z - near.anchor.z) / d) * 30 };
    if (d < 24) w.issue({ kind: 'move', squadIds: [foe.id], target, facing: null, frontage: null });
    else w.issue({ kind: 'attack', squadIds: [foe.id], target: near.id });
  };
  const gap = (p: Squad, q: Squad): number => Math.hypot(p.anchor.x - q.anchor.x, p.anchor.z - q.anchor.z);
  const stand = (types: string[], order: 'holdArea' | 'attackRegion' = 'holdArea'): { w: World; own: Squad[]; foe: Squad } => {
    const w = flatWorld(9, 700);
    w.vision.revealAll = true;
    const own = types.map((t, i) => w.spawnSquad(0, t, { x: 180 + i * 14, z: 200 }, 0));
    const foe = w.spawnSquad(1, 'en_longbowman', { x: 200, z: 262 }, Math.PI);
    w.issue({ kind: 'createArmy', player: 0, squadIds: own.map((q) => q.id) });
    w.step();
    w.issue({ kind: 'armyOrder', player: 0, army: w.armies.at(-1)!.id, order: order === 'holdArea' ? { kind: order, x: 200, z: 200, r: 40 } : { kind: order, x: 200, z: 420, r: 40 } });
    return { w, own, foe };
  };
  const men = (l: Squad[]): number => l.reduce((n, q) => n + q.soldiers.filter((s) => s.alive).length, 0);

  it('archers who shoot at a standing army are shot at by its own archers, and lose', () => {
    const { w, own, foe } = stand(['jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer']);
    const before = men(own);
    run(w, 150, () => (snipe(w, foe, own), false));
    expect(men([foe])).toBe(0);
    expect(men(own)).toBeGreaterThan(before * 0.7);
  });

  it('with no archers of its own, its riders run them down', () => {
    const { w, own, foe } = stand(['jp_yari_ashigaru', 'jp_samurai', 'jp_mounted_samurai', 'jp_mounted_samurai']);
    const before = men(own);
    run(w, 150, () => (snipe(w, foe, own), false));
    expect(men([foe])).toBe(0);
    expect(men(own)).toBeGreaterThan(before * 0.6);
  });

  it('with neither, an army on its way to attack goes on to its goal', () => {
    const { w, own, foe } = stand(['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai'], 'attackRegion');
    let best = Infinity;
    run(w, 200, () => {
      snipe(w, foe, own);
      const live = own.filter((q) => !q.destroyed);
      best = Math.min(best, live.reduce((n, q) => n + Math.abs(420 - q.anchor.z), 0) / Math.max(1, live.length));
      return false;
    });
    expect(best).toBeLessThan(45);
  });

  it('an army of archers only goes on under every order while all of them shoot back', () => {
    const orders = [
      { kind: 'holdArea', x: 200, z: 200, r: 40 },
      { kind: 'defendRegion', region: 0 },
      { kind: 'attackRegion', x: 200, z: 420, r: 40 },
      { kind: 'patrol', points: [{ x: 200, z: 200 }, { x: 260, z: 200 }] },
      { kind: 'none' },
    ] as const;
    for (const order of orders) {
      const { w, own, foe } = stand(['jp_bushi_archer', 'jp_bushi_archer']);
      w.issue({ kind: 'armyOrder', player: 0, army: w.armies.at(-1)!.id, order: order as never });
      expect(() => run(w, 60, () => (snipe(w, foe, own), false)), order.kind).not.toThrow();
      for (const q of own) expect(Number.isFinite(q.anchor.x + q.anchor.z), order.kind).toBe(true);
    }
  });
});
