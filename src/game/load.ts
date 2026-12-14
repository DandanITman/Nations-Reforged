// Loading a save (docs/TECH.md section 17): the match is built from the saved options and its record is
// replayed headless, in chunks of a few milliseconds (one per animation frame) under the progress card,
// before any renderer, audio or UI part exists. The Game is then built on the world at the save tick, so
// every part starts from the loaded state: no burst of old sim events (shots, deaths, sounds), the music
// of the right era, the visuals already on the field made up front, and no input can reach the match
// while it replays.

import { Replay, REPLAY_BUDGET_MS, type ReplaySource } from '../save/replay';
import type { Command } from '../sim/types';
import type { GameOptions } from './Game';
import { createMatch, type Match } from './match';

/** A match replayed to its save tick and handed over (World.replaying is off, the recorder holds the old record). */
export interface LoadedMatch extends Match {
  /** Orders that were waiting for the next tick when the save was made: the Game gives them again. */
  waiting: Command[];
}

/** Frame scheduling (requestAnimationFrame by default; tests pass their own). */
export interface FrameScheduler {
  request(fn: () => void): number;
  cancel(id: number): void;
}

const animationFrames: FrameScheduler = {
  request: (fn) => requestAnimationFrame(fn),
  cancel: (id) => cancelAnimationFrame(id),
};

export class MatchLoad {
  /** The loaded match; null when the load was cancelled. Rejects when the match cannot be built or replayed. */
  readonly promise: Promise<LoadedMatch | null>;
  private readonly options: GameOptions;
  private readonly source: ReplaySource;
  private readonly onProgress: ((progress: number) => void) | undefined;
  private readonly budgetMs: number;
  private readonly frames: FrameScheduler;
  private match: Match | null = null;
  private replay: Replay | null = null;
  private frameId = 0;
  private settled = false;
  private resolve: (m: LoadedMatch | null) => void = () => undefined;
  private reject: (err: Error) => void = () => undefined;

  /**
   * Start loading on the next frames: the first lets the progress card paint, the second builds the match,
   * then each replays up to `budgetMs` and reports `onProgress` (0 to 1).
   */
  constructor(options: GameOptions, source: ReplaySource, onProgress?: (progress: number) => void, budgetMs = REPLAY_BUDGET_MS, frames: FrameScheduler = animationFrames) {
    this.options = options;
    this.source = source;
    this.onProgress = onProgress;
    this.budgetMs = budgetMs;
    this.frames = frames;
    this.promise = new Promise<LoadedMatch | null>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    this.frameId = frames.request(() => {
      if (!this.settled) this.frameId = frames.request(this.chunk);
    });
  }

  /** 0 to 1. */
  get progress(): number {
    return this.replay?.progress ?? 0;
  }

  /** Stop loading (the promise resolves null). */
  cancel(): void {
    if (this.settled) return;
    this.settled = true;
    this.frames.cancel(this.frameId);
    this.resolve(null);
  }

  private readonly chunk = (): void => {
    if (this.settled) return;
    try {
      let replay = this.replay;
      if (replay === null) {
        const match = createMatch(this.options);
        this.match = match;
        replay = new Replay(match.world, this.source, match.setupQueued);
        this.replay = replay;
      } else {
        replay.run(this.budgetMs);
      }
      this.onProgress?.(replay.progress);
      if (replay.done) {
        const waiting: Command[] = [];
        replay.finish((cmd) => waiting.push(cmd));
        this.settled = true;
        this.resolve({ ...this.match!, waiting });
        return;
      }
    } catch (err) {
      this.settled = true;
      this.reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    this.frameId = this.frames.request(this.chunk);
  };
}
