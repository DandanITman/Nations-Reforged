// Loading a save before the Game is built (docs/TECH.md section 17): the card paints first, the match is
// built on the next frame, the record replays in budgeted chunks with progress, and the loaded match is
// handed over at the save tick with the orders that were waiting. A cancelled load resolves null and asks
// for no more frames; a match that cannot be built rejects.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/data/maps';
import { PLAYER_COLORS } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { MatchLoad, type FrameScheduler } from '../src/game/load';
import { createMatch } from '../src/game/match';
import { makeSave } from '../src/save';
import { CommandRecorder } from '../src/save/recorder';
import { hashDiff, worldHash } from '../src/save/hash';
import type { Command } from '../src/sim/types';
import { SIM_DT, type World } from '../src/sim/World';

const OPTIONS: GameOptions = {
  seed: 515,
  debug: false,
  mode: 'skirmish',
  rules: { ...DEFAULT_RULES, map: 'goldenBasin', size: 'small' },
  players: [
    { id: 0, name: 'Ann', nation: 'egypt', color: PLAYER_COLORS[0]!, isHuman: true },
    { id: 1, name: 'Bea', nation: 'japan', color: PLAYER_COLORS[1]!, isHuman: true },
  ],
};

const scouts = (world: World, owner: number): number[] => world.squads.filter((s) => s.owner === owner && s.type.role === 'scout').map((s) => s.id);

/** Animation frames run by hand. */
class Frames implements FrameScheduler {
  private queue = new Map<number, () => void>();
  private next = 1;
  requested = 0;

  request(fn: () => void): number {
    this.requested++;
    const id = this.next++;
    this.queue.set(id, fn);
    return id;
  }

  cancel(id: number): void {
    this.queue.delete(id);
  }

  get waiting(): number {
    return this.queue.size;
  }

  /** Run the frames asked for so far (those asked for meanwhile wait for the next call). */
  run(): void {
    const due = Array.from(this.queue.values());
    this.queue.clear();
    for (const fn of due) fn();
  }
}

describe('loading a save', () => {
  it('replays in chunks with progress and hands over the match at the save tick', async () => {
    const a = createMatch(OPTIONS).world;
    while (a.tick < 160) {
      if (a.tick === 5) a.issue({ kind: 'move', squadIds: scouts(a, 0), target: { x: 300, z: 280 }, facing: null, frontage: null });
      if (a.tick === 90) a.issue({ kind: 'setStance', squadIds: scouts(a, 1), stance: 'holdFire' });
      a.step(SIM_DT);
    }
    const order: Command = { kind: 'move', squadIds: scouts(a, 1), target: { x: 200, z: 220 }, facing: null, frontage: null };
    a.issue(order);
    const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0, waiting: [order] }, 'load');

    const frames = new Frames();
    const progress: number[] = [];
    const job = new MatchLoad({ ...OPTIONS, debug: true }, save, (p) => progress.push(p), 1, frames);
    // The first frame only lets the card paint.
    frames.run();
    expect(progress).toEqual([]);
    expect(job.progress).toBe(0);
    let n = 0;
    while (frames.waiting > 0 && n < 1000) {
      frames.run();
      n++;
    }
    const loaded = await job.promise;
    expect(loaded).not.toBeNull();
    // A 1 ms budget: many chunks, the progress only rises, and ends at 1.
    expect(progress.length).toBeGreaterThan(2);
    for (let i = 1; i < progress.length; i++) expect(progress[i]!).toBeGreaterThanOrEqual(progress[i - 1]!);
    expect(progress[progress.length - 1]).toBe(1);

    const b = loaded!.world;
    expect(b.tick).toBe(160);
    expect(b.replaying).toBe(false);
    expect(b.recorder).toBeInstanceOf(CommandRecorder);
    expect(b.recorder!.slice()).toEqual(a.recorder!.slice());
    expect(loaded!.waiting).toEqual([order]);
    expect(hashDiff(worldHash(a), worldHash(b))).toEqual([]);

    // The Game gives the waiting orders again: both go on the same.
    for (const cmd of loaded!.waiting) b.issue(cmd);
    for (let i = 0; i < 40; i++) {
      a.step(SIM_DT);
      b.step(SIM_DT);
    }
    expect(hashDiff(worldHash(a), worldHash(b))).toEqual([]);
  });

  it('resolves null when cancelled and asks for no more frames', async () => {
    const a = createMatch(OPTIONS).world;
    for (let i = 0; i < 200; i++) a.step(SIM_DT);
    const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0 }, 'cancel');
    const frames = new Frames();
    const job = new MatchLoad(OPTIONS, save, undefined, 1, frames);
    frames.run();
    frames.run();
    frames.run();
    expect(job.progress).toBeGreaterThan(0);
    expect(job.progress).toBeLessThan(1);
    job.cancel();
    expect(frames.waiting).toBe(0);
    await expect(job.promise).resolves.toBeNull();
    job.cancel();
  });

  it('rejects when the match cannot be built', async () => {
    const frames = new Frames();
    const job = new MatchLoad(null as unknown as GameOptions, { tick: 10, log: [] }, undefined, 1, frames);
    frames.run();
    frames.run();
    await expect(job.promise).rejects.toBeInstanceOf(Error);
    expect(frames.waiting).toBe(0);
  });
});
