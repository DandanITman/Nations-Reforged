// Fast styled tooltip for the HUD (docs/TECH.md section 32, compact HUD). It takes over every `title` under
// the HUD root: on hover the title moves to data-tip (so the slow native tooltip never shows) and comes back
// when the pointer leaves, so panel code keeps writing plain titles. The tip shows a bold name with the
// button's key cap, the help lines, and the greyed reason in red (or a warning in yellow).

import { el } from './dom';
import { tipParts } from './tipText';

/** Hover time before the tip shows (ms). Moving from one tip to the next shows it at once. */
export const TIP_DELAY_MS = 120;
/** A tip hidden less than this long ago lets the next one show at once (ms). */
const CHAIN_MS = 350;
const MARGIN = 6;

export class HudTip {
  readonly root: HTMLDivElement;
  private readonly scope: HTMLElement;
  private cur: HTMLElement | null = null;
  private shownKey = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private hiddenAt = -Infinity;
  private readonly offs: (() => void)[] = [];

  constructor(scope: HTMLElement) {
    this.scope = scope;
    this.root = el('div', 'rw-hudtip');
    this.root.hidden = true;
    scope.append(this.root);
    const on = <K extends keyof HTMLElementEventMap>(kind: K, f: (e: HTMLElementEventMap[K]) => void, capture = false): void => {
      scope.addEventListener(kind, f, capture);
      this.offs.push(() => scope.removeEventListener(kind, f, capture));
    };
    on('pointerover', (e) => this.over(e));
    on('pointerout', (e) => this.out(e));
    on('pointerdown', () => this.hide(), true);
    on('wheel', () => this.hide(), true);
  }

  /** Re-read the hovered element's tip (panel code rewrote its title), re-place it, or hide when it is gone. */
  refresh(): void {
    const c = this.cur;
    if (c === null) return;
    if (!c.isConnected || c.getClientRects().length === 0) {
      this.hide();
      return;
    }
    if (c.title !== '') {
      c.dataset.tip = c.title;
      c.title = '';
    }
    if (!this.root.hidden) this.render(false);
  }

  hide(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const c = this.cur;
    if (c !== null) {
      // Give the title back so the DOM reads as before.
      if (c.title === '' && c.dataset.tip !== undefined) c.title = c.dataset.tip;
      delete c.dataset.tip;
    }
    this.cur = null;
    if (!this.root.hidden) {
      this.root.hidden = true;
      this.hiddenAt = performance.now();
    }
    this.shownKey = '';
  }

  dispose(): void {
    this.hide();
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.root.remove();
  }

  private over(e: PointerEvent): void {
    if (e.buttons !== 0) return;
    const t = this.tipTarget(e.target);
    if (t === this.cur) return;
    const chained = !this.root.hidden || performance.now() - this.hiddenAt < CHAIN_MS;
    this.hide();
    if (t === null) return;
    this.cur = t;
    t.dataset.tip = t.title;
    t.title = '';
    if (chained) {
      this.render(true);
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.cur === t) this.render(true);
    }, TIP_DELAY_MS);
  }

  private out(e: PointerEvent): void {
    const c = this.cur;
    if (c === null) return;
    const to = e.relatedTarget;
    if (to instanceof Node && c.contains(to)) return;
    this.hide();
  }

  /** The nearest element with a title at or above `from`, inside the scope. */
  private tipTarget(from: EventTarget | null): HTMLElement | null {
    for (let n = from instanceof Element ? from : null; n !== null && n !== this.scope; n = n.parentElement) {
      if (n === this.root) return null;
      // Pointing at an action's external caption should show its live cost,
      // hotkey and refusal just like pointing at the square itself.
      if (n.tagName === 'LABEL') {
        const button = (n as HTMLLabelElement).control;
        if (button?.tagName === 'BUTTON' && (button.title || button === this.cur)) return button;
      }
      if (n instanceof HTMLElement && (n.title !== '' || n === this.cur)) return n;
    }
    return null;
  }

  private render(place: boolean): void {
    const c = this.cur;
    if (c === null) return;
    const text = c.dataset.tip ?? '';
    if (text === '') {
      this.root.hidden = true;
      return;
    }
    // A panel heading can contain a separate action, such as Delete, with its own key.
    const kbd = c.querySelector<HTMLElement>(':scope > kbd');
    const key = kbd !== null && !kbd.hidden ? (kbd.textContent ?? '').trim() : '';
    const off = c.classList.contains('off');
    const warn = c.classList.contains('warn');
    const k = `${text}|${key}|${off}|${warn}`;
    if (k !== this.shownKey) {
      this.shownKey = k;
      const p = tipParts(text, key, off, warn);
      const head = el('div', 'rw-hudtip-head');
      head.append(el('span', 'rw-hudtip-name', p.name));
      if (p.key !== '') head.append(el('kbd', '', p.key));
      const nodes: HTMLElement[] = [head];
      for (const line of p.lines) nodes.push(el('div', 'rw-hudtip-line', line));
      if (p.reason !== '') nodes.push(el('div', p.tone === 'warn' ? 'rw-hudtip-warn' : 'rw-hudtip-reason', p.reason));
      this.root.replaceChildren(...nodes);
      place = true;
    }
    this.root.hidden = false;
    if (place) this.place(c);
  }

  private place(c: HTMLElement): void {
    const r = c.getBoundingClientRect();
    const w = this.root.offsetWidth;
    const h = this.root.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let x = r.left + r.width / 2 - w / 2;
    x = Math.max(MARGIN, Math.min(vw - w - MARGIN, x));
    // Keep the other row of construction icons clickable when hovering a lower tile.
    const menu = c.classList.contains('rw-bbtn') ? c.closest('.rw-build') : null;
    let y = (menu?.getBoundingClientRect().top ?? r.top) - h - MARGIN;
    if (y < MARGIN) y = Math.min(vh - h - MARGIN, r.bottom + MARGIN);
    this.root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
}
