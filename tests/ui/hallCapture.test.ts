// Broken Town Hall countdown in the UI (play-test round 2, docs/TECH.md section 33.x): the floating bar
// label, the city panel line, the repair lock clock and the notification cards for owner and capturer.

import { describe, expect, it } from 'vitest';
import { lockClock } from '../../src/sim/capture/hall';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import type { NewEvent } from '../../src/sim/events';
import type { SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { hallLabel } from '../../src/ui/CaptureBars';
import { hallLine } from '../../src/ui/cityText';
import { noteFor } from '../../src/ui/notify';
import { flatMap, PLAYERS } from '../sim/helpers';

const ev = (e: NewEvent): SimEvent => ({ ...e, seq: 1, tick: 0 }) as SimEvent;

describe('broken Town Hall texts', () => {
  it('label the floating bar and the city panel', () => {
    expect(hallLabel('Bree', 22.3, false, false)).toBe('Bree falls in 23 s');
    expect(hallLabel('Bree', 22.3, true, false)).toBe('Bree contested');
    expect(hallLabel('Bree', 22.3, false, true)).toBe('Bree: 23 s, waiting');
    expect(hallLine(5, false, false, 'B')).toBe('Falls in 5 s, B');
    expect(hallLine(5, true, false, 'B')).toBe('Contested, B');
    expect(hallLine(5, false, true, 'B')).toBe('Waiting, B');
  });

  it('show the repair lock as a clock', () => {
    expect(lockClock(160)).toBe('2:40');
    expect(lockClock(159.2)).toBe('2:40');
    expect(lockClock(9)).toBe('0:09');
    expect(lockClock(0)).toBe('0:00');
  });

  it('warn the owner and tell the capturer, and both when it is cancelled', () => {
    const world = new World(flatMap(480), { players: PLAYERS, seed: 3 });
    setupSkirmishPlayer(world, 0);
    setupSkirmishPlayer(world, 1);
    const city = world.getCity(world.player(1).capital)!;
    const name = city.name;
    const on = ev({ kind: 'hallCountdown', city: city.id, owner: 1, by: 0, on: true, endsAt: 30, x: 10, z: 20 });
    const owner = noteFor(world, on, 1)!;
    expect(owner.text).toBe(`Town Hall of ${name} is broken: 30 s to save it`);
    expect(owner.tone).toBe('bad');
    expect(owner.kind).toBe('attack');
    const taker = noteFor(world, on, 0)!;
    // Play-test round 12: a capital is captured, not destroyed.
    expect(taker.text).toBe(`Town Hall of ${name} is broken: hold it 30 s to capture the capital`);
    expect(taker.tone).toBe('good');
    const off = ev({ kind: 'hallCountdown', city: city.id, owner: 1, by: 0, on: false, endsAt: Number.NaN, x: 10, z: 20 });
    expect(noteFor(world, off, 1)!.text).toBe(`${name} is safe: the countdown stopped`);
    expect(noteFor(world, off, 0)!.text).toBe(`Lost the hold on ${name}`);
  });
});
