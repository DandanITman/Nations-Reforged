// Determinism check (docs/TECH.md section 17, dev only: ?replaycheck=1). Take a snapshot of a running
// match (its options, a copy of its command record, the tick and a fingerprint), replay the record in a
// second World built from the same options, and compare the fingerprints at that tick. A mismatch names
// the parts that differ (squads, soldiers, buildings, resources, world).

import type { GameOptions } from '../game/Game';
import { createMatch } from '../game/match';
import type { CommandRecord, World } from '../sim/World';
import { clonePlain } from './clone';
import { hashDiff, worldHash, type HashPart, type WorldHash } from './hash';
import { Replay, REPLAY_BUDGET_MS } from './replay';

export interface CheckSnapshot {
  options: GameOptions;
  tick: number;
  log: CommandRecord[];
  hash: WorldHash;
}

export interface ReplayCheckResult {
  ok: boolean;
  tick: number;
  expected: WorldHash;
  actual: WorldHash;
  /** Parts that differ (empty when ok). */
  diff: HashPart[];
  /** Recorded commands the replay could not line up with what its sim queued itself. */
  mismatches: number;
}

/** Snapshot of `world` now (its record is copied: the match may go on meanwhile). */
export function checkSnapshot(world: World, options: GameOptions): CheckSnapshot {
  const rec = world.recorder ?? [];
  const log: CommandRecord[] = new Array<CommandRecord>(rec.length);
  for (let i = 0; i < rec.length; i++) log[i] = { tick: rec[i]!.tick, cmd: clonePlain(rec[i]!.cmd) };
  return { options: clonePlain(options), tick: world.tick, log, hash: worldHash(world) };
}

/** A replay check that runs in chunks (the dev tool runs one chunk per frame). */
export class ReplayCheck {
  readonly snapshot: CheckSnapshot;
  result: ReplayCheckResult | null = null;
  private readonly replay: Replay;

  /** Builds the second world at once (map generation: a moment). */
  constructor(snapshot: CheckSnapshot) {
    this.snapshot = snapshot;
    const match = createMatch(snapshot.options);
    this.replay = new Replay(match.world, snapshot, match.setupQueued);
  }

  get progress(): number {
    return this.replay.progress;
  }

  /** Replay up to `budgetMs`; true once the result is in. */
  step(budgetMs = REPLAY_BUDGET_MS): boolean {
    if (this.result !== null) return true;
    this.replay.run(budgetMs);
    if (!this.replay.done) return false;
    const actual = worldHash(this.replay.world);
    const diff = hashDiff(this.snapshot.hash, actual);
    this.result = {
      ok: diff.length === 0,
      tick: this.snapshot.tick,
      expected: this.snapshot.hash,
      actual,
      diff,
      mismatches: this.replay.mismatches,
    };
    return true;
  }
}

/** Replay a snapshot to its tick in one go and compare (tests). */
export function checkReplay(snapshot: CheckSnapshot): ReplayCheckResult {
  const check = new ReplayCheck(snapshot);
  while (!check.step(Infinity));
  return check.result!;
}

/** One line for the console and the dev badge. */
export function checkText(r: ReplayCheckResult): string {
  const at = `tick ${r.tick}`;
  if (r.ok) return `Replay check OK at ${at} (${r.expected.all})`;
  const extra = r.mismatches > 0 ? `, ${r.mismatches} command mismatches` : '';
  return `Replay check FAILED at ${at}: ${r.diff.join(', ')} differ${extra}`;
}
