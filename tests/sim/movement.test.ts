import { describe, expect, it } from 'vitest';
import { angleTo } from '../../src/core/math';
import { generateMap } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import type { Command, Squad } from '../../src/sim/types';
import { formationLayout, SPACING } from '../../src/sim/units/formation';
import { SIM_DT, World } from '../../src/sim/World';
import { angleGap, flatMap, PLAYERS, slotWorld } from './helpers';

let shared: MapData | null = null;
const map42 = (): MapData => (shared ??= generateMap(42));

/** Step until every listed squad stops moving, or the tick limit. Returns ticks used. */
function runUntilSettled(world: World, squads: Squad[], limit: number, onTick?: () => void): number {
  for (let t = 1; t <= limit; t++) {
    world.step(SIM_DT);
    onTick?.();
    if (squads.every((s) => !s.moving)) return t;
  }
  return limit + 1;
}

/** Fail if any living soldier stands in a blocked nav cell. */
function expectAllOnWalkable(world: World): void {
  for (const sq of world.squads) {
    for (const so of sq.soldiers) {
      if (!so.alive) continue;
      if (!world.map.nav.isWalkable(so.pos.x, so.pos.z)) {
        throw new Error(`soldier ${so.id} of squad ${sq.id} in blocked cell at ${so.pos.x}, ${so.pos.z}`);
      }
    }
  }
}

/** Largest distance of a soldier from its slot (snapped to walkable ground like the sim does). */
function maxSlotError(world: World, sq: Squad): number {
  const offsets = formationLayout(sq.soldiers.length, sq.files, sq.formation);
  let worst = 0;
  for (const so of sq.soldiers) {
    let p = slotWorld(sq, offsets, so.slot);
    if (!world.map.nav.isWalkable(p.x, p.z)) p = world.map.nav.nearestWalkable(p, 6) ?? p;
    worst = Math.max(worst, Math.hypot(so.pos.x - p.x, so.pos.z - p.z));
  }
  return worst;
}

describe('squad movement on the generated map', () => {
  it('reaches its target and faces the ordered facing within a bounded number of ticks', () => {
    const map = map42();
    const world = new World(map, { players: PLAYERS, seed: 1 });
    const home = map.starts[0]!;
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', home, 0);
    const target = map.nav.nearestWalkable({ x: home.x + 60, z: home.z - 50 })!;
    const facing = 1.2;
    world.issue({ kind: 'move', squadIds: [sq.id], target, facing, frontage: null });
    world.step(SIM_DT);
    expect(sq.order.kind).toBe('move');
    expect(sq.path.length).toBeGreaterThan(0);

    let maxSpeed = 0;
    const ticks = runUntilSettled(world, [sq], 2000, () => {
      expectAllOnWalkable(world);
      for (const so of sq.soldiers) maxSpeed = Math.max(maxSpeed, so.speed);
    });
    // 78 m at 3 m/s is about 26 s (520 ticks); allow for turning and settling.
    expect(ticks).toBeLessThan(800);
    expect(sq.moving).toBe(false);
    expect(sq.path).toHaveLength(0);
    expect(sq.order.kind).toBe('hold');
    expect(Math.hypot(sq.anchor.x - target.x, sq.anchor.z - target.z)).toBeLessThan(0.05);
    expect(angleGap(sq.facing, facing)).toBeLessThan(1e-6);
    expect(maxSlotError(world, sq)).toBeLessThan(0.45);
    for (const so of sq.soldiers) {
      expect(so.gait).toBe('idle');
      expect(angleGap(so.facing, facing)).toBeLessThan(0.05);
      expect(so.stride).toBeGreaterThan(60);
    }
    // Run pace with catch-up headroom.
    expect(maxSpeed).toBeLessThan(3.0 * 1.35 + 0.01);
  });

  it('crosses the river by a ford and never enters a blocked cell', () => {
    const map = map42();
    const world = new World(map, { players: PLAYERS, seed: 2 });
    const a = map.starts[0]!;
    const b = map.starts[1]!;
    const sq = world.spawnSquad(0, 'en_man_at_arms', a, angleTo(a, b));
    world.issue({ kind: 'move', squadIds: [sq.id], target: b, facing: null, frontage: null });
    let ran = false;
    const ticks = runUntilSettled(world, [sq], 6000, () => {
      expectAllOnWalkable(world);
      if (sq.soldiers.some((s) => s.gait === 'run')) ran = true;
    });
    expect(ticks).toBeLessThan(6000);
    expect(ran).toBe(true);
    expect(Math.hypot(sq.anchor.x - b.x, sq.anchor.z - b.z)).toBeLessThan(0.05);
    expect(maxSlotError(world, sq)).toBeLessThan(0.45);
  });
});

