// Sim event log (docs/TECH.md section 15). The sim pushes events as things happen; render, audio
// and UI read the ones newer than the last seq they handled. Old events are trimmed.

import type { SimEvent } from './types';

/** Distributes Omit over a union, so each event kind keeps its own fields. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type NewEvent = DistributiveOmit<SimEvent, 'seq' | 'tick'>;

/** Events are kept this many ticks (3 s at 20 Hz), long enough for any frame to read them. */
const KEEP_TICKS = 60;

export class EventLog {
  private readonly items: SimEvent[] = [];
  private seq = 0;

  /** Seq of the newest event (0 before any). */
  get lastSeq(): number {
    return this.seq;
  }

  push(e: NewEvent, tick: number): void {
    this.seq++;
    this.items.push({ ...e, seq: this.seq, tick } as SimEvent);
  }

  /** Call `cb` for every kept event with seq greater than `after`, oldest first. Returns the newest seq. */
  forEachSince(after: number, cb: (e: SimEvent) => void): number {
    const items = this.items;
    // Events are in seq order: walk back to the first one after `after`.
    let i = items.length;
    while (i > 0 && items[i - 1]!.seq > after) i--;
    for (; i < items.length; i++) cb(items[i]!);
    return this.seq;
  }

  /** Drop events older than KEEP_TICKS before `tick`. */
  trim(tick: number): void {
    const items = this.items;
    let n = 0;
    while (n < items.length && items[n]!.tick < tick - KEEP_TICKS) n++;
    if (n > 0) items.splice(0, n);
  }
}
