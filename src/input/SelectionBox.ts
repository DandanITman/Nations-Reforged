// The left-drag selection rectangle: one DOM div in the UI overlay, styled inline.

export class SelectionBox {
  private readonly el: HTMLDivElement;
  private readonly overlay: HTMLElement;

  constructor(overlay: HTMLElement) {
    this.overlay = overlay;
    const el = document.createElement('div');
    const s = el.style;
    s.position = 'absolute';
    s.left = '0px';
    s.top = '0px';
    s.width = '0px';
    s.height = '0px';
    s.boxSizing = 'border-box';
    s.border = '1px solid rgba(236, 246, 255, 0.85)';
    s.background = 'rgba(200, 225, 255, 0.08)';
    s.pointerEvents = 'none';
    s.zIndex = '20';
    s.display = 'none';
    overlay.appendChild(el);
    this.el = el;
  }

  /** Show the box between two points given in `canvas` pixels. */
  show(canvas: HTMLElement, ax: number, ay: number, bx: number, by: number): void {
    const c = canvas.getBoundingClientRect();
    const o = this.overlay.getBoundingClientRect();
    const s = this.el.style;
    s.left = `${Math.min(ax, bx) + c.left - o.left}px`;
    s.top = `${Math.min(ay, by) + c.top - o.top}px`;
    s.width = `${Math.abs(bx - ax)}px`;
    s.height = `${Math.abs(by - ay)}px`;
    s.display = 'block';
  }

  hide(): void {
    this.el.style.display = 'none';
  }
}
