// Small tooltip by the cursor: "Hit chance: Low, Medium or High" for own ranged squads over an enemy
// (docs/TECH.md section 15.9, GDD 9.11: labels, not percentages). Positioned in viewport pixels.

import type { HitChanceLabel } from '../sim/combat';
import { el, setText } from './dom';

/** Offset from the cursor hot spot, in CSS pixels. */
const OFFSET_X = 16;
const OFFSET_Y = 18;
/** Gap kept from the window edge; the tip flips to the other side of the cursor instead. */
const EDGE = 4;

const TONE: Record<HitChanceLabel, string> = { Low: 'low', Medium: 'mid', High: 'high' };

export class HitChanceTip {
  readonly root: HTMLDivElement;
  private readonly value: HTMLSpanElement;
  private readonly key: HTMLSpanElement;
  private readonly note: HTMLSpanElement;
  private shown = false;
  private tone = '';
  private width = 0;
  private height = 0;
  private x = Number.NaN;
  private y = Number.NaN;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'rw-tip');
    this.key = el('span', 'rw-tip-key', 'Hit chance:');
    this.value = el('span', 'rw-tip-val');
    this.note = el('span', 'rw-tip-key');
    this.note.hidden = true;
    this.root.append(this.key, this.value, this.note);
    this.root.hidden = true;
    parent.append(this.root);
  }

  get visible(): boolean {
    return this.shown;
  }

  /**
   * Show the label for a shot (null = out of range) at the cursor (viewport pixels). `note` is a short
   * word after it, for example "(testudo)" for a Roman shield block (play-test round 8), or ''.
   */
  show(label: HitChanceLabel | null, clientX: number, clientY: number, note = ''): void {
    const tone = label === null ? 'out' : TONE[label];
    let measure = false;
    const shownNote = label === null ? '' : note;
    if (shownNote !== (this.note.hidden ? '' : (this.note.textContent ?? ''))) {
      this.note.hidden = shownNote === '';
      setText(this.note, shownNote);
      measure = true;
    }
    if (tone !== this.tone) {
      this.tone = tone;
      this.root.dataset.tone = tone;
      this.key.hidden = label === null;
      setText(this.value, label === null ? 'Out of range' : label);
      measure = true;
    }
    if (!this.shown) {
      this.shown = true;
      this.root.hidden = false;
      measure = true;
    }
    if (measure) {
      // One layout read per text change, so the tip can flip at the window edge.
      this.width = this.root.offsetWidth;
      this.height = this.root.offsetHeight;
      this.x = Number.NaN;
    }
    this.move(clientX, clientY);
  }

  /** Follow the cursor. Cheap when the tip is hidden or the cursor did not move. */
  move(clientX: number, clientY: number): void {
    if (!this.shown || (clientX === this.x && clientY === this.y)) return;
    this.x = clientX;
    this.y = clientY;
    let left = clientX + OFFSET_X;
    let top = clientY + OFFSET_Y;
    if (left + this.width > window.innerWidth - EDGE) left = clientX - EDGE - this.width;
    if (top + this.height > window.innerHeight - EDGE) top = clientY - EDGE - this.height;
    this.root.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.hidden = true;
  }
}
