// The step runner of a tutorial (docs/TECH.md section 29): which step is current and when it completes.
// Each update offers the current step the commands the world applied since it started (World.recorder),
// the sim events since the last update, then asks its done() test of the world, selection and camera.
// A command or event that completes a step is offered to the next step too, so one right drag at a run
// can finish "move", "run" and "line" at once. No DOM: the HUD shows what this decides.

import type { Selection } from '../input/Selection';
import type { Command, SimEvent } from '../sim/types';
import type { CommandRecord, World } from '../sim/World';
import { tutorialSetupOf } from './setup';
import type { StepCtx, StepDef, StepMem, TutorialView } from './step';
import { scriptOf, type TutorialScript } from './steps';

export interface TutorialRunDeps {
  world: World;
  selection: Selection;
  /** The human player. */
  player: number;
  view: TutorialView;
  /** How scripted orders go out (the same path as the player's). */
  issue: (cmd: Command) => void;
}

/**
 * A run whose first update finds more sim time than this behind it resumes a saved match: the read-only
 * and UI-only steps it passes complete at once, the rest from the record and the world (s).
 */
export const RESUME_AFTER = 3;

export class TutorialRun {
  readonly id: string;
  readonly script: TutorialScript;
  readonly ctx: StepCtx;
  private readonly world: World;
  private index = 0;
  private skippedFlag = false;
  private started = false;
  /** The record being read and the next entry to offer. */
  private record: readonly CommandRecord[] | null = null;
  private recordPos = 0;
  private eventSeq: number;
  /** Steps completed in this update (the event callback counts too). */
  private completed = 0;
  private readonly onEvent = (e: SimEvent): void => {
    const s = this.current;
    if (s !== null && s.event !== undefined && s.event(this.ctx, e)) this.complete();
  };

  private constructor(id: string, script: TutorialScript, deps: TutorialRunDeps) {
    this.id = id;
    this.script = script;
    this.world = deps.world;
    const world = deps.world;
    const mem: StepMem = { t0: 0, x0: 0, z0: 0, acted: -Infinity };
    this.ctx = {
      world,
      selection: deps.selection,
      player: deps.player,
      view: deps.view,
      setup: tutorialSetupOf(world),
      // Scripted orders are in a save's record: a replay applies them, so none go out while it runs.
      issue: (cmd) => {
        if (!world.replaying) deps.issue(cmd);
      },
      mem,
    };
    this.eventSeq = world.events.lastSeq;
    this.begin();
  }

  /** A run of tutorial `id`, or null when there is no such tutorial. */
  static create(id: string, deps: TutorialRunDeps): TutorialRun | null {
    const script = scriptOf(id);
    return script !== undefined ? new TutorialRun(id, script, deps) : null;
  }

  get steps(): readonly StepDef[] {
    return this.script.steps;
  }

  /** Index of the current step (steps.length when finished). */
  get stepIndex(): number {
    return this.index;
  }

  /** The current step, or null when the run is over. */
  get current(): StepDef | null {
    return this.skippedFlag ? null : (this.script.steps[this.index] ?? null);
  }

  /** Every step is done. */
  get finished(): boolean {
    return this.index >= this.script.steps.length;
  }

  get skipped(): boolean {
    return this.skippedFlag;
  }

  /** Check the current step (and the ones after it, while they complete). Returns how many completed. */
  update(): number {
    if (this.current === null) return 0;
    const world = this.world;
    const resume = !this.started && world.time > RESUME_AFTER;
    this.started = true;
    this.completed = 0;
    this.eventSeq = world.events.forEachSince(this.eventSeq, this.onEvent);
    const steps = this.script.steps;
    for (let guard = 0; guard <= steps.length; guard++) {
      const s = this.current;
      if (s === null) break;
      if (resume && (s.next === true || s.ui === true)) {
        this.complete();
        continue;
      }
      if (s.command !== undefined && this.scanRecord(s)) {
        this.complete();
        continue;
      }
      if (s.done !== undefined && s.done(this.ctx)) {
        this.complete();
        continue;
      }
      break;
    }
    const s = this.current;
    if (s !== null && s.tick !== undefined) s.tick(this.ctx);
    return this.completed;
  }

  /** The Next button: completes a read-only step. */
  next(): void {
    const s = this.current;
    if (s !== null && s.next === true) this.complete();
  }

  /** Skip tutorial: the run stops where it is. */
  skip(): void {
    this.skippedFlag = true;
  }

  /** The current step's instruction ('' when the run is over). */
  text(): string {
    const s = this.current;
    if (s === null) return '';
    return typeof s.text === 'function' ? s.text(this.ctx) : s.text;
  }

  /** Live progress line of the current step, or null. */
  note(): string | null {
    const s = this.current;
    return s !== null && s.note !== undefined ? s.note(this.ctx) : null;
  }

  /**
   * Offer the current step the applied commands from where the last step left off. True when one
   * completes it; the read position then stays on that command for the next step.
   */
  private scanRecord(s: StepDef): boolean {
    const rec = this.world.recorder;
    if (rec === null) return false;
    if (rec !== this.record || this.recordPos > rec.length) {
      // A new record (a save loaded into this world): read it from its start.
      this.record = rec;
      this.recordPos = 0;
    }
    for (let i = this.recordPos; i < rec.length; i++) {
      if (s.command!(this.ctx, rec[i]!.cmd)) {
        this.recordPos = i;
        return true;
      }
    }
    this.recordPos = rec.length;
    return false;
  }

  private complete(): void {
    const s = this.current;
    if (s === null) return;
    s.exit?.(this.ctx);
    this.index++;
    this.completed++;
    this.begin();
  }

  /** Start the current step: fresh scratch, then its script. */
  private begin(): void {
    const mem = this.ctx.mem;
    mem.t0 = this.world.time;
    mem.x0 = this.ctx.view.target.x;
    mem.z0 = this.ctx.view.target.z;
    mem.acted = -Infinity;
    this.current?.enter?.(this.ctx);
  }
}
