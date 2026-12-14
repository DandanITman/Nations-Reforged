// Which tutorials this browser has finished (the menu marks them). A per-viewer convenience in
// localStorage: every read and write is guarded, and the menu works the same without it.

const KEY = 'row.tutorials';

/** Ids of the finished tutorials (empty when storage is unavailable). */
export function finishedTutorials(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw === null || raw === undefined) return [];
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** Remember that tutorial `id` was finished. */
export function markFinished(id: string): void {
  try {
    const list = finishedTutorials();
    if (list.includes(id)) return;
    list.push(id);
    globalThis.localStorage?.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage is off or full: the mark is only a convenience.
  }
}
