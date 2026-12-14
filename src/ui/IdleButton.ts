// Idle citizen button (play-test round 4): a small person icon just above the minimap, bottom right,
// with a count badge of the human player's idle citizens. Click (or the period key) selects the next
// idle citizen in id order, cycling, and centres the camera on it; the input controller keeps the
// cycle so the button and the key share it. Dimmed with no badge while no citizen is idle. The count
// refreshes a few times a second (idleCount walks the squad list once).

import { idleCount } from '../input/civilQueries';
import type { World } from '../sim/World';
import { countBadge, iconButton } from './panelKit';
import { isolatePointer } from './dom';
import { iconOr } from './iconFiles';

/** Seconds between count refreshes. */
const REFRESH = 0.25;

/** A citizen: head, body and a hoe over the shoulder (16 by 16, currentColor). */
export const IDLE_CITIZEN_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<circle cx="7" cy="3.4" r="2.2" fill="currentColor"/>' +
  '<path d="M3.2 15v-5c0-2.2 1.6-3.1 3.8-3.1s3.8.9 3.8 3.1v5z" fill="currentColor"/>' +
  '<path d="M9.6 14.6 14 3.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" fill="none"/>' +
  '<path d="M12.6 2.6l2.6 1.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/>' +
  '</svg>';

export interface IdleButtonDeps {
  world: World;
  humanPlayer: number;
  /** Select the next idle citizen and centre the camera on it (InputController.nextIdle). */
  next: () => void;
}

/** The tooltip for `n` idle citizens. */
export function idleTitle(n: number): string {
  if (n === 0) return 'No idle citizens (.)';
  return `${n} idle ${n === 1 ? 'citizen' : 'citizens'}. Click or press . to pick the next one`;
}

export class IdleButton {
  readonly root: HTMLButtonElement;
  private readonly badge: HTMLSpanElement;
  private count = -1;
  private acc = REFRESH;

  constructor(
    parent: HTMLElement,
    private readonly deps: IdleButtonDeps,
  ) {
    // The painted icon (hud/idleCitizen.png) when the file exists, else the SVG.
    const b = iconButton('rw-idle-btn', iconOr('hud', 'idleCitizen', IDLE_CITIZEN_ICON), 'Idle citizens', '.');
    this.root = b.root;
    this.badge = countBadge();
    this.root.append(this.badge);
    isolatePointer(this.root);
    this.root.addEventListener('click', () => this.deps.next());
    parent.append(this.root);
    this.show(0);
  }

  /** The idle citizens counted at the last refresh. */
  get idle(): number {
    return this.count;
  }

  /** dt: frame seconds. Recounts every REFRESH seconds. */
  update(dt: number): void {
    this.acc += dt;
    if (this.acc < REFRESH) return;
    this.acc = 0;
    this.show(idleCount(this.deps.world, this.deps.humanPlayer, 'citizen'));
  }

  private show(n: number): void {
    if (n === this.count) return;
    this.count = n;
    this.root.classList.toggle('off', n === 0);
    this.badge.hidden = n === 0;
    this.badge.textContent = n > 99 ? '99+' : String(n);
    this.root.title = idleTitle(n);
  }
}
