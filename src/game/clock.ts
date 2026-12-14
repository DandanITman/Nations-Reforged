// Game time (docs/TECH.md section 28.2, GDD 17): active pause and game speed. The sim always steps in
// fixed SIM_DT ticks; speed scales how much sim time each frame adds, and the most ticks one frame may
// run grows with it. Pure state and math, no DOM.

/** Game speeds in order (the + and - keys step through them). */
export const SPEEDS: readonly number[] = [0.5, 1, 1.5, 2];
/** Index of 1x in SPEEDS. */
export const NORMAL_SPEED = 1;
/** Most sim ticks one frame runs at 1x before time is dropped (avoids a spiral after a stall). */
export const BASE_MAX_STEPS = 5;
/** Longest frame time counted (s): a longer stall (a hidden tab) is cut to this. */
export const MAX_FRAME_DT = 0.25;

/** Most ticks one frame may run at `speed`. */
export const maxStepsFor = (speed: number): number => Math.max(1, Math.ceil(BASE_MAX_STEPS * speed));

/** "1x", "1.5x", "0.5x". */
export const speedLabel = (speed: number): string => `${speed}x`;

export class SimClock {
  /** Sim seconds waiting to be stepped (0 to SIM_DT after each advance). */
  acc = 0;
  /** The player's active pause (P or Pause). */
  paused = false;
  /** Held by a menu over the game (the in-game menu pauses while it is open). */
  held = false;
  private speedIndex = NORMAL_SPEED;

  constructor(private readonly tickDt: number) {}

  get speed(): number {
    return SPEEDS[this.speedIndex]!;
  }

  /** True when the sim does not run (active pause or a menu). */
  get stopped(): boolean {
    return this.paused || this.held;
  }

  /** Step the speed up (+1) or down (-1); false at the end of the range. */
  stepSpeed(dir: 1 | -1): boolean {
    const next = Math.max(0, Math.min(SPEEDS.length - 1, this.speedIndex + dir));
    if (next === this.speedIndex) return false;
    this.speedIndex = next;
    return true;
  }

  /** Set the speed to the nearest listed one. */
  setSpeed(speed: number): void {
    let best = 0;
    for (let i = 1; i < SPEEDS.length; i++) {
      if (Math.abs(SPEEDS[i]! - speed) < Math.abs(SPEEDS[best]! - speed)) best = i;
    }
    this.speedIndex = best;
  }

  togglePause(): boolean {
    this.paused = !this.paused;
    return this.paused;
  }

  /**
   * Add one render frame of `dt` real seconds and return how many sim ticks to run now. Stopped: none,
   * and the accumulator keeps its value (interpolation stays where it was). When the tick cap is hit
   * the leftover time is dropped.
   */
  advance(dt: number): number {
    if (this.stopped || !(dt > 0)) return 0;
    this.acc += Math.min(dt, MAX_FRAME_DT) * this.speed;
    const max = maxStepsFor(this.speed);
    const tick = this.tickDt;
    let steps = 0;
    while (this.acc >= tick && steps < max) {
      this.acc -= tick;
      steps++;
    }
    if (steps === max && this.acc >= tick) this.acc = 0;
    return steps;
  }

  /** Interpolation between the previous and the current sim state (0 to 1). */
  get alpha(): number {
    return Math.max(0, Math.min(1, this.acc / this.tickDt));
  }
}
