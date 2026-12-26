// Squad avoidance (play-test round 13, units/avoid.ts): blocks keep out of each other instead of merging
// into one blob. Crossing squads give way, a block in the way is side-stepped, and squads sent to one
// point end side by side.

import { describe, expect, it } from 'vitest';
import type { Squad } from '../../src/sim/types';
import { boxGap } from '../../src/sim/units/avoid';
import { SIM_DT, World } from '../../src/sim/World';
import { flatWorld, run as runFor } from './combatHelpers';
import { flatMap, PLAYERS } from './helpers';

/** Centre of the squad's soldiers. */
function centre(sq: Squad): { x: number; z: number } {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    x += so.pos.x;
    z += so.pos.z;
    n++;
  }
  return { x: x / n, z: z / n };
}

/** Box round the squad's soldiers along its facing: centre, cos, sin, half width and depth. */
function box(sq: Squad): [number, number, number, number, number, number] {
  const c = Math.cos(sq.facing);
  const s = Math.sin(sq.facing);
  const m = centre(sq);
  let w = 0;
  let d = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    const dx = so.pos.x - m.x;
    const dz = so.pos.z - m.z;
    w = Math.max(w, Math.abs(dx * c - dz * s));
    d = Math.max(d, Math.abs(dx * s + dz * c));
  }
  return [m.x, m.z, c, s, w, d];
}

/** Overlap of two squads' soldier boxes (m, 0 when apart). */
function overlap(a: Squad, b: Squad): number {
  const g = boxGap(...box(a), ...box(b));
  return Math.max(0, -g);
}

function run(world: World, ticks: number, each?: () => void): void {
  for (let t = 0; t < ticks; t++) {
    world.step(SIM_DT);
    each?.();
  }
}

