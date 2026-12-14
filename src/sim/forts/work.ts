// Planner work that can pause (docs/TECH.md section 31): the Fortify planner is written as generators
// that yield between bounded chunks of work, so a plan can be made in time slices over several ticks or
// frames, or all at once. Each yield names the step it ends (for timing reports).

/** A piece of planner work: yields a step name between chunks, returns its result at the end. */
export type Work<T> = Generator<string, T, void>;

/** Run a piece of work to the end at once. */
export function runAll<T>(work: Work<T>): T {
  for (;;) {
    const r = work.next();
    if (r.done === true) return r.value;
  }
}

/** Cells a raster or flood loop handles between two yields. */
export const CHUNK_CELLS = 12_288;

/** Wall-clock milliseconds for slice budgets (never used for anything a plan's result depends on). */
export const wallMs: () => number = typeof performance !== 'undefined' ? () => performance.now() : () => 0;
