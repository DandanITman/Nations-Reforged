// Dev only (?replaycheck=1, docs/TECH.md section 17): checks that saves replay true while you play. Every
// CHECK_PERIOD sim seconds it snapshots the running match, replays the record in a second World over the
// next frames (a few ms each) and compares the fingerprints at the snapshot tick. The result goes to the
// console and a small badge; window.replayCheck() starts a check at once.

import { checkSnapshot, checkText, ReplayCheck } from '../save/check';
import { el, setText } from '../ui/dom';
import type { Game } from './Game';

/** Sim seconds between checks. */
const CHECK_PERIOD = 60;
/** Wall-clock budget of the check per frame (ms): the match keeps its frame rate. */
const CHECK_BUDGET_MS = 4;

export class DevReplayCheck {
  private readonly current: () => Game | null;
  private readonly badge: HTMLDivElement;
  private game: Game | null = null;
  private job: ReplayCheck | null = null;
  private nextAt = CHECK_PERIOD;
  private raf = 0;
  private stopped = false;
  private readonly frame = (): void => this.tick();

  constructor(current: () => Game | null) {
    this.current = current;
    this.badge = el('div', 'rw-dev-replaycheck');
    this.badge.hidden = true;
    document.body.append(this.badge);
    (window as unknown as { replayCheck?: () => void }).replayCheck = () => {
      this.nextAt = 0;
    };
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose(): void {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.badge.remove();
  }

  private show(text: string, bad = false): void {
    this.badge.hidden = false;
    setText(this.badge, text);
    this.badge.classList.toggle('bad', bad);
  }

  private tick(): void {
    if (this.stopped) return;
    this.raf = requestAnimationFrame(this.frame);
    const g = this.current();
    if (g !== this.game) {
      this.game = g;
      this.job = null;
      // A loaded match is checked as soon as its replay is done.
      this.nextAt = CHECK_PERIOD;
      if (g === null) this.badge.hidden = true;
    }
    // Only matches that can be saved (not tutorials, nor once the match is over: a surrender is not a command).
    if (g === null || g.saveBlock() !== '') return;
    if (this.job === null) {
      if (g.world.time < this.nextAt) return;
      this.nextAt = g.world.time + CHECK_PERIOD;
      try {
        this.job = new ReplayCheck(checkSnapshot(g.world, g.options));
      } catch (err) {
        console.error('Replay check could not start:', err);
        this.show('Replay check could not start (see the console)', true);
        return;
      }
    }
    const job = this.job;
    try {
      if (!job.step(CHECK_BUDGET_MS)) {
        this.show(`Replay check ${Math.floor(job.progress * 100)}%`);
        return;
      }
    } catch (err) {
      this.job = null;
      console.error('Replay check failed:', err);
      this.show('Replay check threw (see the console)', true);
      return;
    }
    this.job = null;
    const r = job.result!;
    const text = checkText(r);
    if (r.ok) console.info(text);
    else console.error(text, { expected: r.expected, actual: r.actual });
    this.show(text, !r.ok);
  }
}