describe('squad avoidance', () => {
  it('keeps adjacent files moving forward as their lanes converge', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 1 });
    const offsets = [-12, -4, 4, 12];
    const squads = offsets.map((dx) => world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150 + dx, z: 90 }, 0));
    run(world, 20);
    for (const [i, sq] of squads.entries()) {
      world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 150 + offsets[i]! / 2, z: 210 }, facing: 0, frontage: null });
    }
    const sideways = squads.map(() => 0);
    run(world, 600, () => {
      for (const [i, sq] of squads.entries()) sideways[i]! += Math.abs(sq.anchor.x - sq.prevAnchor.x);
    });
    for (const [i, sq] of squads.entries()) {
      expect(sq.anchor.z).toBeGreaterThan(170);
      // A lane correction is fine. Repeatedly overtaking and following the
      // same neighbour used to waste over ten metres of sideways travel.
      expect(sideways[i]! - Math.abs(sq.anchor.x - 150 - offsets[i]!)).toBeLessThan(2);
    }
  });

  it('keeps the second line committed to its flank as the front squads engage', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 1 });
    const foe = world.spawnSquad(1, 'en_billman', { x: 150, z: 150 }, Math.PI);
    foe.stance = 'standGround';
    const lines = [100, 88].flatMap((z) => [140, 150, 160].map((x) => world.spawnSquad(0, 'jp_yari_ashigaru', { x, z }, 0)));
    run(world, 20);
    for (const sq of lines) world.issue({ kind: 'attack', squadIds: [sq.id], target: foe.id });
    const centre = lines[4]!;
    let backwards = 0;
    let firstContact = false;
    run(world, 540, () => {
      if (centre.engaged) firstContact = true;
      if (!firstContact) backwards += Math.max(0, centre.prevAnchor.z - centre.anchor.z);
    });
    expect(centre.anchor.z).toBeGreaterThan(140);
    expect(backwards).toBeLessThan(1);
  });

  it('two squads crossing paths do not run through each other', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 1 });
    const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 90, z: 150 }, Math.PI / 2);
    const b = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150, z: 90 }, 0);
    run(world, 20);
    world.issue({ kind: 'move', squadIds: [a.id], target: { x: 210, z: 150 }, facing: null, frontage: null });
    world.issue({ kind: 'move', squadIds: [b.id], target: { x: 150, z: 210 }, facing: null, frontage: null });
    let minAnchor = Infinity;
    let worst = 0;
    run(world, 1200, () => {
      minAnchor = Math.min(minAnchor, Math.hypot(a.anchor.x - b.anchor.x, a.anchor.z - b.anchor.z));
      worst = Math.max(worst, overlap(a, b));
    });
    // Without avoidance both reach the crossing at the same moment (anchors meet, men mingle).
    expect(minAnchor).toBeGreaterThan(5);
    expect(worst).toBeLessThan(0.3);
    // Both still get where they were sent.
    expect(Math.hypot(a.anchor.x - 210, a.anchor.z - 150)).toBeLessThan(0.5);
    expect(Math.hypot(b.anchor.x - 150, b.anchor.z - 210)).toBeLessThan(0.5);
  });

  it('a squad side-steps a friendly block standing in its way', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 2 });
    const wall = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150, z: 150 }, 0);
    const walker = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150, z: 90 }, 0);
    run(world, 20);
    world.issue({ kind: 'move', squadIds: [walker.id], target: { x: 150, z: 220 }, facing: null, frontage: null });
    let worst = 0;
    run(world, 1000, () => {
      worst = Math.max(worst, overlap(wall, walker));
    });
    // Walking straight through, the two boxes overlap by more than a meter.
    expect(worst).toBeLessThan(0.3);
    expect(Math.hypot(walker.anchor.x - 150, walker.anchor.z - 220)).toBeLessThan(0.5);
    // The block standing there did not have to move.
    expect(Math.hypot(wall.anchor.x - 150, wall.anchor.z - 150)).toBeLessThan(0.5);
  });

  it('squads sent one by one to the same point end side by side, not stacked', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const squads: Squad[] = [];
    for (let i = 0; i < 4; i++) squads.push(world.spawnSquad(0, 'jp_yari_ashigaru', { x: 80 + i * 14, z: 80 }, 0));
    run(world, 20);
    // Each squad gets its own order to the very same point (as an army brain or a player clicking each).
    for (const sq of squads) world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 150, z: 170 }, facing: 0, frontage: null });
    run(world, 2400);
    for (let i = 0; i < squads.length; i++) {
      expect(squads[i]!.moving).toBe(false);
      for (let j = i + 1; j < squads.length; j++) {
        const a = squads[i]!.anchor;
        const b = squads[j]!.anchor;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3);
        expect(overlap(squads[i]!, squads[j]!)).toBeLessThan(0.75);
      }
      // Still near the point they were sent to.
      expect(Math.hypot(squads[i]!.anchor.x - 150, squads[i]!.anchor.z - 170)).toBeLessThan(30);
    }
  });

  it('guns and ladder crews sent to one spot wait side by side; one that has a target stays put (round 18)', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const crews = ['en_ladder_crew', 'en_ladder_crew', 'en_ballista'].map((t, i) => world.spawnSquad(0, t, { x: 120 + i * 25, z: 120 }, 0));
    for (const sq of crews) world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 150, z: 150 }, facing: 0, frontage: null });
    run(world, 2400);
    const gap = (a: Squad, b: Squad): number => Math.hypot(a.anchor.x - b.anchor.x, a.anchor.z - b.anchor.z);
    for (const a of crews) {
      expect(a.order.kind).toBe('hold');
      expect(Math.hypot(a.anchor.x - 150, a.anchor.z - 150)).toBeLessThan(15);
      for (const b of crews) if (a !== b) expect(gap(a, b)).toBeGreaterThanOrEqual(2.9);
    }
    // Two pieces that already shoot from one place do not pack up for it.
    const foe = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 60, z: 110 }, Math.PI);
    foe.stance = 'holdFire';
    const guns = [0, 1].map((i) => world.spawnSquad(0, 'en_ballista', { x: 60 + i, z: 60 }, 0));
    for (const g of guns) world.issue({ kind: 'attack', squadIds: [g.id], target: foe.id });
    const at = guns.map((g) => ({ ...g.anchor }));
    run(world, 100);
    guns.forEach((g, i) => expect(Math.hypot(g.anchor.x - at[i]!.x, g.anchor.z - at[i]!.z)).toBeLessThan(0.5));
  });

  it('archers standing on each other to shoot step apart and go on shooting (round 18)', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const foe = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 150, z: 185 }, Math.PI);
    foe.stance = 'holdFire';
    const bows = [0, 1].map((i) => world.spawnSquad(0, 'jp_yumi_archer', { x: 150 + i, z: 150 }, 0));
    for (const b of bows) world.issue({ kind: 'attack', squadIds: [b.id], target: foe.id });
    run(world, 200);
    expect(overlap(bows[0]!, bows[1]!)).toBeLessThan(0.75);
    expect(foe.soldiers.some((so) => !so.alive)).toBe(true);
  });

  it('a squad sent again to a taken goal keeps its place on the map', () => {
    // The free spot beside the goal is then the very spot it stands on: a way of no length (0 / 0) made its
    // position not a number, and the squad was gone for good.
    const world = new World(flatMap(300), { players: PLAYERS, seed: 4 });
    const goal = { x: 150, z: 150 };
    world.spawnSquad(0, 'jp_yumi_archer', goal, 0);
    const sq = world.spawnSquad(0, 'jp_yumi_archer', { x: 150, z: 110 }, 0);
    const send = (): void => world.issue({ kind: 'move', squadIds: [sq.id], target: goal, facing: 0, frontage: null });
    send();
    run(world, 600);
    const at = { ...sq.anchor };
    // Others stand close by, so it looks for a way round them.
    for (const side of [-1, 1]) world.spawnSquad(0, 'jp_yumi_archer', { x: at.x + side * 13, z: at.z }, 0);
    run(world, 20);
    send();
    run(world, 100);
    expect(Math.hypot(sq.anchor.x - at.x, sq.anchor.z - at.z)).toBeLessThan(20);
  });

  it('a group move to one point ends with no squads stacked', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 4 });
    const squads: Squad[] = [];
    for (let i = 0; i < 6; i++) squads.push(world.spawnSquad(0, i < 3 ? 'jp_yari_ashigaru' : 'jp_bushi_archer', { x: 70 + (i % 3) * 14, z: 70 + Math.floor(i / 3) * 10 }, 0));
    run(world, 20);
    world.issue({ kind: 'move', squadIds: squads.map((s) => s.id), target: { x: 170, z: 190 }, facing: 0.4, frontage: null });
    run(world, 2400);
    for (let i = 0; i < squads.length; i++) {
      for (let j = i + 1; j < squads.length; j++) expect(overlap(squads[i]!, squads[j]!)).toBeLessThan(0.75);
    }
  });

  it('is deterministic: the same orders give the same anchors', () => {
    const play = (): number[] => {
      const world = new World(flatMap(300), { players: PLAYERS, seed: 9 });
      const squads: Squad[] = [];
      for (let i = 0; i < 5; i++) squads.push(world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60 + i * 20, z: 60 + (i % 2) * 30 }, 0));
      world.step(SIM_DT);
      for (let i = 0; i < squads.length; i++) {
        const t = i % 2 === 0 ? { x: 160, z: 160 } : { x: 200 - i * 10, z: 120 };
        world.issue({ kind: 'move', squadIds: [squads[i]!.id], target: t, facing: null, frontage: null });
      }
      run(world, 900);
      return squads.flatMap((s) => [s.anchor.x, s.anchor.z, s.facing]);
    };
    expect(play()).toEqual(play());
  });
});

it('a squad sent again to a spot a friend stands on is not lost when it has the free spot already (0 / 0)', () => {
  const lost: string[] = [];
  for (const type of ['jp_samurai', 'jp_yari_ashigaru', 'jp_bushi_archer']) {
    for (const from of [0, 1, 2, 3]) {
      const w = flatWorld(5, 300);
      const a = (from * Math.PI) / 2;
      const target = { x: 150, z: 150 };
      const block = [[0, 0], [14, 0], [-14, 0]].map(([x, z]) => w.spawnSquad(0, 'jp_yari_ashigaru', { x: 150 + x!, z: 150 + z! }, 0));
      const sq = w.spawnSquad(0, type, { x: 150 + 60 * Math.sin(a), z: 150 + 60 * Math.cos(a) }, 0);
      for (let k = 0; k < 4; k++) {
        w.issue({ kind: 'move', squadIds: [sq.id], target, facing: null, frontage: null });
        runFor(w, k === 0 ? 30 : 2);
      }
      if (![sq, ...block].every((s) => Number.isFinite(s.anchor.x + s.anchor.z + s.facing))) lost.push(`${type} ${from}`);
    }
  }
  expect(lost).toEqual([]);
});
