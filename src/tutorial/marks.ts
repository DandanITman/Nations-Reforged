// The tutorial's pointers (docs/TECH.md section 29): a soft pulsing outline around the UI element a step
// needs (found read-only by its CSS class and text), or a pulsing ring on a map spot projected to the
// screen, with an arrow at the screen edge while the spot is out of view.

import { ScreenProjector } from '../input/ScreenProjector';
import type { RTSCamera } from '../render/camera/RTSCamera';
import { el } from '../ui/dom';
import type { World } from '../sim/World';
import { newHighlight, type Highlight } from './step';

/** Seconds between DOM searches for the UI target (panels rebuild now and then). */
const FIND_PERIOD = 0.25;
/** Outline padding around the UI element (px). */
const GLOW_PAD = 4;
/** Ring size limits on screen (px radius). */
const RING_MIN = 18;
const RING_MAX = 220;
/** The arrow keeps this far inside the screen edge (px); spots within this margin count as off screen. */
const EDGE = 34;

export class TutorialMarks {
  private readonly scope: ParentNode;
  private readonly camera: RTSCamera;
  private readonly world: World;
  private readonly glow: HTMLDivElement;
  private readonly ring: HTMLDivElement;
  private readonly arrow: HTMLDivElement;
  private readonly proj = new ScreenProjector();
  private readonly hl: Highlight = newHighlight();
  private target: HTMLElement | null = null;
  private findIn = 0;
  // What is on screen now (avoids needless style writes).
  private readonly glowAt = [Number.NaN, 0, 0, 0];
  private readonly ringAt = [Number.NaN, 0, 0];
  private readonly arrowAt = [Number.NaN, 0, 0];

  constructor(parent: HTMLElement, scope: ParentNode, camera: RTSCamera, world: World) {
    this.scope = scope;
    this.camera = camera;
    this.world = world;
    this.glow = el('div', 'rw-tut-glow');
    this.ring = el('div', 'rw-tut-ring');
    this.arrow = el('div', 'rw-tut-arrow');
    this.arrow.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l9 7-9 7M12 5l9 7-9 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    this.glow.hidden = true;
    this.ring.hidden = true;
    this.arrow.hidden = true;
    parent.append(this.glow, this.ring, this.arrow);
  }

  /** Point at `h` from now on (a copy is kept). */
  set(h: Highlight): void {
    const cur = this.hl;
    if (h.kind !== cur.kind || h.selector !== cur.selector || h.text !== cur.text) {
      this.target = null;
      this.findIn = 0;
    }
    cur.kind = h.kind;
    cur.selector = h.selector;
    cur.text = h.text;
    cur.x = h.x;
    cur.z = h.z;
    cur.r = h.r;
  }

  /** Place the pointers for this frame. */
  update(dt: number): void {
    const h = this.hl;
    if (h.kind === 'ui') this.placeGlow(dt);
    else this.hideGlow();
    if (h.kind === 'map') this.placeRing();
    else {
      this.hideRing();
      this.hideArrow();
    }
  }

  dispose(): void {
    this.glow.remove();
    this.ring.remove();
    this.arrow.remove();
    this.target = null;
  }

  // ---- UI outline ----

