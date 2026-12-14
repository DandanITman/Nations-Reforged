// Shift queue for squad orders (docs/TECH.md section 32, play-test round 1; sim/units/queue.ts):
// queued moves, attack moves, attacks and structure attacks run one after another; any plain order
// clears the queue.

import { describe, expect, it } from 'vitest';
import { combatStateOf } from '../../src/sim/combat/state';
import { killSoldier } from '../../src/sim/combat/damage';
import { worldHash, hashDiff } from '../../src/save/hash';
import type { Command, Squad } from '../../src/sim/types';
import { orderMove } from '../../src/sim/units/orders';
import { QUEUE_MAX, planQueuedMove } from '../../src/sim/units/queue';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const mk = (seed = 1): World => new World(flatMap(200), { players: PLAYERS, seed });

function move(world: World, squads: Squad[], x: number, z: number, queue = false): void {
  const cmd: Extract<Command, { kind: 'move' }> = { kind: 'move', squadIds: squads.map((s) => s.id), target: { x, z }, facing: null, frontage: null };
  if (queue) cmd.queue = true;
  world.issue(cmd);
}

function run(world: World, seconds: number, until?: () => boolean): void {
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    if (until?.()) return;
  }
}

const near = (sq: Squad, x: number, z: number, r = 3): boolean => Math.hypot(sq.anchor.x - x, sq.anchor.z - z) < r;

function wipe(world: World, sq: Squad): void {
  const cs = combatStateOf(world);
  for (const so of sq.soldiers) if (so.alive) killSoldier(world, cs, so, sq, null, 'melee', sq.anchor.x, sq.anchor.z, 0.2);
}

describe('order queue', () => {
  it('runs a Shift move after the current move, then holds at the end', () => {
    const world = mk();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    move(world, [sq], 50, 90);
    move(world, [sq], 100, 90, true);
    world.step();
    expect(sq.order.kind).toBe('move');
    expect(sq.queue).toHaveLength(1);
    let passedA = false;
    run(world, 60, () => {
      if (near(sq, 50, 90, 4)) passedA = true;
      return sq.order.kind === 'hold' && sq.queue.length === 0 && near(sq, 100, 90);
    });
    expect(passedA).toBe(true);
    expect(near(sq, 100, 90)).toBe(true);
    expect(sq.order.kind).toBe('hold');
    expect(sq.queue).toHaveLength(0);
  });

  it('a plain order clears the queue; a Shift move on an idle squad starts at once', () => {
    const world = mk();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    move(world, [sq], 100, 100, true);
    world.step();
    expect(sq.order.kind).toBe('move');
    expect(sq.queue).toHaveLength(0);
    move(world, [sq], 120, 120, true);
    move(world, [sq], 140, 120, true);
    world.step();
    expect(sq.queue).toHaveLength(2);
    move(world, [sq], 60, 60);
    world.step();
    expect(sq.queue).toHaveLength(0);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 120, z: 60 }, facing: null, frontage: null, queue: true });
    world.issue({ kind: 'stop', squadIds: [sq.id] });
    world.step();
    expect(sq.queue).toHaveLength(0);
  });

  it(`keeps at most ${QUEUE_MAX} queued orders`, () => {
    const world = mk();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    move(world, [sq], 150, 150);
    for (let i = 0; i < QUEUE_MAX + 4; i++) move(world, [sq], 40 + i * 8, 140, true);
    world.step();
    expect(sq.queue).toHaveLength(QUEUE_MAX);
  });

  it('a queued attack runs after the move; a dead target is skipped', () => {
    const world = mk();
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
    const a = world.spawnSquad(1, 'en_billman', { x: 150, z: 150 }, Math.PI);
    const b = world.spawnSquad(1, 'en_billman', { x: 160, z: 60 }, Math.PI);
    a.stance = 'holdFire';
    b.stance = 'holdFire';
    move(world, [own], 40, 80);
    world.issue({ kind: 'attack', squadIds: [own.id], target: a.id, queue: true });
    world.issue({ kind: 'attack', squadIds: [own.id], target: b.id, queue: true });
    world.step();
    expect(own.order.kind).toBe('move');
    expect(own.queue.map((e) => e.kind)).toEqual(['attack', 'attack']);
    wipe(world, a);
    run(world, 30, () => own.order.kind === 'attack');
    expect(own.order).toMatchObject({ kind: 'attack', target: b.id });
    expect(own.queue).toHaveLength(0);
  });

  it('refreshes manualAt on each start, so an army keeps off while a queue runs', () => {
    const world = mk();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
    move(world, [sq], 40, 70);
    move(world, [sq], 90, 70, true);
    world.step();
    const first = sq.manualAt;
    run(world, 40, () => sq.queue.length === 0);
    expect(sq.queue).toHaveLength(0);
    expect(sq.manualAt).toBeGreaterThan(first);
  });

  it('an order from the army brain (or the bell) clears the queue', () => {
    const world = mk();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
    move(world, [sq], 40, 70);
    move(world, [sq], 90, 70, true);
    world.step();
    expect(sq.queue).toHaveLength(1);
    // armies/drive.ts and fieldworks/bell.ts order squads through orderMove.
    orderMove(world.map.nav, [sq], { kind: 'move', squadIds: [sq.id], target: { x: 60, z: 60 }, facing: null, frontage: null });
    expect(sq.queue).toHaveLength(0);
  });

  it('a group Shift move plans each slot from the end of each chain', () => {
    const world = mk();
    const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
    const b = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 40 }, 0);
    // a heads far east, b stays: the queued line through (100, 120) sorts a to the right.
    move(world, [a], 160, 100);
    world.step();
    const slots = planQueuedMove(world, [a, b], { x: 100, z: 120 }, null, null);
    move(world, [a, b], 100, 120, true);
    world.step();
    expect(a.queue).toHaveLength(1);
    expect(b.queue).toHaveLength(0);
    const ea = a.queue[0]!;
    const sa = slots.find((s) => s.squadId === a.id)!;
    expect(ea.kind).toBe('move');
    if (ea.kind === 'move') {
      expect(ea.x).toBeCloseTo(sa.target.x, 5);
      expect(ea.z).toBeCloseTo(sa.target.z, 5);
    }
    // b was idle: it started at once, from its anchor.
    expect(b.order.kind).toBe('move');
  });

  it('a queued attack move leg sweeps', () => {
    const world = mk();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
    move(world, [sq], 40, 60);
    world.issue({ kind: 'attackMove', squadIds: [sq.id], target: { x: 120, z: 60 }, facing: null, frontage: null, queue: true });
    world.step();
    expect(sq.queue[0]).toMatchObject({ kind: 'move', sweep: true });
    run(world, 30, () => sq.queue.length === 0);
    expect(sq.order.kind).toBe('move');
    if (sq.order.kind === 'move') expect(sq.order.sweep).toBeDefined();
  });

  it('a retreating squad drops its queue', () => {
    const world = mk();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
    move(world, [sq], 40, 70);
    move(world, [sq], 90, 70, true);
    world.step();
    sq.retreating = true;
    world.step();
    expect(sq.queue).toHaveLength(0);
  });

  it('is deterministic: two worlds with the same commands hash alike', () => {
    const play = (): World => {
      const world = mk(7);
      const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 40 }, 0);
      const b = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 40 }, 0);
      move(world, [a, b], 60, 90);
      move(world, [a, b], 120, 120, true);
      move(world, [a, b], 140, 60, true);
      run(world, 20);
      return world;
    };
    expect(hashDiff(worldHash(play()), worldHash(play()))).toEqual([]);
  });
});
