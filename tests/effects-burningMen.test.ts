// Fire arrows and burning men on screen (play-test round 10, render/effects/BurningMen.ts): a flaming
// arrow in flight leaves flames, a plain one none; a burning man shows flames and smoke near the view,
// none far away or once he is out; strategic zoom emits nothing.

import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { BurningMen } from '../src/render/effects/BurningMen';
import { ignite } from '../src/sim/combat/burning';
import type { Projectile } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

const world = (): World => new World(flatMap(240), { players: PLAYERS, seed: 3 });

function arrow(fire: boolean): Projectile {
  return { id: 1, kind: 'arrow', owner: 1, shooter: -1, building: 5, fire, x: 50, y: 8, z: 50, px: 49, py: 8.1, pz: 49, vx: 20, vy: -2, vz: 20 };
}

describe('BurningMen', () => {
  it('a flaming arrow trails flames; a plain one none', () => {
    const w = world();
    const fx = new BurningMen(w, new Rng(1));
    for (let i = 0; i < 10; i++) fx.update(1 / 60, 1, 50, 50, true, [arrow(false)], null);
    expect(fx.glow.count).toBe(0);
    for (let i = 0; i < 10; i++) fx.update(1 / 60, 1, 50, 50, true, [arrow(true)], null);
    expect(fx.glow.count).toBeGreaterThan(0);
  });

  it('the fog mask hides a flaming arrow', () => {
    const w = world();
    const fx = new BurningMen(w, new Rng(1));
    const mask = new Uint8Array([0]);
    for (let i = 0; i < 10; i++) fx.update(1 / 60, 1, 50, 50, true, [arrow(true)], mask);
    expect(fx.glow.count).toBe(0);
  });

  it('a burning man near the view shows flames and smoke; far away, out or in strategic zoom, none', () => {
    const w = world();
    const sq = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    expect(ignite(w, sq.soldiers[0]!, sq)).toBe(true);
    const far = new BurningMen(w, new Rng(2));
    for (let i = 0; i < 30; i++) far.update(1 / 30, 1, 400, 400, true, [], null);
    expect(far.shown).toBe(0);
    expect(far.glow.count + far.smoke.count).toBe(0);
    const zoomed = new BurningMen(w, new Rng(2));
    for (let i = 0; i < 30; i++) zoomed.update(1 / 30, 1, 60, 60, false, [], null);
    expect(zoomed.glow.count + zoomed.smoke.count).toBe(0);
    const near = new BurningMen(w, new Rng(2));
    for (let i = 0; i < 30; i++) near.update(1 / 30, 1, 60, 60, true, [], null);
    expect(near.shown).toBe(1);
    expect(near.glow.count).toBeGreaterThan(0);
    expect(near.smoke.count).toBeGreaterThan(0);
    sq.soldiers[0]!.alive = false;
    near.update(1 / 30, 1, 60, 60, true, [], null);
    expect(near.shown).toBe(0);
  });
});