  private placeGlow(dt: number): void {
    this.findIn -= dt;
    let t = this.target;
    if (t !== null && !t.isConnected) t = null;
    if (t === null || this.findIn <= 0) {
      this.findIn = FIND_PERIOD;
      t = this.find();
      this.target = t;
    }
    if (t === null) {
      this.hideGlow();
      return;
    }
    const r = t.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) {
      this.hideGlow();
      return;
    }
    const x = Math.round(r.left - GLOW_PAD);
    const y = Math.round(r.top - GLOW_PAD);
    const w = Math.round(r.width + GLOW_PAD * 2);
    const hgt = Math.round(r.height + GLOW_PAD * 2);
    if (changed(this.glowAt, x, y, w, hgt)) {
      const s = this.glow.style;
      s.width = `${w}px`;
      s.height = `${hgt}px`;
      s.transform = `translate(${x}px, ${y}px)`;
    }
    if (this.glow.hidden) this.glow.hidden = false;
  }

  /** The first visible element matching the selector whose text contains the step's text. */
  private find(): HTMLElement | null {
    const h = this.hl;
    let list: NodeListOf<Element>;
    try {
      list = this.scope.querySelectorAll(h.selector);
    } catch {
      return null;
    }
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!;
      if (!(e instanceof HTMLElement)) continue;
      if (h.text !== '' && !(e.textContent ?? '').includes(h.text)) continue;
      if (e.getClientRects().length === 0) continue;
      return e;
    }
    return null;
  }

  private hideGlow(): void {
    if (!this.glow.hidden) this.glow.hidden = true;
  }

  // ---- Map ring and edge arrow ----

  private placeRing(): void {
    const h = this.hl;
    const cam = this.camera;
    const w = window.innerWidth || 1;
    const hgt = window.innerHeight || 1;
    const proj = this.proj;
    proj.begin(cam.camera, w, hgt);
    const y = this.world.groundY(h.x, h.z) + 0.3;
    const yaw = cam.yaw;
    // Screen right in world ground axes for a camera looking along forward(yaw).
    const rx = -Math.cos(yaw);
    const rz = Math.sin(yaw);
    let onScreen = false;
    let sx = 0;
    let sy = 0;
    if (proj.project(h.x, y, h.z)) {
      sx = proj.sx;
      sy = proj.sy;
      onScreen = sx >= EDGE && sy >= EDGE && sx <= w - EDGE && sy <= hgt - EDGE;
    }
    if (onScreen) {
      let radius = RING_MIN;
      if (proj.project(h.x + rx * h.r, y, h.z + rz * h.r)) radius = Math.hypot(proj.sx - sx, proj.sy - sy);
      radius = Math.round(Math.min(RING_MAX, Math.max(RING_MIN, radius)));
      if (changed(this.ringAt, Math.round(sx), Math.round(sy), radius)) {
        const s = this.ring.style;
        s.width = `${radius * 2}px`;
        s.height = `${radius * 2}px`;
        s.transform = `translate(${Math.round(sx - radius)}px, ${Math.round(sy - radius)}px)`;
      }
      if (this.ring.hidden) this.ring.hidden = false;
      this.hideArrow();
      return;
    }
    this.hideRing();
    // Off screen: the direction from the screen centre (from the camera's yaw when the spot is behind it).
    let dx: number;
    let dy: number;
    if (proj.project(h.x, y, h.z)) {
      dx = proj.sx - w / 2;
      dy = proj.sy - hgt / 2;
    } else {
      const ox = h.x - cam.target.x;
      const oz = h.z - cam.target.z;
      dx = ox * rx + oz * rz;
      dy = -(ox * Math.sin(yaw) + oz * Math.cos(yaw));
    }
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) {
      this.hideArrow();
      return;
    }
    dx /= len;
    dy /= len;
    const hx = w / 2 - EDGE;
    const hy = hgt / 2 - EDGE;
    const k = Math.min(Math.abs(dx) > 1e-6 ? hx / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? hy / Math.abs(dy) : Infinity);
    const ax = Math.round(w / 2 + dx * k);
    const ay = Math.round(hgt / 2 + dy * k);
    const deg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
    if (changed(this.arrowAt, ax, ay, deg)) {
      this.arrow.style.transform = `translate(${ax}px, ${ay}px) translate(-50%, -50%) rotate(${deg}deg)`;
    }
    if (this.arrow.hidden) this.arrow.hidden = false;
  }

  private hideRing(): void {
    if (!this.ring.hidden) this.ring.hidden = true;
  }

  private hideArrow(): void {
    if (!this.arrow.hidden) this.arrow.hidden = true;
  }
}

/** Store (a, b, c, d) in `last`; true when any differed. */
function changed(last: number[], a: number, b: number, c: number, d = 0): boolean {
  if (last[0] === a && last[1] === b && last[2] === c && (last.length < 4 || last[3] === d)) return false;
  last[0] = a;
  last[1] = b;
  last[2] = c;
  if (last.length > 3) last[3] = d;
  return true;
}
