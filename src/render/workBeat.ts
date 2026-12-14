// One shared work beat (docs/TECH.md section 30): the clock that times every worker's blows. The unit
// work clips strike on it, and the work effects (chips, dust, dirt) and sounds (chops, clinks, hammer
// blows, digging) fall on it, so the blow a player hears is the blow he sees. A pure function of sim
// time and the worker's key (his squad id and slot): nothing is stored, render and audio agree without
// sharing state, and the same sim time always gives the same beat. Plain TypeScript, no allocations.

/** Work with a beat: hoe or spade, axe, pick, mallet. */
export type BeatKind = 'hoe' | 'chop' | 'pick' | 'hammer';

/**
 * Seconds between one worker's blows, by kind, near the work clips' own lengths (so they play at
 * about their authored speed). Each worker varies by +-BEAT_JITTER.
 */
export const BEAT_PERIOD: Readonly<Record<BeatKind, number>> = { hoe: 1.4, chop: 1.3, pick: 1.5, hammer: 0.72 };
export const BEAT_JITTER = 0.12;
/** Share of beats a worker lets pass (a breath, a new grip): his clip rests through them and they make no sound. */
export const BEAT_SKIP = 0.18;

/** Hash of two integers to [0, 1). Deterministic, no state. */
export function hash01(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x632be5ab, 0x85ebca77);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** How many beats of a `period` s rhythm (shifted by `phase` s) fall in the time span (t0, t1]. */
export function pulseCount(t0: number, t1: number, period: number, phase: number): number {
  if (!(t1 > t0) || !(period > 0)) return 0;
  return Math.floor((t1 + phase) / period) - Math.floor((t0 + phase) / period);
}

/** Beat key of the soldier in `slot` of squad `squad` (citizens are squads of one, slot 0). */
export function workKey(squad: number, slot: number): number {
  return squad * 128 + (slot & 127);
}

/** Seconds between the blows of worker `key` at `kind` work. */
export function beatPeriod(kind: BeatKind, key: number): number {
  return BEAT_PERIOD[kind] * (1 - BEAT_JITTER + 2 * BEAT_JITTER * hash01(key, 2));
}

/** Shift (s) of worker `key`'s beat: his blows fall at n x period - phase. */
export function beatPhase(kind: BeatKind, key: number): number {
  return beatPeriod(kind, key) * hash01(key, 1);
}

/** Index of worker `key`'s beat in progress at sim time `t` (its blow fell at the start). */
export function beatIndex(kind: BeatKind, key: number, t: number): number {
  const per = beatPeriod(kind, key);
  return Math.floor((t + per * hash01(key, 1)) / per);
}

/** Sim time of the blow of worker `key`'s beat `n`. */
export function beatTime(kind: BeatKind, key: number, n: number): number {
  const per = beatPeriod(kind, key);
  return n * per - per * hash01(key, 1);
}

/** True when worker `key` lets beat `n` pass without a blow. */
export function beatSkipped(key: number, n: number): boolean {
  return hash01(key ^ 0x5bd1e995, n) < BEAT_SKIP;
}

/**
 * True when worker `key` lands a blow in the sim time span (t0, t1]: a beat falls in it and is not
 * skipped. A long span counts once (its last beat), as a frame shows one blow per worker.
 */
export function strikesIn(kind: BeatKind, key: number, t0: number, t1: number): boolean {
  if (!(t1 > t0)) return false;
  const per = beatPeriod(kind, key);
  const phase = per * hash01(key, 1);
  if (pulseCount(t0, t1, per, phase) <= 0) return false;
  return !beatSkipped(key, Math.floor((t1 + phase) / per));
}

/**
 * Clip time (s) at sim time `t` of a looping work clip `dur` s long whose blow lands at clip time
 * `hit`, played by worker `key` on his `kind` beat: the clip stretches to the beat, its blow falls
 * on each beat's start, and through a skipped beat it holds its rest pose (clip time `rest`, between
 * the follow-through and the next wind-up; a negative `rest` holds the clip's blow instead).
 */
export function beatClipTime(kind: BeatKind, key: number, t: number, hit: number, rest: number, dur: number): number {
  if (!(dur > 0)) return 0;
  const per = beatPeriod(kind, key);
  const x = (t + per * hash01(key, 1)) / per;
  const n = Math.floor(x);
  const u = x - n;
  // Clip time unwrapped from the blow: [hit, hit + dur).
  let c = hit + u * dur;
  const r = rest < 0 ? hit : rest >= hit ? rest : rest + dur;
  const restU = (r - hit) / dur;
  const skipNow = beatSkipped(key, n);
  const skipNext = beatSkipped(key, n + 1);
  if (skipNow && skipNext) c = r;
  else if (skipNext && u > restU) c = r;
  else if (skipNow && u < restU) c = r;
  return c >= dur ? c - dur : c;
}
