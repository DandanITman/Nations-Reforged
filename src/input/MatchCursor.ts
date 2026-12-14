// Pointer Lock delivers relative mouse events to one element. Keep a visible cursor
// inside the viewport and send its input to the same canvas and HUD handlers as usual.
import { el } from '../ui/dom';
import './matchCursor.css';

const ARROW = '<path d="M2 2l18 13-8 1 4 8-4 2-4-9-6 5z" stroke="#15110d" stroke-width="2" stroke-linejoin="round" fill="#fff1cb"/>';
const CROSS = '<path d="M12 1v7m0 8v7M1 12h7m8 0h7" stroke="#ffe4a0" stroke-width="3"/><circle cx="12" cy="12" r="8" fill="none" stroke="#f6a654" stroke-width="2"/>';
const svg = (s: string): string => `<svg viewBox="0 0 24 28" width="24" height="28">${s}</svg>`;

export class MatchCursor {
  private readonly sink = el('div', 'rw-match-cursor');
  private readonly listeners = new AbortController();
  private x = window.innerWidth / 2;
  private y = window.innerHeight / 2;
  private hover: Element | null = null;
  private drag: Element | null = null;
  private pending = false;
  private lastClick: Element | null = null;
  private lastTime = 0;
  private shape = '';

  constructor(parent: HTMLElement, private readonly button: HTMLButtonElement, private readonly flash: (s: string) => void) {
    const sink = this.sink;
    const signal = this.listeners.signal;
    parent.append(sink);
    sink.setAttribute('aria-hidden', 'true');
    window.addEventListener('pointermove', e => {
      if (this.active) return;
      this.x = e.clientX;
      this.y = e.clientY;
    }, { signal });
    window.addEventListener('blur', () => this.release(), { signal });
    document.addEventListener('pointerlockchange', () => this.changed(), { signal });
    document.addEventListener('pointerlockerror', () => this.failed(), { signal });
    button.addEventListener('click', () => this.toggle(), { signal });
    // Ignore the original fixed coordinates. In particular they must not override edge pan.
    sink.addEventListener('pointermove', e => e.stopPropagation());
    sink.addEventListener('contextmenu', e => e.preventDefault());
    for (const kind of ['mousemove', 'mousedown', 'mouseup'] as const) {
      sink.addEventListener(kind, e => this.route(e));
    }
    sink.addEventListener('wheel', e => {
      e.preventDefault();
      const target = this.target();
      if (target.dispatchEvent(new WheelEvent('wheel', { ...this.init(e), deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode }))) {
        for (let node: Element | null = target; node; node = node.parentElement) {
          if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) {
            node.scrollTop += e.deltaY;
            break;
          }
        }
      }
    }, { passive: false });
  }

  get active(): boolean { return document.pointerLockElement === this.sink; }

  toggle(): void {
    if (this.active || this.pending) return this.release();
    this.pending = true;
    try {
      // Older browsers return void and only fire pointerlockerror on failure.
      this.sink.requestPointerLock()?.catch(() => this.failed());
    } catch {
      this.failed();
    }
  }

  release(): void {
    this.pending = false;
    if (this.active) document.exitPointerLock();
  }

  dispose(): void {
    this.release();
    this.listeners.abort();
    this.sink.remove();
  }

  private failed(): void {
    if (this.pending) this.flash('Mouse lock unavailable. Allow pointer lock in your browser.');
    this.pending = false;
  }

  private changed(): void {
    const active = this.active;
    if (active && !this.pending) return this.release();
    this.pending = false;
    this.button.classList.toggle('on', active);
    this.button.setAttribute('aria-pressed', String(active));
    this.sink.classList.toggle('active', active);
    if (active) {
      this.flash('Mouse locked · Esc or F8 to release');
      this.route(new MouseEvent('mousemove'));
    } else {
      this.drag?.dispatchEvent(new PointerEvent('pointercancel', this.init()));
      this.drag = this.lastClick = null;
      this.flash('Mouse released');
      this.enter(null, this.init());
      // Clear the last edge-pan position even when the real mouse is stationary.
      this.sink.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    }
  }

  private init(e?: MouseEvent): PointerEventInit {
    return {
      clientX: this.x, clientY: this.y, pointerId: 999, pointerType: 'mouse', isPrimary: true,
      button: e?.button ?? 0, buttons: e?.buttons ?? 0, bubbles: true, cancelable: true,
      shiftKey: e?.shiftKey, altKey: e?.altKey, ctrlKey: e?.ctrlKey, metaKey: e?.metaKey,
    };
  }

  private target(): Element {
    return document.elementFromPoint(this.x, this.y) ?? document.body;
  }

  private enter(next: Element | null, init: PointerEventInit): void {
    const prev = this.hover;
    if (next === prev) return;
    this.hover = next;
    prev?.dispatchEvent(new PointerEvent('pointerout', { ...init, relatedTarget: next }));
    prev?.dispatchEvent(new MouseEvent('mouseout', { ...init, relatedTarget: next }));
    for (let node = prev; node && !node.contains(next); node = node.parentElement) {
      node.dispatchEvent(new PointerEvent('pointerleave', { ...init, relatedTarget: next, bubbles: false }));
      node.dispatchEvent(new MouseEvent('mouseleave', { ...init, relatedTarget: next, bubbles: false }));
      node.classList.remove('rw-mouse-over');
    }
    next?.dispatchEvent(new PointerEvent('pointerover', { ...init, relatedTarget: prev }));
    next?.dispatchEvent(new MouseEvent('mouseover', { ...init, relatedTarget: prev }));
    for (let node = next; node && !node.contains(prev); node = node.parentElement) {
      node.dispatchEvent(new PointerEvent('pointerenter', { ...init, relatedTarget: prev, bubbles: false }));
      node.dispatchEvent(new MouseEvent('mouseenter', { ...init, relatedTarget: prev, bubbles: false }));
      if (node instanceof HTMLButtonElement) node.classList.add('rw-mouse-over');
    }
  }

  private route(e: MouseEvent): void {
    if (!this.active) return;
    e.preventDefault();
    if (e.type === 'mousemove') {
      this.x = Math.max(0, Math.min(window.innerWidth - 1, this.x + e.movementX));
      this.y = Math.max(0, Math.min(window.innerHeight - 1, this.y + e.movementY));
    }
    const under = this.target();
    const down = e.type === 'mousedown';
    const up = e.type === 'mouseup';
    const target = this.drag ?? under;
    const init = this.init(e);
    this.enter(target, init);
    if (down) this.drag = target;
    target.dispatchEvent(new PointerEvent(down ? 'pointerdown' : up ? 'pointerup' : 'pointermove', init));
    if (down && e.button === 2 && !target.closest('button:disabled')) {
      target.dispatchEvent(new MouseEvent('contextmenu', init));
    }
    if (target instanceof HTMLInputElement && target.type === 'range' && this.drag) {
      const rect = target.getBoundingClientRect();
      target.valueAsNumber = Number(target.min) + (this.x - rect.left) / rect.width * (Number(target.max) - Number(target.min));
      target.dispatchEvent(new Event(up ? 'change' : 'input', { bubbles: true }));
    }
    if (up && !e.buttons) {
      this.drag = null;
      this.enter(under, init);
      const button = target.closest('button');
      if (e.button === 0 && (target === under || button?.contains(under)) && !button?.disabled) {
        const hit = button ?? target;
        const time = performance.now();
        const double = this.lastClick === hit && time - this.lastTime < 320;
        this.lastClick = double ? null : hit;
        this.lastTime = time;
        hit.dispatchEvent(new MouseEvent('click', { ...init, detail: double ? 2 : 1 }));
        if (double) hit.dispatchEvent(new MouseEvent('dblclick', { ...init, detail: 2 }));
      }
    }
    const shape = getComputedStyle(under).cursor;
    if (this.shape !== shape) {
      this.shape = shape;
      this.sink.innerHTML = svg(shape === 'crosshair' ? CROSS : ARROW);
    }
    const offset = shape === 'crosshair' ? 12 : 2;
    this.sink.style.transform = `translate(${this.x - offset}px,${this.y - offset}px)`;
  }
}
