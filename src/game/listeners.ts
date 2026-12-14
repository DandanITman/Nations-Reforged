// Event listeners a game leaves behind. Several game modules bind window, document and canvas listeners
// in their constructors and have no dispose of their own, so Game records every listener added while it
// is built and removes them all when it is disposed (docs/TECH.md section 28.1: Quit to Menu).

interface Bound {
  target: EventTarget;
  type: string;
  listener: EventListenerOrEventListenerObject;
  /** Removal matches on the capture flag only (passed as an object: every EventTarget reads that form). */
  options: EventListenerOptions;
}

export class ListenerScope {
  private readonly bound: Bound[] = [];

  /** Run `build`; every addEventListener call made meanwhile (on any target) is recorded. */
  capture<T>(build: () => T): T {
    if (typeof EventTarget === 'undefined') return build();
    const proto = EventTarget.prototype;
    const original = proto.addEventListener;
    const bound = this.bound;
    proto.addEventListener = function (
      this: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ): void {
      original.call(this, type, listener, options);
      if (listener === null) return;
      const capture = typeof options === 'boolean' ? options : options?.capture === true;
      bound.push({ target: this, type, listener, options: { capture } });
    };
    try {
      return build();
    } finally {
      proto.addEventListener = original;
    }
  }

  /** Add a listener and record it (for listeners added after the build). */
  add<K extends keyof WindowEventMap>(target: Window, type: K, listener: (e: WindowEventMap[K]) => void, capture?: boolean): void;
  add(target: EventTarget, type: string, listener: EventListener, capture?: boolean): void;
  add(target: EventTarget, type: string, listener: EventListener, capture = false): void {
    target.addEventListener(type, listener, capture);
    this.bound.push({ target, type, listener, options: { capture } });
  }

  /** Number of recorded listeners. */
  get size(): number {
    return this.bound.length;
  }

  /** Remove every recorded listener. */
  release(): void {
    for (const b of this.bound) b.target.removeEventListener(b.type, b.listener, b.options);
    this.bound.length = 0;
  }
}
