// The sandbox battle on the generated map (TECH 15): every unit type fights on real terrain.
// Checks invariants rather than outcomes: finite positions, nobody inside blocked ground,
// events in order, dead men never move.

import { describe, expect, it } from 'vitest';
import { setupSandbox, SANDBOX_PLAYERS } from '../../src/game/sandbox';
import { generateMap } from '../../src/sim/map/generate';
import type { SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';

describe('sandbox battle on the generated map', () => {
  it('runs a full battle with every unit type without breaking movement invariants', () => {
    const world = new World(generateMap(42), { players: SANDBOX_PLAYERS, seed: 42 });
    setupSandbox(world);
    const mine = world.squads.filter((s) => s.owner === 0);
    const theirs = world.squads.filter((s) => s.owner === 1);
    // Everyone attacks the enemy squad nearest to it.
    for (const sq of mine) {
      let best = theirs[0]!;
      for (const e of theirs) {
        if (Math.hypot(e.anchor.x - sq.anchor.x, e.anchor.z - sq.anchor.z) < Math.hypot(best.anchor.x - sq.anchor.x, best.anchor.z - sq.anchor.z)) best = e;
      }
      world.issue({ kind: 'attack', squadIds: [sq.id], target: best.id });
    }
    const nav = world.map.nav;
    const kinds = new Set<SimEvent['kind']>();
    const corpse = new Map<number, { x: number; z: number }>();
    let seq = 0;
    let lastSeq = 0;
    for (let t = 0; t < 20 * 150; t++) {
      world.step();
      seq = world.events.forEachSince(seq, (e) => {
        expect(e.seq).toBeGreaterThan(lastSeq);
        lastSeq = e.seq;
        kinds.add(e.kind);
      });
      if (t % 10 !== 0) continue;
      for (const sq of world.squads) {
        for (const so of sq.soldiers) {
          expect(Number.isFinite(so.pos.x) && Number.isFinite(so.pos.z) && Number.isFinite(so.facing)).toBe(true);
          if (so.alive) {
            if (!nav.isWalkable(so.pos.x, so.pos.z)) throw new Error(`soldier ${so.id} in a blocked cell at ${so.pos.x}, ${so.pos.z}`);
            continue;
          }
          const at = corpse.get(so.id);
          if (at === undefined) corpse.set(so.id, { x: so.pos.x, z: so.pos.z });
          else expect(so.pos).toEqual(at);
        }
        const g = sq.gun;
        if (g !== null) {
          expect(g.pos.x).toBeCloseTo(sq.anchor.x);
          expect(g.pos.z).toBeCloseTo(sq.anchor.z);
        }
      }
      for (const p of world.projectiles) expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
    }
    for (const k of ['shot', 'impact', 'swing', 'death', 'wound'] as const) expect(kinds.has(k)).toBe(true);
    expect(corpse.size).toBeGreaterThan(10);
  });
});
