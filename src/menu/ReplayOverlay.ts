// The loading card while a save replays (docs/TECH.md section 17): "Replaying the match", the save's
// name, a progress bar and the percent done.

import { el, setText } from '../ui/dom';

/** Whole percent for a 0 to 1 progress (99 until it is really done). */
export function percentText(progress: number): string {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  return `${p >= 1 ? 100 : Math.min(99, Math.floor(p * 100))}%`;
}

export class ReplayOverlay {
  readonly root: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly pct: HTMLDivElement;
  private shown = -1;

  constructor(parent: HTMLElement, saveName: string) {
    this.root = el('div', 'rw-loading rw-replay');
    const bar = el('div', 'rw-replay-bar');
    this.fill = el('div', 'rw-replay-fill');
    bar.append(this.fill);
    this.pct = el('div', 'rw-replay-pct', '0%');
    this.root.append(el('div', 'rw-loading-title', 'Replaying the match'), el('div', 'rw-loading-sub', saveName), bar, this.pct);
    this.root.setAttribute('role', 'progressbar');
    this.root.setAttribute('aria-valuemin', '0');
    this.root.setAttribute('aria-valuemax', '100');
    parent.append(this.root);
    this.set(0);
  }

  /** Show progress 0 to 1 (cheap when the percent did not change). */
  set(progress: number): void {
    const text = percentText(progress);
    const n = parseInt(text, 10);
    if (n === this.shown) return;
    this.shown = n;
    setText(this.pct, text);
    this.fill.style.transform = `scaleX(${n / 100})`;
    this.root.setAttribute('aria-valuenow', String(n));
  }

  dispose(): void {
    this.root.remove();
  }
}