describe('commands', () => {
  const flatWorld = (): World => new World(flatMap(200), { players: PLAYERS, seed: 3 });

  it('keeps the outside files with the squad when their slots fall across a narrow ridge', () => {
    const world = new World(flatMap(240), { players: PLAYERS, seed: 3 });
    for (let z = 25; z < 95; z++) world.map.nav.setCell(50, z, 0);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 85, z: 100 }, 0);
    const target = { x: 98.5, z: 120 };
    world.issue({ kind: 'move', squadIds: [sq.id], target, facing: 0, frontage: null });
    let farthest = 0;
    const ticks = runUntilSettled(world, [sq], 700, () => {
      expectAllOnWalkable(world);
      for (const { pos } of sq.soldiers) farthest = Math.max(farthest, Math.hypot(pos.x - sq.anchor.x, pos.z - sq.anchor.z));
    });
    expect(farthest).toBeLessThan(8);
    expect(ticks).toBeLessThan(350);
    expect(sq.anchor).toEqual(target);
    expect(sq.soldiers.every((s) => s.pos.x < 100)).toBe(true);
  });

  it('ignores ids that do not exist', () => {
    const world = flatWorld();
    const sq = world.spawnSquad(0, 'jp_sohei', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'move', squadIds: [999], target: { x: 150, z: 150 }, facing: null, frontage: null });
    world.issue({ kind: 'stop', squadIds: [42] });
    world.issue({ kind: 'setFormation', squadIds: [7], formation: 'loose' });
    expect(() => world.step()).not.toThrow();
    expect(sq.order.kind).toBe('hold');
    expect(sq.formation).toBe('tight');
    // Mixed lists act on the squads that exist.
    world.issue({ kind: 'setFormation', squadIds: [999, sq.id, sq.id], formation: 'loose' });
    world.step();
    expect(sq.formation).toBe('loose');
  });

  it('ignores the walk/run toggle of an old record', () => {
    const world = flatWorld();
    world.recorder = [];
    const sq = world.spawnSquad(0, 'jp_sohei', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'setMoveMode', squadIds: [sq.id], mode: 'walk' } as unknown as Command);
    expect(() => world.step()).not.toThrow();
    expect(world.recorder).toHaveLength(0);
    expect('moveMode' in sq).toBe(false);
  });

  it('stop halts where the soldiers stand and lets them settle', () => {
    const world = flatWorld();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 100 }, Math.PI / 2);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 150, z: 100 }, facing: null, frontage: null });
    for (let i = 0; i < 100; i++) world.step();
    const before = { ...sq.anchor };
    world.issue({ kind: 'stop', squadIds: [sq.id] });
    world.step();
    expect(sq.path).toHaveLength(0);
    expect(sq.order.kind).toBe('hold');
    // The anchor is pulled back to where the block actually is (it was a little ahead).
    expect(sq.anchor.x).toBeLessThanOrEqual(before.x + 0.3);
    expect(sq.anchor.x).toBeGreaterThan(before.x - 2);
    const ticks = runUntilSettled(world, [sq], 200);
    expect(ticks).toBeLessThan(200);
    expect(maxSlotError(world, sq)).toBeLessThan(0.45);
    expect(sq.anchor.x).toBeLessThan(before.x + 1);
  });

  it('setFormation re-lays the squad out tight or loose in place', () => {
    const world = flatWorld();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'setFormation', squadIds: [sq.id], formation: 'loose' });
    const ticks = runUntilSettled(world, [sq], 400);
    expect(ticks).toBeLessThan(400);
    expect(sq.formation).toBe('loose');
    expect(sq.files).toBe(8);
    expect(sq.anchor).toEqual({ x: 100, z: 100 });
    const front = sq.soldiers.filter((s) => s.slot < 8).sort((a, b) => a.pos.x - b.pos.x);
    for (let i = 1; i < front.length; i++) {
      expect(front[i]!.pos.x - front[i - 1]!.pos.x).toBeCloseTo(SPACING.loose.file, 0);
    }
    world.issue({ kind: 'setFormation', squadIds: [sq.id], formation: 'tight' });
    runUntilSettled(world, [sq], 400);
    expect(maxSlotError(world, sq)).toBeLessThan(0.45);
  });

  it('moves a group side by side with the dragged frontage', () => {
    const world = flatWorld();
    const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 80, z: 60 }, 0);
    const b = world.spawnSquad(0, 'jp_sohei', { x: 110, z: 60 }, 0);
    const target = { x: 100, z: 140 };
    world.issue({ kind: 'move', squadIds: [a.id, b.id], target, facing: 0, frontage: 24 });
    world.step();
    // 24 m minus a 3 m gap: 21 m split 16:12 gives 12 m and 9 m, so 12 and 9 files.
    expect(a.files).toBe(12);
    expect(b.files).toBe(9);
    expect(a.order.kind === 'move' && a.order.frontage).toBeCloseTo(11 * 1.1);
    const ticks = runUntilSettled(world, [a, b], 2000);
    expect(ticks).toBeLessThan(2000);
    // Left (a, it stood further left) and right (b), front ranks on one line through the target.
    expect(a.anchor.z).toBeCloseTo(140, 3);
    expect(b.anchor.z).toBeCloseTo(140, 3);
    expect(a.anchor.x).toBeLessThan(b.anchor.x);
    // Widths 12.1 m (12 files) and 8.8 m (9 files), 3 m apart, line centred on the target.
    const aRight = a.anchor.x + 12.1 / 2;
    const bLeft = b.anchor.x - 8.8 / 2;
    expect(bLeft - aRight).toBeCloseTo(3, 3);
    expect((a.anchor.x - 12.1 / 2 + b.anchor.x + 8.8 / 2) / 2).toBeCloseTo(100, 3);
    expect(maxSlotError(world, a)).toBeLessThan(0.45);
    expect(maxSlotError(world, b)).toBeLessThan(0.45);
  });

  it('about-faces instead of wheeling when the order lies behind the squad', () => {
    const world = flatWorld();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    const start = sq.soldiers.map((s) => ({ ...s.pos }));
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 100, z: 60 }, facing: null, frontage: null });
    world.step();
    // Facing flipped toward -z at once; the old rear rank now leads.
    expect(angleGap(sq.facing, Math.PI)).toBeLessThan(0.01);
    for (let i = 0; i < 20; i++) world.step();
    // Nobody ran around the block: everyone moved about one second of running at most.
    sq.soldiers.forEach((s, i) => {
      expect(Math.hypot(s.pos.x - start[i]!.x, s.pos.z - start[i]!.z)).toBeLessThan(3.5);
    });
    const ticks = runUntilSettled(world, [sq], 1500);
    expect(ticks).toBeLessThan(1500);
    expect(Math.hypot(sq.anchor.x - 100, sq.anchor.z - 60)).toBeLessThan(0.05);
    expect(angleGap(sq.facing, Math.PI)).toBeLessThan(1e-6);
  });

  it('wheels instead of about-facing when the rear rank cannot see the waypoint', () => {
    const world = flatWorld();
    const nav = world.map.nav;
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    // A deep block: 2 files, 8 ranks, about 9 m from front to rear.
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 100, z: 100 }, facing: 0, frontage: 1 });
    runUntilSettled(world, [sq], 1500);
    expect(sq.files).toBe(2);
    // The path from the anchor to (90, 80) is clear, but a rock sits on the line from the rear rank.
    nav.setCell(47, 42, 0);
    const target = { x: 90, z: 80 };
    expect(nav.lineWalkable(sq.anchor, target)).toBe(true);
    world.issue({ kind: 'move', squadIds: [sq.id], target, facing: null, frontage: null });
    world.step();
    // One tick of turning at 120 degrees a second is 0.105 rad.
    expect(angleGap(sq.facing, 0)).toBeLessThan(0.11);
    let prev = { ...sq.anchor };
    const ticks = runUntilSettled(world, [sq], 2000, () => {
      expect(nav.lineWalkable(prev, sq.anchor)).toBe(true);
      prev = { ...sq.anchor };
    });
    expect(ticks).toBeLessThan(2000);
    expect(Math.hypot(sq.anchor.x - target.x, sq.anchor.z - target.z)).toBeLessThan(0.05);
  });

  it('drops a move to a point that is not a number and treats a bad facing as none', () => {
    const world = flatWorld();
    const sq = world.spawnSquad(0, 'jp_sohei', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: Number.NaN, z: 50 }, facing: null, frontage: null });
    world.step();
    expect(sq.order.kind).toBe('hold');
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 100, z: 140 }, facing: Number.NaN, frontage: Number.POSITIVE_INFINITY });
    world.step();
    expect(sq.order.kind === 'move' && sq.order.facing).toBeCloseTo(0);
    expect(sq.order.kind === 'move' && sq.order.frontage).toBeNull();
    runUntilSettled(world, [sq], 1500);
    for (const so of sq.soldiers) expect(Number.isFinite(so.pos.x) && Number.isFinite(so.pos.z)).toBe(true);
  });

  it('turns in place to a new facing when ordered to its own spot', () => {
    const world = flatWorld();
    const sq = world.spawnSquad(0, 'jp_sohei', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 100, z: 100 }, facing: Math.PI / 2, frontage: null });
    const ticks = runUntilSettled(world, [sq], 600);
    expect(ticks).toBeLessThan(600);
    expect(angleGap(sq.facing, Math.PI / 2)).toBeLessThan(1e-6);
    expect(maxSlotError(world, sq)).toBeLessThan(0.45);
  });
});
