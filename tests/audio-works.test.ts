// Work sounds on the shared beat (docs/TECH.md section 30): GameAudio samples work blows at the sim
// time the units are drawn at (between the last two ticks), and a blow its sound's rate limit would
// hold back is dropped, never heard late.

import { describe, expect, it } from 'vitest';
import { GameAudio } from '../src/audio/GameAudio';
import { SOUND_INDEX, SOUND_LIST } from '../src/audio/sounds';
import { SIM_DT, World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

interface Inner {
  workT: number;
  clock: number;
  buckets: { count: number; last: number }[];
  addOnBeat(index: number, x: number, z: number, weight: number): void;
}

describe('work sounds on the shown time', () => {
  it('trail the sim by the part of a tick the renderer has not drawn yet', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const audio = new GameAudio(world);
    const inner = audio as unknown as Inner;
    // 60 frames a second, the sim at 20 ticks a second: a tick every third frame.
    for (let f = 0; f < 300; f++) {
      const ticked = f % 3 === 0;
      if (ticked) {
        world.tick++;
        world.time += SIM_DT;
      }
      audio.update(0, 0, 0, 60, 1 / 60);
      const lag = world.time - inner.workT;
      expect(lag).toBeGreaterThanOrEqual(-1e-9);
      expect(lag).toBeLessThanOrEqual(SIM_DT + 1e-9);
      // Once the tick length is learned: just after a tick the units are drawn a whole tick back,
      // two frames later a third of a tick back.
      if (f > 60) expect(lag).toBeCloseTo(SIM_DT * (1 - (f % 3) / 3), 2);
    }
    // Paused: the drawn time catches up to the sim and stays.
    for (let f = 0; f < 10; f++) audio.update(0, 0, 0, 60, 1 / 60);
    expect(inner.workT).toBeCloseTo(world.time, 6);
    audio.dispose();
  });

  it('drops a blow its sound cannot play now instead of playing it late', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const audio = new GameAudio(world);
    const inner = audio as unknown as Inner;
    const hammer = SOUND_INDEX.hammer;
    const b = inner.buckets[hammer]!;
    // Played a moment ago: within its rate limit, the blow is dropped.
    b.last = inner.clock - SOUND_LIST[hammer]!.minGap * 0.5;
    inner.addOnBeat(hammer, 0, 0, 1);
    expect(b.count).toBe(0);
    // Free to play: counted for this frame.
    b.last = inner.clock - SOUND_LIST[hammer]!.minGap * 2;
    inner.addOnBeat(hammer, 0, 0, 1);
    expect(b.count).toBe(1);
    audio.dispose();
  });
});
