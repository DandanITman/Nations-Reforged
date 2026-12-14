// A small fake DOM for HUD tests: enough of HTMLElement for the panels and the notification stack
// (children, classes, text, styles with custom properties, listeners). installFakeDom() makes
// document.createElement return these.

export class FakeEl {
  readonly tagName: string;
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  className = '';
  hidden = false;
  title = '';
  type = '';
  tabIndex = 0;
  src = '';
  alt = '';
  draggable = true;
  checked = false;
  dataset: Record<string, string> = {};
  width = 0;
  height = 0;
  private text = '';
  private html = '';
  private readonly listeners = new Map<string, ((e: unknown) => void)[]>();
  private readonly styles = new Map<string, string>();
  private readonly attributes = new Map<string, string>();
  readonly style: Record<string, unknown>;

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
    const map = this.styles;
    this.style = new Proxy({} as Record<string, unknown>, {
      get: (_t, k) => {
        if (k === 'setProperty') return (n: string, v: string) => map.set(n, v);
        if (k === 'removeProperty') return (n: string) => map.delete(n);
        if (k === 'getPropertyValue') return (n: string) => map.get(n) ?? '';
        return map.get(String(k)) ?? '';
      },
      set: (_t, k, v) => {
        map.set(String(k), String(v));
        return true;
      },
    });
  }

  get classList(): { toggle(c: string, on?: boolean): boolean; contains(c: string): boolean; add(c: string): void; remove(c: string): void } {
    const list = (): string[] => this.className.split(/\s+/).filter(Boolean);
    const set = (l: string[]): void => {
      this.className = l.join(' ');
    };
    return {
      toggle: (c, on) => {
        const l = list();
        const has = l.includes(c);
        const want = on ?? !has;
        if (want && !has) l.push(c);
        if (!want && has) l.splice(l.indexOf(c), 1);
        set(l);
        return want;
      },
      contains: (c) => list().includes(c),
      add: (c) => {
        const l = list();
        if (!l.includes(c)) l.push(c);
        set(l);
      },
      remove: (c) => set(list().filter((x) => x !== c)),
    };
  }

  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.text = v;
    this.children = [];
  }
  get innerHTML(): string {
    return this.html;
  }
  set innerHTML(v: string) {
    this.html = v;
    this.children = [];
  }
  get childElementCount(): number {
    return this.children.length;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  matches(selector: string): boolean {
    return selector.split(',').some((part) => part.trim().toUpperCase() === this.tagName);
  }
  get firstElementChild(): FakeEl | null {
    return this.children[0] ?? null;
  }
  get parentElement(): FakeEl | null {
    return this.parent;
  }
  get offsetWidth(): number {
    return 0;
  }
  append(...els: FakeEl[]): void {
    for (const e of els) {
      e.remove();
      e.parent = this;
      this.children.push(e);
    }
  }
  replaceChildren(...els: FakeEl[]): void {
    for (const c of this.children) c.parent = null;
    this.children = [];
    this.append(...els);
  }
  remove(): void {
    const p = this.parent;
    if (!p) return;
    p.children.splice(p.children.indexOf(this), 1);
    this.parent = null;
  }
  addEventListener(kind: string, f: (e: unknown) => void): void {
    const l = this.listeners.get(kind) ?? [];
    l.push(f);
    this.listeners.set(kind, l);
  }
  dispatch(kind: string): void {
    for (const f of this.listeners.get(kind) ?? []) f({ shiftKey: false, stopPropagation() {}, preventDefault() {} });
  }
  querySelector(sel: string): FakeEl | null {
    const m = /^:scope > \.(.+)$/.exec(sel);
    return m ? (this.children.find((c) => c.className.split(' ').includes(m[1]!)) ?? null) : null;
  }
  getContext(): null {
    return null;
  }
  toDataURL(): string {
    return 'data:';
  }
  /** Every element below this one, depth first. */
  all(): FakeEl[] {
    const out: FakeEl[] = [];
    for (const c of this.children) out.push(c, ...c.all());
    return out;
  }
  /** Elements below this one with class `cls`. */
  find(cls: string): FakeEl[] {
    return this.all().filter((e) => e.className.split(' ').includes(cls));
  }
  /** Shown: neither it nor a parent is hidden. */
  get shown(): boolean {
    for (let e: FakeEl | null = this; e; e = e.parent) if (e.hidden) return false;
    return true;
  }
}

/** Make document.createElement build FakeEls (call once per test file, before the UI is built). */
export function installFakeDom(): void {
  (globalThis as unknown as { document: unknown }).document = { createElement: (tag: string) => new FakeEl(tag) };
}

/** A FakeEl typed as the HTMLElement the UI expects. */
export const asHtml = (e: FakeEl): HTMLElement => e as unknown as HTMLElement;
