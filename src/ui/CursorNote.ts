// A short note under the cursor: why a building cannot go here while placing (docs/TECH.md section 22.5),
// or (the 'hint' tone, milestone 5) what a target tool wants next. Positioned in viewport pixels with a
// transform; it flips at the window edge like the hit chance tip.

import { el, setText } from './dom';

/** Offset from the cursor hot spot, in CSS pixels (below and a little to the right). */
const OFFSET_X = 14;
const OFFSET_Y = 24;
const EDGE = 4;

export class CursorNote {
  readonly root: HTMLDivElement;
  private shown = false;
  private text = '';
  private width = 0;
  private height = 0;
  private x = Number.NaN;
  private y = Number.NaN;

  /** `tone` 'hint' draws a calm note (target tools) instead of the red reason. */
  constructor(parent: HTMLElement, tone: 'bad' | 'hint' = 'bad') {
    this.root = el('div', tone === 'hint' ? 'rw-cursor-note rw-cursor-hint' : 'rw-cursor-note');
    this.root.hidden = true;
    parent.append(this.root);
  }

  /** Switch between the red reason and the calm hint look. */
  setBad(bad: boolean): void {
    this.root.classList.toggle('rw-cursor-bad', bad);
  }

  get visible(): boolean {
    return this.shown;
  }

  /** Show `text` by the cursor (viewport pixels). Measures only when the text changes. */
  show(text: string, clientX: number, clientY: number): void {
    let measure = false;
    if (text !== this.text) {
      this.text = text;
      setText(this.root, text);
      measure = true;
    }
    if (!this.shown) {
      this.shown = true;
      this.root.hidden = false;
      measure = true;
    }
    if (measure) {
      this.width = this.root.offsetWidth;
      this.height = this.root.offsetHeight;
      this.x = Number.NaN;
    }
    this.move(clientX, clientY);
  }

  move(clientX: number, clientY: number): void {
    if (!this.shown || (clientX === this.x && clientY === this.y)) return;
    this.x = clientX;
    this.y = clientY;
    let left = clientX + OFFSET_X;
    let top = clientY + OFFSET_Y;
    if (left + this.width > window.innerWidth - EDGE) left = clientX - EDGE - this.width;
    if (top + this.height > window.innerHeight - EDGE) top = clientY - EDGE - this.height - 8;
    this.root.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.hidden = true;
  }
}
