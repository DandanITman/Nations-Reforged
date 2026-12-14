// Replaying a save (docs/TECH.md section 17). A new match is built from the saved options, then the record
// is replayed headless: before each tick the commands recorded at that tick are issued, then the World
// steps. World.replaying is on meanwhile, so the AI does not think (its commands are in the record). The
// replay runs in chunks under a wall-clock budget so the page can paint a progress bar between them. At
// the save tick the old record goes back into the World's recorder (a later save of the loaded match
// holds everything) and the match is handed over.
//
// Commands the sim queues itself (match setup; an army's brain during a tick) are made again by the
// replay, so their recorded copies are skipped: they are the first records of their tick, because sim
// parts issue before stepAi in World.step and the UI issues between ticks. A tap on World.issue counts
// them (see ./tap); `mismatches` counts records that do not line up (a desync, 0 when healthy).

import type { Command } from '../sim/types';
import { SIM_DT, type CommandRecord, type World } from '../sim/World';
import { clonePlain } from './clone';
import { CommandRecorder } from './recorder';
import { IssueTap } from './tap';

/** Wall-clock milliseconds one replay chunk may take (one per animation frame). */
export const REPLAY_BUDGET_MS = 12;

const wallClock = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** What a replay needs from a save: the record and the tick it was made at. */
export interface ReplaySource {
  tick: number;
  log: readonly CommandRecord[];
}

/** The record in tick order (a save's record already is; a stable sort otherwise). */
function inTickOrder(log: readonly CommandRecord[]): readonly CommandRecord[] {
  for (let i = 1; i < log.length; i++) {
    if (log[i]!.tick < log[i - 1]!.tick) return log.slice().sort((a, b) => a.tick - b.tick);
  }
  return log;
}

export class Replay {
  readonly world: World;
  /** The tick the save was made at: the replay ends there. */
  readonly endTick: number;
  /** Recorded commands the sim did not queue again as recorded (a desync; 0 in a healthy replay). */
  mismatches = 0;
  /** Running estimate of one tick's wall-clock cost (ms): a chunk stops before it would pass its budget. */
  tickMs = 0;
  private readonly log: readonly CommandRecord[];
  private cursor = 0;
  private readonly tap: IssueTap;
  private readonly recorder: CommandRecord[] | null;
  /** Commands the match setup queued before the first tick (the record holds them at tick 0). */
  private setupQueued: number;
  private finished = false;

  /**
   * Start replaying `source` into `world`, a match just built from the saved options (tick 0).
   * `setupQueued`: the commands its setup issued (see createMatch).
   */
  constructor(world: World, source: ReplaySource, setupQueued = 0) {
    if (world.tick !== 0) throw new Error('A replay needs a match at its first tick');
    this.world = world;
    this.endTick = Math.max(0, Math.floor(source.tick));
    this.log = inTickOrder(source.log);
    this.setupQueued = setupQueued;
    this.recorder = world.recorder;
    world.recorder = null;
    world.replaying = true;
    this.tap = new IssueTap(world);
  }

  /** 0 to 1. */
  get progress(): number {
    return this.endTick <= 0 ? 1 : Math.min(1, this.world.tick / this.endTick);
  }

  /** True once the world stands at the save tick. */
  get done(): boolean {
    return this.world.tick >= this.endTick;
  }

  /**
   * Replay ticks until the save tick, or until the next tick would reach `budgetMs` of wall-clock time
   * (at least one tick per call). Returns the ticks stepped.
   */
  run(budgetMs = REPLAY_BUDGET_MS, now: () => number = wallClock): number {
    if (this.finished) return 0;
    const start = now();
    let last = start;
    let n = 0;
    while (this.world.tick < this.endTick) {
      this.stepOne();
      n++;
      const t = now();
      const dt = t - last;
      last = t;
      // Rises at once, falls slowly: a costly tick keeps the next chunks careful.
      this.tickMs = dt > this.tickMs ? dt : this.tickMs + (dt - this.tickMs) * 0.1;
      if (t - start + this.tickMs >= budgetMs) break;
    }
    return n;
  }

  /** Replay to the save tick in one go (tests and tools). */
  runAll(): void {
    while (!this.done) this.run(Infinity);
  }

  /**
   * Hand the match over at the save tick: World.replaying goes off, the World records again into its
   * recorder (the old record first), and the orders that were still waiting when the save was made are
   * issued again through `issue` (the World's own by default).
   */
  finish(issue?: (cmd: Command) => void): void {
    if (this.finished) return;
    if (!this.done) throw new Error('The replay has not reached the save tick');
    this.finished = true;
    this.tap.remove();
    const world = this.world;
    world.replaying = false;
    const log = this.log;
    const end = this.endTick;
    let i = 0;
    const rec = this.recorder;
    if (rec !== null) {
      const copies: CommandRecord[] = [];
      for (; i < log.length && log[i]!.tick < end; i++) copies.push({ tick: log[i]!.tick, cmd: clonePlain(log[i]!.cmd) });
      if (rec instanceof CommandRecorder) rec.adopt(copies);
      else for (const c of copies) rec.push(c);
    } else {
      while (i < log.length && log[i]!.tick < end) i++;
    }
    world.recorder = rec;
    const send = issue ?? ((cmd: Command): void => world.issue(cmd));
    for (; i < log.length && log[i]!.tick === end; i++) send(clonePlain(log[i]!.cmd));
  }

  /** One tick: issue what was recorded for it (minus what the sim queued itself), then step. */
  private stepOne(): void {
    const world = this.world;
    const t = world.tick;
    const log = this.log;
    const tap = this.tap;
    let i = this.cursor;
    // Records before this tick cannot be applied any more (a well-formed record has none).
    while (i < log.length && log[i]!.tick < t) {
      this.mismatches++;
      i++;
    }
    const setup = this.setupQueued;
    const queued = setup + tap.count;
    let k = 0;
    for (; i < log.length && log[i]!.tick === t; i++, k++) {
      const cmd = log[i]!.cmd;
      if (k < queued) {
        // The sim queued this one itself (setup, or a sim part during the last tick).
        const j = k - setup;
        if (j >= 0 && tap.kinds[j] !== cmd.kind) this.mismatches++;
        continue;
      }
      tap.pass(clonePlain(cmd));
    }
    if (k < queued) this.mismatches += queued - k;
    this.cursor = i;
    this.setupQueued = 0;
    tap.reset();
    world.step(SIM_DT);
  }
}
