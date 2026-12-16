// Game time (docs/TECH.md section 28.2): active pause, menu hold, game speed and the step math; the
// listener scope Game uses to free what it bound; the graphics helpers.

import { describe, expect, it } from 'vitest';
import { BASE_MAX_STEPS, maxStepsFor, SimClock, SPEEDS, speedLabel } from '../src/game/clock';
import { shadowSizeFor } from '../src/game/graphics';
import { ListenerScope } from '../src/game/listeners';
import { pendingOrderText } from '../src/game/TimeControls';
import type { Command } from '../src/sim/types';
import { SIM_DT } from '../src/sim/World';

/** Run `frames` frames of `dt` and count the sim ticks. */
function run(clock: SimClock, frames: number, dt: number): number {
  let ticks = 0;
  for (let i = 0; i < frames; i++) ticks += clock.advance(dt);
  return ticks;
}

describe('SimClock', () => {
  it('runs 20 ticks per second at 1x', () => {
    const c = new SimClock(SIM_DT);
    expect(c.speed).toBe(1);
    expect(run(c, 600, 1 / 60)).toBeGreaterThanOrEqual(199);
    expect(run(new SimClock(SIM_DT), 600, 1 / 60)).toBeLessThanOrEqual(200);
  });

  it('scales the ticks with the speed', () => {
    for (const speed of SPEEDS) {
      const c = new SimClock(SIM_DT);
      c.setSpeed(speed);
      expect(c.speed).toBe(speed);
      const ticks = run(c, 600, 1 / 60);
      expect(Math.abs(ticks - 200 * speed)).toBeLessThanOrEqual(1);
    }
  });

  it('runs nothing while paused or held, and keeps the interpolation', () => {
    const c = new SimClock(SIM_DT);
    c.advance(0.07);
    const alpha = c.alpha;
    expect(alpha).toBeGreaterThan(0);
    c.togglePause();
    expect(c.stopped).toBe(true);
    expect(run(c, 100, 1 / 60)).toBe(0);
    expect(c.alpha).toBe(alpha);
    c.togglePause();
    c.held = true;
    expect(run(c, 100, 1 / 60)).toBe(0);
    c.held = false;
    expect(run(c, 60, 1 / 60)).toBeGreaterThan(0);
  });

  it('lets more ticks run in one frame at higher speed, and drops time past the cap', () => {
    expect(maxStepsFor(1)).toBe(BASE_MAX_STEPS);
    expect(maxStepsFor(2)).toBe(BASE_MAX_STEPS * 2);
    expect(maxStepsFor(0.5)).toBeLessThan(BASE_MAX_STEPS);
    const c = new SimClock(SIM_DT);
    c.setSpeed(2);
    // A 0.25 s stall at 2x is 10 ticks: all of them run.
    expect(c.advance(0.25)).toBe(10);
    const slow = new SimClock(SIM_DT);
    slow.setSpeed(1);
    // A long stall is cut at the cap and the rest is dropped (no spiral).
    expect(slow.advance(10)).toBe(BASE_MAX_STEPS);
    expect(slow.acc).toBeLessThan(SIM_DT);
    expect(slow.advance(0)).toBe(0);
    expect(slow.advance(-1)).toBe(0);
  });

  it('steps the speed within its range', () => {
    const c = new SimClock(SIM_DT);
    expect(c.stepSpeed(1)).toBe(true);
    expect(c.speed).toBe(1.5);
    c.stepSpeed(1);
    expect(c.stepSpeed(1)).toBe(false);
    expect(c.speed).toBe(2);
    c.stepSpeed(-1);
    c.stepSpeed(-1);
    c.stepSpeed(-1);
    expect(c.stepSpeed(-1)).toBe(false);
    expect(c.speed).toBe(0.5);
    c.setSpeed(1.2);
    expect(c.speed).toBe(1);
    expect(speedLabel(1.5)).toBe('1.5x');
  });
});

describe('Paused order hint', () => {
  const farm: Command = { kind: 'build', player: 0, squadIds: [1], building: 'farm', x: 5, z: 8, rot: 0 };
  const move: Command = { kind: 'move', squadIds: [1], target: { x: 1, z: 2 }, facing: null, frontage: null };

  it('leaves the banner alone for empty queues, direct movement and production panel actions', () => {
    expect(pendingOrderText([])).toBe('');
    expect(pendingOrderText([
      move,
      { kind: 'train', player: 0, building: 1, typeId: 'jp_citizen', count: 5 },
      { kind: 'research', player: 0, building: 1, tech: 'age' },
    ])).toBe('');
  });

  it('shows pending placements and Shift orders with a bounded summary', () => {
    expect(pendingOrderText([{ kind: 'fortify', player: 0, city: 1, layout: 'squareFort' }])).toBe('Pending · Square Fort');
    expect(pendingOrderText([farm, { kind: 'autoFarms', player: 0, city: 1 }])).toBe('Pending · Farm ×2');
    expect(pendingOrderText([farm, { ...farm, queue: true }, { ...move, queue: true }])).toBe('Pending · Move · Farm ×2');
    expect(pendingOrderText([
      { kind: 'attack', squadIds: [2], target: 4, queue: true },
      { ...move, kind: 'attackMove', queue: true },
      { kind: 'attackBuilding', squadIds: [2], target: 1, queue: true },
      { kind: 'work', player: 0, squadIds: [1], building: 3, queue: true },
      { ...farm, building: 'wonder', variant: 'great_shrine' },
    ])).toBe('Pending · Great Shrine · Work · +3 more');
  });
});

describe('ListenerScope', () => {
  it('records listeners added while building and removes them all', () => {
    const scope = new ListenerScope();
    const target = new EventTarget();
    let hits = 0;
    const onPing = (): void => {
      hits++;
    };
    scope.capture(() => {
      target.addEventListener('ping', onPing);
      target.addEventListener('ping', () => hits++, true);
      target.addEventListener('ping', () => hits++, { capture: true, passive: true });
    });
    const outside = (): void => {
      hits += 100;
    };
    target.addEventListener('ping', outside);
    scope.add(target, 'pong', () => hits++);
    expect(scope.size).toBe(4);
    target.dispatchEvent(new Event('ping'));
    target.dispatchEvent(new Event('pong'));
    expect(hits).toBe(104);
    scope.release();
    hits = 0;
    target.dispatchEvent(new Event('ping'));
    target.dispatchEvent(new Event('pong'));
    expect(hits).toBe(100);
    expect(scope.size).toBe(0);
    // The prototype is restored.
    expect(EventTarget.prototype.addEventListener.name).toBe('addEventListener');
  });

  it('restores addEventListener when the build throws', () => {
    const scope = new ListenerScope();
    const original = EventTarget.prototype.addEventListener;
    expect(() =>
      scope.capture(() => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(EventTarget.prototype.addEventListener).toBe(original);
  });
});

describe('graphics helpers', () => {
  it('caps the shadow map on GPUs without large textures', () => {
    expect(shadowSizeFor('high', 16384)).toBe(4096);
    expect(shadowSizeFor('high', 4096)).toBe(2048);
    expect(shadowSizeFor('medium', 16384)).toBe(2048);
    expect(shadowSizeFor('low', 16384)).toBe(1024);
  });
});
